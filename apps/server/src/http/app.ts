/** The Elysia root. Everything arrives as an argument. */
import { healthRoutes, requestSpan } from 'basalt-server/elysia'
import type { Health } from 'basalt-server/lifecycle'
import { Elysia } from 'elysia'

export function createApp(deps: { readonly health: Health }) {
  return (
    new Elysia()
      // First: the span wraps the whole request. /health is probed every few seconds and traced never.
      .use(requestSpan({ ignorePaths: ['/health'] }))
      .use(healthRoutes(deps.health))
  )
}
