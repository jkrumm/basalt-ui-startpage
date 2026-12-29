/**
 * `startpage render` over the built client in an installed Chrome (`make browser`): a patch that adds a widget gives
 * one picture per screen, and dashboard.yaml is left as it was.
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const BIN = resolve(import.meta.dir, '../../../packages/basalt-ui-startpage/src/cli/main.ts')
const PAGE = `apiVersion: startpage/v1
sources: {}
pages:
  - id: home
    sections:
      - id: main
        span: 12
        widgets:
          - { id: clock, type: clock }
`

const root = await mkdtemp(join(tmpdir(), 'startpage-render-check-'))
const folder = join(root, 'config')
// SHOT_DIR keeps the pictures.
const out = process.env['SHOT_DIR'] ?? join(root, 'pictures')
try {
  await mkdir(folder)
  await writeFile(join(folder, 'dashboard.yaml'), PAGE)
  const patch = join(root, 'patch.json')
  await writeFile(
    patch,
    JSON.stringify([
      {
        op: 'add',
        kind: 'source',
        id: 'notes',
        value: { type: 'file', path: '/nowhere.json', shape: 'list', map: 'items' },
      },
      {
        op: 'add',
        kind: 'widget',
        in: 'main',
        value: { id: 'notes', type: 'list', source: 'notes' },
      },
    ]),
  )
  const fixtures = join(root, 'data.json')
  await writeFile(fixtures, JSON.stringify({ notes: [{ id: 'a', label: 'A note from fixtures' }] }))

  const child = Bun.spawn(
    [BIN, 'render', '--patch', patch, '--fixtures', fixtures, '--out', out, '--format', 'json'],
    {
      env: {
        PATH: process.env['PATH'],
        HOME: root,
        STARTPAGE_DIR: folder,
        STARTPAGE_STATE_DIR: join(root, 'state'),
      },
      stdout: 'pipe',
      stderr: 'inherit',
    },
  )
  const [said, code] = await Promise.all([new Response(child.stdout).text(), child.exited])
  assert.equal(code, 0, said)
  const { pictures } = JSON.parse(said) as {
    pictures: { screen: string; width: number; file: string }[]
  }
  assert.deepEqual(
    pictures.map((picture) => picture.screen),
    ['phone', 'tablet', 'desk', 'wide'],
  )
  for (const { file, width } of pictures) {
    const png = new DataView(await Bun.file(file).arrayBuffer())
    assert.equal(png.getUint32(16), width, file)
  }
  assert.equal(await readFile(join(folder, 'dashboard.yaml'), 'utf8'), PAGE)
  console.log('render: four pictures, dashboard.yaml unchanged')
} finally {
  await rm(root, { recursive: true, force: true })
}
