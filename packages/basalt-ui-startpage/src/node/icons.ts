/**
 * The self-hosted icon set behind `/api/icons/:name`, of the server and of `startpage render`: the lucide files of the installed package, kept in memory once
 * read. A name the set does not have is answered with its first letter, so the browser always gets a picture and never
 * asks anyone else for one.
 */
import { join } from 'node:path'

const ICONS = join(Bun.resolveSync('lucide-static/package.json', import.meta.dir), '../icons')
/** The names `iconSchema` allows, so no name is a path. */
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/

export function createIcons(folder: string = ICONS) {
  // Only files that exist: the set is finite, a made up name is answered and forgotten.
  const held = new Map<string, string>()

  return async (name: string): Promise<string | undefined> => {
    if (!NAME.test(name)) return undefined
    const known = held.get(name)
    if (known !== undefined) return known
    const file = Bun.file(join(folder, `${name}.svg`))
    if (!(await file.exists())) return letterIcon(name)
    const svg = await file.text()
    held.set(name, svg)
    return svg
  }
}

function letterIcon(name: string): string {
  const letter = name.slice(0, 1).toUpperCase()
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text x="12" y="12" dy=".35em" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="600" fill="currentColor">${letter}</text></svg>`
}
