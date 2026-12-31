/**
 * The market table arrives after the first load, as the small charts and the weather do: with it in, the page is over
 * its first-load budget (docs/concept.md, Painting). Until then a box of the table's height holds its place.
 */
import { Skeleton } from 'basalt-ui/ui/skeleton'
import { lazy, Suspense, type ReactElement } from 'react'
import { Frame } from './frame.tsx'
import type { MarketsProps } from './markets.tsx'

const LazyMarkets = lazy(() =>
  import('./markets.tsx').then((module) => ({ default: module.MarketsCard })),
)

/** The head row with its line under it, and one row per market, in px, as the table draws them. */
const HEAD_PX = 33
const ROW_PX = 40
const ROWS_EXPECTED = 4

export function MarketsWidget(props: MarketsProps): ReactElement {
  const { title, link, now, envelopes } = props
  // Until the sources are merged: the longest of them.
  const rows = Math.max(...envelopes.map((envelope) => envelope?.data?.length ?? 0), 0)
  return (
    <Suspense
      fallback={
        <Frame title={title} link={link} now={now} envelope={undefined} emptyText="" flush>
          {() => <Skeleton height={HEAD_PX + (rows || ROWS_EXPECTED) * ROW_PX} />}
        </Frame>
      }
    >
      <LazyMarkets {...props} />
    </Suspense>
  )
}
