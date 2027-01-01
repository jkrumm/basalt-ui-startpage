import { z } from 'zod'
import { createRegistry, defineSource, widgets } from '../../src/core/index.ts'

const map = z.string().min(1)

/** Source types as the page needs them; none of them reads anything. */
export const registry = createRegistry({
  sources: [
    defineSource({
      type: 'http',
      shapes: ['status', 'machine', 'meter', 'stat', 'list', 'quote', 'row'],
      connection: { types: ['http'] },
      settings: z.object({ path: z.string().startsWith('/'), map }),
      every: '60s',
      example: { type: 'http', use: 'queue', path: '/v1/jobs', shape: 'list', map: 'jobs[]' },
      fetch: () => Promise.resolve([]),
    }),
    defineSource({
      type: 'uptime-kuma',
      shapes: ['status'],
      connection: { types: ['uptime-kuma'] },
      settings: z.object({ groups: z.array(z.string()).optional() }),
      every: '60s',
      example: { type: 'uptime-kuma', use: 'monitor' },
      fetch: () => Promise.resolve([{ id: 'wiki', label: 'Wiki', state: 'ok' }]),
    }),
    defineSource({
      type: 'clickhouse',
      shapes: ['machine', 'stat'],
      connection: { types: ['clickhouse'] },
      settings: z.object({ preset: z.enum(['hosts', 'errors']) }),
      every: '60s',
      example: { type: 'clickhouse', use: 'telemetry', preset: 'hosts', shape: 'machine' },
      fetch: () => Promise.resolve([]),
    }),
    defineSource({
      type: 'command',
      shapes: ['meter', 'stat', 'list'],
      connection: { types: ['command'] },
      settings: z.object({ map }),
      every: '5m',
      example: { type: 'command', use: 'limits', shape: 'meter', map: 'limits[]' },
      fetch: () => Promise.resolve([]),
    }),
    defineSource({
      type: 'feed',
      shapes: ['list'],
      settings: z.object({ feeds: z.array(z.string()).min(1) }),
      every: '15m',
      example: { type: 'feed', feeds: ['https://news.example.com/feed.xml'] },
      fetch: () => Promise.resolve([]),
    }),
    defineSource({
      type: 'open-meteo',
      shapes: ['weather'],
      settings: z.object({ places: z.array(z.unknown()).min(1) }),
      every: '15m',
      example: { type: 'open-meteo', places: [{}] },
      fetch: () => Promise.resolve([]),
    }),
  ],
  widgets,
})
