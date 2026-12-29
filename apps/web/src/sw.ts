/**
 * The service worker holds the shell, cache first: a new tab must not wait for a slow or absent
 * server before its own files. Everything outside the list (`/api`) and any address with a query
 * (the one-time `?token=`) goes to the network untouched. A new build is a new worker and cache.
 */
declare const __SHELL__: readonly string[]
declare const __VERSION__: string

type Waits = { waitUntil(done: Promise<unknown>): void }
type Fetches = { request: Request; respondWith(response: Promise<Response>): void }
const worker = self as unknown as {
  location: Location
  skipWaiting(): Promise<void>
  clients: { claim(): Promise<void> }
  addEventListener(type: 'install' | 'activate', on: (event: Waits) => void): void
  addEventListener(type: 'fetch', on: (event: Fetches) => void): void
}

const CACHE = `startpage-${__VERSION__}`

worker.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll(__SHELL__.map((path) => new Request(path, { cache: 'reload' }))),
      )
      .then(() => worker.skipWaiting()),
  )
})

worker.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith('startpage-') && name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => worker.clients.claim()),
  )
})

worker.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== worker.location.origin || url.search !== '')
    return
  const path = url.pathname === '/index.html' ? '/' : url.pathname
  if (!__SHELL__.includes(path)) return
  event.respondWith(
    caches.match(path, { cacheName: CACHE }).then((held) => held ?? fetch(event.request)),
  )
})
