/**
 * ClickHouse over its HTTP interface: two presets over the OpenTelemetry tables, or a SELECT of one's own.
 *
 * Every read is a GET, which ClickHouse itself runs read-only, and carries its row limit in the SQL. Its time limit is
 * the `timeout` of the source: a user with `readonly=1` may send no setting, so the limit on the side of ClickHouse is
 * the one of that user's profile.
 */
import { z } from 'zod'
import { dataSchemas, defineSource, durationMs, durationSchema, SHAPES } from '../../core/index.ts'
import type { GuardedHttp, Shape, ShapeItem, SourceConfig } from '../../core/index.ts'
import {
  ERRORS_SQL,
  errorStats,
  HOSTS_KEPT_MS,
  HOSTS_SQL,
  machines,
  SILENT_AFTER_MS,
} from './clickhouse-presets.ts'
import type { ErrorRow, HostRow } from './clickhouse-presets.ts'
import { withoutNulls } from './map.ts'

const ROWS = 100
const MAX_ROWS = 1000
/** The errors of two windows are read, and ClickStack keeps logs and spans for some weeks. */
const MAX_WINDOW_MS = 14 * 24 * 3_600_000
const PRESET_SHAPES = { hosts: 'machine', errors: 'stat' } as const

/** Text in quotes and comments, which say nothing about what a statement does. */
const QUOTED_OR_COMMENT =
  /'(?:\\.|''|[^'\\])*'|"(?:\\.|""|[^"\\])*"|`(?:\\.|``|[^`\\])*`|\/\*[\s\S]*?\*\/|(?:--|#[ !]).*/g

