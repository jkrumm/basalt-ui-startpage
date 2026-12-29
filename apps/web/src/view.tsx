/**
 * The page as plain lists, one per section. Every row is one truncated line and the mark has a fixed
 * box, so a value can change in place and nothing moves. Drawn from the same snapshot by the live app
 * and by `markup.tsx`; widgets and layout come later.
 */
import { useFormat, type Format } from 'basalt-ui'
import type { Envelope, Snapshot, SnapshotPage } from 'basalt-ui-startpage/core'
import {
  ClockWidget,
  FeedWidget,
  LinksWidget,
  PageLink,
  SearchWidget,
  type LinkItem,
  type SearchEntry,
  type Zone,
} from 'basalt-ui-startpage/react'
import { DividedItem, DividedList, Heading } from 'basalt-ui/page'
import { Status } from 'basalt-ui/ui/status'
import type { ReactElement } from 'react'

/** Whether the server confirms what is shown, and if not, how old it is. */
export type Mark = {
  readonly live: boolean
  readonly away: boolean
  readonly seenAt: number | null
}

type Row = { key: string; label: string; value: string; link: string | undefined }
type SnapshotSection = SnapshotPage['sections'][number]
type SnapshotWidget = SnapshotSection['widgets'][number]

/** The widgets with a part of their own; every other one is drawn as rows. */
const OWN = new Set(['search', 'clock', 'links', 'feed'])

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

function OwnWidget({
  widget,
  title,
  page,
  sources,
  now,
}: {
  widget: SnapshotWidget
  title: string | undefined
  page: SnapshotPage
  sources: Snapshot['sources']
  now: number
}): ReactElement {
  const { options, source } = widget
  switch (widget.type) {
    case 'search':
      return (
        <SearchWidget
          entries={entriesOf(page, sources)}
          engine={options['engine'] as string}
          bangs={options['bangs'] as Record<string, string>}
        />
      )
    case 'clock':
      return <ClockWidget now={now} zones={options['zones'] as readonly Zone[]} />
    case 'links':
      return <LinksWidget title={widget.title ?? title ?? 'Links'} items={linksOf(widget)} />
    default: {
      const envelope = source === undefined ? undefined : sources[source]
      return (
        <FeedWidget
          title={widget.title ?? title ?? 'Feed'}
          envelope={envelope?.shape === 'list' ? envelope : undefined}
          now={now}
          limit={options['limit'] as number | undefined}
          {...(options['images'] === true &&
            source !== undefined && {
              picture: (item) =>
                item.image === undefined
                  ? undefined
                  : `/api/images/${source}?item=${encodeURIComponent(item.id)}`,
            })}
        />
      )
    }
  }
}

function rowsOf(envelope: Envelope, f: Format): Row[] {
  const row = (item: { id: string; label: string; link?: string }, value: string): Row => ({
    key: item.id,
    label: item.label,
    value,
    link: item.link,
  })
  const unit = (value: number, name: string | undefined) =>
    name === undefined ? f.number(value) : `${f.number(value)} ${name}`
  if (envelope.data === null) return []
  switch (envelope.shape) {
    case 'status':
      return envelope.data.map((item) => row(item, item.state))
    case 'machine':
      return envelope.data.map((item) =>
        row(item, item.cpu === undefined ? item.state : `${f.number(item.cpu)} % CPU`),
      )
    case 'meter':
      return envelope.data.map((item) =>
        row(item, `${f.number(item.value)} / ${unit(item.max, item.unit)}`),
      )
    case 'stat':
      return envelope.data.map((item) => row(item, unit(item.value, item.unit)))
    case 'list':
      return envelope.data.map((item) => row(item, String(item.value ?? item.detail ?? '')))
  }
}

function widgetRows(widget: SnapshotWidget, sources: Snapshot['sources'], f: Format): Row[] {
  const envelope = widget.source === undefined ? undefined : sources[widget.source]
  if (envelope === undefined) return []
  const rows = rowsOf(envelope, f)
  if (rows.length > 0) return rows
  // A source with no items keeps its place and says why: a failed read must not look like no section.
  const state = envelope.state === 'error' ? 'failed' : envelope.data === null ? 'loading' : 'none'
  return [{ key: 'state', label: widget.title ?? widget.id, value: state, link: widget.link }]
}

