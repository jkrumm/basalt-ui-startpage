/** A clock and its timers that move only when the test says so, and fake sources. */
import {
  defineSource,
  widgets,
  createRegistry,
  type ListItem,
  type SourceConfig,
} from 'basalt-ui-startpage/core'
import { manualClock } from 'basalt-server/test'
import { z } from 'zod'
import { createHistory, type History } from '../src/history.ts'
import type { LoadedPage } from '../src/page.ts'
import { createPage } from '../src/page.ts'
import type { CollectorDeps, Saved } from '../src/collector.ts'
import type { Schedule } from '../src/schedule.ts'

export const START = '2030-01-01T00:00:00.000Z'

/** Lets every settled promise run. */
export const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

export function fakeTime() {
  const clock = manualClock(START)
  const timers = new Set<{ due: number; run: () => void }>()
  const schedule: Schedule = (run, ms) => {
    const timer = { due: clock.now().getTime() + ms, run }
    timers.add(timer)
    return () => void timers.delete(timer)
  }
  return {
    now: clock.now,
    schedule,
    /** Moves the clock, running each timer at its own time. */
    async pass(ms: number) {
      const end = clock.now().getTime() + ms
      for (;;) {
        await settle()
        const [first] = [...timers].toSorted((a, b) => a.due - b.due)
        if (first === undefined || first.due > end) break
        timers.delete(first)
        clock.advance(Math.max(0, first.due - clock.now().getTime()))
        first.run()
      }
      clock.advance(end - clock.now().getTime())
      await settle()
    },
  }
}

export const items = (label: string): ListItem[] => [{ id: 'a', label }]

/** A list source whose answer the test decides, call by call. */
export function fakeSource(type: string, answer: () => Promise<readonly ListItem[]>) {
  const calls: AbortSignal[] = []
  return {
    calls,
    definition: defineSource({
      type,
      shapes: ['list'],
      settings: z.object({ note: z.string().optional() }),
      every: '10s',
      example: { type },
      fetch({ signal }) {
        calls.push(signal)
        return answer()
      },
    }),
  }
}

export function pageOf(sources: Record<string, SourceConfig>, rev = 'r1'): LoadedPage {
  return {
    dashboard: {
      apiVersion: 'startpage/v1',
      sources,
      pages: [{ id: 'home', sections: [] }],
    },
    connections: { apiVersion: 'startpage/v1', connections: {} },
    rev,
    problems: [],
  }
}

export function testPage(
  definitions: ReturnType<typeof fakeSource>[],
  time: ReturnType<typeof fakeTime>,
  options: {
    restored?: ReadonlyMap<string, Saved>
    save?: (sources: () => Record<string, Saved>) => void
    history?: History
    http?: CollectorDeps['http']
  } = {},
) {
  const registry = createRegistry({
    sources: definitions.map((source) => source.definition),
    widgets,
  })
  return createPage({
    definitions: registry.sources,
    widgets: registry.widgets,
    http: options.http ?? (() => () => Promise.reject(new Error('no network in a test'))),
    restored: options.restored ?? new Map(),
    now: time.now,
    schedule: time.schedule,
    save: options.save ?? (() => {}),
    history:
      options.history ??
      createHistory({ schedule: time.schedule, now: time.now, report: () => {} }),
  })
}
