/**
 * From dashboard.ts to the text of dashboard.yaml: the file is type-checked by the checker inside Bun, bundled and
 * evaluated in a process of its own. Only `startpage build` comes here; the server never runs code.
 */
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stringify } from 'yaml'
import { API_VERSION, DASHBOARD_FILE, SOURCE_FILE } from '../core/index.ts'

/** The one module a page may import, so that dashboard.ts alone says what the page is. */
const MODULE = 'basalt-ui-startpage/config'
const DEFINE = fileURLToPath(new URL('../core/define.ts', import.meta.url))
const EVALUATE_MS = 10_000
const MESSAGE_MAX = 300

/** The first line of a built dashboard.yaml. */
export const BUILT_MARK = `# Built from ${SOURCE_FILE} by startpage build.`

export const isBuilt = (text: string) => text.startsWith(BUILT_MARK)

export interface BuildProblem {
  readonly kind: 'type' | 'import' | 'evaluate'
  readonly message: string
  readonly line?: number
  readonly column?: number
  readonly hint: string
}

export type Built = { readonly yaml: string } | { readonly problems: readonly BuildProblem[] }

async function run(command: readonly string[], cwd: string) {
  const child = Bun.spawn([process.execPath, ...command], {
    cwd,
    // A page needs nothing of the environment, secrets least of all.
    env: { PATH: process.env['PATH'] ?? '' },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: EVALUATE_MS * 3,
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { code, stdout, stderr }
}

const clipped = (text: string) =>
  text.length > MESSAGE_MAX ? `${text.slice(0, MESSAGE_MAX - 1)}…` : text

function hintOf(code: string, message: string): string {
  if (code === 'TS2353' || code === 'TS2561' || message.includes('NoSettingOfThisSourceType')) {
    return 'remove the key or check its spelling: startpage list'
  }
  if (code === 'TS2307') return `a page imports ${MODULE} and nothing else`
  return 'write a value the type allows: startpage list shows them'
}

/** The types of define.ts that nobody writes: they say nothing to a reader of the error. */
const UNWRITTEN =
  /` (?:one of the sources it draws|this widget takes no source)\$\{string\}`(?: \| )?| \| undefined(?=')/g

interface Place {
  readonly line: number
  readonly column: number
}

/**
 * A source a widget cannot draw but another could is reported by the checker at the start of the widget: this is the
 * line of `source` in it.
 */
function sourcePlace(lines: readonly string[], at: Place, message: string): Place {
  const name = /^Type '"([^"]+)"' is not assignable to type .*one of the sources it draws/.exec(
    message,
  )
  if (name === null) return at
  const written = new RegExp(`\\bsource\\s*:\\s*['"\`]${name[1]}['"\`]`)
  for (let line = at.line; line <= lines.length; line += 1) {
    const column = lines[line - 1]?.search(written) ?? -1
    if (column >= 0) return { line, column: column + 1 }
  }
  return at
}

/** The errors of the checker: one line each, its reasons indented under it, the narrowest last. */
function typeProblems(output: string, cwd: string, file: string, text: string): BuildProblem[] {
  const lines = text.split('\n')
  const problems: { head: RegExpExecArray; why: string[] }[] = []
  for (const line of output.split('\n')) {
    const head = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/.exec(line)
    if (head !== null) problems.push({ head, why: [] })
    else if (line.startsWith('  ')) problems.at(-1)?.why.push(line.trim())
  }
  return problems.map(({ head, why }) => {
    const [, path = '', line, column, code = '', first = ''] = head
    // The narrowest reason: the line above it spells out every type of the page.
    const reason = why.at(-1) ?? first
    const message = clipped(reason.replace(UNWRITTEN, ''))
    const own = resolve(cwd, path) === file
    const at = { line: Number(line), column: Number(column) }
    return {
      kind: 'type',
      message: own ? message : `${path}: ${message}`,
      ...(own && sourcePlace(lines, at, reason)),
      hint: hintOf(code, `${first} ${why.join(' ')}`),
    }
  })
}

async function typeCheck(work: string, file: string, text: string): Promise<BuildProblem[]> {
  const config = {
    compilerOptions: {
      strict: true,
      noEmit: true,
      target: 'ESNext',
      module: 'Preserve',
      moduleResolution: 'bundler',
      allowImportingTsExtensions: true,
      skipLibCheck: true,
      lib: ['ES2023'],
      types: [],
      paths: { [MODULE]: [DEFINE] },
    },
    files: [file],
  }
  await writeFile(join(work, 'tsconfig.json'), JSON.stringify(config))
  const { code, stdout, stderr } = await run(
    ['check', '--no-script', '--no-pretty', '-p', 'tsconfig.json'],
    work,
  )
  if (code === 0) return []
  const problems = typeProblems(`${stdout}\n${stderr}`, work, file, text)
  if (problems.length > 0) return problems
  throw new Error(`the type checker ended with ${code}: ${clipped(`${stderr}${stdout}`.trim())}`)
}

function foreignImports(text: string): BuildProblem[] {
  let imports: { path: string }[]
  try {
    imports = new Bun.Transpiler({ loader: 'ts' }).scanImports(text)
  } catch {
    // A file that does not parse: the type check says where.
    return []
  }
  return imports
    .filter(({ path }) => path !== MODULE)
    .map(({ path }) => {
      const at = text.indexOf(path)
      return {
        kind: 'import',
        message: `a page cannot import ${path}`,
        ...(at >= 0 && { line: text.slice(0, at).split('\n').length }),
        hint: `write the page in ${SOURCE_FILE} alone; it imports ${MODULE}`,
      }
    })
}

const failed = (message: string): Built => ({
  problems: [
    {
      kind: 'evaluate',
      message: clipped(message),
      hint: `${SOURCE_FILE} has to export default defineDashboard({ sources, pages })`,
    },
  ],
})

/** The default export of the file, as JSON. */
async function evaluate(work: string, file: string): Promise<Built> {
  // It throws on a file the type check let through and the bundler still cannot read, as under `@ts-nocheck`.
  const bundle = await Bun.build({
    entrypoints: [file],
    target: 'bun',
    plugins: [
      {
        name: 'startpage-config',
        setup(build) {
          build.onResolve({ filter: /^basalt-ui-startpage\/config$/ }, () => ({ path: DEFINE }))
        },
      },
    ],
  }).catch((error: unknown) =>
    error instanceof AggregateError ? String(error.errors[0]) : String(error),
  )
  if (typeof bundle === 'string') return failed(bundle)
  const [output] = bundle.outputs
  if (output === undefined) return failed('the file could not be bundled')
  await writeFile(join(work, 'page.js'), await output.text())
  const runner = `const { default: page } = await import('./page.js')
if (typeof page?.sources !== 'object' || !Array.isArray(page.pages)) throw new Error('the default export is no page')
await Bun.write('page.json', JSON.stringify(page))
process.exit(0)`
  await writeFile(join(work, 'run.js'), runner)
  const { code, stderr } = await run(['--no-install', 'run.js'], work)
  if (code !== 0) {
    const why = /^(?:\w*Error|error): (.*)$/m.exec(stderr)?.[1]
    return failed(why ?? `running the file ended with ${code}`)
  }
  const page = (await Bun.file(join(work, 'page.json')).json()) as Record<string, unknown>
  const body = stringify({ apiVersion: API_VERSION, ...page }, { lineWidth: 0 })
  return { yaml: `${BUILT_MARK} Edit that file, not this ${DASHBOARD_FILE}.\n${body}` }
}

/** What dashboard.yaml would hold for this text of dashboard.ts, which is at `path`. Nothing is written beside it. */
export async function buildDashboard(path: string, text: string): Promise<Built> {
  const imports = foreignImports(text)
  if (imports.length > 0) return { problems: imports }
  const work = await realpath(await mkdtemp(join(tmpdir(), 'startpage-build-')))
  try {
    const file = await realpath(path)
    const problems = await typeCheck(work, file, text)
    return problems.length > 0 ? { problems } : await evaluate(work, file)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}
