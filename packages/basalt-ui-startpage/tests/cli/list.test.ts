import { afterAll, expect, test } from 'bun:test'
import { SHAPES, dataSchemas, widgets } from '../../src/core/index.ts'
import type { Shape } from '../../src/core/index.ts'
import { sources } from '../../src/node/index.ts'
import { folder, removeFolders, startpage } from './bin.ts'

afterAll(removeFolders)

interface Entry {
  type: string
  files: Record<string, string>
}

async function listed<T>(kind: string): Promise<T[]> {
  const { code, stdout } = await startpage(['list', kind, '--format', 'json'])
  expect(code).toBe(0)
  return (JSON.parse(stdout) as Record<string, T[]>)[kind] ?? []
}

test.each([
  ['widgets', widgets],
  ['sources', sources],
])('list %s has an example per type, and every printed example passes check', async (kind, all) => {
  const entries = await listed<Entry>(kind)
  expect(entries.map(({ type }) => type)).toEqual(all.map(({ type }) => type))
  const plain = (await startpage(['list', kind])).stdout
  for (const { type, files } of entries) {
    for (const text of Object.values(files)) expect(plain).toContain(text)
    const env = { STARTPAGE_DIR: await folder(files) }
    const { code, stdout } = await startpage(['check', '--format', 'json'], env)
    expect([type, code, (JSON.parse(stdout) as { findings: unknown[] }).findings]).toEqual([
      type,
      0,
      [],
    ])
  }
})

test('list shapes shows an item of each shape that the shape takes', async () => {
  const entries = await listed<{ shape: Shape; example: unknown }>('shapes')
  expect(entries.map(({ shape }) => shape)).toEqual([...SHAPES])
  for (const { shape, example } of entries) {
    expect(dataSchemas[shape].safeParse([example]).success).toBe(true)
  }
})

test('schema prints both files, or one', async () => {
  const both = JSON.parse((await startpage(['schema'])).stdout) as { anyOf: { title: string }[] }
  expect(both.anyOf.map(({ title }) => title)).toEqual(['dashboard.yaml', 'connections.yaml'])
  const one = await startpage(['schema', 'connections', '--format', 'json'])
  expect((JSON.parse(one.stdout) as { title: string }).title).toBe('connections.yaml')
})
