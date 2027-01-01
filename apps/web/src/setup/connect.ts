/**
 * Reaching the server from the extension's setup page: the permission of its one origin, then a first snapshot, with
 * each way it fails said as what to do next.
 */
import { isSnapshot } from '../guard.ts'

declare const chrome: {
  readonly permissions: {
    request(wanted: { origins: string[] }): Promise<boolean>
    remove(held: { origins: string[] }): Promise<boolean>
  }
}

export type PageChoice = { readonly value: string; readonly label: string }

/** The origin of what was typed, a bare host read as https; undefined when it is no web address. */
export function originOf(typed: string): string | undefined {
  const text = typed.trim()
  try {
    const url = new URL(text.includes('://') ? text : `https://${text}`)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined
  } catch {
    return undefined
  }
}

// A match pattern names a host and no port.
const patternOf = (origin: string) => {
  const { protocol, hostname } = new URL(origin)
  return `${protocol}//${hostname}/*`
}

/** Call it straight from a press: the browser asks for a permission only then. */
export const allow = (origin: string): Promise<boolean> =>
  chrome.permissions.request({ origins: [patternOf(origin)] })

/** Gives back the permission of a server that is no longer named. */
export function release(former: string, next: string): void {
  if (patternOf(former) === patternOf(next)) return
  // A server the folder was built with keeps its permission: the browser refuses to take a required one.
  void chrome.permissions.remove({ origins: [patternOf(former)] }).catch(() => undefined)
}

/** The pages of the server, or why it could not be asked. */
export async function readPages(origin: string): Promise<readonly PageChoice[] | string> {
  let response: Response
  try {
    response = await fetch(`${origin}/api/snapshot`, {
      credentials: 'include',
      signal: AbortSignal.timeout(8_000),
    })
  } catch {
    return `No server answered at ${origin}. Check the address and that the server runs, then connect again.`
  }
  if (response.status === 401) {
    return `The server wants its token. Open ${origin}/?token= followed by the token in a tab once, then connect again.`
  }
  if (response.status === 403) {
    return `The server refuses this request. Add ${window.location.origin} to STARTPAGE_ALLOWED_ORIGINS, and its host name to STARTPAGE_ALLOWED_HOSTS, restart it and connect again.`
  }
  const body: unknown = response.ok ? await response.json().catch(() => null) : null
  if (!isSnapshot(body)) return `${origin} did not answer as a start page server.`
  return body.pages.map(({ id, title }) => ({ value: id, label: title ?? id }))
}
