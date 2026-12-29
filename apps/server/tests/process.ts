/** The server started as `bun src/main.ts` on folders of its own, for the tests that need the whole program. */
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const MAIN = join(import.meta.dir, '../src/main.ts')

/** With `folder` false nothing names a folder: the server looks under a home that has none. */
export async function startServer({
  folder: named = true,
  env = {},
}: { folder?: boolean; env?: Record<string, string> } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'startpage-run-'))
  const folder = named ? join(root, 'config') : join(root, '.config', 'basalt-startpage')
  if (named) await mkdir(folder)
  const child = Bun.spawn([process.execPath, MAIN], {
    cwd: root,
    env: {
      PATH: process.env['PATH'],
      HOME: root,
      PORT: '0',
      STARTPAGE_STATE_DIR: join(root, 'state'),
      ...(named && { STARTPAGE_DIR: folder }),
      ...env,
    },
    stdout: 'pipe',
    stderr: 'inherit',
  })
  const stop = async () => {
    child.kill()
    await child.exited
    await rm(root, { recursive: true, force: true })
  }
  const output = child.stdout.getReader()
  const decoder = new TextDecoder()
  let said = ''
  for (;;) {
    const url = /listening on (http:\/\/[^\s"]+)/.exec(said)?.[1]
    if (url !== undefined) {
      // Read on, so a full pipe never holds the server.
      void (async () => {
        while (!(await output.read()).done);
      })()
      return { url, folder, state: join(root, 'state'), stop }
    }
    const { value, done } = await output.read()
    if (done) {
      await stop()
      throw new Error(`the server ended before it listened:\n${said}`)
    }
    said += decoder.decode(value)
  }
}

/** One source over HTTP in one section, written the way an editor saves: a new file renamed over the old. */
export async function writeDashboard(folder: string, origin: string, title: string): Promise<void> {
  await mkdir(folder, { recursive: true })
  await writeFile(
    join(folder, 'connections.yaml'),
    `apiVersion: startpage/v1
connections:
  queue: { type: http, url: ${origin} }
`,
  )
  const temporary = join(folder, 'dashboard.tmp')
  await writeFile(
    temporary,
    `apiVersion: startpage/v1
sources:
  jobs: { type: http, use: queue, every: 1s, shape: list, map: 'jobs[].{id: id, label: title, value: state}' }
pages:
  - id: home
    sections:
      - id: work
        title: ${title}
        span: 12
        widgets: [{ id: jobs, type: list, source: jobs }]
`,
  )
  await rename(temporary, join(folder, 'dashboard.yaml'))
}
