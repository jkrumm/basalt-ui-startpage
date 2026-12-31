import {
  createRegistry,
  defineSource,
  durationMs,
  seedPage,
  SHAPES,
  widgets,
  type ItemState,
  type StatItem,
  type StatusItem,
} from 'basalt-ui-startpage/core'
import { sources } from 'basalt-ui-startpage/node'
import { Database } from 'bun:sqlite'
import { manualClock } from 'basalt-server/test'
import { afterAll, expect, test } from 'bun:test'
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { createHistory, HISTORY_FILE } from '../src/history.ts'
import { inventedPage } from '../src/invented.ts'
import { createPage } from '../src/page.ts'
import { fakeTime, pageOf, START } from './fakes.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const folders: string[] = []
afterAll(() => Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true }))))

async function newFolder() {
  const folder = await mkdtemp(join(tmpdir(), 'startpage-'))
  folders.push(folder)
  return folder
}

/** A history on a clock the test sets; nothing is written until it says flush. */
function setup(folder?: string) {
  const clock = manualClock(START)
  const reports: string[] = []
  const history = createHistory({
    ...(folder !== undefined && { folder }),
    schedule: () => () => {},
    now: clock.now,
    report: (message) => reports.push(message),
  })
  return { clock, history, reports }
}

const app = (state: ItemState): StatusItem => ({ id: 'wiki', label: 'Wiki', state })
const figure = (value: number): StatItem => ({ id: 'waiting', label: 'Waiting', value })

/** Reads every minute for `minutes`, writing as it goes. */
function run(
  { clock, history }: ReturnType<typeof setup>,
  minutes: number,
  state: ItemState,
  value = 1,
) {
  for (let minute = 0; minute < minutes; minute += 1) {
    history.record('apps', 'status', [app(state)], clock.now())
    history.record('queue', 'stat', [figure(value)], clock.now())
    history.flush()
    clock.advance(MINUTE)
  }
}

const strip = (history: ReturnType<typeof setup>['history']) =>
  history.show('apps', 'status', [app('ok')], 30)[0] as StatusItem

test('an outage of five minutes is still visible after a day', () => {
  const t = setup()
  run(t, 60, 'ok')
  run(t, 5, 'down')
  run(t, 25 * 60, 'ok')
  const { series, uptime } = strip(t.history)
  expect(series).toHaveLength(30)
  expect(series?.slice(-3)).toEqual(['unknown', 'down', 'ok'])
  // 5 of 1565 minutes, cut and not rounded.
  expect(uptime).toBe(99.68)
  expect(t.reports).toEqual([])
})

test('samples roll up into hours after a day, and hours go after thirty days', async () => {
  const folder = await newFolder()
  const t = setup(folder)
  const rows = () => {
    const db = new Database(join(folder, HISTORY_FILE), { readonly: true })
    const count = (table: string) =>
      db.query<{ n: number }, []>(`SELECT count(*) AS n FROM ${table}`).get()?.n
    const counted = { series: count('series'), raw: count('raw'), hourly: count('hourly') }
    db.close()
    return counted
  }
  run(t, 60, 'ok', 3)
  run(t, 1, 'ok', 9)
  expect(rows()).toEqual({ series: 2, raw: 122, hourly: 0 })
  t.clock.advance(25 * HOUR)
  t.history.flush()
  expect(rows()).toEqual({ series: 2, raw: 0, hourly: 4 })
  t.clock.advance(31 * DAY)
  t.history.flush()
  expect(rows()).toEqual({ series: 0, raw: 0, hourly: 0 })
})

test('figures carry the last value of each hour and the change against a day before', () => {
  const t = setup()
  for (let hour = 0; hour < 30; hour += 1) {
    run(t, 1, 'ok', 100)
    t.clock.advance(29 * MINUTE)
    run(t, 1, 'ok', hour)
    t.clock.advance(29 * MINUTE)
  }
  t.clock.advance(-HOUR)
  const [item] = t.history.show('queue', 'stat', [figure(29)], 24) as StatItem[]
  expect(item?.series).toEqual(Array.from({ length: 24 }, (_, index) => index + 6))
  expect(item?.trend).toBe(24)
})

test('a sample that waits for its batch is already shown, and no points means no series', () => {
  const t = setup()
  t.history.record('apps', 'status', [app('down')], t.clock.now())
  expect(strip(t.history).series?.at(-1)).toBe('down')
  expect(t.history.show('apps', 'status', [app('ok')], 0)[0]).toEqual({ ...app('ok'), uptime: 0 })
})

test('what a source says itself stays', () => {
  const t = setup()
  run(t, 2, 'down')
  const said = { ...app('ok'), uptime: 50, series: ['warn', 'ok'] satisfies ItemState[] }
  expect(t.history.show('apps', 'status', [said], 30)).toEqual([said])
  expect(t.history.show('apps', 'status', [said], 0)[0]).not.toHaveProperty('series')
})

