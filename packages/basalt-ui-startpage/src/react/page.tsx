/**
 * The whole page from one snapshot (docs/concept.md, The first screen): the top line, the sentence, a line for a
 * problem of the files and the sections on the grid. It is drawn by the live app and, with `now` 0, as the markup a
 * new tab paints first, so nothing in it may depend on the width of the window or on the time.
 */
import { IntlScope, useFormat } from 'basalt-ui'
import { Heading, SectionGrid, SectionGridItem } from 'basalt-ui/page'
import { Status } from 'basalt-ui/ui/status'
import { useEffect, useRef, type ReactElement, type ReactNode } from 'react'
import type { Shape } from '../core/shapes.ts'
// The file, not the barrel: the barrel loads every schema into the client's first load.
import { TOP_LINE } from '../core/top-line.ts'
import type { Envelope, Problem, Snapshot, SnapshotPage } from '../core/snapshot.ts'
import { Icon } from './icons.ts'
import { sentence } from './sentence.ts'
import { AppsWidget } from './widgets/apps.tsx'
import { ClockWidget, readerLocale, type Zone } from './widgets/clock.tsx'
import { FeedWidget, picturePath } from './widgets/feed.tsx'
import { FiguresWidget } from './widgets/figures.tsx'
import { rowsOf } from './widgets/rows-model.ts'
import type { Rise, TableColumn } from '../core/widget.ts'
import { LimitsWidget } from './widgets/limits.tsx'
import { LinksWidget, type LinkItem } from './widgets/links.tsx'
import { MarketsWidget } from './widgets/markets-slot.tsx'
import { ListWidget } from './widgets/list.tsx'
import { MachinesWidget } from './widgets/machines.tsx'
import type { SearchEntry } from './widgets/search-model.ts'
import { SearchWidget } from './widgets/search.tsx'
import { ServicesWidget } from './widgets/services-slot.tsx'
import { TableWidget } from './widgets/table-slot.tsx'
import { UptimeWidget } from './widgets/uptime.tsx'
import { WeatherWidget } from './widgets/weather-slot.tsx'

export type StartPageProps = {
  readonly snapshot: Snapshot | undefined
  /** The id of the page shown; left out or unknown, the first one. */
  readonly pageId?: string | undefined
  /** 0 while the time is unknown, as in the stored page. */
  readonly now: number
  /** Says whether the server confirms what is shown; it gets a box of its own, so it moves nothing. */
  readonly mark: ReactNode
}

type SnapshotSection = SnapshotPage['sections'][number]
type SnapshotWidget = SnapshotSection['widgets'][number]

/** Keys 1 to 9 open the pages; a tenth has its tab alone. */
const PAGE_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const

// The server checked the options of every widget against its schema and filled in the defaults.

const linksOf = (widget: SnapshotWidget) => widget.options['items'] as readonly LinkItem[]

/** The apps and links of the page, which the search finds first. */
function entriesOf(page: SnapshotPage, sources: Snapshot['sources']): SearchEntry[] {
  return page.sections
    .flatMap((section) => section.widgets)
    .flatMap((widget): readonly SearchEntry[] => {
      if (widget.type === 'links') return linksOf(widget)
      const envelope = widget.source === undefined ? undefined : sources[widget.source]
      if (widget.type !== 'apps' || envelope?.shape !== 'status') return []
      return (envelope.data ?? []).flatMap(({ label, link, icon, group }) =>
        link === undefined ? [] : [{ label, link, icon, group }],
      )
    })
}

/** The envelope of a widget, when it holds the shape the widget draws. */
function envelopeOf<S extends Shape>(
  widget: SnapshotWidget,
  sources: Snapshot['sources'],
  shape: S,
): Envelope<S> | undefined {
  const envelope = widget.source === undefined ? undefined : sources[widget.source]
  return envelope?.shape === shape ? (envelope as Envelope<S>) : undefined
}

