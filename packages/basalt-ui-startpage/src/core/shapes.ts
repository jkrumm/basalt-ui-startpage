import { z } from 'zod'
import { WEB_LINK } from './link.ts'

export const SHAPES = [
  'status',
  'machine',
  'meter',
  'stat',
  'list',
  'weather',
  'quote',
  'row',
] as const
export const shapeSchema = z.enum(SHAPES)
export type Shape = z.infer<typeof shapeSchema>

export const itemStateSchema = z.enum(['ok', 'warn', 'down', 'paused', 'unknown'])
export type ItemState = z.infer<typeof itemStateSchema>

/** The most points a short series may have. */
export const SERIES_MAX = 60

const text = z.string().min(1)
const time = z.iso.datetime({ offset: true })
const percent = z.number().min(0).max(100)

export const webLinkSchema = z.string().regex(WEB_LINK, 'must be an http or https link')

/** Icon by name from the self-hosted set, never an address. */
export const iconSchema = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'must be an icon name')

// Items drop keys they do not know: an upstream may say more than a shape holds.

/** The most incidents an item carries. */
export const INCIDENTS_MAX = 20

export const incidentSchema = z.object({
  from: time,
  to: time.optional().describe('Left out while it lasts'),
  state: z.enum(['warn', 'down']),
  byHour: z.boolean().optional().describe('The times are known to the hour only'),
})

export const statusItemSchema = z.object({
  id: text,
  label: text,
  state: itemStateSchema,
  since: time.optional().describe('When the state began'),
  link: webLinkSchema.optional(),
  icon: iconSchema.optional(),
  group: text.optional(),
  latency: z.number().min(0).optional().describe('Milliseconds'),
  uptime: percent.optional().describe('Percent of the last thirty days'),
  series: z.array(itemStateSchema).max(SERIES_MAX).optional().describe('Past states, oldest first'),
  incidents: z
    .array(incidentSchema)
    .max(INCIDENTS_MAX)
    .optional()
    .describe('When it was off in the last thirty days, oldest first'),
})

export const machineItemSchema = z.object({
  id: text,
  label: text,
  state: itemStateSchema,
  since: time.optional().describe('When the state began'),
  at: time.optional().describe('Last sample'),
  cpu: percent.optional(),
  memory: percent.optional(),
  disk: percent.optional().describe('The fullest disk'),
  note: text.optional(),
})

export const meterItemSchema = z.object({
  id: text,
  label: text,
  value: z.number().min(0),
  max: z.number().positive(),
  unit: text.optional(),
  target: z
    .number()
    .min(0)
    .optional()
    .describe('Where the value should be by now, on the scale of max'),
  resetsAt: time.optional(),
  group: text
    .optional()
    .describe('Meters of one group, such as a subscription, stand as one block'),
  icon: iconSchema.optional().describe('The mark of the group, or of a meter without one'),
})

export const statItemSchema = z.object({
  id: text,
  label: text,
  value: z.number(),
  unit: text.optional(),
  trend: z.number().optional().describe('Signed change against the period before, in the unit'),
  link: webLinkSchema.optional(),
  series: z.array(z.number()).max(SERIES_MAX).optional().describe('Past values, oldest first'),
})

export const listItemSchema = z.object({
  id: text,
  label: text,
  value: z.union([z.string(), z.number()]).optional(),
  // An upstream's own word for a state is no reason to refuse the list.
  state: itemStateSchema
    .optional()
    .catch(undefined)
    .describe('Marks the value when the item is off'),
  detail: z.string().optional(),
  link: webLinkSchema.optional(),
  at: time.optional(),
  image: webLinkSchema.optional(),
})

/** The most closes a line of a quote holds: a year of daily ones, weekends included. */
export const QUOTE_SERIES_MAX = 400

export const quoteItemSchema = z.object({
  id: text,
  label: text,
  detail: z.string().optional().describe('A quiet line under the name'),
  link: webLinkSchema.optional(),
  price: z.number().optional().describe('The last price'),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, 'must be a currency code such as USD')
    .optional()
    .describe('Of the price; left out, a plain number such as the points of an index'),
  day: z.number().optional().describe('Change over a day, in percent'),
  week: z.number().optional().describe('Change over a week, in percent'),
  year: z.number().optional().describe('Change since January, in percent'),
  series: z
    .array(z.number())
    .max(QUOTE_SERIES_MAX)
    .optional()
    .describe('Closes of the last month, oldest first'),
})

/** One row of a table. Beside `id` and `link` every key is a value a column of the page file can show. */
export const rowItemSchema = z
  .object({ id: text, link: webLinkSchema.optional() })
  .catchall(z.union([z.string(), z.number(), z.boolean()]))

/** The weather in words; a source never hands on the numbers of its service. */
export const WEATHER_CONDITIONS = [
  'clear',
  'mostly-clear',
  'partly-cloudy',
  'overcast',
  'fog',
  'drizzle',
  'freezing-drizzle',
  'light-rain',
  'rain',
  'heavy-rain',
  'freezing-rain',
  'light-snow',
  'snow',
  'heavy-snow',
  'showers',
  'heavy-showers',
  'snow-showers',
  'thunderstorm',
  'thunderstorm-hail',
  'unknown',
] as const
export const weatherConditionSchema = z.enum(WEATHER_CONDITIONS)
export type WeatherCondition = z.infer<typeof weatherConditionSchema>

/** The most hours and days a forecast holds. */
export const WEATHER_HOURS = 48
export const WEATHER_DAYS = 8

const temperature = z.number()
const rainChance = percent.optional().describe('Percent')
const rain = z.number().min(0).optional().describe('Amount of rain and snow as water, mm or inch')
const daylight = z.boolean().describe('Day, not night')

