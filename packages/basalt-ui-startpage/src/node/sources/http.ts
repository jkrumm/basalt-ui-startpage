/** Any JSON address of a connection, mapped into a shape. */
import { defineSource, SHAPES } from '../../core/index.ts'
import { mapAnswer } from './map.ts'
import { httpSettings } from '../../core/sources.ts'

export const httpSource = defineSource({
  type: 'http',
  shapes: SHAPES,
  connection: { types: ['http'] },
  settings: httpSettings,
  every: '60s',
  example: {
    type: 'http',
    use: 'queue',
    path: '/v1/jobs',
    shape: 'list',
    map: 'jobs[].{id: id, label: title, value: state}',
  },
  requestOf: ({ path, query, method, body }) => ({ path, query, method, body }),
  async fetch({ http, shared, settings: { path, query, method, body, map }, shape }) {
    const json = await shared(async () => {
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
      return answer.json()
    })
    return mapAnswer(json, map, shape)
  },
})
