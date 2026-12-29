/** Whether declared addresses answer, and how fast: for a page without a monitor. */
import { z } from 'zod'
import {
  defineSource,
  durationMs,
  durationSchema,
  iconSchema,
  idSchema,
  isWebLink,
  webLinkSchema,
} from '../../core/index.ts'
import type { GuardedHttp, StatusItem } from '../../core/index.ts'
import { Refused } from '../guarded-fetch.ts'

const target = z.strictObject({
  id: idSchema.describe('Unique in this source'),
  label: z.string().min(1).optional().describe('The id if left out'),
  url: z
    .string()
    .refine(
      (url) => url.startsWith('/') || (isWebLink(url) && URL.canParse(url)),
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

const settings = z.object({
  targets: z
    .array(target)
    .min(1)
    .max(50)
    .refine((targets) => new Set(targets.map(({ id }) => id)).size === targets.length, {
      message: 'two targets have one id',
    }),
  within: durationSchema
    .default('4s')
    .describe('An address that takes longer is down; keep it under the timeout of the source'),
})

const isFull = (url: string) => !url.startsWith('/')

async function probe(
  http: GuardedHttp,
  { id, label, url, expect, link, group, icon }: z.output<typeof target>,
  within: number,
): Promise<StatusItem & { refused?: Refused }> {
  const to = link ?? (isFull(url) ? url : undefined)
  const item = {
    id,
    label: label ?? id,
    ...(to !== undefined && { link: to }),
    ...(group !== undefined && { group }),
    ...(icon !== undefined && { icon }),
  }
  const from = performance.now()
  try {
    // A redirect is an answer: a sign-in in front of an app does not make it down.
    const { status } = await http(url, {
      statusOnly: true,
      signal: AbortSignal.timeout(within),
    })
    const up = expect === undefined ? status < 400 : status === expect
    return { ...item, state: up ? 'ok' : 'down', latency: Math.round(performance.now() - from) }
  } catch (error) {
    // A mistake in the files is not an app that is down.
    if (error instanceof Refused) return { ...item, state: 'unknown', refused: error }
    return { ...item, state: 'down' }
  }
}

export const probeSource = defineSource({
  type: 'probe',
  shapes: ['status'],
  connection: { types: ['http'], optional: true },
  settings,
  every: '60s',
  origins: ({ targets }) =>
    targets.filter(({ url }) => isFull(url)).map(({ url }) => new URL(url).origin),
  example: {
    type: 'probe',
    targets: [{ id: 'wiki', label: 'Wiki', url: 'https://wiki.example.com' }],
  },
  async fetch({ http, signal, partial, settings: { targets, within } }) {
    const items = await Promise.all(targets.map((each) => probe(http, each, durationMs(within))))
    // Cut off as a whole, the targets are not down: the read failed.
    if (signal.aborted) throw new Error('the request was ended')
    // A refused target is unknown beside the others, and the source says why.
    const refused = items.flatMap((item) => (item.refused ? [item.refused.message] : []))
    if (refused.length > 0) {
      const why = [...new Set(refused)].join('; ')
      partial(`${refused.length} of ${targets.length} targets refused: ${why}`)
    }
    return items.map(({ refused: _refused, ...item }) => item)
  },
})
