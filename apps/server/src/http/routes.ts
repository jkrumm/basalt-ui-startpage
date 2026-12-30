/** The page's own routes. None of them takes an upstream address: a browser asks by source id. */
import { optionalJson, problemResponse, sseResponse } from 'basalt-server/elysia'
import { paintSchema, type Paint } from 'basalt-ui-startpage/core'
import { Elysia } from 'elysia'
import { createIcons } from 'basalt-ui-startpage/node'
import { createImages, type Images } from '../images.ts'
import type { Numbered, Page } from '../page.ts'
import { createWeather, type Weather } from '../weather.ts'

/** How long a client waits before it connects again. */
const RETRY_MS = 2000

export type { Paint }

function frame({ id, event }: Numbered) {
  return { id, data: event }
}

// A picture is the server's own answer to the browser: nothing in it may run, whatever an upstream sent.
const PICTURE_HEADERS = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
}

export function pageRoutes({
  page,
  recordPaint,
  images = createImages({ snapshot: page.snapshot, now: () => new Date() }),
  weather = createWeather({ source: page.source, now: () => new Date() }),
}: {
  readonly page: Page
  readonly recordPaint: (paint: Paint) => void
  readonly images?: Images | undefined
  readonly weather?: Weather | undefined
}) {
  const icon = createIcons()

  return new Elysia()
    .get('/api/icons/:name', async ({ params }) => {
      const svg = await icon(params.name)
      if (svg === undefined) return new Response(null, { status: 404 })
      return new Response(svg, {
        headers: {
          ...PICTURE_HEADERS,
          'content-type': 'image/svg+xml; charset=utf-8',
          // Private: the page may be behind a token.
          'cache-control': 'private, max-age=604800',
        },
      })
    })
    .get('/api/images/:source', async ({ params, request }) => {
      const item = new URL(request.url).searchParams.get('item')
      const picture = item === null ? undefined : await images(params.source, item)
      if (picture === undefined) return new Response(null, { status: 404 })
      return new Response(picture.body, {
        headers: {
          ...PICTURE_HEADERS,
          'content-type': picture.type,
          'cache-control': 'private, max-age=86400',
        },
      })
    })
    .get('/api/weather/:source', async ({ params, request }) => {
      // Read here and not by a schema: a refusal of one would quote the point.
      const query = new URL(request.url).searchParams
      const here = await weather(params.source, query.get('lat'), query.get('lon'))
      const headers = { 'cache-control': 'no-store' }
      if (here.status === 200) return Response.json(here.item, { headers })
      const { status, detail } = here
      return problemResponse(
        { status, type: 'weather', title: 'No weather for this point', detail },
        headers,
      )
    })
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
