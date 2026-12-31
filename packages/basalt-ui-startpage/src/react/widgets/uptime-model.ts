/**
 * The reader's last thirty days, as the uptime strips show them: each app's state on each day, and who was off when.
 * A day is a calendar day where the reader is. No React and no runtime names.
 */
// Types only: the schemas stay out of the client's first load.
import type { INCIDENTS_MAX, ItemState, StatusItem } from '../../core/shapes.ts'

export const DAYS = 30
const MINUTE_MS = 60_000
const DAY_MS = 86_400_000
/** As many as an item lists: one that carries this many may have had more. */
const LISTED_MAX: typeof INCIDENTS_MAX = 20

export type OffState = 'warn' | 'down'

export type OffApp = {
  readonly id: string
  readonly label: string
  readonly state: OffState
  /** How long on this day; left out where only the day's state is known. */
  readonly ms?: number
}

/** Incidents of one day that overlap in time, as one, with the apps it took. */
export type Outage = {
  /** Left out where only the day's state is known. */
  readonly from?: number
  readonly to?: number
  readonly lasting: boolean
  readonly byHour: boolean
  readonly apps: readonly OffApp[]
}

export type Day = {
  /** Midnight of the reader's day; 0 while the time is unknown. */
  readonly start: number
  /** By item, in their order; left out for a day before the first known one. */
  readonly states: readonly (ItemState | undefined)[]
  /** Worst first. */
  readonly outages: readonly Outage[]
  /** No item says anything about the day. */
  readonly unread: boolean
}

type Part = {
  readonly app: OffApp & { readonly ms: number }
  readonly from: number
  readonly to: number
  readonly lasting: boolean
  readonly byHour: boolean
}

const isOff = (state: ItemState | undefined): state is OffState =>
  state === 'warn' || state === 'down'

const worstOf = (states: readonly OffState[]): OffState =>
  states.includes('down') ? 'down' : 'warn'

const byWorst = (a: OffApp, b: OffApp) =>
  Number(b.state === 'down') - Number(a.state === 'down') ||
  (b.ms ?? 0) - (a.ms ?? 0) ||
  a.label.localeCompare(b.label)

/** The times of one item within a day. */
function partsOf(item: StatusItem, start: number, next: number, now: number): Part[] {
  return (item.incidents ?? []).flatMap((incident) => {
    const began = Date.parse(incident.from)
    const ended = incident.to === undefined ? undefined : Date.parse(incident.to)
    // One that lasts is off until now, also the moment it begins.
    if (began >= next || began > now || (ended !== undefined && ended <= start)) return []
    const from = Math.max(began, start)
    const to = Math.min(ended ?? now, next)
    return [
      {
        app: { id: item.id, label: item.label, state: incident.state, ms: Math.max(0, to - from) },
        from,
        to,
        lasting: ended === undefined && now < next,
        byHour: incident.byHour === true,
      },
    ]
  })
}

function outageOf(parts: readonly Part[]): Outage {
  // An app may be in it twice: its times add, and the worse state stands.
  const apps = new Map<string, Part['app']>()
  for (const { app } of parts) {
    const known = apps.get(app.id)
    apps.set(
      app.id,
      known === undefined
        ? app
        : { ...app, state: worstOf([known.state, app.state]), ms: known.ms + app.ms },
    )
  }
  return {
    from: Math.min(...parts.map((part) => part.from)),
    to: Math.max(...parts.map((part) => part.to)),
    lasting: parts.some((part) => part.lasting),
    byHour: parts.some((part) => part.byHour),
    apps: [...apps.values()].toSorted(byWorst),
  }
}

/** Parts that overlap in time stand together. */
function outagesOf(parts: readonly Part[]): Outage[] {
  const groups: Part[][] = []
  let end = -Infinity
  for (const part of parts.toSorted((a, b) => a.from - b.from)) {
    if (part.from < end) groups.at(-1)!.push(part)
    else groups.push([part])
    end = Math.max(end, part.to)
  }
  return groups.map(outageOf)
}

export function daysOf(items: readonly StatusItem[], now: number): Day[] {
  const today = new Date(now)
  // By the calendar, not by 24 hours: a day with a clock change is shorter or longer.
  const midnight = (back: number) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - back).getTime()

  return Array.from({ length: DAYS }, (_, column) => {
    const back = DAYS - 1 - column
    // The stored page does not know the time: it draws the states it has, and names no day.
    const start = now === 0 ? 0 : midnight(back)
    const next = now === 0 ? 0 : back === 0 ? start + DAY_MS * 2 : midnight(back - 1)
    const parts: Part[] = []
    const untimed: OffApp[] = []
    const states = items.map((item) => {
      const series = (item.series ?? []).slice(-DAYS)
      const given = series[column - (DAYS - series.length)]
      if (now === 0) return given
      const own = partsOf(item, start, next, now)
      if (own.length > 0) {
        parts.push(...own)
        return worstOf(own.map((part) => part.app.state))
      }
      if (!isOff(given)) return given
      // The series counts hours back from now, so a day of it may reach into the next one: the incidents
      // say which it was, unless the list is full and this day is older than what it holds.
      const listed = item.incidents
      const oldest = listed?.[0] === undefined ? Infinity : Date.parse(listed[0].from)
      if (listed !== undefined && (listed.length < LISTED_MAX || start >= oldest)) return 'ok'
      untimed.push({ id: item.id, label: item.label, state: given })
      return given
    })
    const outages = [
      ...outagesOf(parts),
      ...(untimed.length > 0
        ? [{ lasting: false, byHour: false, apps: untimed.toSorted(byWorst) }]
        : []),
    ].toSorted((a, b) => byWorst(a.apps[0]!, b.apps[0]!))
    return {
      start,
      states,
      outages,
      unread: states.every((state) => state === undefined || state === 'unknown'),
    }
  })
}

/** Minutes at least: seconds would change it with every tick. */
export const roundedMs = (ms: number) => Math.max(1, Math.round(ms / MINUTE_MS)) * MINUTE_MS
