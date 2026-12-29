import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadConfig, watchConfig } from '../../src/node/index.ts'
import type { ConfigState, ConfigWatch } from '../../src/node/index.ts'
import { registry } from '../core/fixtures.ts'

const SECRET = 'hunter2-not-real'

const connections = `apiVersion: startpage/v1
connections:
  queue:
    type: http
    url: https://queue.example.com
    auth:
      bearer: \${env:QUEUE_TOKEN}
`

const dashboard = `apiVersion: startpage/v1
sources:
  jobs:
    type: http
    use: queue
    path: /v1/jobs
    shape: list
    map: 'jobs[]'
pages:
  - id: home
    sections:
      - id: work
        span: 4
        widgets:
          - { id: jobs, type: list, source: jobs }
`

let folder = ''
let watch: ConfigWatch | undefined

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'startpage-'))
})

afterEach(async () => {
  watch?.close()
  watch = undefined
  await rm(folder, { recursive: true, force: true })
})

const env = { QUEUE_TOKEN: SECRET }
const load = () => loadConfig(folder, { registry, env })

async function files(page = dashboard, links = connections): Promise<void> {
  await writeFile(join(folder, 'dashboard.yaml'), page)
  await writeFile(join(folder, 'connections.yaml'), links)
}

/** Line and column of the first `needle` in `text`. */
function place(text: string, needle: string): { line: number; column: number } {
  const before = text.slice(0, text.indexOf(needle)).split('\n')
  return { line: before.length, column: (before.at(-1) ?? '').length + 1 }
}

describe('loadConfig', () => {
  test('a good folder, its secret filled in', async () => {
    await files()
    const { config, problems } = await load()
    expect(problems).toEqual([])
    expect(config?.rev).toMatch(/^[0-9a-f]{12}$/)
    expect(config?.connections.connections['queue']).toMatchObject({ auth: { bearer: SECRET } })
  })

  test('a secret from a file, without its line end', async () => {
    const path = join(folder, 'token')
    await writeFile(path, `${SECRET}\n`)
    await files(dashboard, connections.replace('env:QUEUE_TOKEN', `file:${path}`))
    const { config } = await load()
    expect(config?.connections.connections['queue']).toMatchObject({ auth: { bearer: SECRET } })
  })

  test('a reference in dashboard.yaml stays text', async () => {
    await files(dashboard.replace('/v1/jobs', '/v1/${env:QUEUE_TOKEN}'))
    const { config } = await load()
    expect(config?.dashboard.sources['jobs']).toMatchObject({ path: '/v1/${env:QUEUE_TOKEN}' })
  })

  test.each([
    ['an unknown key', 'span: 4', 'span: 4\n        colour: red', 'colour', 'unknown key: colour'],
    [
      'an unknown setting of a source',
      'shape: list',
      'shape: list\n    limit: 3',
      'limit',
      'unknown key: limit',
    ],
    ['a wrong reference', 'use: queue', 'use: queu', 'queu', 'unknown connection: queu'],
    ['a wrong source of a widget', 'source: jobs', 'source: job', 'job }', 'unknown source: job'],
    ['a wrong value', 'span: 4', 'span: wide', 'wide', 'expected number'],
    ['a syntax error', "map: 'jobs[]'", "map: 'jobs[]' x", 'x\n', 'Unexpected'],
  ])('%s names its line and column', async (_name, from, to, needle, message) => {
    const page = dashboard.replace(from, to)
    await files(page)
    const { config, problems } = await load()
    expect(config).toBeUndefined()
    expect(problems[0]).toMatchObject({ file: 'dashboard.yaml', ...place(page, needle) })
    expect(problems[0]?.message).toContain(message)
    expect(problems[0]?.hint).toBeString()
  })

  test('a missing key names the entry that lacks it', async () => {
    const page = dashboard.replace('        span: 4\n', '')
    await files(page)
    const { problems } = await load()
    expect(problems).toMatchObject([{ message: 'missing key: span', ...place(page, 'id: work') }])
  })

  test('problems of both files come together', async () => {
    const links = connections.replace('https://', 'ftp://')
    await files(dashboard.replace('span: 4', 'span: 0'), links)
    const { problems } = await load()
    expect(problems.map(({ file }) => file)).toEqual(['dashboard.yaml', 'connections.yaml'])
    expect(problems[1]).toMatchObject(place(links, 'ftp://'))
  })

  test('a bad name of a connection points at the name', async () => {
    const links = connections.replace('  queue:', '  Queue:')
    await files(dashboard, links)
    const { problems } = await load()
    expect(problems[0]).toMatchObject(place(links, 'Queue'))
    expect(problems[0]?.message).toStartWith('invalid key')
  })

  test('no dashboard.yaml is a problem, no connections.yaml is not', async () => {
    expect((await load()).problems).toMatchObject([{ message: 'there is no dashboard.yaml' }])
    await writeFile(
      join(folder, 'dashboard.yaml'),
      'apiVersion: startpage/v1\nsources: {}\npages: [{ id: home, sections: [] }]\n',
    )
    expect((await load()).problems).toEqual([])
  })

  test('an unset variable and a missing file name the reference', async () => {
    await files()
    const unset = await loadConfig(folder, { registry, env: {} })
    expect(unset.problems).toMatchObject([
      { file: 'connections.yaml', ...place(connections, '${env') },
    ])
    await files(dashboard, connections.replace('env:QUEUE_TOKEN', 'file:/no/such/token'))
    expect((await load()).problems[0]?.message).toBe('there is no file /no/such/token')
  })

  test.each([
    ['written in place of the reference', `bearer: ${SECRET}`],
    ['starting like an alias', `bearer: *${SECRET}`],
    ['starting like a tag', `bearer: !${SECRET} x`],
    ['with an open quote', `bearer: "${SECRET}`],
    ['with a colon inside', `bearer: ${SECRET}: more`],
    ['stuck to its key', `bearer:${SECRET}: x`],
    ['as a doubled key', `bearer: x\n      ${SECRET}: 1\n      ${SECRET}: 2`],
    ['under a collection key', `? [${SECRET}]\n      : 1`],
    ['beside a broken reference', 'bearer: ${env:QUEUE_TOKEN}\n      colour: red'],
  ])('no problem and no output holds a secret %s', async (_name, line) => {
    const spies = [
      spyOn(console, 'log'),
      spyOn(console, 'warn'),
      spyOn(console, 'error'),
      spyOn(process, 'emitWarning'),
    ]
    await files(dashboard, connections.replace('bearer: ${env:QUEUE_TOKEN}', line))
    const { problems } = await load()
    expect(problems.length).toBeGreaterThan(0)
    expect(JSON.stringify(problems)).not.toContain(SECRET)
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled()
      spy.mockRestore()
    }
  })
})

