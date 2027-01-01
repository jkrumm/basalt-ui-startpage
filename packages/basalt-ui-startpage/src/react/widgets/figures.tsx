import { cn, useFormat } from 'basalt-ui'
import { DeltaBadge } from 'basalt-ui/ui/badge'
import type { ReactElement } from 'react'
import type { StatItem } from '../../core/shapes.ts'
// Types only: the schemas stay out of the client's first load.
import type { Rise } from '../../core/widget.ts'
import { PageLink } from '../page-link.tsx'
import { Sparkline } from './chart.tsx'
import { Frame, Hold, type WidgetProps } from './frame.tsx'

export type FiguresProps = WidgetProps<'stat'> & {
  readonly expected?: number | undefined
  /** What the line and the change of each figure cover. */
  readonly period?: string | undefined
  /** By figure id, what a rise means. A figure left out is good when it rises. */
  readonly rise?: Readonly<Record<string, Rise>> | undefined
}

const POLARITY = { good: 'up-good', bad: 'up-bad', neutral: 'neutral' } as const

/**
 * One line per figure: label, its line over the free width, the change where a rise means something, and value with
 * unit at the right edge. A card of one figure sets it large and takes its height.
 */
export function FiguresWidget({
  expected = 4,
  period,
  rise,
  ...frame
}: FiguresProps): ReactElement {
  const f = useFormat()
  const meaningOf = (id: string): Rise => (rise && Object.hasOwn(rise, id) && rise[id]) || 'good'
  // A change is drawn only where a rise is good or bad: a neutral figure's says nothing.
  const changed = (item: StatItem) => item.trend !== undefined && meaningOf(item.id) !== 'neutral'
  const badges = (frame.envelope?.data ?? []).some(changed)
  // In percent of what it was; a figure that was nothing has none, so its change is a count.
  const changeOf = (value: number, trend: number) => {
    const before = value - trend
    const percent = before === 0 ? undefined : trend / Math.abs(before)
    return percent === undefined
      ? `${trend > 0 ? '+' : ''}${f.number(trend)}`
      : f.percent(percent, { signDisplay: 'exceptZero', maximumFractionDigits: 0 })
  }

  const label = (item: StatItem, className: string) => (
    <PageLink
      href={item.link ?? ''}
      className={cn('min-w-0 truncate text-sm text-muted-foreground', className)}
    >
      {item.label}
    </PageLink>
  )
  const value = (item: StatItem, size: string) => (
    <span className="flex items-baseline justify-end gap-1 whitespace-nowrap">
      <span className={cn('font-medium tabular-nums', size)}>{f.number(item.value)}</span>
      {item.unit !== undefined && (
        <span className="text-xs text-muted-foreground">{item.unit}</span>
      )}
    </span>
  )
  const badge = (item: StatItem) =>
    item.trend !== undefined &&
    changed(item) && (
      <DeltaBadge
        polarity={POLARITY[meaningOf(item.id)]}
        value={changeOf(item.value, item.trend)}
      />
    )
  const line = (item: StatItem, height: number) =>
    item.series !== undefined &&
    item.series.length > 1 && (
      <Sparkline
        height={height}
        points={item.series}
        sentence={`${item.label}, the last ${item.series.length} values`}
        tooltip={false}
      />
    )

  const row = (item: StatItem | undefined, loading: boolean) =>
    item === undefined ? (
      <>
        <span className="w-16 text-sm">
          <Hold loading={loading} className="w-16" />
        </span>
        <span>
          <Hold loading={loading} height={20} />
        </span>
        {badges && <span />}
        <span className="w-8">
          <Hold loading={loading} className="w-8" />
        </span>
      </>
    ) : (
      <>
        {label(item, 'leading-8 @max-regular/page:leading-10')}
        <span data-startpage="line" className="h-5 min-w-0">
          {line(item, 20)}
        </span>
        {badges && <span className="flex justify-end">{badge(item)}</span>}
        {value(item, 'text-md')}
      </>
    )

  return (
    <Frame
      {...frame}
      expected={expected}
      period={period ?? (badges ? 'Last 24 hours, change on the day before' : 'Last 24 hours')}
      emptyText="No figures yet"
    >
      {(items, loading) => {
        const [only] = items
        if (items.length === 1 && only !== undefined) {
          return (
            <div data-startpage="figure" className="flex flex-1 flex-col justify-between gap-2">
              {label(only, '')}
              {only.series !== undefined && <span className="h-10">{line(only, 40)}</span>}
              <span className="flex items-baseline justify-end gap-2">
                {badge(only)}
                {value(only, 'text-2xl')}
              </span>
            </div>
          )
        }
        return (
          <ul
            aria-label={frame.title}
            data-startpage="figures"
            data-badges={badges || undefined}
            className="grid flex-1 gap-x-3 gap-y-1.5"
          >
            {items.map((item, index) => (
              <li
                key={item?.id ?? index}
                className="col-span-full grid min-h-8 min-w-0 grid-cols-subgrid items-center"
              >
                {row(item, loading)}
              </li>
            ))}
          </ul>
        )
      }}
    </Frame>
  )
}