/** The age of a section whose data is older than its source allows; said only while the page is live. */
function sectionAge(
  section: SnapshotSection,
  sources: Snapshot['sources'],
  now: number,
  f: Format,
): string | undefined {
  const old = section.widgets
    .flatMap((widget) => (widget.source === undefined ? [] : [sources[widget.source]]))
    .flatMap((envelope) =>
      envelope?.at != null &&
      (envelope.state !== 'fresh' || now - Date.parse(envelope.at) > envelope.staleAfter)
        ? [Date.parse(envelope.at)]
        : [],
    )
  return old.length === 0 ? undefined : `From ${f.relative(Math.min(...old), now)}`
}

const JUST_NOW_MS = 60_000

function ageOf(seenAt: number, now: number, f: Format): string {
  return now - seenAt < JUST_NOW_MS ? 'Updated just now' : `Updated ${f.relative(seenAt, now)}`
}

function MarkText({ mark, now }: { mark: Mark; now: number }): ReactElement {
  const f = useFormat()
  if (mark.live) return <Status tone="neutral">Live</Status>
  const age = mark.seenAt === null ? 'No data yet' : ageOf(mark.seenAt, now, f)
  return <Status tone={mark.away ? 'warn' : 'neutral'}>{age}</Status>
}

export function View({
  snapshot,
  mark,
  now,
}: {
  snapshot: Snapshot | undefined
  /** null leaves the mark's box empty: the stored page does not know its own age. */
  mark: Mark | null
  now: number
}): ReactElement {
  const f = useFormat()
  const page = snapshot?.pages[0]
  return (
    <main className="flex flex-col gap-6 p-6">
      <header className="flex items-center justify-between gap-4">
        <Heading level={1}>Start</Heading>
        {/* Start-aligned in a fixed box: the word changes, its left edge does not. */}
        <div className="flex h-6 w-48 items-center">
          {mark !== null && <MarkText mark={mark} now={now} />}
        </div>
      </header>
      {snapshot !== undefined &&
        page?.sections.map((section) => {
          const own = section.widgets.filter((widget) => OWN.has(widget.type))
          const rows = section.widgets
            .filter((widget) => !OWN.has(widget.type))
            .flatMap((widget) =>
              widgetRows(widget, snapshot.sources, f).map((row) => ({
                ...row,
                key: `${widget.id}/${row.key}`,
              })),
            )
          if (rows.length === 0 && own.length === 0) return null
          // Where a section lists nothing itself, its parts carry their own titles.
          const listed = rows.length > 0
          return (
            // Not `Section`: its collapsing alone costs a fifth of the first-load budget.
            <section key={section.id} className="flex flex-col gap-2">
              {listed && (
                <div className="flex h-6 items-baseline gap-2">
                  <Heading level={2}>{section.title ?? section.id}</Heading>
                  {mark?.live === true && (
                    <span className="text-muted-foreground">
                      {sectionAge(section, snapshot.sources, now, f)}
                    </span>
                  )}
                </div>
              )}
              {own.map((widget) => (
                <div key={widget.id} data-shot={widget.type}>
                  <OwnWidget
                    widget={widget}
                    title={listed ? undefined : section.title}
                    page={page}
                    sources={snapshot.sources}
                    now={now}
                  />
                </div>
              ))}
              {listed && (
                <DividedList padding="compact" label={section.title ?? section.id}>
                  {rows.map((row) => (
                    <DividedItem key={row.key} className="flex gap-4">
                      <span className="min-w-0 flex-1 truncate">
                        {row.link === undefined ? (
                          row.label
                        ) : (
                          <PageLink href={row.link}>{row.label}</PageLink>
                        )}
                      </span>
                      <span className="w-32 truncate text-right text-muted-foreground tabular-nums">
                        {row.value}
                      </span>
                    </DividedItem>
                  ))}
                </DividedList>
              )}
            </section>
          )
        })}
    </main>
  )
}
