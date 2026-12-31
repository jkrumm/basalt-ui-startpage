/**
 * The self-hosted icon sets behind `/api/icons/:name`, of the server and of `startpage render`: the files of the
 * installed packages, kept in memory once read. A plain name is lucide, `si-<slug>` a product mark of simple-icons. A
 * name its set does not have is answered with its first letter, so the browser always gets a picture and never asks
 * anyone else for one.
 */
import { dirname, join } from 'node:path'
import { titleToSlug } from 'simple-icons/sdk'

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

/** The colour of each brand by its slug, as simple-icons has it. */
async function brandColours(): Promise<Map<string, string>> {
  const file = Bun.file(join(packageDir('simple-icons'), 'data/simple-icons.json'))
  const brands = (await file.json()) as { title: string; hex: string; slug?: string }[]
  return new Map(brands.map((brand) => [brand.slug ?? titleToSlug(brand.title), brand.hex]))
}

/** Of a colour `rrggbb`: how bright it is, 0 to 1. */
function lightness(hex: string): number {
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The colour mixed towards white (255) or black (0) by `part`. */
function mixed(hex: string, towards: number, part: number): string {
  return [0, 2, 4]
    .map((at) => parseInt(hex.slice(at, at + 2), 16))
    .map((channel) => Math.round(channel + (towards - channel) * part))
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * A mark in its brand's colour, drawn as a picture: a brand too pale for the light page is darkened, one too dark for
 * the dark page lightened, and the picture picks by the scheme of the page it stands in.
 */
function coloured(svg: string, hex: string): string {
  const light = lightness(hex)
  const onLight = light > 0.65 ? mixed(hex, 0, 0.35) : hex
  const onDark = light < 0.3 ? mixed(hex, 255, 0.6) : hex
  const style = `<style>svg{fill:#${onLight}}@media(prefers-color-scheme:dark){svg{fill:#${onDark}}}</style>`
  return svg.replace(/(<svg[^>]*>)/, `$1${style}`)
}

export function createIcons() {
  // Only files that exist: the sets are finite, a made up name is answered and forgotten.
  const held = new Map<string, string>()
  let colours: Promise<Map<string, string>> | undefined

  return async (name: string): Promise<string | undefined> => {
    if (!NAME.test(name)) return undefined
    const known = held.get(name)
    if (known !== undefined) return known
    const file = Bun.file(iconFile(name))
    if (!(await file.exists())) return letterIcon(name)
    let svg = await file.text()
    if (name.startsWith(MARK)) {
      colours ??= brandColours()
      const hex = (await colours).get(name.slice(MARK.length))
      if (hex !== undefined) svg = coloured(svg, hex)
    }
    held.set(name, svg)
    return svg
  }
}

function letterIcon(name: string): string {
  const slug = name.startsWith(MARK) ? name.slice(MARK.length) : name
  const letter = slug.slice(0, 1).toUpperCase()
  // Drawn as a picture there is no colour of the text to take, so a mark's letter is a middle grey.
  const fill = name.startsWith(MARK) ? '#808080' : 'currentColor'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text x="12" y="12" dy=".35em" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="600" fill="${fill}">${letter}</text></svg>`
}
