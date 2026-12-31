import { createHealth } from 'basalt-server/lifecycle'
import { snapshotEventSchema, snapshotSchema, type SnapshotEvent } from 'basalt-ui-startpage/core'
import { describe, expect, test } from 'bun:test'
import { createApp } from '../src/http/app.ts'
import type { Paint } from '../src/http/routes.ts'
import { inventedPage, inventedSource } from '../src/invented.ts'
import { fakeSource, fakeTime, items, pageOf, testPage } from './fakes.ts'

/** Fails `work` if it has not settled in `ms`: a request stuck on a hung source fails the test at once, not after the run's timeout. */
function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms)
  })
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer))
}

function serve(page: ReturnType<typeof testPage>, paints: Paint[] = []) {
  const app = createApp({
    health: createHealth('abc'),
    page,
    access: { token: undefined, allowedHosts: [], allowedOrigins: [] },
    recordPaint: (paint) => paints.push(paint),
    client: [],
  })
  return (path: string, init?: RequestInit) =>
    app.handle(new Request(`http://localhost${path}`, init))
}

/** The next `count` messages of an event stream, then hangs up. */
async function read(answer: Response, count: number) {
  const reader = answer.body!.getReader()
  const messages: { id: string; event: SnapshotEvent }[] = []
  let text = ''
  while (messages.length < count) {
    const { value, done } = await reader.read()
    if (done) break
    text += new TextDecoder().decode(value)
    const blocks = text.split('\n\n')
    text = blocks.pop() ?? ''
    for (const block of blocks) {
      const id = /^id: (.*)$/m.exec(block)?.[1]
      const data = /^data: (.*)$/m.exec(block)?.[1]
      if (id && data) messages.push({ id, event: snapshotEventSchema.parse(JSON.parse(data)) })
    }
  }
  await reader.cancel()
  return messages
}

describe('the routes', () => {
  test('the snapshot answers while one source hangs and one fails', async () => {
    const time = fakeTime()
    const hangs = fakeSource('hangs', () => new Promise(() => {}))
    const fails = fakeSource('fails', () => Promise.reject(new Error('refused')))
    const page = testPage([hangs, fails], time)
    page.load(pageOf({ slow: { type: 'hangs' }, broken: { type: 'fails' } }))
    page.start()
    await time.pass(0)
    const get = serve(page)
    // No check on the answer's speed: the answer must arrive while `hangs` is still pending, and `within` fails it if not.
    const answer = await within(get('/api/snapshot'), 2_000)
    const body = snapshotSchema.parse(await answer.json())
    expect(body.sources['slow']?.state).toBe('loading')
    expect(body.sources['broken']).toMatchObject({ state: 'error', error: 'refused' })
    page.stop()
  })

  test('an unchanged page is a 304 and a changed one is not', async () => {
    const time = fakeTime()
    let label = 'one'
    const page = testPage([fakeSource('fake', () => Promise.resolve(items(label)))], time)
    page.load(pageOf({ jobs: { type: 'fake' } }))
    const get = serve(page)
    const first = await get('/api/snapshot')
    const etag = first.headers.get('etag')!
    const again = await get('/api/snapshot', { headers: { 'if-none-match': `W/${etag}` } })
    expect([again.status, await again.text()]).toEqual([304, ''])
    label = 'two'
    page.start()
    await time.pass(0)
    expect((await get('/api/snapshot', { headers: { 'if-none-match': etag } })).status).toBe(200)
    page.stop()
  })

  test('events: everything on a first connect, then only what was missed', async () => {
    const time = fakeTime()
    const page = testPage([fakeSource('fake', () => Promise.resolve(items('x')))], time)
    page.load(pageOf({ a: { type: 'fake' }, b: { type: 'fake', every: '1h' } }))
    page.start()
    await time.pass(0)
    const get = serve(page)

    const stream = await get('/api/events')
    expect(stream.headers.get('content-type')).toBe('text/event-stream')
    const first = await read(stream, 3)
    expect(first.map(({ event }) => (event.type === 'source' ? event.source : event.type))).toEqual(
      ['page', 'a', 'b'],
    )

    const last = first.at(-1)!.id
    await time.pass(10_000)
    const missed = await read(await get('/api/events', { headers: { 'last-event-id': last } }), 1)
    expect(missed[0]?.event).toMatchObject({ type: 'source', source: 'a' })

    const foreign = await read(
      await get('/api/events', { headers: { 'last-event-id': 'other-9' } }),
      3,
    )
    expect(foreign).toHaveLength(3)

    const live = await get('/api/events', { headers: { 'last-event-id': missed[0]!.id } })
    const next = read(live, 1)
    page.load(pageOf({ a: { type: 'fake' }, b: { type: 'fake', every: '1h' } }, 'r2'))
    expect((await next)[0]?.event).toEqual({ type: 'page', rev: 'r2' })
    page.stop()
  })

  test('takes a paint timing, also as the text a beacon sends', async () => {
    const paints: Paint[] = []
    const get = serve(testPage([], fakeTime()), paints)
    const send = (body: string) =>
      get('/api/paint', { method: 'POST', body, headers: { 'content-type': 'text/plain' } })
    expect((await send('{"ms":42,"device":"phone"}')).status).toBe(204)
    expect((await send('{"ms":-1,"device":"phone"}')).status).toBe(422)
    expect(paints).toEqual([{ ms: 42, device: 'phone' }])
  })

  test('the invented page fills every source', async () => {
    const time = fakeTime()
    const page = testPage([{ calls: [], definition: inventedSource as never }], time)
    page.load(inventedPage(time.now()))
    page.start()
    await time.pass(0)
    const { sources } = snapshotSchema.parse(page.snapshot())
    expect(Object.values(sources).map((source) => source.state)).toEqual(Array(16).fill('fresh'))
    page.stop()
  })
})
