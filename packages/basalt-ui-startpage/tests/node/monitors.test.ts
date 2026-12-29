import { afterEach, describe, expect, test } from 'bun:test'
import {
  createRegistry,
  dataSchemas,
  parseSettings,
  widgets,
  type Connection,
  type Shape,
  type ShapeItem,
  type SourceConfig,
  type SourceDefinition,
} from '../../src/core/index.ts'
import { guardedFetch, readSource, sources } from '../../src/node/index.ts'
import { KUMA_BEATS, KUMA_METRICS, KUMA_PAGE, PROMETHEUS } from './answers.ts'
import { serve, type TestServer } from './servers.ts'

const registry = createRegistry({ sources, widgets })

let server: TestServer | undefined

afterEach(async () => {
  await server?.stop()
  server = undefined
})

/** One read, as the collector does it. */
function source(config: SourceConfig, connection?: Connection, shape: Shape = 'status') {
  const definition = registry.sources.get(config.type) as SourceDefinition
  return readSource({
    definition,
    config,
    shape,
    connection,
    http: (to, signal, publicOrigins) => guardedFetch({ connection: to, signal, publicOrigins }),
    now: new Date(),
    timeout: 5000,
    schedule: (run, ms) => {
      const timer = setTimeout(run, ms)
      return () => clearTimeout(timer)
    },
  })
}

const read = (config: SourceConfig, connection?: Connection, shape?: Shape) =>
  source(config, connection, shape).items

function kuma(auth = true): Connection {
  server = serve((_request, url) => {
    if (url.pathname === '/metrics') return new Response(KUMA_METRICS)
    if (url.pathname === '/api/status-page/home') return Response.json(KUMA_PAGE)
    if (url.pathname === '/api/status-page/heartbeat/home') return Response.json(KUMA_BEATS)
    return new Response('no', { status: 404 })
  })
  return {
    type: 'uptime-kuma',
    url: server.origin,
    ...(auth && { auth: { basic: { user: '', password: 'key' } } }),
  }
}

const KUMA = { type: 'uptime-kuma', use: 'kuma' }
const ids = (items: readonly ShapeItem[]) => items.map(({ id }) => id)

describe('uptime-kuma from /metrics', () => {
  test('each monitor with state, latency and thirty days, and no group monitor', async () => {
    const items = await read(KUMA, kuma())
    expect(items).toEqual([
      { id: '1', label: 'Home - Wiki', state: 'ok', latency: 41, uptime: 98.75 },
      { id: '2', label: 'Home - Photos "old"', state: 'down' },
      { id: '3', label: 'Backup', state: 'paused' },
      { id: '4', label: 'Shop', state: 'warn' },
    ])
    expect(dataSchemas.status.safeParse(items).success).toBe(true)
    expect(server?.seen[0]?.headers.get('authorization')).toBe(`Basic ${btoa(':key')}`)
  })

  test('maintenance is not down, and a monitor gone from /metrics is not listed', async () => {
    const items = (await read({ ...KUMA, page: 'home' }, kuma())) as ShapeItem<'status'>[]
    expect(items.find(({ id }) => id === '3')?.state).toBe('paused')
    expect(ids(items)).not.toContain('5')
  })

  test('groups from the status page, a tag or a pattern of the name', async () => {
    const connection = kuma()
    const groups = async (config: object) =>
      ((await read({ ...KUMA, ...config }, connection)) as ShapeItem<'status'>[]).map(
        ({ group }) => group,
      )
    expect(await groups({ page: 'home' })).toEqual(['Apps', undefined, 'Apps', undefined])
    expect(await groups({ groupBy: { tag: 'area' } })).toEqual(['Home', 'Home', undefined, 'Work'])
    expect(await groups({ page: 'home', groupBy: { name: '^(.*?) - ' } })).toEqual([
      'Home',
      'Home',
      undefined,
      undefined,
    ])
  })

  test('a tag value with a space groups the same on a status page', async () => {
    const tagged = { id: 1, name: 'Wiki', tags: [{ name: 'area', value: 'Home lab' }] }
    server = serve((_request, url) =>
      Response.json(
        url.pathname.includes('heartbeat')
          ? { heartbeatList: {} }
          : { publicGroupList: [{ name: '', monitorList: [tagged] }] },
      ),
    )
    const connection: Connection = { type: 'uptime-kuma', url: server.origin }
    const items = await read({ ...KUMA, page: 'home', groupBy: { tag: 'area' } }, connection)
    expect((items as ShapeItem<'status'>[])[0]?.group).toBe('Home lab')
  })

  test('filters by group, name and what is not up', async () => {
    const connection = kuma()
    const only = async (config: object) => ids(await read({ ...KUMA, ...config }, connection))
    expect(await only({ groupBy: { tag: 'area' }, groups: ['Work'] })).toEqual(['4'])
    expect(await only({ name: '^Home' })).toEqual(['1', '2'])
    expect(await only({ notUp: true })).toEqual(['2', '3', '4'])
  })

  test('a refused key and another page say so', async () => {
    server = serve((_request, url) =>
      url.pathname.startsWith('/refused')
        ? new Response('no', { status: 401 })
        : new Response('<html>a sign-in</html>'),
    )
    const at = (path: string): Connection => ({ type: 'uptime-kuma', url: server!.origin + path })
    await expect(read(KUMA, at('/refused'))).rejects.toThrow('refused the auth')
    await expect(read(KUMA, at(''))).rejects.toThrow('not the /metrics of Uptime Kuma')
    await expect(read({ ...KUMA, page: 'home' }, at(''))).rejects.toThrow('is not JSON')
  })
})

