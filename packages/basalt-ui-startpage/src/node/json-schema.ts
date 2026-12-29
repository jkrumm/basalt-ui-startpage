import { z } from 'zod'
import { connectionsSchema, dashboardSchema, WIDGET_KEYS, widgets } from '../core/index.ts'

type Json = Record<string, unknown>

function toJson(schema: z.ZodType): Json {
  const { $schema: _, ...json } = z.toJSONSchema(schema, { target: 'draft-7', io: 'input' })
  return json
}

function child(json: Json, ...keys: string[]): Json {
  return keys.reduce((node, key) => node[key] as Json, json)
}

/**
 * One schema for both files, for an editor. What checkPage checks is not in it. The options of a widget type are added
 * under its `type`, so an editor explains them too.
 */
export function configJsonSchema(): Json {
  const dashboard = toJson(dashboardSchema)
  const sections = child(dashboard, 'properties', 'pages', 'items', 'properties', 'sections')
  const widget = child(sections, 'items', 'properties', 'widgets', 'items')
  widget['allOf'] = widgets.flatMap(({ type, options }) => {
    const properties = toJson(options)['properties'] as Json
    const own = Object.keys(properties).filter((key) => !WIDGET_KEYS.includes(key))
    if (own.length === 0) return []
    const when = { properties: { type: { const: type } }, required: ['type'] }
    // oxlint-disable-next-line unicorn/no-thenable -- the keyword of JSON Schema, on data that is never awaited
    return [{ if: when, then: { properties } }]
  })
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'Basalt Startpage: dashboard.yaml and connections.yaml',
    anyOf: [
      { title: 'dashboard.yaml', ...dashboard },
      { title: 'connections.yaml', ...toJson(connectionsSchema) },
    ],
  }
}

export function configJsonSchemaText(): string {
  return `${JSON.stringify(configJsonSchema(), null, 2)}\n`
}
