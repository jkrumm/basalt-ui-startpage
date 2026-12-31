import { describe, expect, test } from 'bun:test'
import { seedPage, type Envelope, type QuoteItem } from '../../src/core/index.ts'
import { quotesOf } from '../../src/react/widgets/markets-model.ts'

const NOW = new Date('2030-01-01T12:00:00Z')
const seeded = seedPage(NOW).snapshot.sources['markets'] as Envelope<'quote'>

const source = (data: QuoteItem[] | null, part: Partial<Envelope<'quote'>> = {}) =>
  ({
    ...seeded,
    data,
    at: data === null ? null : seeded.at,
    ...part,
  }) as Envelope<'quote'>

describe('the rows of a market table from two sources', () => {
  const prices = source([{ id: 'btc', label: 'Bitcoin', price: 61_250, day: 1 }])
  const figures = source([
    { id: 'world', label: 'All-world', year: 9 },
    { id: 'btc', label: 'Coin', detail: 'Cycle 42 of 100', day: 5 },
  ])

  test('one row per id, in the order first given, each filling in what an earlier one lacks', () => {
    expect(quotesOf([figures, prices])?.data?.map((row) => row.id)).toEqual(['world', 'btc'])
    expect(quotesOf([prices, figures])?.data?.[0]).toEqual({
      id: 'btc',
      label: 'Bitcoin',
      detail: 'Cycle 42 of 100',
      price: 61_250,
      day: 1,
    })
  })

  test('the card says the worst state of its sources and keeps the rows it has', () => {
    const failing = source([], { state: 'error', error: 'no answer' })
    const merged = quotesOf([prices, failing])
    expect(merged?.state).toBe('error')
    expect(merged?.error).toBe('no answer')
    expect(merged?.data).toHaveLength(1)
  })

  test('a source that has not answered leaves the card loading, and with none there is no card data', () => {
    expect(quotesOf([prices, undefined])?.state).toBe('loading')
    expect(quotesOf([undefined, undefined])).toBeUndefined()
    expect(quotesOf([source(null, { state: 'loading' })])?.data).toBeNull()
  })

  test('its age is that of the source that gets old first', () => {
    const early = source(figures.data, { at: '2030-01-01T08:00:00Z', staleAfter: 1000 })
    expect(quotesOf([prices, early])?.at).toBe('2030-01-01T08:00:00Z')
  })
})