function Widget({
  widget,
  title,
  sources,
  now,
}: {
  widget: SnapshotWidget
  title: string
  sources: Snapshot['sources']
  now: number
}): ReactElement | null {
  const { options, source } = widget
  const limit = options['limit'] as number | undefined
  const head = { title, link: widget.link }
  switch (widget.type) {
    case 'apps':
      return (
        <AppsWidget
          {...head}
          now={now}
          envelope={envelopeOf(widget, sources, 'status')}
          pinned={options['pinned'] as readonly string[]}
          icon={(item) => <Icon name={item.icon} label={item.label} />}
        />
      )
    case 'uptime':
      return <UptimeWidget {...head} now={now} envelope={envelopeOf(widget, sources, 'status')} />
    case 'machines':
      return (
        <MachinesWidget {...head} now={now} envelope={envelopeOf(widget, sources, 'machine')} />
      )
    case 'limits':
      return <LimitsWidget {...head} now={now} envelope={envelopeOf(widget, sources, 'meter')} />
    case 'figures':
      return (
        <FiguresWidget
          {...head}
          now={now}
          envelope={rowsOf(
            [source, ...(options['with'] as readonly string[])].map((id) =>
              envelopeOf({ ...widget, source: id }, sources, 'stat'),
            ),
          )}
          period={options['period'] as string | undefined}
          rise={options['rise'] as Readonly<Record<string, Rise>> | undefined}
        />
      )
    case 'list':
      return (
        <ListWidget
          {...head}
          now={now}
          envelope={envelopeOf(widget, sources, 'list')}
          limit={limit}
        />
      )
    case 'feed':
      return (
        <FeedWidget
          {...head}
          now={now}
          envelope={envelopeOf(widget, sources, 'list')}
          limit={limit}
          {...(options['images'] === true &&
            source !== undefined && {
              picture: (item) =>
                item.image === undefined ? undefined : picturePath(source, item.id),
            })}
        />
      )
    case 'weather':
      return (
        <WeatherWidget
          {...head}
          now={now}
          envelope={envelopeOf(widget, sources, 'weather')}
          source={source}
        />
      )
    case 'markets':
      return (
        <MarketsWidget
          {...head}
          now={now}
          envelopes={[source, ...(options['with'] as readonly string[])].map((id) =>
            envelopeOf({ ...widget, source: id }, sources, 'quote'),
          )}
        />
      )
    case 'table':
      return (
        <TableWidget
          {...head}
          now={now}
          envelope={envelopeOf(widget, sources, 'row')}
          columns={options['columns'] as readonly TableColumn[]}
          limit={options['limit'] as number | undefined}
        />
      )
    case 'services':
      return (
        <ServicesWidget
          {...head}
          now={now}
          envelope={envelopeOf(widget, sources, 'status')}
          tabs={(options['tabs'] as readonly { label: string; source: string }[]).map((tab) => ({
            ...tab,
            envelope: envelopeOf({ ...widget, source: tab.source }, sources, 'status'),
          }))}
        />
      )
    case 'links':
      return <LinksWidget {...head} items={linksOf(widget)} />
    default:
      return null
  }
}

const capitalised = (id: string) => id.slice(0, 1).toUpperCase() + id.slice(1)

function Cell({
  section,
  sources,
  now,
}: {
  section: SnapshotSection
  sources: Snapshot['sources']
  now: number
}): ReactElement {
  const shown = section.widgets.filter((widget) => !TOP_LINE.has(widget.type))
  return (
    // The last card takes what is left, so the cards of one row end on one line.
    <section
      aria-label={section.title ?? section.id}
      className="flex flex-col gap-3 [&>:last-child]:grow"
    >
      {shown.map((widget, index) => (
        <div key={widget.id} data-shot={widget.type}>
          <Widget
            widget={widget}
            // The section names its first card; the others are named by their own title or id.
            title={
              widget.title ?? (index === 0 ? section.title : undefined) ?? capitalised(widget.id)
            }
            sources={sources}
            now={now}
          />
        </div>
      ))}
    </section>
  )
}

/** The keys of the pages. The library comes after the first paint, as the search's does. */
function usePageKeys(ids: readonly string[]): void {
  const latest = useRef(ids)
  latest.current = ids
  const count = Math.min(ids.length, PAGE_KEYS.length)
  useEffect(() => {
    if (count < 2) return
    const releases: (() => void)[] = []
    let gone = false
    void import('@tanstack/hotkeys').then(({ getHotkeyManager }) => {
      if (gone) return
      for (const [index, key] of PAGE_KEYS.slice(0, count).entries()) {
        const handle = getHotkeyManager().register(
          key,
          () => window.location.assign(`#${latest.current[index]}`),
          { ignoreInputs: true },
        )
        releases.push(() => handle.unregister())
      }
    })
    return () => {
      gone = true
      for (const release of releases) release()
    }
  }, [count])
}

