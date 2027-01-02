/**
 * The weather of one place at a glance: now, the next 24 hours as one temperature curve with the condition above and the
 * rain below in the same columns, and the next 7 days with their highs and lows as two curves on one scale. Pointing at
 * an hour or a day, or the arrow keys, reads it in full where "now" stands. The curve takes its colour from the
 * temperature (DESIGN.md, Series).
 */
import { cn, IntlScope, persisted, useControl, useFormat, vars } from 'basalt-ui'
import { useChartFocus, type ChartFocus } from 'basalt-ui/charts'
import { Button } from 'basalt-ui/ui/button'
import { Skeleton } from 'basalt-ui/ui/skeleton'
import { Status } from 'basalt-ui/ui/status'
import {
  CircleHelp,
  Cloud,
  CloudDrizzle,
  Droplet,
  CloudFog,
  CloudHail,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudRainWind,
  CloudSnow,
  CloudSun,
  Moon,
  Snowflake,
  Sun,
  Sunrise,
  Sunset,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactElement } from 'react'
import type { WeatherCondition, WeatherItem } from '../../core/shapes.ts'
import { serverUrl } from '../server.ts'
import { readerLocale } from './clock.tsx'
import { Frame, type WidgetProps } from './frame.tsx'
import {
  across,
  CHANCE_FROM,
  compass,
  curve,
  DAYS_SHOWN,
  FIGURE_EVERY,
  HOURS_SHOWN,
  hoursAhead,
  inUnits,
  nightsOf,
  rainAmount,
  stepOf,
  STEPS,
  sunLefts,
  sunsOf,
  wordOf,
  type Hour,
} from './weather-model.ts'

export type WeatherProps = WidgetProps<'weather'> & {
  /** The id of the source, which "Here" asks for the reader's own place; left out, there is no "Here". */
  readonly source?: string | undefined
}

type Day = WeatherItem['days'][number]
type Units = WeatherItem['units']

const ICONS: Record<WeatherCondition, LucideIcon> = {
  clear: Sun,
  'mostly-clear': CloudSun,
  'partly-cloudy': CloudSun,
  overcast: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  'freezing-drizzle': CloudDrizzle,
  'light-rain': CloudDrizzle,
  rain: CloudRain,
  'heavy-rain': CloudRainWind,
  'freezing-rain': CloudHail,
  'light-snow': CloudSnow,
  snow: CloudSnow,
  'heavy-snow': Snowflake,
  showers: CloudRain,
  'heavy-showers': CloudRainWind,
  'snow-showers': CloudSnow,
  thunderstorm: CloudLightning,
  'thunderstorm-hail': CloudLightning,
  unknown: CircleHelp,
}
const AT_NIGHT: Partial<Record<WeatherCondition, LucideIcon>> = {
  clear: Moon,
  'mostly-clear': CloudMoon,
  'partly-cloudy': CloudMoon,
}

function Mark({ condition, night = false }: { condition: WeatherCondition; night?: boolean }) {
  const Glyph = (night ? AT_NIGHT[condition] : undefined) ?? ICONS[condition]
  return <Glyph aria-hidden className="size-icon shrink-0 text-muted-foreground" />
}

/** Words centred over their spot, which the classes read as `--x` and `--y`, in percent of the strip. */
const SPOT =
  'absolute top-(--y) left-(--x) -translate-x-1/2 text-xs leading-4 whitespace-nowrap tabular-nums'
/** A column of a strip, from `--x` for `--w`, which a pointer or a key reads. */
const COLUMN = 'absolute inset-y-0 left-(--x) w-(--w) rounded-chip data-focused:bg-foreground/10'

/** A temperature as the card writes it: whole degrees, never "-0". */
function useDegrees(): (temperature: number) => string {
  const f = useFormat()
  return (temperature) => `${f.number(Math.round(temperature) + 0, { maximumFractionDigits: 0 })}°`
}

type Points = readonly (readonly [number, number])[]

