/**
 * The settings of every source type, apart from the code that reads it: the server checks a file against them, and the
 * types of dashboard.ts are written from them (define.ts). core has no runtime names, so what needs one is passed in.
 */
import { compile } from '@jmespath-community/jmespath'
import { z } from 'zod'
import { durationMs, durationSchema, idSchema } from './config.ts'
import { isWebLink } from './link.ts'
import { iconSchema, SHAPES, webLinkSchema } from './shapes.ts'

/** A `map` setting: an expression that can be read. */
export const mapSchema = z
  .string()
  .min(1)
  .superRefine((expression, context) => {
    try {
      compile(expression)
    } catch {
      context.addIssue({ code: 'custom', message: 'is not a JMESPath expression' })
    }
  })
  .describe('A JMESPath expression from the JSON to the list of items')

export const httpSettings = z
  .object({
    path: z
      .string()
      .regex(/^\//, 'must start with /')
      .optional()
      .describe('Joined to the url of the connection; left out, the url itself is read'),
    query: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .optional()
      .describe('Parameters of the address'),
    method: z.enum(['GET', 'POST']).default('GET'),
    body: z.json().optional().describe('Sent as JSON with POST'),
    map: mapSchema,
  })
  .superRefine(({ method, body }, context) => {
    if (method === 'GET' && body !== undefined) {
      context.addIssue({ code: 'custom', path: ['body'], message: 'needs method: POST' })
    }
  })

export const fileSettings = z.object({
  path: z
    .string()
    .regex(/^~?\//, 'must be an absolute path or start with ~/')
    .describe('The JSON file, on the machine of the server'),
  map: mapSchema,
})

const FEEDS_MAX = 50
export const PER_FEED_MAX = 100

/** `address` is the schema of one feed: the server's also refuses a private one. */
export const feedSettings = (address: z.ZodType<string, string>) =>
  z.object({
    feeds: z
      .array(address)
      .min(1)
      .max(FEEDS_MAX)
      .describe('Public RSS or Atom addresses; with use, a path on that connection'),
    limit: z.int().positive().max(500).default(30).describe('The most entries in all'),
    perFeed: z
      .int()
      .positive()
      .max(PER_FEED_MAX)
      .default(10)
      .describe('The most entries of one feed'),
  })

// Every runtime core runs in has URL; its types are not loaded here.
const parser = (globalThis as unknown as { URL: { canParse(address: string): boolean } }).URL

export const probeTarget = z.strictObject({
  id: idSchema.describe('Unique in this source'),
  label: z.string().min(1).optional().describe('The id if left out'),
  url: z
    .string()
    .refine(
      (url) => url.startsWith('/') || (isWebLink(url) && parser.canParse(url)),
      'must be a path on the connection or a full http or https address',
    )
    .describe('A path on the connection of use, or a full public address'),
  expect: z
    .int()
    .min(100)
    .max(599)
    .optional()
    .describe('The one status that is up; left out, any below 400 is'),
  link: webLinkSchema.optional().describe('Where the item leads, url if that is a full address'),
  group: z.string().min(1).optional(),
  icon: iconSchema.optional(),
})

export const probeSettings = z.object({
  targets: z
    .array(probeTarget)
    .min(1)
    .max(50)
    .refine((targets) => new Set(targets.map(({ id }) => id)).size === targets.length, {
      message: 'two targets have one id',
    }),
  within: durationSchema
    .default('4s')
    .describe('An address that takes longer is down; keep it under the timeout of the source'),
})

export const QUERY_NAMES = ['state', 'cpu', 'memory', 'disk', 'latency', 'value', 'trend'] as const

const label = z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, 'must be the name of a label')

export const prometheusSettings = z.object({
  queries: z
    .partialRecord(z.enum(QUERY_NAMES), z.string().min(1))
    .refine((queries) => Object.keys(queries).length > 0, 'needs a query')
    .describe(
      'PromQL by name. machine: state (1 up, 0 down), cpu, memory, disk in percent; status: state, latency in ms; stat: value, trend',
    ),
  by: label.default('instance').describe('The label that joins the queries: one item per value'),
  label: label.optional().describe('The label an item is named by, the one of `by` if left out'),
  group: label.optional().describe('status: the label that groups the items'),
  unit: z.string().min(1).optional().describe('stat: the unit of every value'),
})

const pattern = z
  .string()
  .min(1)
  .refine((value) => {
    try {
      new RegExp(value)
      return true
    } catch {
      return false
    }
  }, 'is not a regular expression')

export const uptimeKumaSettings = z.object({
  page: z
    .string()
    .regex(/^[a-z0-9-]+$/, 'must be the slug of a status page')
    .optional()
    .describe('A public status page: it gives the groups, and without auth the monitors too'),
  groupBy: z
    .union([z.strictObject({ tag: z.string().min(1) }), z.strictObject({ name: pattern })])
    .optional()
    .describe('A tag whose value is the group, or a pattern whose first capture of the name is'),
  groups: z.array(z.string().min(1)).min(1).optional().describe('Only monitors of these groups'),
  name: pattern.optional().describe('Only monitors whose name matches'),
  notUp: z.boolean().default(false).describe('Only monitors that are not up'),
})

/** The shape a preset fills, so the file need not name it. */
export const PRESET_SHAPES = { hosts: 'machine', errors: 'stat' } as const

const ROWS = 100
export const MAX_ROWS = 1000
/** The errors of two windows are read, and ClickStack keeps logs and spans for some weeks. */
const MAX_WINDOW_MS = 14 * 24 * 3_600_000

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

const names = z.array(z.string().min(1)).min(1).max(MAX_ROWS)

export const clickhouseSettings = z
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

export const commandSettings = z.object({ map: mapSchema })

const PLACES_MAX = 20

export const weatherPlaceSchema = z.strictObject({
  id: idSchema.describe('Unique in this source'),
  label: z.string().min(1),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
})

export const openMeteoSettings = z.object({
  places: z
    .array(weatherPlaceSchema)
    .min(1)
    .max(PLACES_MAX)
    .refine((places) => new Set(places.map(({ id }) => id)).size === places.length, {
      message: 'two places have one id',
    })
    .describe('The first one is shown'),
  units: z.enum(['metric', 'imperial']).default('metric').describe('°C, mm, km/h or °F, inch, mph'),
  here: z
    .boolean()
    .default(false)
    .describe('Lets a browser ask for the weather where its reader is'),
})

const anyAddress = z.string()

/** What the types of dashboard.ts need to know of each type, and the server's definitions take from here. */
export const sourceSpecs = {
  http: { shapes: SHAPES, connection: 'required', settings: httpSettings },
  file: { shapes: SHAPES, connection: 'none', settings: fileSettings },
  feed: { shapes: ['list'], connection: 'optional', settings: feedSettings(anyAddress) },
  clickhouse: { shapes: SHAPES, connection: 'required', settings: clickhouseSettings },
  command: { shapes: SHAPES, connection: 'required', settings: commandSettings },
  'uptime-kuma': { shapes: ['status'], connection: 'required', settings: uptimeKumaSettings },
  prometheus: {
    shapes: ['machine', 'status', 'stat'],
    connection: 'required',
    settings: prometheusSettings,
  },
  probe: { shapes: ['status'], connection: 'optional', settings: probeSettings },
  'open-meteo': { shapes: ['weather'], connection: 'none', settings: openMeteoSettings },
} as const satisfies Record<
  string,
  {
    shapes: readonly (typeof SHAPES)[number][]
    connection: 'required' | 'optional' | 'none'
    settings: z.ZodObject
  }
>
