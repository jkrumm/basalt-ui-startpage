import { cn, useFormat } from 'basalt-ui'
import { Photo } from 'basalt-ui/ui/photo'
import { useState, type ReactElement } from 'react'
import { wellFormed } from '../../core/link.ts'
import type { ListItem } from '../../core/shapes.ts'
import { PageLink } from '../page-link.tsx'
import { serverUrl } from '../server.ts'
import { Fold, PHONE_ROWS } from './fold.tsx'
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

// A hairline above every row but the first; `styles.css` sets two entries side by side on a wide card.
const ENTRY = 'h-7 min-w-0 border-t border-border first:border-t-0 @max-regular/page:h-11'

/**
 * One line per entry: title, then source and age at the right edge, with its picture where asked for. A phone sets the
 * source and age under the title, in the height a finger needs; a wide card sets two entries side by side.
 */
export function FeedWidget({ limit, picture, ...props }: FeedProps): ReactElement {
  const f = useFormat()
  const [all, setAll] = useState(false)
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
      <span className="h-6 w-9 shrink-0 rounded-sm bg-muted">
        {src !== undefined && <Photo src={src} alt="" className="h-6 w-9" />}
      </span>
    )
  }

  const row = (item: ListItem | undefined, loading: boolean) => (
    <div className="relative flex h-full items-center gap-3">
      {face(item)}
      <span className="flex min-w-0 flex-1 items-center gap-3 @max-regular/page:flex-col @max-regular/page:items-stretch @max-regular/page:gap-0">
        {item === undefined ? (
          <span className="flex-1 text-sm">
            <Hold loading={loading} className="w-56" />
          </span>
        ) : (
          // The whole entry is the target, its source and age included.
          <PageLink
            href={item.link ?? ''}
            className="min-w-0 flex-auto truncate text-sm leading-6 after:absolute after:inset-0"
          >
            {item.label}
          </PageLink>
        )}
        <span
          data-startpage="source"
          className="flex h-4 max-w-1/2 min-w-32 shrink-0 justify-end gap-2 text-xs text-muted-foreground @max-regular/page:max-w-full @max-regular/page:justify-start"
        >
          {item === undefined ? (
            <Hold loading={loading} className="w-24" />
          ) : (
            <>
              <span className="min-w-0 truncate">{item.detail}</span>
              {item.at !== undefined && props.now !== 0 && (
                <span className="w-14 shrink-0 text-right tabular-nums @max-regular/page:w-auto">
                  {f.relative(Date.parse(item.at), frame.now, { style: 'compact' })}
                </span>
              )}
            </>
          )}
        </span>
      </span>
    </div>
  )

  return (
    <Frame
      {...frame}
      expected={limit ?? 5}
      emptyText="No entries"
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
        const shown = items.slice(0, limit)
        const folded = !all && shown.length > PHONE_ROWS
        return (
          <ul aria-label={frame.title} data-startpage="feed" className="grid gap-x-8">
            {shown.map((item, index) => (
              <li
                key={item?.id ?? index}
                className={cn(ENTRY, folded && index >= PHONE_ROWS && '@max-regular/page:hidden')}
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
