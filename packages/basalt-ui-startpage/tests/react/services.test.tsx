import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { seedPage, type Envelope, type StatusItem } from '../../src/core/index.ts'
import { sentence } from '../../src/react/index.ts'
import { alertsOf, inOrder } from '../../src/react/widgets/services-model.ts'
import { ServicesCard } from '../../src/react/widgets/services.tsx'

const NOW = new Date('2030-01-01T12:00:00Z')
const { sources } = seedPage(NOW).snapshot
const status = (id: string) => sources[id] as Envelope<'status'>
const tab = (label: string, source: string) => ({ label, source, envelope: status(source) })
const tabs = [
  tab('Alder', 'alder-services'),
  tab('Birch', 'birch-services'),
  tab('Cedar', 'cedar-services'),
]
const up = (envelope: Envelope<'status'>) =>
  ({
    ...envelope,
    data: (envelope.data ?? []).map((item) => ({ ...item, state: 'ok' as const })),
  }) as Envelope<'status'>

const draw = (monitors: Envelope<'status'>, listed = tabs) =>
  renderToStaticMarkup(
    <ServicesCard title="Running" envelope={monitors} tabs={listed} now={NOW.getTime()} />,
  )

/** The words of each tab, its count included. */
const tabWords = (markup: string) =>
  [...markup.matchAll(/<button[^>]*aria-pressed[^>]*>(.*?)<\/button>/g)].map(([, inner]) =>
    inner!.replace(/<[^>]*>/g, ''),
  )

describe('the card of services', () => {
  test('a service that is off counts on its tab and on alerts, and nowhere else', () => {
    expect(tabWords(draw(status('apps')))).toEqual(['Alerts1', 'Alder', 'Birch', 'Cedar1'])
  })

  test('with nothing off no tab has a count, and one line says so', () => {
    const quiet = tabs.map((one) => ({ ...one, envelope: up(one.envelope) }))
    const markup = draw(up(status('apps')), quiet)
    expect(tabWords(markup)).toEqual(['Alerts', 'Alder', 'Birch', 'Cedar'])
    expect(markup).toContain('Nothing is off')
  })

  test('a source that could not be read is said, never that nothing is off', () => {
    const quiet = tabs.map((one) => ({ ...one, envelope: up(one.envelope) }))
    quiet[1]!.envelope = { ...quiet[1]!.envelope, state: 'error', error: 'refused' }
    const markup = draw(up(status('apps')), quiet)
    expect(markup).toContain('Birch not read: refused')
    expect(markup).not.toContain('Nothing is off')
  })

  test('the tabs stay while the monitors have nothing to give', () => {
    const failed = { ...status('apps'), state: 'error', data: null, at: null, error: 'refused' }
    for (const monitors of [
      failed as Envelope<'status'>,
      { ...status('apps'), data: [] } as Envelope<'status'>,
    ]) {
      expect(tabWords(draw(monitors))).toEqual(['Alerts1', 'Alder', 'Birch', 'Cedar1'])
      // What the hosts report is drawn whatever the monitors gave.
      expect(draw(monitors)).toContain('Mealie')
    }
  })

  test('never says nothing is off while a source is stale or has not answered', () => {
    const quiet = tabs.map((one) => ({ ...one, envelope: up(one.envelope) }))
    const stale = quiet.with(1, {
      ...quiet[1]!,
      envelope: { ...quiet[1]!.envelope, state: 'stale' } as Envelope<'status'>,
    })
    expect(draw(up(status('apps')), stale)).not.toContain('Nothing is off')
    const loading = { ...status('apps'), state: 'loading', data: null, at: null, error: null }
    expect(draw(loading as Envelope<'status'>, quiet)).not.toContain('Nothing is off')
  })

  test('only the open tab is drawn', () => {
    expect(draw(status('apps'))).not.toContain('Jellyfin')
  })

  test('alerts hold each service once, with its tab, and one only the monitors know', () => {
    const only: StatusItem = { id: 'site', label: 'Site', state: 'warn' }
    const alerts = alertsOf([...(status('apps').data ?? []), only], tabs)
    expect(alerts.map(({ item, tab: of }) => [item.id, of])).toEqual([
      ['mealie', 'Cedar'],
      ['site', undefined],
    ])
  })

  test('a service stopped on purpose stands last and is not an alert', () => {
    const items = status('cedar-services').data ?? []
    expect(inOrder(items).at(-1)?.state).toBe('paused')
    expect(inOrder(items)[0]?.id).toBe('mealie')
    expect(alertsOf([], tabs).map(({ item }) => item.id)).toEqual(['mealie'])
  })

  test('the sentence names a service listed twice once', () => {
    const said = sentence(seedPage(NOW).snapshot, {
      time: (at) => new Date(at).toISOString().slice(11, 16),
      day: (at) => new Date(at).toISOString().slice(0, 10),
    })
    expect(said).toBe('Mealie down since 11:18')
  })
})
