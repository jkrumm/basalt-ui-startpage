import { afterAll, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parse } from 'yaml'
import { sourceSpecs } from '../../src/core/sources.ts'
import { sourcesOf } from '../../src/node/index.ts'
import { folder, removeFolders, startpage } from './bin.ts'

const EXAMPLES = resolve(import.meta.dir, '../../examples')
const example = (name: string) => readFileSync(join(EXAMPLES, name), 'utf8')
const SEED = example('dashboard.ts')

afterAll(removeFolders)

/** A folder outside any checkout with nothing installed: the sample's connections and this page. */
async function page(source: string, files: Record<string, string> = {}) {
  const dir = await folder({
    'connections.yaml': example('connections.yaml'),
    'dashboard.ts': source,
    ...files,
  })
  const env = { STARTPAGE_DIR: dir, STARTPAGE_STATE_DIR: join(dir, 'state') }
  return {
    dir,
    run: (...args: string[]) => startpage(args, env),
    read: (name: string) => readFile(join(dir, name), 'utf8'),
    write: (name: string, text: string) => writeFile(join(dir, name), text),
  }
}

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  )

function changed(from: string, to: string): string {
  expect(SEED).toContain(from)
  return SEED.replace(from, to)
}

/** The number of the first line of `text` that holds `part`. */
const lineOf = (text: string, part: string) =>
  text.split('\n').findIndex((line) => line.includes(part)) + 1

interface Findings {
  ok: boolean
  findings: { file: string; line?: number; message: string; hint?: string }[]
}

async function refused(source: string) {
  const { dir, run } = await page(source)
  const result = await run('build', '--format', 'json')
  expect(result.code).toBe(1)
  expect(await exists(join(dir, 'dashboard.yaml'))).toBe(false)
  const { findings } = JSON.parse(result.stdout) as Findings
  return { file: join(dir, 'dashboard.ts'), findings }
}

describe('a wrong name or shape is a type error at its line', () => {
  const cases = [
    ['an unknown source', "source: 'queue',", "source: 'queu',", "'queu'"],
    [
      'a widget on a shape it does not draw',
      "type: 'machines',\n              source: 'machines',",
      "type: 'machines',\n              source: 'jobs',",
      "source: 'jobs',",
    ],
    ['a span of 13', 'span: 12,', 'span: 13,', 'span: 13,'],
    [
      'an unknown setting of a source',
      "type: 'uptime-kuma',",
      "type: 'uptime-kuma',\n      pgae: 'home',",
      'pgae',
    ],
    [
      'an unknown setting of a widget',
      "type: 'machines',",
      "type: 'machines',\n              colour: 'red',",
      'colour',
    ],
  ] as const

  for (const [name, from, to, mark] of cases) {
    test(name, async () => {
      const source = changed(from, to)
      const at = mark === "'queu'" ? "source: 'queu'" : mark
      const { file, findings } = await refused(source)
      expect(findings).toHaveLength(1)
      expect(findings[0]).toMatchObject({ file, line: lineOf(source, at) })
      expect(findings[0]?.hint).toBeTruthy()
    })
  }

  test('a file that does not parse, at its line', async () => {
    const source = changed("use: 'monitor',", "use: 'monitor'")
    const { file, findings } = await refused(source)
    expect(findings[0]).toMatchObject({ file })
    expect(findings[0]?.line).toBeGreaterThan(1)
  })

  test('a file that does not parse and is not type-checked', async () => {
    const { findings } = await refused('// @ts-nocheck\nexport default {\n')
    expect(findings.length).toBeGreaterThan(0)
  })

  test('an import beside the config module', async () => {
    const source = `import { x } from './helpers.ts'\n${SEED}`
    const { findings } = await refused(source)
    expect(findings[0]).toMatchObject({ line: 1 })
    expect(findings[0]?.message).toContain('./helpers.ts')
  })

  test('what only the check sees names the line it would have written', async () => {
    const { file, findings } = await refused(changed("id: 'news',", "id: 'uptime',"))
    expect(findings[0]).toMatchObject({ file })
    expect(findings[0]?.message).toContain('doubled section id: uptime (at - id: uptime)')
  })

  test('a file that exports no page', async () => {
    const { findings } = await refused('export default 1\n')
    expect(findings[0]?.message).toContain('no page')
  })
})

describe('build', () => {
  test('writes the sample page as its YAML has it, with its origin in the first line', async () => {
    const { run, read } = await page(SEED)
    expect((await run('build')).code).toBe(0)
    const text = await read('dashboard.yaml')
    expect(text.split('\n')[0]).toContain('dashboard.ts')
    expect(parse(text)).toEqual(parse(example('dashboard.yaml')))
  })

  test('apply refuses the built file and names dashboard.ts', async () => {
    const { run, read, write, dir } = await page(SEED)
    await run('build')
    const before = await read('dashboard.yaml')
    const { rev } = JSON.parse((await run('check', '--format', 'json')).stdout) as { rev: string }
    await write('patch.json', '[{"op":"remove","kind":"widget","id":"uptime"}]')
    const result = await run('apply', join(dir, 'patch.json'), '--rev', rev)
    expect(result.code).toBe(2)
    expect(result.stderr).toContain(join(dir, 'dashboard.ts'))
    expect(await read('dashboard.yaml')).toBe(before)
  })

  test('undo after two builds brings back both files', async () => {
    const { run, read, write, dir } = await page(SEED)
    await run('build')
    const first = await read('dashboard.yaml')
    const second = changed('span: 8,', 'span: 6,')
    await write('dashboard.ts', second)
    await run('build')
    await write('dashboard.ts', `${second}// not built yet\n`)
    expect((await run('undo')).code).toBe(0)
    expect(await read('dashboard.yaml')).toBe(first)
    expect(await read('dashboard.ts')).toBe(SEED)
    expect(await read('dashboard.ts.replaced')).toBe(`${second}// not built yet\n`)
    expect(await exists(join(dir, 'dashboard.yaml.replaced'))).toBe(false)
  })

  test('a build that changes only dashboard.ts keeps it with the version', async () => {
    const { run, read, write } = await page(SEED)
    await run('build')
    await write('dashboard.ts', `${SEED}// a note\n`)
    await run('build')
    await write('dashboard.ts', changed('span: 8,', 'span: 6,'))
    await run('build')
    await run('undo')
    expect(await read('dashboard.ts')).toBe(`${SEED}// a note\n`)
  })

  test('the first build over a page in YAML can be taken back', async () => {
    const yaml = example('dashboard.yaml')
    const { run, read } = await page(changed('span: 8,', 'span: 6,'), { 'dashboard.yaml': yaml })
    await run('build')
    expect((await run('undo')).code).toBe(0)
    expect(await read('dashboard.yaml')).toBe(yaml)
    expect(await read('dashboard.ts')).toContain('span: 6,')
  })
})

test('the types ask for a connection where the server does', () => {
  for (const { type, connection, shapes } of sourcesOf({ commands: false })) {
    const spec = sourceSpecs[type as keyof typeof sourceSpecs]
    let needed = 'none'
    if (connection !== undefined) needed = connection.optional ? 'optional' : 'required'
    expect<unknown[]>([type, spec?.connection, spec?.shapes]).toEqual([type, needed, shapes])
  }
})
