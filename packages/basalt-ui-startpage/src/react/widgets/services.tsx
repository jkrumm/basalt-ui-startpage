/**
 * Whether everything runs, per host: one card with its tabs in the head. The first tab, Alerts, holds only what is off,
 * or one line that says nothing is; then one tab per source of services. A tab wears a count only while something in it
 * is off. Only the open tab is drawn.
 */
import { cn, useFormat } from 'basalt-ui'
import { Button } from 'basalt-ui/ui/button'
import { Skeleton } from 'basalt-ui/ui/skeleton'
import { Status } from 'basalt-ui/ui/status'
import { ChevronDown } from 'lucide-react'
import { useState, type ReactElement } from 'react'
import type { StatusItem } from '../../core/shapes.ts'
import { PageLink } from '../page-link.tsx'
import { Frame, type WidgetProps } from './frame.tsx'
import { alertsOf, inOrder, isOff, type ServiceTab } from './services-model.ts'
import { STATE_TONE, STATE_WORD } from './state.ts'

export type ServicesProps = WidgetProps<'status'> & {
  readonly tabs: readonly ServiceTab[]
}

const ALERTS = '__alerts'
/** How many rows a phone shows before the press; what is off comes first and is never folded away. */
const PHONE_SHOWN = 8

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const SECOND_MS = 1_000

/** Stopped on purpose is said as that, never as a fault. */
const wordOf = ({ state }: StatusItem) => (state === 'paused' ? 'Stopped' : STATE_WORD[state])

/** One line: the name, how it is, and since when, how fast or how often it was up. */
function Row({
  item,
  host,
  now,
  className,
}: {
  item: StatusItem
  host?: string | undefined
  now: number
  className?: string | false
}): ReactElement {
  const f = useFormat()
  const off = isOff(item.state)
  const figure = (): string | undefined => {
    if (off) {
      // The stored page does not know the time, so it says the state alone.
      if (item.since === undefined || now === 0) return undefined
      const ms = now - Date.parse(item.since)
      const unit = [DAY_MS, HOUR_MS].find((size) => ms >= size) ?? MINUTE_MS
      return f.duration(Math.max(1, Math.floor(ms / unit)) * unit, 'compact')
    }
    if (item.state === 'paused') return undefined
    if (item.latency !== undefined) {
      return item.latency < SECOND_MS
        ? `${f.number(item.latency, { maximumFractionDigits: 0 })} ms`
        : `${f.number(item.latency / SECOND_MS, { maximumFractionDigits: 1 })} s`
    }
    if (item.uptime === undefined) return undefined
    return f.percent(item.uptime / 100, { maximumFractionDigits: 1 })
  }
  const said = figure()
  return (
    <li
      className={cn(
        'flex h-7 min-w-0 items-center gap-2 text-sm @max-regular/page:h-10',
        className,
      )}
    >
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        {item.link === undefined ? (
          <span className="truncate">{item.label}</span>
        ) : (
          <PageLink
            href={item.link}
            className="truncate rounded-chip leading-6 focus-ring hover:underline @max-regular/page:leading-10"
          >
            {item.label}
          </PageLink>
        )}
        {host !== undefined && <span className="text-xs text-muted-foreground">{host}</span>}
      </span>
      <span className="shrink-0 text-xs">
        <Status tone={item.state === 'ok' ? 'neutral' : STATE_TONE[item.state]}>
          {wordOf(item)}
        </Status>
      </span>
      <span className="w-14 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        {off && said !== undefined && <span className="sr-only">for </span>}
        {said}
      </span>
    </li>
  )
}

/** A source that could not be read is said, never taken for one with nothing off. */
function Unread({ tab }: { tab: ServiceTab }): ReactElement | null {
  const { envelope, label } = tab
  if (envelope?.state !== 'error' && envelope?.state !== 'stale') return null
  return (
    <p className="flex h-7 min-w-0 items-center text-xs">
      <span data-shot-cut="an upstream writes the error, of any length" className="flex min-w-0">
        <Status tone="warn" truncate>
          {envelope.error === null
            ? `${label}: out of date`
            : `${label} not read: ${envelope.error}`}
        </Status>
      </span>
    </p>
  )
}

/** A source that has not answered yet. */
const waiting = (envelope: ServiceTab['envelope']) =>
  envelope === undefined || (envelope.data === null && envelope.state !== 'error')

