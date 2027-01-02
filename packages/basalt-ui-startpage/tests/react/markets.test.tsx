import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { seedPage, type Envelope, type QuoteItem } from '../../src/core/index.ts'
import { MarketsCard } from '../../src/react/widgets/markets.tsx'
import { rowsOf } from '../../src/react/widgets/rows-model.ts'

const NOW = new Date('2030-01-01T12:00:00Z')
const seeded = seedPage(NOW).snapshot.sources['markets'] as Envelope<'quote'>

const source = (data: QuoteItem[] | null, part: Partial<Envelope<'quote'>> = {}) =>
  ({
    ...seeded,
    data,
    at: data === null ? null : seeded.at,
    ...part,
  }) as Envelope<'quote'>

describe('a market with gaps', () => {
  test('keeps its row and shows the changes it has, without a price or a line', () => {
    const gold = source([{ id: 'gold', label: 'Gold', day: -1.1, week: 2.3, year: 31.5 }])
    const markup = renderToStaticMarkup(
      <MarketsCard title="Markets" envelopes={[gold]} now={NOW.getTime()} />,
    )
    expect(markup).toContain('Gold')
    expect(markup).toContain('31.5%')
    expect(markup).not.toContain('<svg')
  })
})

describe('the rows of a market table from two sources', () => {
  const prices = source([{ id: 'btc', label: 'Bitcoin', price: 61_250, day: 1 }])
  const figures = source([
    { id: 'world', label: 'All-world', year: 9 },
    { id: 'btc', label: 'Coin', detail: 'Cycle 42 of 100', day: 5 },
  ])

  test('one row per id, in the order first given, each filling in what an earlier one lacks', () => {
    expect(rowsOf([figures, prices])?.data?.map((row) => row.id)).toEqual(['world', 'btc'])
    expect(rowsOf([prices, figures])?.data?.[0]).toEqual({
      id: 'btc',
      label: 'Bitcoin',
      detail: 'Cycle 42 of 100',
      price: 61_250,
      day: 1,
    })
  })

  test('the card says the worst state of its sources and keeps the rows it has', () => {
    const failing = source([], { state: 'error', error: 'no answer' })
    const merged = rowsOf([prices, failing])
    expect(merged?.state).toBe('error')
    expect(merged?.error).toBe('no answer')
    expect(merged?.data).toHaveLength(1)
  })

  test('a source that has not answered leaves the card loading, and with none there is no card data', () => {
    expect(rowsOf([prices, undefined])?.state).toBe('loading')
    expect(rowsOf([undefined, undefined])).toBeUndefined()
    expect(rowsOf([source(null, { state: 'loading' })])?.data).toBeNull()
  })

  test('its age is that of the source that gets old first', () => {
    const early = source(figures.data, { at: '2030-01-01T08:00:00Z', staleAfter: 1000 })
    expect(rowsOf([prices, early])?.at).toBe('2030-01-01T08:00:00Z')
  })
})
