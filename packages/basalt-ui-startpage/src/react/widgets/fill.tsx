import { vars } from 'basalt-ui'
import type { ReactElement, ReactNode } from 'react'

/**
 * A list that takes the height its row of cards leaves. It asks for `rows` rows of `row` spacing steps; where a
 * neighbour makes the card taller it shows more of what it holds, whole rows only, and their rows share the rest
 * (`styles.css` counts them). Stacked, on a narrow page, it is a plain list.
 */
export function Fill({
  rows,
  row,
  children,
}: {
  rows: number
  row: 7 | 8
  children: ReactNode
}): ReactElement {
  return (
    <div
      data-startpage="fill"
      data-row={row}
      style={vars({ '--fill': `calc(var(--basalt-space) * ${rows * row})` })}
      className="@regular/page:min-h-(--fill) @regular/page:grow"
    >
      {children}
    </div>
  )
}

/** The most rows a list draws, however tall its card is (`styles.css` counts up to here). */
export const FILL_MAX = 20
