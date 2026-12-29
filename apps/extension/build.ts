/**
 * The extension as a folder to load unpacked (`dist/unpacked`) and the same folder zipped. It is the web client built
 * with the setup page beside it, so no code of it is loaded from anywhere.
 */
import { cp, rename, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const web = resolve(import.meta.dir, '../web')
const out = resolve(import.meta.dir, 'dist')
const unpacked = join(out, 'unpacked')

async function run(command: string[], cwd: string): Promise<void> {
  const code = await Bun.spawn(command, { cwd, stdout: 'inherit', stderr: 'inherit' }).exited
  if (code !== 0) throw new Error(`${command.join(' ')}: exit ${code}`)
}

await run(['bun', 'x', '--no-install', 'vite', 'build', '-c', 'vite.extension.config.ts'], web)
await rm(out, { recursive: true, force: true })
await cp(join(web, 'dist-extension'), unpacked, { recursive: true })
await rename(join(unpacked, 'index.html'), join(unpacked, 'newtab.html'))
// The server's page keeps its files with a worker; an extension has them at hand.
await rm(join(unpacked, 'sw.js'))
await cp(join(import.meta.dir, 'manifest.json'), join(unpacked, 'manifest.json'))
await run(['zip', '-qr', '-X', join(out, 'startpage-extension.zip'), '.'], unpacked)
console.log(`extension: ${unpacked} and ${join(out, 'startpage-extension.zip')}`)
