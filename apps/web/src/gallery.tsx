import { cn } from 'basalt-ui'
/**
 * Every widget in one state of the invented page, for screenshots: `/gallery.html?state=stale`. Built by
 * `bun run gallery` into `dist-gallery`, never part of the client.
 */
import './index.css'
import {
  SOURCE_STATES,
  seedPage,
  type Envelope,
  type Shape,
  type TableColumn,
} from 'basalt-ui-startpage/core'
import {
  AppsWidget,
  ClockFace,
  FeedWidget,
  FiguresWidget,
  Icon,
  LimitsWidget,
  LinksWidget,
  SearchWidget,
  ServicesWidget,
  TableWidget,
  ListWidget,
  MachinesWidget,
  MarketsWidget,
  UptimeWidget,
  WeatherWidget,
} from 'basalt-ui-startpage/react'
import { LucideProvider } from 'lucide-react'
import { StrictMode, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'

const NOW = new Date('2030-01-01T12:00:00Z')

// The seed has no `empty` state: it is a fresh page whose sources gave nothing.
const wanted = new URLSearchParams(window.location.search).get('state')
const state = SOURCE_STATES.find((known) => known === wanted) ?? 'fresh'
const { sources, pages } = seedPage(NOW, state).snapshot

const tableColumns = pages
  .flatMap((page) => page.sections.flatMap((section) => section.widgets))
  .find((widget) => widget.type === 'table')!.options['columns'] as readonly TableColumn[]

function envelope<S extends Shape>(id: string, shape: S): Envelope<S> {
  const found = sources[id]
  if (found?.shape !== shape) throw new Error(`the seed has no ${shape} source ${id}`)
  return (wanted === 'empty' ? { ...found, data: [] } : found) as Envelope<S>
}

// The seed is all well but one app: a warning and a silent machine show what those look like.
const machines = envelope('machines', 'machine')
const troubled: Envelope<'machine'> =
  machines.data === null || machines.data.length === 0
    ? machines
    : {
        ...machines,
        data: machines.data.map((item, index) =>
          index === 1
            ? { ...item, state: 'warn', disk: 93 }
            : index === 3
              ? { id: item.id, label: item.label, state: 'unknown', at: '2030-01-01T09:00:00Z' }
              : item,
        ),
      }

const now = NOW.getTime()

// The seed's three forecasts are rain, frost and a clear sky; each is drawn first once, and one stands alone.
const drawn = envelope('weather', 'weather')
// The invented forecast has no source to credit; a real one does.
const credit = {
  text: 'Weather data by Open-Meteo.com (CC BY 4.0)',
  link: 'https://open-meteo.com/',
}
const weather = {
  ...drawn,
  data: drawn.data?.map((item) => ({ ...item, credit })) ?? null,
} as Envelope<'weather'>
function firstOf(place: string): Envelope<'weather'> {
  const data = weather.data
  if (data === null) return weather
  return {
    ...weather,
    data: data.toSorted((a, b) => Number(b.id === place) - Number(a.id === place)),
  }
}
const alone = { ...weather, data: weather.data?.slice(0, 1) ?? null } as Envelope<'weather'>
const asksHere = {
  ...weather,
  data: weather.data?.map((item) => ({ ...item, here: true as const })) ?? null,
} as Envelope<'weather'>
/** The same forecast read late in the evening. */
function night(envelope: Envelope<'weather'>): Envelope<'weather'> {
  const data =
    envelope.data?.map((item) => ({ ...item, now: { ...item.now, daylight: false } })) ?? null
  return { ...envelope, data } as Envelope<'weather'>
}
const WEATHERS = [
  ['rain', asksHere],
  ['frost', firstOf('reykjavik')],
  ['clear', firstOf('lisbon')],
  ['alone', alone],
  ['night', night(firstOf('lisbon'))],
] as const

function Gallery(): ReactElement {
  const widgets: [string, ReactElement][] = [
    ...WEATHERS.map(([name, forecast]): [string, ReactElement] => [
      `weather-${name}`,
      // Each its own source, so each keeps its own chosen place.
      <WeatherWidget
        key="w"
        title="Weather"
        envelope={forecast}
        now={name === 'night' ? now + 10 * 3_600_000 : now}
        source={`weather-${name}`}
      />,
    ]),
    [
      'search',
      <SearchWidget
        key="w"
        entries={[{ label: 'Photos', link: 'https://photos.example.com' }]}
        engine="https://search.example.com/?q={query}"
        bangs={{}}
      />,
    ],
    ['clock', <ClockFace key="w" now={now} zones={[{ label: 'Tokyo', zone: 'Asia/Tokyo' }]} />],
    [
      'links',
      <LinksWidget
        key="w"
        title="Links"
        items={[{ label: 'Docs', link: 'https://docs.example.com', icon: 'book-open' }]}
      />,
    ],
    ['feed', <FeedWidget key="w" title="News" envelope={envelope('news', 'list')} now={now} />],
    [
      'apps',
      <AppsWidget
        key="w"
        title="Apps"
        envelope={envelope('apps', 'status')}
        now={now}
        icon={(item) => <Icon name={item.icon} label={item.label} />}
      />,
    ],
    ['machines', <MachinesWidget key="w" title="Machines" envelope={troubled} now={now} />],
    [
      'limits',
      <LimitsWidget key="w" title="Limits" envelope={envelope('limits', 'meter')} now={now} />,
    ],
    [
      'figures',
      <FiguresWidget
        key="w"
        title="Queue"
        envelope={envelope('queue', 'stat')}
        now={now}
        rise={{ waiting: 'bad', running: 'neutral', wait: 'bad' }}
      />,
    ],
    [
      'figures-one',
      <FiguresWidget
        key="w"
        title="Queue"
        period="Open now"
        envelope={
          {
            ...envelope('queue', 'stat'),
            data: envelope('queue', 'stat').data?.slice(0, 1) ?? null,
          } as Envelope<'stat'>
        }
        now={now}
      />,
    ],
    [
      'list',
      <ListWidget key="w" title="Jobs" envelope={envelope('jobs', 'list')} now={now} limit={5} />,
    ],
    [
      'markets',
      <MarketsWidget
        key="w"
        title="Markets"
        envelopes={[envelope('markets', 'quote')]}
        now={now}
      />,
    ],
    [
      'table',
      <TableWidget
        key="w"
        title="Orders"
        columns={tableColumns}
        envelope={envelope('orders', 'row')}
        now={now}
      />,
    ],
    // The narrow, regular and wide card, whatever the window.
    // oxlint-disable-next-line basalt/tw-off-law -- gallery frames of fixed card widths, no basalt-ui gap
    ...(['w-90', 'w-120', 'w-160'] as const).map((width): [string, ReactElement] => [
      `markets-${width}`,
      <div key="w" className={cn('max-w-full', width)}>
        <MarketsWidget title="Markets" envelopes={[envelope('markets', 'quote')]} now={now} />
      </div>,
    ]),
    [
      'services',
      <ServicesWidget
        key="w"
        title="Running"
        envelope={envelope('apps', 'status')}
        tabs={(['Alder', 'Birch', 'Cedar'] as const).map((label) => {
          const source = `${label.toLowerCase()}-services`
          return { label, source, envelope: envelope(source, 'status') }
        })}
        now={now}
      />,
    ],
    [
      'uptime',
      <UptimeWidget key="w" title="Uptime" envelope={envelope('apps', 'status')} now={now} />,
    ],
  ]
  return (
    // The page's own container, so a widget is drawn as the page of that width draws it.
    <main className="@container/page">
      <div className="flex flex-col gap-4 p-4">
        {widgets.map(([name, widget]) => (
          <div key={name} data-shot={name}>
            {widget}
          </div>
        ))}
      </div>
    </main>
  )
}

const root = document.getElementById('root')
if (root === null) throw new Error('gallery.html has no #root')

createRoot(root).render(
  <StrictMode>
    <LucideProvider size={16} strokeWidth={1.5} absoluteStrokeWidth>
      <Gallery />
    </LucideProvider>
  </StrictMode>,
)
