/**
 * Typing anywhere on the page goes into its search. A file of its own: the client loads it after the first paint, whose
 * bytes are bounded, and the painting script holds it from the start.
 */
import { SEARCH_FIELD } from './search-focus.ts'

const EDITABLE = 'input,textarea,select,[contenteditable]'

/** Keys typed while the page had no field yet, kept on the window: the painting script and the client are two bundles. */
type Held = Window & { startpageTyped?: string }

/**
 * Gives the field the focus where the pointer is fine and nothing else has it. A phone or tablet would open its
 * keyboard over the page, so it gets none.
 */
export function takeFocus(field: HTMLInputElement): void {
  const active = document.activeElement
  if (active !== null && active !== document.body) return
  if (window.matchMedia('(pointer: fine)').matches) field.focus({ preventScroll: true })
}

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

/** What was typed before there was a field, once. */
export function takeHeld(): string {
  const held = window as Held
  const typed = held.startpageTyped ?? ''
  delete held.startpageTyped
  return typed
}

/** A character typed anywhere outside a field goes into the search. Returns how to stop. */
export function followKeys(): () => void {
  document.addEventListener('keydown', onKey)
  return () => document.removeEventListener('keydown', onKey)
}

/**
 * The widget's field, once it is on the screen: the focus, what was typed before it was there, and the keys of the page
 * from now on. Returns how to stop.
 */
export function attach(
  field: HTMLInputElement,
  set: (typed: string) => void,
): (() => void) | undefined {
  // The stored page is rendered off screen: it takes neither the focus nor the held keys.
  if (!field.isConnected) return undefined
  takeFocus(field)
  const held = takeHeld()
  // Held text came first: what reached the field since it mounted follows it.
  if (held !== '') set(held + field.value)
  return followKeys()
}
