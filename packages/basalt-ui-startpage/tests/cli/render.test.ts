import { afterAll, describe, expect, test } from 'bun:test'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { composeSnapshot } from '../../src/cli/render.ts'
import { seedPage } from '../../src/core/index.ts'
import type { Dashboard } from '../../src/core/index.ts'
import { folder, removeFolders, startpage } from './bin.ts'

afterAll(removeFolders)

const PAGE = `apiVersion: startpage/v1
sources:
  notes: { type: file, path: /nowhere/notes.json, shape: list, map: items }
pages:
  - id: home
    sections:
      - id: main
        span: 12
        widgets:
          - { id: notes, type: list, source: notes }
`

const TYPED = `import { defineDashboard } from 'basalt-ui-startpage/config'
export default defineDashboard({
  sources: {},
  pages: [{ id: 'home', sections: [{ id: 'main', span: 12, widgets: [{ id: 'clock', type: 'clock' }] }] }],
})
`

async function setup(files: Record<string, string> = { 'dashboard.yaml': PAGE }) {
  const dir = await folder(files)
  const client = await folder({ 'index.html': '<div id="root"></div>' })
  const work = await folder()
  const env = {
    STARTPAGE_DIR: dir,
    STARTPAGE_STATE_DIR: await folder(),
    STARTPAGE_CLIENT: client,
    // Nothing listens there, so no test reads a server of this machine.
    PORT: '1',
    STARTPAGE_CHROME: join(work, 'no-chrome'),
  }
  const input = async (name: string, value: unknown) => {
    const path = join(work, name)
    await writeFile(path, JSON.stringify(value))
    return path
  }
  return { dir, env, input }
}

describe('render', () => {
  test('without Chrome the error names what to install, and nothing is written', async () => {
    const { dir, env } = await setup()
    const { code, stderr } = await startpage(['render'], env)
    expect(code).toBe(3)
    const { error } = JSON.parse(stderr) as { error: Record<string, string> }
    expect(error['kind']).toBe('chrome')
    expect(error['hint']).toContain('install Google Chrome')
    expect(error['fix']).toBe('bunx playwright-core install chrome')
    expect(await readdir(dir)).toEqual(['dashboard.yaml'])
    expect(await readFile(join(dir, 'dashboard.yaml'), 'utf8')).toBe(PAGE)
  })

  test('a patch with a problem is refused before anything is drawn', async () => {
    const { env, input } = await setup()
    const patch = await input('patch.json', [
      { op: 'set', kind: 'section', id: 'main', value: { span: 13 } },
    ])
    const { code, stdout } = await startpage(['render', '--patch', patch], env)
    expect(code).toBe(1)
    expect(stdout).toContain('nothing was drawn')
  })

  test('a dashboard.ts that is the page is checked unbuilt, and takes no patch', async () => {
    const { dir, env, input } = await setup({ 'dashboard.ts': TYPED })
    const patch = await input('patch.json', [{ op: 'remove', kind: 'widget', id: 'clock' }])
    const refused = await startpage(['render', '--patch', patch], env)
    expect([refused.code, refused.stderr]).toEqual([2, expect.stringContaining('"kind":"built"')])
    // Built in memory: it gets as far as the browser, and no dashboard.yaml appears.
    const drawn = await startpage(['render'], env)
    expect(drawn.stderr).toContain('"kind":"chrome"')
    expect(await readdir(dir)).toEqual(['dashboard.ts'])
  })

  test('wrong fixtures say where', async () => {
    const { env, input } = await setup()
    const wrong = await input('data.json', { notes: [{ id: 'a' }] })
    const { code, stderr } = await startpage(['render', '--fixtures', wrong], env)
    expect([code, stderr]).toEqual([2, expect.stringContaining('at notes.0.label')])
    const stray = await input('other.json', { gone: [] })
    const other = await startpage(['render', '--fixtures', stray], env)
    expect(other.stderr).toContain('there is no source gone')
  })

  test('a state that cannot be read is an error, not a page without data', async () => {
    const { env } = await setup()
    await writeFile(join(env.STARTPAGE_STATE_DIR, 'state.json'), '{"version":1,"sou')
    const { code, stderr } = await startpage(['render'], env)
    expect([code, stderr]).toEqual([3, expect.stringContaining('is not a state the server wrote')])
  })

  test('an unknown screen or page folder is wrong usage', async () => {
    const { dir, env } = await setup()
    expect((await startpage(['render', '--screens', 'watch'], env)).code).toBe(2)
    expect((await startpage(['render', '--out', join(dir, 'pictures')], env)).code).toBe(2)
  })
})

describe('the data of the pictures', () => {
  const now = new Date('2026-01-01T12:00:00Z')
  const dashboard = seedPage(now).dashboard
  const apps = [{ id: 'a', label: 'A', state: 'ok' }]
  const compose = (next: Dashboard, at: string) =>
    composeSnapshot({
      dashboard: next,
      current: dashboard,
      rev: 'r',
      last: { apps: { data: apps, at, error: null } },
      fixtures: undefined,
      now,
    })

  test('the last data stays, ages, and is named where the source changed', () => {
    const fresh = compose(dashboard, now.toISOString())
    expect([fresh.origins['apps'], fresh.snapshot.sources['apps']?.state]).toEqual([
      'live',
      'fresh',
    ])
    expect([fresh.origins['news'], fresh.snapshot.sources['news']?.state]).toEqual([
      'none',
      'loading',
    ])
    const changed = {
      ...dashboard,
      sources: { ...dashboard.sources, apps: { ...dashboard.sources['apps']!, groups: ['x'] } },
    }
    const old = compose(changed, '2025-12-01T00:00:00Z')
    expect([old.origins['apps'], old.snapshot.sources['apps']?.state]).toEqual([
      'before-the-change',
      'stale',
    ])
  })
})
