import type { z } from 'zod'
import { COLUMNS, DASHBOARD_FILE, SOURCE_KEYS, WIDGET_KEYS } from './config.ts'
import type { ConfigFile, Connections, Dashboard, SourceConfig, WidgetConfig } from './config.ts'
import { parseSettings, sourceShape } from './source.ts'
import type { SourceDefinition } from './source.ts'
import { TOP_LINE } from './top-line.ts'
import { parseOptions } from './widget.ts'
import type { WidgetDefinition } from './widget.ts'

export interface Registry {
  readonly sources: ReadonlyMap<string, SourceDefinition>
  readonly widgets: ReadonlyMap<string, WidgetDefinition>
}

/** The types a page may name. Throws on a type given twice and on a setting that hides a common key. */
export function createRegistry(definitions: {
  readonly sources: readonly SourceDefinition[]
  readonly widgets: readonly WidgetDefinition[]
}): Registry {
  const sources = byType(definitions.sources, (source) => source.settings, SOURCE_KEYS)
  return { sources, widgets: byType(definitions.widgets, (widget) => widget.options, WIDGET_KEYS) }
}

function byType<D extends { readonly type: string }>(
  definitions: readonly D[],
  settings: (definition: D) => z.ZodObject,
  common: readonly string[],
): ReadonlyMap<string, D> {
  const types = new Map<string, D>()
  for (const definition of definitions) {
    if (types.has(definition.type)) throw new Error(`type defined twice: ${definition.type}`)
    const taken = Object.keys(settings(definition).shape).filter((key) => common.includes(key))
    if (taken.length > 0) {
      throw new Error(`${definition.type} redefines common keys: ${taken.join(', ')}`)
    }
    types.set(definition.type, definition)
  }
  return types
}

export type FindingKind =
  | 'invalid-value'
  | 'invalid-key'
  | 'unknown-key'
  | 'missing-key'
  | 'unknown-type'
  | 'unknown-reference'
  | 'missing-reference'
  | 'unexpected-reference'
  | 'connection-mismatch'
  | 'shape-mismatch'
  | 'span-over-twelve'
  | 'doubled-id'

export type FindingPath = readonly (string | number)[]

export interface Finding {
  readonly kind: FindingKind
  readonly file: ConfigFile
  /** Keys and list positions from the top of the file. A key that is missing is named by its parent. */
  readonly path: FindingPath
  readonly message: string
  readonly hint?: string
}

/**
 * The issues of a schema as findings, an unknown key at its own path. `input` is what was parsed, at `parent` in the file;
 * a key it lacks is named by its parent. No value of the file is repeated.
 */
export function schemaFindings(
  error: z.ZodError,
  { file, input, parent = [] }: { file: ConfigFile; input: unknown; parent?: FindingPath },
): Finding[] {
  return error.issues.flatMap((issue): Finding[] => {
    const keys = issue.path.map((key) => (typeof key === 'number' ? key : String(key)))
    const path = [...parent, ...keys]
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) => ({
        kind: 'unknown-key',
        file,
        path: [...path, key],
        message: `unknown key: ${key}`,
      }))
    }
    if (issue.code === 'invalid_key') {
      const message = `invalid key: ${issue.issues[0]?.message ?? issue.message}`
      return [{ kind: 'invalid-key', file, path, message }]
    }
    if (holds(input, keys)) return [{ kind: 'invalid-value', file, path, message: issue.message }]
    const message = `missing key: ${keys.at(-1)}`
    return [{ kind: 'missing-key', file, path: path.slice(0, -1), message }]
  })
}

function holds(input: unknown, keys: FindingPath): boolean {
  let value = input
  for (const key of keys) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, key)) return false
    value = (value as Record<string | number, unknown>)[key]
  }
  return true
}

function finding(kind: FindingKind, path: FindingPath, message: string, hint?: string): Finding {
  const base = { kind, file: DASHBOARD_FILE, path, message } as const
  return hint === undefined ? base : { ...base, hint }
}

