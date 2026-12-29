/** The bin of the manifest, run as a program with no input, on a folder of its own. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import manifest from '../../package.json' with { type: 'json' }

const BIN = resolve(import.meta.dir, '../..', manifest.bin.startpage)

export async function startpage(args: string[], env: Record<string, string> = {}) {
  const child = Bun.spawn([BIN, ...args], {
    env: { PATH: process.env['PATH'] ?? '', ...env },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { code, stdout, stderr }
}

const folders: string[] = []

export async function folder(files: Record<string, string> = {}): Promise<string> {
  const made = await mkdtemp(join(tmpdir(), 'startpage-cli-'))
  folders.push(made)
  await Promise.all(Object.entries(files).map(([name, text]) => writeFile(join(made, name), text)))
  return made
}

export async function removeFolders(): Promise<void> {
  await Promise.all(folders.splice(0).map((made) => rm(made, { recursive: true, force: true })))
}
