import { useFormat } from 'basalt-ui'
import { DividedItem, DividedList } from 'basalt-ui/page'
import { Photo } from 'basalt-ui/ui/photo'
import type { ReactElement } from 'react'
import { wellFormed } from '../../core/link.ts'
import type { ListItem } from '../../core/shapes.ts'
import { PageLink } from '../page-link.tsx'
import { serverUrl } from '../server.ts'
import { Frame, Hold, type WidgetProps } from './frame.tsx'

export type FeedProps = WidgetProps<'list'> & {
  /** The most entries drawn. */
  readonly limit?: number | undefined
  /** Where the page's own server gives the picture of an entry; left out, no pictures are drawn. */
  readonly picture?: ((item: ListItem) => string | undefined) | undefined
}

/** The page's own route to the picture of an entry. An id can hold half a character, which no address takes. */
export function picturePath(source: string, id: string): string {
  return serverUrl(`/api/images/${source}?item=${encodeURIComponent(wellFormed(id))}`)
}

/** One entry per row: title, source and age, with its picture where asked for. */
export function FeedWidget({ limit, picture, ...props }: FeedProps): ReactElement {
  const f = useFormat()
  // A stored page does not know the time (now 0): it says nothing about age, and the live page takes over.
  const { envelope } = props
  const frame: WidgetProps<'list'> =
    props.now === 0 && envelope?.data != null
      ? {
          ...props,
          envelope: {
            ...envelope,
            data: envelope.data,
            at: envelope.at!,
            state: 'fresh',
            error: null,
          },
        }
      : props

  const face = (item: ListItem | undefined) => {
    if (picture === undefined) return null
    const src = item === undefined ? undefined : picture(item)
    // A quiet box with or without a picture, so the titles stand in one line and none reads as broken.
    return (
      <span className="h-10 w-14 shrink-0 rounded-sm bg-muted">
        {src !== undefined && <Photo src={src} alt="" className="h-10 w-14" />}
      </span>
    )
  }

  const row = (item: ListItem | undefined, loading: boolean) => (
    <div className="flex h-12 items-center gap-3">
      {face(item)}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm">
          {item === undefined ? (
            <Hold loading={loading} className="w-56" />
          ) : (
            <PageLink href={item.link ?? ''}>{item.label}</PageLink>
          )}
        </span>
        <span className="flex h-4 gap-2 text-xs text-muted-foreground">
          {item === undefined ? (
            <Hold loading={loading} className="w-24" />
          ) : (
            <>
              <span className="truncate">{item.detail}</span>
              {item.at !== undefined && props.now !== 0 && (
                <span className="shrink-0 tabular-nums">
                  {f.relative(Date.parse(item.at), frame.now, { style: 'short' })}
                </span>
              )}
            </>
          )}
        </span>
      </span>
    </div>
  )

  return (
    <Frame {...frame} expected={limit ?? 5} emptyText="No entries">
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
