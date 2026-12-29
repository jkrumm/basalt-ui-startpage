/** The page's own routes. None of them takes an upstream address: a browser asks by source id. */
import { optionalJson, sseResponse } from 'basalt-server/elysia'
import { Elysia } from 'elysia'
import { z } from 'zod'
import type { Numbered, Page } from '../page.ts'

/** How long a client waits before it connects again. */
const RETRY_MS = 2000

export const paintSchema = z.object({
  /** From the start of the navigation to the first content. */
  ms: z.number().min(0).max(600_000),
  device: z.enum(['phone', 'tablet', 'desk', 'wide']),
})
export type Paint = z.infer<typeof paintSchema>

function frame({ id, event }: Numbered) {
  return { id, data: event }
}

export function pageRoutes({
  page,
  recordPaint,
}: {
  readonly page: Page
  readonly recordPaint: (paint: Paint) => void
}) {
  return new Elysia()
    .get('/api/snapshot', ({ request }) => {
      const body = JSON.stringify(page.snapshot())
      const etag = `"${new Bun.CryptoHasher('sha256').update(body).digest('base64url')}"`
      const headers = { etag, 'cache-control': 'no-cache' }
      // A proxy may weaken the tag it hands back.
      const known = request.headers
        .get('if-none-match')
        ?.replaceAll('W/', '')
        .split(/\s*,\s*/)
      if (known?.includes(etag)) return new Response(null, { status: 304, headers })
      return new Response(body, {
        headers: { ...headers, 'content-type': 'application/json; charset=utf-8' },
      })
    })
    .get('/api/events', ({ request }) =>
      sseResponse(
        async function* events(signal) {
          // Listen first: what changes while the backlog goes out is not lost, at worst sent twice.
          const live = page.subscribe(signal)
          try {
            for (const item of page.since(request.headers.get('last-event-id'))) yield frame(item)
            for await (const item of live.items) yield frame(item)
          } finally {
            live.close()
          }
        },
        { signal: request.signal, retryMs: RETRY_MS },
      ),
    )
    .post(
      '/api/paint',
      // A beacon sends JSON as text/plain.
      { parse: optionalJson, body: paintSchema },
      ({ body }) => {
        recordPaint(body)
        return new Response(null, { status: 204 })
      },
    )
}
