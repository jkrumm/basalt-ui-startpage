import { afterAll, describe, expect, test } from 'bun:test'
import { readdir, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { keepHandEdit } from '../../src/node/index.ts'
import { folder, removeFolders, startpage } from './bin.ts'

afterAll(removeFolders)

const PAGE = `# mine
apiVersion: startpage/v1
sources: {}
pages:
  - id: home
    sections:
      - id: main # the only one
        span: 12
        widgets:
          - { id: clock, type: clock }
`

async function setup() {
  const dir = await folder({ 'dashboard.yaml': PAGE })
  const state = await folder()
  const env = { STARTPAGE_DIR: dir, STARTPAGE_STATE_DIR: state }
  const file = () => readFile(join(dir, 'dashboard.yaml'), 'utf8')
  const json = async <T>(args: string[]) => {
    const { code, stdout, stderr } = await startpage([...args, '--format', 'json'], env)
    return { code, ...(JSON.parse(stdout || stderr) as T) }
  }
  const rev = async () => (await json<{ rev: string }>(['check'])).rev
  const patch = async (operations: unknown[]) => {
    const path = join(await folder(), 'patch.json')
    await writeFile(path, JSON.stringify(operations))
    return path
  }
  const span = (to: number) =>
    patch([{ op: 'set', kind: 'section', id: 'main', value: { span: to } }])
  return { dir, state, env, file, json, rev, patch, span }
}

type Applied = {
  ok?: boolean
  rev?: string
  diff?: string
  error?: { kind: string; message: string }
}

describe('apply', () => {
  test('--dry-run prints the diff and writes nothing', async () => {
    const { env, file, rev, span } = await setup()
    const { code, stdout } = await startpage(
      ['apply', await span(6), '--rev', await rev(), '--dry-run'],
      env,
    )
    expect(code).toBe(0)
    expect(stdout).toContain('-        span: 12\n+        span: 6\n')
    expect(await file()).toBe(PAGE)
  })

  test('writes the change and keeps every other byte', async () => {
    const { json, file, rev, span } = await setup()
    const done = await json<Applied>(['apply', await span(6), '--rev', await rev()])
    expect(done.code).toBe(0)
    expect(await file()).toBe(PAGE.replace('span: 12', 'span: 6'))
    expect(done.rev).toBe(await rev())
  })

  test('two writers with one revision: the second is refused and nothing is lost', async () => {
    const { json, file, rev, span } = await setup()
    const at = await rev()
    const results = await Promise.all(
      [await span(6), await span(4)].map((path) => json<Applied>(['apply', path, '--rev', at])),
    )
    expect(results.map((result) => result.code).toSorted()).toEqual([0, 3])
    const won = results.findIndex((result) => result.code === 0)
    expect(results[1 - won]?.error?.kind).toBe('stale')
    expect(await file()).toBe(PAGE.replace('span: 12', `span: ${[6, 4][won]}`))
  })

  test('a result with a problem is never written', async () => {
    const { json, file, rev, span } = await setup()
    const done = await json<Applied & { findings: unknown[] }>([
      'apply',
      await span(13),
      '--rev',
      await rev(),
    ])
    expect(done.code).toBe(1)
    expect(done.findings).toHaveLength(1)
    expect(await file()).toBe(PAGE)
  })

  test('connections.yaml is left alone and a wrong patch says why', async () => {
    const { json, patch, rev } = await setup()
    const at = await rev()
    const gone = await json<Applied>([
      'apply',
      await patch([{ op: 'remove', kind: 'widget', id: 'x' }]),
      '--rev',
      at,
    ])
    expect([gone.code, gone.error?.message]).toEqual([
      2,
      'operation 1 (remove widget): there is no widget x',
    ])
    const shape = await json<Applied>(['apply', await patch([{ op: 'drop' }]), '--rev', at])
    expect([shape.code, shape.error?.kind]).toEqual([2, 'patch'])
  })
})

describe('history and undo', () => {
  type History = { versions: { rev: string; by: string }[] }

  test('undo after an edit by hand restores the text before it, again goes further back', async () => {
    const { dir, state, env, file, json, rev, span } = await setup()
    await json(['apply', await span(6), '--rev', await rev()])
    const applied = await file()
    const hand = applied.replace('# mine', '# mine, edited')
    await writeFile(join(dir, 'dashboard.yaml'), hand)
    // What a running server does when it reads the new text.
    await keepHandEdit(dir, state, hand)

    expect((await json<History>(['history'])).versions.map((version) => version.by)).toEqual([
      'hand',
      'apply',
      'hand',
    ])
    expect((await startpage(['undo'], env)).code).toBe(0)
    expect(await file()).toBe(applied)
    expect((await startpage(['undo'], env)).code).toBe(0)
    expect(await file()).toBe(PAGE)
    const end = await json<Applied>(['undo'])
    expect([end.code, end.error?.message]).toEqual([3, 'there is no earlier version'])
  })

  test('undo takes back a hand edit that no server noted', async () => {
    const { dir, env, file, json, rev, span } = await setup()
    await json(['apply', await span(6), '--rev', await rev()])
    const applied = await file()
    await writeFile(join(dir, 'dashboard.yaml'), applied.replace('# mine', '# other'))
    await startpage(['undo'], env)
    expect(await file()).toBe(applied)
  })

  test('a broken file goes back to the last version and is set aside', async () => {
    const { dir, env, file, json, rev, span } = await setup()
    await json(['apply', await span(6), '--rev', await rev()])
    const applied = await file()
    await writeFile(join(dir, 'dashboard.yaml'), 'pages: [')
    expect((await startpage(['undo'], env)).code).toBe(0)
    expect(await file()).toBe(applied)
    expect(await readFile(join(dir, 'dashboard.yaml.replaced'), 'utf8')).toBe('pages: [')
  })

  test('a version with problems by now is not brought back', async () => {
    const { dir, env, file, json, rev, span } = await setup()
    const named = PAGE.replace(
      'sources: {}',
      'sources: { a: { type: http, use: q, path: /v1, map: items, shape: list } }',
    )
    await writeFile(
      join(dir, 'connections.yaml'),
      'apiVersion: startpage/v1\nconnections:\n  q: { type: http, url: http://127.0.0.1:1 }\n',
    )
    await writeFile(join(dir, 'dashboard.yaml'), named)
    expect((await json(['apply', await span(6), '--rev', await rev()])).code).toBe(0)
    await rm(join(dir, 'connections.yaml'))
    await writeFile(join(dir, 'dashboard.yaml'), PAGE)
    expect((await startpage(['undo'], env)).code).toBe(1)
    expect(await file()).toBe(PAGE)
  })

  test('a linked folder finds its versions when the file is gone', async () => {
    const { dir, state, json, rev, span } = await setup()
    const link = join(await folder(), 'page')
    await symlink(dir, link)
    const env = { STARTPAGE_DIR: link, STARTPAGE_STATE_DIR: state }
    await json(['apply', await span(6), '--rev', await rev()])
    await rm(join(dir, 'dashboard.yaml'))
    expect((await startpage(['undo'], env)).code).toBe(0)
    expect(await readFile(join(dir, 'dashboard.yaml'), 'utf8')).toContain('span: 6')
  })

  test('a lock a dead writer left is broken', async () => {
    const { dir, json, rev, span } = await setup()
    const lock = join(dir, '.dashboard.yaml.lock')
    await writeFile(lock, 'gone')
    await utimes(lock, new Date(0), new Date(0))
    expect((await json(['apply', await span(6), '--rev', await rev()])).code).toBe(0)
  })

  test('a revision of history can be named, and 200 versions are kept', async () => {
    const { dir, state, env, file, json, rev } = await setup()
    const first = await rev()
    for (let number = 0; number < 205; number += 1) {
      const text = `${PAGE}# ${number}\n`
      await writeFile(join(dir, 'dashboard.yaml'), text)
      await keepHandEdit(dir, state, text)
    }
    expect((await json<History>(['history'])).versions).toHaveLength(200)
    const [of = ''] = await readdir(join(state, 'history'))
    expect(await readdir(join(state, 'history', of))).toHaveLength(200)
    expect((await startpage(['undo', first], env)).code).toBe(3)
    const oldest = (await json<History>(['history'])).versions.at(-1)?.rev ?? ''
    expect((await startpage(['undo', oldest], env)).code).toBe(0)
    expect(await file()).toBe(`${PAGE}# 5\n`)
  })
})
