/**
 * What the demo's server would answer, written as files into `dist-demo`: the icons the page asks by name, the YAML
 * behind it (the sample file, which is the invented page), the commit and the headers of the Cloudflare assets.
 */
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, rename } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { createIcons, iconFile } from 'basalt-ui-startpage/node'
import { seedPage } from 'basalt-ui-startpage/core'
import { demoPage } from '../src/demo/page.ts'

const ROOT = resolve(import.meta.dir, '..')
const OUT = join(ROOT, 'dist-demo')
const EXAMPLE = join(ROOT, '../../packages/basalt-ui-startpage/examples/dashboard.yaml')

const HEADERS = `/assets/*
  Cache-Control: public, max-age=60, stale-while-revalidate=31536000
/api/icons/*
  Content-Type: image/svg+xml
/dashboard.yaml
  Content-Type: text/yaml; charset=utf-8
/commit.txt
  Content-Type: text/plain; charset=utf-8
`

/** Every `icon` named anywhere in the page. */
export function iconNames(value: unknown): Set<string> {
  const names = new Set<string>()
  JSON.stringify(value, (key, inner: unknown) => {
    if (key === 'icon' && typeof inner === 'string') names.add(inner)
    return inner
  })
  return names
}

/** The sample file without the pictures a static site cannot give, its comments kept. */
export function demoYaml(sample: string): string {
  return sample.replace(/\n +images: true(?=\n)/g, '')
}

/** The icons a built page asks by name, as files under its own `api/icons`. */
async function writeIcons(out: string, page: unknown): Promise<void> {
  const icon = createIcons()
  for (const name of iconNames(page)) {
    const file = join(out, 'api/icons', name)
    await mkdir(dirname(file), { recursive: true })
    const svg = await icon(name)
    // The server answers a name it does not have with a letter; the demo must not.
    if (svg === undefined || !(await Bun.file(iconFile(name)).exists())) {
      throw new Error(`the icon sets have no ${name}`)
    }
    await Bun.write(file, svg)
  }
}

async function writeFiles(): Promise<void> {
  await rename(join(OUT, 'demo.html'), join(OUT, 'index.html'))
  await writeIcons(OUT, demoPage(new Date()))
  await copyFile(join(ROOT, 'demo-card.png'), join(OUT, 'card.png'))
  await Bun.write(join(OUT, 'dashboard.yaml'), demoYaml(await Bun.file(EXAMPLE).text()))
  const commit =
    process.env['GIT_SHA'] ??
    execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()
  await Bun.write(join(OUT, 'commit.txt'), `${commit}\n`)
  await Bun.write(join(OUT, '_headers'), HEADERS)
}

// `gallery` gives the built gallery its icons; without an argument the demo gets all its files.
if (import.meta.main) {
  if (process.argv[2] === 'gallery') {
    await writeIcons(join(ROOT, 'dist-gallery'), seedPage(new Date()))
  } else await writeFiles()
}
