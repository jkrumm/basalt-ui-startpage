import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterEach, describe, expect, test } from 'bun:test'
import { seedPage, type Envelope, type Incident, type StatusItem } from '../../src/core/index.ts'
import { daysOf } from '../../src/react/widgets/uptime-model.ts'

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register()
// After the DOM is there: the library looks for one when it loads.
const { act, cleanup, fireEvent, render } = await import('@testing-library/react')
const { UptimeWidget } = await import('../../src/react/index.ts')

afterEach(cleanup)

// By the clock of whoever runs this, as the reader's days are.
const at = (day: number, hour: number, minute = 0) => new Date(2030, 0, day, hour, minute).getTime()
const NOW = at(10, 12)
const MINUTE = 60_000
/** The columns of the last days: today is the last of thirty. */
const column = (day: number) => 29 - (10 - day)

const off = (from: number, to: number | undefined, state: 'warn' | 'down' = 'down'): Incident => ({
  from: new Date(from).toISOString(),
  ...(to !== undefined && { to: new Date(to).toISOString() }),
  state,
})
const item = (id: string, incidents?: Incident[], series?: StatusItem['series']): StatusItem => ({
  id,
  label: id,
  state: 'ok',
  ...(incidents && { incidents }),
  ...(series && { series }),
})
const day = (items: StatusItem[], of: number) => daysOf(items, NOW)[column(of)]!

describe('the days of the uptime strips', () => {
  test('an incident across midnight counts on both days with its share', () => {
    const items = [item('wiki', [off(at(7, 23, 30), at(8, 0, 45))])]
    expect(day(items, 7).outages[0]?.apps[0]?.ms).toBe(30 * MINUTE)
    expect(day(items, 8).outages[0]?.apps[0]?.ms).toBe(45 * MINUTE)
    expect([day(items, 7).states[0], day(items, 8).states[0]]).toEqual(['down', 'down'])
    expect(day(items, 9).outages).toEqual([])
  })

  test('one that lasts goes to now, on every day since it began', () => {
    const items = [item('wiki', [off(at(9, 18), undefined)])]
    expect(day(items, 9).outages[0]).toMatchObject({ lasting: false, to: at(10, 0) })
    expect(day(items, 10).outages[0]).toMatchObject({ lasting: true, to: NOW })
    expect(day(items, 10).outages[0]?.apps[0]?.ms).toBe(12 * 60 * MINUTE)
  })

  test('two that overlap stand together, down and then the longer first; another stands alone', () => {
    const items = [
      item('git', [off(at(8, 10), at(8, 10, 20), 'warn'), off(at(8, 15), at(8, 15, 5))]),
      item('wiki', [off(at(8, 10, 10), at(8, 10, 40))]),
      item('mail', [off(at(8, 10, 30), at(8, 10, 35))]),
    ]
    const { outages } = day(items, 8)
    expect(outages.map((outage) => outage.apps.map((app) => app.id))).toEqual([
      ['wiki', 'mail', 'git'],
      ['git'],
    ])
    expect(outages[0]).toMatchObject({ from: at(8, 10), to: at(8, 10, 40) })
  })

  test('without incidents the state of the day names the app, with no length', () => {
    const series = [...Array<'ok'>(29).fill('ok'), 'down' as const]
    const today = day([item('wiki', undefined, series)], 10)
    expect(today.outages[0]?.apps).toEqual([{ id: 'wiki', label: 'wiki', state: 'down' }])
  })

  test('the incidents decide which day was off, the series counting from now', () => {
    const series = [...Array<'ok'>(28).fill('ok'), 'down' as const, 'down' as const]
    const items = [item('wiki', [off(at(10, 1), at(10, 2))], series)]
    expect([day(items, 9).states[0], day(items, 10).states[0]]).toEqual(['ok', 'down'])
  })

  test('a day without any reading is not said to be all up', () => {
    expect(day([item('wiki')], 8).unread).toBe(true)
  })
})

describe('the uptime widget', () => {
  test('focuses one day across all strips and names who was off then', async () => {
    const found = seedPage(new Date(NOW)).snapshot.sources['apps'] as Envelope<'status'>
    const { container } = render(<UptimeWidget title="Uptime" now={NOW} envelope={found} />)
    // The strips come with a chunk of their own.
    await act(() => import('../../src/react/widgets/uptime-days.tsx'))
    const target = container.querySelector('[data-startpage="strip"] [tabindex="0"]')!
    // The first press goes to today, six more to the seed's bad day.
    for (let press = 0; press < 7; press += 1) fireEvent.keyDown(target, { key: 'ArrowLeft' })

    const readout = container.querySelector('[data-startpage="day"]')!.textContent
    expect(readout).toContain('Jan 4')
    expect(readout).toContain('Giteadown47m')
    expect(readout).toContain('Nextclouddown40m')
    expect(readout).toContain('Grafanawarning12m')
    expect(readout?.indexOf('Gitea')).toBeLessThan(readout!.indexOf('Grafana'))
    for (const strip of container.querySelectorAll('[data-startpage="strip"]')) {
      expect(strip.querySelectorAll('[data-focused]').length).toBeGreaterThan(0)
    }
  })
})