/** The curves of one strip over one temperature scale: the colour is a gradient up that scale. */
function Curves({
  lines,
  y,
  units,
}: {
  lines: readonly Points[]
  /** A temperature's height in percent from the top. */
  y: (temperature: number) => number
  units: Units
}): ReactElement {
  const id = useId()
  const [low, high] = [STEPS[0].at, STEPS[4].at]
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="absolute inset-0 size-full overflow-visible fill-none"
    >
      <linearGradient
        id={id}
        gradientUnits="userSpaceOnUse"
        x1="0"
        x2="0"
        y1={y(inUnits(low, units))}
        y2={y(inUnits(high, units))}
      >
        {STEPS.map(({ step, at }) => (
          <stop key={step} offset={(at - low) / (high - low)} data-weather={step} />
        ))}
      </linearGradient>
      {lines.map((points, index) => (
        <path
          key={index}
          d={curve(points)}
          stroke={`url(#${id})`}
          strokeWidth={2}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  )
}

/** A scale of temperatures into a band of a strip, in percent from the top. */
function scale(temperatures: readonly number[], top: number, bottom: number) {
  const low = Math.min(...temperatures)
  // At least 4 degrees, or a still day would draw its tenths as hills.
  const range = Math.max(4, Math.max(...temperatures) - low)
  return (temperature: number) => bottom - ((temperature - low) / range) * (bottom - top)
}

/** Rain up to this many mm (inch) in an hour fills the bar's room; more scales the bars down. */
const FULL_RAIN: Record<Units, number> = { metric: 2, imperial: 0.08 }

function Hours({
  hours,
  days,
  units,
  focus,
}: {
  hours: readonly Hour[]
  days: readonly Day[]
  units: Units
  focus: ChartFocus<Hour>
}): ReactElement {
  const f = useFormat()
  const degrees = useDegrees()
  const suns = sunsOf(hours, days)
  const lefts = sunLefts(suns)
  const y = scale(
    hours.map((hour) => hour.temperature),
    26,
    53,
  )
  const full = Math.max(FULL_RAIN[units], ...hours.map((hour) => hour.rain ?? 0))
  const column = 100 / (HOURS_SHOWN + 2)
  const figures = hours.flatMap((hour, index) =>
    index % FIGURE_EVERY === 0 ? [{ hour, index }] : [],
  )
  return (
    <div
      {...focus.target}
      aria-label="The next hours"
      data-shot="hours"
      className="flex min-w-0 flex-1 flex-col rounded-chip focus-ring"
    >
      <div aria-hidden className="relative h-4">
        {figures.map(({ hour, index }) => (
          <span
            key={hour.time}
            style={vars({ '--x': `${across(index)}%`, '--y': '0%' })}
            className={cn(SPOT, 'flex')}
          >
            <Mark condition={hour.condition} night={!hour.daylight} />
          </span>
        ))}
      </div>
      <div className="relative min-h-20 flex-1">
        {nightsOf(hours, suns).map(([from, to]) => (
          <span
            key={from}
            aria-hidden
            style={vars({ '--x': `${across(from)}%`, '--w': `${across(to) - across(from)}%` })}
            data-startpage="weather-night"
            className="absolute inset-y-0 left-(--x) w-(--w)"
          />
        ))}
        {hours.map((hour, index) => (
          <span
            key={hour.time}
            aria-hidden
            style={vars({
              '--x': `${across(index)}%`,
              '--h': `${Math.min(1, (hour.rain ?? 0) / full) * 26}%`,
            })}
            data-startpage="weather-rain"
            className={cn(
              'absolute bottom-0 left-(--x) h-(--h) w-1 -translate-x-1/2',
              (hour.rain ?? 0) > 0 && 'min-h-px',
            )}
          />
        ))}
        <Curves
          y={y}
          units={units}
          lines={[hours.map((hour, i) => [across(i), y(hour.temperature)] as const)]}
        />
        {figures.map(({ hour, index }) => {
          return (
            <span key={hour.time} aria-hidden>
              <span
                data-startpage="weather-dot"
                data-weather={stepOf(hour.temperature, units)}
                style={vars({ '--x': `${across(index)}%`, '--y': `${y(hour.temperature)}%` })}
                className="absolute top-(--y) left-(--x) size-1.5 -translate-1/2 rounded-full"
              />
              <span
                style={vars({ '--x': `${across(index)}%`, '--y': `${y(hour.temperature)}%` })}
                className={cn(SPOT, '-translate-y-5 font-medium')}
              >
                {degrees(hour.temperature)}
              </span>
            </span>
          )
        })}
        {hours.map((hour, index) => (
          <span
            key={hour.time}
            {...focus.item(index)}
            style={vars({ '--x': `${across(index) - column / 2}%`, '--w': `${column}%` })}
            className={COLUMN}
          />
        ))}
      </div>
      {/* A row of their own, clear of the curve, its figures and the rain. */}
      <div className="relative h-5">
        {suns.map((sun, index) => {
          const Glyph = sun.rises ? Sunrise : Sunset
          return (
            <span
              key={sun.at}
              style={vars({ '--x': lefts[index] ?? '0px' })}
              data-startpage="weather-sun"
              className="absolute left-(--x) flex w-20 items-center justify-center gap-1 text-xs leading-4 font-medium whitespace-nowrap tabular-nums"
            >
              <Glyph aria-hidden className="size-icon shrink-0" />
              <span className="sr-only">{sun.rises ? 'Sunrise' : 'Sunset'}</span>
              {f.time(sun.time)}
            </span>
          )
        })}
      </div>
      <div aria-hidden className="relative h-4 text-muted-foreground">
        {figures.map(({ hour, index }) => {
          const chance = Math.max(
            0,
            ...hours.slice(index, index + FIGURE_EVERY).map((each) => each.rainChance ?? 0),
          )
          return (
            chance > CHANCE_FROM && (
              <span
                key={hour.time}
                style={vars({ '--x': `${across(index)}%`, '--y': '0%' })}
                className={cn(
                  SPOT,
                  'flex items-center gap-0.5',
                  index % (FIGURE_EVERY * 2) !== 0 && '@max-regular:hidden',
                )}
              >
                <Droplet aria-hidden className="size-3" />
                {f.percent(chance / 100, { maximumFractionDigits: 0 })}
              </span>
            )
          )
        })}
      </div>
      <div aria-hidden className="relative h-4 text-muted-foreground">
        {figures.map(({ hour, index }) => (
          <span
            key={hour.time}
            style={vars({ '--x': `${across(index)}%`, '--y': '0%' })}
            // A narrow card has no room for eight times side by side.
            className={cn(SPOT, index % (FIGURE_EVERY * 2) !== 0 && '@max-regular:hidden')}
          >
            {index === 0
              ? 'Now'
              : f.time(Date.parse(hour.time), { hour: 'numeric', minute: undefined })}
          </span>
        ))}
      </div>
      {focus.live}
    </div>
  )
}

/** A date of a forecast is a day in its place's zone: read at noon UTC, it is that day in UTC. */
const noon = (date: string) => Date.parse(`${date}T12:00:00Z`)

function Days({
  days,
  units,
  focus,
}: {
  days: readonly Day[]
  units: Units
  focus: ChartFocus<Day>
}): ReactElement {
  const f = useFormat()
  const degrees = useDegrees()
  const y = scale(
    days.flatMap((day) => [day.low, day.high]),
    30,
    74,
  )
  const column = 100 / DAYS_SHOWN
  // The day that wears the row's one mark on a narrow card: the first with a chance, so the days before it are empty.
  const marked = days.findIndex((day) => (day.rainChance ?? 0) > CHANCE_FROM)
  const firstAmount = days.findIndex((day) => rainAmount(day.rain, units) !== undefined)
  const middle = (index: number) => (index + 0.5) * column
  return (
    <div
      {...focus.target}
      aria-label="The next days"
      data-shot="days"
      className="relative flex min-w-0 flex-1 flex-col rounded-chip focus-ring"
    >
      <div aria-hidden className="relative h-8">
        {days.map((day, index) => (
          <span
            key={day.date}
            style={vars({ '--x': `${middle(index)}%`, '--y': '0%' })}
            className={cn(SPOT, 'flex flex-col items-center')}
          >
            <span className="text-muted-foreground">
              {index === 0 ? 'Today' : f.date(noon(day.date), 'weekday', { timeZone: 'UTC' })}
            </span>
            <Mark condition={day.condition} />
          </span>
        ))}
      </div>
      <div aria-hidden className="relative min-h-22 flex-1">
        <Curves
          y={y}
          units={units}
          lines={(['high', 'low'] as const).map((key) =>
            days.map((day, i) => [middle(i), y(day[key])] as const),
          )}
        />
        {days.map((day, index) =>
          (['high', 'low'] as const).map((key) => {
            return (
              <span key={`${day.date} ${key}`}>
                <span
                  data-startpage="weather-dot"
                  data-weather={stepOf(day[key], units)}
                  style={vars({ '--x': `${middle(index)}%`, '--y': `${y(day[key])}%` })}
                  className="absolute top-(--y) left-(--x) size-1.5 -translate-1/2 rounded-full"
                />
                <span
                  style={vars({ '--x': `${middle(index)}%`, '--y': `${y(day[key])}%` })}
                  className={cn(
                    SPOT,
                    key === 'high'
                      ? '-translate-y-5 font-medium'
                      : 'translate-y-1 text-muted-foreground',
                  )}
                >
                  {degrees(day[key])}
                </span>
              </span>
            )
          }),
        )}
      </div>
      {/* The chance, and under it how much: a dry day stays empty. */}
      <div aria-hidden className="relative h-8 text-muted-foreground">
        {days.map(
          (day, index) =>
            (day.rainChance ?? 0) > CHANCE_FROM && (
              <span
                key={day.date}
                style={vars({ '--x': `${middle(index)}%`, '--y': '0%' })}
                data-startpage="weather-chance"
                className={cn(SPOT, 'flex items-center gap-0.5')}
              >
                <Droplet
                  aria-hidden
                  // Seven narrow columns have room for one mark: the first names the row. It hangs into the empty day
                  // before its figure, which stays as narrow as the others.
                  className={cn(
                    'size-3',
                    index === marked
                      ? '@max-regular:absolute @max-regular:right-full @max-regular:-translate-x-0.5'
                      : '@max-regular:hidden',
                  )}
                />
                {/* The marked day names the row's unit; narrow columns write the others bare (styles.css). */}
                <span data-startpage={index === marked ? undefined : 'weather-percent'}>
                  {f.percent((day.rainChance ?? 0) / 100, { maximumFractionDigits: 0 })}
                </span>
                {index !== marked && (
                  <span data-startpage="weather-bare">
                    {f.number(day.rainChance ?? 0, { maximumFractionDigits: 0 })}
                  </span>
                )}
              </span>
            ),
        )}
        {days.map((day, index) => {
          const rain = rainAmount(day.rain, units)
          return (
            rain !== undefined && (
              <span
                key={day.date}
                style={vars({ '--x': `${middle(index)}%`, '--y': '50%' })}
                data-startpage="weather-amount"
                className={cn(SPOT, 'text-foreground')}
              >
                {f.number(rain.amount, { maximumFractionDigits: rain.digits })}
                {/* Narrow columns have room for one unit: the first amount names it (styles.css). */}
                <span data-startpage={index === firstAmount ? undefined : 'weather-unit'}>
                  {` ${rain.unit}`}
                </span>
              </span>
            )
          )
        })}
      </div>
      {days.map((day, index) => (
        <span
          key={day.date}
          {...focus.item(index)}
          style={vars({ '--x': `${index * column}%`, '--w': `${column}%` })}
          className={COLUMN}
        />
      ))}
      {focus.live}
    </div>
  )
}

/** What the box beside the curves says: now, or the hour or day pointed at. */
type Reading = {
  readonly name: string
  readonly temperature: string
  readonly condition: WeatherCondition
  readonly night: boolean
  readonly first: string
  readonly second: string
  readonly wind?: string | undefined
}

function Place({
  item,
  now,
  note,
  old,
}: {
  item: WeatherItem
  now: number
  /** Why "Here" could not be shown. */
  note: string | undefined
  /** The head says the data is old, so the temperature steps down to the title's size. */
  old: boolean
}): ReactElement {
  const f = useFormat()
  const degrees = useDegrees()
  const { units } = item
  const hours = hoursAhead(item.hours, now)
  // A kept forecast drops the days that are over in its place too, so the first one stays today.
  const written = (at: number, timeZone: string) => f.date(at, 'short', { timeZone })
  const today =
    now === 0
      ? -1
      : item.days.findIndex((day) => written(noon(day.date), 'UTC') === written(now, item.zone))
  const over = today === -1 && now > noon(item.days.at(-1)?.date ?? '')
  const days = over ? [] : item.days.slice(Math.max(0, today), Math.max(0, today) + DAYS_SHOWN)

  const rain = (chance: number | undefined, amount: number | undefined) => {
    const wet = rainAmount(amount, units)
    return [
      chance === undefined
        ? undefined
        : `${f.percent(chance / 100, { maximumFractionDigits: 0 })} rain`,
      wet && `${f.number(wet.amount, { maximumFractionDigits: wet.digits })} ${wet.unit}`,
    ]
      .filter(Boolean)
      .join(', ')
  }
  const clock = (time: string) => f.time(Date.parse(time))
  const dayName = (day: Day) => f.date(noon(day.date), 'weekday', { timeZone: 'UTC' })
  const sunTimes = (day: Day) =>
    day.sunrise === undefined || day.sunset === undefined
      ? ''
      : `Sun ${clock(day.sunrise)} to ${clock(day.sunset)}`

  const hourReading = (hour: Hour): Reading => ({
    name: clock(hour.time),
    temperature: degrees(hour.temperature),
    condition: hour.condition,
    night: !hour.daylight,
    first: wordOf(hour.condition),
    second: rain(hour.rainChance, hour.rain),
  })
  const dayReading = (day: Day): Reading => ({
    name: dayName(day),
    temperature: degrees(day.high),
    condition: day.condition,
    night: false,
    first: `${wordOf(day.condition)}, low ${degrees(day.low)}`,
    second: [rain(day.rainChance, day.rain), sunTimes(day)].filter(Boolean).join(', '),
  })
  const sentence = (read: Reading) =>
    [read.name, read.temperature, read.first, read.second].filter(Boolean).join(', ')

  const hourFocus = useChartFocus(hours, { announce: (hour) => sentence(hourReading(hour)) })
  const dayFocus = useChartFocus(days, { announce: (day) => sentence(dayReading(day)) })

  const [first] = days
  const wind =
    item.now.wind === undefined
      ? undefined
      : [
          'Wind',
          f.number(item.now.wind.speed, { maximumFractionDigits: 0 }),
          units === 'imperial' ? 'mph' : 'km/h',
          item.now.wind.direction === undefined ? undefined : compass(item.now.wind.direction),
        ]
          .filter(Boolean)
          .join(' ')
  const read: Reading =
    hourFocus.datum !== null
      ? hourReading(hourFocus.datum)
      : dayFocus.datum !== null
        ? dayReading(dayFocus.datum)
        : {
            name: 'Now',
            temperature: degrees(item.now.temperature),
            condition: item.now.condition,
            night: !item.now.daylight,
            first:
              item.now.feels === undefined
                ? wordOf(item.now.condition)
                : `${wordOf(item.now.condition)}, feels ${degrees(item.now.feels)}`,
            second:
              first === undefined ? '' : `High ${degrees(first.high)}, low ${degrees(first.low)}`,
            wind,
          }

  return (
    <>
      <div
        data-shot="now"
        data-startpage="weather-now"
        className="flex h-16 min-w-0 shrink-0 items-center gap-3"
      >
        <span
          className="hidden text-xs leading-4 text-muted-foreground"
          data-startpage="weather-name"
        >
          {read.name}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className={cn(old ? 'text-md' : 'text-answer', 'font-semibold tabular-nums')}>
            {read.temperature}
          </span>
          <Mark condition={read.condition} night={read.night} />
        </span>
        <span data-startpage="weather-words" className="flex min-w-0 flex-col text-xs leading-4">
          <span className="truncate">
            {read.name !== 'Now' && <span data-startpage="weather-prefix">{`${read.name}: `}</span>}
            {read.first}
          </span>
          <span className="truncate text-muted-foreground tabular-nums">{read.second}</span>
          {/* Kept in every reading, so nothing moves under the pointer. */}
          {wind !== undefined && (
            <span className="h-4 truncate text-muted-foreground tabular-nums">{read.wind}</span>
          )}
          {note !== undefined && (
            <output className="flex min-w-0">
              <Status tone="warn" truncate>
                {note}
              </Status>
            </output>
          )}
        </span>
      </div>
      <div data-startpage="weather-hours" className="@container flex min-w-0 flex-col">
        {hours.length < 2 ? (
          <p className="text-xs text-muted-foreground">No hours ahead</p>
        ) : (
          <Hours hours={hours} days={item.days} units={units} focus={hourFocus} />
        )}
      </div>
      <div data-startpage="weather-days" className="@container flex min-w-0 flex-col">
        {days.length === 0 ? (
          <p className="text-xs text-muted-foreground">No days ahead</p>
        ) : (
          <Days days={days} units={units} focus={dayFocus} />
        )}
      </div>
    </>
  )
}

/** The chosen place, one per source and browser: a favourite's id, or "Here". No point is ever kept. */
const placeStore = (key: string) => persisted<string>(key, { version: 1, initial: '' })
const stores = new Map<string, ReturnType<typeof placeStore>>()
function storeOf(source: string) {
  const key = `startpage:weather:${source}`
  const known = stores.get(key) ?? placeStore(key)
  stores.set(key, known)
  return known
}

const HERE = '__here'

/** The weather of a point, from this page's server. */
async function fetchHere(url: string): Promise<WeatherItem> {
  const answer = await fetch(url)
  if (!answer.ok) throw new Error('refused')
  return (await answer.json()) as WeatherItem
}

/** What "Here" shows, and where it is read again. Held in memory alone. */
type Here = { readonly url: string; readonly item: WeatherItem; readonly read: unknown }

/** The point the browser gives, rounded to a tenth of a degree before it leaves the page, as the server rounds it. */
function askHere(source: string): Promise<Omit<Here, 'read'>> {
  return new Promise((resolve, reject) => {
    const fail = (why: string) => reject(new Error(why))
    if (!('geolocation' in navigator)) return fail('Location not available')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const tenth = (value: number) => String(Math.round(value * 10) / 10 + 0)
        const query = `lat=${tenth(coords.latitude)}&lon=${tenth(coords.longitude)}`
        const url = serverUrl(`/api/weather/${encodeURIComponent(source)}?${query}`)
        fetchHere(url).then(
          (item) => resolve({ url, item }),
          () => fail('No weather for your location'),
        )
      },
      (error) => fail(error.code === 1 ? 'Location refused' : 'Location not available'),
      { maximumAge: 600_000, timeout: 10_000 },
    )
  })
}

