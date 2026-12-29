import { defineSource, type ListItem } from 'basalt-ui-startpage/core'
import { describe, expect, test } from 'bun:test'
import { z } from 'zod'
import { BACKOFF_CAP_MS } from '../src/collector.ts'
import { fakeSource, fakeTime, items, pageOf, settle, START, testPage } from './fakes.ts'

const list = (label: string) => fakeSource('fake', () => Promise.resolve(items(label)))

describe('the collector', () => {
  test('notes when a state began, for a source that does not say it', async () => {
    let state: 'ok' | 'down' = 'ok'
    let added: { id: string; label: string; state: 'down' }[] = []
    const source = {
      calls: [],
      // A status source: the fakes of this file fill lists.
      definition: defineSource({
        type: 'fake',
        shapes: ['status'],
        settings: z.object({}),
        every: '10s',
        example: { type: 'fake' },
        fetch: () => Promise.resolve([{ id: 'a', label: 'A', state }, ...added]),
      }),
    }
    const time = fakeTime()
    const page = testPage([source as unknown as ReturnType<typeof list>], time)
    page.load(pageOf({ apps: { type: 'fake' } }))
    page.start()
    await time.pass(0)
    const items = () => {
      const apps = page.snapshot().sources['apps']
      return apps?.shape === 'status' ? apps.data : null
    }
    expect(items()?.[0]?.since).toBeUndefined()
    state = 'down'
    await time.pass(10_000)
    const began = time.now().toISOString()
    expect(items()?.[0]?.since).toBe(began)
    await time.pass(30_000)
    expect(items()?.[0]?.since).toBe(began)
    added = [{ id: 'b', label: 'B', state: 'down' }]
    await time.pass(10_000)
    expect(items()?.[1]?.since).toBe(time.now().toISOString())
    page.stop()
  })

  test('reads on its own clock and turns stale without a further answer', async () => {
    let fail = false
    const source = fakeSource('fake', () =>
      fail ? new Promise(() => {}) : Promise.resolve(items('one')),
    )
    const time = fakeTime()
    const page = testPage([source], time)
    page.load(pageOf({ jobs: { type: 'fake' } }))
    expect(page.snapshot().sources['jobs']).toMatchObject({ state: 'loading', data: null })
    page.start()
    await time.pass(0)
    expect(page.snapshot().sources['jobs']).toMatchObject({ state: 'fresh', at: START })
    await time.pass(10_000)
    expect(source.calls).toHaveLength(2)
    fail = true
    await time.pass(60_000)
    expect(page.snapshot().sources['jobs']).toMatchObject({ state: 'error', data: items('one') })
    page.stop()
  })

  test('one flight at a time: a source that ignores its timeout is not asked again', async () => {
    const hung = Promise.withResolvers<ListItem[]>()
    const source = fakeSource('fake', () => hung.promise)
    const time = fakeTime()
    const page = testPage([source], time)
    page.load(pageOf({ jobs: { type: 'fake', timeout: '2s' } }))
    page.start()
    await time.pass(3_600_000)
    expect(source.calls).toHaveLength(1)
    expect(source.calls[0]?.aborted).toBe(true)
    expect(page.snapshot().sources['jobs']).toMatchObject({
      state: 'error',
      error: 'no answer within 2 s',
      data: null,
    })
    hung.resolve(items('late'))
    await time.pass(20_000)
    expect(source.calls).toHaveLength(2)
    page.stop()
  })

  test('backs off to the cap after failures and returns to its interval', async () => {
    let failing = true
    const times: number[] = []
    const time = fakeTime()
    const source = fakeSource('fake', () => {
      times.push(time.now().getTime())
      return failing ? Promise.reject(new Error('down')) : Promise.resolve(items('up'))
    })
    const page = testPage([source], time)
    page.load(pageOf({ jobs: { type: 'fake' } }))
    page.start()
    await time.pass(3 * BACKOFF_CAP_MS)
    const gaps = times.slice(1).map((at, index) => at - (times[index] ?? 0))
    expect(gaps.slice(0, 3)).toEqual([20_000, 40_000, 80_000])
    expect(Math.max(...gaps)).toBe(BACKOFF_CAP_MS)
    failing = false
    await time.pass(2 * BACKOFF_CAP_MS)
    expect(times.at(-1)! - times.at(-2)!).toBe(10_000)
    page.stop()
  })

  test('an answer of another shape is an error that names the place', async () => {
    const source = fakeSource('fake', () => Promise.resolve([{ id: 'a' } as ListItem]))
    const time = fakeTime()
    const page = testPage([source], time)
    page.load(pageOf({ jobs: { type: 'fake' } }))
    page.start()
    await time.pass(0)
    const jobs = page.snapshot().sources['jobs']
    expect(jobs?.error).toStartWith('the answer does not fill the shape list: 0.label')
    page.stop()
  })

  test('stop ends the flight and keeps what was known', async () => {
    const time = fakeTime()
    let hang = false
    const source = fakeSource('fake', () => {
      if (!hang) return Promise.resolve(items('one'))
      const flight = Promise.withResolvers<ListItem[]>()
      source.calls.at(-1)?.addEventListener('abort', () => flight.reject(new Error('aborted')))
      return flight.promise
    })
    const page = testPage([source], time)
    page.load(pageOf({ jobs: { type: 'fake' } }))
    page.start()
    await time.pass(0)
    hang = true
    await time.pass(10_000)
    page.stop()
    await settle()
    expect(source.calls.at(-1)?.aborted).toBe(true)
    expect(page.snapshot().sources['jobs']).toMatchObject({ error: null, data: items('one') })
  })

  test('a changed file keeps the data of the sources that did not change', async () => {
    const source = list('kept')
    const time = fakeTime()
    const page = testPage([source], time)
    page.load(pageOf({ same: { type: 'fake' }, other: { type: 'fake' }, gone: { type: 'fake' } }))
    page.start()
    await time.pass(0)
    page.load(
      pageOf({ same: { type: 'fake', every: '1h' }, other: { type: 'fake', note: 'x' } }, 'r2'),
    )
    const { sources } = page.snapshot()
    expect(sources['same']).toMatchObject({ state: 'fresh', data: items('kept') })
    expect(sources['other']).toMatchObject({ state: 'loading', data: null })
    expect(Object.keys(sources)).toEqual(['same', 'other'])
    await settle()
    page.stop()
  })
})