test('a broken file starts anew and a deleted one is made again', async () => {
  const folder = await newFolder()
  const file = join(folder, HISTORY_FILE)
  await writeFile(
    file,
    'not a database, only text that is long enough to have a header of 100 bytes'.repeat(4),
  )
  const t = setup(folder)
  run(t, 1, 'down')
  expect(strip(t.history).series?.at(-1)).toBe('down')
  expect(t.reports).toEqual(['the history file is broken, starting anew'])
  expect((await stat(file)).mode & 0o777).toBe(0o600)

  await Promise.all((await readdir(folder)).map((name) => rm(join(folder, name))))
  run(t, 1, 'ok')
  expect((await readdir(folder)).includes(HISTORY_FILE)).toBe(true)
  expect(strip(t.history).series?.at(-1)).toBe('ok')
  t.history.close()
})

test('a file that cannot be opened is reported and nothing throws', async () => {
  const folder = await newFolder()
  await writeFile(join(folder, 'taken'), '')
  const t = setup(join(folder, 'taken'))
  run(t, 1, 'ok')
  expect(t.history.show('apps', 'status', [app('ok')], 30)).toEqual([app('ok')])
  expect(t.reports.length).toBeGreaterThan(0)
})

test('a widget that starts asking gets the series at once, without another read', async () => {
  const time = fakeTime()
  let reads = 0
  const source = defineSource({
    type: 'apps',
    shapes: ['status'],
    settings: z.object({}),
    every: '60s',
    example: { type: 'apps' },
    fetch() {
      reads += 1
      return Promise.resolve([app('down')])
    },
  })
  const registry = createRegistry({ sources: [source], widgets })
  const page = createPage({
    definitions: registry.sources,
    widgets: registry.widgets,
    http: () => () => Promise.reject(new Error('no network in a test')),
    restored: new Map(),
    now: time.now,
    schedule: time.schedule,
    save: () => {},
    history: createHistory({ schedule: time.schedule, now: time.now, report: () => {} }),
  })
  const drawnBy = (type: string) => {
    const loaded = pageOf({ apps: { type: 'apps' } }, type)
    const widget = { id: type, type, source: 'apps' }
    loaded.dashboard.pages = [{ id: 'home', sections: [{ id: 'a', span: 12, widgets: [widget] }] }]
    page.load(loaded)
    return (page.snapshot().sources['apps']?.data as StatusItem[] | null)?.[0]?.series
  }
  drawnBy('apps')
  page.start()
  await time.pass(0)
  expect(drawnBy('apps')).toBeUndefined()
  expect(drawnBy('uptime')?.at(-1)).toBe('down')
  expect(drawnBy('apps')).toBeUndefined()
  expect(reads).toBe(1)
  page.stop()
})

test('a status page filtered to what is not up gets no uptime from the history', async () => {
  const time = fakeTime()
  let status = 1
  const answers: Record<string, () => unknown> = {
    '/api/status-page/home': () => ({
      publicGroupList: [{ name: '', monitorList: [{ id: 1, name: 'Wiki' }] }],
    }),
    '/api/status-page/heartbeat/home': () => ({ heartbeatList: { '1': [{ status }] } }),
  }
  const registry = createRegistry({ sources, widgets })
  const history = createHistory({ schedule: time.schedule, now: time.now, report: () => {} })
  const page = createPage({
    definitions: registry.sources,
    widgets: registry.widgets,
    http: () => (path) => Promise.resolve(Response.json(answers[path]?.())),
    restored: new Map(),
    now: time.now,
    schedule: time.schedule,
    save: () => {},
    history,
  })
  const loaded = pageOf({ apps: { type: 'uptime-kuma', page: 'home' } }, 'uptime')
  loaded.dashboard.pages = [
    {
      id: 'home',
      sections: [{ id: 'a', span: 12, widgets: [{ id: 'up', type: 'uptime', source: 'apps' }] }],
    },
  ]
  loaded.connections.connections = {
    kuma: { type: 'uptime-kuma', url: 'https://status.example.com' },
  }
  loaded.dashboard.sources['apps']!.use = 'kuma'
  page.load(loaded)
  page.start()
  // Listed whole and up, then filtered: what was recorded before says nothing about this list.
  await time.pass(60 * MINUTE)
  loaded.dashboard.sources['apps'] = { ...loaded.dashboard.sources['apps']!, notUp: true }
  page.load(loaded)
  // Up for an hour, then down for a minute: the list holds it only now.
  await time.pass(60 * MINUTE)
  status = 0
  await time.pass(MINUTE)
  // No series and no uptime; only the moment it came into the list.
  const listed = page.snapshot().sources['apps']?.data
  expect(listed).toEqual([{ id: '1', label: 'Wiki', state: 'down', since: expect.any(String) }])
  // Listed whole again, a minute later: nothing of the filtered time counts against it.
  await time.pass(MINUTE)
  status = 1
  loaded.dashboard.sources['apps'] = { type: 'uptime-kuma', use: 'kuma', page: 'home' }
  page.load(loaded)
  await time.pass(MINUTE)
  expect(page.snapshot().sources['apps']?.data).toMatchObject([{ id: '1', uptime: 100 }])
  page.stop()
})

