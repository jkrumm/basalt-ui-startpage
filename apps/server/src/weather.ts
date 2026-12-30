/**
 * The weather where the reader is, behind `/api/weather/:source?lat=&lon=`, for a source with `here` on. The point is
 * rounded to 0.1 degree before anything else happens with it, lives in memory alone and is never logged or written
 * down: no message here holds it.
 */
import { type GuardedHttp, type SourceConfig, type WeatherItem } from 'basalt-ui-startpage/core'
import {
  guardedFetch,
  OPEN_METEO_ORIGIN,
  openMeteoSettingsOf,
  openMeteoSource,
  readForecasts,
} from 'basalt-ui-startpage/node'

const HELD_FOR_MS = 15 * 60_000
/** The most points kept at once. */
export const POINTS_MAX = 50
/** The most requests upstream in an hour, whoever asks. */
export const UPSTREAM_PER_HOUR = 60
const HOUR_MS = 3_600_000
const TIMEOUT_MS = 5_000

export type Here =
  | { readonly status: 200; readonly item: WeatherItem }
  | { readonly status: 400 | 403 | 404 | 429 | 502; readonly detail: string }

type Held = { readonly until: number; readonly item: Promise<WeatherItem> }

/** A coordinate as the address writes it, rounded to a tenth of a degree. */
function coordinate(text: string | null, limit: number): number | undefined {
  if (text === null || !/^-?\d{1,3}(\.\d+)?$/.test(text)) return undefined
  const value = Number(text)
  // Adding zero turns -0 into 0, so one place is kept once.
  return Math.abs(value) <= limit ? Math.round(value * 10) / 10 + 0 : undefined
}

export function createWeather(deps: {
  readonly source: (id: string) => SourceConfig | undefined
  readonly now: () => Date
  readonly http?: (signal: AbortSignal) => GuardedHttp
}) {
  const {
    source,
    now,
    http = (signal) =>
      guardedFetch({ connection: undefined, publicOrigins: [OPEN_METEO_ORIGIN], signal }),
  } = deps
  const held = new Map<string, Held>()
  let asked: number[] = []

  async function ask(
    latitude: number,
    longitude: number,
    units: 'metric' | 'imperial',
  ): Promise<WeatherItem> {
    const place = { id: 'here', label: 'Here', latitude, longitude }
    const [item] = await readForecasts(http(AbortSignal.timeout(TIMEOUT_MS)), [place], units)
    if (item === undefined) throw new Error('Open-Meteo has no weather for this point')
    return item
  }

  return async (id: string, lat: string | null, lon: string | null): Promise<Here> => {
    const config = source(id)
    if (config?.type !== openMeteoSource.type) {
      return { status: 404, detail: 'No weather source of that name.' }
    }
    const settings = openMeteoSettingsOf(config)
    if (!settings?.here) {
      return { status: 403, detail: 'This source does not take the place of its reader.' }
    }
    const latitude = coordinate(lat, 90)
    const longitude = coordinate(lon, 180)
    if (latitude === undefined || longitude === undefined) {
      return { status: 400, detail: 'lat and lon have to be a point in degrees.' }
    }
    const { units } = settings
    const key = `${units} ${latitude} ${longitude}`
    const time = now().getTime()
    let entry = held.get(key)
    if (entry === undefined || entry.until <= time) {
      asked = asked.filter((at) => at > time - HOUR_MS)
      if (asked.length >= UPSTREAM_PER_HOUR) {
        return { status: 429, detail: 'Too many places were asked for; try again later.' }
      }
      asked.push(time)
      entry = { until: time + HELD_FOR_MS, item: ask(latitude, longitude, units) }
      held.delete(key)
      held.set(key, entry)
      const [oldest] = held.keys()
      if (held.size > POINTS_MAX && oldest !== undefined) held.delete(oldest)
    }
    try {
      return { status: 200, item: await entry.item }
    } catch (error) {
      if (held.get(key) === entry) held.delete(key)
      // What the guard and the reader throw names no address and no point.
      return { status: 502, detail: error instanceof Error ? error.message : 'no answer' }
    }
  }
}

export type Weather = ReturnType<typeof createWeather>
