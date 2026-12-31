import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { seedPage, type Envelope } from '../../src/core/index.ts'
import { ClockFace, FeedWidget, LinksWidget, picturePath } from '../../src/react/index.ts'

const NOW = new Date('2030-01-01T12:00:00Z')
const now = NOW.getTime()

function news(state?: 'stale'): Envelope<'list'> {
  return seedPage(NOW, state).snapshot.sources['news'] as Envelope<'list'>
}

/** What a reader sees: the markup without its tags. */
function text(element: Parameters<typeof renderToStaticMarkup>[0]): string {
  return renderToStaticMarkup(element)
    .replaceAll(/<[^>]*>/g, ' ')
    .replaceAll(/\s+/g, ' ')
}

test('links show their name, with an icon or the first letter', () => {
  const items = [
    { label: 'Docs', link: 'https://docs.example.com', icon: 'book-open', group: 'Work' },
    { label: 'weather', link: 'https://weather.example.com' },
    { label: 'Bad', link: 'javascript:alert(1)' },
  ]
  const markup = renderToStaticMarkup(<LinksWidget title="Links" items={items} />)
  expect(markup).toContain('/api/icons/book-open')
  expect(markup).toContain('>W</span>')
  expect(markup).toContain('weather')
  expect(markup).not.toContain('javascript:')
})

test('the clock shows time, date and further zones, and holds their place while unknown', () => {
  // The reader's own zone and language, neither the UTC nor the English of the page.
  const zone = process.env['TZ']
  const language = Object.getOwnPropertyDescriptor(navigator, 'language')
  process.env['TZ'] = 'Europe/Berlin'
  Object.defineProperty(navigator, 'language', { configurable: true, value: 'de-DE' })
  const reader = text(<ClockFace now={Date.parse('2030-01-01T23:30:00Z')} />)
  process.env['TZ'] = 'UTC'
  Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
  expect(reader).toContain(' 0:30 ')
  expect(reader).toContain('Mittwoch, 2. Januar 2030')

  const zones = [{ label: 'Tokyo', zone: 'Asia/Tokyo' }]
  const known = text(<ClockFace now={now} zones={zones} />)
  expect(known).toContain('12:00')
  expect(known).toContain('Tuesday')
  expect(known).toMatch(/Tokyo 9:00/)
  const held = text(<ClockFace now={0} zones={zones} />)
  expect(held).toContain('Tokyo')
  expect(held).not.toMatch(/\d/)

  process.env['TZ'] = zone
  if (language === undefined) delete (navigator as { language?: string }).language
  else Object.defineProperty(navigator, 'language', language)
})

test('the feed shows title, source and age; a picture only by way of the page', () => {
  const picture = (item: { id: string; image?: string | undefined }) =>
    item.image === undefined ? undefined : `/api/images/news?item=${item.id}`
  const markup = renderToStaticMarkup(
    <FeedWidget title="News" now={now} envelope={news()} picture={picture} />,
  )
  expect(markup).toContain('Moving a family photo library to your own server')
  // One feed: its name is the card's title and no row repeats it.
  expect(markup).not.toContain('Field notes')
  expect(markup).toContain('2h ago')
  expect(markup).toContain('/api/images/news?item=entry-4')
  expect(markup).not.toContain('news.example.com/entry/4.jpg')
  expect(
    renderToStaticMarkup(<FeedWidget title="News" now={now} envelope={news()} />),
  ).not.toContain('<img')
})

test('an id cut inside a character still has an address', () => {
  expect(picturePath('news', 'a:\ud83d')).toBe('/api/images/news?item=a%3A%EF%BF%BD')
  expect(picturePath('news', 'a:\ud83d\ude00')).toBe('/api/images/news?item=a%3A%F0%9F%98%80')
})

test('a stored page says nothing of the age of a feed', () => {
  const page = text(<FeedWidget title="News" now={0} envelope={news('stale')} />)
  expect(page).not.toContain('ago')
  expect(page).not.toContain('Updated')
  expect(page).not.toContain('Stale')
})
