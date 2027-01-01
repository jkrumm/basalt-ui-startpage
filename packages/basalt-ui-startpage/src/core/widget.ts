import { z } from 'zod'
import { ownSettings, WIDGET_KEYS } from './config.ts'
import type { WidgetConfig } from './config.ts'
import { iconSchema, webLinkSchema } from './shapes.ts'
import type { Shape } from './shapes.ts'

export interface WidgetDefinition<
  S extends Shape = Shape,
  Options extends z.ZodObject = z.ZodObject,
> {
  readonly type: string
  /** The shapes it can draw. None: it takes no source. */
  readonly shapes: readonly S[]
  readonly options: Options
  /** A whole entry of `widgets`. */
  readonly example: WidgetConfig
  /** Further sources it draws beside `source`, each of one of its shapes. */
  alsoReads?(options: z.output<Options>): readonly string[]
  /** Where the widget names the source at this index of `alsoReads`. Left out: in `with`. */
  alsoAt?(index: number): readonly (string | number)[]
  /** How many past points of each item it draws. Left out: none, and the snapshot carries none for it. */
  seriesPoints?(options: z.output<Options>): number
}

export type WidgetOptions<D extends WidgetDefinition> = z.output<D['options']>

export function defineWidget<
  const T extends string,
  const S extends Shape,
  Options extends z.ZodObject,
>(
  definition: WidgetDefinition<S, Options> & { readonly type: T },
): WidgetDefinition<S, Options> & { readonly type: T } {
  return definition
}

/** Reads the options of the type. A key it does not know is an issue. */
export function parseOptions<Options extends z.ZodObject>(
  widget: WidgetConfig,
  definition: Pick<WidgetDefinition<Shape, Options>, 'options'>,
) {
  return definition.options.strict().safeParse(ownSettings(widget, WIDGET_KEYS))
}

const PINNED_MAX = 8
const UPTIME_TICKS = 30
const FIGURE_POINTS = 24

