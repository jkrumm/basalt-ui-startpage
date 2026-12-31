/** The rows of a market table from the sources it reads: one row per id, its fields filled in by each in turn. */
import type { QuoteItem } from '../../core/shapes.ts'
import type { Envelope, SourceState } from '../../core/snapshot.ts'

/** The worst state of the sources is the state of the card. */
const RANKS: readonly SourceState[] = ['fresh', 'loading', 'stale', 'error']

/** A row stands where its id is first given; a later source only adds what the earlier ones lack. */
function mergeQuotes(lists: readonly (readonly QuoteItem[])[]): QuoteItem[] {
  const rows = new Map<string, QuoteItem>()
  for (const item of lists.flat()) rows.set(item.id, { ...item, ...rows.get(item.id) })
  return [...rows.values()]
}

/** When a source's data gets old: the card says the age of the one that gets old first. */
const oldAt = ({ at, staleAfter }: Envelope<'quote'>) =>
  at === null ? Number.POSITIVE_INFINITY : Date.parse(at) + staleAfter

/** One envelope for the card: `undefined` while no source has answered. */
export function quotesOf(
  envelopes: readonly (Envelope<'quote'> | undefined)[],
): Envelope<'quote'> | undefined {
  const given = envelopes.filter((envelope) => envelope !== undefined)
  const [first] = given
  if (first === undefined || (given.length === 1 && envelopes.length === 1)) return first
  const read = given.filter((envelope) => envelope.data !== null)
  const waiting = envelopes.length > given.length
  const worst = given.reduce((a, b) => (RANKS.indexOf(b.state) > RANKS.indexOf(a.state) ? b : a))
  const oldest = read.length === 0 ? first : read.reduce((a, b) => (oldAt(b) < oldAt(a) ? b : a))
  return {
    shape: 'quote',
    state: waiting && worst.state === 'fresh' ? 'loading' : worst.state,
    error: given.find((envelope) => envelope.error !== null)?.error ?? null,
    at: oldest.at,
    staleAfter: oldest.staleAfter,
    data: read.length === 0 ? null : mergeQuotes(read.map((envelope) => envelope.data ?? [])),
  } as Envelope<'quote'>
}
