import type { Snapshot } from 'basalt-ui-startpage/core'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { View } from './view.tsx'

/**
 * The page as it is stored: React's own output for the snapshot, rendered off screen, so nothing
 * else that touched the live page (an extension, a hover) gets in. It has no age mark, because a
 * stored age would be wrong when it is painted.
 */
export function renderMarkup(snapshot: Snapshot, pageId: string): string {
  const container = document.createElement('div')
  const root = createRoot(container)
  flushSync(() => root.render(<View snapshot={snapshot} pageId={pageId} mark={null} now={0} />))
  const markup = container.innerHTML
  root.unmount()
  return markup
}
