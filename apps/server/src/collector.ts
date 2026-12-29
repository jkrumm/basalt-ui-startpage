/**
 * Reads every source on its own clock. A request never calls in here for new data: it reads what the last attempt left.
 * Per source: one flight at a time, a timeout, backoff with a cap, and the last good data kept beside an error.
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
  type GuardedHttp,
  type Shape,
  type ShapeItem,
  type SourceConfig,
  type SourceDefinition,
} from 'basalt-ui-startpage/core'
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
  readonly http: (connection: Connection | undefined, signal: AbortSignal) => GuardedHttp
  readonly restored: ReadonlyMap<string, Saved>
  readonly now: () => Date
  readonly schedule: Schedule
  /** Where each answer is noted, and where the page's short series come from. */
  readonly history: History
  /** A source's envelope is not what it was. */
  readonly onChange: (id: string, envelope: Envelope) => void
}

type Timing = ReturnType<typeof sourceTiming>

type Entry = {
  readonly id: string
  readonly fingerprint: string
  readonly definition: SourceDefinition
  readonly config: SourceConfig
  readonly shape: Shape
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
  flying: boolean
  dropped: boolean
  published: string | undefined
  /** Ends the flight that is out. */
  abort: (() => void) | undefined
  cancelNext: (() => void) | undefined
  cancelStale: (() => void) | undefined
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

/** The items of an answer, or the first place where it is not one of the shape. */
function itemsOf(shape: Shape, answer: unknown): readonly ShapeItem[] {
  const parsed = dataSchemas[shape].safeParse(answer)
  if (parsed.success) return parsed.data
  const issue = parsed.error.issues[0]
  const at = issue?.path.join('.') ?? ''
  throw new Error(
    `the answer does not fill the shape ${shape}: ${at === '' ? '' : `${at}: `}${issue?.message ?? ''}`,
  )
}

export function createCollector(deps: CollectorDeps) {
  const entries = new Map<string, Entry>()
  let running = false

  /**
   * What decides which past belongs to a source: its id, type and shape. A changed address or map keeps the history of
   * the items that keep their id.
   */
  const historyKey = ({ id, config, shape }: Entry) => JSON.stringify([id, config.type, shape])

  function show(entry: Entry): void {
    const { shape, data, points } = entry
    entry.shown = data === null ? null : deps.history.show(historyKey(entry), shape, data, points)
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

  function next(entry: Entry, ms: number): void {
    entry.cancelNext?.()
    entry.cancelNext = undefined
    if (!running || entry.dropped) return
    entry.cancelNext = deps.schedule(() => void attempt(entry), ms)
  }

  function delayAfter({ timing: { every }, failures }: Entry): number {
    if (failures === 0) return every
    return Math.min(every * 2 ** failures, Math.max(every, BACKOFF_CAP_MS))
  }

  async function attempt(entry: Entry): Promise<void> {
    if (entry.flying || entry.dropped || !running) return
    entry.flying = true
    const stop = new AbortController()
    const late = Promise.withResolvers<never>()
    entry.abort = () => stop.abort()
    const cancelTimeout = deps.schedule(() => {
      stop.abort()
      late.reject(new Error(`no answer within ${entry.timing.timeout / 1000} s`))
    }, entry.timing.timeout)

    const flight = (async () => {
      const settings = parseSettings(entry.config, entry.definition)
      if (!settings.success) throw new Error('the settings of this source are not valid')
      return entry.definition.fetch({
        signal: stop.signal,
        http: deps.http(entry.connection, stop.signal),
        now: deps.now(),
        settings: settings.data,
        shape: entry.shape,
        connection: entry.connection,
      })
    })()

    try {
      const answer = await Promise.race([flight, late.promise])
      entry.data = itemsOf(entry.shape, answer)
      entry.at = deps.now().toISOString()
      deps.history.record(historyKey(entry), entry.shape, entry.data, deps.now())
      entry.error = null
      entry.failures = 0
      watchAge(entry)
    } catch (error) {
      // A flight ended by stop() says nothing about the source.
      if (running) {
        entry.error = messageOf(error)
        entry.failures += 1
      }
    }
    cancelTimeout()
    // Also after a failure: a day without an answer moves into the strip.
    if (!entry.dropped) show(entry)
    publish(entry)
    // One flight: a source that does not heed its signal is not asked again until it has ended.
    await Promise.allSettled([flight])
    entry.flying = false
    next(entry, delayAfter(entry))
  }

  function halt(entry: Entry): void {
    entry.cancelNext?.()
    entry.cancelStale?.()
    entry.abort?.()
  }

  function drop(entry: Entry): void {
    entry.dropped = true
    halt(entry)
  }

  /** The first read: at once, unless what was restored is younger than one interval. */
  function begin(entry: Entry): void {
    watchAge(entry)
    const age = entry.at === null ? Infinity : deps.now().getTime() - Date.parse(entry.at)
    const { every } = entry.timing
    next(entry, entry.error === null ? Math.min(every, Math.max(0, every - age)) : 0)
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
    const entry: Entry = {
      id,
      fingerprint,
      definition,
      config,
      shape,
      connection,
      timing: sourceTiming(config, definition),
      data: null,
      shown: null,
      points: 0,
      at: null,
      error: null,
      failures: 0,
      flying: false,
      dropped: false,
      published: undefined,
      abort: undefined,
      cancelNext: undefined,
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
          if (!moved) {
            if (redrawn) publish(before)
            continue
          }
          before.failures = 0
          publish(before)
          watchAge(before)
          if (!before.flying) begin(before)
          continue
        }
        if (before !== undefined) drop(before)
        const entry = create(id, config, definition, connection)
        entries.set(id, entry)
        entry.points = points.get(id) ?? 0
        show(entry)
        publish(entry)
        begin(entry)
      }
    },
    start(): void {
      if (running) return
      running = true
      for (const entry of entries.values()) begin(entry)
    },
    stop(): void {
      running = false
      for (const entry of entries.values()) halt(entry)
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
