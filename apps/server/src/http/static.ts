/**
 * The built client, one route per file it has when the server starts, so no address reaches any other file.
 * `index.html` and `sw.js` name the rest of a build and are never cached; a file under `assets/` has its content in
 * its name and never changes; the others are asked for again.
 */
import { Elysia } from 'elysia'
import { readdir } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

export type ClientFile = {
  /** The address it is served at. */
  readonly path: string
  readonly file: string
  readonly cache: string
}

const NEVER = ['index.html', 'sw.js']

function cacheOf(name: string): string {
  if (NEVER.includes(name)) return 'no-store'
  return name.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
}

/** The files of a build; undefined where there is none. */
export async function readClient(dist: string): Promise<ClientFile[] | undefined> {
  let entries
  try {
    entries = await readdir(dist, { recursive: true, withFileTypes: true })
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined
    throw error
  }
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = join(entry.parentPath, entry.name)
      const name = relative(dist, file).split(sep).join('/')
      return { path: `/${name}`, file, cache: cacheOf(name) }
    })
  const index = files.find(({ path }) => path === '/index.html')
  return index === undefined ? undefined : [...files, { ...index, path: '/' }]
}

export function staticRoutes(files: readonly ClientFile[]) {
  const app = new Elysia()
  for (const { path, file, cache } of files) {
    app.get(path, () => new Response(Bun.file(file), { headers: { 'cache-control': cache } }))
  }
  return app
}
