/**
 * The table arrives after the first load, as the market table does (docs/concept.md, Painting). Until then a box of about
 * its height holds its place.
 */
import { Skeleton } from 'basalt-ui/ui/skeleton'
import { lazy, Suspense, type ReactElement } from 'react'
import { Frame } from './frame.tsx'
import { filterColumns, ROWS_EXPECTED } from './table-model.ts'
import type { TableProps } from './table.tsx'

const LazyTable = lazy(() =>
  import('./table.tsx').then((module) => ({ default: module.TableCard })),
)

/** The head row, one row per item and the row of presses, in px, as the table draws them where no name wraps. */
const HEAD_PX = 33
const ROW_PX = 28
const FILTER_PX = 32

export function TableWidget(props: TableProps): ReactElement {
  const { title, link, now, envelope } = props
  const data = envelope?.data ?? []
  const rows = Math.min(data.length || ROWS_EXPECTED, props.limit ?? Infinity)
  const filtered = filterColumns(props.columns, data).length > 0
  return (
    <Suspense
      fallback={
        <Frame title={title} link={link} now={now} envelope={undefined} emptyText="" flush>
          {() => <Skeleton height={(filtered ? FILTER_PX : 0) + HEAD_PX + rows * ROW_PX} />}
        </Frame>
      }
    >
      <LazyTable {...props} />
    </Suspense>
  )
}
