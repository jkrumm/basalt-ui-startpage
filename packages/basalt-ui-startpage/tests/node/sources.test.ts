import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  checkPage,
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
import { guardedFetch, sources } from '../../src/node/index.ts'
import { mapAnswer } from '../../src/node/sources/map.ts'
import { serve, type TestServer } from './servers.ts'

const registry = createRegistry({ sources, widgets })

let server: TestServer | undefined
let folder = ''

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'startpage-sources-'))
})

afterEach(async () => {
  await server?.stop()
  server = undefined
  await rm(folder, { recursive: true, force: true })
})

/** One read of a source, as the collector does it. */
async function read(config: SourceConfig, connection?: Connection): Promise<readonly ShapeItem[]> {
  const definition = registry.sources.get(config.type) as SourceDefinition
  const settings = parseSettings(config, definition)
  if (!settings.success) throw new Error(settings.error.message)
  const signal = new AbortController().signal
  return definition.fetch({
    signal,
    timeoutMs: 5000,
    partial: () => {},
    shared: (ask) => ask(),
    http: guardedFetch({ connection, signal }),
    now: new Date(),
    settings: settings.data,
    shape: config.shape as Shape,
    connection,
  })
}

/** Three upstreams that look nothing alike, and how each shape is made of each. */
const RECIPES: {
  name: string
  answer: unknown
  maps: Record<'status' | 'meter' | 'list', string>
}[] = [
  {
    name: 'a health check, an object by service name',
    answer: {
      services: {
        wiki: { up: true, ms: 41, used: 3, quota: 10 },
        photos: { up: false, ms: 0, used: 9, quota: 10 },
      },
    },
    maps: {
      status:
        "items(services)[*].{id: [0], label: [0], state: [1].up && 'ok' || 'down', latency: [1].ms}",
      meter: 'items(services)[*].{id: [0], label: [0], value: [1].used, max: [1].quota}',
      list: 'items(services)[*].{id: [0], label: [0], value: [1].ms}',
    },
  },
  {
    name: 'a queue, a list of jobs in an envelope',
    answer: {
      data: {
        jobs: [
          { key: 7, title: 'Backup', phase: 'ok', done: 2, total: 5 },
          { key: 8, title: 'Index', phase: 'warn', done: 5, total: 5, url: null },
        ],
      },
    },
    maps: {
      status: 'data.jobs[].{id: to_string(key), label: title, state: phase}',
      meter: 'data.jobs[].{id: to_string(key), label: title, value: done, max: total}',
      list: 'data.jobs[].{id: to_string(key), label: title, value: phase, link: url}',
    },
  },
  {
    name: 'a quota endpoint, one bare object',
    answer: { account: 'main', requests: { used: 120, limit: 500 }, healthy: true },
    maps: {
      status: "[{id: account, label: account, state: healthy && 'ok' || 'warn'}]",
      meter: '[{id: account, label: account, value: requests.used, max: requests.limit}]',
      list: 'items(requests)[*].{id: [0], label: [0], value: [1]}',
    },
  },
]

describe('recipes', () => {
  for (const { name, answer, maps } of RECIPES) {
    test(name, async () => {
      server = serve(() => Response.json(answer))
      const file = join(folder, 'answer.json')
      await writeFile(file, JSON.stringify(answer))
      const connection: Connection = { type: 'http', url: server.origin }

      for (const [shape, map] of Object.entries(maps) as [Shape, string][]) {
        const fromHttp = await read({ type: 'http', use: 'up', shape, map }, connection)
        const fromFile = await read({ type: 'file', path: file, shape, map })
        expect(fromHttp.length).toBeGreaterThan(0)
        expect(fromFile).toEqual(fromHttp)
        expect(dataSchemas[shape].safeParse(fromHttp).success).toBe(true)
      }
    })
  }
})

