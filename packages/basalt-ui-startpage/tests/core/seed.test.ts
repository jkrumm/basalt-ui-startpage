import { describe, expect, test } from 'bun:test'
import {
  checkPage,
  connectionsSchema,
  dashboardSchema,
  envelopeSchema,
  SHAPES,
  seedPage,
  snapshotEventSchema,
  snapshotSchema,
  SOURCE_STATES,
  widgets,
} from '../../src/core/index.ts'
import type { Envelope, MeterItem, StatusItem } from '../../src/core/index.ts'
import { registry } from './fixtures.ts'

const NOW = new Date('2030-03-01T09:00:00Z')

describe('the invented page', () => {
  for (const state of SOURCE_STATES) {
    test(`passes its own schemas in state ${state}`, () => {
      const seed = seedPage(NOW, state)
      expect(dashboardSchema.parse(seed.dashboard)).toEqual(seed.dashboard)
      expect(connectionsSchema.parse(seed.connections)).toEqual(seed.connections)
      expect(snapshotSchema.parse(seed.snapshot)).toEqual(seed.snapshot)
      expect(checkPage(seed.dashboard, seed.connections, registry)).toEqual([])

      const envelopes = Object.values(seed.snapshot.sources)
      expect(new Set(envelopes.map((envelope) => envelope.state))).toEqual(new Set([state]))
      if (state === 'fresh' || state === 'loading') return
      for (const { at, staleAfter } of envelopes) {
        if (at !== null) expect(NOW.getTime() - Date.parse(at)).toBeGreaterThan(staleAfter)
      }
    })
  }

  test('uses every shape and every widget type, and every source has an envelope', () => {
    const { dashboard, snapshot } = seedPage(NOW)
    const shapes = Object.values(snapshot.sources).map((envelope) => envelope.shape)
    expect(new Set(shapes)).toEqual(new Set(SHAPES))
    const types = snapshot.pages.flatMap((page) =>
      page.sections.flatMap((section) => section.widgets.map((widget) => widget.type)),
    )
    // The sample places the weather and the markets with its new arrangement (plan row sp-full).
    const later = new Set(['weather', 'markets'])
    const placed = widgets.map((widget) => widget.type).filter((type) => !later.has(type))
    expect(new Set(types)).toEqual(new Set(placed))
    expect(Object.keys(snapshot.sources)).toEqual(Object.keys(dashboard.sources))
  })

  test('holds four machines, four subscriptions and twenty apps in four groups, one of them down', () => {
    const { sources } = seedPage(NOW).snapshot
    const apps = sources['apps']?.data as StatusItem[]
    expect(apps).toHaveLength(20)
    const hosts = ['alder', 'birch', 'cedar'].map(
      (host) => sources[`${host}-services`]?.data as StatusItem[],
    )
    expect(hosts.flatMap((items) => items.filter((item) => item.state === 'ok'))).toHaveLength(19)
    expect(new Set(apps.map((app) => app.group)).size).toBe(4)
    expect(apps.filter((app) => app.state !== 'ok').map((app) => app.state)).toEqual(['down'])
    expect(sources['machines']?.data).toHaveLength(4)
    const limits = sources['limits']?.data as MeterItem[]
    expect(new Set(limits.map((limit) => limit.group)).size).toBe(4)

    const pinned = seedPage(NOW).snapshot.pages[0]?.sections[1]?.widgets[0]?.options['pinned']
    const ids = new Set(apps.map((app) => app.id))
    expect((pinned as string[]).filter((id) => !ids.has(id))).toEqual([])
  })

  test('is the same for the same date and never shared', () => {
    const first = seedPage(NOW)
    first.snapshot.pages.length = 0
    first.dashboard.pages.length = 0
    expect(seedPage(NOW)).toEqual(seedPage(new Date(NOW)))
    expect(seedPage(NOW).dashboard.pages).toHaveLength(1)
  })

  test('no setting of a source is in the snapshot', () => {
    const text = JSON.stringify(seedPage(NOW).snapshot)
    for (const setting of ['/v1/jobs', 'jobs[]', 'feed.xml', 'telemetry']) {
      expect(text).not.toContain(setting)
    }
  })
})

describe('the envelope', () => {
  const stat = seedPage(NOW).snapshot.sources['queue'] as Envelope<'stat'>
  const accepts = (envelope: unknown) => envelopeSchema.safeParse(envelope).success

  test('holds data of its shape and a cause only in state error', () => {
    expect(accepts(stat)).toBe(true)
    expect(accepts({ ...stat, shape: 'status' })).toBe(false)
    expect(accepts({ ...stat, error: 'x' })).toBe(false)
    expect(accepts({ ...stat, state: 'error', error: null })).toBe(false)
    expect(accepts({ ...stat, state: 'fresh', data: null })).toBe(false)
  })

  test('data of a failing source has its time', () => {
    const failing = { ...stat, state: 'error', error: 'no answer' }
    expect(accepts(failing)).toBe(true)
    expect(accepts({ ...failing, at: null })).toBe(false)
    expect(accepts({ ...failing, at: null, data: null })).toBe(true)
  })

  test('an event carries one envelope, or says that the page changed', () => {
    expect(snapshotEventSchema.safeParse({ type: 'page', rev: 'b' }).success).toBe(true)
    const event = { type: 'source', source: 'queue', envelope: stat }
    expect(snapshotEventSchema.parse(event)).toEqual(event as never)
  })
})
