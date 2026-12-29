/**
 * The gate on the first load: the gzip bytes of every script `index.html` loads before the first
 * live value (docs/concept.md, Painting). Run by `bun run build`; over the bar fails the build.
 */
import { resolve } from 'node:path'
import { firstLoad } from './closure.ts'

export const FIRST_LOAD_MAX = 130_000

const { files, bytes } = await firstLoad(resolve(import.meta.dir, '../dist'))
const said = `first load: ${bytes} bytes of gzip JavaScript in ${files.length} files, bar ${FIRST_LOAD_MAX}`
if (bytes > FIRST_LOAD_MAX) {
  console.error(`${said}: OVER\n${files.join('\n')}`)
  process.exit(1)
}
console.log(said)