describe('watchConfig', () => {
  const states: ConfigState[] = []

  async function start(): Promise<ConfigWatch> {
    states.length = 0
    watch = await watchConfig(folder, {
      registry,
      env,
      interval: 20,
      onChange: (state) => states.push(state),
    })
    return watch
  }

  async function until(done: () => boolean): Promise<void> {
    while (!done()) await Bun.sleep(5)
  }

  /** As editors and agents save: beside the file, then renamed over it. */
  async function save(text: string): Promise<void> {
    const path = join(folder, 'dashboard.yaml')
    await writeFile(`${path}.tmp`, text)
    await rename(`${path}.tmp`, path)
  }

  test('a broken save keeps the last good page, the next good save clears the problem', async () => {
    await files()
    const watching = await start()
    const first = watching.state().config
    expect(first).toBeDefined()

    await save(dashboard.replace('span: 4', 'span: [4'))
    await until(() => states.length === 1)
    expect(watching.state().config).toBe(first)
    expect(watching.state().problems.length).toBeGreaterThan(0)

    await save(dashboard.replace('span: 4', 'span: 8'))
    await until(() => states.length === 2)
    expect(watching.state().problems).toEqual([])
    expect(watching.state().config?.dashboard.pages[0]?.sections[0]?.span).toBe(8)
    expect(watching.state().config?.rev).not.toBe(first?.rev)
  })

  test('a removed file keeps the page, and an unchanged one says nothing', async () => {
    await files()
    const watching = await start()
    await files()
    await Bun.sleep(100)
    expect(states).toEqual([])

    await rm(join(folder, 'dashboard.yaml'))
    await until(() => states.length === 1)
    expect(watching.state().config).toBeDefined()
    expect(watching.state().problems).toMatchObject([{ message: 'there is no dashboard.yaml' }])
  })

  test('a folder made after the start is read', async () => {
    const later = join(folder, 'later')
    watch = await watchConfig(later, { registry, env, interval: 20 })
    expect(watch.state().config).toBeUndefined()
    await mkdir(later)
    await writeFile(join(later, 'dashboard.yaml'), dashboard)
    await writeFile(join(later, 'connections.yaml'), connections)
    await until(() => watch?.state().config !== undefined)
  })

  test('a secret file made or changed later is loaded', async () => {
    const path = join(folder, 'token')
    await files(dashboard, connections.replace('env:QUEUE_TOKEN', `file:${path}`))
    const watching = await start()
    expect(watching.state().config).toBeUndefined()

    await writeFile(path, SECRET)
    await until(() => watching.state().config !== undefined)
    await writeFile(path, 'rotated-not-real')
    await until(() => states.length === 2)
    expect(watching.state().config?.connections.connections['queue']).toMatchObject({
      auth: { bearer: 'rotated-not-real' },
    })
  })

  test('a change is live within a second at the real interval', async () => {
    await files()
    watch = await watchConfig(folder, { registry, env })
    const before = watch.state().config?.rev
    const from = performance.now()
    await save(dashboard.replace('span: 4', 'span: 6'))
    await until(() => watch?.state().config?.rev !== before)
    expect(performance.now() - from).toBeLessThan(1000)
  })
})
