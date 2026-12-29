/** Local servers for the tests of the sources: each request is written down. */
type Handler = (request: Request, url: URL) => Response | Promise<Response>

export interface Seen {
  readonly path: string
  readonly method: string
  readonly headers: Headers
  readonly body: string
  readonly signal: AbortSignal
}

export function serve(handler: Handler) {
  const seen: Seen[] = []
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      const url = new URL(request.url)
      const { method, headers, signal } = request
      const body = await request.clone().text()
      seen.push({ path: `${url.pathname}${url.search}`, method, headers, body, signal })
      return handler(request, url)
    },
  })
  return {
    origin: `http://127.0.0.1:${server.port}`,
    port: server.port,
    seen,
    stop: () => server.stop(true),
  }
}

export type TestServer = ReturnType<typeof serve>
