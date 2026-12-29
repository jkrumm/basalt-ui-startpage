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

/** Value, unit and the change; which direction is good is not known, so no change takes a verdict colour. */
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
          <span className="text-xs">
            <Hold loading={loading} className="w-16" />
          </span>
          <span className="flex h-7 items-center text-lg">
            <Hold loading={loading} className="w-12" />
          </span>
          <Hold loading={loading} height={24} />
        </>
      )
    }
    const sign = item.trend !== undefined && item.trend > 0 ? '+' : ''
    return (
      <>
        <span className="flex min-w-0 text-xs text-muted-foreground">
          <PageLink href={item.link ?? ''} className="truncate leading-6">
            {item.label}
          </PageLink>
        </span>
        <span className="flex h-7 items-baseline gap-2">
          <span className="text-lg tabular-nums">{f.number(item.value)}</span>
          {item.unit !== undefined && (
            <span className="text-xs text-muted-foreground">{item.unit}</span>
          )}
          {item.trend !== undefined && (
            <DeltaBadge polarity="neutral" value={`${sign}${f.number(item.trend)}`} />
          )}
        </span>
        <span className="h-6">
          {item.series !== undefined && item.series.length > 1 && (
            <Sparkline
              height={24}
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
        <ul aria-label={frame.title} className="grid grid-cols-2 gap-x-4 gap-y-3">
          {items.map((item, index) => (
            <li key={item?.id ?? index} className="flex min-w-0 flex-col gap-1">
              {figure(item, loading)}
            </li>
          ))}
        </ul>
      )}
    </Frame>
  )
}
