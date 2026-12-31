/**
 * The first thing on the screen: a classic script after `#root`, run before React and the app are
 * loaded. It puts the stored markup of the last page in place; anything unexpected leaves the page
 * empty. It reads the entry `persisted` writes (`basalt:<key>`, `{ v, value }`), because no library
 * is loaded yet.
 */
import { followKeys, takeFocus } from 'basalt-ui-startpage/follow-keys'
import { SEARCH_FIELD } from 'basalt-ui-startpage/search-focus'
import { STORE_KEY, STORE_VERSION } from './stored.ts'

/** A visible page that draws no frame for this long loads the app anyway. */
const NO_FRAME_MS = 1_000

/**
 * Loads the app. The build leaves its entry as a preload link (`build/client-files.ts`): run from a script tag it was
 * executed before the first frame, so the stored page was seen only once React had run.
 */
function startApp(painted: boolean): void {
  const entry = document.querySelector<HTMLLinkElement>('link[data-app]')
  if (entry === null) return
  let started = false
  const start = () => {
    if (started) return
    started = true
    const script = document.createElement('script')
    script.type = 'module'
    script.crossOrigin = ''
    script.src = entry.href
    document.body.append(script)
  }
  // Nothing to show first, or a hidden tab, which draws no frame.
  if (!painted || document.visibilityState === 'hidden') {
    start()
    return
  }
  requestAnimationFrame(() => setTimeout(start))
  setTimeout(start, NO_FRAME_MS)
}

/** True when the stored page is on the screen. */
function paint(): boolean {
  const root = document.getElementById('root')
  const raw = window.localStorage.getItem(`basalt:${STORE_KEY}`)
  if (root === null || raw === null) return false
  const entry = JSON.parse(raw) as {
    v?: unknown
    value?: { markup?: unknown; page?: unknown }
  } | null
  const markup = entry?.value?.markup
  // An address that names another page than the stored one is left to React, so nothing jumps.
  const named = window.location.hash.slice(1)
  if (named !== '' && named !== entry?.value?.page) return false
  if (entry?.v === STORE_VERSION && typeof markup === 'string') {
    // oxlint-disable-next-line basalt/untrusted-markdown -- React's own escaped output of this client's page, written by store.ts only; no basalt-ui gap
    root.innerHTML = markup
    const search = root.querySelector<HTMLInputElement>(SEARCH_FIELD)
    if (search !== null) takeFocus(search)
    return true
  }
  return false
}

// Before anything is painted or loaded: no key typed into a new tab is lost.
followKeys()

let painted = false
try {
  painted = paint()
} catch {
  // Blocked storage or a broken entry: the empty page, which React fills.
}
startApp(painted)
