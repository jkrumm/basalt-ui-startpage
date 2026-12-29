/**
 * The pictures of feed entries behind `/api/images/:source?item=`, so the browser asks the server and nobody else. The
 * address is the one the source gave for that entry, never one from the request; it has to be public, gets no
 * credentials, and only a raster picture is passed on. Answers, failures too, are kept in memory.
 */
import { wellFormed, type GuardedHttp, type Snapshot } from 'basalt-ui-startpage/core'
import { guardedFetch } from 'basalt-ui-startpage/node'

export type Picture = { readonly type: string; readonly body: Uint8Array<ArrayBuffer> }

const TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'])
const TIMEOUT_MS = 5_000
const PICTURE_BYTES = 2 * 1024 * 1024
const HELD_BYTES = 32 * 1024 * 1024
const HELD_MOST = 200
const FAILED_FOR_MS = 5 * 60_000

type Held = { picture: Promise<Picture | undefined>; size: number; retryAt: number }

/** The sources whose pictures a widget of the page draws. */
function drawn(snapshot: Snapshot): Set<string> {
  return new Set(
    snapshot.pages
      .flatMap((page) => page.sections.flatMap((section) => section.widgets))
      .flatMap((widget) =>
        widget.type === 'feed' && widget.options['images'] === true && widget.source !== undefined
          ? [widget.source]
          : [],
      ),
  )
}

export function createImages(deps: {
  readonly snapshot: () => Snapshot
  readonly now: () => Date
  readonly http?: (origin: string, signal: AbortSignal) => GuardedHttp
}) {
  const {
    snapshot,
    now,
    http = (origin, signal) =>
      guardedFetch({
        connection: undefined,
        publicOrigins: [origin],
        signal,
        maxBytes: PICTURE_BYTES,
      }),
  } = deps
  // In the order of use: the first one goes first.
  const held = new Map<string, Held>()
  let bytes = 0

  async function read(address: string): Promise<Picture | undefined> {
    try {
      const get = http(new URL(address).origin, AbortSignal.timeout(TIMEOUT_MS))
      const answer = await get(address)
      const type = answer.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
      if (answer.status !== 200 || type === undefined || !TYPES.has(type)) return undefined
      return { type, body: new Uint8Array(await answer.bytes()) }
    } catch {
      // What failed says something about an address: the browser gets a 404 and nothing of it.
      return undefined
    }
  }

  function drop(): void {
    for (const [address, entry] of held) {
      if (bytes <= HELD_BYTES && held.size <= HELD_MOST) return
      held.delete(address)
      bytes -= entry.size
    }
  }

  async function account(address: string, entry: Held): Promise<void> {
    const picture = await entry.picture
    if (held.get(address) !== entry) return
    if (picture === undefined) entry.retryAt = now().getTime() + FAILED_FOR_MS
    else entry.size = picture.body.length
    bytes += entry.size
    drop()
  }

  function keep(address: string): Held {
    const entry: Held = { picture: read(address), size: 0, retryAt: Infinity }
    held.set(address, entry)
    void account(address, entry)
    return entry
  }

  return (source: string, item: string): Promise<Picture | undefined> => {
    const page = snapshot()
    const envelope = drawn(page).has(source) ? page.sources[source] : undefined
    const address =
      envelope?.shape === 'list'
        ? envelope.data?.find(({ id }) => wellFormed(id) === item)?.image
        : undefined
    if (address === undefined) return Promise.resolve(undefined)
    let entry = held.get(address)
    if (entry === undefined || entry.retryAt <= now().getTime()) entry = keep(address)
    else {
      held.delete(address)
      held.set(address, entry)
    }
    return entry.picture
  }
}

export type Images = ReturnType<typeof createImages>
