import { useFormat } from 'basalt-ui'
import { Status } from 'basalt-ui/ui/status'
import type { ReactElement, ReactNode } from 'react'
import type { StatusItem } from '../../core/shapes.ts'
import { PageLink } from '../page-link.tsx'
import { Frame, Hold, type WidgetProps } from './frame.tsx'
import { STATE_TONE, STATE_WORD } from './state.ts'

export type AppsProps = WidgetProps<'status'> & {
  /** The face of an app; left out, its first letter. */
  readonly icon?: ((item: StatusItem) => ReactNode) | undefined
  readonly expected?: number | undefined
}

const GRID = 'grid grid-cols-2 gap-2 @regular:grid-cols-4 @wide:grid-cols-6'

/** Icon, name and state by group; a figure only where something is off. */
export function AppsWidget({ icon, expected = 20, ...frame }: AppsProps): ReactElement {
  const f = useFormat()

  const detail = (item: StatusItem) =>
    item.since === undefined
      ? STATE_WORD[item.state]
      : `${STATE_WORD[item.state]} ${f.duration(Math.max(0, frame.now - Date.parse(item.since)), 'words')}`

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
          <PageLink href={item.link ?? ''} className="flex h-10 min-w-0 flex-1 items-center gap-2">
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
      {(items, loading) => (
        <div className="flex flex-col gap-3">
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
      )}
    </Frame>
  )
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
