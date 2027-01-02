import { createRegistry } from './check.ts'
import { API_VERSION } from './config.ts'
import type { Connections, Dashboard } from './config.ts'
import type {
  Incident,
  ItemState,
  ListItem,
  MachineItem,
  MeterItem,
  QuoteItem,
  RowItem,
  StatItem,
  StatusItem,
  WeatherCondition,
  WeatherItem,
} from './shapes.ts'
import { snapshotPages } from './snapshot.ts'
import type { Envelope, Snapshot, SourceState } from './snapshot.ts'
import { widgets } from './widget.ts'

// An invented page that uses every shape and every widget type: for tests, the demo and a server with no files yet.
// Nothing in it runs. The apps and subscriptions are widely known products under their own names, never a list of
// anybody's services; every address is under example.com, and the figures, jobs and news are made up.

export interface Seed {
  readonly dashboard: Dashboard
  readonly connections: Connections
  readonly snapshot: Snapshot
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Three of the machines, each with the apps it runs; `stopped` is one switched off on purpose. */
const HOSTS = [
  { source: 'alder-services', label: 'Alder', groups: ['Tools'], stopped: undefined },
  { source: 'birch-services', label: 'Birch', groups: ['Work', 'System'], stopped: undefined },
  {
    source: 'cedar-services',
    label: 'Cedar',
    groups: ['Home'],
    stopped: ['borgmatic', 'Borgmatic'],
  },
] as const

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
    ...Object.fromEntries(
      HOSTS.map(({ source, label }) => [
        source,
        { type: 'uptime-kuma', use: 'monitor', every: '60s', groups: [label] },
      ]),
    ),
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
      map: 'limits[].{id: id, group: plan, icon: icon, label: name, value: used, max: total, unit: unit, target: pace, resetsAt: reset}',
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
    mail: {
      type: 'http',
      use: 'queue',
      path: '/v1/mail',
      every: '1m',
      shape: 'list',
      map: 'mails[].{id: id, label: subject, detail: from, at: received}',
    },
    videos: { type: 'feed', every: '15m', feeds: ['https://videos.example.com/feed.xml'] },
    news: { type: 'feed', every: '15m', feeds: ['https://news.example.com/feed.xml'] },
    releases: { type: 'feed', every: '1h', feeds: ['https://releases.example.com/feed.xml'] },
    workshop: { type: 'feed', every: '1h', feeds: ['https://workshop.example.com/feed.xml'] },
    reading: { type: 'feed', every: '1h', feeds: ['https://reading.example.com/feed.xml'] },
    markets: {
      type: 'http',
      use: 'queue',
      path: '/v1/markets',
      every: '5m',
      staleAfter: '30m',
      shape: 'quote',
      map: 'markets[].{id: id, label: name, price: last, currency: currency, day: day, week: week, year: year, series: closes}',
    },
    orders: {
      type: 'http',
      use: 'queue',
      path: '/v1/orders',
      every: '5m',
      shape: 'row',
      map: 'orders[].{id: id, link: url, title: title, customer: customer, status: state, items: count, updated: changed}',
    },
    weather: {
      type: 'open-meteo',
      every: '15m',
      places: [
        { id: 'london', label: 'London', latitude: 51.5, longitude: -0.1 },
        { id: 'reykjavik', label: 'Reykjavik', latitude: 64.1, longitude: -21.9 },
        { id: 'lisbon', label: 'Lisbon', latitude: 38.7, longitude: -9.1 },
      ],
    },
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
          id: 'links',
          title: 'Links',
          span: 12,
          widgets: [
            {
              id: 'links',
              type: 'links',
              items: [
                { label: 'GitHub', link: 'https://github.com', icon: 'si-github' },
                { label: 'YouTube', link: 'https://www.youtube.com', icon: 'si-youtube' },
                { label: 'Wikipedia', link: 'https://www.wikipedia.org', icon: 'si-wikipedia' },
                {
                  label: 'Hacker News',
                  link: 'https://news.ycombinator.com',
                  icon: 'si-ycombinator',
                },
                { label: 'Spotify', link: 'https://open.spotify.com', icon: 'si-spotify' },
                { label: 'Netflix', link: 'https://www.netflix.com', icon: 'si-netflix' },
                {
                  label: 'OpenStreetMap',
                  link: 'https://www.openstreetmap.org',
                  icon: 'si-openstreetmap',
                },
                { label: 'Handbook', link: 'https://docs.example.com', icon: 'book-open' },
                { label: 'Train times', link: 'https://trains.example.com', icon: 'train-front' },
              ],
            },
          ],
        },
        {
          id: 'weather',
          title: 'Weather',
          span: 8,
          widgets: [{ id: 'weather', type: 'weather', source: 'weather' }],
        },
        {
          id: 'markets',
          title: 'Markets',
          span: 4,
          widgets: [{ id: 'markets', type: 'markets', source: 'markets' }],
        },
        {
          id: 'mail',
          title: 'Mail',
          span: 4,
          widgets: [
            {
              id: 'mail',
              type: 'list',
              source: 'mail',
              link: 'https://mail.example.com',
              limit: 6,
            },
          ],
        },
        {
          id: 'news',
          title: 'Field notes',
          span: 4,
          widgets: [{ id: 'news', type: 'feed', source: 'news', limit: 5, images: true }],
        },
        {
          id: 'releases',
          title: 'Release notes',
          span: 4,
          widgets: [{ id: 'releases', type: 'feed', source: 'releases', limit: 5, images: true }],
        },
        {
          id: 'videos',
          title: 'Videos',
          span: 4,
          widgets: [{ id: 'videos', type: 'feed', source: 'videos', limit: 5, images: true }],
        },
        {
          id: 'workshop',
          title: 'Workshop',
          span: 4,
          widgets: [{ id: 'workshop', type: 'feed', source: 'workshop', limit: 5, images: true }],
        },
        {
          id: 'reading',
          title: 'Reading room',
          span: 4,
          widgets: [{ id: 'reading', type: 'feed', source: 'reading', limit: 5, images: true }],
        },
        {
          id: 'services',
          title: 'Running',
          span: 12,
          widgets: [
            {
              id: 'services',
              type: 'services',
              source: 'apps',
              link: 'https://status.example.com',
              tabs: HOSTS.map(({ source, label }) => ({ label, source })),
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
          id: 'jobs',
          title: 'Jobs',
          span: 4,
          widgets: [
            {
              id: 'jobs',
              type: 'list',
              source: 'jobs',
              link: 'https://queue.example.com/jobs',
              limit: 5,
            },
          ],
        },
        {
          id: 'queue',
          title: 'Queue',
          span: 4,
          widgets: [
            {
              id: 'queue',
              type: 'figures',
              source: 'queue',
              series: true,
              rise: { waiting: 'bad', running: 'neutral', wait: 'bad' },
            },
          ],
        },
        {
          id: 'limits',
          title: 'Limits',
          span: 12,
          widgets: [{ id: 'limits', type: 'limits', source: 'limits' }],
        },
        {
          id: 'apps',
          title: 'Apps',
          span: 12,
          widgets: [
            {
              id: 'apps',
              type: 'apps',
              source: 'apps',
              link: 'https://status.example.com',
              pinned: [
                'immich',
                'freshrss',
                'nextcloud',
                'homeassistant',
                'paperlessngx',
                'gitea',
                'vaultwarden',
                'mealie',
              ],
            },
          ],
        },
        {
          id: 'uptime',
          title: 'Uptime',
          span: 12,
          widgets: [{ id: 'uptime', type: 'uptime', source: 'apps' }],
        },
        {
          id: 'orders',
          title: 'Orders',
          span: 12,
          widgets: [
            {
              id: 'orders',
              type: 'table',
              source: 'orders',
              link: 'https://orders.example.com',
              columns: [
                { key: 'id', label: 'Order' },
                { key: 'title', label: 'Item', kind: 'link' },
                { key: 'customer', label: 'Customer' },
                {
                  key: 'status',
                  label: 'Status',
                  kind: 'state',
                  tones: { Late: 'warn', Returned: 'bad' },
                  filter: true,
                },
                { key: 'items', label: 'Items', kind: 'number' },
                { key: 'updated', label: 'Updated', kind: 'time' },
              ],
            },
          ],
        },
      ],
    },
  ],
}

