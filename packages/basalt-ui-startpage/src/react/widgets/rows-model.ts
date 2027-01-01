/** The rows of a card that reads several sources (markets, figures): one row per id, its fields filled in by each in turn. */
import type { Shape, ShapeItem } from '../../core/shapes.ts'
import type { Envelope, SourceState } from '../../core/snapshot.ts'

/** The worst state of the sources is the state of the card. */
const RANKS: readonly SourceState[] = ['fresh', 'loading', 'stale', 'error']

/** A row stands where its id is first given; a later source only adds what the earlier ones lack. */
function mergeRows<T extends { readonly id: string }>(lists: readonly (readonly T[])[]): T[] {
  const rows = new Map<string, T>()
  for (const item of lists.flat()) rows.set(item.id, { ...item, ...rows.get(item.id) })
  return [...rows.values()]
}

/** When a source's data gets old: the card says the age of the one that gets old first. */
const oldAt = ({ at, staleAfter }: Envelope<Shape>) =>
  at === null ? Number.POSITIVE_INFINITY : Date.parse(at) + staleAfter

/** One envelope for the card: `undefined` while no source has answered. */
export function rowsOf<S extends Shape>(
  envelopes: readonly (Envelope<S> | undefined)[],
): Envelope<S> | undefined {
  const given = envelopes.filter((envelope) => envelope !== undefined)
  const [first] = given
  if (first === undefined || (given.length === 1 && envelopes.length === 1)) return first
  const read = given.filter((envelope) => envelope.data !== null)
  const waiting = envelopes.length > given.length
  const worst = given.reduce((a, b) => (RANKS.indexOf(b.state) > RANKS.indexOf(a.state) ? b : a))
  const oldest = read.length === 0 ? first : read.reduce((a, b) => (oldAt(b) < oldAt(a) ? b : a))
  return {
    shape: first.shape,
    state: waiting && worst.state === 'fresh' ? 'loading' : worst.state,
    error: given.find((envelope) => envelope.error !== null)?.error ?? null,
    at: oldest.at,
    staleAfter: oldest.staleAfter,
    data:
      read.length === 0
        ? null
        : mergeRows(
            read.map((envelope) => (envelope.data ?? []) as unknown as readonly ShapeItem<S>[]),
          ),
  } as Envelope<S>
}