describe('uptime-kuma from a status page', () => {
  test('the groups, the last beat and a published address', async () => {
    const items = await read({ ...KUMA, page: 'home' }, kuma(false))
    expect(items).toEqual([
      {
        id: '1',
        label: 'Home - Wiki',
        state: 'ok',
        group: 'Apps',
        link: 'https://wiki.example.com',
        latency: 39,
      },
      { id: '3', label: 'Backup', state: 'paused', group: 'Apps' },
      { id: '5', label: 'Paused', state: 'unknown', group: 'Apps' },
      { id: '9', label: 'Everything', state: 'ok', group: 'Apps' },
    ])
    expect(server?.seen.map(({ path }) => path).toSorted()).toEqual([
      '/api/status-page/heartbeat/home',
      '/api/status-page/home',
    ])
  })
})

function prometheus(): Connection {
  server = serve((_request, url) => {
    const answer = PROMETHEUS[url.searchParams.get('query') ?? '']
    return answer === undefined
      ? Response.json({ status: 'error', error: 'private-value' }, { status: 400 })
      : Response.json(answer)
  })
  return { type: 'prometheus', url: server.origin }
}

const PROM = { type: 'prometheus', use: 'metrics' }

describe('prometheus', () => {
  test('machines from queries joined by instance', async () => {
    const config = {
      ...PROM,
      label: 'nodename',
      queries: { state: 'up', cpu: 'cpu', memory: 'memory', disk: 'disk' },
    }
    const items = await read(config, prometheus(), 'machine')
    expect(items).toEqual([
      { id: 'alder:9100', label: 'Alder', state: 'ok', cpu: 6.442105262948772, memory: 100 },
      { id: 'birch:9100', label: 'Birch', state: 'down' },
    ])
    expect(server?.seen[0]?.path).toStartWith('/api/v1/query?query=')
  })

  test('status and figures', async () => {
    const connection = prometheus()
    const status = await read({ ...PROM, group: 'job', queries: { state: 'up' } }, connection)
    expect(status[0]).toEqual({ id: 'alder:9100', label: 'alder:9100', state: 'ok', group: 'node' })
    const config = { ...PROM, unit: 'jobs', queries: { value: 'jobs', trend: 'change' } }
    expect(await read(config, connection, 'stat')).toEqual([
      { id: 'alder:9100', label: 'alder:9100', value: 7, unit: 'jobs', trend: -2 },
    ])
    expect(await read({ ...PROM, queries: { value: 'nothing' } }, connection, 'stat')).toEqual([])
  })

  test.each([
    [{ value: 'unlabelled' }, 'no series of the query value has the label instance'],
    [{ value: 'doubled' }, 'the query value gives two series for one instance'],
    [{ value: 'scalar' }, 'the query value must give an instant vector'],
    [{ value: 'broken{' }, 'the query value was answered with 400'],
    [{ value: 'jobs', cpu: 'cpu' }, 'the shape stat has no query cpu'],
    [{ trend: 'change' }, 'the shape stat needs the query value'],
  ])('%j fails without quoting the answer', async (queries, expected) => {
    const failed = read({ ...PROM, queries }, prometheus(), 'stat')
    await expect(failed).rejects.toThrow(expected)
    await expect(failed).rejects.not.toThrow(/private-value|alder/)
  })
})