/** Each app by its slug in simple-icons, which is its id, mark and host, and its name. */
const APPS: readonly (readonly [group: string, apps: readonly (readonly [string, string])[]])[] = [
  [
    'Tools',
    [
      ['immich', 'Immich'],
      ['freshrss', 'FreshRSS'],
      ['actualbudget', 'Actual Budget'],
      ['excalidraw', 'Excalidraw'],
      ['searxng', 'SearXNG'],
    ],
  ],
  [
    'Home',
    [
      ['homeassistant', 'Home Assistant'],
      ['paperlessngx', 'Paperless-ngx'],
      ['nextcloud', 'Nextcloud'],
      ['mealie', 'Mealie'],
      ['vaultwarden', 'Vaultwarden'],
    ],
  ],
  [
    'Work',
    [
      ['gitea', 'Gitea'],
      ['vikunja', 'Vikunja'],
      ['bookstack', 'BookStack'],
      ['n8n', 'n8n'],
      ['mattermost', 'Mattermost'],
    ],
  ],
  [
    'System',
    [
      ['grafana', 'Grafana'],
      ['pihole', 'Pi-hole'],
      ['portainer', 'Portainer'],
      ['syncthing', 'Syncthing'],
      ['uptimekuma', 'Uptime Kuma'],
    ],
  ],
]
const DOWN = 'mealie'
const TICKS = 30
/** The one day of the past on which several apps were off together: how long ago, and when by the reader's clock. */
const BAD_DAY = 6
const TOGETHER: Readonly<
  Record<string, readonly [from: number, to: number, state: 'warn' | 'down']>
