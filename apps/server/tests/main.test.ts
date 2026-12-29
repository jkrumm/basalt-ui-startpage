/** The whole server as a process: its folder, a source over HTTP and a change of the file. */
import { afterAll, expect, test } from 'bun:test'
import { startServer, writeDashboard } from './process.ts'

const upstream = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: () => Response.json({ jobs: [{ id: 'a', title: 'Sweep the yard', state: 'waiting' }] }),
})
const stops: (() => Promise<void>)[] = []

afterAll(async () => {
  await Promise.all(stops.map((stop) => stop()))
  await upstream.stop(true)
})

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  for (;;) {
    const value = await read()
    if (done(value)) return value
    await Bun.sleep(50)
  }
}

const snapshotOf = (url: string) => async () => (await fetch(new URL('/api/snapshot', url))).text()

test('a folder is read, its source fetched and a change of the file taken', async () => {
  const server = await startServer()
  stops.push(server.stop)
  await writeDashboard(server.folder, upstream.url.href, 'Work')
  const snapshot = snapshotOf(server.url)

  await until(
    snapshot,
    (text) =>
      text.includes('Sweep the yard') && text.includes('waiting') && text.includes('"Work"'),
  )
  await writeDashboard(server.folder, upstream.url.href, 'Chores')
  await until(snapshot, (text) => text.includes('"Chores"'))

  // A broken file keeps the last good page and says so.
  await Bun.write(`${server.folder}/dashboard.yaml`, 'pages: [')
  const broken = await until(snapshot, (text) => !text.includes('"problems":[]'))
  expect(broken).toContain('"Chores"')
  expect(broken).toContain('"file":"dashboard.yaml"')
})

test('an edit by hand is kept as a version', async () => {
  const server = await startServer()
  stops.push(server.stop)
  const kept = async () => {
    const found = new Bun.Glob('history/*/*-hand.yaml').scan({ cwd: server.state, absolute: true })
    const paths = await Array.fromAsync(found).catch(() => [])
    return Promise.all(paths.toSorted().map((path) => Bun.file(path).text()))
  }
  await writeDashboard(server.folder, upstream.url.href, 'Work')
  await until(kept, (texts) => texts.some((text) => text.includes('title: Work')))
  await writeDashboard(server.folder, upstream.url.href, 'Chores')
  const texts = await until(kept, (all) => all.length === 2)
  expect(texts.map((text) => /title: (\w+)/.exec(text)?.[1])).toEqual(['Work', 'Chores'])
})

test('without a folder the invented page is served', async () => {
  const server = await startServer({ folder: false })
  stops.push(server.stop)
  const text = await until(snapshotOf(server.url), (body) => body.includes('Alder'))
  expect(text).toContain('"problems":[]')
})
