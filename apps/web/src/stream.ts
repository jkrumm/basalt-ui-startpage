import type { Snapshot, SnapshotEvent } from 'basalt-ui-startpage/core'
import { bindInvalidation, createChannel } from 'basalt-ui/data'
import { isSnapshotEvent } from './guard.ts'
import { client } from './live.ts'
import { snapshotQuery } from './queries/snapshot.ts'

/**
 * The event stream, its own chunk: the first live value comes with the snapshot, so nothing of this is part of the
 * first load (scripts/first-load.ts).
 */

type Frame = { event: string; id?: string; data: SnapshotEvent }

const channel = createChannel<Frame>({
  url: '/api/events',
  resume: 'header',
  schema: {
    '~standard': {
      validate(value: unknown) {
        const frame = value as { event: string; id?: string; data: unknown }
        return isSnapshotEvent(frame.data)
          ? { value: { ...frame, data: frame.data } }
          : { issues: [{ message: 'not a snapshot event' }] }
      },
    },
  },
})

/** Whether this page has had the snapshot from the server: a stored one is not patched. */
const fetched = () => (client.getQueryState(snapshotQuery().queryKey)?.dataUpdatedAt ?? 0) > 0

/** Writes a changed source in place, on a snapshot the server gave this page. */
export function patchSource(data: SnapshotEvent): void {
  if (data.type !== 'source' || !fetched()) return
  client.setQueryData<Snapshot>(snapshotQuery().queryKey, (last) =>
    last === undefined
      ? last
      : { ...last, sources: { ...last.sources, [data.source]: data.envelope } },
  )
}

/**
 * What an event still needs from the server. A source that changed is patched whole, unless there is
 * nothing to patch or a fetch is under way whose older answer would overwrite it.
 */
export function affects(data: SnapshotEvent): 'none' | 'all' {
  if (data.type !== 'source') return 'all'
  const fetching = client.getQueryState(snapshotQuery().queryKey)?.fetchStatus === 'fetching'
  return fetched() && !fetching ? 'none' : 'all'
}

const binding = bindInvalidation(client, channel, {
  roots: ['snapshot'],
  patch: ({ data }) => patchSource(data),
  map: ({ data }) => affects(data),
})

/**
 * The stream is open only while the page is shown. Over plain HTTP a browser allows six connections
 * to an origin: six tabs holding a stream each would leave the seventh waiting for ever. A tab that
 * shows again connects, which is a gap, so the snapshot is fetched again.
 */
export function followVisibility(onShown: (at: number) => void): () => void {
  let stop: (() => void) | undefined
  let hidden = false
  const follow = () => {
    if (document.visibilityState === 'visible') {
      if (hidden) onShown(Date.now())
      hidden = false
      stop ??= binding.start()
      return
    }
    hidden = true
    stop?.()
    stop = undefined
  }
  document.addEventListener('visibilitychange', follow)
  follow()
  return () => {
    document.removeEventListener('visibilitychange', follow)
    stop?.()
    stop = undefined
  }
}
