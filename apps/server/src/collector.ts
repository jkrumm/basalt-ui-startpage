/**
 * Reads every source on its own clock. A request never calls in here for new data: it reads what the last attempt left.
 * Per source: one flight at a time, a timeout, backoff with a cap, and the last good data kept beside an error. Sources
 * whose request and clock are the same are one group: one timer, one question upstream, each with its own answer.
 */
import {
  dataSchemas,
  parseSettings,
  sourceShape,
  sourceTiming,
  type Connection,
  type Connections,
  type Dashboard,
  type Envelope,
  type Shape,
  type ShapeItem,
  type SourceConfig,
  type SourceDefinition,
} from 'basalt-ui-startpage/core'
import { readTogether, type SourceAnswer, type SourceRead } from 'basalt-ui-startpage/node'
import type { History } from './history.ts'
import type { Schedule } from './schedule.ts'

/** A failing source is asked less and less often, but at least this often, or every `every` where that is longer. */
export const BACKOFF_CAP_MS = 15 * 60_000

/** An upstream can say anything; the page gets one line of it. */
const ERROR_MAX = 300

/** What outlives the process: the last answer of a source, and what says it is still the same source. */
export type Saved = {
  readonly fingerprint: string
  readonly data: readonly unknown[] | null
  readonly at: string | null
  readonly error: string | null
}

export type CollectorDeps = {
  readonly definitions: ReadonlyMap<string, SourceDefinition>
  /** The guarded client of one attempt: it ends with the signal. */
  readonly http: SourceRead['http']
  readonly restored: ReadonlyMap<string, Saved>
  readonly now: () => Date
  readonly schedule: Schedule
  /** Where each answer is noted, and where the page's short series come from. */
  readonly history: History
  /** A source's envelope is not what it was. */
  readonly onChange: (id: string, envelope: Envelope) => void
}

type Timing = ReturnType<typeof sourceTiming>

type Stated = ShapeItem<'status'> | ShapeItem<'machine'>

type Entry = {
  readonly id: string
  readonly fingerprint: string
  readonly definition: SourceDefinition
  readonly config: SourceConfig
  readonly shape: Shape
  /** The list holds only what is in some state, so the history has no say about it. */
  readonly filtered: boolean
  connection: Connection | undefined
  timing: Timing
  data: readonly ShapeItem[] | null
  /** The data as the page shows it, with what the history adds. */
  shown: readonly ShapeItem[] | null
  /** How many past points of each item a widget draws; 0 for none. */
  points: number
  at: string | null
  error: string | null
  failures: number
  dropped: boolean
  published: string | undefined
  group: Group | undefined
  /** The flight that is out for this source. */
  flight: Flight | undefined
  cancelStale: (() => void) | undefined
}

/** Sources that are read together. */
type Group = {
  readonly key: string
  readonly members: Set<Entry>
  flying: boolean
  cancelNext: (() => void) | undefined
}

type Flight = {
  readonly entries: readonly Entry[]
  readonly abort: () => void
}

/** The same value whatever order its keys were written in. */
function stable(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    typeof inner === 'object' && inner !== null && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).toSorted(([a], [b]) => a.localeCompare(b)))
      : inner,
  )
}

/**
 * What decides the data of a source. Its clock does not, and no secret goes in: the result is written to disk, and a
 * new password for the same address answers with the same data.
 */
function fingerprintOf(source: SourceConfig, connection: Connection | undefined): string {
  const { every: _every, timeout: _timeout, staleAfter: _staleAfter, ...what } = source
  let where: unknown = null
  if (connection?.type === 'command') where = [connection.type, connection.command]
  else if (connection !== undefined) where = [connection.type, connection.url]
  return new Bun.CryptoHasher('sha256').update(stable([what, where])).digest('hex')
}

function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  return message === '' ? 'the source failed' : message.slice(0, ERROR_MAX)
}

/**
 * The items with the moment their state began, where the source does not say it itself: the read that first found the
 * new state. A state that was already there at the first read has no known beginning and gets none.
 */
function dated(entry: Entry, items: readonly ShapeItem[], now: Date): readonly ShapeItem[] {
  if (entry.shape !== 'status' && entry.shape !== 'machine') return items
  const before = entry.data && new Map(entry.data.map((item) => [item.id, item as Stated]))
  return (items as readonly Stated[]).map((item) => {
    if (item.since !== undefined || before === null) return item
    const last = before.get(item.id)
    // An item that is new in a later answer begins there, as one that changed does.
    const since = last?.state === item.state ? last.since : now.toISOString()
    return since === undefined ? item : { ...item, since }
  })
}

