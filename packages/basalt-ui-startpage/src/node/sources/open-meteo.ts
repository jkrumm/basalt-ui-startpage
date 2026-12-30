/**
 * The forecast of Open-Meteo (https://open-meteo.com/en/docs), without a key. Free use is non-commercial, under 10,000
 * calls a day, with attribution (CC BY 4.0): every item carries the credit.
 */
import { z } from 'zod'
import {
  defineSource,
  ownSettings,
  SOURCE_KEYS,
  WEATHER_DAYS,
  WEATHER_HOURS,
} from '../../core/index.ts'
import type { GuardedHttp, SourceConfig, WeatherCondition, WeatherItem } from '../../core/index.ts'
import { openMeteoSettings, sourceSpecs } from '../../core/sources.ts'

export const OPEN_METEO_ORIGIN = 'https://api.open-meteo.com'
const ADDRESS = `${OPEN_METEO_ORIGIN}/v1/forecast`
const CREDIT = {
  text: 'Weather data by Open-Meteo.com (CC BY 4.0)',
  link: 'https://open-meteo.com/',
}

/** The WMO codes as Open-Meteo lists them. */
const CONDITIONS: Readonly<Record<number, WeatherCondition>> = {
  0: 'clear',
  1: 'mostly-clear',
  2: 'partly-cloudy',
  3: 'overcast',
  45: 'fog',
  48: 'fog',
  51: 'drizzle',
  53: 'drizzle',
  55: 'drizzle',
  56: 'freezing-drizzle',
  57: 'freezing-drizzle',
  61: 'light-rain',
  63: 'rain',
  65: 'heavy-rain',
  66: 'freezing-rain',
  67: 'freezing-rain',
  71: 'light-snow',
  73: 'snow',
  75: 'heavy-snow',
  77: 'light-snow',
  80: 'showers',
  81: 'showers',
  82: 'heavy-showers',
  85: 'snow-showers',
  86: 'snow-showers',
  95: 'thunderstorm',
  96: 'thunderstorm-hail',
  99: 'thunderstorm-hail',
}

const conditionOf = (code: number | null | undefined): WeatherCondition =>
  (typeof code === 'number' ? CONDITIONS[code] : undefined) ?? 'unknown'

const column = z.array(z.number().nullable()).optional()

const forecastSchema = z.object({
  timezone: z.string().min(1),
  utc_offset_seconds: z.number(),
  current: z.object({
    temperature_2m: z.number().nullable(),
    apparent_temperature: z.number().nullish(),
    weather_code: z.number().nullish(),
    is_day: z.number().nullish(),
    wind_speed_10m: z.number().nullish(),
    wind_direction_10m: z.number().nullish(),
  }),
  hourly: z.object({
    time: z.array(z.number()),
    temperature_2m: column,
    precipitation_probability: column,
    precipitation: column,
    weather_code: column,
    is_day: column,
  }),
  daily: z.object({
    time: z.array(z.number()),
    temperature_2m_min: column,
    temperature_2m_max: column,
    precipitation_probability_max: column,
    precipitation_sum: column,
    weather_code: column,
    sunrise: column,
    sunset: column,
  }),
})
type Forecast = z.output<typeof forecastSchema>

const CURRENT =
  'temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m,wind_direction_10m'
const HOURLY = 'temperature_2m,precipitation_probability,precipitation,weather_code,is_day'
const DAILY =
  'temperature_2m_min,temperature_2m_max,precipitation_probability_max,precipitation_sum,weather_code,sunrise,sunset'

export type Units = z.output<typeof openMeteoSettings>['units']
export type Place = z.output<typeof openMeteoSettings>['places'][number]

const iso = (seconds: number) => new Date(seconds * 1000).toISOString()

/** A value that is there, under its key. */
function kept<K extends string, V>(key: K, value: V | null | undefined): Partial<Record<K, V>> {
  return value === null || value === undefined ? {} : ({ [key]: value } as Record<K, V>)
}

/** An hour without a temperature is left out. */
function hoursOf({ hourly }: Forecast): WeatherItem['hours'] {
  return hourly.time
    .flatMap((time, at) => {
      const temperature = hourly.temperature_2m?.[at]
      if (temperature === null || temperature === undefined) return []
      return [
        {
          time: iso(time),
          temperature,
          ...kept('rainChance', hourly.precipitation_probability?.[at]),
          ...kept('rain', hourly.precipitation?.[at]),
          condition: conditionOf(hourly.weather_code?.[at]),
          daylight: hourly.is_day?.[at] === 1,
        },
      ]
    })
    .slice(0, WEATHER_HOURS)
}

