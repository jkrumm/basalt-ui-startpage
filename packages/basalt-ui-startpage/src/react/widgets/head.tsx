/**
 * The head of a card, one line of 32 px: title, facts and a mark side by side, built from the parts basalt-ui's card docs allow in place of
 * `CardBand`. `CardBand` brings the card menu and the info popover with it, which no widget here has and which alone
 * would put the page over its first-load budget (docs/concept.md, Painting).
 */
import { cn } from 'basalt-ui'
import { Heading } from 'basalt-ui/page'
import type { ReactElement, ReactNode } from 'react'
import { PageLink } from '../page-link.tsx'

export function Head({
  title,
  link,
  facts,
  mark,
  action,
  tabbed = false,
}: {
  title: string
  /** Where the title leads; left out, it is text. */
  link?: string | undefined
  facts?: ReactNode
  mark?: ReactNode
  /** Stands at the right edge. */
  action?: ReactNode
  /** The action is a row of tabs: a narrow card gives them a second line. */
  tabbed?: boolean | undefined
}): ReactElement {
  return (
    <div
      className={cn(
        'flex h-8 min-w-0 items-center gap-2 px-4 @max-regular:px-3',
        tabbed && '@max-regular:h-16 @max-regular:flex-wrap @max-regular:content-center',
      )}
    >
      <Heading
        level={3}
        className={cn('max-w-2/3 shrink-0', link === undefined ? 'truncate' : 'relative flex')}
      >
        {link === undefined ? (
          title
        ) : (
          // The touch target reaches past the line, which is 24 px high.
          <PageLink
            href={link}
            className="truncate rounded-sm leading-6 focus-ring after:absolute after:inset-x-0 after:-inset-y-2 hover:underline"
          >
            {title}
          </PageLink>
        )}
      </Heading>
      {facts && (
        <span
          className={cn('text-xs text-muted-foreground', mark ? 'shrink-0' : 'min-w-0 truncate')}
        >
          {facts}
        </span>
      )}
      {mark}
      {action}
    </div>
  )
}
