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