function Tabs({
  pages,
  current,
}: {
  pages: readonly SnapshotPage[]
  current: string
}): ReactElement | null {
  usePageKeys(pages.map((page) => page.id))
  if (pages.length < 2) return null
  return (
    <nav aria-label="Pages" className="flex gap-1">
      {pages.map((page, index) => (
        <a
          key={page.id}
          href={`#${page.id}`}
          {...(page.id === current && { 'aria-current': 'page' })}
          {...(index < PAGE_KEYS.length && { 'aria-keyshortcuts': PAGE_KEYS[index] })}
          className="flex h-8 items-center gap-2 rounded-ctrl px-2 text-sm text-muted-foreground focus-ring hover:text-foreground aria-[current=page]:bg-muted aria-[current=page]:text-foreground"
        >
          {page.title ?? capitalised(page.id)}
          {index < PAGE_KEYS.length && (
            <span aria-hidden className="text-xs text-muted-foreground @max-regular:hidden">
              {PAGE_KEYS[index]}
            </span>
          )}
        </a>
      ))}
    </nav>
  )
}

/** The first problem of the files, with its place, and how many more there are. */
function ProblemLine({ problems }: { problems: readonly Problem[] }): ReactElement | null {
  const [first] = problems
  if (first === undefined) return null
  const place = first.line === undefined ? first.file : `${first.file} line ${first.line}`
  const more = problems.length === 1 ? '' : ` (and ${problems.length - 1} more)`
  return (
    <div role="alert" className="min-w-0">
      <Status tone="warn" truncate>{`${place}: ${first.message}${more}`}</Status>
    </div>
  )
}

/** The reader's own zone and words for a time of day, as the clock has them. */
function Sentence({ snapshot }: { snapshot: Snapshot | undefined }): ReactElement {
  return (
    <IntlScope locale={readerLocale()} timeZone="host">
      <SentenceText snapshot={snapshot} />
    </IntlScope>
  )
}

function SentenceText({ snapshot }: { snapshot: Snapshot | undefined }): ReactElement {
  const f = useFormat()
  const text = sentence(snapshot, {
    time: (at) => f.time(at),
    day: (at) => f.date(at, 'short'),
  })
  // A line that is always there, so what it says can arrive without moving the page: under the search, which has the
  // first line. On a phone it shares its line with the mark.
  return (
    <div className="order-1 flex min-h-8 min-w-0 basis-full items-center @max-regular:flex-1 @max-regular:basis-40">
      <Heading level={1}>{text || '\u00a0'}</Heading>
    </div>
  )
}

export function StartPage({ snapshot, pageId, now, mark }: StartPageProps): ReactElement {
  const page = snapshot?.pages.find((known) => known.id === pageId) ?? snapshot?.pages[0]
  const widgets = page?.sections.flatMap((section) => section.widgets) ?? []
  const search = widgets.find((widget) => widget.type === 'search')
  const clock = widgets.find((widget) => widget.type === 'clock')
  return (
    <main className="@container/page">
      <div className="flex flex-col gap-3 p-4 @max-regular:gap-2 @max-regular:p-3">
        <header className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1">
          {search !== undefined && page !== undefined && (
            <div
              data-shot="search"
              className="flex min-w-0 flex-1 basis-40 @max-regular:basis-full"
            >
              <SearchWidget
                entries={entriesOf(page, snapshot!.sources)}
                engine={search.options['engine'] as string}
                bangs={search.options['bangs'] as Record<string, string>}
              />
            </div>
          )}
          <Sentence snapshot={snapshot} />
          {/* A fixed box read from its start, so the word changes and nothing moves. */}
          <div className="ml-auto flex h-6 w-36 items-center @max-regular:order-2">{mark}</div>
          {clock !== undefined && (
            <div className="@max-regular:hidden">
              <ClockWidget now={now} zones={clock.options['zones'] as readonly Zone[]} />
            </div>
          )}
          {snapshot !== undefined && page !== undefined && (
            <Tabs pages={snapshot.pages} current={page.id} />
          )}
        </header>
        {snapshot !== undefined && <ProblemLine problems={snapshot.problems} />}
        {snapshot !== undefined && page !== undefined && (
          <SectionGrid>
            {page.sections
              .filter((section) => section.widgets.some((widget) => !TOP_LINE.has(widget.type)))
              .map((section) => (
                <SectionGridItem key={section.id} span={section.span}>
                  <Cell section={section} sources={snapshot.sources} now={now} />
                </SectionGridItem>
              ))}
          </SectionGrid>
        )}
      </div>
    </main>
  )
}
