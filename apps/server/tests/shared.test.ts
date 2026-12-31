/** Sources whose request and clock are the same ask their upstream once (docs/concept.md, The server). */
import type { HttpAnswer, SourceConfig } from 'basalt-ui-startpage/core'
import { sourcesOf } from 'basalt-ui-startpage/node'
import { describe, expect, test } from 'bun:test'
import { fakeTime, pageOf, testPage } from './fakes.ts'

const http = sourcesOf({ commands: false }).find(({ type }) => type === 'http')!

const answer = (body: unknown, status = 200): HttpAnswer => ({
  status,
  headers: { get: () => null },
  text: () => Promise.resolve(JSON.stringify(body)),
  json: () => Promise.resolve(body),
  bytes: () => Promise.resolve(new Uint8Array()),
})

const source = (map: string, more: Record<string, unknown> = {}): SourceConfig => ({
  type: 'http',
  use: 'queue',
  path: '/jobs',
  shape: 'list',
  every: '10s',
  map,
  ...more,
})

const ids = source('jobs[].{id: id, label: id}')
const titles = source('jobs[].{id: id, label: title}')
const states = source('jobs[].{id: id, label: state}')

function upstream(sources: Record<string, SourceConfig>) {
  const asked: string[] = []
  const up = { status: 200, hang: false }
  const time = fakeTime()
  const page = testPage([{ calls: [], definition: http as never }], time, {
    http: () => (path, request) => {
      asked.push(`${path}${request?.query === undefined ? '' : `?${Object.keys(request.query)}`}`)
      if (up.hang) return new Promise<HttpAnswer>(() => {})
      return Promise.resolve(answer({ jobs: [{ id: 'a', title: 'A', state: 'ok' }] }, up.status))
    },
  })
  const load = (given: Record<string, SourceConfig>, rev?: string) => {
    const loaded = pageOf(given, rev)
    page.load({
      ...loaded,
      connections: {
        apiVersion: 'startpage/v1',
        connections: { queue: { type: 'http', url: 'http://upstream.invalid' } },
      },
    })
  }
  load(sources)
  page.start()
  const read = () => page.snapshot().sources
  return { asked, up, time, page, load, read }
}

describe('sources with one request', () => {
  test('ask once a tick, each with its own map', async () => {
    const { asked, time, page, read } = upstream({ ids, titles, states })
    await time.pass(0)
    expect(asked).toEqual(['/jobs'])
    expect(read()['ids']).toMatchObject({ state: 'fresh', data: [{ id: 'a', label: 'a' }] })
    expect(read()['titles']).toMatchObject({ state: 'fresh', data: [{ id: 'a', label: 'A' }] })
    expect(read()['states']).toMatchObject({ state: 'fresh', data: [{ id: 'a', label: 'ok' }] })
    await time.pass(30_000)
    expect(asked).toHaveLength(4)
    page.stop()
  })

  test('all carry a failure of the upstream, and back off together', async () => {
    const { asked, up, time, page, read } = upstream({ ids, titles, states })
    up.status = 500
    await time.pass(0)
    for (const id of ['ids', 'titles', 'states']) {
      expect(read()[id]).toMatchObject({ state: 'error', error: 'the address answered 500' })
    }
    await time.pass(20_000)
    expect(asked).toHaveLength(2)
    page.stop()
  })

  test('a map that misses costs no further request', async () => {
    const { asked, time, page, read } = upstream({ ids, broken: source('nothing[]') })
    await time.pass(30_000)
    expect(asked).toHaveLength(4)
    expect(read()['ids']?.state).toBe('fresh')
    expect(read()['broken']?.state).toBe('error')
    page.stop()
  })

  test('another query or clock asks for itself', async () => {
    const { asked, time, page } = upstream({
      ids,
      titles,
      other: source('jobs[].{id: id, label: id}', { query: { done: true } }),
      slow: source('jobs[].{id: id, label: id}', { every: '30s' }),
    })
    await time.pass(0)
    expect(asked.toSorted()).toEqual(['/jobs', '/jobs', '/jobs?done'])
    page.stop()
  })

  test('a source still out joins a flight without hurrying it', async () => {
    const slow = { ...titles, every: '30s' }
    const { asked, up, time, page, load } = upstream({ ids })
    await time.pass(1_000)
    up.hang = true
    load({ ids, titles: slow }, 'r2')
    await time.pass(0)
    up.hang = false
    asked.length = 0
    load({ ids, titles }, 'r3')
    await time.pass(4_000)
    expect(asked).toHaveLength(0)
    page.stop()
  })

  test('a changed file moves a source into and out of a flight', async () => {
    const { asked, time, page, load, read } = upstream({ ids })
    await time.pass(5_000)
    load({ ids, titles }, 'r2')
    await time.pass(0)
    expect(read()['titles']?.state).toBe('fresh')
    asked.length = 0
    await time.pass(10_000)
    expect(asked).toHaveLength(1)
    load({ ids, titles: { ...titles, every: '30s' } }, 'r3')
    await time.pass(0)
    asked.length = 0
    await time.pass(30_000)
    expect(asked).toHaveLength(4)
    load({ titles }, 'r4')
    asked.length = 0
    await time.pass(30_000)
    expect(asked).toHaveLength(3)
    page.stop()
  })
})
