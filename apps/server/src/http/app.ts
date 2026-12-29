/** The Elysia root. Everything arrives as an argument. */
import { healthRoutes, requestSpan } from 'basalt-server/elysia'
import type { Health } from 'basalt-server/lifecycle'
import { Elysia } from 'elysia'
import type { Page } from '../page.ts'
import { guard, type GuardOptions } from './guard.ts'
import { pageRoutes, type Paint } from './routes.ts'

export function createApp(deps: {
  readonly health: Health
  readonly page: Page
  readonly access: GuardOptions
  readonly recordPaint: (paint: Paint) => void
}) {
  return (
    new Elysia()
      // First: the span wraps the whole request. /health is probed every few seconds and traced never.
      .use(requestSpan({ ignorePaths: ['/health'] }))
      // Before every route: a refused request reaches none.
      .use(guard(deps.access))
      .use(healthRoutes(deps.health))
      .use(pageRoutes(deps))
  )
}
