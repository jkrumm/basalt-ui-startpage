import { useFormat } from 'basalt-ui'
import { MiniBars } from 'basalt-ui/charts'
import { Status } from 'basalt-ui/ui/status'
import type { ReactElement } from 'react'
import type { ItemState, StatusItem } from '../../core/shapes.ts'
import { PageLink } from '../page-link.tsx'
import { Frame, Hold, type WidgetProps } from './frame.tsx'
import { STATE_TONE, STATE_WORD } from './state.ts'

export type UptimeProps = WidgetProps<'status'> & { readonly expected?: number | undefined }

/** A day's state is its height as well as its colour; a day without data is the lowest. */
const TICK_HEIGHT: Record<ItemState, number> = { unknown: 1, paused: 1, ok: 2, warn: 3, down: 4 }

const DAY_MS = 86_400_000

const ROW = 'flex h-6 items-center gap-3 text-sm'

/** A tick per past day, its height saying its state as its colour does, and the uptime of those days. */
export function UptimeWidget({ expected = 20, ...frame }: UptimeProps): ReactElement {
  const f = useFormat()

  const row = (item: StatusItem | undefined, loading: boolean) => {
    if (item === undefined) {
      return (
        <>
          <Hold loading={loading} className="w-16" />
          <Hold loading={loading} height={16} />
          <Hold loading={loading} className="w-10" />
        </>
      )
    }
    const series = item.series ?? []
    const off = series.filter((state) => state !== 'ok').length
    return (
      <>
        <span className="flex w-24 shrink-0">
          <PageLink href={item.link ?? ''} className="flex-1 truncate leading-6">
            {item.label}
          </PageLink>
        </span>
        <span className="min-w-0 flex-1">
          {series.length > 0 && (
            <MiniBars
              form="bars"
              max={4}
              width={150}
              height={16}
              common="good"
              points={series.map((state, day) => ({
                tone: STATE_TONE[state],
                value: TICK_HEIGHT[state],
                text: STATE_WORD[state],
                at: frame.now - (series.length - 1 - day) * DAY_MS,
              }))}
              sentence={`${item.label}: ${off} of ${series.length} days not up`}
            />
          )}
        </span>
        <span className="flex w-16 shrink-0 justify-end text-xs text-muted-foreground tabular-nums">
          {item.state !== 'ok' ? (
            <Status tone={STATE_TONE[item.state]} truncate>
              {STATE_WORD[item.state]}
            </Status>
          ) : item.uptime === undefined ? (
            '–'
          ) : (
            f.percent(item.uptime / 100, { maximumFractionDigits: 1 })
          )}
        </span>
      </>
    )
  }

  return (
    <Frame
      {...frame}
      expected={expected}
      period="Last 30 days"
      emptyText="The source gave no uptime"
    >
      {(items, loading) => (
        <ul aria-label={frame.title} className="grid gap-x-8 gap-y-1 @wide:grid-cols-3">
          {items.map((item, index) => (
            <li key={item?.id ?? index} className={ROW}>
              {row(item, loading)}
            </li>
          ))}
        </ul>
      )}
    </Frame>
  )
}
