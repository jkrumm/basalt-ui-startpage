import { describe, expect, test } from 'bun:test'
import { dataSchemas, type RowItem, type TableColumn } from '../../src/core/index.ts'
import {
  filterColumns,
  filterRows,
  narrowKeys,
  valuesOf,
} from '../../src/react/widgets/table-model.ts'

const column = (key: string, kind: TableColumn['kind'], narrow?: boolean): TableColumn => ({
  key,
  kind,
  ...(narrow !== undefined && { narrow }),
})

const rows: RowItem[] = [
  { id: 'a', status: 'Open' },
  { id: 'b', status: 'Late' },
  { id: 'c', status: 'Open' },
]

describe('the columns of a narrow card', () => {
  const columns = [
    column('number', 'text'),
    column('title', 'link'),
    column('checks', 'state'),
    column('review', 'state'),
    column('updated', 'time'),
  ]

  test('the link, the first state and the first time where the file says nothing', () => {
    expect([...narrowKeys(columns)]).toEqual(['title', 'checks', 'updated'])
  })

  test('only what the file marks', () => {
    const marked = [column('title', 'link', true), column('checks', 'state'), columns[3]!]
    expect([...narrowKeys(marked)]).toEqual(['title'])
  })
})

describe('the rows of a table', () => {
  test('one press per value, with its number of rows, in the order first seen', () => {
    expect([...valuesOf(rows, 'status')]).toEqual([
      ['Open', 2],
      ['Late', 1],
    ])
  })

  test('presses only for a state column that asks for them and has two values', () => {
    const asked: TableColumn[] = [
      { key: 'status', kind: 'state', filter: true },
      { key: 'status', kind: 'text', filter: true },
      { key: 'missing', kind: 'state', filter: true },
    ]
    expect(filterColumns(asked, rows)).toEqual([asked[0]!])
  })

  test('a pressed value leaves its rows, and one that no row holds filters nothing', () => {
    expect(filterRows(rows, { status: 'Open' }).map((row) => row.id)).toEqual(['a', 'c'])
    expect(filterRows(rows, { status: 'Done' })).toHaveLength(3)
  })

  test('a row keeps the keys its columns may show, and refuses a value that is no scalar', () => {
    const kept = dataSchemas.row.parse([{ id: 'a', title: 'Shelf', items: 2, done: false }])
    expect(kept[0]).toEqual({ id: 'a', title: 'Shelf', items: 2, done: false })
    expect(dataSchemas.row.safeParse([{ id: 'a', tags: ['x'] }]).success).toBe(false)
  })
})
