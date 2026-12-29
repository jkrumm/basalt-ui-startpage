/**
 * The invented page as a running one: a server with no files yet shows it. Each of its sources answers with its part of
 * the seed, as if it had just been read.
 */
import { defineSource, seedPage, SHAPES, type Snapshot } from 'basalt-ui-startpage/core'
import { z } from 'zod'
import type { LoadedPage } from './page.ts'

export const inventedSource = defineSource({
  type: 'invented',
  shapes: SHAPES,
  settings: z.object({ source: z.string() }),
  every: '60s',
  example: { type: 'invented', source: 'apps', shape: 'status' },
  fetch({ now, settings }) {
    const envelope: Snapshot['sources'][string] | undefined =
      seedPage(now).snapshot.sources[settings.source]
    return Promise.resolve(envelope?.data ?? [])
  },
})

export function inventedPage(now: Date): LoadedPage {
  const { dashboard, snapshot } = seedPage(now)
  const sources = Object.fromEntries(
    Object.entries(snapshot.sources).map(([id, { shape }]) => {
      const { every, staleAfter } = dashboard.sources[id] ?? {}
      const clock = { ...(every && { every }), ...(staleAfter && { staleAfter }) }
      return [id, { type: inventedSource.type, source: id, shape, ...clock }]
    }),
  )
  return {
    dashboard: { ...dashboard, sources },
    connections: { apiVersion: dashboard.apiVersion, connections: {} },
    rev: snapshot.rev,
    problems: [],
  }
}
