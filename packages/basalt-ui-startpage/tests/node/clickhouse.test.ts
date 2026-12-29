import { afterEach, describe, expect, test } from 'bun:test'
import {
  checkPage,
  createRegistry,
  parseSettings,
  sourceShape,
  widgets,
  type Connection,
  type Shape,
  type ShapeItem,
  type SourceConfig,
  type SourceDefinition,
} from '../../src/core/index.ts'
import { guardedFetch, readSource, sources } from '../../src/node/index.ts'
import { ERRORS_SQL, HOSTS_SQL } from '../../src/node/sources/clickhouse-presets.ts'
import { selectRefusal } from '../../src/node/sources/clickhouse.ts'
import { serve, type TestServer } from './servers.ts'

const registry = createRegistry({ sources, widgets })
const definition = registry.sources.get('clickhouse') as SourceDefinition
const now = new Date('2030-01-01T12:00:00Z')
const MINUTE = 60_000

let server: TestServer | undefined

afterEach(async () => {
  await server?.stop()
  server = undefined
})

/** A ClickHouse that answers each statement with these rows. */
function clickhouse(data: object[], meta: { name: string; type: string }[] = []) {
  server = serve(() => Response.json({ meta, data }))
  return server
}

function connectionTo(origin: string): Connection {
  return { type: 'clickhouse', url: origin, auth: { basic: { user: 'reader', password: 'pw' } } }
}

function read(config: SourceConfig): Promise<readonly ShapeItem[]> {
  const connection = connectionTo(server?.origin ?? 'http://unused.example.com')
  return readSource({
    definition,
    config,
    shape: sourceShape(config, definition) as Shape,
    connection,
    http: (to, signal) => guardedFetch({ connection: to, signal }),
    now,
    timeout: 5000,
    schedule: (run, ms) => {
      const timer = setTimeout(run, ms)
      return () => clearTimeout(timer)
    },
  }).items
}

/** The statement and the parameters of the one request a server saw. */
function sent() {
  expect(server?.seen).toHaveLength(1)
  const [request] = server?.seen ?? []
  expect(request?.method).toBe('GET')
  const { searchParams } = new URL(request?.path ?? '', server?.origin)
  const { query, ...params } = Object.fromEntries(searchParams)
  return { query, params, authorization: request?.headers.get('authorization') }
}

const source = { type: 'clickhouse', use: 'telemetry' }

describe('the preset hosts', () => {
  test('pins its statement, its times and its row limit', async () => {
    clickhouse([])
    await read({ ...source, preset: 'hosts' })
    const { query, params, authorization } = sent()
    expect(query).toBe(HOSTS_SQL)
    expect(HOSTS_SQL).toMatchSnapshot()
    expect(params).toEqual({
      param_from: `${now.getTime() - 7 * 24 * 60 * MINUTE}`,
      param_recent: `${now.getTime() - 10 * MINUTE}`,
      param_limit: '100',
    })
    expect(authorization).toBe(`Basic ${btoa('reader:pw')}`)
  })

  const rows = [
    { host: 'alder', at: `${now.getTime() - MINUTE}`, cpu: 12.34, memory: 100.0000001, disk: null },
    { host: 'birch', at: `${now.getTime() - 11 * MINUTE}`, cpu: null, memory: null, disk: null },
  ]
  const sampled = (minutes: number) => new Date(now.getTime() - minutes * MINUTE).toISOString()

  test('a host with no sample in ten minutes is unknown', async () => {
    clickhouse(rows)
    expect(await read({ ...source, preset: 'hosts' })).toEqual([
      { id: 'alder', label: 'alder', state: 'ok', at: sampled(1), cpu: 12.3, memory: 100 },
      { id: 'birch', label: 'birch', state: 'unknown', at: sampled(11), since: sampled(11) },
    ])
  })

  test('a named host that sent nothing is unknown, in the order of the file', async () => {
    clickhouse(rows)
    const items = await read({ ...source, preset: 'hosts', hosts: ['cedar', 'alder'], limit: 1 })
    expect(items.map(({ id }) => id)).toEqual(['cedar', 'alder'])
    expect(items[0]).toEqual({ id: 'cedar', label: 'cedar', state: 'unknown' })
    expect(sent().params['param_limit']).toBe('1000')
  })
})

describe('the preset errors', () => {
  test('pins its statement and reads two windows', async () => {
    clickhouse([])
    await read({ ...source, preset: 'errors', window: '1h' })
    const { query, params } = sent()
    expect(query).toBe(ERRORS_SQL)
    expect(ERRORS_SQL).toMatchSnapshot()
    expect(params).toEqual({
      param_from: `${now.getTime() - 120 * MINUTE}`,
      param_since: `${now.getTime() - 60 * MINUTE}`,
      param_now: `${now.getTime()}`,
      param_limit: '100',
    })
  })

  const rows = [
    { service: 'shop', value: '7', before: '9' },
    { service: 'mail', value: '0', before: '2' },
  ]

  test('counts per service with the change against the window before', async () => {
    clickhouse(rows)
    expect(await read({ ...source, preset: 'errors' })).toEqual([
      { id: 'shop', label: 'shop', value: 7, trend: -2 },
      { id: 'mail', label: 'mail', value: 0, trend: -2 },
    ])
  })

  test('a named service without an error counts zero', async () => {
    clickhouse(rows)
    expect(await read({ ...source, preset: 'errors', services: ['wiki'] })).toEqual([
      { id: 'wiki', label: 'wiki', value: 0, trend: 0 },
    ])
  })
})

