import { queryOptions } from '@tanstack/react-query'
import type { Snapshot } from 'basalt-ui-startpage/core'
import { liveQuery } from 'basalt-ui/data'
import { isSnapshot } from '../guard.ts'

async function fetchSnapshot({ signal }: { signal: AbortSignal }): Promise<Snapshot> {
  const response = await fetch('/api/snapshot', { signal })
  if (!response.ok) {
    // `status` is what the client's retry rule reads: a refusal is not asked again.
    throw Object.assign(new Error(`snapshot: ${response.status}`), { status: response.status })
  }
  const body: unknown = await response.json()
  if (!isSnapshot(body)) throw new Error('snapshot: not a snapshot')
  return body
}

export const snapshotQuery = () =>
  liveQuery(queryOptions({ queryKey: ['snapshot'], queryFn: fetchSnapshot }), {
    class: 'pushed',
    // While the stream is down this is what notices the server is back.
    fallback: 5_000,
    safety: 60_000,
  })
