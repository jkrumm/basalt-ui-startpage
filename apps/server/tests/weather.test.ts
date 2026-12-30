import { createHealth } from 'basalt-server/lifecycle'
import { openMeteoSource } from 'basalt-ui-startpage/node'
import type { GuardedHttp, HttpRequest, SourceConfig } from 'basalt-ui-startpage/core'
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { createApp } from '../src/http/app.ts'
import { createWeather, POINTS_MAX, UPSTREAM_PER_HOUR } from '../src/weather.ts'
import recorded from '../../../packages/basalt-ui-startpage/tests/node/__fixtures__/open-meteo.json'
import { fakeTime, pageOf, testPage } from './fakes.ts'

const PLACES = [{ id: 'berlin', label: 'Berlin', latitude: 52.5, longitude: 13.4 }]
const sources: Record<string, SourceConfig> = {
  weather: { type: 'open-meteo', places: PLACES, here: true },
  fixed: { type: 'open-meteo', places: PLACES },
}

function upstream(status = 200) {
  const asked: HttpRequest[] = []
  const state = { status }
  const http: GuardedHttp = (_address, request = {}) => {
    asked.push(request)
    return Promise.resolve({
      status: state.status,
      headers: { get: () => null },
      text: () => Promise.resolve(''),
      json: () => Promise.resolve(recorded[0]),
      bytes: () => Promise.resolve(new Uint8Array()),
    })
  }
  return { asked, state, http: () => http }
}

function setup(status?: number) {
  const time = fakeTime()
  const far = upstream(status)
  const weather = createWeather({ source: (id) => sources[id], now: time.now, http: far.http })
  return { time, weather, ...far }
}

describe('the weather where the reader is', () => {
  test('rounds the point to a tenth of a degree before it asks', async () => {
    const { weather, asked } = setup()
    const here = await weather('weather', '52.123456', '-0.04999')
    expect(here).toMatchObject({ status: 200, item: { id: 'here', zone: 'Europe/Berlin' } })
    expect(asked[0]?.query).toMatchObject({ latitude: '52.1', longitude: '0' })
  })

  test('refuses a source without here, another type and no point', async () => {
    const { weather, asked } = setup()
    expect((await weather('fixed', '52', '13')).status).toBe(403)
    expect((await weather('nothing', '52', '13')).status).toBe(404)
    for (const [lat, lon] of [
      [null, '13'],
      ['', '13'],
      ['91', '13'],
      ['52', '181'],
      ['x', '1'],
    ]) {
      expect((await weather('weather', lat ?? null, lon ?? null)).status).toBe(400)
    }
    expect(asked).toHaveLength(0)
  })

  test('keeps an answer for a quarter of an hour', async () => {
    const { weather, asked, time } = setup()
    await weather('weather', '52.11', '13')
    await weather('weather', '52.14', '13')
    expect(asked).toHaveLength(1)
    await time.pass(16 * 60_000)
    await weather('weather', '52.11', '13')
    expect(asked).toHaveLength(2)
  })

  test('keeps only so many points, the oldest one first to go', async () => {
    const { weather, asked } = setup()
    for (let at = 0; at <= POINTS_MAX; at += 1) await weather('weather', String(at / 10), '13')
    await weather('weather', '0.1', '13')
    expect(asked).toHaveLength(POINTS_MAX + 1)
    await weather('weather', '0', '13')
    expect(asked).toHaveLength(POINTS_MAX + 2)
  })

  test('asks upstream only so often in an hour', async () => {
    const { weather, asked, time } = setup()
    for (let at = 0; at < UPSTREAM_PER_HOUR; at += 1) {
      expect((await weather('weather', String(at / 10), '13')).status).toBe(200)
    }
    expect((await weather('weather', '80', '13')).status).toBe(429)
    expect(asked).toHaveLength(UPSTREAM_PER_HOUR)
    await time.pass(3_600_001)
    expect((await weather('weather', '80', '13')).status).toBe(200)
  })

  test('says that upstream failed and asks again', async () => {
    const { weather, state } = setup(500)
    expect(await weather('weather', '52', '13')).toEqual({
      status: 502,
      detail: 'Open-Meteo answered 500',
    })
    state.status = 200
    expect((await weather('weather', '52', '13')).status).toBe(200)
  })
})

test('an upstream that fails keeps the last forecast of the source', async () => {
  const time = fakeTime()
  const answers = upstream()
  const source = {
    ...openMeteoSource,
    fetch: (context: Parameters<typeof openMeteoSource.fetch>[0]) =>
      openMeteoSource.fetch({ ...context, http: answers.http() }),
  }
  const page = testPage([{ calls: [], definition: source as never }], time)
  page.load(pageOf({ fixed: { type: 'open-meteo', places: PLACES } }))
  page.start()
  await time.pass(0)
  const before = page.snapshot().sources['fixed']
  expect(before?.state).toBe('fresh')
  answers.state.status = 500
  await time.pass(16 * 60_000)
  const after = page.snapshot().sources['fixed']
  expect(after).toMatchObject({ state: 'error', error: 'Open-Meteo answered 500' })
  expect(after?.data).toEqual(before?.data ?? [])
  page.stop()
})

describe('the route', () => {
  const written: string[] = []
  const spies: { mockRestore(): void }[] = []
  afterEach(() => spies.splice(0).forEach((spy) => spy.mockRestore()))

  test('answers one item, stores nothing of the point and writes no line with it', async () => {
    const note = (...parts: unknown[]) => {
      written.push(parts.map(String).join(' '))
      return true
    }
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      spies.push(spyOn(console, method).mockImplementation(note as () => void))
    }
    spies.push(spyOn(process.stdout, 'write').mockImplementation(note))
    spies.push(spyOn(process.stderr, 'write').mockImplementation(note))

    const time = fakeTime()
    const saved: unknown[] = []
    const page = testPage([{ calls: [], definition: openMeteoSource as never }], time, {
      save: (records) => saved.push(records()),
    })
    page.load(pageOf(sources))
    const far = upstream()
    const app = createApp({
      health: createHealth('abc'),
      page,
      access: { token: undefined, allowedHosts: [], allowedOrigins: [] },
      recordPaint: () => {},
      client: [],
      weather: createWeather({ source: page.source, now: time.now, http: far.http }),
    })
    const get = (path: string) => app.handle(new Request(`http://localhost${path}`))

    const ok = await get('/api/weather/weather?lat=52.3456&lon=13.6543')
    expect([ok.status, ok.headers.get('cache-control')]).toEqual([200, 'no-store'])
    expect(await ok.json()).toMatchObject({ id: 'here', units: 'metric' })
    far.state.status = 503
    const failed = await get('/api/weather/weather?lat=48.7654&lon=2.3456')
    const refused = await get('/api/weather/fixed?lat=48.7654&lon=2.3456')
    expect([failed.status, refused.status]).toEqual([502, 403])

    const seen = [...written, JSON.stringify(saved), await failed.text(), await refused.text()]
    for (const part of ['52.3', '13.6', '13.7', '48.7', '48.8', '2.3456']) {
      expect(seen.join('\n')).not.toContain(part)
    }
    page.stop()
  })
})
