/**
 * What the figures and states were, per item, in one SQLite file: every sample for a day, then one row per hour for
 * thirty days. Samples are written in batches, old ones prune themselves, and a lost or broken file starts anew. The
 * page works without it: a read that fails gives no history, never an invented one.
 */
import { openSqlite } from 'basalt-server/sqlite'
import type { Database } from 'bun:sqlite'
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  INCIDENTS_MAX,
  type Incident,
  type ItemState,
  type Shape,
  type ShapeItem,
  type StatItem,
  type StatusItem,
} from 'basalt-ui-startpage/core'
import type { Schedule } from './schedule.ts'

export const HISTORY_FILE = 'history.sqlite'

/** Sources answer one after another; one transaction takes what arrived in this time. */
const WRITE_AFTER_MS = 10_000
const HOUR = 3_600_000
const RAW_HOURS = 24
const KEPT_DAYS = 30
const KEPT_HOURS = KEPT_DAYS * 24
const VERSION = 1

/** Higher is worse, so the worst state of a time is its maximum. A measured state outranks paused and unknown. */
const RANKS: readonly ItemState[] = ['unknown', 'paused', 'ok', 'warn', 'down']
const rankOf = (state: ItemState) => RANKS.indexOf(state)
const OK = rankOf('ok')
const WARN = rankOf('warn')
const DOWN = rankOf('down')
const STATE = 'state'

type Sample = {
  readonly source: string
  readonly item: string
  readonly metric: string
  readonly value: number
  readonly at: number
}

