import { IntlScope, useFormat, useNow } from 'basalt-ui'
import type { ReactElement } from 'react'

export type Zone = { readonly label: string; readonly zone: string }

export type ClockProps = {
  /** 0 while the time is unknown, as in the stored page: the boxes are held and stay empty. */
  readonly now: number
  /** Further time zones, beside the reader's own. */
  readonly zones?: readonly Zone[] | undefined
}

const HELD = '\u00a0'
const TICK_MS = 1_000

/** The browser's first language; a runtime without one gets the page's. */
export function readerLocale(): string | undefined {
  return typeof navigator === 'undefined' ? undefined : navigator.language
}

/**
 * Time and date as the reader's locale writes them, in the reader's own zone, and the time in further zones. The page
 * formats everything else in English and UTC, so the clock names both itself.
 */
export function ClockFace(props: ClockProps): ReactElement {
  return (
    <IntlScope locale={readerLocale()} timeZone="host">
      <Face {...props} />
    </IntlScope>
  )
}

function Face({ now, zones = [] }: ClockProps): ReactElement {
  const f = useFormat()
  const known = now !== 0
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
      <span className="min-w-20 text-answer tabular-nums">{known ? f.time(now) : HELD}</span>
      <span className="min-w-40 text-sm text-muted-foreground">
        {known ? f.date(now, 'long', { weekday: 'long' }) : HELD}
      </span>
      {zones.map(({ label, zone }) => (
        <span key={`${label} ${zone}`} className="flex items-baseline gap-2 text-sm">
          <span className="text-muted-foreground">{label}</span>
          <span className="min-w-12 tabular-nums">
            {known ? f.time(now, { timeZone: zone }) : HELD}
          </span>
        </span>
      ))}
    </div>
  )
}

/** The face with its own clock: the page's tick is too slow for minutes. */
export function ClockWidget({ now, zones }: ClockProps): ReactElement {
  const tick = useNow(TICK_MS)
  return <ClockFace now={now === 0 ? 0 : tick} zones={zones} />
}
