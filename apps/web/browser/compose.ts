/**
 * The image through compose.yaml, as docs/install.md starts it (`make image`, and image.yml in CI): an empty folder, the
 * token, a second start on the same state, a folder with a page, and the page in a real Chrome. Prints the compressed
 * size and the idle memory. Needs Docker, and a Chrome unless SMOKE_BROWSER=off. Uses its own project and port.
 */
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { until } from './until.ts'

const PROJECT = 'startpage-smoke'
const IMAGE = `${PROJECT}-startpage`
const PORT = 17750
const ROOT = join(import.meta.dir, '../../..')
const url = `http://localhost:${PORT}`
const token = crypto.randomUUID().replaceAll('-', '')
const folder = await mkdtemp(join(tmpdir(), 'startpage-config-'))
// The container's user is not the one who made the folder.
await chmod(folder, 0o755)
const env = {
  ...process.env,
  STARTPAGE_TOKEN: token,
  STARTPAGE_PORT: String(PORT),
  STARTPAGE_CONFIG: folder,
}

async function run(command: string[]): Promise<string> {
  const child = Bun.spawn(command, { cwd: ROOT, env, stdout: 'pipe', stderr: 'inherit' })
  const output = await new Response(child.stdout).text()
  if ((await child.exited) !== 0) throw new Error(`failed: ${command.join(' ')}\n${output}`)
  return output.trim()
}

const compose = (...args: string[]) => run(['docker', 'compose', '-p', PROJECT, ...args])
/** Until the image's own health check passes. */
const up = () => compose('up', '--detach', '--wait', '--wait-timeout', '90')

function check(holds: boolean, what: string): void {
  if (!holds) throw new Error(`not true: ${what}`)
  console.log(`ok: ${what}`)
}

type Snapshot = {
  problems: unknown[]
  pages: { sections: { title?: string }[] }[]
  sources: Record<string, unknown>
}

async function snapshot(): Promise<Snapshot> {
  const response = await fetch(`${url}/api/snapshot`, {
    headers: { authorization: `Bearer ${token}` },
  })
  if (!response.ok) throw new Error(`/api/snapshot answered ${response.status}`)
  return (await response.json()) as Snapshot
}

const titlesOf = ({ pages }: Snapshot) =>
  pages.flatMap((page) => page.sections.flatMap((section) => section.title ?? []))

/** Asks again until it holds, for up to ten seconds. */
async function eventually(holds: () => Promise<boolean>, what: string): Promise<void> {
  const end = Date.now() + 10_000
  while (!(await holds())) {
    if (Date.now() > end) throw new Error(`never true: ${what}`)
    await Bun.sleep(250)
  }
  console.log(`ok: ${what}`)
}

try {
  await compose('down', '--volumes')
  await compose('build')
  await up()
  check((await fetch(`${url}/health`)).ok, '/health answers without the token')
  check((await fetch(`${url}/api/snapshot`)).status === 401, '/api/snapshot needs the token')
  const first = await snapshot()
  check(titlesOf(first).length > 0, 'an empty folder shows the sample page')
  check((await compose('exec', '-T', 'startpage', 'id', '-u')) !== '0', 'it does not run as root')
  // A name the set does not have is answered with a letter, so this asks for the drawing itself.
  const icon = await fetch(`${url}/api/icons/book-open`, {
    headers: { authorization: `Bearer ${token}` },
  })
  check((await icon.text()).includes('lucide'), 'the icon set is in the image')

  if (process.env['SMOKE_BROWSER'] !== 'off') {
    await using view = new Bun.WebView({ backend: 'chrome', width: 1800, height: 1200 })
    await view.navigate(`${url}/?token=${token}`)
    // A section says its title as its name; the links draw no title of their own.
    const named = JSON.stringify(`#root section[aria-label="${titlesOf(first)[0]}"]`)
    await until(view, `document.querySelector(${named}) !== null`)
    check(
      !(await view.evaluate<string>('location.href')).includes(token),
      'the page loads with the token',
    )
    const shot = process.env['SHOT_DIR']
    if (shot !== undefined) await Bun.write(`${shot}/compose.png`, await view.screenshot())
  }

  await Bun.sleep(5000)
  const memory = await run([
    'docker',
    'stats',
    '--no-stream',
    '--format',
    '{{.MemUsage}}',
    `${PROJECT}-startpage-1`,
  ])
  const bytes = Number(await run(['sh', '-c', `docker save ${IMAGE} | gzip -c | wc -c`]))
  const report = `compressed image ${(bytes / 1e6).toFixed(1)} MB, idle memory ${memory.split(' /')[0]}`
  console.log(report)
  const summary = process.env['GITHUB_STEP_SUMMARY']
  if (summary !== undefined) await Bun.write(summary, `${report} (${process.arch})\n`)

  // The same state: a second start with no files changed.
  await compose('down')
  await up()
  check((await snapshot()).problems.length === 0, 'it starts again on the same state')

  // A page of the mounted folder, with a source that reads a file of it.
  const data = join(folder, 'data.json')
  await writeFile(data, '{ "items": [{ "id": "a", "title": "Kept across a restart" }] }', {
    mode: 0o644,
  })
  await writeFile(
    join(folder, 'dashboard.yaml'),
    `apiVersion: startpage/v1
sources:
  kept: { type: file, path: /config/data.json, shape: list, map: 'items[].{id: id, label: title}' }
pages:
  - id: home
    sections:
      - { id: mine, title: Mine, span: 12, widgets: [{ id: kept, type: list, source: kept }] }
`,
    { mode: 0o644 },
  )
  const kept = async () => JSON.stringify((await snapshot()).sources['kept'] ?? {})
  await eventually(
    async () => (await kept()).includes('Kept across a restart'),
    'the page of the mounted folder is served',
  )
  await eventually(
    async () =>
      (
        await compose('exec', '-T', 'startpage', 'sh', '-c', 'cat /state/state.json || true')
      ).includes('Kept across a restart'),
    'the state is written',
  )
  // With the file gone, only the saved state still holds its value.
  await compose('down')
  await rm(data)
  await up()
  await eventually(
    async () => (await kept()).includes('Kept across a restart'),
    'the saved state is read back',
  )
} catch (error) {
  console.error(await compose('logs', '--no-color').catch(() => 'no logs'))
  throw error
} finally {
  await compose('down', '--volumes')
  await rm(folder, { recursive: true, force: true })
}
