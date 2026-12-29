/** Any JSON address of a connection, mapped into a shape. */
import { z } from 'zod'
import { defineSource, SHAPES } from '../../core/index.ts'
import { mapAnswer, mapSchema } from './map.ts'

const settings = z
  .object({
    path: z
      .string()
      .regex(/^\//, 'must start with /')
      .optional()
      .describe('Joined to the url of the connection; left out, the url itself is read'),
    query: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .optional()
      .describe('Parameters of the address'),
    method: z.enum(['GET', 'POST']).default('GET'),
    body: z.json().optional().describe('Sent as JSON with POST'),
    map: mapSchema,
  })
  .superRefine(({ method, body }, context) => {
    if (method === 'GET' && body !== undefined) {
      context.addIssue({ code: 'custom', path: ['body'], message: 'needs method: POST' })
    }
  })

export const httpSource = defineSource({
  type: 'http',
  shapes: SHAPES,
  connection: { types: ['http'] },
  settings,
  every: '60s',
  example: {
    type: 'http',
    use: 'queue',
    path: '/v1/jobs',
    shape: 'list',
    map: 'jobs[].{id: id, label: title, value: state}',
  },
  async fetch({ http, settings: { path, query, method, body, map }, shape }) {
    const answer = await http(path ?? '', {
      method,
      ...(query !== undefined && {
        query: Object.fromEntries(Object.entries(query).map(([key, value]) => [key, `${value}`])),
      }),
      ...(body !== undefined && { body }),
    })
    if (answer.status < 200 || answer.status >= 300) {
      throw new Error(`the address answered ${answer.status}`)
    }
    return mapAnswer(await answer.json(), map, shape)
  },
})
