/**
 * The self-hosted icon sets behind `/api/icons/:name`, of the server and of `startpage render`: the files of the
 * installed packages, kept in memory once read. A plain name is lucide, `si-<slug>` a product mark of simple-icons. A
 * name its set does not have is answered with its first letter, so the browser always gets a picture and never asks
 * anyone else for one.
 */
import { dirname, join } from 'node:path'

const packageDir = (name: string) =>
  dirname(Bun.resolveSync(`${name}/package.json`, import.meta.dir))
const LUCIDE = join(packageDir('lucide-static'), 'icons')
const SIMPLE = join(packageDir('simple-icons'), 'icons')
const MARK = 'si-'
/** The names `iconSchema` allows, so no name is a path. */
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/

/** The file of a name in its set, there or not. */
export function iconFile(name: string): string {
  return name.startsWith(MARK)
    ? join(SIMPLE, `${name.slice(MARK.length)}.svg`)
    : join(LUCIDE, `${name}.svg`)
}

export function createIcons() {
  // Only files that exist: the sets are finite, a made up name is answered and forgotten.
  const held = new Map<string, string>()

  return async (name: string): Promise<string | undefined> => {
    if (!NAME.test(name)) return undefined
    const known = held.get(name)
    if (known !== undefined) return known
    const file = Bun.file(iconFile(name))
    if (!(await file.exists())) return letterIcon(name)
    const svg = await file.text()
    held.set(name, svg)
    return svg
  }
}

function letterIcon(name: string): string {
  const slug = name.startsWith(MARK) ? name.slice(MARK.length) : name
  const letter = slug.slice(0, 1).toUpperCase()
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text x="12" y="12" dy=".35em" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="600" fill="currentColor">${letter}</text></svg>`
}