function Calm({ children }: { children: string }): ReactElement {
  return <p className="flex h-7 items-center text-sm text-muted-foreground">{children}</p>
}

function Rows({
  items,
  now,
  hosts,
}: {
  items: readonly StatusItem[]
  now: number
  /** The tab of each item, said beside its name. */
  hosts?: ReadonlyMap<string, string | undefined>
}): ReactElement {
  const [all, setAll] = useState(false)
  const shown = Math.max(PHONE_SHOWN, items.filter((item) => isOff(item.state)).length)
  return (
    <>
      <ul data-startpage="services">
        {items.map((item, index) => (
          <Row
            key={item.id}
            item={item}
            host={hosts?.get(item.id)}
            now={now}
            className={!all && index >= shown && '@max-regular/page:hidden'}
          />
        ))}
      </ul>
      {!all && items.length > shown && (
        <div className="@regular/page:hidden">
          <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
            <ChevronDown />
            {`All ${items.length}`}
          </Button>
        </div>
      )}
    </>
  )
}

/** Alerts: what is off anywhere, after what could not be read. */
function Alerts({
  monitors,
  tabs,
  now,
}: {
  monitors: Frameful['envelope']
  tabs: readonly ServiceTab[]
  now: number
}): ReactElement {
  const alerts = alertsOf(monitors?.data ?? [], tabs)
  const sources = [monitors, ...tabs.map((tab) => tab.envelope)]
  const unread = sources.some((source) => source?.state === 'error' || source?.state === 'stale')
  return (
    <>
      {tabs.map((tab) => (
        <Unread key={tab.source} tab={tab} />
      ))}
      {alerts.length > 0 ? (
        <Rows
          items={alerts.map((alert) => alert.item)}
          hosts={new Map(alerts.map((alert) => [alert.item.id, alert.tab]))}
          now={now}
        />
      ) : sources.some(waiting) ? (
        <Skeleton height={28} />
      ) : (
        // Never said while a source could not be read.
        !unread && <Calm>Nothing is off</Calm>
      )}
    </>
  )
}

type Frameful = WidgetProps<'status'>

/** The services of one tab. */
function Panel({ tab, now }: { tab: ServiceTab; now: number }): ReactElement {
  return (
    <>
      <Unread tab={tab} />
      {waiting(tab.envelope) ? (
        <Skeleton height={84} />
      ) : tab.envelope?.data?.length === 0 ? (
        <Calm>No services</Calm>
      ) : (
        <Rows items={inOrder(tab.envelope?.data ?? [])} now={now} />
      )}
    </>
  )
}

export function ServicesCard({ tabs, ...frame }: ServicesProps): ReactElement {
  // Not kept: a new tab starts at Alerts.
  const [chosen, choose] = useState(ALERTS)
  const offIn = (items: readonly StatusItem[]) => items.filter((item) => isOff(item.state)).length
  const alerts = alertsOf(frame.envelope?.data ?? [], tabs)
  const open = tabs.find((tab) => tab.source === chosen)
  const shown = open?.source ?? ALERTS

  return (
    <Frame
      {...frame}
      expected={3}
      emptyText="The source gave no services"
      tabbed
      // The tabs lead to their own sources, so they stand whatever the monitors give.
      standing
      action={() => (
        // Plain buttons, as the weather's places are: the parts of real tabs would put the page over its first-load
        // budget, wherever they are used.
        <fieldset
          aria-label="Services"
          className="ml-auto flex min-w-0 gap-1 @max-regular:ml-0 @max-regular:basis-full"
        >
          {[
            { value: ALERTS, label: 'Alerts', off: alerts.length },
            ...tabs.map((tab) => ({
              value: tab.source,
              label: tab.label,
              off: offIn(tab.envelope?.data ?? []),
            })),
          ].map(({ value, label, off }) => (
            <Button
              key={value}
              size="sm"
              variant={value === shown ? 'secondary' : 'ghost'}
              aria-pressed={value === shown}
              onClick={() => choose(value)}
            >
              {label}
              {off > 0 && <Status tone="bad">{String(off)}</Status>}
            </Button>
          ))}
        </fieldset>
      )}
    >
      {() =>
        open === undefined ? (
          <Alerts monitors={frame.envelope} tabs={tabs} now={frame.now} />
        ) : (
          // Keyed, so a fold opened on one tab is not open on the next.
          <Panel key={open.source} tab={open} now={frame.now} />
        )
      }
    </Frame>
  )
}
