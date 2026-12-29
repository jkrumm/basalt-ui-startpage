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

const ROW = 'grid h-9 grid-cols-4 items-center gap-3'

/** One line per machine: its name and three meters. An unknown one is grey and says when it last reported. */
export function MachinesWidget({ expected = 4, ...frame }: MachinesProps): ReactElement {
  const f = useFormat()

  const second = (item: MachineItem) =>
    item.state === 'ok' ? (
      <span className="truncate text-xs text-muted-foreground">{item.note}</span>
    ) : (
      <Status tone={STATE_TONE[item.state]} truncate>
        {STATE_WORD[item.state]}
      </Status>
    )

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
        <span className="text-sm">
          <Hold loading={loading} className="w-20" />
        </span>
        {METERS.map(([name]) => (
          <span key={name} className="text-xs">
            <Hold loading={loading} />
          </span>
        ))}
      </div>
    ) : (
      <div className={cn(ROW, item.state === 'unknown' && 'text-muted-foreground')}>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm">{item.label}</span>
          {second(item)}
        </span>
        {item.state === 'unknown' && (
          <span className="col-span-3 truncate text-xs">{lastSeen(item)}</span>
        )}
        {(item.state === 'unknown' ? [] : METERS).map(([name, key]) => {
          const value = item[key]
          const text =
            value === undefined ? '–' : f.percent(value / 100, { maximumFractionDigits: 0 })
          return (
            <span key={key} className="flex min-w-0 flex-col gap-1">
              <span className="flex justify-between gap-1 text-xs">
                <span className="truncate text-muted-foreground">{name}</span>
                <span className="tabular-nums">{text}</span>
              </span>
              <Meter
                bare
                value={value ?? null}
                max={100}
                sentence={`${item.label} ${name} ${text}`}
              />
            </span>
          )
        })}
      </div>
    )

  return (
    <Frame {...frame} expected={expected} emptyText="The source gave no machines">
      {(items, loading) => (
        <DividedList label={frame.title} padding="compact">
          {items.map((item, index) => (
            <DividedItem key={item?.id ?? index}>{row(item, loading)}</DividedItem>
          ))}
        </DividedList>
      )}
    </Frame>
  )
}
