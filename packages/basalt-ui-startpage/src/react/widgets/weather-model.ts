/**
 * What the weather widget derives from one item before it draws: the hours ahead, the night between sunset and
 * sunrise, the temperature's colour step and the curve through the points. No imports of the library, so it is tested
 * by itself.
 */
import type { WeatherCondition, WeatherItem } from '../../core/shapes.ts'

export type Hour = WeatherItem['hours'][number]

export const HOURS_SHOWN = 24
export const DAYS_SHOWN = 7
/** A figure and a condition mark stand at every third hour. */
export const FIGURE_EVERY = 3
/** The chance of rain is written only above this. */
export const CHANCE_FROM = 20

const HOUR_MS = 3_600_000

/** The next hours: a kept forecast drops the ones that are over. With `now` 0 (the stored page) all of them count. */
export function hoursAhead(hours: readonly Hour[], now: number): readonly Hour[] {
  const ahead = now === 0 ? hours : hours.filter((hour) => Date.parse(hour.time) + HOUR_MS > now)
  return ahead.slice(0, HOURS_SHOWN)
}

/**
 * Where an hour stands across the strip, in percent. One and a half hours of room on the left and a half on the right,
 * so the figure over the first point and the last one stay inside the card.
 */
export const across = (hour: number): number => ((hour + 1.5) / (HOURS_SHOWN + 2)) * 100

export type Sun = {
  /** Its place, as hours from the first one shown. */
  readonly at: number
  /** The moment itself, in milliseconds. */
  readonly time: number
  readonly rises: boolean
}

/** Sunrises and sunsets within the hours shown, each with its place as a count of hours from the first. */
export function sunsOf(
  hours: readonly Hour[],
  days: readonly WeatherItem['days'][number][],
): readonly Sun[] {
  const [first] = hours
  if (first === undefined) return []
  const from = Date.parse(first.time)
  return days
    .flatMap(({ sunrise, sunset }) =>
      [
        { time: sunrise, rises: true },
        { time: sunset, rises: false },
      ].flatMap(({ time, rises }) => {
        if (time === undefined) return []
        const moment = Date.parse(time)
        return [{ at: (moment - from) / HOUR_MS, time: moment, rises }]
      }),
    )
    .filter(({ at }) => at > 0 && at < hours.length - 1)
    .toSorted((a, b) => a.at - b.at)
}

/** The width of a sun's mark with its time, as CSS: the class `w-20` the card draws it at. */
const SUN_MARK = 'calc(var(--basalt-space) * 20)'

/**
 * The left edge of each sun's mark, as CSS: centred on its place, inside the strip, and never over the mark before it,
 * however short the day or the night between the two is.
 */
export function sunLefts(suns: readonly Sun[]): readonly string[] {
  const lefts: string[] = []
  for (const [index, { at }] of suns.entries()) {
    const centred = `calc(${across(at)}% - ${SUN_MARK} / 2)`
    const before = lefts[index - 1]
    const least = before === undefined ? '0px' : `calc(${before} + ${SUN_MARK})`
    // The marks still to come need their room too.
    const most = `calc(100% - ${SUN_MARK} * ${suns.length - index})`
    lefts.push(`min(max(${centred}, ${least}), ${most})`)
  }
  return lefts
}

/** The least rain a day is written with: below it the figure would round to nothing. */
const LEAST_RAIN: Record<Units, number> = { metric: 0.05, imperial: 0.005 }

/** A day's rain as it is written, or nothing for a dry day. */
export function rainAmount(amount: number | undefined, units: Units) {
  if (amount === undefined || amount < LEAST_RAIN[units]) return undefined
  const digits = units === 'imperial' ? 2 : amount < 10 ? 1 : 0
  return { amount, digits, unit: units === 'imperial' ? 'in' : 'mm' }
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const

/** The side the wind comes from, of eight. */
export const compass = (degrees: number): (typeof COMPASS)[number] =>
  COMPASS[((Math.round(degrees / 45) % 8) + 8) % 8]!

/** The stretches of night, as hours from the first one. Without sun times the hours' own day and night say it. */
export function nightsOf(
  hours: readonly Hour[],
  suns: readonly Sun[],
): readonly (readonly [from: number, to: number])[] {
  const [first] = hours
  if (first === undefined) return []
  const nights: [number, number][] = []
  const end = hours.length - 0.5
  if (suns.length === 0) {
    for (const [index, hour] of hours.entries()) {
      if (hour.daylight) continue
      const last = nights.at(-1)
      if (last !== undefined && last[1] === index - 0.5) last[1] = index + 0.5
      else nights.push([index - 0.5, index + 0.5])
    }
    return nights
  }
  let dark: number | undefined = first.daylight ? undefined : -0.5
  for (const { at, rises } of suns) {
    if (!rises) dark ??= at
    else if (dark !== undefined) {
      nights.push([dark, at])
      dark = undefined
    }
  }
  if (dark !== undefined) nights.push([dark, end])
  return nights
}

/** The steps of the one series from cold to warm (basalt.tokens.ts), each with the °C its colour stands at. */
export const STEPS = [
  { step: 'freezing', below: 0.5, at: -4 },
  { step: 'cold', below: 10, at: 5 },
  { step: 'mild', below: 18, at: 14 },
  { step: 'warm', below: 25, at: 21.5 },
  { step: 'hot', below: Infinity, at: 29 },
] as const
export type Step = (typeof STEPS)[number]['step']

type Units = WeatherItem['units']

export function stepOf(temperature: number, units: Units): Step {
  const celsius = units === 'imperial' ? ((temperature - 32) * 5) / 9 : temperature
  return (STEPS.find(({ below }) => celsius < below) ?? STEPS[4]).step
}

/** The temperature a step's colour stands at, in the units of the item. */
export const inUnits = (celsius: number, units: Units): number =>
  units === 'imperial' ? (celsius * 9) / 5 + 32 : celsius

export type Point = readonly [x: number, y: number]

/**
 * A smooth path through the points that never leaves the range of two neighbours (Fritsch and Carlson), so the line
 * shows no temperature the forecast does not have.
 */
export function curve(points: readonly Point[]): string {
  const [first] = points
  if (first === undefined) return ''
  const slopes = points.slice(1).map(([x, y], i) => {
    const [px, py] = points[i]!
    return (y - py) / (x - px)
  })
  const tangents = points.map((_, i) => {
    const before = slopes[i - 1]
    const after = slopes[i]
    if (before === undefined) return after ?? 0
    if (after === undefined) return before
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after)
  })
  const round = (value: number) => Math.round(value * 100) / 100
  return points.slice(1).reduce(
    (path, [x, y], i) => {
      const [px, py] = points[i]!
      const third = (x - px) / 3
      return `${path}C${round(px + third)},${round(py + tangents[i]! * third)} ${round(x - third)},${round(y - tangents[i + 1]! * third)} ${round(x)},${round(y)}`
    },
    `M${round(first[0])},${round(first[1])}`,
  )
}

const WORDS: Partial<Record<WeatherCondition, string>> = {
  'thunderstorm-hail': 'Thunderstorm with hail',
}

/** The condition in words: `light-rain` is "Light rain". */
export function wordOf(condition: WeatherCondition): string {
  const words = condition.replaceAll('-', ' ')
  return WORDS[condition] ?? words.slice(0, 1).toUpperCase() + words.slice(1)
}
