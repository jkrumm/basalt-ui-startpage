/** Named instant queries of a Prometheus, joined by one label into the items of a shape. */
import { z } from 'zod'
import { defineSource } from '../../core/index.ts'
import type { GuardedHttp, ItemState, MachineItem, StatItem, StatusItem } from '../../core/index.ts'

/** The query names a shape reads; the first of `needs` has to be there. */
const QUERIES = {
  machine: { needs: undefined, takes: ['state', 'cpu', 'memory', 'disk'] },
  status: { needs: 'state', takes: ['state', 'latency'] },
  stat: { needs: 'value', takes: ['value', 'trend'] },
} as const

const NAMES = ['state', 'cpu', 'memory', 'disk', 'latency', 'value', 'trend'] as const

const label = z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, 'must be the name of a label')

const settings = z.object({
  queries: z
    .partialRecord(z.enum(NAMES), z.string().min(1))
    .refine((queries) => Object.keys(queries).length > 0, 'needs a query')
    .describe(
      'PromQL by name. machine: state (1 up, 0 down), cpu, memory, disk in percent; status: state, latency in ms; stat: value, trend',
    ),
  by: label.default('instance').describe('The label that joins the queries: one item per value'),
  label: label.optional().describe('The label an item is named by, the one of `by` if left out'),
  group: label.optional().describe('status: the label that groups the items'),
  unit: z.string().min(1).optional().describe('stat: the unit of every value'),
})

const answerSchema = z.object({
  status: z.literal('success'),
  data: z.object({
    resultType: z.string(),
    result: z.array(z.unknown()),
  }),
})

const vectorSchema = z.array(
  z.object({
    metric: z.record(z.string(), z.string()),
    value: z.tuple([z.number(), z.string()]),
  }),
)

interface Series {
  readonly labels: Readonly<Record<string, string>>
  readonly value: number
}

/** No message holds the query, a label value or what Prometheus said: it can quote all three. */
async function query(http: GuardedHttp, name: string, expression: string): Promise<Series[]> {
  const answer = await http('/api/v1/query', { query: { query: expression } })
  if (answer.status !== 200) {
    throw new Error(`the query ${name} was answered with ${answer.status}`)
  }
  const body = answerSchema.safeParse(await answer.json())
  if (!body.success) throw new Error(`the answer to the query ${name} is not one of Prometheus`)
  const vector = vectorSchema.safeParse(body.data.data.result)
  if (body.data.data.resultType !== 'vector' || !vector.success) {
    throw new Error(`the query ${name} must give an instant vector`)
  }
  return vector.data.map(({ metric, value }) => ({ labels: metric, value: Number(value[1]) }))
}

/** What the queries say about one value of the joining label. */
interface Joined {
  readonly id: string
  readonly labels: Record<string, string>
  readonly values: Partial<Record<(typeof NAMES)[number], number>>
}

function join(
  answers: readonly (readonly [(typeof NAMES)[number], readonly Series[]])[],
  by: string,
): Joined[] {
  const items = new Map<string, Joined>()
  for (const [name, series] of answers) {
    const seen = new Set<string>()
    for (const { labels, value } of series) {
      const id = labels[by]
      if (id === undefined || id === '') continue
      if (seen.has(id)) {
        throw new Error(
          `the query ${name} gives two series for one ${by}: sum or max them by ${by}`,
        )
      }
      seen.add(id)
      const item = items.get(id) ?? { id, labels: {}, values: {} }
      Object.assign(item.labels, labels)
      // NaN and infinity are no figure.
      if (Number.isFinite(value)) item.values[name] = value
      items.set(id, item)
    }
    if (series.length > 0 && seen.size === 0) {
      throw new Error(`no series of the query ${name} has the label ${by}`)
    }
  }
  return [...items.values()]
}

function stateOf(value: number | undefined): ItemState {
  if (value === undefined) return 'unknown'
  if (value === 0) return 'down'
  return value === 1 ? 'ok' : 'warn'
}

const percent = (value: number) => Math.min(100, Math.max(0, value))

export const prometheusSource = defineSource({
  type: 'prometheus',
  shapes: ['machine', 'status', 'stat'],
  connection: { types: ['prometheus'] },
  settings,
  every: '60s',
  example: {
    type: 'prometheus',
    use: 'metrics',
    shape: 'machine',
    queries: {
      state: 'up{job="node"}',
      cpu: '100 * (1 - avg by (instance) (rate(node_cpu_seconds_total{mode="idle"}[5m])))',
      memory: '100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)',
    },
  },
  async fetch({ http, shape, settings: { queries, by, label: labelKey, group, unit } }) {
    const { needs, takes } = QUERIES[shape]
    const names = NAMES.filter((name) => queries[name] !== undefined)
    const foreign = names.find((name) => !(takes as readonly string[]).includes(name))
    if (foreign !== undefined) {
      throw new Error(`the shape ${shape} has no query ${foreign}: it takes ${takes.join(', ')}`)
    }
    if (needs !== undefined && queries[needs] === undefined) {
      throw new Error(`the shape ${shape} needs the query ${needs}`)
    }
    const answers = await Promise.all(
      names.map(async (name) => [name, await query(http, name, queries[name] ?? '')] as const),
    )
    const joined = join(answers, by)
    const nameOf = ({ id, labels }: Joined) => labels[labelKey ?? by] || id

    if (shape === 'machine') {
      return joined.map((item): MachineItem => {
        const { state, cpu, memory, disk } = item.values
        return {
          id: item.id,
          label: nameOf(item),
          // Without a state query, a machine that answers a query is there.
          state: queries.state === undefined ? 'ok' : stateOf(state),
          ...(cpu !== undefined && { cpu: percent(cpu) }),
          ...(memory !== undefined && { memory: percent(memory) }),
          ...(disk !== undefined && { disk: percent(disk) }),
        }
      })
    }
    if (shape === 'status') {
      return joined.map((item): StatusItem => {
        const { state, latency } = item.values
        const inGroup = group === undefined ? undefined : item.labels[group]
        return {
          id: item.id,
          label: nameOf(item),
          state: stateOf(state),
          ...(inGroup && { group: inGroup }),
          ...(latency !== undefined && latency >= 0 && { latency }),
        }
      })
    }
    return joined.flatMap((item): StatItem[] => {
      const { value, trend } = item.values
      if (value === undefined) return []
      return [
        {
          id: item.id,
          label: nameOf(item),
          value,
          ...(unit !== undefined && { unit }),
          ...(trend !== undefined && { trend }),
        },
      ]
    })
  },
})
