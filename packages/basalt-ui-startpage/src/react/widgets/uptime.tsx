import { cn, useFormat } from 'basalt-ui'
import { lazy, Suspense, useState, type ReactElement, type ReactNode } from 'react'
import type { StatusItem } from '../../core/shapes.ts'
import { PageLink } from '../page-link.tsx'
import { Fold, PHONE_ROWS } from './fold.tsx'
import { Frame, Hold, type WidgetProps } from './frame.tsx'

export type UptimeProps = WidgetProps<'status'> & { readonly expected?: number | undefined }

const UptimeDays = lazy(() => import('./uptime-days.tsx'))

const ROW = 'flex h-6 items-center gap-3 text-sm @max-regular/page:h-10'
// Its height is fixed, so a longer day moves nothing: one line where the card is wide, more where it is not.
const READOUT =
  'flex h-20 flex-wrap content-start items-center gap-x-4 overflow-hidden text-xs leading-5 tabular-nums @regular:h-10 @wide:h-5'

/** The lowest uptime first: what a narrow card shows of a long list. */
function worstOf(items: readonly (StatusItem | undefined)[]): Set<StatusItem | undefined> {
  const known = items.filter((item) => item !== undefined)
  const ranked = known.toSorted((a, b) => (a.uptime ?? 101) - (b.uptime ?? 101))
  return new Set(ranked.slice(0, PHONE_ROWS))
}

/**
 * A tick per past day, its height saying its state as its colour does, and the uptime of those days. The strip takes the
 * width its cell has; a narrow card shows the lowest uptimes, each in its place, and the rest behind one press. One day is
 * focused across all strips, and a line under them says who was off then; at rest it says today.
 */
export function UptimeWidget({ expected = 20, ...frame }: UptimeProps): ReactElement {
  const f = useFormat()
  const [all, setAll] = useState(false)

  const row = (item: StatusItem | undefined, loading: boolean, strip: ReactNode) => {
    if (item === undefined) {
      return (
        <>
          <Hold loading={loading} className="w-16" />
          <Hold loading={loading} height={16} />
          <Hold loading={loading} className="w-10" />
        </>
      )
    }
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
        <span data-startpage="strip" className="h-4 min-w-0 flex-1">
          {strip}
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
        const list = (strip: (index: number) => ReactNode, readout: ReactNode) => (
          <div className="flex flex-col gap-1">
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
                  {row(item, loading, item && strip(index))}
                </li>
              ))}
            </ul>
            <div data-startpage="day" className={READOUT}>
              {readout}
            </div>
          </div>
        )
        const bare = list(() => null, null)
        const known = items.filter((item) => item !== undefined)
        if (known.length === 0) return bare
        return (
          <Suspense fallback={bare}>
            <UptimeDays items={known} now={frame.now}>
              {list}
            </UptimeDays>
          </Suspense>
        )
      }}
    </Frame>
  )
}
