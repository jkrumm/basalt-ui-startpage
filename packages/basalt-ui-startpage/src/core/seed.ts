import { createRegistry } from './check.ts'
import { API_VERSION } from './config.ts'
import type { Connections, Dashboard } from './config.ts'
import type { ItemState, ListItem, MachineItem, MeterItem, StatItem, StatusItem } from './shapes.ts'
import { snapshotPages } from './snapshot.ts'
import type { Envelope, Snapshot, SourceState } from './snapshot.ts'
import { widgets } from './widget.ts'

// An invented page that uses every shape and every widget type: for tests, the demo and a server with no files yet.
// Nothing in it exists. The names are words, the addresses are under example.com.

export interface Seed {
  readonly dashboard: Dashboard
  readonly connections: Connections
  readonly snapshot: Snapshot
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const connections: Connections = {
  apiVersion: API_VERSION,
  connections: {
    monitor: {
      type: 'uptime-kuma',
      url: 'https://status.example.com',
      auth: { basic: { user: '', password: '${env:MONITOR_KEY}' } },
    },
    telemetry: {
      type: 'clickhouse',
      url: 'https://telemetry.example.com',
      auth: { basic: { user: 'reader', password: '${file:/run/secrets/telemetry}' } },
    },
    queue: {
      type: 'http',
      url: 'https://queue.example.com',
      auth: { bearer: '${env:QUEUE_TOKEN}' },
    },
    limits: { type: 'command', command: ['limits', '--json'] },
  },
}

const dashboard: Dashboard = {
  apiVersion: API_VERSION,
  sources: {
    apps: { type: 'uptime-kuma', use: 'monitor', every: '60s' },
    machines: {
      type: 'clickhouse',
      use: 'telemetry',
      every: '60s',
      preset: 'hosts',
      shape: 'machine',
    },
    limits: {
      type: 'command',
      use: 'limits',
      every: '5m',
      staleAfter: '30m',
      shape: 'meter',
      map: 'limits[].{id: id, label: name, value: used, max: total, unit: unit, target: pace, resetsAt: reset}',
    },
    queue: {
      type: 'http',
      use: 'queue',
      path: '/v1/figures',
      every: '30s',
      shape: 'stat',
      map: 'figures[].{id: id, label: name, value: count}',
    },
    jobs: {
      type: 'http',
      use: 'queue',
      path: '/v1/jobs',
      every: '30s',
      shape: 'list',
      map: 'jobs[].{id: id, label: title, value: state, at: started}',
    },
    news: { type: 'feed', every: '15m', feeds: ['https://news.example.com/feed.xml'] },
  },
  pages: [
    {
      id: 'home',
      title: 'Home',
      sections: [
        {
          id: 'top',
          span: 12,
          widgets: [
            {
              id: 'search',
              type: 'search',
              engine: 'https://search.example.com/?q={query}',
              bangs: {
                docs: 'https://docs.example.com/search?q={query}',
                code: 'https://git.example.com/search?q={query}',
              },
            },
            { id: 'clock', type: 'clock', zones: [{ label: 'Tokyo', zone: 'Asia/Tokyo' }] },
          ],
        },
        {
          id: 'apps',
          title: 'Apps',
          span: 8,
          widgets: [
            {
              id: 'apps',
              type: 'apps',
              source: 'apps',
              link: 'https://status.example.com',
              pinned: ['photos', 'music', 'files', 'notes', 'wiki', 'git', 'builds', 'recipes'],
            },
          ],
        },
        {
          id: 'machines',
          title: 'Machines',
          span: 4,
          widgets: [{ id: 'machines', type: 'machines', source: 'machines' }],
        },
        {
          id: 'limits',
          title: 'Limits',
          span: 8,
          widgets: [{ id: 'limits', type: 'limits', source: 'limits' }],
        },
        {
          id: 'queue',
          title: 'Queue',
          span: 4,
          widgets: [{ id: 'queue', type: 'figures', source: 'queue', series: true }],
        },
        {
          id: 'uptime',
          title: 'Uptime',
          span: 12,
          widgets: [{ id: 'uptime', type: 'uptime', source: 'apps' }],
        },
        {
          id: 'news',
          title: 'News',
          span: 8,
          widgets: [{ id: 'news', type: 'feed', source: 'news', limit: 6, images: true }],
        },
        {
          id: 'links',
          title: 'Links',
          span: 4,
          widgets: [
            {
              id: 'jobs',
              type: 'list',
              source: 'jobs',
              title: 'Jobs',
              link: 'https://queue.example.com/jobs',
              limit: 5,
            },
            {
              id: 'links',
              type: 'links',
              items: [
                {
                  label: 'Docs',
                  link: 'https://docs.example.com',
                  icon: 'book-open',
                  group: 'Work',
                },
                {
                  label: 'Board',
                  link: 'https://board.example.com',
                  icon: 'kanban',
                  group: 'Work',
                },
                { label: 'Weather', link: 'https://weather.example.com', icon: 'cloud-sun' },
              ],
            },
          ],
        },
      ],
    },
  ],
}

const APPS: readonly (readonly [group: string, apps: readonly (readonly [string, string])[]])[] = [
  [
    'Media',
    [
      ['Photos', 'image'],
      ['Music', 'music'],
      ['Films', 'film'],
      ['Books', 'library'],
      ['Radio', 'radio'],
    ],
  ],
  [
    'Home',
    [
      ['Files', 'folder'],
      ['Notes', 'notebook'],
      ['Wiki', 'book-open'],
      ['Recipes', 'chef-hat'],
      ['Garden', 'sprout'],
    ],
  ],
  [
    'Work',
    [
      ['Git', 'git-branch'],
      ['Builds', 'hammer'],
      ['Packages', 'package'],
      ['Board', 'kanban'],
      ['Chat', 'message-circle'],
    ],
  ],
  [
    'System',
    [
      ['Backups', 'archive'],
      ['Mail', 'mail'],
      ['Router', 'router'],
      ['Printer', 'printer'],
      ['Sensors', 'thermometer'],
    ],
  ],
]
const DOWN = 'recipes'
const TICKS = 30
const POINTS = 24

/** The invented page as it is at `now`: one app down, everything else well, every source in `state`. */
export function seedPage(now: Date, state: SourceState = 'fresh'): Seed {
  const pages = snapshotPages(dashboard, createRegistry({ sources: [], widgets }))
  return ownCopy({
    dashboard,
    connections,
    snapshot: {
      apiVersion: API_VERSION,
      rev: 'seed',
      pages,
      sources: seedSources(now.getTime(), state),
      problems: [],
    },
  })
}

/** Every caller gets its own page, so a demo may move the values of one. */
function ownCopy(seed: Seed): Seed {
  return JSON.parse(JSON.stringify(seed)) as Seed
}

function seedSources(now: number, state: SourceState): Snapshot['sources'] {
  // Data of a stale or failing source is older than the staleAfter of each.
  const read = state === 'stale' || state === 'error' ? now - 2 * HOUR : now
  const at = iso(read)
  const cause = 'no answer within 5 s'

  function envelope<S extends Envelope['shape'], Data>(shape: S, staleAfter: number, data: Data) {
    const common = { shape, staleAfter }
    if (state === 'loading') {
      return { ...common, state, data: null, at: null, error: null }
    }
    if (state === 'error') return { ...common, state, data, at, error: cause }
    return { ...common, state, data, at, error: null }
  }

  return {
    apps: envelope('status', 3 * MINUTE, seedApps(read)),
    machines: envelope('machine', 3 * MINUTE, seedMachines(read)),
    limits: envelope('meter', 30 * MINUTE, seedLimits(read)),
    queue: envelope('stat', 90_000, seedQueue()),
    jobs: envelope('list', 90_000, seedJobs(read)),
    // In state error this one never had an answer, the others keep their last good data.
    news:
      state === 'error'
        ? { shape: 'list', staleAfter: 45 * MINUTE, state, data: null, at: null, error: cause }
        : envelope('list', 45 * MINUTE, seedNews(read)),
  }
}

function iso(time: number): string {
  return new Date(time).toISOString()
}

function seedApps(now: number): StatusItem[] {
  return APPS.flatMap(([group, apps], g) =>
    apps.map(([label, icon], a): StatusItem => {
      const id = label.toLowerCase()
      const down = id === DOWN
      const series = Array.from({ length: TICKS }, (_, day): ItemState => {
        if (down && day === TICKS - 1) return 'down'
        return (day + g * 7 + a * 5) % 41 === 12 ? 'warn' : 'ok'
      })
      return {
        id,
        label,
        state: down ? 'down' : 'ok',
        since: iso(down ? now - 42 * MINUTE : now - (9 + g * 5 + a) * DAY),
        link: `https://${id}.example.com`,
        icon,
        group,
        ...(!down && { latency: 18 + g * 23 + a * 9 }),
        uptime: down ? 98.7 : 99.9,
        series,
      }
    }),
  )
}

function seedMachines(now: number): MachineItem[] {
  const at = iso(now)
  return [
    { id: 'alder', label: 'Alder', state: 'ok', at, cpu: 14, memory: 52, disk: 61 },
    { id: 'birch', label: 'Birch', state: 'ok', at, cpu: 37, memory: 68, disk: 44 },
    { id: 'cedar', label: 'Cedar', state: 'ok', at, cpu: 6, memory: 31, disk: 72, note: 'Backups' },
    { id: 'dogwood', label: 'Dogwood', state: 'ok', at, cpu: 22, memory: 45, disk: 18 },
  ]
}

function seedLimits(now: number): MeterItem[] {
  return [
    {
      id: 'assistant-hours',
      label: 'Assistant, 5 hours',
      value: 38,
      max: 100,
      unit: '%',
      target: 55,
      resetsAt: iso(now + 135 * MINUTE),
    },
    {
      id: 'assistant-week',
      label: 'Assistant, week',
      value: 81,
      max: 100,
      unit: '%',
      target: 64,
      resetsAt: iso(now + 60 * HOUR),
    },
    {
      id: 'build-minutes',
      label: 'Build minutes',
      value: 1240,
      max: 3000,
      unit: 'min',
      target: 1500,
      resetsAt: iso(now + 15 * DAY),
    },
    { id: 'storage', label: 'Storage', value: 640, max: 1000, unit: 'GB' },
  ]
}

function seedQueue(): StatItem[] {
  const wave = (base: number, swing: number, last: number) =>
    Array.from({ length: POINTS }, (_, hour) =>
      hour === POINTS - 1 ? last : base + ((hour * 5) % swing),
    )
  return [
    { id: 'waiting', label: 'Waiting', value: 7, trend: -2, series: wave(5, 6, 7) },
    { id: 'running', label: 'Running', value: 3, trend: 0, series: wave(2, 3, 3) },
    { id: 'done', label: 'Done today', value: 46, trend: 9, series: wave(30, 12, 46) },
    { id: 'wait', label: 'Longest wait', value: 12, unit: 'min', trend: 4, series: wave(6, 7, 12) },
  ]
}

function seedJobs(now: number): ListItem[] {
  const jobs = [
    ['Resize the photos', 'running', 4],
    ['Index the wiki', 'running', 11],
    ['Nightly backup', 'running', 26],
    ['Send the digest', 'waiting', 31],
    ['Clean the cache', 'waiting', 47],
  ] as const
  return jobs.map(([label, value, minutes], index) => ({
    id: `job-${index + 1}`,
    label,
    value,
    link: `https://queue.example.com/jobs/${index + 1}`,
    at: iso(now - minutes * MINUTE),
  }))
}

function seedNews(now: number): ListItem[] {
  const entries = [
    ['A smaller build for the photo app', 'Release notes', 2],
    ['How we moved a wiki in one evening', 'Field notes', 5],
    ['Version 4 of the package registry', 'Release notes', 9],
    ['Reading sensors without a cloud', 'Workshop', 21],
    ['What a year of backups taught us', 'Field notes', 30],
    ['Building a quiet rack', 'Workshop', 52],
  ] as const
  return entries.map(([label, detail, hours], index) => ({
    id: `entry-${index + 1}`,
    label,
    detail,
    link: `https://news.example.com/${index + 1}`,
    at: iso(now - hours * HOUR),
    ...(detail === 'Workshop' && { image: `https://news.example.com/${index + 1}.jpg` }),
  }))
}
