/**
 * ClickHouse over its HTTP interface: two presets over the OpenTelemetry tables, or a SELECT of one's own.
 *
 * Every read is a GET, which ClickHouse itself runs read-only, and carries its row limit in the SQL. Its time limit is
 * the `timeout` of the source: a user with `readonly=1` may send no setting, so the limit on the side of ClickHouse is
 * the one of that user's profile.
 */
import { dataSchemas, defineSource, durationMs, SHAPES } from '../../core/index.ts'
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
import { clickhouseSettings, MAX_ROWS, PRESET_SHAPES } from '../../core/sources.ts'

/** The statement inside its row limit. A comment at its end ends with the line. */
function limited(sql: string): string {
  const statement = sql.trim().replace(/;$/, '')
  return `SELECT * FROM (\n${statement}\n) LIMIT {limit:UInt32}\nFORMAT JSON`
}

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

/** The row limit of a read: names picked from the file must not fall behind it. */
function rowsOf({
  hosts,
  services,
  limit,
}: {
  hosts?: unknown
  services?: unknown
  limit: number
}) {
  return hosts === undefined && services === undefined ? limit : MAX_ROWS
}

export const clickhouseSource = defineSource({
  type: 'clickhouse',
  shapes: SHAPES,
  shapeOf: presetShape,
  connection: { types: ['clickhouse'] },
  settings: clickhouseSettings,
  every: '60s',
  example: { type: 'clickhouse', use: 'telemetry', preset: 'hosts' },
  requestOf: (settings) => ({
    preset: settings.preset,
    query: settings.query,
    window: settings.window,
    rows: rowsOf(settings),
  }),
  async fetch({ http, shared, now, settings, shape }) {
    const { preset, query, hosts, services, window } = settings
    const time = now.getTime()
    const rows = rowsOf(settings)
    const ask = (sql: string, params: Record<string, number>) =>
      shared(() => select(http, sql, params))
    if (preset === 'hosts') {
      const answer = await ask(HOSTS_SQL, {
        from: time - HOSTS_KEPT_MS,
        recent: time - SILENT_AFTER_MS,
        limit: rows,
      })
      return machines(answer.data as unknown as HostRow[], now, hosts)
    }
    if (preset === 'errors') {
      const length = durationMs(window ?? '24h')
      const answer = await ask(ERRORS_SQL, {
        from: time - 2 * length,
        since: time - length,
        now: time,
        limit: rows,
      })
      return errorStats(answer.data as unknown as ErrorRow[], services)
    }
    // The settings hold a query where they hold no preset.
    return itemsOf(shape, await ask(limited(query as string), { limit: rows }))
  },
})
