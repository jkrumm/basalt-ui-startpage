/**
 * Typing anywhere on the page goes into its search. A file of its own: the client loads it after the first paint, whose
 * bytes are bounded, and the painting script holds it from the start.
 */
import { SEARCH_FIELD, type Held } from './search-focus.ts'

const EDITABLE = 'input,textarea,select,[contenteditable]'

function onKey(event: KeyboardEvent): void {
  // Ctrl and Cmd are the browser's; Alt stays, as it writes characters such as `@`.
  if (event.defaultPrevented || event.ctrlKey || event.metaKey) return
  const { key } = event
  // One character, or the dead key that starts an accented one. Space scrolls the page.
  if ((key.length !== 1 || key === ' ') && key !== 'Dead') return
  if (event.target instanceof Element && event.target.closest(EDITABLE) !== null) return
  // A digit that opens a page stays that page's key.
  if (/^[1-9]$/.test(key) && document.querySelector(`[aria-keyshortcuts="${key}"]`) !== null) return
  const field = document.querySelector<HTMLInputElement>(SEARCH_FIELD)
  if (field === null) {
    const held = window as Held
    if (key.length === 1 && key !== '/') held.startpageTyped = (held.startpageTyped ?? '') + key
    return
  }
  // The key is still to be written: moving the focus now puts it into the field. `/` only brings the reader there.
  field.focus()
  if (key === '/') event.preventDefault()
}

/** A character typed anywhere outside a field goes into the search. Returns how to stop. */
export function followKeys(): () => void {
  document.addEventListener('keydown', onKey)
  return () => document.removeEventListener('keydown', onKey)
}
