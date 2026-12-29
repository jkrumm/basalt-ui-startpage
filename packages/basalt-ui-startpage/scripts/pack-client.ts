/** Before the package is packed: the built client goes into it, for `startpage render`. */
import { cp, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dir, '../../..')
const out = resolve(import.meta.dir, '../client')

const built = Bun.spawnSync([process.execPath, 'run', 'build'], {
  cwd: join(root, 'apps/web'),
  stdout: 'inherit',
  stderr: 'inherit',
})
if (built.exitCode !== 0) throw new Error('the client did not build')
await rm(out, { recursive: true, force: true })
await cp(join(root, 'apps/web/dist'), out, {
  recursive: true,
  filter: (source) => !source.endsWith('.map'),
})