/** A day without its low or high is left out. */
function daysOf({ daily, utc_offset_seconds: offset }: Forecast): WeatherItem['days'] {
  return daily.time
    .flatMap((time, at) => {
      const low = daily.temperature_2m_min?.[at]
      const high = daily.temperature_2m_max?.[at]
      if (typeof low !== 'number' || typeof high !== 'number') return []
      const sunrise = daily.sunrise?.[at]
      const sunset = daily.sunset?.[at]
      return [
        {
          // A day begins at its midnight by this offset, also past a clock change.
          date: iso(time + offset).slice(0, 10),
          low,
          high,
          ...kept('rainChance', daily.precipitation_probability_max?.[at]),
          ...kept('rain', daily.precipitation_sum?.[at]),
          condition: conditionOf(daily.weather_code?.[at]),
          ...(typeof sunrise === 'number' && { sunrise: iso(sunrise) }),
          ...(typeof sunset === 'number' && { sunset: iso(sunset) }),
        },
      ]
    })
    .slice(0, WEATHER_DAYS)
}

function itemOf({ id, label }: Place, forecast: Forecast, units: Units): WeatherItem | undefined {
  const { current } = forecast
  if (current.temperature_2m === null) return undefined
  const { wind_speed_10m: speed, wind_direction_10m: direction } = current
  return {
    id,
    label,
    zone: forecast.timezone,
    units,
    credit: CREDIT,
    now: {
      temperature: current.temperature_2m,
      ...kept('feels', current.apparent_temperature),
      condition: conditionOf(current.weather_code),
      daylight: current.is_day === 1,
      ...(typeof speed === 'number' && { wind: { speed, ...kept('direction', direction) } }),
    },
    hours: hoursOf(forecast),
    days: daysOf(forecast),
  }
}

/**
 * One request for all places, one item per place in their order. A place without a current temperature is left out. No
 * message here holds a coordinate.
 */
export async function readForecasts(
  http: GuardedHttp,
  places: readonly Place[],
  units: Units,
): Promise<WeatherItem[]> {
  const imperial = units === 'imperial'
  const answer = await http(ADDRESS, {
    query: {
      latitude: places.map((place) => place.latitude).join(','),
      longitude: places.map((place) => place.longitude).join(','),
      current: CURRENT,
      hourly: HOURLY,
      daily: DAILY,
      forecast_hours: String(WEATHER_HOURS),
      forecast_days: String(WEATHER_DAYS),
      // Unix time: its local texts ignore a clock change within the forecast.
      timeformat: 'unixtime',
      timezone: 'auto',
      temperature_unit: imperial ? 'fahrenheit' : 'celsius',
      wind_speed_unit: imperial ? 'mph' : 'kmh',
      precipitation_unit: imperial ? 'inch' : 'mm',
    },
  })
  if (answer.status !== 200) throw new Error(`Open-Meteo answered ${answer.status}`)
  const body = await answer.json()
  // One place is answered by itself, several as a list.
  const parsed = z.array(forecastSchema).safeParse(Array.isArray(body) ? body : [body])
  if (!parsed.success || parsed.data.length !== places.length) {
    throw new Error('the answer is not a forecast of Open-Meteo')
  }
  return parsed.data.flatMap((forecast, at) => itemOf(places[at] as Place, forecast, units) ?? [])
}

/** The settings of an entry of this type, undefined when they are not valid. */
export function openMeteoSettingsOf(source: SourceConfig) {
  return openMeteoSettings.safeParse(ownSettings(source, SOURCE_KEYS)).data
}

export const openMeteoSource = defineSource({
  type: 'open-meteo',
  shapes: sourceSpecs['open-meteo'].shapes,
  settings: openMeteoSettings,
  every: '15m',
  origins: () => [OPEN_METEO_ORIGIN],
  example: {
    type: 'open-meteo',
    places: [
      { id: 'london', label: 'London', latitude: 51.5, longitude: -0.1 },
      { id: 'lisbon', label: 'Lisbon', latitude: 38.7, longitude: -9.1 },
    ],
  },
  async fetch({ http, partial, settings: { places, units, here } }) {
    const items = await readForecasts(http, places, units)
    const missing = places.length - items.length
    if (items.length === 0) throw new Error('Open-Meteo has no weather for any place')
    if (missing > 0) partial(`${missing} of ${places.length} places have no weather`)
    // Said on the items, the one thing of the settings a page has to know.
    return here ? items.map((item) => ({ ...item, here })) : items
  },
})
