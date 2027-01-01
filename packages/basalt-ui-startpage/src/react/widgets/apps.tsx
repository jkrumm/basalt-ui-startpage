import { cn, useFormat } from 'basalt-ui'
import { Status } from 'basalt-ui/ui/status'
import { useState, type ReactElement, type ReactNode } from 'react'
import type { StatusItem } from '../../core/shapes.ts'
import { PageLink } from '../page-link.tsx'
import { Fold } from './fold.tsx'
import { Frame, Hold, type WidgetProps } from './frame.tsx'
import { STATE_TONE, STATE_WORD_SHORT } from './state.ts'

export type AppsProps = WidgetProps<'status'> & {
  /** The face of an app; left out, its first letter. */
  readonly icon?: ((item: StatusItem) => ReactNode) | undefined
  readonly expected?: number | undefined
  /** Item ids a narrow card shows first, in this order; the rest is behind one press. */
  readonly pinned?: readonly string[] | undefined
}

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const SECOND_MS = 1_000

// The columns are in `styles.css`: as many as fit.
const GRID = 'grid gap-x-1 gap-y-2 @max-regular/page:gap-y-1'
// 36 px, and the 40 px of a finger on a phone.
const TILE = 'flex h-9 min-w-0 items-center gap-1.5 px-1 @max-regular/page:h-10'

/**
 * Icon, name and how each app is: its state, how fast it answers and its uptime; one that is off says since when. The
 * groups follow each other without a line of their own, which would leave every row half empty.
 */
export function AppsWidget({
  icon,
  expected = 20,
  pinned = [],
  ...frame
}: AppsProps): ReactElement {
  const f = useFormat()
  const [all, setAll] = useState(false)
  // Says what the percentage covers, so it is left out where no app has one.
  const bare = frame.envelope?.data?.every((item) => item.uptime === undefined)

  const isFolded = (items: readonly unknown[], first: readonly unknown[]) =>
    !all && first.length > 0 && first.length < items.length

  // In its largest unit, minutes at least: the tile has room for one, and seconds would change it with every tick.
  const lasting = (ms: number) => {
    const unit = [DAY_MS, HOUR_MS].find((size) => ms >= size) ?? MINUTE_MS
    return f.duration(Math.max(1, Math.floor(ms / unit)) * unit, 'compact')
  }

  // The stored page does not know the time, so it says the state alone.
  const offFor = (item: StatusItem) =>
    item.state === 'ok' || item.since === undefined || frame.now === 0
      ? undefined
      : lasting(frame.now - Date.parse(item.since))

  const latencyOf = (ms: number) =>
    ms < SECOND_MS
      ? `${f.number(ms, { maximumFractionDigits: 0 })} ms`
      : `${f.number(ms / SECOND_MS, { maximumFractionDigits: ms < 10 * SECOND_MS ? 1 : 0 })} s`

  const tile = (item: StatusItem | undefined, key: string, loading: boolean) => (
    <li key={key} className="min-w-0">
      {item === undefined ? (
        <div className={TILE}>
          <span className="w-6 shrink-0">
            <Hold loading={loading} height={24} />
          </span>
          <span className="text-sm">
            <Hold loading={loading} className="w-20" />
          </span>
        </div>
      ) : (
        <PageLink href={item.link ?? ''} className={cn(TILE, 'rounded-chip hover:bg-accent')}>
          <span
            aria-hidden
            className="flex size-6 shrink-0 items-center justify-center rounded-chip bg-muted text-sm text-muted-foreground"
          >
            {icon?.(item) ?? item.label.slice(0, 1).toUpperCase()}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            {/* How long it is off stands beside the name, or a long state would leave the figures no room. */}
            <span className="flex min-w-0 items-baseline justify-between gap-1.5 leading-4">
              <span className="truncate text-sm leading-4">{item.label}</span>
              {offFor(item) !== undefined && (
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  <span className="sr-only">since </span>
                  {offFor(item)}
                </span>
              )}
            </span>
            <span className="flex h-5 flex-wrap items-center gap-x-1 overflow-clip text-xs text-muted-foreground tabular-nums">
              <Status tone={item.state === 'ok' ? 'neutral' : STATE_TONE[item.state]} truncate>
                {STATE_WORD_SHORT[item.state]}
              </Status>
              {item.latency !== undefined && <span>{latencyOf(item.latency)}</span>}
              {item.uptime !== undefined && (
                <span>{f.percent(item.uptime / 100, { maximumFractionDigits: 1 })}</span>
              )}
            </span>
          </span>
        </PageLink>
      )}
    </li>
  )

  return (
    <Frame
      {...frame}
      expected={expected}
      {...(bare !== true && { period: 'Uptime of the last 30 days' })}
      emptyText="The source gave no apps"
      action={(items) =>
        isFolded(items, firstOf(items, pinned)) && (
          <Fold
            count={items.length}
            noun="apps"
            className="@regular:hidden"
            onOpen={() => setAll(true)}
          />
        )
      }
    >
      {(items, loading) => {
        // Placeholders stand for the pinned apps, so a narrow card has its size without data too.
        const known = items.some((item) => item !== undefined)
        const first = known ? firstOf(items, pinned) : pinned.map(() => undefined)
        const folded = isFolded(items, first)
        return (
          <>
            {folded && (
              <ul data-startpage="apps" className={cn(GRID, '@regular:hidden')}>
                {first.map((item, index) => tile(item, item?.id ?? String(index), loading))}
              </ul>
            )}
            <div data-startpage="apps" className={cn(GRID, folded && '@max-regular:hidden')}>
              {groupsOf(items).map(([group, members]) => (
                <ul key={group} aria-label={group || undefined} className="contents">
                  {members.map((item, index) => tile(item, item?.id ?? String(index), loading))}
                </ul>
              ))}
            </div>
          </>
        )
      }}
    </Frame>
  )
}

/** The pinned apps in their order, then whatever else needs a person; none when nothing is pinned. */
function firstOf(items: readonly (StatusItem | undefined)[], pinned: readonly string[]) {
  const known = items.filter((item) => item !== undefined)
  const chosen = pinned.flatMap((id) => known.filter((item) => item.id === id))
  if (chosen.length === 0) return []
  const off = known.filter((item) => item.state !== 'ok' && !pinned.includes(item.id))
  return [...chosen, ...off]
}

/** In the order the groups first appear. */
function groupsOf(
  items: readonly (StatusItem | undefined)[],
): [string, (StatusItem | undefined)[]][] {
  const groups = new Map<string, (StatusItem | undefined)[]>()
  for (const item of items) {
    const name = item?.group ?? ''
    const members = groups.get(name)
    if (members === undefined) groups.set(name, [item])
    else members.push(item)
  }
  return [...groups]
}