/** An address with `{query}` after its host, so what is typed can never choose the host. */
const searchAddressSchema = z
  .string()
  .regex(
    /^https?:\/\/[^\s/?#{}]+[/?#]\S*\{query\}\S*$/,
    'must be an http or https address with {query} after its host',
  )

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

const limit = z
  .int()
  .positive()
  .optional()
  .describe('The items the card asks room for; beside a taller card it shows more, 20 at most')

export const appsWidget = defineWidget({
  type: 'apps',
  shapes: ['status'],
  options: z.object({
    pinned: z
      .array(z.string().min(1))
      .max(PINNED_MAX)
      .default([])
      .describe('Item ids a phone shows first, in this order'),
  }),
  example: { id: 'apps', type: 'apps', source: 'apps', pinned: ['wiki', 'photos'] },
})

export const uptimeWidget = defineWidget({
  type: 'uptime',
  shapes: ['status'],
  options: z.object({}),
  example: { id: 'uptime', type: 'uptime', source: 'apps' },
  seriesPoints: () => UPTIME_TICKS,
})

export const machinesWidget = defineWidget({
  type: 'machines',
  shapes: ['machine'],
  options: z.object({}),
  example: { id: 'machines', type: 'machines', source: 'machines' },
})

export const limitsWidget = defineWidget({
  type: 'limits',
  shapes: ['meter'],
  options: z.object({}),
  example: { id: 'limits', type: 'limits', source: 'limits' },
})

/** What a rise of a figure means, which colours its change. */
export type Rise = 'good' | 'bad' | 'neutral'

export const figuresWidget = defineWidget({
  type: 'figures',
  shapes: ['stat'],
  options: z.object({
    with: z
      .array(z.string().min(1))
      .default([])
      .describe('Further sources whose figures stand in the same card, after those of the source'),
    series: z.boolean().default(false).describe('Draw the last values beside each figure'),
    period: z
      .string()
      .min(1)
      .optional()
      .describe(
        'What the line and the change cover, said under the title; left out, what the server derives: the last 24 hours and the day before. Set it for a source that brings its own',
      ),
    rise: z
      .record(z.string(), z.enum(['good', 'bad', 'neutral']))
      .optional()
      .describe(
        'By figure id, what a rise means: good (the default, drawn green), bad (drawn red) or neutral (no colour). A fall is the reverse',
      ),
  }),
  example: {
    id: 'queue',
    type: 'figures',
    source: 'queue',
    series: true,
    rise: { waiting: 'bad' },
  },
  alsoReads: (options) => options.with,
  seriesPoints: (options) => (options.series ? FIGURE_POINTS : 0),
})

export const listWidget = defineWidget({
  type: 'list',
  shapes: ['list'],
  options: z.object({ limit }),
  example: { id: 'jobs', type: 'list', source: 'jobs', limit: 5 },
})

export const feedWidget = defineWidget({
  type: 'feed',
  shapes: ['list'],
  options: z.object({
    limit,
    images: z.boolean().default(false).describe('Draw the picture of an entry'),
  }),
  example: { id: 'news', type: 'feed', source: 'news', limit: 10 },
})

export const weatherWidget = defineWidget({
  type: 'weather',
  shapes: ['weather'],
  options: z.object({}),
  example: { id: 'weather', type: 'weather', source: 'weather' },
})

export const marketsWidget = defineWidget({
  type: 'markets',
  shapes: ['quote'],
  options: z.object({
    with: z
      .array(z.string().min(1))
      .default([])
      .describe(
        'Further sources whose rows stand in the same table: a row with the id of one already there fills in what that one lacks',
      ),
  }),
  alsoReads: (options) => options.with,
  example: { id: 'markets', type: 'markets', source: 'markets' },
})

const COLUMNS_MAX = 8

const columnSchema = z.strictObject({
  key: z.string().min(1).describe('The key of the row whose value the column shows'),
  label: z.string().min(1).optional().describe('The head of the column; left out, the key'),
  kind: z
    .enum(['text', 'link', 'state', 'time', 'number'])
    .default('text')
    .describe(
      'link: the name of the row, which opens its link and wraps. state: a word with a mark. time: an ISO 8601 time, drawn as an age. number: right-aligned',
    ),
  tones: z
    .record(z.string(), z.enum(['good', 'warn', 'bad']))
    .optional()
    .describe('Of a state column: the values that take a colour; the others are neutral'),
  filter: z
    .boolean()
    .optional()
    .describe('Of a state column: a press per value above the table shows only its rows'),
  narrow: z
    .boolean()
    .optional()
    .describe(
      'Stays on a narrow card; where no column says so, the link, the first state and the first time stay',
    ),
})
export type TableColumn = z.output<typeof columnSchema>

export const tableWidget = defineWidget({
  type: 'table',
  shapes: ['row'],
  options: z.object({
    columns: z
      .array(columnSchema)
      .min(1)
      .max(COLUMNS_MAX)
      .describe(
        'The columns, left to right; the rows keep the order of the source until a head is pressed',
      ),
    limit: z
      .int()
      .positive()
      .optional()
      .describe('The rows shown first, after filter and sort; the rest is one press away'),
  }),
  example: {
    id: 'orders',
    type: 'table',
    source: 'orders',
    columns: [
      { key: 'title', label: 'Order', kind: 'link' },
      { key: 'status', label: 'Status', kind: 'state', tones: { Late: 'warn' }, filter: true },
      { key: 'updated', label: 'Updated', kind: 'time' },
    ],
  },
})

const TABS_MAX = 8

export const servicesWidget = defineWidget({
  type: 'services',
  shapes: ['status'],
  options: z.object({
    tabs: z
      .array(z.strictObject({ label: z.string().min(1), source: z.string().min(1) }))
      .min(1)
      .max(TABS_MAX)
      .describe(
        'One tab each, such as one per host, with the services of its source. The source of the widget feeds the first tab, Alerts, together with whatever is off in these',
      ),
  }),
  alsoReads: (options) => options.tabs.map((tab) => tab.source),
  alsoAt: (index) => ['tabs', index, 'source'],
  example: {
    id: 'services',
    type: 'services',
    source: 'apps',
    tabs: [{ label: 'Alder', source: 'alder' }],
  },
})

export const searchWidget = defineWidget({
  type: 'search',
  shapes: [],
  options: z.object({
    engine: searchAddressSchema
      .default('https://duckduckgo.com/?q={query}')
      .describe('Where a search goes that matches nothing on the page'),
    bangs: z
      .record(z.string().regex(/^[^\s!]+$/, 'must be a word without !'), searchAddressSchema)
      .default({})
      .describe('Short word to address: with docs here, "!docs grid" searches there'),
  }),
  example: {
    id: 'search',
    type: 'search',
    bangs: { docs: 'https://docs.example.com/search?q={query}' },
  },
})

export const linksWidget = defineWidget({
  type: 'links',
  shapes: [],
  options: z.object({
    items: z
      .array(
        z.strictObject({
          label: z.string().min(1),
          link: webLinkSchema,
          icon: iconSchema.optional(),
          group: z.string().min(1).optional(),
        }),
      )
      .min(1),
  }),
  example: {
    id: 'links',
    type: 'links',
    items: [{ label: 'Docs', link: 'https://docs.example.com', icon: 'book-open' }],
  },
})

export const clockWidget = defineWidget({
  type: 'clock',
  shapes: [],
  options: z.object({
    zones: z
      .array(
        z.strictObject({
          label: z.string().min(1),
          zone: z.string().refine(isTimeZone, 'must be a time zone such as Europe/Berlin'),
        }),
      )
      .default([])
      .describe('Further time zones'),
  }),
  example: { id: 'clock', type: 'clock', zones: [{ label: 'Tokyo', zone: 'Asia/Tokyo' }] },
})

/** Every widget type of the page, each with its own type: dashboard.ts is typed from this list (define.ts). */
export const widgetTypes = [
  appsWidget,
  uptimeWidget,
  machinesWidget,
  limitsWidget,
  figuresWidget,
  listWidget,
  feedWidget,
  weatherWidget,
  marketsWidget,
  tableWidget,
  servicesWidget,
  searchWidget,
  linksWidget,
  clockWidget,
] as const

/** Every widget type of the page. */
export const widgets: readonly WidgetDefinition[] = widgetTypes
