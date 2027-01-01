import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Envelope, TableColumn } from '../../src/core/index.ts'
import { TableCard } from '../../src/react/widgets/table.tsx'

const columns: readonly TableColumn[] = [{ key: 'title', kind: 'link' }]

describe('a table whose source never answered', () => {
  test('keeps its placeholder rows', () => {
    const failed: Envelope<'row'> = {
      shape: 'row',
      state: 'error',
      data: null,
      at: null,
      staleAfter: 60_000,
      error: 'no answer',
    }
    const page = renderToStaticMarkup(
      <TableCard title="Orders" columns={columns} envelope={failed} now={0} />,
    )
    expect(page.match(/data-narrow="kept"/g)).toHaveLength(5)
  })
})

describe('a table that names its first rows', () => {
  const rows: Envelope<'row'> = {
    shape: 'row',
    state: 'fresh',
    data: [
      { id: 'a', title: 'Shelf' },
      { id: 'b', title: 'Crate' },
      { id: 'c', title: 'Drum' },
    ],
    at: '2030-01-01T12:00:00Z',
    staleAfter: 60_000,
    error: null,
  }
  const draw = (limit: number) =>
    renderToStaticMarkup(
      <TableCard title="Orders" columns={columns} limit={limit} envelope={rows} now={0} />,
    )

  test('shows them and one press that says the count of all', () => {
    const page = draw(2)
    expect(page).toContain('All 3 rows')
    expect(page).not.toContain('Drum')
  })

  test('has no press where they hold every row', () => {
    expect(draw(3)).not.toContain('All 3 rows')
  })
})
