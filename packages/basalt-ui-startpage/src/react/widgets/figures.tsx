import { useFormat } from 'basalt-ui'
import { DeltaBadge } from 'basalt-ui/ui/badge'
import type { ReactElement } from 'react'
import type { StatItem } from '../../core/shapes.ts'
import { PageLink } from '../page-link.tsx'
import { Sparkline } from './chart.tsx'
import { Frame, Hold, type WidgetProps } from './frame.tsx'

export type FiguresProps = WidgetProps<'stat'> & {
  readonly expected?: number | undefined
  /** What the line and the change of each figure cover. */
  readonly period?: string | undefined
}

/** One line per figure: value, unit, the change and its line; which direction is good is not known, so no change takes a verdict colour. */
export function FiguresWidget({
  expected = 4,
  period = 'Last 24 hours, change on the day before',
  ...frame
}: FiguresProps): ReactElement {
  const f = useFormat()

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
    const sign = item.trend !== undefined && item.trend > 0 ? '+' : ''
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
        <span className="flex w-13 shrink-0">
          {item.trend !== undefined && (
            <DeltaBadge polarity="neutral" value={`${sign}${f.number(item.trend)}`} />
          )}
        </span>
        <span data-startpage="line" className="h-5 w-20 shrink-0">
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
    <Frame {...frame} expected={expected} period={period} emptyText="The source gave no figures">
      {(items, loading) => (
        <ul aria-label={frame.title} data-startpage="figures" className="grid gap-x-4 gap-y-1.5">
          {items.map((item, index) => (
            <li key={item?.id ?? index} className="flex h-8 min-w-0 items-center gap-2">
              {figure(item, loading)}
            </li>
          ))}
        </ul>
      )}
    </Frame>
  )
}
