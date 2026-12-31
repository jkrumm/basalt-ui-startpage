import { beforeEach, expect, test } from 'bun:test'
import { seedPage, type SnapshotEvent } from 'basalt-ui-startpage/core'
import { client } from '../src/live.ts'
import { affects, followVisibility, patchSource } from '../src/stream.ts'
import { snapshotQuery } from '../src/queries/snapshot.ts'

const { snapshot } = seedPage(new Date())
const key = snapshotQuery().queryKey
const jobs = snapshot.sources['jobs']!
const event: SnapshotEvent = {
  type: 'source',
  source: 'jobs',
  envelope: { ...jobs, data: [] } as typeof jobs,
}

beforeEach(() => client.clear())

// A page frozen in the back/forward cache runs no timer: the stream has to close without one.
test('a hidden page closes its stream at once', async () => {
  const fetched = globalThis.fetch
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  let signal: AbortSignal | undefined
  globalThis.fetch = ((_input: unknown, init?: RequestInit) => {
    signal = init?.signal ?? undefined
    return new Promise<Response>((_, reject) => {
      signal?.addEventListener('abort', () => reject(signal?.reason))
    })
  }) as typeof fetch
  Object.defineProperty(globalThis, 'document', { value: page, configurable: true })
  try {
    const stop = followVisibility(() => {})
    await Bun.sleep(0)
    expect(signal?.aborted).toBe(false)
    page.visibilityState = 'hidden'
    page.dispatchEvent(new Event('visibilitychange'))
    await Promise.resolve()
    expect(signal?.aborted).toBe(true)
    stop()
  } finally {
    globalThis.fetch = fetched
    if (had) Object.defineProperty(globalThis, 'document', had)
    else Reflect.deleteProperty(globalThis, 'document')
  }
})

test('a stored snapshot the server never gave this page is not patched', () => {
  client.setQueryData(key, snapshot, { updatedAt: 0 })
  client.getQueryCache().find({ queryKey: key })!.setState({ dataUpdatedAt: 0 })
  patchSource(event)
  expect(client.getQueryState(key)?.dataUpdatedAt).toBe(0)
  expect(affects(event)).toBe('all')
})

test('a fetched snapshot takes a changed source in place', () => {
  client.setQueryData(key, snapshot)
  patchSource(event)
  expect(client.getQueryData<typeof snapshot>(key)?.sources['jobs']?.data).toEqual([])
  expect(affects(event)).toBe('none')
})

test('an event during a fetch is fetched again, so the older answer does not stand', () => {
  client.setQueryData(key, snapshot)
  client.getQueryCache().find({ queryKey: key })!.setState({ fetchStatus: 'fetching' })
  expect(affects(event)).toBe('all')
  expect(affects({ type: 'page', rev: 'b' })).toBe('all')
})
