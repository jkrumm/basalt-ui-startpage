/** The Elysia root. Everything arrives as an argument. */
import { healthRoutes, requestSpan } from 'basalt-server/elysia'
import type { Health } from 'basalt-server/lifecycle'
import { Elysia } from 'elysia'
import type { Page } from '../page.ts'
import { guard, type GuardOptions } from './guard.ts'
import type { Weather } from '../weather.ts'
import { pageRoutes, type Paint } from './routes.ts'
import { staticRoutes, type ClientFile } from './static.ts'

export function createApp(deps: {
  readonly health: Health
  readonly page: Page
  readonly access: GuardOptions
  readonly recordPaint: (paint: Paint) => void
  /** Left out: one that asks Open-Meteo. */
  readonly weather?: Weather
  /** The built client; empty serves the API alone. */
  readonly client: readonly ClientFile[]
}) {
  return (
    new Elysia()
      // First: the span wraps the whole request. /health is probed every few seconds and traced never.
      .use(requestSpan({ ignorePaths: ['/health'] }))
      // Before every route: a refused request reaches none.
      .use(guard(deps.access))
      .use(healthRoutes(deps.health))
      .use(pageRoutes(deps))
      .use(staticRoutes(deps.client))
  )
}
