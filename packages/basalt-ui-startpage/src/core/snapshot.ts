import { z } from 'zod'
import type { Registry } from './check.ts'
import { API_VERSION, configFileSchema, idSchema, pageSchema, sectionSchema } from './config.ts'
import type { Dashboard, WidgetConfig } from './config.ts'
import { dataSchemas } from './shapes.ts'
import type { Shape } from './shapes.ts'
import { parseOptions } from './widget.ts'

const time = z.iso.datetime({ offset: true })

export const SOURCE_STATES = ['loading', 'fresh', 'stale', 'error'] as const
export type SourceState = (typeof SOURCE_STATES)[number]

function envelopeOf<S extends Shape, Data extends z.ZodType>(shape: S, data: Data) {
  const common = {
    shape: z.literal(shape),
    /** Milliseconds; the client ages the data itself while the server is away. */
    staleAfter: z.int().positive(),
  }
  const good = { data, at: time, error: z.null() }
  return z.discriminatedUnion('state', [
    z.object({
      ...common,
      state: z.literal('loading'),
      data: z.null(),
      at: z.null(),
      error: z.null(),
    }),
    z.object({ ...common, state: z.literal('fresh'), ...good }),
    z.object({ ...common, state: z.literal('stale'), ...good }),
    z
      .object({
        ...common,
        state: z.literal('error'),
        /** The last good data with its time, or null when there never was any. */
        data: data.nullable(),
        at: time.nullable(),
        error: z.string().min(1),
      })
      .refine(
        ({ data: last, at }: { data?: unknown; at: string | null }) =>
          (last === null) === (at === null),
        {
          message: 'data and at are both set or both null',
          path: ['at'],
        },
      ),
  ])
}

const statusEnvelope = envelopeOf('status', dataSchemas.status)
const machineEnvelope = envelopeOf('machine', dataSchemas.machine)
const meterEnvelope = envelopeOf('meter', dataSchemas.meter)
const statEnvelope = envelopeOf('stat', dataSchemas.stat)
const listEnvelope = envelopeOf('list', dataSchemas.list)
const weatherEnvelope = envelopeOf('weather', dataSchemas.weather)
const quoteEnvelope = envelopeOf('quote', dataSchemas.quote)
const rowEnvelope = envelopeOf('row', dataSchemas.row)

/** What a source last gave and how good it is. */
export const envelopeSchema = z.discriminatedUnion('shape', [
  statusEnvelope,
  machineEnvelope,
  meterEnvelope,
  statEnvelope,
  listEnvelope,
  weatherEnvelope,
  quoteEnvelope,
  rowEnvelope,
])
type AnyEnvelope = z.infer<typeof envelopeSchema>
export type Envelope<S extends Shape = Shape> = Extract<AnyEnvelope, { shape: S }>

/** A widget as the client draws it: checked, its defaults filled in. */
export const snapshotWidgetSchema = z.object({
  id: idSchema,
  type: z.string().min(1),
  source: idSchema.optional(),
  title: z.string().optional(),
  link: z.string().optional(),
  options: z.record(z.string(), z.unknown()),
})
export type SnapshotWidget = z.infer<typeof snapshotWidgetSchema>

export const snapshotPageSchema = z.object({
  ...pageSchema.shape,
  sections: z.array(z.object({ ...sectionSchema.shape, widgets: z.array(snapshotWidgetSchema) })),
})
export type SnapshotPage = z.infer<typeof snapshotPageSchema>

/** What is wrong with a file while the last good page stays. */
export const problemSchema = z.object({
  file: configFileSchema,
  /** What sort of problem, for a program that reads it: a finding kind of checkPage, syntax, file or secret. */
  kind: z.string().optional(),
  line: z.int().positive().optional(),
  column: z.int().positive().optional(),
  message: z.string().min(1),
  hint: z.string().optional(),
})
export type Problem = z.infer<typeof problemSchema>

/** `GET /api/snapshot`. It holds no time of its own, so an unchanged page keeps its ETag. */
export const snapshotSchema = z.object({
  apiVersion: z.literal(API_VERSION),
  /** The revision of dashboard.yaml the pages come from. */
  rev: z.string().min(1),
  pages: z.array(snapshotPageSchema).min(1),
  /** By source id. The settings of a source stay on the server. */
  sources: z.record(idSchema, envelopeSchema),
  problems: z.array(problemSchema),
})
export type Snapshot = z.infer<typeof snapshotSchema>

/** The data of one message of `GET /api/events`. */
export const snapshotEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('source'), source: idSchema, envelope: envelopeSchema }),
  /** The pages or the problems changed: fetch the snapshot again. */
  z.object({ type: z.literal('page'), rev: z.string().min(1) }),
])
export type SnapshotEvent = z.infer<typeof snapshotEventSchema>

/** The pages of a checked dashboard as the snapshot carries them. Throws on one checkPage has findings for. */
export function snapshotPages(
  dashboard: Dashboard,
  registry: Pick<Registry, 'widgets'>,
): SnapshotPage[] {
  return dashboard.pages.map((page) => ({
    ...page,
    sections: page.sections.map((section) => ({
      ...section,
      widgets: section.widgets.map((widget) => snapshotWidget(widget, registry)),
    })),
  }))
}

function snapshotWidget(widget: WidgetConfig, registry: Pick<Registry, 'widgets'>): SnapshotWidget {
  const definition = registry.widgets.get(widget.type)
  if (definition === undefined) throw new Error(`unknown widget type: ${widget.type}`)
  const parsed = parseOptions(widget, definition)
  if (!parsed.success) throw parsed.error
  const { id, type, source, title, link } = widget
  return {
    id,
    type,
    ...(source !== undefined && { source }),
    ...(title !== undefined && { title }),
    ...(link !== undefined && { link }),
    options: parsed.data,
  }
}
