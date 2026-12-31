import { cn, useFormat } from 'basalt-ui'
import { DividedItem, DividedList } from 'basalt-ui/page'
import { Status } from 'basalt-ui/ui/status'
import { useState, type ReactElement } from 'react'
import type { ListItem } from '../../core/shapes.ts'
import { PageLink } from '../page-link.tsx'
import { Fill, FILL_MAX } from './fill.tsx'
import { Fold, PHONE_ROWS } from './fold.tsx'
import { Frame, Hold, type WidgetProps } from './frame.tsx'
import { STATE_TONE, STATE_WORD } from './state.ts'

export type ListProps = WidgetProps<'list'> & {
  /** The items the card asks room for; where its row is taller it takes more. */
  readonly limit?: number | undefined
}

const ROW = 'flex h-full items-center gap-3'

/** One line per item: name, detail, value and age; the value of one that is off carries its colour. */
export function ListWidget({ limit, ...frame }: ListProps): ReactElement {
  const f = useFormat()
  const [all, setAll] = useState(false)

  const valueOf = ({ value, state }: ListItem) => {
    const words = typeof value === 'number' ? f.number(value) : value
    if (state === undefined || state === 'ok') return words
    return <Status tone={STATE_TONE[state]}>{words ?? STATE_WORD[state]}</Status>
  }

  const row = (item: ListItem | undefined, loading: boolean) =>
    item === undefined ? (
      <div className={cn(ROW, 'justify-between')}>
        <span className="text-sm">
          <Hold loading={loading} className="w-40" />
        </span>
        <span className="text-xs">
          <Hold loading={loading} className="w-16" />
        </span>
      </div>
    ) : (
      <div className={cn(ROW, 'text-sm')}>
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <PageLink
            href={item.link ?? ''}
            className="truncate leading-6 @max-regular/page:leading-10"
          >
            {item.label}
          </PageLink>
          {item.detail !== undefined && (
            <span className="truncate text-xs text-muted-foreground">{item.detail}</span>
          )}
        </span>
        <span className="shrink-0 tabular-nums">{valueOf(item)}</span>
        {item.at !== undefined && frame.now !== 0 && (
          <span className="w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
            {f.relative(Date.parse(item.at), frame.now, { style: 'compact' })}
          </span>
        )}
      </div>
    )

  return (
    <Frame
      {...frame}
      expected={limit ?? 5}
      emptyText="Nothing here right now"
      action={(items) =>
        !all &&
        items.slice(0, limit).length > PHONE_ROWS && (
          <Fold
            count={items.slice(0, limit).length}
            noun="entries"
            className="hidden @max-regular/page:block"
            onOpen={() => setAll(true)}
          />
        )
      }
    >
      {(items, loading) => {
        const asked = items.slice(0, limit)
        // All that was asked, and beyond it up to FILL_MAX for height the card is given.
        const shown = items.slice(0, Math.max(asked.length, FILL_MAX))
        const folded = !all && asked.length > PHONE_ROWS
        return (
          <Fill rows={asked.length} row={7}>
            <DividedList label={frame.title} padding="none">
              {shown.map((item, index) => (
                <DividedItem
                  key={item?.id ?? index}
                  className={cn(
                    // The hairline is part of the row's height.
                    'h-7 shrink-0 grow @regular/page:max-h-9 @max-regular/page:h-10',
                    // Past what was asked, a row is only for height the card is given.
                    index >= asked.length && '@max-regular/page:hidden',
                    folded && index >= PHONE_ROWS && '@max-regular/page:hidden',
                    folded && index === PHONE_ROWS - 1 && '@max-regular/page:border-b-0',
                  )}
                >
                  {row(item, loading)}
                </DividedItem>
              ))}
            </DividedList>
          </Fill>
        )
      }}
    </Frame>
  )
}
