/**
 * The invented page as the demo draws it. A static site has no `/api/images` to give the pictures of a feed, so the
 * demo's page asks for none, in what it draws and in the YAML it shows.
 */
import { seedPage, type Seed } from 'basalt-ui-startpage/core'

export function demoPage(now: Date): Seed {
  const seed = seedPage(now)
  for (const page of [...seed.dashboard.pages, ...seed.snapshot.pages]) {
    for (const widget of page.sections.flatMap((section) => section.widgets)) {
      if (widget.type !== 'feed') continue
      delete (widget as { images?: boolean }).images
      if ('options' in widget) delete (widget.options as { images?: boolean }).images
    }
  }
  return seed
}
