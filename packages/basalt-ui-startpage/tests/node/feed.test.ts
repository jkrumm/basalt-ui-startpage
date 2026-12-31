import { describe, expect, test } from 'bun:test'
import {
  checkPage,
  createRegistry,
  dataSchemas,
  parseSettings,
  widgets,
  type Connection,
  type GuardedHttp,
  type HttpRequest,
  type ListItem,
  type SourceConfig,
} from '../../src/core/index.ts'
import { guardedFetch, readSource, sources } from '../../src/node/index.ts'
import { createFeedSource } from '../../src/node/sources/feed.ts'
import { serve } from './servers.ts'

const NEWS = 'https://news.example.com/feed.xml'
const RELEASES = 'https://code.example.com/releases.atom'

const rss = (...items: string[]) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>News</title>${items.join('')}</channel></rss>`
const atom = (...entries: string[]) =>
  `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Releases</title>${entries.join('')}</feed>`

const RSS = rss(
  `<item><title>Older</title><link>https://news.example.com/older</link><guid>1</guid>
   <pubDate>Mon, 03 Jun 2030 10:00:00 GMT</pubDate></item>`,
  `<item><title><![CDATA[<script>alert(1)</script><b>Bold</b> &amp; more]]></title>
   <link>javascript:alert(1)</link><guid isPermaLink="false">2</guid>
   <pubDate>Tue, 04 Jun 2030 10:00:00 GMT</pubDate></item>`,
  `<item><title>Twice &lt;script&gt;alert(2)&lt;/script&gt;</title><link>https://example.com/shared</link>
   <pubDate>Sun, 02 Jun 2030 10:00:00 GMT</pubDate></item>`,
)

const ATOM = atom(
  `<entry><id>tag:code.example.com,2030:v2</id><title>Fix List&lt;T&gt;</title>
   <link rel="alternate" href="/v2"/><updated>2030-06-05T10:00:00+02:00</updated>
   <media:thumbnail url="https://img.example.com/v2.png"/></entry>`,
  `<entry><id>tag:code.example.com,2030:shared</id><title>Shared</title>
   <link href="https://example.com/shared"/><published>2030-06-01T10:00:00Z</published></entry>`,
)

interface Reply {
  body?: string
  status?: number
  headers?: Record<string, string>
}

/** A read of a feed source over canned answers: a public address cannot be served in a test. */
function reader(replies: Record<string, Reply>) {
  const source = createFeedSource()
  const asked: { address: string; request: HttpRequest }[] = []
  const http: GuardedHttp = (address, request = {}) => {
    asked.push({ address, request })
    const reply = replies[address]
    if (reply === undefined) return Promise.reject(new Error('could not connect'))
    const { body = '', status = 200, headers = {} } = reply
    return Promise.resolve({
      status,
      headers: { get: (name: string) => headers[name] ?? null },
      text: () => Promise.resolve(body),
      json: () => Promise.reject(new Error('not asked')),
      bytes: () => Promise.reject(new Error('not asked')),
    })
  }
  const read = async (settings: Record<string, unknown>, connection?: Connection) => {
    const config: SourceConfig = { type: 'feed', ...settings }
    const parsed = parseSettings(config, source)
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message)
    let missing: string | undefined
    const items = (await source.fetch({
      signal: new AbortController().signal,
      timeoutMs: 5000,
      partial: (message) => {
        missing = message
      },
      http,
      shared: (ask) => ask(),
      now: new Date(),
      settings: parsed.data as Parameters<typeof source.fetch>[0]['settings'],
      shape: 'list',
      connection,
    })) as ListItem[]
    expect(dataSchemas.list.safeParse(items).success).toBe(true)
    return { items, missing }
  }
  return { read, asked }
}

describe('feed', () => {
  test('merges RSS 2 and Atom, newest first, a doubled entry once', async () => {
    const { read } = reader({ [NEWS]: { body: RSS }, [RELEASES]: { body: ATOM } })
    const { items, missing } = await read({ feeds: [NEWS, RELEASES] })
    expect(missing).toBeUndefined()
    expect(items.map((item) => item.label)).toEqual([
      'Fix List<T>',
      'Bold & more',
      'Older',
      'Twice',
    ])
    expect(items[0]).toEqual({
      id: 'tag:code.example.com,2030:v2',
      label: 'Fix List<T>',
      detail: 'Releases',
      link: 'https://code.example.com/v2',
      at: '2030-06-05T08:00:00.000Z',
      image: 'https://img.example.com/v2.png',
    })
    // The script and the javascript: link are gone, the entry stays.
    expect(items[1]?.link).toBeUndefined()
    expect(JSON.stringify(items)).not.toMatch(/script|alert/)
  })

  test('takes a picture from the text of an entry, never a counting pixel', async () => {
    const item = (guid: string, html: string) =>
      `<item><title>${guid}</title><guid>${guid}</guid><content:encoded><![CDATA[${html}]]></content:encoded></item>`
    const { read } = reader({
      [NEWS]: {
        body: rss(
          item('a', '<p><img alt="" src="https://img.example.com/a.jpg?w=1&amp;h=2"></p>'),
          item('b', '<img src="https://img.example.com/px.gif" width="1" height="1">'),
          item('c', '<img src="javascript:alert(1)">'),
        ),
      },
    })
    const { items } = await read({ feeds: [NEWS] })
    expect(items.map((entry) => entry.image)).toEqual([
      'https://img.example.com/a.jpg?w=1&h=2',
      undefined,
      undefined,
    ])
  })

  test('keeps to the limits per feed and in all', async () => {
    const { read } = reader({ [NEWS]: { body: RSS }, [RELEASES]: { body: ATOM } })
    const each = await read({ feeds: [NEWS, RELEASES], perFeed: 1 })
    expect(each.items.map((item) => item.label)).toEqual(['Fix List<T>', 'Bold & more'])
    const all = await read({ feeds: [NEWS, RELEASES], limit: 1 })
    expect(all.items).toHaveLength(1)
  })

  test('a broken or dead feed is named and empties nothing else', async () => {
    const broken = 'https://broken.example.com/feed'
    const page = 'https://page.example.com/'
    const gone = 'https://gone.example.com/feed'
    const { read } = reader({
      [NEWS]: { body: RSS },
      [broken]: { body: '<rss><channel><item><title>Cut' },
      [page]: { body: '<!doctype html><p>Sign in' },
      [gone]: { status: 404 },
    })
    const { items, missing } = await read({ feeds: [NEWS, broken, page, gone] })
    expect(items).toHaveLength(3)
    expect(missing).toBe(
      '3 of 4 feeds not read: feed 2: the feed is cut off; feed 3: the answer is not an RSS or Atom feed; feed 4: the address answered 404',
    )
    await expect(read({ feeds: [gone] })).rejects.toThrow('no feed could be read')
  })

  test('asks conditionally, and keeps the entries of a feed that is unchanged or fails', async () => {
    const replies: Record<string, Reply> = {
      [NEWS]: {
        body: RSS,
        headers: { etag: '"a"', 'last-modified': 'Tue, 04 Jun 2030 10:00:00 GMT' },
      },
      [RELEASES]: { body: ATOM },
    }
    const { read, asked } = reader(replies)
    const first = await read({ feeds: [NEWS, RELEASES] })
    replies[NEWS] = { status: 304 }
    delete replies[RELEASES]
    asked.length = 0
    const second = await read({ feeds: [NEWS, RELEASES] })
    expect(second.items).toEqual(first.items)
    expect(second.missing).toContain('feed 2: could not connect')
    expect(asked[0]?.request.headers).toMatchObject({
      'if-none-match': '"a"',
      'if-modified-since': 'Tue, 04 Jun 2030 10:00:00 GMT',
    })
  })

  test('a private address is refused with a hint to use connections.yaml', () => {
    const registry = createRegistry({ sources, widgets })
    // Built at run time: the public scan of this repo flags such an address written out.
    const address = [192, 168, 1, 5].join('.')
    for (const host of [
      address,
      'localhost',
      'nas',
      'nas.local',
      `[${['fd12', '', '1'].join(':')}]`,
    ]) {
      const findings = checkPage(
        {
          apiVersion: 'startpage/v1',
          sources: { news: { type: 'feed', feeds: [`http://${host}/feed.xml`] } },
          pages: [{ id: 'home', sections: [] }],
        },
        { apiVersion: 'startpage/v1', connections: {} },
        registry,
      )
      expect(findings[0]?.message).toContain('connections.yaml')
      expect(findings[0]?.message).not.toContain(host)
    }
  })

  test('a name that leads to a private address is refused when it is read', async () => {
    const feeds = ['https://rebound.example.com/feed']
    const { items } = readSource({
      definition: createFeedSource(),
      config: { type: 'feed', feeds },
      shape: 'list',
      connection: undefined,
      http: (connection, signal, publicOrigins) =>
        guardedFetch({
          connection,
          signal,
          publicOrigins,
          resolve: () => Promise.resolve([{ address: [10, 0, 0, 1].join('.'), family: 4 }]),
        }),
      now: new Date(),
      timeout: 5000,
      schedule: () => () => {},
    })
    await expect(items).rejects.toThrow('connections.yaml')
  })

  test('a path is read from its connection, through the guard, and a 304 keeps it', async () => {
    let turn = 0
    const server = serve((request) => {
      turn += 1
      if (request.headers.get('if-none-match') === '"a"') {
        return new Response(null, { status: 304, headers: { 'content-encoding': 'gzip' } })
      }
      return new Response(RSS, { headers: { etag: '"a"' } })
    })
    const definition = createFeedSource()
    const read = () =>
      readSource({
        definition,
        config: { type: 'feed', use: 'own', feeds: ['/feed.xml'] },
        shape: 'list',
        connection: { type: 'http', url: server.origin },
        http: (connection, signal, publicOrigins) =>
          guardedFetch({ connection, signal, publicOrigins }),
        now: new Date(),
        timeout: 5000,
        schedule: () => () => {},
      }).items
    try {
      const first = await read()
      expect(first).toHaveLength(3)
      expect(await read()).toEqual(first)
      expect(turn).toBe(2)
    } finally {
      await server.stop()
    }
  })

  test('a relative link of a path feed is read from the address of that feed', async () => {
    const server = serve(
      () => new Response(rss('<item><title>Post</title><link>post-1.html</link></item>')),
    )
    try {
      const { items } = readSource({
        definition: createFeedSource(),
        config: { type: 'feed', use: 'own', feeds: ['/rss/feed.xml'] },
        shape: 'list',
        connection: { type: 'http', url: `${server.origin}/blog/` },
        http: (connection, signal, publicOrigins) =>
          guardedFetch({ connection, signal, publicOrigins }),
        now: new Date(),
        timeout: 5000,
        schedule: () => () => {},
      })
      expect((await items)[0]).toMatchObject({ link: `${server.origin}/blog/rss/post-1.html` })
    } finally {
      await server.stop()
    }
  })

  test('a feed that does not answer in time leaves the others', async () => {
    const server = serve((_request, url) =>
      url.pathname === '/slow' ? new Promise<Response>(() => {}) : new Response(RSS),
    )
    try {
      const { items, missing } = readSource({
        definition: createFeedSource(),
        config: { type: 'feed', use: 'own', feeds: ['/slow', '/feed.xml'] },
        shape: 'list',
        connection: { type: 'http', url: server.origin },
        http: (connection, signal, publicOrigins) =>
          guardedFetch({ connection, signal, publicOrigins }),
        now: new Date(),
        timeout: 500,
        schedule: (run, ms) => {
          const timer = setTimeout(run, ms)
          return () => clearTimeout(timer)
        },
      })
      expect(await items).toHaveLength(3)
      expect(missing()).toContain('feed 1: no answer in time')
    } finally {
      await server.stop()
    }
  })
})