describe('probe', () => {
  function app(): Connection {
    server = serve((request, url) => {
      if (url.pathname === '/moved') {
        return new Response(null, { status: 302, headers: { location: 'https://sso.example.com' } })
      }
      if (url.pathname === '/slow') {
        return new Promise((resolve) => {
          request.signal.addEventListener('abort', () => resolve(new Response('late')))
        })
      }
      // Headers at once and a body that never ends: the status is the answer.
      if (url.pathname === '/stream') {
        return new Response(
          new ReadableStream({ start: (body) => body.enqueue(new Uint8Array(1)) }),
        )
      }
      return new Response('', { status: url.pathname === '/broken' ? 500 : 200 })
    })
    return { type: 'http', url: server.origin }
  }

  const target = (id: string, extra: object = {}) => ({ id, url: `/${id}`, ...extra })

  test('status and latency of each address, and one that hangs takes none with it', async () => {
    const config = {
      type: 'probe',
      use: 'up',
      within: '1s',
      targets: [
        target('wiki', { label: 'Wiki', group: 'Apps', link: 'https://wiki.example.com' }),
        target('broken'),
        target('moved'),
        target('slow'),
        target('expected', { url: '/broken', expect: 500 }),
        target('stream'),
        target('lan', { url: `http://${[10, 0, 0, 1].join('.')}/` }),
      ],
    }
    const items = (await read(config, app())) as ShapeItem<'status'>[]
    expect(items.map(({ state }) => state)).toEqual([
      'ok',
      'down',
      'ok',
      'down',
      'ok',
      'ok',
      'unknown',
    ])
    expect(items[0]).toMatchObject({
      id: 'wiki',
      label: 'Wiki',
      group: 'Apps',
      link: 'https://wiki.example.com',
    })
    expect(items[0]?.latency).toBeGreaterThanOrEqual(0)
    expect(items[3]?.latency).toBeUndefined()
  })

  test('a private or link-local address in full is a mistake, not an app that is down', async () => {
    for (const address of [[10, 0, 0, 1].join('.'), [169, 254, 169, 254].join('.')]) {
      const config = { type: 'probe', targets: [{ id: 'box', url: `http://${address}/` }] }
      const reading = source(config)
      expect(await reading.items).toEqual([expect.objectContaining({ state: 'unknown' })])
      expect(reading.missing()).toContain('1 of 1 targets refused')
    }
    const reading = source({ type: 'probe', targets: [target('wiki')] })
    await reading.items
    expect(reading.missing()).toContain('needs a connection')
  })

  test('it declares the origins of its full addresses alone', () => {
    const definition = registry.sources.get('probe') as SourceDefinition
    const targets = [{ id: 'a', url: 'https://a.example.com/health' }, target('b')]
    const settings = parseSettings({ type: 'probe', targets }, definition)
    expect(definition.origins?.(settings.data as never)).toEqual(['https://a.example.com'])
  })

  test('two targets with one id and an address of another kind are refused', () => {
    const definition = registry.sources.get('probe') as SourceDefinition
    for (const targets of [[target('a'), target('a')], [target('a', { url: 'ftp://x' })]]) {
      expect(parseSettings({ type: 'probe', targets }, definition).success).toBe(false)
    }
  })
})
