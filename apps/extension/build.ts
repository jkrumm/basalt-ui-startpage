/**
 * The extension as a folder to load unpacked (`dist/unpacked`) and the same folder zipped. It is the web client built
 * with the setup page beside it, so no code of it is loaded from anywhere.
 *
 * `VITE_STARTPAGE_SERVER` (an address) and `VITE_STARTPAGE_PAGE` (a page's id) fill the folder in for one server: it
 * holds that host's permission from the start and a new tab opens the page with nothing to type.
 */
import { cp, rename, rm } from 'node:fs/promises'
import manifest from './manifest.json' with { type: 'json' }
import { join, resolve } from 'node:path'

const web = resolve(import.meta.dir, '../web')
const out = resolve(import.meta.dir, 'dist')
const unpacked = join(out, 'unpacked')

// Read by the client's build and here, so both name the same origin.
const address = process.env['VITE_STARTPAGE_SERVER']
const server = address ? new URL(address) : undefined
if (server) {
  if (!['http:', 'https:'].includes(server.protocol)) {
    throw new Error('VITE_STARTPAGE_SERVER: must be an http or https address')
  }
  process.env['VITE_STARTPAGE_SERVER'] = server.origin
}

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
const { optional_host_permissions: optional, ...asked } = manifest
await Bun.write(
  join(unpacked, 'manifest.json'),
  JSON.stringify(
    // A match pattern names a host and no port.
    server
      ? {
          ...asked,
          optional_host_permissions: optional,
          host_permissions: [`${server.protocol}//${server.hostname}/*`],
        }
      : manifest,
    null,
    2,
  ),
)
await run(['zip', '-qr', '-X', join(out, 'startpage-extension.zip'), '.'], unpacked)
console.log(`extension: ${unpacked} and ${join(out, 'startpage-extension.zip')}`)
