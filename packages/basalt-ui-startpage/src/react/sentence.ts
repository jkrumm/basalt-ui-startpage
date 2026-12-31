/**
 * The one sentence of the page: all well, or what is off since when. It names a moment, never an age: a stored page is
 * painted long after it was written, and an age in it would be wrong.
 */
// Types only: the schemas stay out of the client's first load.
import type { ItemState } from '../core/shapes.ts'
import type { Snapshot } from '../core/snapshot.ts'
import { STATE_WORD } from './widgets/state.ts'

/** What is said first; a state that is not here is not off. */
const RANK: Partial<Record<ItemState, number>> = { down: 0, warn: 1, unknown: 2 }
const UNREAD_RANK = 3
const NAMED_MAX = 3
const DAY_MS = 86_400_000

type Off = { readonly rank: number; readonly text: string; readonly since: number | undefined }

export type Moments = {
  /** A time of day, for a moment within a day of the data that reports it. */
  readonly time: (at: number) => string
  /** A day, for anything older. */
  readonly day: (at: number) => string
}

/** Empty while there is nothing to say: no page yet, or a source that has not answered and nothing off so far. */
export function sentence(snapshot: Snapshot | undefined, moments: Moments): string {
  if (snapshot === undefined) return ''
  const names = namesOf(snapshot)
  const off: Off[] = []
  let loading = false
  let known = false
  // Two sources may list one service, such as all monitors and those of one host.
  const counted = new Set<string>()
  for (const [id, envelope] of Object.entries(snapshot.sources)) {
    const read = envelope.at === null ? undefined : Date.parse(envelope.at)
    const since = (at: number | undefined) => {
      if (at === undefined) return ''
      const recent = read === undefined || read - at < DAY_MS
      return ` since ${recent ? moments.time(at) : moments.day(at)}`
    }
    if (envelope.state === 'loading') loading = true
    if (envelope.data !== null) known = true
    if (envelope.state === 'error' || envelope.state === 'stale') {
      off.push({
        rank: UNREAD_RANK,
        text: `${names.get(id) ?? id} not read${since(read)}`,
        since: read,
      })
    }
    if (envelope.shape !== 'status' && envelope.shape !== 'machine') continue
    for (const item of envelope.data ?? []) {
      const rank = RANK[item.state]
      if (rank === undefined) continue
      const key = `${envelope.shape} ${item.id} ${item.label}`
      if (counted.has(key)) continue
      counted.add(key)
      // The last sample of a machine is not when its state began, so only `since` names a time.
      const at = item.since === undefined ? undefined : Date.parse(item.since)
      const word = STATE_WORD[item.state].toLowerCase()
      off.push({ rank, text: `${item.label} ${word}${since(at)}`, since: at })
    }
  }
  if (off.length === 0) return loading || !known ? '' : 'All well'
  // Worst first, and within that the one that began last: it is the news.
  const said = off.toSorted((a, b) => a.rank - b.rank || (b.since ?? 0) - (a.since ?? 0))
  const named = said.slice(0, NAMED_MAX).map((entry) => entry.text)
  const more = said.length - named.length
  return more === 0 ? named.join(', ') : `${named.join(', ')} and ${more} more`
}

/** What the page calls each source: the title of the first widget that draws it, or of its section. */
function namesOf(snapshot: Snapshot): Map<string, string> {
  const names = new Map<string, string>()
  for (const section of snapshot.pages.flatMap((page) => page.sections)) {
    for (const widget of section.widgets) {
      const name = widget.title ?? section.title
      if (widget.source !== undefined && name !== undefined && !names.has(widget.source)) {
        names.set(widget.source, name)
      }
      // The sources of the card of services are called what their tabs are.
      if (widget.type !== 'services') continue
      for (const tab of widget.options['tabs'] as readonly { label: string; source: string }[]) {
        if (!names.has(tab.source)) names.set(tab.source, tab.label)
      }
    }
  }
  return names
}
