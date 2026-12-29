import type { ReactElement, ReactNode } from 'react'
// The file, not the barrel: the barrel loads every schema into the client's first load.
import { isWebLink } from '../core/link.ts'

/** A link from the configuration or an upstream: anything but http and https stays text. */
export function PageLink({
  href,
  className,
  children,
}: {
  href: string
  /** Truncation goes on the link itself: a box around it would cut its focus ring. */
  className?: string
  children: ReactNode
}): ReactElement {
  if (!isWebLink(href)) return <span className={className}>{children}</span>
  return (
    <a href={href} rel="noreferrer" className={className}>
      {children}
    </a>
  )
}
