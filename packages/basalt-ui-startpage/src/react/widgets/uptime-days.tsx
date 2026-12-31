/**
 * The part of the uptime widget that knows the days: every strip and the readout share one focused day. It is a chunk of
 * its own, loaded after the first load like the other charts, since the focus handle comes with them.
 */
import { createFormat, IntlScope, useFormat, type Format } from 'basalt-ui'
import { MiniBars, useChartFocus } from 'basalt-ui/charts'
import { Status } from 'basalt-ui/ui/status'
import { useMemo, type ReactElement, type ReactNode } from 'react'
// Types only: the schemas stay out of the client's first load.
import type { ItemState, StatusItem } from '../../core/shapes.ts'
import { readerLocale } from './clock.tsx'
import { STATE_TONE, STATE_WORD } from './state.ts'
import { daysOf, roundedMs, type Day, type OffApp, type Outage } from './uptime-model.ts'

/** A day's state is its height as well as its colour; a day without data is the lowest. */
const TICK_HEIGHT: Record<ItemState, number> = { unknown: 1, paused: 1, ok: 2, warn: 3, down: 4 }

/** A readout names this many apps; the strips show the rest. */
const NAMED_MAX = 8

export type UptimeDaysProps = {
  readonly items: readonly StatusItem[]
  readonly now: number
  readonly children: (strip: (index: number) => ReactNode, readout: ReactNode) => ReactNode
}

const dayName = (f: Format, day: Day) => f.date(day.start, 'day', { weekday: 'short' })

/** A time of day in the reader's own words, as the page's sentence and clock have it. */
function timesOf({ from, to, lasting, byHour }: Outage): string {
  if (from === undefined || to === undefined) return ''
  const { time } = createFormat({ locale: readerLocale(), timeZone: 'host' })
  const about = byHour ? '~' : ''
  return lasting ? `since ${about}${time(from)}` : `${about}${time(from)}–${time(to)}`
}

const howLong = (f: Format, app: OffApp, byHour: boolean) =>
  app.ms === undefined ? '' : `${byHour ? '~' : ''}${f.duration(roundedMs(app.ms), 'compact')}`

const wordOf = (day: Day) => (day.unread ? 'no data' : 'all up')

/** The readout as one sentence, for the live region. */
function sentenceOf(f: Format, day: Day): string {
  if (day.outages.length === 0) return `${dayName(f, day)}: ${wordOf(day)}`
  const outages = day.outages.map((outage) => {
    const apps = outage.apps.map((app) =>
      [app.label, STATE_WORD[app.state].toLowerCase(), howLong(f, app, outage.byHour)]
        .filter(Boolean)
        .join(' '),
    )
    return [timesOf(outage), apps.join(', ')].filter(Boolean).join(' ')
  })
  return `${dayName(f, day)}: ${outages.join('; ')}`
}

/** The outages with the apps a readout has room to name. */
function namedOf(outages: readonly Outage[]) {
  return outages.flatMap((outage, index) => {
    const before = outages.slice(0, index).reduce((sum, each) => sum + each.apps.length, 0)
    const apps = outage.apps.slice(0, Math.max(0, NAMED_MAX - before))
    return apps.length === 0 ? [] : [{ key: index, outage, apps }]
  })
}

/** The day, and each app that was off then with how long, worst first. */
function Readout({ day }: { day: Day }): ReactElement {
  const f = useFormat()
  const total = day.outages.reduce((sum, outage) => sum + outage.apps.length, 0)
  const more = total - Math.min(total, NAMED_MAX)
  return (
    <>
      <span className="font-medium">{dayName(f, day)}</span>
      {day.outages.length === 0 && <span className="text-muted-foreground">{wordOf(day)}</span>}
      {namedOf(day.outages).map(({ key, outage, apps }) => (
        <span key={key} className="flex flex-wrap items-center gap-x-2">
          <span className="text-muted-foreground">{timesOf(outage)}</span>
          {apps.map((app) => (
            <span key={app.id} className="flex items-center gap-1 whitespace-nowrap">
              <Status tone={STATE_TONE[app.state]}>{app.label}</Status>
              <span className="flex gap-1 text-muted-foreground">
                <span>{STATE_WORD[app.state].toLowerCase()}</span>
                <span>{howLong(f, app, outage.byHour)}</span>
              </span>
            </span>
          ))}
        </span>
      ))}
      {more > 0 && <span className="text-muted-foreground">+{more} more</span>}
    </>
  )
}

/** The days are cut where the reader is, so they are named and timed there too, whatever scope is around. */
export default function UptimeDays(props: UptimeDaysProps): ReactElement {
  return (
    <IntlScope timeZone="host">
      <Days {...props} />
    </IntlScope>
  )
}

function Days({ items, now, children }: UptimeDaysProps): ReactElement {
  const f = useFormat()
  const days = useMemo(() => daysOf(items, now), [items, now])
  const focus = useChartFocus(days, { announce: (day) => (now === 0 ? '' : sentenceOf(f, day)) })
  // At rest the readout says today.
  const shown = focus.readout(days.at(-1)!, (day) => day)

  const strip = (index: number) => {
    const label = items[index]!.label
    const states = days.map((day) => day.states[index])
    const known = states.filter((state) => state !== undefined)
    if (known.length === 0) return null
    const off = known.filter((state) => state !== 'ok').length
    return (
      <MiniBars
        form="bars"
        max={4}
        height={16}
        common="neutral"
        focus={focus}
        points={states.map((state, column) =>
          state === undefined
            ? null
            : {
                // A day that was well takes no colour: colour is for what was not.
                tone: state === 'ok' ? ('neutral' as const) : STATE_TONE[state],
                value: TICK_HEIGHT[state],
                text: STATE_WORD[state],
                ...(now !== 0 && { at: days[column]!.start }),
              },
        )}
        sentence={`${label}: ${off} of ${known.length} days not up`}
      />
    )
  }

  return (
    <>
      {children(strip, now === 0 ? null : <Readout day={shown} />)}
      {focus.live}
    </>
  )
}