function known(names: Iterable<string>): string {
  const list = [...names]
  return list.length === 0 ? 'there is none yet' : `known: ${list.join(', ')}`
}

/** What the schemas of the two files cannot see: whether the parts of the page fit each other. */
export function checkPage(
  dashboard: Dashboard,
  connections: Connections,
  registry: Registry,
): Finding[] {
  return [
    ...Object.entries(dashboard.sources).flatMap(([id, source]) =>
      checkSource(source, ['sources', id], connections, registry),
    ),
    ...checkIds(dashboard),
    ...dashboard.pages.flatMap((page, p) =>
      page.sections.flatMap((section, s) => {
        const path = ['pages', p, 'sections', s]
        const over =
          section.span > COLUMNS
            ? [
                finding(
                  'span-over-twelve',
                  [...path, 'span'],
                  `span ${section.span} is wider than the page`,
                  `a span is 1 to ${COLUMNS}`,
                ),
              ]
            : []
        const inside = section.widgets.flatMap((widget, w) =>
          checkWidget(widget, [...path, 'widgets', w], dashboard, registry),
        )
        return [...over, ...inside]
      }),
    ),
  ]
}

function checkSource(
  source: SourceConfig,
  path: FindingPath,
  connections: Connections,
  registry: Registry,
): Finding[] {
  const definition = registry.sources.get(source.type)
  if (definition === undefined) {
    return [
      finding(
        'unknown-type',
        [...path, 'type'],
        `unknown source type: ${source.type}`,
        known(registry.sources.keys()),
      ),
    ]
  }
  const findings = checkUse(source, definition, path, connections)

  const shapes = definition.shapes.join(', ')
  const shape = sourceShape(source, definition)
  if (shape === undefined) {
    const message = `${source.type} can fill several shapes and none is named`
    findings.push(finding('shape-mismatch', path, message, `set shape to one of: ${shapes}`))
  } else if (!definition.shapes.includes(shape)) {
    const message = `${source.type} cannot fill the shape ${shape}`
    findings.push(finding('shape-mismatch', [...path, 'shape'], message, `it fills: ${shapes}`))
  } else if (shape !== (definition.shapeOf?.(source) ?? shape)) {
    const message = `these settings of ${source.type} fill another shape than ${shape}`
    const hint = `set shape to ${definition.shapeOf?.(source)}, or leave it out`
    findings.push(finding('shape-mismatch', [...path, 'shape'], message, hint))
  }

  const settings = parseSettings(source, definition)
  if (!settings.success)
    findings.push(
      ...schemaFindings(settings.error, { file: DASHBOARD_FILE, input: source, parent: path }),
    )
  return findings
}

function checkUse(
  source: SourceConfig,
  definition: SourceDefinition,
  path: FindingPath,
  { connections }: Connections,
): Finding[] {
  const { use, type } = source
  const wanted = definition.connection
  if (use === undefined) {
    if (wanted === undefined || wanted.optional === true) return []
    const hint = `set use to a connection of type ${wanted.types.join(' or ')}`
    return [finding('missing-reference', path, `${type} needs a connection`, hint)]
  }
  const at = [...path, 'use']
  if (wanted === undefined) {
    const message = `${type} takes no connection`
    return [finding('unexpected-reference', at, message, 'remove use')]
  }
  // An own key only: `use: constructor` names nothing.
  const connection = Object.hasOwn(connections, use) ? connections[use] : undefined
  if (connection === undefined) {
    const hint = known(Object.keys(connections))
    return [finding('unknown-reference', at, `unknown connection: ${use}`, hint)]
  }
  if (wanted.types.includes(connection.type)) return []
  const message = `${use} is a connection of type ${connection.type}`
  const hint = `${type} takes: ${wanted.types.join(', ')}`
  return [finding('connection-mismatch', at, message, hint)]
}

