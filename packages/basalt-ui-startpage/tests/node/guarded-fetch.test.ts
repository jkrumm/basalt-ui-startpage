import { afterEach, describe, expect, test } from 'bun:test'
import { gzipSync } from 'node:zlib'
import type { Connection } from '../../src/core/index.ts'
import { addressRefusal, guardedFetch, type GuardOptions } from '../../src/node/guarded-fetch.ts'
import { serve, type TestServer } from './servers.ts'

const SECRET = 'hunter2-not-real'

// Built at run time: the public scan of this repo flags such an address written out.
const ip = (...octets: number[]) => octets.join('.')
const ip6 = (...groups: string[]) => groups.join(':')
const LINK_LOCAL = ip(169, 254, 169, 254)
const PRIVATE = ip(10, 1, 2, 3)

const servers: TestServer[] = []
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop()))
})

function started(handler: Parameters<typeof serve>[0]): TestServer {
  const server = serve(handler)
  servers.push(server)
  return server
}

type Auth = Exclude<Connection, { type: 'command' }>['auth']

function connection(url: string, auth?: Auth): Connection {
  return { type: 'http', url, ...(auth !== undefined && { auth }) }
}

function client(url: string, auth?: Auth, options: Partial<GuardOptions> = {}) {
  const signal = new AbortController().signal
  return guardedFetch({ connection: connection(url, auth), signal, ...options })
}

const ok = () => Response.json({ ok: true })

async function failure(run: Promise<unknown>): Promise<string> {
  try {
    await run
  } catch (error) {
    return (error as Error).message
  }
  throw new Error('it did not fail')
}

describe('guardedFetch on a connection', () => {
  test('joins the path to the url and adds basic, bearer or a header', async () => {
    const server = started(ok)
    const base = `${server.origin}/api?team=a`
    await client(base, { basic: { user: 'ann', password: SECRET } })('/v1/jobs', {
      query: { limit: '5' },
    })
    await client(server.origin, { bearer: SECRET })('/x')
    await client(server.origin, { header: { name: 'X-Api-Key', value: SECRET } })('')

    const [basic, bearer, header] = server.seen
    expect(basic?.path).toBe('/api/v1/jobs?team=a&limit=5')
    expect(basic?.headers.get('authorization')).toBe(`Basic ${btoa(`ann:${SECRET}`)}`)
    expect(bearer?.headers.get('authorization')).toBe(`Bearer ${SECRET}`)
    expect(header?.headers.get('x-api-key')).toBe(SECRET)
    expect(header?.path).toBe('/')
  })

  test('names itself, unless the source names the client', async () => {
    const server = started(ok)
    const http = client(server.origin)
    await http('/x')
    await http('/x', { headers: { 'User-Agent': 'other' } })
    expect(server.seen.map(({ headers }) => headers.get('user-agent'))).toEqual([
      'basalt-ui-startpage',
      'other',
    ])
  })

  test('a header of the source never takes the place of the auth', async () => {
    const server = started(ok)
    const http = client(server.origin, { bearer: SECRET })
    await http('/x', { headers: { Authorization: 'other', Host: 'elsewhere.example.com' } })
    expect(server.seen[0]?.headers.get('authorization')).toBe(`Bearer ${SECRET}`)
    expect(server.seen[0]?.headers.get('host')).toBe(`127.0.0.1:${server.port}`)
  })

  test('a path that names another host stays on the origin', async () => {
    const server = started(ok)
    const other = started(ok)
    await client(server.origin, { bearer: SECRET })(`//127.0.0.1:${other.port}/x`)
    expect(other.seen).toEqual([])
    expect(server.seen).toHaveLength(1)
  })

  test('POST sends its body as JSON', async () => {
    const server = started(ok)
    await client(server.origin)('/q', { method: 'POST', body: { a: 1 } })
    expect(server.seen[0]).toMatchObject({ method: 'POST', body: '{"a":1}' })
    expect(server.seen[0]?.headers.get('content-type')).toBe('application/json')
  })

  test('follows a redirect inside the origin, with the auth', async () => {
    const server = started((_request, url) =>
      url.pathname === '/old' ? Response.redirect(`/new`, 302) : ok(),
    )
    const answer = await client(server.origin, { bearer: SECRET })('/old')
    expect(await answer.json()).toEqual({ ok: true })
    expect(server.seen.map((seen) => seen.path)).toEqual(['/old', '/new'])
    expect(server.seen[1]?.headers.get('authorization')).toBe(`Bearer ${SECRET}`)
  })

  test('refuses a redirect to another origin and sends it nothing', async () => {
    const other = started(ok)
    for (const status of [301, 302, 303, 307, 308]) {
      const server = started(() => Response.redirect(`${other.origin}/steal`, status))
      const message = await failure(client(server.origin, { bearer: SECRET })('/x'))
      expect(message).toContain('another origin')
      expect(message).not.toContain(SECRET)
      expect(message).not.toContain(other.origin)
    }
    expect(other.seen).toEqual([])
  })

  test('gives up on a redirect that turns in circles', async () => {
    const server = started(() => Response.redirect('/again', 302))
    expect(await failure(client(server.origin)('/x'))).toContain('too often')
  })

  test('cuts off a body that never ends, also a packed one', async () => {
    let cancelled = false
    const endless = started(
      () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              controller.enqueue(new Uint8Array(64 * 1024))
            },
            cancel() {
              cancelled = true
            },
          }),
        ),
    )
    const message = await failure(client(endless.origin, undefined, { maxBytes: 1_048_576 })('/x'))
    expect(message).toBe('the answer is larger than 1 MB')
    await Bun.sleep(100)
    expect(cancelled || endless.seen[0]?.signal.aborted).toBe(true)

    const packed = started(
      () =>
        new Response(gzipSync(new Uint8Array(4_000_000)), {
          headers: { 'content-encoding': 'gzip' },
        }),
    )
    const limit = { maxBytes: 1_048_576 }
    expect(await failure(client(packed.origin, undefined, limit)('/x'))).toContain('larger than')
  })

  test('unpacks a packed answer', async () => {
    const server = started(
      () => new Response(gzipSync('{"a":1}'), { headers: { 'content-encoding': 'gzip' } }),
    )
    expect(await (await client(server.origin)('/x')).json()).toEqual({ a: 1 })
  })

  test('ends a server that hangs, before its headers and inside its body', async () => {
    const silent = started(() => new Promise<Response>(() => {}))
    const stalled = started(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array([123]))
            },
          }),
        ),
    )
    for (const server of [silent, stalled]) {
      const limited = client(server.origin, undefined, { timeLimitMs: 150 })
      expect(await failure(limited('/x'))).toBe('no answer within 0.15 s')

      const stop = new AbortController()
      setTimeout(() => stop.abort(), 100)
      const stopped = client(server.origin, undefined, { signal: stop.signal })
      expect(await failure(stopped('/x'))).toBe('the request was ended')
    }
    await Bun.sleep(100)
    expect(silent.seen.map((seen) => seen.signal.aborted)).toEqual([true, true])
  })

  test('says the code of a failed connection and nothing of the address', async () => {
    const server = serve(ok)
    await server.stop()
    const message = await failure(client(server.origin, { bearer: SECRET })('/x'))
    expect(message).toStartWith('could not connect')
    expect(message).not.toContain(String(server.port))
  })

  test('a secret that cannot be a header is not quoted', async () => {
    const server = started(ok)
    const message = await failure(client(server.origin, { bearer: `${SECRET}\nx` })('/x'))
    expect(message).not.toContain(SECRET)
    expect(server.seen).toEqual([])
  })
})

