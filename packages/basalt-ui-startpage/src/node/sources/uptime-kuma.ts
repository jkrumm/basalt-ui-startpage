/**
 * The monitors of an Uptime Kuma 2 as status items. With an auth on the connection they come from /metrics, which holds no
 * group and drops a paused or deleted monitor; without one, from a public status page.
 */
import { z } from 'zod'
import { defineSource, isWebLink } from '../../core/index.ts'
import type { GuardedHttp, ItemState, StatusItem } from '../../core/index.ts'
import { samplesOf } from './exposition.ts'

/** Kuma's own numbers: 2 is a check that failed and is being tried again. */
const STATES: Record<number, ItemState> = { 0: 'down', 1: 'ok', 2: 'warn', 3: 'paused' }

/** A monitor of this type only sums up others. */
const GROUP_MONITOR = 'group'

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

const settings = z.object({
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

/** A monitor before the filters. The name is what a pattern reads. */
interface Monitor extends StatusItem {
  readonly tags?: Readonly<Record<string, string>>
}

async function read(http: GuardedHttp, path: string, what: string): Promise<string> {
  const answer = await http(path)
  if (answer.status === 401) throw new Error(`${what} refused the auth of the connection (401)`)
  if (answer.status !== 200) throw new Error(`${what} answered ${answer.status}`)
  return answer.text()
}

async function json<T>(
  http: GuardedHttp,
  path: string,
  what: string,
  schema: z.ZodType<T>,
): Promise<T> {
  let answer: unknown
  try {
    answer = JSON.parse(await read(http, path, what))
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`${what} is not JSON`)
    throw error
  }
  const parsed = schema.safeParse(answer)
  if (!parsed.success) throw new Error(`${what} is not that of Uptime Kuma 2`)
  return parsed.data
}

const pageSchema = z.object({
  publicGroupList: z.array(
    z.object({
      name: z.string(),
      monitorList: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          type: z.string().optional(),
          url: z.string().nullish(),
          tags: z.array(z.object({ name: z.string(), value: z.string().nullish() })).optional(),
        }),
      ),
    }),
  ),
})

const beatsSchema = z.object({
  heartbeatList: z.record(
    z.string(),
    z.array(z.object({ status: z.number(), ping: z.number().nullish() })),
  ),
})

const statusPage = (http: GuardedHttp, slug: string) =>
  json(http, `/api/status-page/${slug}`, 'the status page', pageSchema)

/** As Kuma writes a tag into a label. */
const labelOf = (text: string) => text.replace(/[^a-zA-Z0-9_]/g, '').replace(/^[^a-zA-Z_]+/, '')

async function fromPage(http: GuardedHttp, slug: string): Promise<Monitor[]> {
  const [page, { heartbeatList }] = await Promise.all([
    statusPage(http, slug),
    json(http, `/api/status-page/heartbeat/${slug}`, 'the status page', beatsSchema),
  ])
  // A group monitor stays here: a page lists what its owner chose to show.
  return page.publicGroupList.flatMap((group) =>
    group.monitorList.map((monitor): Monitor => {
      const beat = heartbeatList[`${monitor.id}`]?.at(-1)
      const ping = beat?.ping
      const tags = Object.fromEntries(
        (monitor.tags ?? []).map((tag) => [labelOf(tag.name), tag.value ?? '']),
      )
      return {
        id: `${monitor.id}`,
        label: monitor.name,
        state: (beat && STATES[beat.status]) ?? 'unknown',
        tags,
        ...(group.name !== '' && { group: group.name }),
        // The page holds an address only where its owner chose to publish it.
        ...(monitor.url && isWebLink(monitor.url) && { link: monitor.url }),
        ...(typeof ping === 'number' && ping >= 0 && { latency: ping }),
      }
    }),
  )
}

/** The labels of every monitor that are not a tag. */
const OWN_LABELS = /^(monitor_|window$)/

async function fromMetrics(http: GuardedHttp, page: string | undefined): Promise<Monitor[]> {
  const [text, groups] = await Promise.all([
    read(http, '/metrics', '/metrics'),
    page === undefined ? undefined : statusPage(http, page),
  ])
  if (!/^# TYPE monitor_status /m.test(text)) {
    throw new Error('the answer is not the /metrics of Uptime Kuma')
  }
  const groupOf = new Map(
    groups?.publicGroupList.flatMap((group) =>
      group.monitorList.map((monitor): [string, string] => [`${monitor.id}`, group.name]),
    ),
  )
  const monitors = new Map<string, Monitor>()
  const latency = new Map<string, number>()
  const uptime = new Map<string, number>()
  for (const { name, labels, value } of samplesOf(text)) {
    const id = labels['monitor_id']
    if (id === undefined || labels['monitor_type'] === GROUP_MONITOR) continue
    if (name === 'monitor_status') {
      const group = groupOf.get(id)
      const tags = Object.entries(labels).filter(([key]) => !OWN_LABELS.test(key))
      monitors.set(id, {
        id,
        label: labels['monitor_name'] || id,
        state: STATES[value] ?? 'unknown',
        tags: Object.fromEntries(tags),
        ...(group && { group }),
      })
    } else if (name === 'monitor_response_time' && value >= 0) {
      latency.set(id, value)
    } else if (name === 'monitor_uptime_ratio' && labels['window'] === '30d') {
      if (value >= 0 && value <= 1) uptime.set(id, Math.floor(value * 10_000) / 100)
    }
  }
  return [...monitors.values()].map((monitor) => {
    const ms = latency.get(monitor.id)
    const share = uptime.get(monitor.id)
    return {
      ...monitor,
      ...(ms !== undefined && { latency: ms }),
      ...(share !== undefined && { uptime: share }),
    }
  })
}

export const uptimeKumaSource = defineSource({
  type: 'uptime-kuma',
  shapes: ['status'],
  connection: { types: ['uptime-kuma'] },
  settings,
  every: '60s',
  example: { type: 'uptime-kuma', use: 'kuma', page: 'home', notUp: false },
  filtersByState: ({ notUp }) => notUp,
  async fetch({ http, connection, settings: { page, groupBy, groups, name, notUp } }) {
    const hasAuth = connection?.type !== 'command' && connection?.auth !== undefined
    const monitors =
      !hasAuth && page !== undefined ? await fromPage(http, page) : await fromMetrics(http, page)
    const grouped: readonly Monitor[] =
      groupBy === undefined
        ? monitors
        : monitors.map(({ group: _group, ...monitor }): Monitor => {
            const group =
              'tag' in groupBy
                ? monitor.tags?.[labelOf(groupBy.tag)]?.split(',')[0]
                : new RegExp(groupBy.name).exec(monitor.label)?.[1]
            return group ? { ...monitor, group } : monitor
          })
    const wanted = name === undefined ? undefined : new RegExp(name)
    return grouped
      .filter(
        (monitor) =>
          (groups === undefined || groups.includes(monitor.group ?? '')) &&
          (wanted === undefined || wanted.test(monitor.label)) &&
          (!notUp || monitor.state !== 'ok'),
      )
      .map(({ tags: _tags, ...item }) => item)
  },
})
