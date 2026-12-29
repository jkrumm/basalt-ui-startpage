import { afterAll, expect, test } from 'bun:test'
import { mayHaveToken } from '../../src/cli/show.ts'
import { seedPage } from '../../src/core/index.ts'
import { folder, removeFolders, startpage } from './bin.ts'

const TOKEN = 'invented-token-of-thirty-two-signs'

const { snapshot } = seedPage(new Date('2030-01-01T12:00:00.000Z'))
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(request) {
    if (request.headers.get('authorization') !== `Bearer ${TOKEN}`) {
      return new Response('no', { status: 401 })
    }
    const jobs = snapshot.sources['jobs']
    return Response.json({ ...snapshot, rev: 'served', sources: { jobs } })
  },
})

afterAll(async () => {
  await server.stop(true)
  await removeFolders()
})

const DASHBOARD = `apiVersion: startpage/v1
sources:
  jobs: { type: file, path: ~/jobs.json, shape: list, map: items }
  other: { type: file, path: ~/other.json, shape: list, map: items }
pages:
  - id: home
    sections:
      - id: work
        span: 4
        widgets:
          - { id: jobs, type: list, source: jobs }
`

interface Shown {
  from: string
  server: { state: string; rev?: string }
  pages: { id: string; sections: { id: string; widgets: { id: string }[] }[] }[]
  sources: { id: string; state: string; items?: number }[]
}

async function show(env: Record<string, string>) {
  const { code, stdout, stderr } = await startpage(['show', '--format', 'json'], env)
  expect(stderr).toBe('')
  return { code, shown: JSON.parse(stdout) as Shown }
}

const served = async (dashboard: string) => ({
  STARTPAGE_DIR: await folder({ 'dashboard.yaml': dashboard }),
  STARTPAGE_TOKEN: TOKEN,
  PORT: String(server.port),
})

test('the page with its ids and the state of each source from the running server', async () => {
  const { code, shown } = await show(await served(DASHBOARD))
  expect(code).toBe(0)
  expect([shown.from, shown.server.state, shown.server.rev]).toEqual(['files', 'ok', 'served'])
  expect(shown.pages[0]?.sections[0]?.widgets.map(({ id }) => id)).toEqual(['jobs'])
  expect(shown.sources.map(({ id, state, items }) => [id, state, items])).toEqual([
    ['jobs', 'fresh', 5],
    ['other', 'unknown', undefined],
  ])
})

test('a server that is away is said, and the page is still shown', async () => {
  const env = await served(DASHBOARD)
  const { code, shown } = await show({ ...env, PORT: '1' })
  expect([code, shown.server.state, shown.pages.length]).toEqual([0, 'away', 1])
  expect((await startpage(['show'], { ...env, PORT: '1' })).stdout).toContain('is away')
})

test('a host written with brackets is one address', async () => {
  const env = { ...(await served(DASHBOARD)), STARTPAGE_HOST: '[::1]', PORT: '1' }
  const { code, shown } = await show(env)
  expect([code, shown.server.state]).toEqual([0, 'away'])
})

test('a server that refuses is not called away', async () => {
  const { shown } = await show({ ...(await served(DASHBOARD)), STARTPAGE_TOKEN: '' })
  expect(shown.server.state).toBe('refused')
})

// No test server can answer under a name that is not loopback, so the rule is asked itself.
test('the token goes to loopback and to the listed names, however they are written', () => {
  const env = { STARTPAGE_HOST: '[2001:DB8::1]', STARTPAGE_ALLOWED_HOSTS: ' Page.Example.com ' }
  const may = (url: string) => mayHaveToken(new URL(url), env)
  for (const own of ['127.0.0.1', 'localhost', '[::1]', 'page.example.com', '[2001:db8::1]']) {
    expect([own, may(`http://${own}:7750`)]).toEqual([own, true])
  }
  for (const other of ['other.example.com', 'localhost.example.com']) {
    expect([other, may(`https://${other}`)]).toEqual([other, false])
  }
})

test('with a broken file it shows the page the server still has, and exits 1', async () => {
  const { code, shown } = await show(await served('pages: ['))
  expect([code, shown.from, shown.pages.length > 0]).toEqual([1, 'server', true])
})
