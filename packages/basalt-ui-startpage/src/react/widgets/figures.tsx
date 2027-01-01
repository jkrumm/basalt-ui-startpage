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

/** One line per figure: value, unit, the change in percent in the colour of what it means, and its line. */
export function FiguresWidget({
  expected = 4,
  period = 'Last 24 hours, change on the day before',
  rise,
  ...frame
}: FiguresProps): ReactElement {
  const f = useFormat()
  const given = frame.envelope?.data ?? []
  const changes = given.some((item) => item.trend !== undefined)
  // In percent of what it was; a figure that was nothing has none, so its change is a count.
  const changeOf = (value: number, trend: number) => {
    const before = value - trend
    const percent = before === 0 ? undefined : trend / Math.abs(before)
    return percent === undefined
      ? `${trend > 0 ? '+' : ''}${f.number(trend)}`
      : f.percent(percent, { signDisplay: 'exceptZero', maximumFractionDigits: 0 })
  }

  // Prices need more room than counts: their rows stand two abreast only on a wide card.
  const long = given.some(
    ({ value, unit = '', trend = 0 }) =>
      f.number(value).length + unit.length > 7 || changeOf(value, trend).length > 4,
  )

  const figure = (item: StatItem | undefined, loading: boolean) => {
    if (item === undefined) {
      return (
        <>
          <span className="flex-1 text-sm">
            <Hold loading={loading} className="w-16" />
          </span>
          <span className="w-24">
            <Hold loading={loading} height={20} />
          </span>
        </>
      )
    }
    return (
      <>
        <PageLink
          href={item.link ?? ''}
          className="min-w-0 flex-1 truncate text-sm leading-8 text-muted-foreground @max-regular/page:leading-10"
        >
          {item.label}
        </PageLink>
        <span className="flex shrink-0 items-baseline gap-1">
          <span className="text-md font-medium tabular-nums">{f.number(item.value)}</span>
          {item.unit !== undefined && (
            <span className="text-xs text-muted-foreground">{item.unit}</span>
          )}
        </span>
        {changes && (
          <span className={cn('flex shrink-0', long ? 'w-24' : 'w-13')}>
            {item.trend !== undefined && (
              <DeltaBadge
                polarity={
                  POLARITY[(rise && Object.hasOwn(rise, item.id) && rise[item.id]) || 'good']
                }
                value={changeOf(item.value, item.trend)}
              />
            )}
          </span>
        )}
        <span data-startpage="line" className={cn('h-5 shrink-0', long ? 'w-9' : 'w-20')}>
          {item.series !== undefined && item.series.length > 1 && (
            <Sparkline
              height={20}
              points={item.series}
              sentence={`${item.label}, the last ${item.series.length} values`}
              tooltip={false}
            />
          )}
        </span>
      </>
    )
  }

  return (
    <Frame {...frame} expected={expected} period={period} emptyText="No figures yet">
      {(items, loading) => (
        <ul
          aria-label={frame.title}
          data-startpage={long ? 'long-figures' : 'figures'}
          className="grid flex-1 gap-x-4 gap-y-1.5"
        >
          {items.map((item, index) => (
            <li key={item?.id ?? index} className="flex min-h-8 min-w-0 items-center gap-2">
              {figure(item, loading)}
            </li>
          ))}
        </ul>
      )}
    </Frame>
  )
}
