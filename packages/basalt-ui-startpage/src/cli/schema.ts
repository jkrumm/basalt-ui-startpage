/** `schema` and `list`: what can be written, each with an example that passes `check`. */
import { z } from 'zod'
import {
  parseOptions,
  API_VERSION,
  CONNECTIONS_FILE,
  DASHBOARD_FILE,
  dataSchemas,
  seedPage,
  SHAPES,
  SOURCE_KEYS,
  sourceShape,
  WIDGET_KEYS,
} from '../core/index.ts'
import type {
  ConnectionType,
  Shape,
  SourceConfig,
  SourceDefinition,
  WidgetConfig,
  WidgetDefinition,
} from '../core/index.ts'
import { configJsonSchema } from '../node/index.ts'
import { EXIT, report, yaml } from './output.ts'
import type { Format, Outcome } from './output.ts'
import { registry } from './registry.ts'

export const SCHEMA_FILES = ['dashboard', 'connections'] as const
export const KINDS = ['sources', 'widgets', 'shapes'] as const
export type Kind = (typeof KINDS)[number]

export function schema(format: Format, only?: (typeof SCHEMA_FILES)[number]): Outcome {
  const whole = configJsonSchema()
  const of = only === undefined ? whole : (whole['anyOf'] as object[])[SCHEMA_FILES.indexOf(only)]
  return report(format, of, () => `${JSON.stringify(of, null, 2)}\n`, EXIT.ok)
}

type Json = Record<string, unknown>

function jsonSchema(of: z.ZodType): Json {
  const { $schema: _, ...json } = z.toJSONSchema(of, { io: 'input', unrepresentable: 'any' })
  return json
}

function typeName(property: Json): string {
  if (Array.isArray(property['enum'])) return property['enum'].join('|')
  return typeof property['type'] === 'string' ? property['type'] : 'value'
}

/** One line per key: name, type, whether it has to be there, and what it is for. */
function keyLines(of: Json, common: readonly string[] = []): string[] {
  const properties = (of['properties'] ?? {}) as Record<string, Json>
  const required = (of['required'] ?? []) as string[]
  return Object.entries(properties)
    .filter(([key]) => !common.includes(key))
    .map(([key, property]) => {
      const needed = required.includes(key) && property['default'] === undefined
      const note = property['description']
      const about = typeof note === 'string' ? `: ${note}` : ''
      return `${key} (${typeName(property)}${needed ? ', required' : ''})${about}`
    })
}

/** The files of a whole page, so an example can be written and checked as it stands. */
type Files = Partial<Record<typeof DASHBOARD_FILE | typeof CONNECTIONS_FILE, string>>

function dashboard(sources: Record<string, SourceConfig>, widget?: WidgetConfig): string {
  const sections = widget === undefined ? [] : [{ id: 'main', span: 12, widgets: [widget] }]
  return yaml({ apiVersion: API_VERSION, sources, pages: [{ id: 'home', sections }] })
}

function connectionsFile(name: string, type: ConnectionType): string {
  // ClickHouse knows users, not tokens.
  const auth =
    type === 'clickhouse'
      ? { basic: { user: 'reader', password: '${env:CLICKHOUSE_PASSWORD}' } }
      : { bearer: '${env:API_TOKEN}' }
  const connection =
    type === 'command'
      ? { type, command: ['status-report', '--json'] }
      : { type, url: 'https://api.example.com', auth }
  return yaml({ apiVersion: API_VERSION, connections: { [name]: connection } })
}

function sourceFiles(definition: SourceDefinition): Files {
  const { example, connection } = definition
  const shape = sourceShape(example, definition) ?? definition.shapes[0]
  const widget = [...registry.widgets.values()].find((of) =>
    of.shapes.includes(shape as Shape),
  )?.type
  const files: Files = {
    [DASHBOARD_FILE]: dashboard(
      { example },
      widget === undefined ? undefined : { id: 'example', type: widget, source: 'example' },
    ),
  }
  const [type] = connection?.types ?? []
  if (example.use !== undefined && type !== undefined) {
    files[CONNECTIONS_FILE] = connectionsFile(example.use, type)
  }
  return files
}

