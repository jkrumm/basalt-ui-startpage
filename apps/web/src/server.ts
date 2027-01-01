/**
 * The server of a page that does not come from it: the browser extension, which packs this client. The setup page
 * stores the address, this reads it, and the client's `/api` requests go there with the server's cookie. Served by the
 * server itself, the page has nothing to do here.
 */
import { persisted } from 'basalt-ui'
import { setServerOrigin } from 'basalt-ui-startpage/react'

export type Settings = {
  /** The origin of the server, as `new URL().origin` writes it. */
  readonly server: string
  /** The id of the page a new tab opens; empty, the first one. */
  readonly page: string
}

const schema = {
  '~standard': {
    version: 1 as const,
    vendor: 'startpage',
    validate(value: unknown) {
      if (value === null) return { value: null }
      const entry = value as Partial<Settings>
      return typeof entry.server === 'string' && typeof entry.page === 'string'
        ? { value: entry as Settings }
        : { issues: [{ message: 'not the settings of a server' }] }
    },
  },
}

export const settings = persisted<Settings | null>('startpage:server', {
  version: 1,
  initial: null,
  schema,
})

const inExtension = () => window.location.protocol === 'chrome-extension:'

/** What a folder built for one server is filled in with (`apps/extension/build.ts`); null in every other build. */
const preset: Settings | null = import.meta.env['VITE_STARTPAGE_SERVER']
  ? {
      server: import.meta.env['VITE_STARTPAGE_SERVER'],
      page: import.meta.env['VITE_STARTPAGE_PAGE'] ?? '',
    }
  : null

/** What the setup page stored, else what the folder was built with. */
export const current = (): Settings | null => settings.get() ?? preset

/** The page a new tab of this client opens; empty, the first one. */
export const homePage = (): string => (inExtension() ? (current()?.page ?? '') : '')

/** The server this page was started against; empty when it is the one the page came from. */
let connected = ''

/** False once the setup page has named another server than this page shows: what it holds is not to be kept. */
export const stillNamed = (): boolean => connected === '' || current()?.server === connected

/** False when the client cannot start yet, because no server is named; it then goes to the setup page. */
export function connect(): boolean {
  if (!inExtension()) return true
  const known = current()
  if (known === null) {
    window.location.replace('/setup.html')
    return false
  }
  connected = known.server
  setServerOrigin(known.server)
  // The snapshot, the event stream and the paint timing are all relative requests of this client, so one wrapper sends
  // all of them on, the stream too: it needs no address or `credentials` of its own.
  const send = window.fetch.bind(window)
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    typeof input === 'string' && input.startsWith('/api/')
      ? send(`${known.server}${input}`, { ...init, credentials: 'include' })
      : send(input, init)) as typeof window.fetch
  return true
}