> = {
  gitea: [0, 47, 'down'],
  nextcloud: [5, 45, 'down'],
  grafana: [20, 32, 'warn'],
}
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
    ...Object.fromEntries(
      HOSTS.map((host) => [host.source, envelope('status', 3 * MINUTE, seedServices(host, read))]),
    ),
    machines: envelope('machine', 3 * MINUTE, seedMachines(read)),
    limits: envelope('meter', 30 * MINUTE, seedLimits(read)),
    queue: envelope('stat', 90_000, seedQueue()),
    jobs: envelope('list', 90_000, seedJobs(read)),
    mail: envelope('list', 3 * MINUTE, seedMail(read)),
    videos: envelope('list', 45 * MINUTE, seedEntries(read, 'video', VIDEOS)),
    // In state error this one never had an answer, the others keep their last good data.
    news:
      state === 'error'
        ? { shape: 'list', staleAfter: 45 * MINUTE, state, data: null, at: null, error: cause }
        : envelope('list', 45 * MINUTE, seedEntries(read, 'entry', NEWS)),
    releases: envelope('list', 45 * MINUTE, seedEntries(read, 'release', RELEASES)),
    workshop: envelope('list', 45 * MINUTE, seedEntries(read, 'workshop', WORKSHOP)),
    reading: envelope('list', 45 * MINUTE, seedEntries(read, 'reading', READING)),
    markets: envelope('quote', 30 * MINUTE, seedMarkets()),
    orders: envelope('row', 15 * MINUTE, seedOrders(read)),
    weather: envelope('weather', 45 * MINUTE, seedWeather(read)),
  }
}

function iso(time: number): string {
  return new Date(time).toISOString()
}

/** Noon of a day by the reader's clock, so that its times stay within it in every zone. */
function noon(now: number, back: number): number {
  const day = new Date(now)
  day.setHours(12, 0, 0, 0)
  day.setDate(day.getDate() - back)
  return day.getTime()
}

function seedApps(now: number): StatusItem[] {
  return APPS.flatMap(([group, apps], g) =>
    apps.map(([id, label], a): StatusItem => {
      const down = id === DOWN
      const together = TOGETHER[id]
      const series = Array.from({ length: TICKS }, (_, day): ItemState => {
        const back = TICKS - 1 - day
        if (down && back === 0) return 'down'
        if (back === BAD_DAY) return together?.[2] ?? 'ok'
        return back > 0 && (day + g * 7 + a * 5) % 41 === 12 ? 'warn' : 'ok'
      })
      // Every day that was not well says when.
      const incidents = series.flatMap((state, day): Incident[] => {
        const back = TICKS - 1 - day
        if (state !== 'warn' && state !== 'down') return []
        if (down && back === 0) return [{ from: iso(now - 42 * MINUTE), state }]
        const [from, to] =
          back === BAD_DAY && together ? together : [(g * 5 + a) * 7, (g * 5 + a) * 7 + 18]
        const start = noon(now, back)
        return [{ from: iso(start + from * MINUTE), to: iso(start + to * MINUTE), state }]
      })
      return {
        id,
        label,
        state: down ? 'down' : 'ok',
        since: iso(down ? now - 42 * MINUTE : now - (9 + g * 5 + a) * DAY),
        link: `https://${id}.example.com`,
        icon: `si-${id}`,
        group,
        ...(!down && { latency: 18 + g * 23 + a * 9 }),
        uptime: down ? 98.7 : 99.9,
        series,
        incidents,
      }
    }),
  )
}