/** A widget draws a source of its shape; a local file is the one that needs nothing else. */
function widgetFiles(definition: WidgetDefinition): Files {
  const { example, shapes } = definition
  const [shape] = shapes
  const options = parseOptions(example, definition)
  const also = options.success ? (definition.alsoReads?.(options.data) ?? []) : []
  const ids = [example.source, ...also].filter((id) => id !== undefined)
  const sources: Record<string, SourceConfig> =
    shape === undefined
      ? {}
      : Object.fromEntries(
          ids.map((id) => [id, { type: 'file', path: `~/status/${id}.json`, shape, map: 'items' }]),
        )
  return { [DASHBOARD_FILE]: dashboard(sources, example) }
}

function sourceEntries() {
  return [...registry.sources.values()].map((definition) => ({
    type: definition.type,
    shapes: definition.shapes,
    connection: definition.connection?.types ?? [],
    every: definition.every,
    settings: jsonSchema(definition.settings),
    example: definition.example,
    files: sourceFiles(definition),
  }))
}

function widgetEntries() {
  return [...registry.widgets.values()].map((definition) => ({
    type: definition.type,
    shapes: definition.shapes,
    options: jsonSchema(definition.options),
    example: definition.example,
    files: widgetFiles(definition),
  }))
}

/** The first item of the invented page, its series cut short. */
function shapeEntries() {
  const { sources } = seedPage(new Date('2030-01-01T12:00:00.000Z')).snapshot
  return SHAPES.map((shape) => {
    const items = Object.values(sources).find((envelope) => envelope.shape === shape)?.data
    const first = { ...items?.[0] } as Json
    for (const [key, keep] of [
      ['series', 3],
      ['incidents', 1],
      ['hours', 2],
      ['days', 2],
    ] as const) {
      if (Array.isArray(first[key])) first[key] = first[key].slice(0, keep)
    }
    const item = (jsonSchema(dataSchemas[shape])['items'] ?? {}) as Json
    return { shape, item, example: first }
  })
}

function filesText(files: Files): string {
  return Object.entries(files)
    .map(([file, text]) => `# ${file}\n${text}`)
    .join('')
}

function entryText(head: string, keys: string[], body: string): string {
  return [`## ${head}`, ...keys.map((line) => `#   ${line}`), body].join('\n')
}

const TEXT: Record<Kind, () => string> = {
  sources: () =>
    sourceEntries()
      .map(({ type, shapes, settings, connection, files }) => {
        const needs = connection.length > 0 ? `, use: a ${connection.join(' or ')} connection` : ''
        const head = `source ${type}, fills ${shapes.join(', ')}${needs}`
        return entryText(head, keyLines(settings, SOURCE_KEYS), filesText(files))
      })
      .join('\n'),
  widgets: () =>
    widgetEntries()
      .map(({ type, shapes, options, files }) => {
        const head = `widget ${type}, ${shapes.length > 0 ? `draws ${shapes.join(', ')}` : 'no source'}`
        return entryText(head, keyLines(options, WIDGET_KEYS), filesText(files))
      })
      .join('\n'),
  shapes: () =>
    shapeEntries()
      .map(({ shape, item, example }) =>
        entryText(`shape ${shape}, one item`, keyLines(item), yaml(example)),
      )
      .join('\n'),
}

const DATA = { sources: sourceEntries, widgets: widgetEntries, shapes: shapeEntries }

export function list(format: Format, kind?: Kind): Outcome {
  const kinds = kind === undefined ? KINDS : [kind]
  const data = Object.fromEntries(
    format === 'json' ? kinds.map((name) => [name, DATA[name]()]) : [],
  )
  return report(format, data, () => kinds.map((name) => TEXT[name]()).join('\n'), EXIT.ok)
}
