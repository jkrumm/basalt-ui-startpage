import type { GuardedHttp, Snapshot } from 'basalt-ui-startpage/core'
import { seedPage } from 'basalt-ui-startpage/core'
import { createHealth } from 'basalt-server/lifecycle'
import { expect, test } from 'bun:test'
import { createIcons } from 'basalt-ui-startpage/node'
import { createImages } from '../src/images.ts'
import { createApp } from '../src/http/app.ts'
import { fakeTime, testPage } from './fakes.ts'

const NOW = new Date('2030-01-01T12:00:00Z')
const { snapshot } = seedPage(NOW)

test('an icon of the set, a letter for any other name, and no name that is a path', async () => {
  const icon = createIcons()
  expect(await icon('book-open')).toContain('<path')
  expect(await icon('no-such-thing')).toContain('>N</text>')
  expect(await icon('../package')).toBeUndefined()
  expect(await icon('Book')).toBeUndefined()
})

test('the app serves icons as pictures that run nothing', async () => {
  const app = createApp({
    health: createHealth('abc'),
    page: testPage([], fakeTime()),
    access: { token: undefined, allowedHosts: [], allowedOrigins: [] },
    recordPaint: () => {},
    client: [],
  })
  const icon = await app.handle(new Request('http://localhost/api/icons/book-open'))
  expect(icon.status).toBe(200)
  expect(icon.headers.get('content-type')).toStartWith('image/svg+xml')
  expect(icon.headers.get('content-security-policy')).toContain("default-src 'none'")
  const path = await app.handle(new Request('http://localhost/api/icons/..%2F..%2Fpackage'))
  expect(path.status).toBe(404)
})

function pictures(type = 'image/png', status = 200) {
  const asked: string[] = []
  let time = NOW.getTime()
  const images = createImages({
    snapshot: () => snapshot as Snapshot,
    now: () => new Date(time),
    http: (): GuardedHttp => (address) => {
      asked.push(address)
      return Promise.resolve({
        status,
        headers: { get: () => type },
        text: () => Promise.resolve(''),
        json: () => Promise.resolve(null),
        bytes: () => Promise.resolve(new Uint8Array([1, 2, 3])),
      })
    },
  })
  return { images, asked, pass: (ms: number) => (time += ms) }
}

test('the picture of an entry is read once, from the address the source gave', async () => {
  const { images, asked } = pictures()
  const first = await images('news', 'entry-4')
  expect(first).toEqual({ type: 'image/png', body: new Uint8Array([1, 2, 3]) })
  expect(await images('news', 'entry-4')).toEqual(first)
  expect(asked).toEqual(['https://news.example.com/entry/4.jpg'])
})

test('only what a widget draws pictures of', async () => {
  const { images, asked } = pictures()
  expect(await images('jobs', 'job-1')).toBeUndefined()
  expect(await images('news', 'entry-1')).toBeUndefined()
  expect(await images('news', 'https://evil.example.com/a.png')).toBeUndefined()
  expect(asked).toEqual([])
})

test('anything but a raster picture is refused and asked again only later', async () => {
  for (const [type, status] of [
    ['image/svg+xml', 200],
    ['text/html', 200],
    ['image/png', 404],
  ] as const) {
    const { images, asked, pass } = pictures(type, status)
    expect(await images('news', 'entry-4')).toBeUndefined()
    expect(await images('news', 'entry-4')).toBeUndefined()
    expect(asked).toHaveLength(1)
    pass(6 * 60_000)
    await images('news', 'entry-4')
    expect(asked).toHaveLength(2)
  }
})

test('an entry whose id holds half a character is found by the address of the page', async () => {
  const cut = structuredClone(snapshot) as Snapshot
  const news = cut.sources['news']!
  if (news.shape !== 'list' || news.data === null) throw new Error('the seed has news')
  news.data[3]!.id = 'entry:\ud83d'
  let asked = 0
  const found = createImages({
    snapshot: () => cut,
    now: () => NOW,
    http: (): GuardedHttp => () => {
      asked += 1
      return Promise.reject(new Error('refused'))
    },
  })
  await found('news', 'entry:\ufffd')
  expect(asked).toBe(1)
})

test('a private address is never asked', async () => {
  let asked = 0
  await using local = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => {
      asked += 1
      return new Response('x', { headers: { 'content-type': 'image/png' } })
    },
  })
  const hostile = structuredClone(snapshot) as Snapshot
  const news = hostile.sources['news']!
  if (news.shape !== 'list' || news.data === null) throw new Error('the seed has news')
  news.data[3]!.image = new URL('/secret.png', local.url).href
  const images = createImages({ snapshot: () => hostile, now: () => NOW })
  expect(await images('news', 'entry-4')).toBeUndefined()
  expect(asked).toBe(0)
})
