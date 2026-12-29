/**
 * What the demo's server would answer, written as files into `dist-demo`: the icons the page asks by name, the YAML
 * behind it (the sample file, which is the invented page), the commit and the headers of the Cloudflare assets.
 */
import { execFileSync } from 'node:child_process'
import { mkdir, rename } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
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
  return sample.replace(/\n +images: true(?=\n)/, '')
}

async function writeFiles(): Promise<void> {
  const icons = join(Bun.resolveSync('lucide-static/package.json', import.meta.dir), '../icons')
  await rename(join(OUT, 'demo.html'), join(OUT, 'index.html'))
  for (const name of iconNames(demoPage(new Date()))) {
    const file = join(OUT, 'api/icons', name)
    await mkdir(dirname(file), { recursive: true })
    const svg = Bun.file(join(icons, `${name}.svg`))
    if (!(await svg.exists())) throw new Error(`the icon set has no ${name}`)
    await Bun.write(file, svg)
  }
  await Bun.write(join(OUT, 'dashboard.yaml'), demoYaml(await Bun.file(EXAMPLE).text()))
  const commit =
    process.env['GIT_SHA'] ??
    execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()
  await Bun.write(join(OUT, 'commit.txt'), `${commit}\n`)
  await Bun.write(join(OUT, '_headers'), HEADERS)
}

if (import.meta.main) await writeFiles()
