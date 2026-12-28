import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'

// Each area of src/ may import only what its runtime has. src/core runs in a browser, a server and a worker,
// so one stray import or global breaks one of them at runtime. This reads source text rather than dist: no
// build, and it names the offending file.

const PACKAGE_DIR = resolve(import.meta.dir, '../..')
const SRC_DIR = join(PACKAGE_DIR, 'src')

const manifest = JSON.parse(readFileSync(join(PACKAGE_DIR, 'package.json'), 'utf8')) as {
  dependencies?: Record<string, string>
}
const DEPENDENCIES = Object.keys(manifest.dependencies ?? {})

/** What core may not name: it runs in a browser, a server and a worker. */
const RUNTIME_GLOBALS = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'Buffer',
  'Bun',
  'Deno',
  'process.',
]

interface Area {
  name: string
  /** Specifier prefixes this area may not import. */
  banned: string[]
  /** When true only relative imports inside the area and declared dependencies are allowed. */
  closed?: boolean
  /** Names the area's code may not use. */
  globals?: string[]
}

const AREAS: Area[] = [
  { name: 'core', banned: ['node:', 'bun:'], closed: true, globals: RUNTIME_GLOBALS },
  { name: 'node', banned: ['react', 'react-dom'] },
  { name: 'react', banned: ['node:', 'bun:'] },
  { name: 'cli', banned: ['react', 'react-dom'] },
]

/** Strings are matched first and kept, so a `/*` inside a glob does not open a comment. */
const STRING_OR_COMMENT_RE =
  /('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/.*/g
const INTERPOLATION_RE = /\$\{([^}]*)\}/g

const SPECIFIER_RE = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"])([^'"\n]+)\1/g

function dir(area: Area): string {
  return join(SRC_DIR, area.name)
}

function files(area: Area): string[] {
  return readdirSync(dir(area), { recursive: true, encoding: 'utf8' }).filter((name) =>
    /\.tsx?$/.test(name),
  )
}

function specifiers(source: string): string[] {
  const code = source.replace(STRING_OR_COMMENT_RE, (_match, string?: string) => string ?? ' ')
  return Array.from(code.matchAll(SPECIFIER_RE), (match) => match[2] ?? '')
}

/** Code with comments and the contents of strings blanked, so a mention in either passes. */
function code(source: string): string {
  return source.replace(STRING_OR_COMMENT_RE, (_match, string?: string) => {
    if (string === undefined) return ' '
    if (!string.startsWith('`')) return "''"
    // A template's text is blanked; the code inside its `${...}` is not.
    return Array.from(string.matchAll(INTERPOLATION_RE), (match) => ` ${match[1] ?? ''} ; `).join(
      '',
    )
  })
}

function packageOf(specifier: string): string {
  const segments = specifier.split('/')
  return segments.slice(0, specifier.startsWith('@') ? 2 : 1).join('/')
}

function isBanned(area: Area, specifier: string): boolean {
  return area.banned.some((prefix) =>
    prefix.endsWith(':') || prefix.endsWith('/')
      ? specifier.startsWith(prefix)
      : packageOf(specifier) === prefix,
  )
}

function isAllowed(area: Area, file: string, specifier: string): boolean {
  if (isBanned(area, specifier)) return false
  if (!area.closed) return true
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const target = resolve(dirname(file), specifier)
    return [area.name].some((name) => {
      const inside = relative(join(SRC_DIR, name), target)
      return inside !== '..' && !inside.startsWith(`..${sep}`)
    })
  }
  return DEPENDENCIES.includes(packageOf(specifier))
}

function violations(area: Area, file: string, source: string): string[] {
  const label = relative(dir(area), file)
  const imports = specifiers(source)
    .filter((specifier) => !isAllowed(area, file, specifier))
    .map((specifier) => `${label} imports '${specifier}'`)
  const stripped = code(source)
  const names = (area.globals ?? [])
    .filter((name) =>
      name.endsWith('.')
        ? new RegExp(`(^|[^\\w$.])${name.slice(0, -1)}\\.`).test(stripped)
        : new RegExp(`(^|[^\\w$.])${name}\\b`).test(stripped),
    )
    .map((name) => `${label} uses '${name}'`)
  return [...imports, ...names]
}

describe('the import boundaries of src/', () => {
  test('every directory of src/ is an area with an entry', () => {
    const dirs = readdirSync(SRC_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
    expect(dirs.toSorted()).toEqual(AREAS.map((area) => area.name).toSorted())
    for (const name of dirs) {
      const entry = name === 'cli' ? 'main.ts' : 'index.ts'
      expect(existsSync(join(SRC_DIR, name, entry))).toBe(true)
    }
  })

  for (const area of AREAS) {
    test(`src/${area.name} keeps to its imports`, () => {
      const found = files(area).flatMap((name) => {
        const file = join(dir(area), name)
        return violations(area, file, readFileSync(file, 'utf8'))
      })

      expect(found).toEqual([])
    })
  }
})

describe('the scan flags a breach and passes a mention', () => {
  const core = AREAS[0] as Area
  const file = join(dir(core), 'x.ts')

  test('core: node:, bun:, undeclared packages and a way out of src/core', () => {
    for (const line of [
      "import 'node:fs'",
      "import { y } from 'bun:test'",
      "import { useState } from 'react'",
      "import { a } from '../react/index.ts'",
    ]) {
      expect(violations(core, file, line)).toHaveLength(1)
      expect(violations(core, file, `// ${line}`)).toEqual([])
    }
  })

  test('core: DOM and runtime names', () => {
    for (const line of [
      'const d = document.body',
      'const e = process.env',
      'const v = Bun.version',
    ]) {
      expect(violations(core, file, line)).toHaveLength(1)
      expect(violations(core, file, `const s = '${line}'`)).toEqual([])
    }
  })
})