/** The apps of one host as its own list, without what only the uptime cards draw. */
function seedServices(host: (typeof HOSTS)[number], now: number): StatusItem[] {
  const apps = seedApps(now)
    .filter((app) => (host.groups as readonly string[]).includes(app.group ?? ''))
    .map(({ series: _series, incidents: _incidents, group: _group, ...app }) => app)
  if (host.stopped === undefined) return apps
  const [id, label] = host.stopped
  return [...apps, { id, label, state: 'paused' }]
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
  // The two windows of an assistant's plan: what is used and the pace in percent, and when each starts over.
  const windows = (
    plan: { readonly id: string; readonly group: string; readonly icon: string },
    hours: readonly [value: number, target: number],
    week: readonly [value: number, target: number],
  ): MeterItem[] =>
    (
      [
        ['hours', '5 hours', hours, 135 * MINUTE],
        ['week', 'Week', week, 60 * HOUR],
      ] as const
    ).map(([span, label, [value, target], left]) => ({
      id: `${plan.id}-${span}`,
      group: plan.group,
      icon: plan.icon,
      label,
      value,
      max: 100,
      unit: '%',
      target,
      resetsAt: iso(now + left),
    }))

  return [
    ...windows({ id: 'claude', group: 'Claude', icon: 'si-claude' }, [38, 55], [81, 64]),
    // simple-icons has no mark of ChatGPT.
    ...windows({ id: 'chatgpt', group: 'ChatGPT', icon: 'bot-message-square' }, [22, 55], [72, 80]),
    {
      id: 'actions-minutes',
      group: 'GitHub',
      icon: 'si-githubactions',
      label: 'Actions minutes',
      value: 1240,
      max: 3000,
      unit: 'min',
      target: 1500,
      resetsAt: iso(now + 15 * DAY),
    },
    {
      id: 'icloud-storage',
      group: 'iCloud',
      icon: 'si-icloud',
      label: 'Storage',
      value: 1280,
      max: 2000,
      unit: 'GB',
    },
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
    { id: 'done', label: 'Done', value: 46, trend: 9, series: wave(30, 12, 46) },
    { id: 'wait', label: 'Longest wait', value: 12, unit: 'min', trend: 4, series: wave(6, 7, 12) },
  ]
}

/** Scheduled jobs: the last run of each and how it went, the late one first. */
function seedJobs(now: number): ListItem[] {
  const jobs = [
    ['Certificate renewal', 'late', 9 * DAY],
    ['Import photos', 'ok', 25 * MINUTE],
    ['Nightly backup', 'ok', 7 * HOUR],
    ['Database dump', 'ok', 8 * HOUR],
    ['Package updates', 'ok', 2 * DAY],
  ] as const
  return jobs.map(([label, value, age], index) => ({
    id: `job-${index + 1}`,
    label,
    value,
    state: value === 'late' ? 'warn' : 'ok',
    link: `https://queue.example.com/jobs/${index + 1}`,
    at: iso(now - age),
  }))
}

/** Widely known public markets with invented figures, one with a second line. */
function seedMarkets(): QuoteItem[] {
  const month = (start: number, end: number) =>
    Array.from({ length: 30 }, (_, day) => {
      const wave = Math.sin(day / 3) * 0.03 + Math.sin(day) * 0.01
      return Math.round((start + ((end - start) * day) / 29) * (1 + (day === 29 ? 0 : wave)))
    })
  const at = (path: string) => `https://markets.example.com/${path}`
  return [
    {
      id: 'btc',
      label: 'Bitcoin',
      detail: 'Cycle 42%',
      link: at('btc'),
      price: 61_250,
      currency: 'USD',
      day: 1.2,
      week: -3.4,
      year: -12.6,
      series: month(66_000, 61_250),
    },
    {
      id: 'sp500',
      label: 'S&P 500',
      link: at('sp500'),
      price: 6120.4,
      day: -0.3,
      week: 0.8,
      year: 14.2,
      series: month(5960, 6120),
    },
    {
      id: 'dax',
      label: 'DAX',
      link: at('dax'),
      price: 24_310,
      day: 0,
      week: 1.9,
      year: 11.8,
      series: month(22_900, 24_310),
    },
    {
      id: 'gold',
      label: 'Gold',
      link: at('gold'),
      price: 2648.3,
      currency: 'USD',
      day: -1.1,
      week: 2.3,
      year: 18.6,
      series: month(2570, 2648),
    },
  ]
}

