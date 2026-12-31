import { z } from 'zod'
import { shapeSchema, webLinkSchema } from './shapes.ts'

export const API_VERSION = 'startpage/v1'
export const COLUMNS = 12

export const DASHBOARD_FILE = 'dashboard.yaml'
export const CONNECTIONS_FILE = 'connections.yaml'
/** The typed way to write dashboard.yaml (define.ts). Only `startpage build` reads it. */
export const SOURCE_FILE = 'dashboard.ts'
export const configFileSchema = z.enum([DASHBOARD_FILE, CONNECTIONS_FILE])
export type ConfigFile = z.infer<typeof configFileSchema>

// No transform in a file schema: the JSON Schema for editors is written from it, and a file is checked as it is written.

export const idSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]*$/, 'must be lower case letters, digits, - and _')

const apiVersion = z.literal(API_VERSION).describe('The version of the file format')
const text = z.string().min(1)

// --- connections.yaml

/** A secret as the file holds it. The value it points to is put in after the check. */
const secretSchema = z
  .string()
  .regex(
    /^\$\{(env:[A-Za-z_][A-Za-z0-9_]*|file:\/[^}]+)\}$/,
    'must be a reference: ${env:NAME} or ${file:/path}',
  )
  .describe('A secret by reference: ${env:NAME} or ${file:/path}')

const authSchema = z
  .strictObject({
    basic: z.strictObject({ user: z.string(), password: secretSchema }).optional(),
    bearer: secretSchema.optional(),
    header: z.strictObject({ name: text, value: secretSchema }).optional(),
  })
  .refine((auth) => Object.values(auth).filter((value) => value !== undefined).length === 1, {
    message: 'must hold exactly one of basic, bearer and header',
  })
  .describe('Sent to the origin of url and nowhere else')

const originConnectionSchema = z.strictObject({
  type: z.enum(['http', 'uptime-kuma', 'prometheus', 'clickhouse']).describe('What answers at url'),
  url: z
    .string()
    .regex(
      /^https?:\/\/[^\s/?#@]+([/?#]\S*)?$/,
      'must be an http or https address with no user or password in it',
    )
    .describe('The address every path of a source is joined to'),
  auth: authSchema.optional(),
})

const commandConnectionSchema = z.strictObject({
  type: z.literal('command').describe('A program the server runs'),
  command: z.array(z.string()).min(1).describe('Program and arguments; no shell reads them'),
  env: z.record(z.string(), z.string()).optional().describe('A value may be a secret by reference'),
  exitHints: z
    .record(
      z.string().regex(/^[1-9][0-9]{0,2}$/, 'must be an exit code from 1 to 999'),
      z.string().min(1).max(120),
    )
    .optional()
    .describe(
      'By exit code, what to do when the program ends with it; shown in place of the code alone',
    ),
})

export const connectionSchema = z.discriminatedUnion('type', [
  originConnectionSchema,
  commandConnectionSchema,
])
export type Connection = z.infer<typeof connectionSchema>
export type ConnectionType = Connection['type']

export const connectionsSchema = z.strictObject({
  apiVersion,
  connections: z
    .record(idSchema, connectionSchema)
    .describe('By name, which a source gives in use'),
})
export type Connections = z.infer<typeof connectionsSchema>

// --- dashboard.yaml

const UNIT_MS = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }

export const durationSchema = z
  .string()
  .regex(/^[1-9]\d{0,5}[smhd]$/, 'must be a duration such as 30s, 5m, 2h or 1d')

export function durationMs(duration: string): number {
  const unit = duration.slice(-1) as keyof typeof UNIT_MS
  return Number(duration.slice(0, -1)) * UNIT_MS[unit]
}

// A source and a widget hold the settings of their type beside these keys. The registry knows them, so checkPage
// reports a key that is neither (check.ts).

const sourceKeys = {
  type: text.describe('The source type'),
  use: idSchema.optional().describe('A connection of connections.yaml'),
  every: durationSchema.optional().describe('How often it is read'),
  timeout: durationSchema.optional().describe('How long one read may take, 5s if left out'),
  staleAfter: durationSchema
    .optional()
    .describe(
      'The age from which the page says how old the data is, three times every if left out',
    ),
  shape: shapeSchema.optional().describe('Needed when the type can fill several shapes'),
}
export const SOURCE_KEYS = Object.keys(sourceKeys)
export const sourceConfigSchema = z.looseObject(sourceKeys)
export type SourceConfig = z.infer<typeof sourceConfigSchema>

const widgetKeys = {
  id: idSchema.describe('Unique in the file among widgets'),
  type: text.describe('The widget type'),
  source: idSchema.optional().describe('A source of this file'),
  title: text
    .optional()
    .describe('The heading of the card; search and clock have no card and take none'),
  link: webLinkSchema
    .optional()
    .describe('Where the title of the card leads; search and clock have no card and take none'),
}
export const WIDGET_KEYS = Object.keys(widgetKeys)
export const widgetConfigSchema = z.looseObject(widgetKeys)
export type WidgetConfig = z.infer<typeof widgetConfigSchema>

export const sectionSchema = z.strictObject({
  id: idSchema.describe('Unique in the file among sections'),
  title: text.optional().describe('The heading of the section'),
  // checkPage reports a span over twelve, with its hint; the maximum here is for the editor.
  span: z.int().positive().meta({ maximum: COLUMNS }).describe('Columns of twelve'),
  widgets: z.array(widgetConfigSchema).describe('In reading order'),
})
export type Section = z.infer<typeof sectionSchema>

export const pageSchema = z.strictObject({
  id: idSchema.describe('Unique in the file among pages'),
  title: text.optional().describe('The name of the page'),
  sections: z.array(sectionSchema).describe('In reading order'),
})
export type Page = z.infer<typeof pageSchema>

export const dashboardSchema = z.strictObject({
  apiVersion,
  sources: z.record(idSchema, sourceConfigSchema).describe('What the server reads, by id'),
  pages: z.array(pageSchema).min(1).describe('The first one opens'),
})
export type Dashboard = z.infer<typeof dashboardSchema>

/** The entry without the keys every source or widget has: the settings of its type. */
export function ownSettings(
  entry: Readonly<Record<string, unknown>>,
  common: readonly string[],
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(entry).filter(([key]) => !common.includes(key)))
}