/** The invented page without what its sources make up about the past: the history has to say it. */
const pastless = defineSource({
  type: 'invented',
  shapes: SHAPES,
  settings: z.object({ source: z.string() }),
  every: '60s',
  example: { type: 'invented', source: 'apps', shape: 'status' },
  fetch({ now, settings }) {
    const data: readonly object[] = seedPage(now).snapshot.sources[settings.source]?.data ?? []
    return Promise.resolve(
      data.map((item) => {
        const {
          series: _series,
          uptime: _uptime,
          trend: _trend,
          ...rest
        } = item as StatusItem & StatItem
        return rest as StatusItem
      }),
    )
  },
})

test('thirty days of the invented page stay under 50 MB and its snapshot under 60 KB of gzip', async () => {
  const folder = await newFolder()
  const t = setup(folder)
  const { dashboard, snapshot } = seedPage(t.clock.now())
  // Each source at its own clock, keyed as the collector keys it.
  const sources = Object.entries(snapshot.sources).map(([id, { shape, data }]) => ({
    key: JSON.stringify([id, 'invented', shape]),
    shape,
    data: data ?? [],
    every: durationMs(dashboard.sources[id]?.every ?? '60s'),
  }))
  // A day more than is kept, so pruning is part of what is measured.
  for (let ms = 0; ms < 31 * DAY; ms += 30_000) {
    for (const { key, shape, data, every } of sources) {
      if (ms % every === 0) t.history.record(key, shape, data, t.clock.now())
    }
    if (ms % (10 * MINUTE) === 0) t.history.flush()
    t.clock.advance(30_000)
  }
  t.history.flush()
  const sizes = await Promise.all(
    (await readdir(folder)).map(async (name) => (await stat(join(folder, name))).size),
  )
  const bytes = sizes.reduce((sum, size) => sum + size, 0)
  expect(bytes).toBeLessThan(50_000_000)

  const time = fakeTime()
  const registry = createRegistry({ sources: [pastless], widgets })
  const page = createPage({
    definitions: registry.sources,
    widgets: registry.widgets,
    http: () => () => Promise.reject(new Error('no network in a test')),
    restored: new Map(),
    now: t.clock.now,
    schedule: time.schedule,
    save: () => {},
    history: t.history,
  })
  page.load(inventedPage(t.clock.now()))
  page.start()
  await time.pass(0)
  const served = page.snapshot()
  page.stop()
  const apps = served.sources['apps']?.data as StatusItem[]
  const queue = served.sources['queue']?.data as StatItem[]
  expect(apps[0]?.series).toHaveLength(30)
  expect(apps[0]?.series?.[0]).toBe('ok')
  expect(queue[0]?.series).toHaveLength(24)
  expect(queue[0]?.trend).toBe(0)
  expect(Bun.gzipSync(JSON.stringify(served)).byteLength).toBeLessThan(60_000)
  t.history.close()
  // A month of readings of every source is replayed, which a busy host stretches.
}, 240_000)

const iso = (ms: number) => new Date(ms).toISOString()
const BEGAN = new Date(START).getTime()

test('says when an item was off: exact for the last day, and an incident that lasts has no end', () => {
  const t = setup()
  run(t, 10, 'ok')
  run(t, 5, 'down')
  run(t, 10, 'ok')
  run(t, 3, 'warn')
  expect(strip(t.history).incidents).toEqual([
    { from: iso(BEGAN + 10 * MINUTE), to: iso(BEGAN + 15 * MINUTE), state: 'down' },
    { from: iso(BEGAN + 25 * MINUTE), state: 'warn' },
  ])
})

test('an incident older than a day is known by the hour', () => {
  const t = setup()
  // The hour the outage falls in.
  const hour = Math.floor((BEGAN + HOUR) / HOUR) * HOUR
  run(t, 60, 'ok')
  run(t, 5, 'down')
  run(t, 26 * 60, 'ok')
  expect(strip(t.history).incidents).toEqual([
    {
      from: iso(hour),
      to: iso(hour + HOUR),
      state: 'down',
      byHour: true,
    },
  ])
})

test('one that began in the hours and ends in the samples is one, and known by the hour', () => {
  const t = setup()
  run(t, 30 * 60, 'down')
  run(t, 30, 'ok')
  expect(strip(t.history).incidents).toEqual([
    {
      from: iso(Math.floor(BEGAN / HOUR) * HOUR),
      to: iso(BEGAN + 30 * 60 * MINUTE),
      state: 'down',
      byHour: true,
    },
  ])
})

test('nothing off says no incidents, and a source that tells its past gets none derived', () => {
  const t = setup()
  run(t, 30, 'ok')
  expect(strip(t.history).incidents).toEqual([])
  const said = { ...app('ok'), series: ['down' as const] }
  expect((t.history.show('apps', 'status', [said], 30)[0] as StatusItem).incidents).toBeUndefined()
})
