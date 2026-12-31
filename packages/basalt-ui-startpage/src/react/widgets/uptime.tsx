import { cn, useFormat } from 'basalt-ui'
import { useState, type ReactElement } from 'react'
import type { ItemState, StatusItem } from '../../core/shapes.ts'
import { PageLink } from '../page-link.tsx'
import { MiniBars } from './chart.tsx'
import { Fold, PHONE_ROWS } from './fold.tsx'
import { Frame, Hold, type WidgetProps } from './frame.tsx'
import { STATE_TONE, STATE_WORD } from './state.ts'

export type UptimeProps = WidgetProps<'status'> & { readonly expected?: number | undefined }

/** A day's state is its height as well as its colour; a day without data is the lowest. */
const TICK_HEIGHT: Record<ItemState, number> = { unknown: 1, paused: 1, ok: 2, warn: 3, down: 4 }

const DAY_MS = 86_400_000
const DAYS = 30

const ROW = 'flex h-6 items-center gap-3 text-sm @max-regular/page:h-10'

/** The lowest uptime first: what a narrow card shows of a long list. */
function worstOf(items: readonly (StatusItem | undefined)[]): Set<StatusItem | undefined> {
  const known = items.filter((item) => item !== undefined)
  const ranked = known.toSorted((a, b) => (a.uptime ?? 101) - (b.uptime ?? 101))
  return new Set(ranked.slice(0, PHONE_ROWS))
}

/**
 * A tick per past day, its height saying its state as its colour does, and the uptime of those days. The strip takes the
 * width its cell has; a narrow card shows the lowest uptimes, each in its place, and the rest behind one press.
 */
export function UptimeWidget({ expected = 20, ...frame }: UptimeProps): ReactElement {
  const f = useFormat()
  const [all, setAll] = useState(false)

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
    const series = (item.series ?? []).slice(-DAYS)
    // Days before the first known one stay blank, so today stands at the right edge of every strip.
    const blank = Array.from({ length: DAYS - series.length }, () => null)
    const off = series.filter((state) => state !== 'ok').length
    return (
      <>
        <span className="flex w-24 shrink-0">
          <PageLink
            href={item.link ?? ''}
            className="flex-1 truncate leading-6 @max-regular/page:leading-10"
          >
            {item.label}
          </PageLink>
        </span>
        <span data-startpage="strip" className="min-w-0 flex-1">
          {series.length > 0 && (
            <MiniBars
              form="bars"
              max={4}
              height={16}
              common="neutral"
              points={[
                ...blank,
                ...series.map((state, day) => ({
                  // A day that was well takes no colour: colour is for what was not.
                  tone: state === 'ok' ? ('neutral' as const) : STATE_TONE[state],
                  value: TICK_HEIGHT[state],
                  text: STATE_WORD[state],
                  at: frame.now - (series.length - 1 - day) * DAY_MS,
                })),
              ]}
              sentence={`${item.label}: ${off} of ${series.length} days not up`}
            />
          )}
        </span>
        <span className="flex w-12 shrink-0 justify-end text-xs text-muted-foreground tabular-nums">
          {item.uptime === undefined
            ? '–'
            : f.percent(item.uptime / 100, { maximumFractionDigits: 1 })}
        </span>
      </>
    )
  }

  return (
    <Frame
      {...frame}
      expected={expected}
      period="30 days to today · tall: not up"
      emptyText="The source gave no uptime"
      action={(items) =>
        !all &&
        items.length > PHONE_ROWS && (
          <Fold
            count={items.length}
            noun="strips"
            className="@regular:hidden"
            onOpen={() => setAll(true)}
          />
        )
      }
    >
      {(items, loading) => {
        const folded = !all && items.length > PHONE_ROWS
        const worst = worstOf(items)
        const hidden = (item: StatusItem | undefined, index: number) =>
          folded && (item === undefined ? index >= PHONE_ROWS : !worst.has(item))
        return (
          <ul
            aria-label={frame.title}
            data-startpage="uptime"
            className="grid gap-x-8 @regular:grid-cols-2"
          >
            {items.map((item, index) => (
              <li
                key={item?.id ?? index}
                className={cn(ROW, hidden(item, index) && '@max-regular:hidden')}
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