const weatherNowSchema = z.object({
  temperature,
  feels: temperature.optional().describe('Felt temperature'),
  condition: weatherConditionSchema,
  daylight,
  wind: z
    .object({
      speed: z.number().min(0).describe('km/h or mph'),
      direction: z.number().min(0).max(360).optional().describe('Degrees it comes from'),
    })
    .optional(),
})

const weatherHourSchema = z.object({
  time,
  temperature,
  rainChance,
  rain,
  condition: weatherConditionSchema,
  daylight,
})

const weatherDaySchema = z.object({
  date: z.iso.date().describe('In the time zone of the place'),
  low: temperature,
  high: temperature,
  rainChance,
  rain,
  condition: weatherConditionSchema,
  sunrise: time.optional(),
  sunset: time.optional(),
})

export const weatherItemSchema = z.object({
  id: text,
  label: text,
  zone: text.describe('Time zone of the place, such as Europe/Berlin'),
  units: z.enum(['metric', 'imperial']).describe('°C, mm and km/h, or °F, inch and mph'),
  credit: z
    .object({ text, link: webLinkSchema })
    .optional()
    .describe('Whom the data has to be credited to'),
  here: z
    .literal(true)
    .optional()
    .describe('A reader may ask for the weather where they are (/api/weather/:source)'),
  now: weatherNowSchema,
  hours: z.array(weatherHourSchema).max(WEATHER_HOURS).describe('From the current hour on'),
  days: z.array(weatherDaySchema).max(WEATHER_DAYS).describe('From today on'),
})

export type WeatherItem = z.infer<typeof weatherItemSchema>
export type StatusItem = z.infer<typeof statusItemSchema>
export type Incident = z.infer<typeof incidentSchema>
export type MachineItem = z.infer<typeof machineItemSchema>
export type MeterItem = z.infer<typeof meterItemSchema>
export type StatItem = z.infer<typeof statItemSchema>
export type ListItem = z.infer<typeof listItemSchema>
export type QuoteItem = z.infer<typeof quoteItemSchema>
export type RowItem = z.infer<typeof rowItemSchema>

interface Items {
  status: StatusItem
  machine: MachineItem
  meter: MeterItem
  stat: StatItem
  list: ListItem
  weather: WeatherItem
  quote: QuoteItem
  row: RowItem
}

/** One item of a shape. */
export type ShapeItem<S extends Shape = Shape> = Items[S]

/** An item is addressed by its id (history, drawing), so one source gives each id once. */
function itemsOf<T extends z.ZodType<{ id: string }>>(item: T) {
  return z.array(item).superRefine((items, context) => {
    const seen = new Set<string>()
    for (const [index, { id }] of items.entries()) {
      if (seen.has(id)) {
        context.addIssue({ code: 'custom', path: [index, 'id'], message: `doubled id: ${id}` })
      }
      seen.add(id)
    }
  })
}

/** What a source of each shape gives: its items. */
export const dataSchemas = {
  status: itemsOf(statusItemSchema),
  machine: itemsOf(machineItemSchema),
  meter: itemsOf(meterItemSchema),
  stat: itemsOf(statItemSchema),
  list: itemsOf(listItemSchema),
  weather: itemsOf(weatherItemSchema),
  quote: itemsOf(quoteItemSchema),
  row: itemsOf(rowItemSchema),
}

export const shapeExamples: { readonly [S in Shape]: ShapeItem<S> } = {
  row: {
    id: 'order-1042',
    link: 'https://orders.example.com/1042',
    title: 'Replace the front door hinge',
    status: 'Open',
    updated: '2030-01-01T00:00:00Z',
  },
  quote: {
    id: 'btc',
    label: 'Bitcoin',
    detail: 'Cycle 42 of 100',
    link: 'https://markets.example.com/btc',
    price: 61250,
    currency: 'USD',
    day: 1.2,
    week: -3.4,
    year: 12.6,
    series: [54400, 58100, 61250],
  },
  status: {
    id: 'wiki',
    label: 'Wiki',
    state: 'ok',
    link: 'https://wiki.example.com',
    icon: 'book-open',
    group: 'Home',
    latency: 42,
    uptime: 99.9,
  },
  machine: { id: 'alder', label: 'Alder', state: 'ok', cpu: 12, memory: 48, disk: 61 },
  meter: {
    id: 'storage',
    group: 'iCloud',
    icon: 'si-icloud',
    label: 'Storage',
    value: 640,
    max: 1000,
    unit: 'GB',
    target: 700,
    resetsAt: '2030-01-01T00:00:00Z',
  },
  stat: { id: 'waiting', label: 'Waiting', value: 7, unit: 'jobs', trend: -2 },
  list: {
    id: 'job-1',
    label: 'Nightly backup',
    value: 'running',
    link: 'https://jobs.example.com/1',
    at: '2030-01-01T00:00:00Z',
  },
  weather: {
    id: 'london',
    label: 'London',
    zone: 'Europe/London',
    units: 'metric',
    now: {
      temperature: 8,
      feels: 5,
      condition: 'light-rain',
      daylight: true,
      wind: { speed: 19, direction: 220 },
    },
    hours: [
      {
        time: '2030-01-01T12:00:00Z',
        temperature: 8,
        rainChance: 70,
        rain: 0.6,
        condition: 'light-rain',
        daylight: true,
      },
    ],
    days: [
      {
        date: '2030-01-01',
        low: 4,
        high: 9,
        rainChance: 80,
        rain: 5.2,
        condition: 'rain',
        sunrise: '2030-01-01T08:00:00Z',
        sunset: '2030-01-01T16:00:00Z',
      },
    ],
  },
}
