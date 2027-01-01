/** The order of the table of rows. Apart from its model, which the slot reads: this loads with the table only. */
import type { RowItem } from '../../core/shapes.ts'
import type { TableColumn } from '../../core/widget.ts'
import { filterRows } from './table-model.ts'

/** The column the rows are sorted by; `turned` after a second press. Without one they keep the source's order. */
export type Sort = { readonly key: string; readonly turned: boolean }

/** A press on a head: its first order, then the other one, then the source's. */
export function nextSort(before: Sort | undefined, key: string): Sort | undefined {
  if (before?.key !== key) return { key, turned: false }
  return before.turned ? undefined : { key, turned: true }
}

/** Which way a sorted column runs. A time starts with the latest, every other kind with the lowest. */
export function directionOf({ kind }: TableColumn, turned: boolean): 'ascending' | 'descending' {
  return (kind === 'time') === turned ? 'ascending' : 'descending'
}

const words = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** States stand by what they ask of the reader: the bad first, the good last. */
const TONE_RANK = { bad: 0, warn: 1, neutral: 2, good: 3 } as const

type Value = RowItem[string] | undefined

/** What orders two values of one column; `undefined` for one its kind cannot read. */
function rankOf({ kind, tones }: TableColumn, value: Value): readonly [number, string] | undefined {
  if (value === undefined || value === '') return undefined
  const said = String(value)
  switch (kind) {
    case 'time': {
      const at = Date.parse(said)
      return Number.isNaN(at) ? undefined : [at, '']
    }
    case 'number':
      return typeof value === 'number' ? [value, ''] : undefined
    case 'state':
      return [TONE_RANK[tones?.[said] ?? 'neutral'], said]
    default:
      return [0, said]
  }
}

/** Equal rows keep the source's order, and a row without a readable value stands last either way. */
export function sortRows(
  rows: readonly RowItem[],
  columns: readonly TableColumn[],
  sort: Sort | undefined,
): readonly RowItem[] {
  const column = columns.find(({ key }) => key === sort?.key)
  if (sort === undefined || column === undefined) return rows
  const sign = directionOf(column, sort.turned) === 'ascending' ? 1 : -1
  return rows
    .map((row) => ({ row, rank: rankOf(column, row[column.key]) }))
    .sort(({ rank: a }, { rank: b }) => {
      if (a === undefined || b === undefined) return Number(!a) - Number(!b)
      return sign * (a[0] - b[0] || words.compare(a[1], b[1]))
    })
    .map(({ row }) => row)
}

/** The rows a card draws: filtered and sorted over all of them, then cut to the first. */
export function shownRows({
  rows,
  chosen,
  columns,
  sort,
  limit,
}: {
  rows: readonly RowItem[]
  chosen: Readonly<Record<string, string>>
  columns: readonly TableColumn[]
  sort: Sort | undefined
  limit: number | undefined
}): readonly RowItem[] {
  return sortRows(filterRows(rows, chosen), columns, sort).slice(0, limit)
}
