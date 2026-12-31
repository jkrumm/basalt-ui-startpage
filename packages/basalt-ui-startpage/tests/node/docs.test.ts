/** Every page written in the README, the docs and the recipes passes check, and each recipe's map fills its shape. */
import { afterAll, describe, expect, test } from 'bun:test'
import { readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parse } from 'yaml'
import { widgets } from '../../src/core/index.ts'
import type { ItemState, Shape } from '../../src/core/index.ts'
import { sources } from '../../src/node/sources/index.ts'
import { mapAnswer } from '../../src/node/sources/map.ts'
import { folder, removeFolders, startpage } from '../cli/bin.ts'

const ROOT = resolve(import.meta.dir, '../../../..')
const RECIPES = join(ROOT, 'docs/recipes')
const read = (file: string) => Bun.file(join(ROOT, file)).text()

afterAll(removeFolders)

/** What a page needs beside it: the two files, or the typed way to write one of them. */
interface Page {
  readonly name: string
  readonly files: Record<string, string>
}

const PROSE = ['README.md', 'docs/install.md', 'docs/configuration.md', 'docs/agents.md']

/** The blocks of a text in file order. A YAML block is a whole file; a connections block serves the pages after it. */
async function pagesOf(file: string): Promise<Page[]> {
  const pages: Page[] = []
  let connections: string | undefined
  const fences = (await read(file)).matchAll(/^ *```(yaml|yml|ts)\n([\s\S]*?)^ *```$/gm)
  for (const [index, [, language, body = '']] of [...fences].entries()) {
    const name = `${file}, block ${index + 1}`
    const beside: Page['files'] =
      connections === undefined ? {} : { 'connections.yaml': connections }
    if (language === 'ts') {
      pages.push({ name, files: { ...beside, 'dashboard.ts': body } })
      continue
    }
    const parsed = parse(body) as Record<string, unknown>
    if ('connections' in parsed) connections = body
    else {
      expect(parsed, `${name} is a whole dashboard.yaml or connections.yaml`).toHaveProperty(
        'pages',
      )
      pages.push({ name, files: { ...beside, 'dashboard.yaml': body } })
    }
  }
  return pages
}

const recipes = (await readdir(RECIPES)).filter(
  (file) => file.endsWith('.yaml') && !file.endsWith('.connections.yaml'),
)

async function recipePage(file: string): Promise<Page> {
  const beside = Bun.file(join(RECIPES, file.replace('.yaml', '.connections.yaml')))
  return {
    name: file,
    files: {
      'dashboard.yaml': await Bun.file(join(RECIPES, file)).text(),
      ...((await beside.exists()) && { 'connections.yaml': await beside.text() }),
    },
  }
}

const written = (await Promise.all(PROSE.map(pagesOf))).flat()
const pages = [...written, ...(await Promise.all(recipes.map(recipePage)))]

test('the README and a dozen recipes are there to check', () => {
  expect(written.some(({ name }) => name.startsWith('README.md'))).toBe(true)
  expect(recipes.length).toBeGreaterThanOrEqual(12)
})

test.each(pages)('$name passes startpage check', async ({ files }) => {
  const env = { STARTPAGE_DIR: await folder(files), STARTPAGE_STATE_DIR: await folder() }
  const verb = 'dashboard.ts' in files ? 'build' : 'check'
  const { code, stdout, stderr } = await startpage([verb], env)
  expect(code, `${stdout}${stderr}`).toBe(0)
})

test('the TypeScript page of configuration.md is the YAML one beside it', async () => {
  const [yaml, typed] = (await pagesOf('docs/configuration.md')).map(({ files }) => files)
  const env = { STARTPAGE_DIR: await folder(typed), STARTPAGE_STATE_DIR: await folder() }
  expect((await startpage(['build'], env)).code).toBe(0)
  const built = await Bun.file(join(env.STARTPAGE_DIR, 'dashboard.yaml')).text()
  expect(parse(built)).toEqual(parse(yaml?.['dashboard.yaml'] ?? ''))
})

test('configuration.md names every source type, widget type and setting', async () => {
  const text = await read('docs/configuration.md')
  const named = [
    ...sources.flatMap(({ type, settings }) => [type, ...Object.keys(settings.shape)]),
    ...widgets.flatMap(({ type, options }) => [type, ...Object.keys(options.shape)]),
  ]
  expect(named.filter((name) => !text.includes(`\`${name}\``))).toEqual([])
})

/** Invented answers, as each service words them. */
const ANSWERS: Record<string, unknown> = {
  'beszel.yaml': {
    items: [
      { id: 'a', name: 'alder', status: 'up', info: { cpu: 12.5, mp: 40, dp: 61 } },
      { id: 'b', name: 'birch', status: 'pending', info: {} },
    ],
  },
  'docker.yaml': [
    { Names: ['/wiki'], State: 'running', Status: 'Up 2 hours (healthy)' },
    { Names: ['/mail'], State: 'running', Status: 'Up 2 hours (unhealthy)' },
    { Names: ['/old'], State: 'exited', Status: 'Exited (0) 3 days ago' },
  ],
  'github.yaml': {
    items: [
      {
        id: 7,
        title: 'Fix a typo',
        user: { login: 'someone' },
        number: 12,
        html_url: 'https://git.example.com/pull/12',
        updated_at: '2030-01-01T00:00:00Z',
      },
    ],
  },
  'markets.yaml': [
    {
      id: 'bitcoin',
      name: 'Bitcoin',
      current_price: 61250,
      price_change_percentage_24h_in_currency: 1.2,
      price_change_percentage_7d_in_currency: null,
    },
  ],
}

const states: Record<string, ItemState[]> = {
  'beszel.yaml': ['ok', 'unknown'],
  'docker.yaml': ['ok', 'warn', 'down'],
}

describe('a mapped recipe fills its shape', () => {
  const mapped = recipes.flatMap((file) => (file in ANSWERS ? [file] : []))

  test('each recipe with a map has an answer here', async () => {
    const withMap: string[] = []
    for (const file of recipes) {
      if ((await read(`docs/recipes/${file}`)).includes(' map:')) withMap.push(file)
    }
    expect(mapped.toSorted()).toEqual(withMap.toSorted())
  })

  test.each(mapped)('%s', async (file) => {
    const page = parse(await read(`docs/recipes/${file}`)) as {
      sources: Record<string, { shape: Shape; map: string }>
    }
    for (const { map, shape } of Object.values(page.sources)) {
      const items = mapAnswer(ANSWERS[file], map, shape)
      expect(items.length).toBeGreaterThan(0)
      const expected = states[file]
      if (expected) expect(items.map((item) => 'state' in item && item.state)).toEqual(expected)
    }
  })
})
