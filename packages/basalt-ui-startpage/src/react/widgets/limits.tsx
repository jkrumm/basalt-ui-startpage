import { cn, useFormat } from 'basalt-ui'
import { Button } from 'basalt-ui/ui/button'
import { Meter } from 'basalt-ui/ui/meter'
import { Status } from 'basalt-ui/ui/status'
import { ChevronDown } from 'lucide-react'
import { useState, type ReactElement } from 'react'
import type { MeterItem } from '../../core/shapes.ts'
import { Icon } from '../icons.ts'
import { Frame, Hold, type WidgetProps } from './frame.tsx'

export type LimitsProps = WidgetProps<'meter'> & { readonly expected?: number | undefined }

/** The fullest first: the one that runs out soonest is read first. */
export function tightestFirst(items: readonly MeterItem[]): MeterItem[] {
  return items.toSorted((a, b) => b.value / b.max - a.value / a.max)
}

type Block = {
  readonly key: string
  readonly group?: string | undefined
  readonly icon?: string | undefined
  readonly items: readonly (MeterItem | undefined)[]
}

/**
 * The meters of a group as one block, standing where the first of them does in `ordered`; every other meter as its
 * own. Inside a block the meters keep the order the source gave them.
 */
function blocksOf(
  ordered: readonly (MeterItem | undefined)[],
  source: readonly (MeterItem | undefined)[],
): Block[] {
  const blocks = new Map<string, Block>()
  for (const [index, item] of ordered.entries()) {
    const group = item?.group
    const key = group === undefined ? `item ${item?.id ?? index}` : `group ${group}`
    if (blocks.has(key)) continue
    const items = group === undefined ? [item] : source.filter((other) => other?.group === group)
    const icon = items.find((other) => other?.icon !== undefined)?.icon
    blocks.set(key, { key, group, icon, items })
  }
  return [...blocks.values()]
}

/** How many a narrow card shows before the press. */
const NARROW_MAX = 2

/**
 * Each limit as a meter with where it should be by now and when it starts over. The meters of a group, such as the
 * windows of one subscription, stand as one block under its mark and name; the block of the tightest comes first.
 */
export function LimitsWidget({ expected = 4, ...frame }: LimitsProps): ReactElement {
  const f = useFormat()
  const [all, setAll] = useState(false)

  const amount = (item: MeterItem) => {
    if (item.unit === '%' && item.max === 100) return f.percent(item.value / 100)
    const unit = item.unit === undefined ? '' : ` ${item.unit}`
    return `${f.number(item.value)} of ${f.number(item.max)}${unit}`
  }

  const row = (item: MeterItem | undefined, loading: boolean) => {
    if (item === undefined) {
      return (
        <>
          <span className="text-sm">
            <Hold loading={loading} className="w-32" />
          </span>
          <Hold loading={loading} height={8} />
          <span className="text-xs">
            <Hold loading={loading} className="w-24" />
          </span>
        </>
      )
    }
    const name = item.group === undefined ? item.label : `${item.group} ${item.label}`
    const over = item.value > item.max
    const ahead = item.target !== undefined && item.value > item.target
    const tone = over ? 'bad' : ahead ? 'warn' : 'neutral'
    return (
      <>
        <span className="flex justify-between gap-2 text-sm">
          <span className="flex min-w-0 items-center gap-2">
            {item.group === undefined && item.icon !== undefined && (
              <Icon name={item.icon} label={item.label} />
            )}
            <span className="truncate">{item.label}</span>
          </span>
          <span className="shrink-0 tabular-nums">{amount(item)}</span>
        </span>
        <Meter
          bare
          value={item.value}
          max={item.max}
          tone={tone}
          {...(item.target !== undefined && { target: item.target })}
          sentence={`${name}: ${amount(item)}${
            item.target === undefined ? '' : `, pace ${f.number(item.target)}`
          }`}
        />
        <span className="flex h-4 justify-between gap-2 text-xs text-muted-foreground">
          {over ? (
            <Status tone="bad">Over the limit</Status>
          ) : ahead ? (
            <Status tone="warn">Ahead of pace</Status>
          ) : (
            <span />
          )}
          {item.resetsAt !== undefined && frame.now !== 0 && (
            <span className="truncate">{`Resets ${f.relative(Date.parse(item.resetsAt), frame.now, { style: 'short' })}`}</span>
          )}
        </span>
      </>
    )
  }

  return (
    <Frame {...frame} expected={expected} emptyText="The source gave no limits">
      {(items, loading) => {
        const known = items.filter((item) => item !== undefined)
        const ordered = known.length === items.length ? tightestFirst(known) : items
        const folded = !all && !loading && ordered.length > NARROW_MAX
        // A narrow card shows the tightest limits, each still under the name of its group.
        const tight = new Set(ordered.slice(0, NARROW_MAX))
        const hidden = (item: MeterItem | undefined) => folded && !tight.has(item)
        const blocks = blocksOf(ordered, items)
        return (
          <div className="flex flex-col gap-3">
            <ul
              aria-label={frame.title}
              className={cn(
                'grid gap-x-6 @regular:grid-cols-2',
                // Blocks stand further apart than the rows inside one, so a head is read with what follows it.
                blocks.some((block) => block.group !== undefined) ? 'gap-y-5' : 'gap-y-3',
              )}
            >
              {blocks.map((block) => (
                <li
                  key={block.key}
                  className={cn(
                    'flex min-w-0 flex-col gap-2',
                    block.items.every(hidden) && '@max-regular:hidden',
                  )}
                >
                  {block.group !== undefined && (
                    <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                      {block.icon !== undefined && <Icon name={block.icon} label={block.group} />}
                      <span className="truncate">{block.group}</span>
                    </span>
                  )}
                  {block.items.map((item, index) => (
                    <div
                      key={item?.id ?? index}
                      className={cn(
                        'flex min-w-0 flex-col gap-1',
                        hidden(item) && '@max-regular:hidden',
                      )}
                    >
                      {row(item, loading)}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
            {folded && (
              <div className="flex @regular:hidden">
                <Button variant="ghost" onClick={() => setAll(true)}>
                  <ChevronDown />
                  {`All ${ordered.length} limits`}
                </Button>
              </div>
            )}
          </div>
        )
      }}
    </Frame>
  )
}
