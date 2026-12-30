import { afterAll, expect, test } from 'bun:test'
import { folder, removeFolders, startpage } from './bin.ts'

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(request) {
    if (request.headers.get('authorization') !== 'Bearer invented-token') {
      return new Response('no', { status: 401 })
    }
    return Response.json({ jobs: [{ id: 'a', title: 'First' }] })
  },
})

afterAll(async () => {
  await server.stop(true)
  await removeFolders()
})

const page = (sources: string, widgets = '[]') => `apiVersion: startpage/v1
sources:
${sources}
pages:
  - id: home
    sections:
      - id: main
        span: 12
        widgets: ${widgets}
`

const BROKEN = `apiVersion: startpage/v1
sources:
  jobs: { type: nonsense }
pages:
  - id: home
    sections:
      - id: main
        span: 13
        widgets:
          - { id: jobs, type: list, source: missing }
`

interface Result {
  ok: boolean
  findings: { kind: string; file: string; line: number; hint: string; fix: string }[]
  sources?: { id: string; ok: boolean; items?: number; error?: string }[]
}

async function check(env: Record<string, string>, ...more: string[]) {
  const { code, stdout, stderr } = await startpage(['check', '--format', 'json', ...more], env)
  expect(stderr).toBe('')
  return { code, result: JSON.parse(stdout) as Result }
}

test('a file with three problems gives three findings with line and hint', async () => {
  const env = { STARTPAGE_DIR: await folder({ 'dashboard.yaml': BROKEN }) }
  const { code, result } = await check(env)
  expect([code, result.ok]).toEqual([1, false])
  expect(result.findings.map(({ kind, line }) => [kind, line])).toEqual([
    ['unknown-type', 3],
    ['span-over-twelve', 8],
    ['unknown-reference', 10],
  ])
  for (const { file, hint, fix } of result.findings) {
    expect(file).toBe(`${env.STARTPAGE_DIR}/dashboard.yaml`)
    expect(hint).not.toBe('')
    expect((await startpage(fix.split(' ').slice(1), env)).code).toBe(0)
  }
  const plain = await startpage(['check'], env)
  expect(plain.code).toBe(1)
  expect(plain.stdout).toContain('dashboard.yaml:8:')
  expect(plain.stdout).toContain('3 findings')
})

test('no dashboard.yaml is a finding, not a crash', async () => {
  const { code, result } = await check({ STARTPAGE_DIR: await folder() })
  expect([code, result.findings.map(({ kind }) => kind)]).toEqual([1, ['file']])
})

const CONNECTIONS = `apiVersion: startpage/v1
connections:
  queue: { type: http, url: ${server.url.origin}, auth: { bearer: '\${env:QUEUE_TOKEN}' } }
`

const LIVE =
  page(`  jobs: { type: http, use: queue, shape: list, map: 'jobs[].{id: id, label: title}' }
  lost: { type: http, use: queue, shape: list, map: 'runs[].{id: id, label: title}' }`)

test('check --live runs a command source only with --allow-commands', async () => {
  const STARTPAGE_DIR = await folder({
    'dashboard.yaml': page(
      `  jobs: { type: command, use: local, shape: list, map: 'jobs[].{id: id, label: title}' }`,
    ),
    'connections.yaml': `apiVersion: startpage/v1
connections:
  local: { type: command, command: [/bin/echo, '{"jobs":[{"id":"a","title":"Invented"}]}'] }
`,
  })
  const off = await check({ STARTPAGE_DIR }, '--live')
  expect(off.result.sources?.map(({ ok }) => ok)).toEqual([false])
  const on = await check({ STARTPAGE_DIR }, '--live', '--allow-commands')
  expect(on.result.sources?.map(({ ok, items }) => [ok, items])).toEqual([[true, 1]])
  expect((await startpage(['check', '--allow-commands'], { STARTPAGE_DIR })).code).toBe(2)
})

test('check reads no secret; check --live calls each source and names the keys a map missed', async () => {
  const STARTPAGE_DIR = await folder({ 'dashboard.yaml': LIVE, 'connections.yaml': CONNECTIONS })
  expect((await check({ STARTPAGE_DIR })).code).toBe(0)

  const unset = await check({ STARTPAGE_DIR }, '--live')
  expect(unset.result.findings.map(({ kind }) => kind)).toEqual(['secret'])
  expect(unset.result.sources).toBeUndefined()

  const env = { STARTPAGE_DIR, QUEUE_TOKEN: 'invented-token' }
  const { code, result } = await check(env, '--live')
  expect(code).toBe(1)
  expect(result.sources?.map(({ id, ok, items }) => [id, ok, items])).toEqual([
    ['jobs', true, 1],
    ['lost', false, undefined],
  ])
  expect(result.sources?.[1]?.error).toContain('jobs')
  expect(result.findings.map(({ kind, line, fix }) => [kind, line, fix])).toEqual([
    ['source', 4, 'startpage check --live'],
  ])
  expect(JSON.stringify(result)).not.toContain('invented-token')
})