describe('a map that misses', () => {
  const answer = {
    jobs: [{ id: 'private-value-1', name: 'private-value-2', state: 'private-value-3' }],
  }

  function message(map: string, shape: Shape = 'list', from: unknown = answer): string {
    try {
      mapAnswer(from, map, shape)
    } catch (error) {
      return (error as Error).message
    }
    throw new Error('it did not miss')
  }

  test.each([
    ['job[].{id: id, label: name}', 'no job at the top, where the answer has the keys jobs'],
    [
      'jobs[].{id: id, label: title}',
      'item 0: label: no title at jobs[], where the answer has the keys id, name, state',
    ],
    ['jobs.entries[].{id: id}', 'no entries at jobs, where the answer has a list of 1'],
    ['jobs[].meta.{id: id}', 'no meta at jobs[], where the answer has the keys id, name, state'],
  ])('%s names the keys there', (map, expected) => {
    const said = message(map)
    expect(said).toContain(expected)
    expect(said).not.toContain('private-value')
  })

  test('a value of the wrong kind and a doubled id are not repeated', () => {
    const wrong = message('jobs[].{id: id, label: name, state: state}', 'status')
    expect(wrong).toContain('item 0: state')
    const doubled = message('[jobs, jobs][].{id: id, label: name}')
    expect(doubled).toContain('two items have one id')
    const failed = message('jobs[].{id: to_number(id), label: abs(name)}')
    for (const said of [wrong, doubled, failed]) expect(said).not.toContain('private-value')
  })

  test('a filter on a key no element has names the keys there', () => {
    const said = message("jobs[?stat == 'down'].{id: id, label: name}")
    expect(said).toContain('no stat at jobs[], where the answer has the keys id, name, state')
    expect(said).not.toContain('private-value')
    for (const map of ['jobs[?error].{id: id}', 'jobs[?error != null].{id: id}']) {
      expect(mapAnswer(answer, map, 'list')).toEqual([])
    }
  })

  test('an empty list is an answer, also of a filter', () => {
    expect(mapAnswer({ jobs: [] }, 'jobs[].{id: id, label: name}', 'list')).toEqual([])
    const filtered = "jobs[?state == 'down'].{id: id, label: name}"
    expect(mapAnswer(answer, filtered, 'list')).toEqual([])
  })
})

describe('the source types', () => {
  test('each example passes the check of a page', () => {
    for (const { type, example } of sources) {
      const connections = {
        apiVersion: 'startpage/v1' as const,
        connections: {
          queue: { type: 'http' as const, url: 'https://queue.example.com' },
          local: { type: 'command' as const, command: ['limits'] },
          telemetry: { type: 'clickhouse' as const, url: 'https://db.example.com' },
          kuma: { type: 'uptime-kuma' as const, url: 'https://status.example.com' },
          metrics: { type: 'prometheus' as const, url: 'https://metrics.example.com' },
        },
      }
      const dashboard = {
        apiVersion: 'startpage/v1' as const,
        sources: { [type]: example },
        pages: [{ id: 'home', sections: [] }],
      }
      expect(checkPage(dashboard, connections, registry)).toEqual([])
    }
  })

  test('a body needs POST and a map has to be an expression', () => {
    const definition = registry.sources.get('http') as SourceDefinition
    const config = { type: 'http', use: 'up', map: 'jobs[', body: { a: 1 } }
    const result = parseSettings(config, definition)
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['map', 'body'])
  })

  test('http: an error status and an answer that is not JSON', async () => {
    server = serve((_request, url) =>
      url.pathname === '/gone'
        ? new Response('no', { status: 404 })
        : new Response('<private-value>'),
    )
    const connection: Connection = { type: 'http', url: server.origin }
    const config = { type: 'http', use: 'up', shape: 'list' as const, map: '@' }
    await expect(read({ ...config, path: '/gone' }, connection)).rejects.toThrow(
      'the address answered 404',
    )
    await expect(read(config, connection)).rejects.toThrow(/^the answer is not JSON$/)
  })

  test('file: what is missing, not a file, too large, not JSON or a bare value', async () => {
    const config = { type: 'file', shape: 'list' as const, map: '@' }
    const file = join(folder, 'x.json')
    await expect(read({ ...config, path: file })).rejects.toThrow(/^there is no such file$/)
    await expect(read({ ...config, path: folder })).rejects.toThrow('not a file')
    await writeFile(file, 'private-value')
    await expect(read({ ...config, path: file })).rejects.toThrow(/^the file is not JSON$/)
    await writeFile(file, '12345')
    await expect(read({ ...config, path: file })).rejects.toThrow('neither an object nor a list')
    await writeFile(file, ' '.repeat(10 * 1024 * 1024 + 1))
    await expect(read({ ...config, path: file })).rejects.toThrow('larger than 10 MB')
  })
})