describe('a SELECT of one’s own', () => {
  test('runs inside its row limit and fills a shape by the names of its columns', async () => {
    clickhouse(
      [{ id: 'a', label: 'A', value: '42', detail: null }],
      [
        { name: 'id', type: 'String' },
        { name: 'label', type: 'LowCardinality(String)' },
        { name: 'value', type: 'UInt64' },
        { name: 'detail', type: 'Nullable(String)' },
      ],
    )
    const query = 'SELECT 1; '
    expect(await read({ ...source, shape: 'stat', query, limit: 5 })).toEqual([
      { id: 'a', label: 'A', value: 42 },
    ])
    const request = sent()
    expect(request.query).toBe('SELECT * FROM (\nSELECT 1\n) LIMIT {limit:UInt32}\nFORMAT JSON')
    expect(request.params).toEqual({ param_limit: '5' })
  })

  test('says which column does not fit, and no value of it', async () => {
    clickhouse([{ id: 'a', label: 'A', value: 'private-value' }])
    const failed = read({ ...source, shape: 'stat', query: 'SELECT 1' })
    await expect(failed).rejects.toThrow('the query does not fill the shape stat: row 0: value')
    await expect(failed).rejects.not.toThrow('private-value')
  })

  test('an error of ClickHouse keeps its code and name and drops its text', async () => {
    server = serve(
      () =>
        new Response(
          "Code: 47. DB::Exception: Unknown identifier 'private-value'. (UNKNOWN_IDENTIFIER) (version 1.2)",
          { status: 404 },
        ),
    )
    await expect(read({ ...source, shape: 'stat', query: 'SELECT x' })).rejects.toThrow(
      /^ClickHouse answered 404 \(code 47, UNKNOWN_IDENTIFIER\)$/,
    )
  })

  test('a statement other than SELECT is refused before it is sent', async () => {
    const { seen } = clickhouse([])
    for (const query of [
      'INSERT INTO t SELECT 1',
      'DROP TABLE t',
      '-- SELECT\nDELETE FROM t',
      '/* SELECT */ ALTER TABLE t DELETE WHERE 1',
      'SHOW TABLES',
      'SELECT 1; DROP TABLE t',
      'SELECT 1) LIMIT 100 FORMAT CSV --',
    ]) {
      expect([query, selectRefusal(query) !== undefined]).toEqual([query, true])
      await expect(read({ ...source, shape: 'list', query })).rejects.toThrow('not valid')
    }
    expect(seen).toHaveLength(0)
  })

  test('brackets and semicolons in text and comments are none', () => {
    for (const query of [
      "SELECT ';)' AS id",
      'SELECT 1 -- ) ;',
      'WITH a AS (SELECT 1) SELECT * FROM a;',
      '(SELECT 1) UNION ALL (SELECT 2)',
      "SELECT '\\'' AS id /* ( */",
    ]) {
      expect([query, selectRefusal(query)]).toEqual([query, undefined])
    }
  })
})

describe('the settings', () => {
  const issues = (config: object) =>
    parseSettings({ ...source, ...config }, definition).error?.issues.map((issue) =>
      issue.path.join('.'),
    )

  test('preset or query, and no key of the other preset', () => {
    expect(issues({})).toEqual(['preset'])
    expect(issues({ preset: 'hosts', query: 'SELECT 1' })).toEqual(['preset'])
    expect(issues({ preset: 'hosts', window: '1h' })).toEqual(['window'])
    expect(issues({ preset: 'errors', hosts: ['alder'] })).toEqual(['hosts'])
    expect(issues({ preset: 'errors', window: '15d' })).toEqual(['window'])
    expect(issues({ preset: 'errors', services: ['shop'], window: '1h' })).toBeUndefined()
  })

  test('a preset settles the shape, and the file may name no other', () => {
    const page = (config: object) =>
      checkPage(
        {
          apiVersion: 'startpage/v1',
          sources: { s: { ...source, ...config } },
          pages: [{ id: 'home', sections: [] }],
        },
        {
          apiVersion: 'startpage/v1',
          connections: { telemetry: connectionTo('https://db.example.com') },
        },
        registry,
      ).map(({ kind, path }) => [kind, path.join('.')])
    expect(page({ preset: 'errors' })).toEqual([])
    expect(page({ preset: 'errors', shape: 'stat' })).toEqual([])
    expect(page({ preset: 'errors', shape: 'machine' })).toEqual([
      ['shape-mismatch', 'sources.s.shape'],
    ])
    expect(page({ query: 'SELECT 1' })).toEqual([['shape-mismatch', 'sources.s']])
  })
})
