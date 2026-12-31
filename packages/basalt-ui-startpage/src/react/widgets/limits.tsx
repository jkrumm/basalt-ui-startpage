import { cn, useFormat } from 'basalt-ui'
import { Meter } from 'basalt-ui/ui/meter'
import { useState, type ReactElement } from 'react'
import type { MeterItem } from '../../core/shapes.ts'
import { Icon } from '../icons.ts'
import { Fold } from './fold.tsx'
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

const ROW = 'flex max-h-10 min-h-7 min-w-0 grow items-center gap-2 text-sm'

/**
 * One line per limit: its meter with where it should be by now, the figure and when it starts over. The meters of a
 * group, such as the windows of one subscription, stand as one block beside its mark and name; the block of the
 * tightest comes first.
 */
export function LimitsWidget({ expected = 4, ...frame }: LimitsProps): ReactElement {
  const f = useFormat()
  const [all, setAll] = useState(false)

  const amount = (item: MeterItem) => {
    if (item.unit === '%' && item.max === 100) return f.percent(item.value / 100)
    const unit = item.unit === undefined ? '' : ` ${item.unit}`
    return `${f.number(item.value)} of ${f.number(item.max)}${unit}`
  }

  // Amounts such as "640 of 1,000 GB" get one width in every row, or the bars would end at different places.
  const amounts = frame.envelope?.data?.some((item) => item.unit !== '%' || item.max !== 100)

  const row = (item: MeterItem | undefined, loading: boolean) => {
    if (item === undefined) {
      return (
        <>
          <span className="w-32 shrink-0">
            <Hold loading={loading} />
          </span>
          <span className="flex-1">
            <Hold loading={loading} height={8} />
          </span>
          <span className="w-16 shrink-0">
            <Hold loading={loading} />
          </span>
        </>
      )
    }
    const name = item.group === undefined ? item.label : `${item.group} ${item.label}`
    const over = item.value > item.max
    const ahead = item.target !== undefined && item.value > item.target
    const tone = over ? 'bad' : ahead ? 'warn' : 'neutral'
    // The bar shows it to the eye: past its mark, or full with a figure over the limit.
    const verdict = over ? ', over the limit' : ahead ? ', ahead of pace' : ''
    return (
      <>
        <span className="flex w-24 min-w-0 items-center gap-2">
          {item.group === undefined && item.icon !== undefined && (
            <Icon name={item.icon} label={item.label} />
          )}
          <span className="truncate text-muted-foreground">{item.label}</span>
        </span>
        <Meter
          bare
          className="min-w-8 flex-1"
          value={item.value}
          max={item.max}
          tone={tone}
          {...(item.target !== undefined && { target: item.target })}
          sentence={`${name}: ${amount(item)}${
            item.target === undefined ? '' : `, pace ${f.number(item.target)}`
          }${verdict}`}
        />
        <span
          className={cn('min-w-9 shrink-0 text-right tabular-nums', amounts && '@regular:min-w-32')}
        >
          {amount(item)}
        </span>
        <span className="w-12 shrink-0 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          {item.resetsAt !== undefined && frame.now !== 0 && (
            <>
              <span className="sr-only">Resets </span>
              {f.relative(Date.parse(item.resetsAt), frame.now, { style: 'compact' })}
            </>
          )}
        </span>
      </>
    )
  }

  return (
    <Frame
      {...frame}
      expected={expected}
      emptyText="No limits yet"
      action={(items) =>
        !all &&
        items.length > NARROW_MAX && (
          <Fold
            count={items.length}
            noun="limits"
            className="@regular:hidden"
            onOpen={() => setAll(true)}
          />
        )
      }
    >
      {(items, loading) => {
        const known = items.filter((item) => item !== undefined)
        const ordered = known.length === items.length ? tightestFirst(known) : items
        const folded = !all && ordered.length > NARROW_MAX
        // A narrow card shows the tightest limits, each still under the name of its group.
        const tight = new Set(ordered.slice(0, NARROW_MAX))
        const hidden = (item: MeterItem | undefined, index: number) =>
          folded && (item === undefined ? index >= NARROW_MAX : !tight.has(item))
        const blocks = blocksOf(ordered, items)
        return (
          <ul aria-label={frame.title} data-startpage="limits" className="grid flex-1 gap-x-8">
            {blocks.map((block, place) => (
              <li
                key={block.key}
                className={cn(
                  'flex min-w-0 gap-2',
                  block.items.every((item) => hidden(item, place)) && '@max-regular:hidden',
                )}
              >
                {block.group !== undefined && (
                  <span className="flex h-7 w-24 shrink-0 items-center gap-2 text-sm">
                    {block.icon !== undefined && <Icon name={block.icon} label={block.group} />}
                    <span className="truncate">{block.group}</span>
                  </span>
                )}
                <div className="flex min-w-0 flex-1 flex-col">
                  {block.items.map((item, index) => (
                    <div
                      key={item?.id ?? index}
                      className={cn(ROW, hidden(item, place) && '@max-regular:hidden')}
                    >
                      {row(item, loading)}
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )
      }}
    </Frame>
  )
}
