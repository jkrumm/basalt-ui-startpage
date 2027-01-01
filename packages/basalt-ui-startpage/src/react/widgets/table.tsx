/** Rows with named columns from any source: the page file says which, of what kind and in what order. */
import { useFormat, type Format } from 'basalt-ui'
import { Button } from 'basalt-ui/ui/button'
import { Num } from 'basalt-ui/ui/num'
import { Status } from 'basalt-ui/ui/status'
import { StaticTable } from 'basalt-ui/ui/table'
import { useState, type ReactElement, type ReactNode } from 'react'
import type { RowItem } from '../../core/shapes.ts'
import type { TableColumn } from '../../core/widget.ts'
import { PageLink } from '../page-link.tsx'
import { Frame, Hold, type WidgetProps } from './frame.tsx'
import { filterColumns, filterRows, narrowKeys, valuesOf } from './table-model.ts'

export type TableProps = WidgetProps<'row'> & {
  readonly columns: readonly TableColumn[]
}

const headOf = ({ key, label }: TableColumn) =>
  label ?? key.slice(0, 1).toUpperCase() + key.slice(1)

/** What one cell shows. A value the kind cannot read is said as it came. */
function cellOf(f: Format, column: TableColumn, row: RowItem, now: number): ReactNode {
  const value = row[column.key]
  if (value === undefined || value === '') return <Hold loading={false} />
  const words = String(value)
  switch (column.kind) {
    case 'link':
      return (
        // The link of the name reaches over its whole row.
        <PageLink href={row.link ?? ''} className="after:absolute after:inset-0">
          {words}
        </PageLink>
      )
    case 'state':
      return <Status tone={column.tones?.[words] ?? 'neutral'}>{words}</Status>
    case 'time': {
      const at = Date.parse(words)
      if (Number.isNaN(at)) return words
      // A stored page does not know the time: it says no age.
      return now === 0 ? null : f.relative(at, now, { style: 'compact' })
    }
    case 'number':
      return typeof value === 'number' ? <Num value={value} /> : words
    default:
      return words
  }
}

/** The presses of one filtered column: all, and one per value its rows hold. */
function Filter({
  column,
  rows,
  chosen,
  choose,
}: {
  column: TableColumn
  rows: readonly RowItem[]
  chosen: string | undefined
  choose: (value: string | undefined) => void
}): ReactElement {
  const values = valuesOf(rows, column.key)
  const pressed = chosen !== undefined && values.has(chosen) ? chosen : undefined
  return (
    <fieldset aria-label={headOf(column)} className="flex min-w-0 flex-wrap gap-1">
      {[
        { value: undefined, label: 'All', count: rows.length },
        ...[...values].map(([value, count]) => ({ value, label: value, count })),
      ].map(({ value, label, count }) => (
        <Button
          key={label}
          size="sm"
          variant={value === pressed ? 'secondary' : 'ghost'}
          aria-pressed={value === pressed}
          onClick={() => choose(value)}
        >
          {label}
          <span className="text-muted-foreground tabular-nums">{count}</span>
        </Button>
      ))}
    </fieldset>
  )
}

export function TableCard({ columns, ...frame }: TableProps): ReactElement {
  const f = useFormat()
  // Not kept: a new tab shows every row.
  const [chosen, setChosen] = useState<Readonly<Record<string, string>>>({})
  const narrow = narrowKeys(columns)
  // The stylesheet finds a column by this mark on each of its cells: StaticTable takes content, not classes.
  const cell = ({ key, kind }: TableColumn, content: ReactNode) => (
    <span key={key} data-kind={kind} data-narrow={narrow.has(key) ? 'kept' : 'dropped'}>
      {content}
    </span>
  )

  const choose = (key: string, value: string | undefined) =>
    setChosen((before) => {
      const { [key]: _, ...others } = before
      return value === undefined ? others : { ...others, [key]: value }
    })

  return (
    <Frame {...frame} emptyText="Nothing here right now" flush>
      {(items, loading) => {
        const rows = items.filter((item) => item !== undefined)
        // Without a row, loading or failed, the placeholders hold the card's size.
        const shown = rows.length === 0 ? items : filterRows(rows, chosen)
        const filtered = filterColumns(columns, rows)
        return (
          <>
            {filtered.length > 0 && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 px-4 pb-1 @max-regular:px-3">
                {filtered.map((column) => (
                  <Filter
                    key={column.key}
                    column={column}
                    rows={rows}
                    chosen={chosen[column.key]}
                    choose={(value) => choose(column.key, value)}
                  />
                ))}
              </div>
            )}
            <StaticTable
              aria-label={frame.title}
              data-startpage="table"
              size="sm"
              head={columns.map((column) => cell(column, headOf(column)))}
              numericColumns={columns.flatMap(({ kind }, index) =>
                kind === 'number' ? [index] : [],
              )}
              rows={shown.map((row) =>
                columns.map((column) =>
                  cell(
                    column,
                    row === undefined ? (
                      <Hold loading={loading} className="w-16" />
                    ) : (
                      cellOf(f, column, row, frame.now)
                    ),
                  ),
                ),
              )}
            />
          </>
        )
      }}
    </Frame>
  )
}
