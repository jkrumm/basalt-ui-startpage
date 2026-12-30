/** `check`: parse, references and shapes; with `--live` also one call of each source. */
import {
  CONNECTIONS_FILE,
  createRegistry,
  DASHBOARD_FILE,
  sourceShape,
  sourceTiming,
  widgets,
} from '../core/index.ts'
import type { Problem, SourceConfig } from '../core/index.ts'
import {
  configFolder,
  guardedFetch,
  parseConfig,
  readConfigTexts,
  readSource,
  sourcesOf,
} from '../node/index.ts'
import type { Config, FileText } from '../node/index.ts'
import { findingProblem, parseYaml } from '../node/yaml-problems.ts'
import { EXIT, findingOf, findingText, printable, report } from './output.ts'
import type { Format, Outcome } from './output.ts'
import { registry } from './registry.ts'

export type Env = Readonly<Record<string, string | undefined>>

interface Called {
  id: string
  type: string
  ok: boolean
  items?: number
  ms: number
  error?: string
}

/** One read of a source, ended by its own timeout. */
async function call(
  id: string,
  source: SourceConfig,
  config: Config,
  types: typeof registry,
): Promise<Called> {
  const started = performance.now()
  const done = (result: Omit<Called, 'id' | 'type' | 'ms'>): Called => ({
    id,
    type: source.type,
    ms: Math.round(performance.now() - started),
    ...result,
  })
  try {
    const definition = types.sources.get(source.type)
    const shape = definition && sourceShape(source, definition)
    if (!definition || shape === undefined) throw new Error('the source is not valid')
    const { use } = source
    const { items, missing } = readSource({
      definition,
      config: source,
      shape,
      connection: use === undefined ? undefined : config.connections.connections[use],
      http: (connection, signal, publicOrigins) =>
        guardedFetch({ connection, signal, publicOrigins }),
      now: new Date(),
      timeout: sourceTiming(source, definition).timeout,
      schedule: (run, ms) => {
        const timer = setTimeout(run, ms)
        return () => clearTimeout(timer)
      },
    })
    const { length } = await items
    const error = missing()
    if (error !== undefined) return done({ ok: false, items: length, error })
    return done({ ok: true, items: length })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    return done({ ok: false, error: message || 'the source failed' })
  }
}

/** A failed source at its line of dashboard.yaml. */
function failedAt(text: FileText, { id, error = '' }: Called): Problem {
  const problem = {
    file: DASHBOARD_FILE,
    kind: 'source',
    message: `source ${id}: ${error}`,
  } as const
  const parsed = typeof text === 'string' ? parseYaml(DASHBOARD_FILE, text) : undefined
  if (parsed === undefined || 'problem' in parsed) return problem
  const at = findingProblem(parsed.source, {
    kind: 'invalid-value',
    file: DASHBOARD_FILE,
    path: ['sources', id],
    message: problem.message,
    hint: 'compare the settings of this source with what answers',
  })
  return { ...at, kind: 'source' }
}

export async function check(
  format: Format,
  env: Env,
  { live, commands }: { readonly live: boolean; readonly commands: boolean },
): Promise<Outcome> {
  // As the server: a command source runs its program only where it is asked for.
  const types = commands ? createRegistry({ sources: sourcesOf({ commands }), widgets }) : registry
  const folder = configFolder(env)
  const texts = await readConfigTexts(folder)
  const loaded = await parseConfig(texts, { registry, env, secrets: live })
  const { config } = loaded
  const sources =
    live && config
      ? await Promise.all(
          Object.entries(config.dashboard.sources).map(([id, source]) =>
            call(id, source, config, types),
          ),
        )
      : undefined
  const failed = sources?.filter((source) => !source.ok) ?? []
  const problems = [
    ...loaded.problems,
    ...failed.map((source) => failedAt(texts[DASHBOARD_FILE], source)),
  ]
  const findings = problems.map((problem) => ({
    ...findingOf(folder, problem),
    ...(problem.kind === 'source' && { fix: 'startpage check --live' }),
  }))
  const ok = findings.length === 0
  const data = {
    ok,
    folder,
    ...(config && { rev: config.rev }),
    findings,
    ...(sources && { sources }),
  }
  const plain = () => {
    const called = (sources ?? []).map(({ id, type, ok, items, ms, error }) => {
      const result = ok ? `ok, ${items} items` : `failed: ${error}`
      return `${printable(`${id} (${type}) ${result}, ${ms} ms`)}\n`
    })
    const found = findings.map(findingText)
    const count = `${findings.length} ${findings.length === 1 ? 'finding' : 'findings'}`
    const files = texts[CONNECTIONS_FILE] === undefined ? DASHBOARD_FILE : 'both files'
    const end = ok ? `ok: ${files} in ${folder}\n` : `${count}\n`
    return [...called, ...found, end].join('')
  }
  return report(format, data, plain, ok ? EXIT.ok : EXIT.problems)
}
