import { dirname, join, normalize } from 'node:path'

const PAGE_SCRIPT = /<(?:script[^>]*?src|link rel="modulepreload"[^>]*?href)="\/([^"]+\.js)"/g
/** A static import of the minified output; `import(` is loaded on demand and does not match. */
const STATIC_IMPORT = /(?:\bfrom|\bimport)\s*["'](\.{1,2}\/[^"']+\.js)["']/g

/** The scripts of a built `index.html` and everything they import statically. */
export async function firstLoad(dist: string): Promise<{ files: string[]; bytes: number }> {
  const html = await Bun.file(join(dist, 'index.html')).text()
  const queue = [...html.matchAll(PAGE_SCRIPT)].map((match) => match[1]!)
  if (queue.length === 0)
    throw new Error('index.html names no script: the gate would pass anything')
  const seen = new Set<string>()
  let bytes = 0
  while (queue.length > 0) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    const source = await Bun.file(join(dist, file)).text()
    bytes += Bun.gzipSync(source).byteLength
    for (const match of source.matchAll(STATIC_IMPORT)) {
      queue.push(normalize(join(dirname(file), match[1]!)))
    }
  }
  return { files: [...seen].toSorted(), bytes }
}
