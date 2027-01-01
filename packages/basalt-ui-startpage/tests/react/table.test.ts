import { describe, expect, test } from 'bun:test'
import { dataSchemas, type RowItem, type TableColumn } from '../../src/core/index.ts'
import {
  filterColumns,
  filterRows,
  narrowKeys,
  valuesOf,
} from '../../src/react/widgets/table-model.ts'
import { nextSort, shownRows, sortRows } from '../../src/react/widgets/table-sort.ts'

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

describe('the order of a table', () => {
  const columns: TableColumn[] = [
    { key: 'title', kind: 'link' },
    { key: 'status', kind: 'state', tones: { Late: 'bad', Done: 'good' } },
    { key: 'items', kind: 'number' },
    { key: 'updated', kind: 'time' },
  ]
  const items: RowItem[] = [
    { id: 'a', title: 'Box 10', status: 'Done', items: 2, updated: '2030-01-02T09:00:00+02:00' },
    { id: 'b', title: 'box 2', status: 'Open', updated: '2030-01-02T08:00:00Z' },
    { id: 'c', title: 'Crate', status: 'Late', items: 10, updated: 'soon' },
    { id: 'd', title: 'Drum', status: 'Open', items: 1, updated: '2030-01-01T23:00:00Z' },
  ]
  const order = (key: string, turned = false) =>
    sortRows(items, columns, { key, turned }).map((row) => row.id)

  test('a press sorts, the next turns, the third gives the source its order back', () => {
    const first = nextSort(undefined, 'title')
    const second = nextSort(first, 'title')
    expect([first, second, nextSort(second, 'title')]).toEqual([
      { key: 'title', turned: false },
      { key: 'title', turned: true },
      undefined,
    ])
    expect(nextSort(second, 'items')).toEqual({ key: 'items', turned: false })
    expect(sortRows(items, columns, undefined)).toBe(items)
  })

  test('a time by its moment with the latest first, and one nobody can read last either way', () => {
    expect(order('updated')).toEqual(['b', 'a', 'd', 'c'])
    expect(order('updated', true)).toEqual(['d', 'a', 'b', 'c'])
  })

  test('a state by its tone, and equal rows as the source gave them', () => {
    expect(order('status')).toEqual(['c', 'b', 'd', 'a'])
    expect(order('status', true)).toEqual(['a', 'b', 'd', 'c'])
  })

  test('words with their numbers counted, numbers by value, a missing one last', () => {
    expect(order('title')).toEqual(['b', 'a', 'c', 'd'])
    expect(order('items')).toEqual(['d', 'a', 'c', 'b'])
    expect(order('items', true)).toEqual(['c', 'a', 'd', 'b'])
  })

  test('a card filters and sorts all rows before it cuts to its first', () => {
    const drawn = (chosen: Record<string, string>, limit: number | undefined) =>
      shownRows({
        rows: items,
        chosen,
        columns,
        sort: { key: 'items', turned: true },
        limit,
      }).map((row) => row.id)

    expect(drawn({}, 2)).toEqual(['c', 'a'])
    expect(drawn({ status: 'Open' }, 1)).toEqual(['d'])
    expect(drawn({}, undefined)).toEqual(['c', 'a', 'd', 'b'])
  })
})
