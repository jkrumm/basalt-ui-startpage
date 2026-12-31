import { describe, expect, test } from 'bun:test'
import {
  dataSchemas,
  type GuardedHttp,
  type HttpRequest,
  type WeatherItem,
} from '../../src/core/index.ts'
import { readForecasts, sources } from '../../src/node/index.ts'
import recorded from './__fixtures__/open-meteo.json'

const PLACES = [
  { id: 'berlin', label: 'Berlin', latitude: 52.5, longitude: 13.4 },
  { id: 'reykjavik', label: 'Reykjavik', latitude: 64.1, longitude: -21.9 },
]

type Forecast = (typeof recorded)[number]

function answering(body: unknown, status = 200) {
  const asked: { address: string; request: HttpRequest }[] = []
  const http: GuardedHttp = (address, request = {}) => {
    asked.push({ address, request })
    return Promise.resolve({
      status,
      headers: { get: () => null },
      text: () => Promise.resolve(JSON.stringify(body)),
      json: () => Promise.resolve(body),
      bytes: () => Promise.resolve(new Uint8Array()),
    })
  }
  return { http, asked }
}

const copy = (): Forecast[] => structuredClone(recorded)

async function read(body: unknown, places = PLACES): Promise<WeatherItem[]> {
  return readForecasts(answering(body).http, places, 'metric')
}

describe('a recorded answer', () => {
  test('becomes one item per place, in their order', async () => {
    const items = await read(recorded)
    expect(dataSchemas.weather.parse(items)).toEqual(items)
    expect(items.map(({ id, zone }) => [id, zone])).toEqual([
      ['berlin', 'Europe/Berlin'],
      ['reykjavik', 'Atlantic/Reykjavik'],
    ])
    const [berlin] = items
    expect(berlin?.now).toEqual({
      temperature: 8.5,
      feels: 4.6,
      condition: 'light-rain',
      daylight: true,
      wind: { speed: 19.4, direction: 220 },
    })
    expect([berlin?.hours.length, berlin?.days.length]).toEqual([48, 8])
    expect(berlin?.hours[0]?.time).toBe(
      new Date((recorded[0]?.hourly.time[0] ?? 0) * 1000).toISOString(),
    )
    expect(berlin?.credit?.link).toBe('https://open-meteo.com/')
  })

  test('is asked for all places at once, in unix time and in the units of the file', async () => {
    const { http, asked } = answering(recorded)
    await readForecasts(http, PLACES, 'imperial')
    expect(asked).toHaveLength(1)
    expect(asked[0]?.address).toBe('https://api.open-meteo.com/v1/forecast')
    expect(asked[0]?.request.query).toMatchObject({
      latitude: '52.5,64.1',
      longitude: '13.4,-21.9',
      timeformat: 'unixtime',
      timezone: 'auto',
      temperature_unit: 'fahrenheit',
      wind_speed_unit: 'mph',
      precipitation_unit: 'inch',
    })
  })

  test('has no number for a condition, also for a code nobody knows', async () => {
    const body = copy()
    body[0]!.current.weather_code = 42
    body[0]!.hourly.weather_code[0] = 1234
    const [item] = await read(body)
    expect([item?.now.condition, item?.hours[0]?.condition]).toEqual(['unknown', 'unknown'])
  })

  test('leaves out an hour without a temperature and a value that is missing', async () => {
    const body = copy()
    const hourly = body[0]!.hourly
    ;(hourly.temperature_2m as (number | null)[])[1] = null
    ;(hourly.precipitation_probability as (number | null)[])[0] = null
    const [item] = await read(body)
    expect(item?.hours).toHaveLength(47)
    expect(item?.hours[0]).not.toHaveProperty('rainChance')
    expect(item?.hours[1]?.time).toBe(new Date(hourly.time[2]! * 1000).toISOString())
  })

  test('keeps hours and days across a clock change', async () => {
    // Europe/Berlin goes to summer time on 2030-03-31 at 01:00 UTC. Open-Meteo counts its days by one offset.
    const offset = 3600
    const from = Date.parse('2030-03-30T23:00:00Z') / 1000
    const body = copy().slice(0, 1)
    const forecast = body[0]!
    forecast.utc_offset_seconds = offset
    forecast.hourly.time = forecast.hourly.time.map((_, at) => from + at * 3600)
    forecast.daily.time = forecast.daily.time.map((_, at) => from + at * 86_400)
    const [item] = await read(body, PLACES.slice(0, 1))
    const hours = item?.hours.map(({ time }) => Date.parse(time)) ?? []
    expect(hours.slice(1).every((time, at) => time - hours[at]! === 3_600_000)).toBe(true)
    expect(item?.days.slice(0, 3).map(({ date }) => date)).toEqual([
      '2030-03-31',
      '2030-04-01',
      '2030-04-02',
    ])
  })

  test('fails on a status and on what is no forecast', async () => {
    await expect(readForecasts(answering({}, 429).http, PLACES, 'metric')).rejects.toThrow(
      'Open-Meteo answered 429',
    )
    await expect(read({ error: true })).rejects.toThrow('not a forecast')
    await expect(read(recorded.slice(0, 1))).rejects.toThrow('not a forecast')
  })
})

test('a place without a temperature is said to be missing', async () => {
  const body = copy()
  ;(body[1]!.current as { temperature_2m: number | null }).temperature_2m = null
  const source = sources.find(({ type }) => type === 'open-meteo')!
  const said: string[] = []
  const items = await source.fetch({
    signal: new AbortController().signal,
    timeoutMs: 5000,
    partial: (message) => said.push(message),
    shared: (ask) => ask(),
    http: answering(body).http,
    now: new Date(),
    settings: { places: PLACES, units: 'metric', here: false },
    shape: 'weather',
    connection: undefined,
  })
  expect(items).toHaveLength(1)
  expect(items[0]).not.toHaveProperty('here')
  expect(said).toEqual(['1 of 2 places have no weather'])
})

test('a source with here on says so on its items', async () => {
  const source = sources.find(({ type }) => type === 'open-meteo')!
  const items = await source.fetch({
    signal: new AbortController().signal,
    timeoutMs: 5000,
    partial: () => {},
    shared: (ask) => ask(),
    http: answering(recorded).http,
    now: new Date(),
    settings: { places: PLACES, units: 'metric', here: true },
    shape: 'weather',
    connection: undefined,
  })
  expect(items).toMatchObject([{ here: true }, { here: true }])
})
