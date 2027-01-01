/** What the table of rows shows: which columns a narrow card keeps, which rows a pressed state leaves. */
import type { RowItem } from '../../core/shapes.ts'
import type { TableColumn } from '../../core/widget.ts'

/** The rows a table holds room for before it has any. */
export const ROWS_EXPECTED = 4

/** The keys of the columns a narrow card keeps. */
export function narrowKeys(columns: readonly TableColumn[]): ReadonlySet<string> {
  const said = columns.filter((column) => column.narrow === true)
  const kept =
    said.length > 0
      ? said
      : (['link', 'state', 'time'] as const).flatMap(
          (kind) => columns.find((column) => column.kind === kind) ?? [],
        )
  return new Set(kept.map((column) => column.key))
}

/** The values of a column with their number of rows, in the order first seen. */
export function valuesOf(rows: readonly RowItem[], key: string): ReadonlyMap<string, number> {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const value = row[key]
    if (value !== undefined) counts.set(String(value), (counts.get(String(value)) ?? 0) + 1)
  }
  return counts
}

/** The columns that have presses above the table: one value alone gives nothing to choose. */
export function filterColumns(
  columns: readonly TableColumn[],
  rows: readonly RowItem[],
): readonly TableColumn[] {
  return columns.filter(
    ({ key, kind, filter }) => filter === true && kind === 'state' && valuesOf(rows, key).size > 1,
  )
}

/** The pressed value of each filtered column; a value no row holds any more filters nothing. */
export function filterRows(
  rows: readonly RowItem[],
  chosen: Readonly<Record<string, string>>,
): readonly RowItem[] {
  const active = Object.entries(chosen).filter(([key, value]) => valuesOf(rows, key).has(value))
  return rows.filter((row) => active.every(([key, value]) => String(row[key]) === value))
}
