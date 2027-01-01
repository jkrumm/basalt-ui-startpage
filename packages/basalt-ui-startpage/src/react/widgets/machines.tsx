import { cn, useFormat } from 'basalt-ui'
import { DividedItem, DividedList } from 'basalt-ui/page'
import { Meter } from 'basalt-ui/ui/meter'
import { Status } from 'basalt-ui/ui/status'
import type { ReactElement } from 'react'
import type { MachineItem } from '../../core/shapes.ts'
import { Frame, Hold, type WidgetProps } from './frame.tsx'
import { STATE_TONE, STATE_WORD } from './state.ts'

export type MachinesProps = WidgetProps<'machine'> & { readonly expected?: number | undefined }

const METERS = [
  ['CPU', 'cpu'],
  ['RAM', 'memory'],
  ['Disk', 'disk'],
] as const

// A phone has no width for a name and three meters in one line, so the meters take a second one.
const ROW =
  'grid h-full grid-cols-10 items-center gap-3 @max-regular/page:grid-cols-3 @max-regular/page:content-center @max-regular/page:gap-y-0'
const NAME = 'col-span-4 flex min-w-0 items-center gap-2 @max-regular/page:col-span-3'
const METER = 'col-span-2 @max-regular/page:col-span-1'

/**
 * One line per machine under the names of the three meters, each with its figure beside it. An unknown one is grey and
 * says when it last reported.
 */
export function MachinesWidget({ expected = 4, ...frame }: MachinesProps): ReactElement {
  const f = useFormat()

  const second = (item: MachineItem) => {
    if (item.state === 'unknown') return null
    return item.state === 'ok' ? (
      item.note !== undefined && (
        <span className="min-w-0 truncate text-xs text-muted-foreground">{item.note}</span>
      )
    ) : (
      <Status tone={STATE_TONE[item.state]} truncate>
        {STATE_WORD[item.state]}
      </Status>
    )
  }

  const lastSeen = (item: MachineItem) => {
    const last = item.at ?? item.since
    if (frame.now === 0) return ''
    return last === undefined
      ? 'Never reported'
      : `Last seen ${f.relative(Date.parse(last), frame.now, { style: 'short' })}`
  }

  const row = (item: MachineItem | undefined, loading: boolean) =>
    item === undefined ? (
      <div className={ROW}>
        <span className={NAME}>
          <Hold loading={loading} className="w-20" />
        </span>
        {METERS.map(([name]) => (
          <span key={name} className={cn(METER, 'text-xs')}>
            <Hold loading={loading} />
          </span>
        ))}
      </div>
    ) : (
      <div className={cn(ROW, item.state === 'unknown' && 'text-muted-foreground')}>
        <span className={NAME}>
          <span className="min-w-0 truncate text-sm">{item.label}</span>
          {second(item)}
        </span>
        {item.state === 'unknown' && (
          <span className="col-span-6 flex min-w-0 items-center gap-2 @max-regular/page:col-span-3">
            <Status tone={STATE_TONE.unknown}>{STATE_WORD.unknown}</Status>
            <span className="truncate text-xs">{lastSeen(item)}</span>
          </span>
        )}
        {(item.state === 'unknown' ? [] : METERS).map(([name, key]) => {
          const value = item[key]
          const text =
            value === undefined ? '–' : f.percent(value / 100, { maximumFractionDigits: 0 })
          return (
            <span key={key} className={cn(METER, 'flex min-w-0 items-center gap-1')}>
              {/* A phone has no head line over the meters, so each says its name. */}
              <span
                aria-hidden
                className="hidden w-7 shrink-0 text-xs text-muted-foreground @max-regular/page:inline"
              >
                {name}
              </span>
              <Meter
                bare
                className="min-w-0 flex-1"
                value={value ?? null}
                max={100}
                sentence={`${item.label} ${name} ${text}`}
              />
              <span className="w-8 shrink-0 text-right text-xs tabular-nums">{text}</span>
            </span>
          )
        })}
      </div>
    )

  return (
    <Frame {...frame} expected={expected} emptyText="No machines yet">
      {(items, loading) => (
        <div className="flex flex-1 flex-col [&>ul]:flex-1">
          {/* Each meter is named by its own sentence, so these words are for the eye. */}
          <div aria-hidden className="h-4 text-xs text-muted-foreground @max-regular/page:hidden">
            <div className={ROW}>
              <span className="col-span-4" />
              {METERS.map(([name]) => (
                <span key={name} className={METER}>
                  {name}
                </span>
              ))}
            </div>
          </div>
          <DividedList label={frame.title} padding="none">
            {items.map((item, index) => (
              <DividedItem
                key={item?.id ?? index}
                className="max-h-10 min-h-7 grow @max-regular/page:min-h-10"
              >
                {row(item, loading)}
              </DividedItem>
            ))}
          </DividedList>
        </div>
      )}
    </Frame>
  )
}