/** Each entry with its age in hours; a video says its channel. */
type Entries = readonly (readonly [label: string, detail: string, hours: number])[]

const NEWS: Entries = [
  ['Moving a family photo library to your own server', 'Field notes', 2],
  ['Paperless at home: one scanner, one folder, one rule', 'Field notes', 5],
  ['What a year of restore tests taught us', 'Field notes', 9],
  ['Reading room sensors without a cloud', 'Field notes', 21],
  ['A backup you have never restored is a hope', 'Field notes', 30],
  ['Why the home router is now a small computer', 'Field notes', 52],
  ['Keeping a shared calendar that everyone trusts', 'Field notes', 75],
]
const RELEASES: Entries = [
  ['Photo server 2.4: albums that fill themselves', 'Release notes', 3],
  ['Feed reader 2.2 brings your old subscriptions along', 'Release notes', 7],
  ['What changed in our reverse proxy this month', 'Release notes', 14],
  ['Password vault 1.34 adds passkeys for shared entries', 'Release notes', 26],
  ['Sync tool 2.0 keeps older versions by default', 'Release notes', 44],
  ['The recipe box learns to plan a week', 'Release notes', 68],
  ['Dashboards can now be shared by a link', 'Release notes', 90],
]
const WORKSHOP: Entries = [
  ['Building a home server that stays quiet', 'Workshop', 4],
  ['A shelf for two small computers and one switch', 'Workshop', 11],
  ['Measuring what the rack draws over a month', 'Workshop', 29],
  ['Printing a bracket that holds a drive', 'Workshop', 48],
  ['Cable labels that survive a move', 'Workshop', 70],
  ['Soldering a serial port back to life', 'Workshop', 96],
  ['The quietest fan is the one you do not need', 'Workshop', 120],
]
const READING: Entries = [
  ['A short history of the two-digit year', 'Reading room', 6],
  ['How libraries file what has no author', 'Reading room', 16],
  ['Maps drawn by people who never saw the coast', 'Reading room', 33],
  ['The long life of the index card', 'Reading room', 55],
  ['Why clocks on stations ran a minute ahead', 'Reading room', 80],
  ['Notes on keeping a notebook', 'Reading room', 104],
  ['What the lighthouse keeper wrote down', 'Reading room', 130],
]
const VIDEOS: Entries = [
  ['A tour of a very small server cupboard', 'Cupboard Lab', 1],
  ['Restoring a film camera from 1962', 'Bench Time', 4],
  ['One week of cooking from one shopping bag', 'Plain Kitchen', 8],
  ['Why the night train came back', 'Slow Routes', 19],
  ['Planting a hedge that feeds the birds', 'Back Garden', 27],
  ['Drawing a city from memory', 'Pencil Hour', 41],
  ['Fixing a bicycle wheel without a stand', 'Bench Time', 63],
]

/** The entries of one feed, newest first; the first has no picture of its own. */
function seedEntries(now: number, kind: string, entries: Entries): ListItem[] {
  return entries.map(([label, detail, hours], index) => ({
    id: `${kind}-${index + 1}`,
    label,
    detail,
    link: `https://news.example.com/${kind}/${index + 1}`,
    at: iso(now - hours * HOUR),
    ...(index > 0 && { image: `https://news.example.com/${kind}/${index + 1}.jpg` }),
  }))
}

/** Made up orders of a made up workshop. */
function seedOrders(now: number): RowItem[] {
  const orders = [
    ['A-1042', 'Oak shelf, two brackets', 'Robin Example', 'Late', 3, 2],
    ['A-1041', 'Bench for the front garden, oiled', 'Sam Example', 'Open', 1, 5],
    ['A-1039', 'Picture frames in three sizes', 'Town Library', 'Open', 12, 27],
    ['A-1036', 'Cutting board with a juice groove', 'Kim Example', 'Shipped', 2, 51],
    ['A-1032', 'Drawer fronts', 'Green Nursery', 'Returned', 4, 76],
    ['A-1028', 'Step stool', 'Robin Example', 'Shipped', 1, 99],
  ] as const
  return orders.map(([id, title, customer, status, items, hours]) => ({
    id,
    link: `https://orders.example.com/${id}`,
    title,
    customer,
    status,
    items,
    updated: iso(now - hours * HOUR),
  }))
}

