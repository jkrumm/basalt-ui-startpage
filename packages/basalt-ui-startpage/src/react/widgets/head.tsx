/**
 * The head of a card: title, one line of facts and a mark, built from the parts basalt-ui's card docs allow in place of
 * `CardBand`. `CardBand` brings the card menu and the info popover with it, which no widget here has and which alone
 * would put the page over its first-load budget (docs/concept.md, Painting).
 */
import { Heading } from 'basalt-ui/page'
import type { ReactElement, ReactNode } from 'react'
import { PageLink } from '../page-link.tsx'

export function Head({
  title,
  link,
  facts,
  mark,
}: {
  title: string
  /** Where the title leads; left out, it is text. */
  link?: string | undefined
  /** Left out: the head has no second line. */
  facts?: string | undefined
  mark?: ReactNode
}): ReactElement {
  return (
    <div className="flex min-w-0 flex-col px-4 pt-3 pb-2 @max-regular:px-3 @max-regular:pt-2 @max-regular:pb-1">
      <div className="flex h-5 min-w-0 items-center gap-2">
        <Heading level={3}>
          {link === undefined ? (
            title
          ) : (
            <PageLink href={link} className="rounded-sm focus-ring hover:underline">
              {title}
            </PageLink>
          )}
        </Heading>
        {mark}
      </div>
      {facts !== undefined && (
        <p className="m-0 h-4 truncate text-xs text-muted-foreground">{facts}</p>
      )}
    </div>
  )
}
