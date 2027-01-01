import { cn, useFormat } from 'basalt-ui'
import { Photo } from 'basalt-ui/ui/photo'
import { useState, type ReactElement } from 'react'
import { wellFormed } from '../../core/link.ts'
import type { ListItem } from '../../core/shapes.ts'
import { PageLink } from '../page-link.tsx'
import { serverUrl } from '../server.ts'
import { Fill, FILL_MAX } from './fill.tsx'
import { Fold, PHONE_ROWS } from './fold.tsx'
import { Frame, Hold, type WidgetProps } from './frame.tsx'

export type FeedProps = WidgetProps<'list'> & {
  /** The entries the card asks room for; where its row is taller it takes more. */
  readonly limit?: number | undefined
  /** Where the page's own server gives the picture of an entry; left out, no pictures are drawn. */
  readonly picture?: ((item: ListItem) => string | undefined) | undefined
}

/** The page's own route to the picture of an entry. An id can hold half a character, which no address takes. */
export function picturePath(source: string, id: string): string {
  return serverUrl(`/api/images/${source}?item=${encodeURIComponent(wellFormed(id))}`)
}

// A hairline above every row but the first. An entry with pictures beside it is taller, so they can be seen.
const ENTRY = 'min-w-0 shrink-0 grow border-t border-border first:border-t-0 @max-regular/page:h-11'

/**
 * One line per entry: title, then source and age at the right edge, with its picture where asked for and the feed has
 * one. A card of one source leaves the source out. A phone sets source and age under the title, in the height a finger
 * needs.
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
    const src = item === undefined ? undefined : picture?.(item)
    // A quiet box with or without a picture, so the titles stand in one line and none reads as broken.
    return (
      <span className="h-7 w-12 shrink-0 overflow-clip rounded-chip bg-muted">
        {src !== undefined && <Photo src={src} alt="" className="h-7 w-12" />}
      </span>
    )
  }

  // The source of a card of one feed is its title, so the rows do not repeat it.
  const data = envelope?.data ?? []
  const oneSource = data.length > 1 && data.every((item) => item.detail === data[0]?.detail)
  // No picture in the whole list: no column of empty boxes.
  const pictured =
    picture !== undefined && (data.length === 0 || data.some((item) => item.image !== undefined))

  const row = (item: ListItem | undefined, loading: boolean) => (
    <div className="relative flex h-full items-center gap-3">
      {pictured && face(item)}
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
          className={cn(
            'flex h-4 max-w-1/2 shrink-0 justify-end gap-2 text-xs text-muted-foreground @max-regular/page:max-w-full @max-regular/page:justify-start',
            !oneSource && 'min-w-32',
          )}
        >
          {item === undefined ? (
            <Hold loading={loading} className="w-24" />
          ) : (
            <>
              {!oneSource && <span className="min-w-0 truncate">{item.detail}</span>}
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
      emptyText="No entries right now"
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
          <Fill rows={asked.length} row={pictured ? 8 : 7}>
            <ul aria-label={frame.title} className="flex flex-col">
              {shown.map((item, index) => (
                <li
                  key={item?.id ?? index}
                  className={cn(
                    ENTRY,
                    pictured ? 'h-8 @regular/page:max-h-10' : 'h-7 @regular/page:max-h-9',
                    index >= asked.length && '@max-regular/page:hidden',
                    folded && index >= PHONE_ROWS && '@max-regular/page:hidden',
                  )}
                >
                  {row(item, loading)}
                </li>
              ))}
            </ul>
          </Fill>
        )
      }}
    </Frame>
  )
}