/** The numbers and the state of one item. A list holds neither, a forecast none to remember. */
function measuresOf(shape: Shape, item: ShapeItem): [metric: string, value: number | undefined][] {
  if (shape === 'list' || shape === 'weather' || shape === 'quote') return []
  const { state, latency, cpu, memory, disk, value } = item as Partial<
    Record<'latency' | 'cpu' | 'memory' | 'disk' | 'value', number>
  > & { state?: ItemState }
  return [
    [STATE, state === undefined ? undefined : rankOf(state)],
    ['value', typeof value === 'number' ? value : undefined],
    ['latency', latency],
    ['cpu', cpu],
    ['memory', memory],
    ['disk', disk],
  ]
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS series (
    id INTEGER PRIMARY KEY, source TEXT NOT NULL, item TEXT NOT NULL, metric TEXT NOT NULL,
    UNIQUE (source, item, metric)
  );
  CREATE TABLE IF NOT EXISTS raw (
    series INTEGER NOT NULL, at INTEGER NOT NULL, value REAL NOT NULL, PRIMARY KEY (series, at)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS hourly (
    series INTEGER NOT NULL, hour INTEGER NOT NULL, last REAL NOT NULL, worst REAL NOT NULL,
    up INTEGER NOT NULL, down INTEGER NOT NULL, PRIMARY KEY (series, hour)
  ) WITHOUT ROWID;
  PRAGMA user_version = ${VERSION};
`

/** Whole hours of raw samples become one row each; what is older than thirty days goes. */
const ROLL_UP = `
  INSERT INTO hourly (series, hour, last, worst, up, down)
  SELECT series, at / ${HOUR} AS slot,
    (SELECT value FROM raw AS later
      WHERE later.series = raw.series AND later.at < (raw.at / ${HOUR} + 1) * ${HOUR}
      ORDER BY later.at DESC LIMIT 1),
    max(value), sum(value IN (${OK}, ${WARN})), sum(value = ${DOWN})
  FROM raw WHERE at < ?1 GROUP BY series, slot
  ON CONFLICT (series, hour) DO UPDATE SET
    last = excluded.last, worst = max(worst, excluded.worst), up = up + excluded.up, down = down + excluded.down
`

/** The states of a source per day, the newest day 0: the hours already rolled up and the samples of the last day. */
const DAYS = `
  WITH wanted AS (SELECT id, item FROM series WHERE source = ?1 AND metric = '${STATE}'),
  points AS (
    SELECT series, hour, worst, up, down FROM hourly WHERE series IN (SELECT id FROM wanted) AND hour > ?2 - ${KEPT_HOURS}
    UNION ALL
    SELECT series, at / ${HOUR}, value, value IN (${OK}, ${WARN}), value = ${DOWN} FROM raw
    WHERE series IN (SELECT id FROM wanted)
  )
  SELECT item, max(0, (?2 - hour) / 24) AS day, max(worst) AS worst, sum(up) AS up, sum(down) AS down
  FROM points JOIN wanted ON wanted.id = points.series
  WHERE hour > ?2 - ${KEPT_HOURS}
  GROUP BY item, day
`

/** The hours of a source in which an item was off at least once, oldest first. */
const BAD_HOURS = `
  WITH wanted AS (SELECT id, item FROM series WHERE source = ?1 AND metric = '${STATE}')
  SELECT item, hour, worst, last FROM hourly JOIN wanted ON wanted.id = hourly.series
  WHERE hour > ?2 - ${KEPT_HOURS} AND worst >= ${WARN} ORDER BY hour
`

/** The samples of the last day that say when an item was off: the first one, each one off and the one after it. */
const BAD_SAMPLES = `
  WITH wanted AS (SELECT id, item FROM series WHERE source = ?1 AND metric = '${STATE}')
  SELECT item, at, value FROM (
    SELECT series, at, value, lag(value) OVER (PARTITION BY series ORDER BY at) AS before FROM raw
    WHERE series IN (SELECT id FROM wanted)
  ) JOIN wanted ON wanted.id = series
  WHERE before IS NULL OR before >= ${WARN} OR value >= ${WARN} ORDER BY at
`

/** The values of a source over the last day and the hour before it, oldest first: the last of an hour wins. */
const HOURS = `
  WITH wanted AS (SELECT id, item FROM series WHERE source = ?1 AND metric = 'value')
  SELECT item, hour, value FROM (
    SELECT series, hour, last AS value, hour * ${HOUR} AS at FROM hourly
    WHERE series IN (SELECT id FROM wanted) AND hour >= ?2 - 24
    UNION ALL
    SELECT series, at / ${HOUR}, value, at FROM raw
    WHERE series IN (SELECT id FROM wanted) AND at >= (?2 - 24) * ${HOUR}
  ) JOIN wanted ON wanted.id = series ORDER BY at
`

const BROKEN = /^SQLITE_(CORRUPT|NOTADB)/

function isBroken(error: unknown): boolean {
  return error instanceof Error && 'code' in error && BROKEN.test(String(error.code))
}

function open(file: string): Database {
  if (file !== ':memory:') {
    // Only its owner reads it; SQLite gives its journal files the mode of the database.
    closeSync(openSync(file, 'a', 0o600))
    chmodSync(file, 0o600)
  }
  // Its statements run on the server's own thread: a lock another process holds is waited for briefly.
  const db = openSqlite(file, { busyTimeoutMs: 1000, foreignKeys: false })
  try {
    const version = db.query<{ user_version: number }, []>('PRAGMA user_version').get()
    const check = db.query<{ quick_check: string }, []>('PRAGMA quick_check(1)').get()
    if (check?.quick_check !== 'ok' || ![0, VERSION].includes(version?.user_version ?? -1)) {
      throw Object.assign(new Error('not a history file of this version'), {
        code: 'SQLITE_NOTADB',
      })
    }
    db.run('PRAGMA synchronous = NORMAL')
    db.run(SCHEMA)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

/** One state read at a moment, or what an hour of them was: its worst and its last. */
type Point = {
  readonly at: number
  readonly value: number
  /** Given for an hour, whose times are only known to the hour. */
  readonly last?: number
}

type Span = { from: number; to?: number; worst: number; byHour: boolean }

/**
 * When an item was off, from its points oldest first. A run of samples lasts from the first one off to the first one that
 * is not; an hour in which it was off counts whole, and hours that touch are one.
 */
function spansOf(points: readonly Point[]): Span[] {
  const spans: Span[] = []
  let open: (Span & { until?: number }) | undefined
  const close = (to: number | undefined) => {
    if (open === undefined) return
    const { until: _until, ...span } = open
    open = undefined
    const next = { ...span, ...(to !== undefined && { to }) }
    const before = spans.at(-1)
    if (before?.to === undefined || next.from > before.to) {
      spans.push(next)
      return
    }
    delete before.to
    Object.assign(before, {
      ...(next.to !== undefined && { to: next.to }),
      worst: Math.max(before.worst, next.worst),
      byHour: before.byHour || next.byHour,
    })
  }
  for (const { at, value, last } of points) {
    const hourly = last !== undefined
    // An incident still open from an hour goes on only into what follows it at once.
    if (open?.until !== undefined && at >= open.until + (hourly ? 1 : HOUR)) close(open.until)
    if (value < WARN) {
      close(at)
      continue
    }
    open ??= { from: at, worst: value, byHour: hourly }
    open.worst = Math.max(open.worst, value)
    if (!hourly) delete open.until
    else {
      open.until = at + HOUR
      if (last < WARN) close(open.until)
    }
  }
  close(open?.until)
  return spans
}

/** The newest incidents of the kept days, oldest first. */
function incidentsOf(points: readonly Point[], now: number): Incident[] {
  return spansOf(points.toSorted((a, b) => a.at - b.at))
    .filter(({ to }) => to === undefined || to > now - KEPT_HOURS * HOUR)
    .slice(-INCIDENTS_MAX)
    .map(({ from, to, worst, byHour }) => ({
      from: new Date(from).toISOString(),
      ...(to !== undefined && { to: new Date(to).toISOString() }),
      state: worst === DOWN ? 'down' : 'warn',
      ...(byHour && { byHour }),
    }))
}

export function createHistory(options: {
  /** Left out: kept in memory, gone with the process. */
  readonly folder?: string
  readonly schedule: Schedule
  readonly now: () => Date
  /** A read or write that failed. The server goes on without it. */
  readonly report: (message: string, error: unknown) => void
}) {
  const { folder, now, report } = options
  const file = folder === undefined ? ':memory:' : join(folder, HISTORY_FILE)
  let db: Database | undefined
  let pending: Sample[] = []
  let cancel: (() => void) | undefined
  /** The hour the last pruning ran in. */
  let prunedIn = -1
  let closed = false

  function discard(): void {
    db?.close()
    db = undefined
    prunedIn = -1
    if (file === ':memory:') return
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(file + suffix, { force: true })
  }

  /** The open database; a file that was deleted or is broken is begun again. */
  function database(): Database {
    if (db !== undefined && (file === ':memory:' || existsSync(file))) return db
    if (db !== undefined) discard()
    if (folder !== undefined) mkdirSync(folder, { recursive: true, mode: 0o700 })
    try {
      db = open(file)
    } catch (error) {
      if (!isBroken(error)) throw error
      report('the history file is broken, starting anew', error)
      discard()
      db = open(file)
    }
    return db
  }

  function attempt<T>(message: string, run: (db: Database) => T): T | undefined {
    try {
      return run(database())
    } catch (error) {
      report(message, error)
      if (!isBroken(error)) return undefined
      try {
        discard()
      } catch (cause) {
        report('the broken history file could not be removed', cause)
      }
      return undefined
    }
  }

  function prune(db: Database, at: number): void {
    const hour = Math.floor(at / HOUR)
    if (hour === prunedIn) return
    const rawFrom = (hour - RAW_HOURS) * HOUR
    db.transaction(() => {
      db.query(ROLL_UP).run(rawFrom)
      db.query('DELETE FROM raw WHERE at < ?1').run(rawFrom)
      db.query('DELETE FROM hourly WHERE hour <= ?1').run(hour - KEPT_HOURS)
      db.run(
        'DELETE FROM series WHERE id NOT IN (SELECT series FROM raw UNION SELECT series FROM hourly)',
      )
    })()
    prunedIn = hour
  }

  function write(db: Database, samples: readonly Sample[]): void {
    const find = db.query<{ id: number }, [string, string, string]>(
      'SELECT id FROM series WHERE source = ?1 AND item = ?2 AND metric = ?3',
    )
    const add = db.query<{ id: number }, [string, string, string]>(
      'INSERT INTO series (source, item, metric) VALUES (?1, ?2, ?3) RETURNING id',
    )
    const insert = db.query('INSERT OR REPLACE INTO raw (series, at, value) VALUES (?1, ?2, ?3)')
    db.transaction(() => {
      for (const { source, item, metric, value, at } of samples) {
        const known = find.get(source, item, metric) ?? add.get(source, item, metric)
        if (known !== null) insert.run(known.id, at, value)
      }
    })()
  }

  /** Writes what waits. A batch that cannot be written is dropped: the next one is tried afresh. */
  function flush(): void {
    cancel?.()
    cancel = undefined
    const samples = pending
    pending = []
    if (closed) return
    attempt('the history could not be written', (db) => {
      write(db, samples)
      prune(db, now().getTime())
    })
  }

  const waiting = (source: string, metric: string) =>
    pending.filter((sample) => sample.source === source && sample.metric === metric)

  /** The points of each item that say when it was off; `undefined` when the history cannot be read. */
  function offPoints(source: string, hour: number): Map<string, Point[]> | undefined {
    const rows = attempt('the history could not be read', (db) => ({
      hours: db
        .query<{ item: string; hour: number; worst: number; last: number }, [string, number]>(
          BAD_HOURS,
        )
        .all(source, hour),
      samples: db
        .query<{ item: string; at: number; value: number }, [string]>(BAD_SAMPLES)
        .all(source),
    }))
    if (rows === undefined) return undefined
    const byItem = new Map<string, Point[]>()
    for (const { item, ...point } of [
      ...rows.hours.map(({ item, hour: at, worst, last }) => ({
        item,
        at: at * HOUR,
        value: worst,
        last,
      })),
      ...rows.samples,
      ...waiting(source, STATE),
    ]) {
      const known = byItem.get(item)
      if (known === undefined) byItem.set(item, [point])
      else known.push(point)
    }
    return byItem
  }

  function daysOf(source: string, items: readonly StatusItem[], points: number): StatusItem[] {
    const hour = Math.floor(now().getTime() / HOUR)
    const rows = attempt('the history could not be read', (db) =>
      db
        .query<
          { item: string; day: number; worst: number; up: number; down: number },
          [string, number]
        >(DAYS)
        .all(source, hour),
    )
    if (rows !== undefined) {
      // What waits for the next batch is part of the answer.
      for (const { item, value, at } of waiting(source, STATE)) {
        const day = Math.max(0, Math.floor((hour - Math.floor(at / HOUR)) / 24))
        const up = Number(value === OK || value === WARN)
        rows.push({ item, day, worst: value, up, down: Number(value === DOWN) })
      }
    }
    const byItem = Map.groupBy(rows ?? [], (row) => row.item)
    const off = points > 0 ? offPoints(source, hour) : undefined
    return items.map((item) => {
      const { series: given, ...rest } = item
      const days = byItem.get(item.id)
      const up = days?.reduce((sum, day) => sum + day.up, 0) ?? 0
      const counted = up + (days?.reduce((sum, day) => sum + day.down, 0) ?? 0)
      const worst = new Map<number, number>()
      for (const { day, worst: rank } of days ?? []) {
        worst.set(day, Math.max(rank, worst.get(day) ?? 0))
      }
      const series =
        given ??
        (days &&
          Array.from(
            { length: KEPT_DAYS },
            (_, index) => RANKS[worst.get(KEPT_DAYS - 1 - index) ?? 0] ?? 'unknown',
          ))
      return {
        ...rest,
        // Cut, not rounded: a short outage never reads as 100.
        ...(rest.uptime === undefined &&
          counted > 0 && { uptime: Math.floor((up / counted) * 10_000) / 100 }),
        ...(points > 0 && series && { series: series.slice(-points) }),
        // A source that tells its own past has the last word on when it was off, too.
        ...(given === undefined &&
          rest.incidents === undefined &&
          days !== undefined &&
          off !== undefined && {
            incidents: incidentsOf(off.get(item.id) ?? [], now().getTime()),
          }),
      }
    })
  }

  function hoursOf(source: string, items: readonly StatItem[], points: number): StatItem[] {
    const hour = Math.floor(now().getTime() / HOUR)
    const rows = attempt('the history could not be read', (db) =>
      db
        .query<{ item: string; hour: number; value: number }, [string, number]>(HOURS)
        .all(source, hour),
    )
    const byItem = new Map<string, Map<number, number>>()
    const unwritten = rows === undefined ? [] : waiting(source, 'value')
    for (const row of [
      ...(rows ?? []),
      ...unwritten.map(({ item, value, at }) => ({ item, value, hour: Math.floor(at / HOUR) })),
    ]) {
      const hours = byItem.get(row.item) ?? new Map<number, number>()
      byItem.set(row.item, hours.set(row.hour, row.value))
    }
    return items.map((item) => {
      const { series: given, ...rest } = item
      const hours = byItem.get(item.id)
      const before = hours?.get(hour - 24)
      const series =
        given ?? (hours && [...hours].filter(([at]) => at > hour - 24).map(([, value]) => value))
      return {
        ...rest,
        ...(rest.trend === undefined &&
          before !== undefined && { trend: Number((item.value - before).toPrecision(12)) }),
        ...(points > 0 && series && { series: series.slice(-points) }),
      }
    })
  }

  return {
    /** Notes what a source answered at `at`. It is on disk after the next batch. */
    record(source: string, shape: Shape, items: readonly ShapeItem[], at: Date): void {
      if (closed) return
      for (const item of items) {
        for (const [metric, value] of measuresOf(shape, item)) {
          if (value !== undefined) {
            pending.push({ source, item: item.id, metric, value, at: at.getTime() })
          }
        }
      }
      cancel ??= options.schedule(flush, WRITE_AFTER_MS)
    },
    /**
     * The items as the page shows them: with `points` past values each (none for 0), the uptime of thirty days and the
     * trend against a day before. What a source says itself stays.
     */
    show(
      source: string,
      shape: Shape,
      items: readonly ShapeItem[],
      points: number,
    ): readonly ShapeItem[] {
      if (shape === 'status') return daysOf(source, items as readonly StatusItem[], points)
      if (shape === 'stat') return hoursOf(source, items as readonly StatItem[], points)
      return items
    },
    flush,
    close(): void {
      flush()
      closed = true
      db?.close()
      db = undefined
    },
  }
}

export type History = ReturnType<typeof createHistory>
