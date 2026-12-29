/**
 * The page as plain lists, one per section. Every row is one truncated line and the mark has a fixed
 * box, so a value can change in place and nothing moves. Drawn from the same snapshot by the live app
 * and by `markup.tsx`; widgets and layout come later.
 */
import { useFormat, type Format } from 'basalt-ui'
import type { Envelope, Snapshot, SnapshotPage } from 'basalt-ui-startpage/core'
import { PageLink } from 'basalt-ui-startpage/react'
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

function widgetRows(
  widget: SnapshotSection['widgets'][number],
  sources: Snapshot['sources'],
  f: Format,
): Row[] {
  if (widget.type === 'links') {
    // The server checked the options against the widget's schema.
    const items = (widget.options['items'] ?? []) as readonly { label: string; link: string }[]
    return items.map((item, index) => ({
      key: String(index),
      label: item.label,
      value: '',
      link: item.link,
    }))
  }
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
          const rows = section.widgets.flatMap((widget) =>
            widgetRows(widget, snapshot.sources, f).map((row) => ({
              ...row,
              key: `${widget.id}/${row.key}`,
            })),
          )
          // Search and clock have nothing to list yet.
          if (rows.length === 0) return null
          return (
            // Not `Section`: its collapsing alone costs a fifth of the first-load budget.
            <section key={section.id} className="flex flex-col gap-2">
              <div className="flex h-6 items-baseline gap-2">
                <Heading level={2}>{section.title ?? section.id}</Heading>
                {mark?.live === true && (
                  <span className="text-muted-foreground">
                    {sectionAge(section, snapshot.sources, now, f)}
                  </span>
                )}
              </div>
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
            </section>
          )
        })}
    </main>
  )
}