function checkWidget(
  widget: WidgetConfig,
  path: FindingPath,
  dashboard: Dashboard,
  registry: Registry,
): Finding[] {
  const definition = registry.widgets.get(widget.type)
  if (definition === undefined) {
    return [
      finding(
        'unknown-type',
        [...path, 'type'],
        `unknown widget type: ${widget.type}`,
        known(registry.widgets.keys()),
      ),
    ]
  }
  const findings = checkWidgetSource(widget, definition, path, dashboard, registry)
  if (TOP_LINE.has(widget.type)) {
    for (const key of ['title', 'link'] as const) {
      if (widget[key] === undefined) continue
      const hint = `${widget.type} stands in the top line with no card; remove ${key}`
      findings.push(finding('unknown-key', [...path, key], `unknown key: ${key}`, hint))
    }
  }
  const options = parseOptions(widget, definition)
  if (!options.success)
    findings.push(
      ...schemaFindings(options.error, { file: DASHBOARD_FILE, input: widget, parent: path }),
    )
  else
    for (const [index, source] of (definition.alsoReads?.(options.data) ?? []).entries()) {
      const also = checkWidgetSource({ ...widget, source }, definition, path, dashboard, registry)
      // The finding names the entry of the list, not the key `source`.
      findings.push(
        ...also.map((found) => ({
          ...found,
          path: [...path, ...(definition.alsoAt?.(index) ?? ['with', index])],
        })),
      )
    }
  return findings
}

function checkWidgetSource(
  widget: WidgetConfig,
  definition: WidgetDefinition,
  path: FindingPath,
  { sources }: Dashboard,
  registry: Registry,
): Finding[] {
  const { source: id, type } = widget
  const accepted = definition.shapes.join(', ')
  if (id === undefined) {
    if (definition.shapes.length === 0) return []
    const hint = `set source to one of shape ${accepted}`
    return [finding('missing-reference', path, `${type} needs a source`, hint)]
  }
  const at = [...path, 'source']
  if (definition.shapes.length === 0) {
    return [finding('unexpected-reference', at, `${type} takes no source`, 'remove source')]
  }
  const source = Object.hasOwn(sources, id) ? sources[id] : undefined
  if (source === undefined) {
    return [finding('unknown-reference', at, `unknown source: ${id}`, known(Object.keys(sources)))]
  }
  const from = registry.sources.get(source.type)
  const shape = from === undefined ? source.shape : sourceShape(source, from)
  // A source whose shape is not known has its own finding.
  if (shape === undefined || definition.shapes.includes(shape)) return []
  const message = `${type} cannot draw the shape ${shape} of ${id}`
  return [finding('shape-mismatch', at, message, `it draws: ${accepted}`)]
}

/** A patch addresses a page, a section or a widget by its id alone, so each kind has every id once in the file. */
function checkIds(dashboard: Dashboard): Finding[] {
  const pages = dashboard.pages.map(({ id }, p) => ({ id, path: ['pages', p, 'id'] }))
  const sections = dashboard.pages.flatMap((page, p) =>
    page.sections.map(({ id }, s) => ({ id, path: ['pages', p, 'sections', s, 'id'] })),
  )
  const all = dashboard.pages.flatMap((page, p) =>
    page.sections.flatMap((section, s) =>
      section.widgets.map(({ id }, w) => ({
        id,
        path: ['pages', p, 'sections', s, 'widgets', w, 'id'],
      })),
    ),
  )
  return [...doubled('page', pages), ...doubled('section', sections), ...doubled('widget', all)]
}

function doubled(kind: string, entries: readonly { id: string; path: FindingPath }[]): Finding[] {
  const seen = new Set<string>()
  return entries.flatMap(({ id, path }) => {
    if (!seen.has(id)) {
      seen.add(id)
      return []
    }
    const hint = `give every ${kind} of the file its own id`
    return [finding('doubled-id', path, `doubled ${kind} id: ${id}`, hint)]
  })
}
