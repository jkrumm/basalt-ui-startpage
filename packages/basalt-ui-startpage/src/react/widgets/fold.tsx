import { cn } from 'basalt-ui'
import { Button } from 'basalt-ui/ui/button'
import { ChevronDown } from 'lucide-react'
import type { ReactElement } from 'react'

/** How many rows of a long list a phone shows before the press. */
export const PHONE_ROWS = 3

/** The press that shows the rest of a folded card. It stands in the head, so it costs no row and moves nothing. */
export function Fold({
  count,
  noun,
  className,
  onOpen,
}: {
  count: number
  noun: string
  /** Where the card is folded: the width below which the press is there. */
  className: string
  onOpen: () => void
}): ReactElement {
  return (
    <span className={cn('ml-auto shrink-0', className)}>
      <Button size="sm" variant="ghost" aria-label={`All ${count} ${noun}`} onClick={onOpen}>
        <ChevronDown />
        {`All ${count}`}
      </Button>
    </span>
  )
}
