import { cn, useFormat } from 'basalt-ui'
import { Button } from 'basalt-ui/ui/button'
import { Meter } from 'basalt-ui/ui/meter'
import { Status } from 'basalt-ui/ui/status'
import { ChevronDown } from 'lucide-react'
import { useState, type ReactElement } from 'react'
import type { MeterItem } from '../../core/shapes.ts'
import { Frame, Hold, type WidgetProps } from './frame.tsx'

export type LimitsProps = WidgetProps<'meter'> & { readonly expected?: number | undefined }

/** The fullest first: the one that runs out soonest is read first. */
export function tightestFirst(items: readonly MeterItem[]): MeterItem[] {
  return items.toSorted((a, b) => b.value / b.max - a.value / a.max)
}

/** How many a narrow card shows before the press. */
const NARROW_MAX = 2

/** Each limit as a meter with where it should be by now and when it starts over. */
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
    const over = item.value > item.max
    const ahead = item.target !== undefined && item.value > item.target
    const tone = over ? 'bad' : ahead ? 'warn' : 'neutral'
    return (
      <>
        <span className="flex justify-between gap-2 text-sm">
          <span className="truncate">{item.label}</span>
          <span className="shrink-0 tabular-nums">{amount(item)}</span>
        </span>
        <Meter
          bare
          value={item.value}
          max={item.max}
          tone={tone}
          {...(item.target !== undefined && { target: item.target })}
          sentence={`${item.label}: ${amount(item)}${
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
        return (
          <div className="flex flex-col gap-3">
            <ul aria-label={frame.title} className="grid gap-x-6 gap-y-3 @regular:grid-cols-2">
              {ordered.map((item, index) => (
                <li
                  key={item?.id ?? index}
                  className={cn(
                    'flex min-w-0 flex-col gap-1',
                    folded && index >= NARROW_MAX && '@max-regular:hidden',
                  )}
                >
                  {row(item, loading)}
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
