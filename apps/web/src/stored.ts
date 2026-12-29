/**
 * The last page as this browser keeps it. `paint.ts` reads the same entry before React exists, so
 * the key, the version and the shape here are its contract. Nothing but constants and types: the
 * paint script bundles this file and must stay small.
 */
import type { Snapshot } from 'basalt-ui-startpage/core'

export const STORE_KEY = 'startpage:last'
/** Bump on any change of the shape below or of the markup `paint.ts` may put on the screen. */
export const STORE_VERSION = 3

export type Stored = {
  /** `renderToStaticMarkup` of this client's own page; never anything an upstream or the DOM wrote. */
  readonly markup: string
  /** The id of the page the markup shows, the one a new tab opens: an address that names another is not painted with it. */
  readonly page: string
  readonly snapshot: Snapshot
  /** When the server last confirmed the snapshot, epoch ms. */
  readonly seenAt: number
}
