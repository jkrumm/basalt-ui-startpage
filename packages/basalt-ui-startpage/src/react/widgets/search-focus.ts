/**
 * The search takes typing from the first paint: the focus where a keyboard is at hand, a key typed outside a field, and
 * what was typed into the painted page before the client took it over. No library and no React: the script that paints
 * the stored page runs this too (`apps/web/src/paint.ts`).
 */

/** The page's search field, in the painted markup as in the live page. */
export const SEARCH_FIELD = '[data-search]'

/** Keys typed while the page had no field yet, kept on the window: the painting script and the client are two bundles. */
export type Held = Window & { startpageTyped?: string }

/**
 * Gives the field the focus where the pointer is fine and nothing else has it. A phone or tablet would open its
 * keyboard over the page, so it gets none.
 */
export function takeFocus(field: HTMLInputElement): void {
  const active = document.activeElement
  if (active !== null && active !== document.body) return
  if (window.matchMedia('(pointer: fine)').matches) field.focus({ preventScroll: true })
}

/** What was typed before there was a field, once. */
export function takeHeld(): string {
  const held = window as Held
  const typed = held.startpageTyped ?? ''
  delete held.startpageTyped
  return typed
}

/**
 * For the moment the client replaces the painted page: reads the painted field and returns what puts its text and focus
 * into the new one. Call both in one task around a synchronous render, so no key falls between them.
 */
export function carryTyped(): () => void {
  const painted = document.querySelector<HTMLInputElement>(SEARCH_FIELD)
  if (painted === null) return () => {}
  const { value } = painted
  const focused = document.activeElement === painted
  return () => {
    const field = document.querySelector<HTMLInputElement>(SEARCH_FIELD)
    if (field === null) return
    if (focused) field.focus()
    if (value === '') return
    // The element's own setter and event, so React takes the text as typed.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
}