/** Made up mail: the sender and what it is about. */
function seedMail(now: number): ListItem[] {
  const mails = [
    ['Your order has been shipped', 'Paper and Ink', 1],
    ['Minutes of the allotment meeting', 'Robin Example', 3],
    ['The library book is due on Friday', 'Town Library', 6],
    ['Photos from the weekend', 'Sam Example', 22],
    ['Invoice for the yearly domain', 'Example Registrar', 30],
    ['Choir practice moves to Thursday', 'Kim Example', 49],
    ['A new sign-in to your account', 'Example Cloud', 73],
    ['Seed catalogue for spring', 'Green Nursery', 98],
  ] as const
  return mails.map(([label, detail, hours], index) => ({
    id: `mail-${index + 1}`,
    label,
    detail,
    link: `https://mail.example.com/${index + 1}`,
    at: iso(now - hours * HOUR),
  }))
}

/** Three invented forecasts: rain, frost, a clear sky. Their days run by UTC, which is close enough to invent. */
const FORECASTS: readonly {
  readonly id: string
  readonly label: string
  readonly zone: string
  readonly low: number
  readonly high: number
  readonly conditions: readonly WeatherCondition[]
}[] = [
  {
    id: 'london',
    label: 'London',
    zone: 'Europe/London',
    low: 6,
    high: 11,
    conditions: ['light-rain', 'rain', 'showers', 'overcast'],
  },
  {
    id: 'reykjavik',
    label: 'Reykjavik',
    zone: 'Atlantic/Reykjavik',
    low: -9,
    high: -2,
    conditions: ['partly-cloudy', 'light-snow', 'mostly-clear', 'fog'],
  },
  {
    id: 'lisbon',
    label: 'Lisbon',
    zone: 'Europe/Lisbon',
    low: 9,
    high: 17,
    conditions: ['clear', 'clear', 'mostly-clear', 'clear'],
  },
]
const RAINY = new Set<WeatherCondition>(['light-rain', 'rain', 'showers', 'light-snow'])
const SUNRISE_HOUR = 8
const SUNSET_HOUR = 17

function seedWeather(now: number): WeatherItem[] {
  const from = now - (now % HOUR)
  const today = now - (now % DAY)
  return FORECASTS.map(({ id, label, zone, low, high, conditions }): WeatherItem => {
    const conditionOf = (step: number) => conditions[step % conditions.length] ?? 'unknown'
    const wet = (condition: WeatherCondition, amount: number) => ({
      rainChance: RAINY.has(condition) ? 70 : 5,
      rain: RAINY.has(condition) ? amount : 0,
    })
    const hours = Array.from({ length: 48 }, (_, step) => {
      const time = from + step * HOUR
      const hour = new Date(time).getUTCHours()
      // Coldest at three, warmest at fifteen.
      const warmth = 1 - Math.abs(((hour + 9) % 24) - 12) / 12
      const condition = conditionOf(Math.floor(step / 5))
      return {
        time: iso(time),
        temperature: Math.round((low + (high - low) * warmth) * 10) / 10,
        ...wet(condition, 0.6),
        condition,
        daylight: hour >= SUNRISE_HOUR && hour < SUNSET_HOUR,
      }
    })
    const days = Array.from({ length: 8 }, (_, step) => {
      const day = today + step * DAY
      const condition = conditionOf(step)
      return {
        date: iso(day).slice(0, 10),
        low: low + (step % 3) - 1,
        high: high + ((step * 2) % 5) - 2,
        ...wet(condition, 4.2),
        condition,
        sunrise: iso(day + SUNRISE_HOUR * HOUR),
        sunset: iso(day + SUNSET_HOUR * HOUR),
      }
    })
    const first = hours[0] as (typeof hours)[number]
    return {
      id,
      label,
      zone,
      units: 'metric',
      now: {
        temperature: first.temperature,
        feels: first.temperature - 3,
        condition: first.condition,
        daylight: first.daylight,
        wind: { speed: 14, direction: 220 },
      },
      hours,
      days,
    }
  })
}