/** Why this is not one SELECT that a row limit can be put around, undefined when it is. */
export function selectRefusal(sql: string): string | undefined {
  const bare = sql.replace(QUOTED_OR_COMMENT, ' ').trim().replace(/;$/, '')
  if (!/^[(\s]*(select|with)\b/i.test(bare)) return 'must be a SELECT statement'
  if (bare.includes(';')) return 'must be one statement'
  let open = 0
  for (const char of bare) {
    if (char === '(') open += 1
    if (char === ')') open -= 1
    if (open < 0) break
  }
  return open === 0 ? undefined : 'has a bracket without its partner'
}

/** The statement inside its row limit. A comment at its end ends with the line. */
function limited(sql: string): string {
  const statement = sql.trim().replace(/;$/, '')
  return `SELECT * FROM (\n${statement}\n) LIMIT {limit:UInt32}\nFORMAT JSON`
}

const names = z.array(z.string().min(1)).min(1).max(MAX_ROWS)

const settings = z
  .object({
    preset: z
      .enum(['hosts', 'errors'])
      .optional()
      .describe('hosts: a machine per host.name; errors: error logs and spans per service'),
    query: z
      .string()
      .min(1)
      .superRefine((sql, context) => {
        const refusal = selectRefusal(sql)
        if (refusal !== undefined) context.addIssue({ code: 'custom', message: refusal })
      })
      .optional()
      .describe(
        'A SELECT of your own instead of a preset. Name each column after a key of the shape; a time is ISO 8601 text',
      ),
    hosts: names
      .optional()
      .describe('With preset hosts: these, in this order; left out, all found'),
    services: names
      .optional()
      .describe('With preset errors: these, in this order; left out, all with an error'),
    window: durationSchema
      .refine((window) => durationMs(window) <= MAX_WINDOW_MS, 'must be at most 14d')
      .optional()
      .describe('With preset errors: how far back errors are counted, 24h if left out'),
    limit: z.int().min(1).max(MAX_ROWS).default(ROWS).describe('The most rows a read gives'),
  })
  .superRefine((given, context) => {
    const { preset, query } = given
    if ((preset === undefined) === (query === undefined)) {
      context.addIssue({
        code: 'custom',
        path: ['preset'],
        message: 'needs preset or query, one of the two',
      })
    }
    const only = { hosts: 'hosts', services: 'errors', window: 'errors' } as const
    for (const [key, of] of Object.entries(only)) {
      if (given[key as keyof typeof only] !== undefined && preset !== of) {
        context.addIssue({ code: 'custom', path: [key], message: `needs preset: ${of}` })
      }
    }
  })

interface Answer {
  readonly meta: readonly { readonly name: string; readonly type: string }[]
  readonly data: readonly Record<string, unknown>[]
}

/** Runs one statement, its values as parameters and never as text of the statement. */
async function select(
  http: GuardedHttp,
  sql: string,
  params: Record<string, number>,
): Promise<Answer> {
  const query: Record<string, string> = { query: sql }
  for (const [name, value] of Object.entries(params)) query[`param_${name}`] = `${value}`
  const answer = await http('', { query })
  if (answer.status !== 200) {
    // The rest of the message quotes the statement and can quote the data.
    const text = await answer.text()
    const code = /^Code: (\d+)/.exec(text)?.[1]
    const name = /\(([A-Z0-9_]+)\) \(version /.exec(text)?.[1]
    const why = [code && `code ${code}`, name].filter(Boolean).join(', ')
    throw new Error(`ClickHouse answered ${answer.status}${why === '' ? '' : ` (${why})`}`)
  }
  return (await answer.json()) as Answer
}

const LONG_NUMBER = /^(Nullable\()?U?Int(64|128|256)\)?$/

/** The rows as items: 64 bit numbers, which arrive as text, as numbers, and no key that is null. */
function itemsOf(shape: Shape, { meta, data }: Answer): readonly ShapeItem[] {
  const long = meta.filter(({ type }) => LONG_NUMBER.test(type)).map(({ name }) => name)
  const rows = data.map((row) => {
    const read = { ...row }
    for (const name of long) if (typeof read[name] === 'string') read[name] = Number(read[name])
    return withoutNulls(read)
  })
  const parsed = dataSchemas[shape].safeParse(rows)
  if (parsed.success) return parsed.data
  const issue = parsed.error.issues[0]
  const [index, column] = issue?.path ?? []
  // The message of a doubled id quotes it.
  const wrong = issue?.code === 'custom' ? 'two rows have one id' : (issue?.message ?? '')
  const where = [typeof index === 'number' ? `row ${index}` : '', column ?? ''].filter(Boolean)
  throw new Error(
    [`the query does not fill the shape ${shape}`, ...where.map(String), wrong].join(': '),
  )
}

/** The shape a preset fills, so the file need not name it. */
function presetShape({ preset }: SourceConfig): Shape | undefined {
  return preset === 'hosts' || preset === 'errors' ? PRESET_SHAPES[preset] : undefined
}

export const clickhouseSource = defineSource({
  type: 'clickhouse',
  shapes: SHAPES,
  shapeOf: presetShape,
  connection: { types: ['clickhouse'] },
  settings,
  every: '60s',
  example: { type: 'clickhouse', use: 'telemetry', preset: 'hosts' },
  async fetch({ http, now, settings: { preset, query, hosts, services, window, limit }, shape }) {
    const time = now.getTime()
    // Names picked from the file must not fall behind the row limit.
    const rows = hosts === undefined && services === undefined ? limit : MAX_ROWS
    if (preset === 'hosts') {
      const answer = await select(http, HOSTS_SQL, {
        from: time - HOSTS_KEPT_MS,
        recent: time - SILENT_AFTER_MS,
        limit: rows,
      })
      return machines(answer.data as unknown as HostRow[], now, hosts)
    }
    if (preset === 'errors') {
      const length = durationMs(window ?? '24h')
      const answer = await select(http, ERRORS_SQL, {
        from: time - 2 * length,
        since: time - length,
        now: time,
        limit: rows,
      })
      return errorStats(answer.data as unknown as ErrorRow[], services)
    }
    // The settings hold a query where they hold no preset.
    return itemsOf(shape, await select(http, limited(query as string), { limit }))
  },
})
