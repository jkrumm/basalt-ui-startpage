/**
 * Every widget in one state of the invented page, for screenshots: `/gallery.html?state=stale`. Built by
 * `bun run gallery` into `dist-gallery`, never part of the client.
 */
import './index.css'
import { SOURCE_STATES, seedPage, type Envelope, type Shape } from 'basalt-ui-startpage/core'
import {
  AppsWidget,
  ClockFace,
  FeedWidget,
  FiguresWidget,
  Icon,
  LimitsWidget,
  LinksWidget,
  SearchWidget,
  ListWidget,
  MachinesWidget,
  UptimeWidget,
} from 'basalt-ui-startpage/react'
import { LucideProvider } from 'lucide-react'
import { StrictMode, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'

const NOW = new Date('2030-01-01T12:00:00Z')

// The seed has no `empty` state: it is a fresh page whose sources gave nothing.
const wanted = new URLSearchParams(window.location.search).get('state')
const state = SOURCE_STATES.find((known) => known === wanted) ?? 'fresh'
const { sources } = seedPage(NOW, state).snapshot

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

function Gallery(): ReactElement {
  const widgets: [string, ReactElement][] = [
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
      <FiguresWidget key="w" title="Queue" envelope={envelope('queue', 'stat')} now={now} />,
    ],
    [
      'list',
      <ListWidget key="w" title="Jobs" envelope={envelope('jobs', 'list')} now={now} limit={5} />,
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
