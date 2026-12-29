import type { ReactElement, ReactNode } from 'react'
// The file, not the barrel: the barrel loads every schema into the client's first load.
import { isWebLink } from '../core/link.ts'

/** A link from the configuration or an upstream: anything but http and https stays text. */
export function PageLink({ href, children }: { href: string; children: ReactNode }): ReactElement {
  if (!isWebLink(href)) return <span>{children}</span>
  return (
    <a href={href} rel="noreferrer">
      {children}
    </a>
  )
}