/** Whether the browser would give the location without asking the reader. One that cannot say would ask. */
async function mayLocate(): Promise<boolean> {
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' })
    return status.state === 'granted'
  } catch {
    return false
  }
}

/** The browser extension has no permission to ask for a location. */
const inExtension = () =>
  typeof window !== 'undefined' && window.location.protocol === 'chrome-extension:'

export function WeatherCard({ source, ...frame }: WeatherProps): ReactElement {
  const [chosen, choose] = useControl(storeOf(source ?? frame.title))
  const [here, setHere] = useState<Here | null>(null)
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState<string>()

  // A stored "Here" is looked for once a load.
  const [looked, setLooked] = useState(false)

  const places = frame.envelope?.data ?? []
  const favourite = places.find((place) => place.id === chosen) ?? places[0]
  const offersHere =
    source !== undefined && !inExtension() && places.some((place) => place.here === true)
  const returning = !looked && here === null && !asking && offersHere && chosen === HERE
  const shown = here?.item ?? (returning ? undefined : favourite)
  // Every press counts, so an answer that arrives after a later one is dropped.
  const presses = useRef(0)

  // Read again whenever the source was, so "Here" is never older than the favourites beside it.
  const read = frame.envelope?.at ?? null
  useEffect(() => {
    if (here === null || here.read === read) return
    const press = presses.current
    fetchHere(here.url).then(
      (item) => press === presses.current && setHere({ url: here.url, item, read }),
      () => press === presses.current && setNote('Your location is not up to date'),
    )
  }, [here, read])

  useEffect(() => {
    if (!returning || source === undefined) return
    const press = presses.current
    const look = async () => {
      // Never a prompt without a press: without the permission the first favourite stands.
      if (!(await mayLocate())) return
      const found = await askHere(source)
      if (press === presses.current) setHere({ ...found, read })
    }
    void look()
      .catch((error: Error) => press === presses.current && setNote(error.message))
      .finally(() => press === presses.current && setLooked(true))
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- a new reading of the source starts no second look
  }, [returning, source])

  const press = (value: string) => {
    // A second press on "Here" while it asks changes nothing, so the first answer still counts.
    if (value === HERE && (source === undefined || asking)) return
    const press = (presses.current += 1)
    setNote(undefined)
    if (value !== HERE) {
      setAsking(false)
      setHere(null)
      choose(value)
      return
    }
    if (source === undefined) return
    setAsking(true)
    void askHere(source).then(
      (found) => {
        if (press !== presses.current) return
        setHere({ ...found, read })
        setAsking(false)
        choose(HERE)
      },
      (error: Error) => {
        if (press !== presses.current) return
        setNote(error.message)
        setAsking(false)
        setLooked(true)
      },
    )
  }

  return (
    <Frame
      {...frame}
      link={frame.link ?? places[0]?.credit?.link}
      expected={1}
      // A narrow card keeps the line of the tabs in every state, so nothing moves when they arrive.
      tabbed
      emptyText="No weather: check the source's places"
      action={() =>
        places.length > 0 && (
          // Plain buttons: a segmented control's parts would put the page over its first-load budget, wherever it is used.
          <fieldset
            aria-label="Place"
            // On a narrow card the tabs take a line of their own, so no name is cut off.
            className="ml-auto flex min-w-0 gap-1 @max-regular:ml-0 @max-regular:basis-full"
          >
            {[
              ...places.map((place) => ({ value: place.id, label: place.label })),
              ...(offersHere ? [{ value: HERE, label: asking ? 'Asking…' : 'Here' }] : []),
            ].map(({ value, label }) => {
              const pressed = value === (here !== null || returning ? HERE : favourite?.id)
              return (
                <Button
                  key={value}
                  size="sm"
                  variant={pressed ? 'secondary' : 'ghost'}
                  aria-pressed={pressed}
                  onClick={() => press(value)}
                >
                  {label}
                </Button>
              )
            })}
          </fieldset>
        )
      }
    >
      {(_, loading, old) => (
        <div data-startpage="weather">
          {shown === undefined ? (
            <span className="min-w-0 flex-1">
              {loading || returning ? <Skeleton height="100%" /> : null}
            </span>
          ) : (
            <IntlScope locale={readerLocale()} timeZone={shown.zone}>
              <Place key={shown.id} item={shown} now={frame.now} note={note} old={old} />
            </IntlScope>
          )}
          {shown?.credit !== undefined && (
            <a
              href={shown.credit.link}
              data-startpage="credit"
              className="text-xs leading-6 text-muted-foreground focus-ring hover:underline"
            >
              Weather data by Open-Meteo
            </a>
          )}
        </div>
      )}
    </Frame>
  )
}