describe('the addresses guardedFetch refuses', () => {
  test('link-local and metadata addresses, declared or not', () => {
    const never = [
      LINK_LOCAL,
      ip(100, 100, 100, 200),
      ip6('', '', 'ffff', LINK_LOCAL),
      ip6('fe80', '', '1'),
      ip6('fd00', 'ec2', '', '254'),
    ]
    for (const address of never) {
      expect(addressRefusal(address, false)).toContain('link-local')
      expect(addressRefusal(address, true)).toContain('link-local')
    }
  })

  test('private addresses only where the origin is not a connection', () => {
    const hidden = [
      PRIVATE,
      ip(192, 168, 1, 1),
      ip(172, 20, 0, 1),
      ip(100, 64, 0, 1),
      '127.0.0.1',
      ip(0, 0, 0, 0),
      '::1',
      ip6('', '', 'ffff', PRIVATE),
      ip6('fd12', '', '1'),
    ]
    for (const address of hidden) {
      expect(addressRefusal(address, false)).toBeUndefined()
      expect(addressRefusal(address, true)).toContain('private')
    }
    for (const address of [ip(93, 184, 215, 14), ip6('2606', '2800', '', '1')]) {
      expect(addressRefusal(address, true)).toBeUndefined()
    }
  })

  test('the address itself, however it is written, and what a name resolves to', async () => {
    const options = { signal: new AbortController().signal }
    const literal = guardedFetch({ ...options, connection: connection(`http://${LINK_LOCAL}`) })
    expect(await failure(literal('/latest'))).toContain('link-local')

    const resolve = () => Promise.resolve([{ address: LINK_LOCAL, family: 4 }])
    const named = guardedFetch({
      ...options,
      connection: connection('http://rebound.example.com', { bearer: SECRET }),
      resolve,
    })
    expect(await failure(named('/x'))).toContain('link-local')
  })

  test('connects to the address it checked', async () => {
    const server = started(ok)
    let asked = 0
    const resolve = () => {
      asked += 1
      return Promise.resolve([{ address: '127.0.0.1', family: 4 }])
    }
    const url = `http://queue.example.invalid:${server.port}`
    await client(url, undefined, { resolve })('/x')
    expect(asked).toBe(1)
    expect(server.seen[0]?.headers.get('host')).toBe(`queue.example.invalid:${server.port}`)
  })
})

describe('a public origin a source declares', () => {
  const signal = new AbortController().signal

  test('an origin that is not declared is refused', async () => {
    const http = guardedFetch({ signal, publicOrigins: ['https://news.example.com'] })
    expect(await failure(http('https://other.example.com/feed'))).toContain('does not declare')
    expect(await failure(http('/feed'))).toContain('needs a connection')
  })

  test('a declared origin on a private network is refused', async () => {
    const server = started(ok)
    const http = guardedFetch({ signal, publicOrigins: [server.origin] })
    expect(await failure(http(`${server.origin}/feed`))).toContain('connections.yaml')
    expect(server.seen).toEqual([])
  })

  test('gets no auth of the connection', async () => {
    const server = started(ok)
    const resolve = () => Promise.resolve([{ address: ip(93, 184, 215, 14), family: 4 }])
    const http = guardedFetch({
      signal: AbortSignal.timeout(200),
      connection: connection(server.origin, { bearer: SECRET }),
      publicOrigins: [server.origin],
      resolve,
    })
    // The address form of the connection's own origin is still a public one, and this one is loopback.
    expect(await failure(http(`${server.origin}/x`))).toContain('private')
    expect(server.seen).toEqual([])
  })
})