export function createCollector(deps: CollectorDeps) {
  const entries = new Map<string, Entry>()
  const groups = new Map<string, Group>()
  let running = false

  /**
   * What decides which past belongs to a source: its id, type and shape. A changed address or map keeps the history of
   * the items that keep their id.
   */
  const historyKey = ({ id, config, shape }: Entry) => JSON.stringify([id, config.type, shape])

  function show(entry: Entry): void {
    const { shape, data, points, filtered } = entry
    entry.shown =
      data === null || filtered ? data : deps.history.show(historyKey(entry), shape, data, points)
  }

  function envelopeOf(entry: Entry): Envelope {
    const { shape, shown: data, at, error, timing } = entry
    const common = { shape, staleAfter: timing.staleAfter }
    const age = at === null ? 0 : deps.now().getTime() - Date.parse(at)
    let envelope: unknown
    if (error !== null) envelope = { ...common, state: 'error', data, at, error }
    else if (data === null) envelope = { ...common, state: 'loading', data, at, error }
    else {
      const state = age >= timing.staleAfter ? 'stale' : 'fresh'
      envelope = { ...common, state, data, at, error }
    }
    // The items were parsed by the schema of this shape, which the union cannot follow.
    return envelope as Envelope
  }

  function publish(entry: Entry): void {
    if (entry.dropped) return
    const envelope = envelopeOf(entry)
    const written = JSON.stringify(envelope)
    if (written === entry.published) return
    entry.published = written
    deps.onChange(entry.id, envelope)
  }

  /** Says it once when the data gets old while nothing else happens. */
  function watchAge(entry: Entry): void {
    entry.cancelStale?.()
    entry.cancelStale = undefined
    if (!running || entry.at === null) return
    const left = Date.parse(entry.at) + entry.timing.staleAfter - deps.now().getTime()
    if (left > 0) entry.cancelStale = deps.schedule(() => publish(entry), left)
  }

  /** A group that is gone gets no timer. */
  function next(group: Group, ms: number): void {
    group.cancelNext?.()
    group.cancelNext = undefined
    if (!running || groups.get(group.key) !== group) return
    group.cancelNext = deps.schedule(() => void attempt(group), ms)
  }

  function delayAfter({ timing: { every }, failures }: Entry): number {
    if (failures === 0) return every
    return Math.min(every * 2 ** failures, Math.max(every, BACKOFF_CAP_MS))
  }

  /** Takes what the flight brought to one source. */
  async function land(entry: Entry, answer: SourceAnswer): Promise<void> {
    try {
      const items = await answer.items
      if (entry.dropped) return
      entry.data = dated(entry, items, deps.now())
      entry.at = deps.now().toISOString()
      if (!entry.filtered) {
        deps.history.record(historyKey(entry), entry.shape, entry.data, deps.now())
      }
      // Part of the answer is missing: said beside what came, and asked again on the usual clock.
      entry.error = answer.missing()?.slice(0, ERROR_MAX) ?? null
      entry.failures = 0
      watchAge(entry)
    } catch (error) {
      // A flight ended by stop() says nothing about the source.
      if (running) {
        entry.error = messageOf(error)
        entry.failures += 1
      }
    }
    // Also after a failure: a day without an answer moves into the strip.
    if (!entry.dropped) show(entry)
    publish(entry)
  }

  async function attempt(group: Group): Promise<void> {
    // A source that just moved here may still be out with its old group; that flight's end schedules this one.
    const batch = [...group.members].filter((entry) => entry.flight === undefined)
    const [first] = batch
    if (group.flying || first === undefined || !running) return
    group.flying = true
    let ended: Promise<unknown> | undefined
    try {
      // The group's key holds the connection and the clock, so the first speaks for all.
      const { connection, timing } = first
      const { answers, flight, abort } = readTogether(
        {
          connection,
          http: deps.http,
          now: deps.now(),
          timeout: timing.timeout,
          schedule: deps.schedule,
        },
        batch,
      )
      ended = flight
      for (const entry of batch) entry.flight = { entries: batch, abort }
      await Promise.all(batch.map((entry, index) => land(entry, answers[index] as SourceAnswer)))
    } finally {
      // One flight: a source that does not heed its signal is not asked again until it has ended.
      await Promise.allSettled([ended])
      group.flying = false
      for (const entry of batch) entry.flight = undefined
      for (const each of new Set([group, ...batch.map((entry) => entry.group)])) {
        if (each !== undefined && !each.flying) plan(each, batch)
      }
    }
  }

  /**
   * Reads the group as soon as the first of its sources is due. A source still out with another group counts for
   * nothing: the end of that flight calls this again.
   */
  function plan(group: Group, justRead: readonly Entry[] = []): void {
    const delays = [...group.members]
      .filter((entry) => entry.flight === undefined)
      .map((entry) => (justRead.includes(entry) ? delayAfter(entry) : firstDelay(entry)))
    if (delays.length > 0) next(group, Math.min(...delays))
  }

  /** The first read: at once, unless what was restored is younger than one interval. */
  function firstDelay({ at, error, timing: { every } }: Entry): number {
    if (error !== null) return 0
    const age = at === null ? Infinity : deps.now().getTime() - Date.parse(at)
    return Math.min(every, Math.max(0, every - age))
  }

  /** What two sources must have in common to share a flight; a type that names no request shares with none. */
  function groupKey({ id, config, definition, connection, timing }: Entry): string {
    const settings = parseSettings(config, definition)
    if (definition.requestOf === undefined || !settings.success) return stable(['alone', id])
    const request = definition.requestOf(settings.data)
    return stable([config.type, connection ?? null, request, timing.every, timing.timeout])
  }

  function leave(entry: Entry): void {
    const { group } = entry
    if (group === undefined) return
    entry.group = undefined
    group.members.delete(entry)
    if (group.members.size > 0) return
    group.cancelNext?.()
    groups.delete(group.key)
  }

  /** Puts the source into the group its request and clock name; the group it is new to is returned. */
  function join(entry: Entry): Group | undefined {
    const key = groupKey(entry)
    if (entry.group?.key === key) return undefined
    leave(entry)
    const group = groups.get(key) ?? {
      key,
      members: new Set<Entry>(),
      flying: false,
      cancelNext: undefined,
    }
    groups.set(key, group)
    group.members.add(entry)
    entry.group = group
    return group
  }

  function drop(entry: Entry): void {
    entry.dropped = true
    entry.cancelStale?.()
    leave(entry)
    // A flight nobody waits for any more is ended.
    if (entry.flight?.entries.every((other) => other.dropped)) entry.flight.abort()
  }

  function create(
    id: string,
    config: SourceConfig,
    definition: SourceDefinition,
    connection: Connection | undefined,
  ): Entry {
    const shape = sourceShape(config, definition)
    if (shape === undefined) throw new Error(`source ${id} names no shape`)
    const fingerprint = fingerprintOf(config, connection)
    const settings = parseSettings(config, definition)
    const entry: Entry = {
      id,
      fingerprint,
      definition,
      config,
      shape,
      filtered: settings.success && (definition.filtersByState?.(settings.data) ?? false),
      connection,
      timing: sourceTiming(config, definition),
      data: null,
      shown: null,
      points: 0,
      at: null,
      error: null,
      failures: 0,
      dropped: false,
      published: undefined,
      group: undefined,
      flight: undefined,
      cancelStale: undefined,
    }
    const saved = deps.restored.get(id)
    if (saved?.fingerprint !== fingerprint) return entry
    const data = dataSchemas[shape].safeParse(saved.data)
    if (data.success && saved.at !== null) {
      entry.data = data.data
      entry.at = saved.at
    }
    entry.error = saved.error
    return entry
  }

  return {
    /** Takes a checked page (checkPage found nothing). A source that did not change keeps its data and its clock. */
    configure(
      { sources }: Dashboard,
      { connections }: Connections,
      points: ReadonlyMap<string, number>,
    ): void {
      // The groups with a source that is new to them or has a new clock or secret.
      const due = new Set<Group>()
      for (const [id, entry] of entries) {
        if (Object.hasOwn(sources, id)) continue
        drop(entry)
        entries.delete(id)
      }
      for (const [id, config] of Object.entries(sources)) {
        const definition = deps.definitions.get(config.type)
        if (definition === undefined) throw new Error(`unknown source type: ${config.type}`)
        const { use } = config
        const connection = use === undefined ? undefined : connections[use]
        const before = entries.get(id)
        if (before?.fingerprint === fingerprintOf(config, connection)) {
          const timing = sourceTiming(config, definition)
          // A new secret or clock is tried at once, not after the backoff of the old one.
          const moved = stable([timing, connection]) !== stable([before.timing, before.connection])
          before.timing = timing
          before.connection = connection
          const wanted = points.get(id) ?? 0
          const redrawn = wanted !== before.points
          before.points = wanted
          if (redrawn) show(before)
          const joined = join(before)
          if (joined !== undefined) due.add(joined)
          if (!moved) {
            if (redrawn) publish(before)
            continue
          }
          before.failures = 0
          publish(before)
          watchAge(before)
          if (before.group !== undefined) due.add(before.group)
          continue
        }
        if (before !== undefined) drop(before)
        const entry = create(id, config, definition, connection)
        entries.set(id, entry)
        entry.points = points.get(id) ?? 0
        show(entry)
        publish(entry)
        watchAge(entry)
        const joined = join(entry)
        if (joined !== undefined) due.add(joined)
      }
      // A group that is flying is scheduled when its flight ends.
      for (const group of due) if (!group.flying) plan(group)
    },
    start(): void {
      if (running) return
      running = true
      for (const entry of entries.values()) watchAge(entry)
      for (const group of groups.values()) plan(group)
    },
    stop(): void {
      running = false
      for (const group of groups.values()) group.cancelNext?.()
      for (const entry of entries.values()) {
        entry.cancelStale?.()
        entry.flight?.abort()
      }
    },
    /** Every source as it is now. */
    envelopes(): Record<string, Envelope> {
      return Object.fromEntries([...entries].map(([id, entry]) => [id, envelopeOf(entry)]))
    },
    saved(): Record<string, Saved> {
      return Object.fromEntries(
        [...entries].map(([id, { fingerprint, data, at, error }]) => [
          id,
          { fingerprint, data, at, error },
        ]),
      )
    },
  }
}
