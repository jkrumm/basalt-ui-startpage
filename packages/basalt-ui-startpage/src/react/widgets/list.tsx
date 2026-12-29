import { useFormat } from 'basalt-ui'
import { DividedItem, DividedList } from 'basalt-ui/page'
import type { ReactElement } from 'react'
import type { ListItem } from '../../core/shapes.ts'
import { PageLink } from '../page-link.tsx'
import { Frame, Hold, type WidgetProps } from './frame.tsx'

export type ListProps = WidgetProps<'list'> & {
  /** The most items drawn. */
  readonly limit?: number | undefined
}

/** One line per item: name, detail, value and age. */
export function ListWidget({ limit, ...frame }: ListProps): ReactElement {
  const f = useFormat()

  const row = (item: ListItem | undefined, loading: boolean) =>
    item === undefined ? (
      <div className="flex h-6 items-center justify-between gap-3">
        <span className="text-sm">
          <Hold loading={loading} className="w-40" />
        </span>
        <span className="text-xs">
          <Hold loading={loading} className="w-16" />
        </span>
      </div>
    ) : (
      <div className="flex h-6 items-center gap-3 text-sm">
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <PageLink href={item.link ?? ''} className="truncate leading-6">
            {item.label}
          </PageLink>
          {item.detail !== undefined && (
            <span className="truncate text-xs text-muted-foreground">{item.detail}</span>
          )}
        </span>
        {item.value !== undefined && (
          <span className="shrink-0 tabular-nums">
            {typeof item.value === 'number' ? f.number(item.value) : item.value}
          </span>
        )}
        {item.at !== undefined && frame.now !== 0 && (
          <span className="w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
            {f.relative(Date.parse(item.at), frame.now, { style: 'compact' })}
          </span>
        )}
      </div>
    )

  return (
    <Frame {...frame} expected={limit ?? 5} emptyText="The source gave an empty list">
      {(items, loading) => (
        <DividedList label={frame.title} padding="compact">
          {items.slice(0, limit).map((item, index) => (
            <DividedItem key={item?.id ?? index}>{row(item, loading)}</DividedItem>
          ))}
        </DividedList>
      )}
    </Frame>
  )
}
