import { cn, useFormat } from 'basalt-ui'
import { Button } from 'basalt-ui/ui/button'
import { Status } from 'basalt-ui/ui/status'
import { ChevronDown } from 'lucide-react'
import { useState, type ReactElement, type ReactNode } from 'react'
import type { StatusItem } from '../../core/shapes.ts'
import { PageLink } from '../page-link.tsx'
import { Frame, Hold, type WidgetProps } from './frame.tsx'
import { STATE_TONE, STATE_WORD } from './state.ts'

export type AppsProps = WidgetProps<'status'> & {
  /** The face of an app; left out, its first letter. */
  readonly icon?: ((item: StatusItem) => ReactNode) | undefined
  readonly expected?: number | undefined
  /** Item ids a narrow card shows first, in this order; the rest is behind one press. */
  readonly pinned?: readonly string[] | undefined
  /** False: a tile says the state alone, where the page says since when elsewhere. */
  readonly timed?: boolean | undefined
}

const MINUTE_MS = 60_000

// Five across from a regular card on, so a group of five stays on one line.
const GRID =
  'grid grid-cols-2 gap-x-2 gap-y-1 @regular:gap-y-2 @regular:grid-cols-5 @wide:grid-cols-6'

/** Icon, name and state by group; a figure only where something is off. */
export function AppsWidget({
  icon,
  expected = 20,
  pinned = [],
  timed = true,
  ...frame
}: AppsProps): ReactElement {
  const f = useFormat()
  const [all, setAll] = useState(false)

  // Whole minutes: seconds are no news, and they would change the line with every tick.
  const wholeMinutes = (ms: number) => Math.max(0, Math.floor(ms / MINUTE_MS) * MINUTE_MS)

  const detail = (item: StatusItem) =>
    // The stored page does not know the time, so it says the state alone.
    !timed || item.since === undefined || frame.now === 0
      ? STATE_WORD[item.state]
      : `${STATE_WORD[item.state]} ${f.duration(wholeMinutes(frame.now - Date.parse(item.since)), 'words')}`

  const tile = (item: StatusItem | undefined, key: string, loading: boolean) => (
    <li key={key} className="flex h-10 min-w-0 items-center gap-2">
      {item === undefined ? (
        <>
          <span className="w-7 shrink-0">
            <Hold loading={loading} height={28} />
          </span>
          <span className="text-sm">
            <Hold loading={loading} className="w-20" />
          </span>
        </>
      ) : (
        <>
          <PageLink
            href={item.link ?? ''}
            className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-sm px-1 hover:bg-accent"
          >
            <span
              aria-hidden
              className="flex size-7 shrink-0 items-center justify-center rounded-sm bg-muted text-sm text-muted-foreground"
            >
              {icon?.(item) ?? item.label.slice(0, 1).toUpperCase()}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm">{item.label}</span>
              {item.state === 'ok' ? (
                <span className="sr-only">{STATE_WORD.ok}</span>
              ) : (
                <Status tone={STATE_TONE[item.state]} truncate>
                  {detail(item)}
                </Status>
              )}
            </span>
          </PageLink>
        </>
      )}
    </li>
  )

  return (
    <Frame {...frame} expected={expected} emptyText="The source gave no apps">
      {(items, loading) => {
        const first = loading ? [] : firstOf(items, pinned)
        const folded = !all && first.length > 0 && first.length < items.length
        return (
          <div className="flex flex-col gap-3">
            {folded && (
              <ul className={cn(GRID, '@regular:hidden')}>
                {first.map((item) => tile(item, item.id, false))}
              </ul>
            )}
            <div className={cn('flex flex-col gap-3', folded && '@max-regular:hidden')}>
              {groupsOf(items).map(([group, members]) => (
                <section
                  key={group}
                  aria-label={group.trim() || undefined}
                  className="flex flex-col gap-1"
                >
                  <span className="h-4 text-xs text-muted-foreground">{group}</span>
                  <ul className={GRID}>
                    {members.map((item, index) => tile(item, item?.id ?? String(index), loading))}
                  </ul>
                </section>
              ))}
            </div>
            {folded && (
              <div className="flex @regular:hidden">
                <Button variant="ghost" onClick={() => setAll(true)}>
                  <ChevronDown />
                  {`All ${items.length} apps`}
                </Button>
              </div>
            )}
          </div>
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

const PLACEHOLDER_GROUP = 5

/** In the order the groups first appear; placeholders stand in groups of five. */
function groupsOf(
  items: readonly (StatusItem | undefined)[],
): [string, (StatusItem | undefined)[]][] {
  const groups = new Map<string, (StatusItem | undefined)[]>()
  for (const [index, item] of items.entries()) {
    const name =
      item === undefined
        ? `\u00a0`.repeat(1 + Math.floor(index / PLACEHOLDER_GROUP))
        : (item.group ?? '')
    const members = groups.get(name)
    if (members === undefined) groups.set(name, [item])
    else members.push(item)
  }
  return [...groups]
}
