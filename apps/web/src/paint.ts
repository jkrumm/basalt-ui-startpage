/**
 * The first thing on the screen: a classic script after `#root`, run before React and the app are
 * loaded. It puts the stored markup of the last page in place; anything unexpected leaves the page
 * empty. It reads the entry `persisted` writes (`basalt:<key>`, `{ v, value }`), because no library
 * is loaded yet.
 */
import { followKeys, takeFocus } from 'basalt-ui-startpage/follow-keys'
import { SEARCH_FIELD } from 'basalt-ui-startpage/search-focus'
import { STORE_KEY, STORE_VERSION } from './stored.ts'

function paint(): void {
  const root = document.getElementById('root')
  const raw = window.localStorage.getItem(`basalt:${STORE_KEY}`)
  if (root === null || raw === null) return
  const entry = JSON.parse(raw) as {
    v?: unknown
    value?: { markup?: unknown; page?: unknown }
  } | null
  const markup = entry?.value?.markup
  // An address that names another page than the stored one is left to React, so nothing jumps.
  const named = window.location.hash.slice(1)
  if (named !== '' && named !== entry?.value?.page) return
  if (entry?.v === STORE_VERSION && typeof markup === 'string') {
    // oxlint-disable-next-line basalt/untrusted-markdown -- React's own escaped output of this client's page, written by store.ts only; no basalt-ui gap
    root.innerHTML = markup
    const search = root.querySelector<HTMLInputElement>(SEARCH_FIELD)
    if (search !== null) takeFocus(search)
  }
}

// Before anything is painted or loaded: no key typed into a new tab is lost.
followKeys()

try {
  paint()
} catch {
  // Blocked storage or a broken entry: the empty page, which React fills.
}
