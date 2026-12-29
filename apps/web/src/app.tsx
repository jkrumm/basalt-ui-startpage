import { useQuery } from '@tanstack/react-query'
import { useNow } from 'basalt-ui'
import { useConnection } from 'basalt-ui/data'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react'
import { snapshotQuery } from './queries/snapshot.ts'
import { homePage } from './server.ts'
import { reportPaint } from './report.ts'
import { readStored, writeStored } from './store.ts'
import { View } from './view.tsx'

const TICK_MS = 10_000
const MINUTE_MS = 60_000

/** The page a tab names in its address: `#work`. A new tab has none and shows the first. */
function onHashChange(changed: () => void): () => void {
  window.addEventListener('hashchange', changed)
  return () => window.removeEventListener('hashchange', changed)
}
const pageInAddress = () => window.location.hash.slice(1)

export function App(): ReactElement {
  const [stored] = useState(readStored)
  const query = useQuery({
    ...snapshotQuery(),
    initialData: stored?.snapshot,
    // Stored data is never fresh: the first mount fetches.
    initialDataUpdatedAt: 0,
  })
  // When the tab was last shown again: what was answered before then confirms nothing now.
  const [shownAt, setShownAt] = useState(0)
  useEffect(() => {
    let stop: (() => void) | undefined
    let gone = false
    void import('./stream.ts').then(({ followVisibility }) => {
      if (!gone) stop = followVisibility(setShownAt)
    })
    return () => {
      gone = true
      stop?.()
    }
  }, [])

  const pageId = useSyncExternalStore(onHashChange, pageInAddress) || homePage()
  const { stream } = useConnection()
  const now = useNow(TICK_MS)
  const away = query.isError || stream === 'retrying' || stream === 'failed'
  // `dataUpdatedAt` is 0 until the server answered this page; a hidden tab has no stream.
  const { data, dataUpdatedAt } = query
  const live = !away && stream === 'live' && dataUpdatedAt > shownAt

  const [confirmedAt, setConfirmedAt] = useState(stored?.seenAt ?? null)
  // Set during render, not in an effect: it follows the tick while the server is there, then stays.
  const answered = live ? now : dataUpdatedAt
  if (answered > (confirmedAt ?? 0)) setConfirmedAt(answered)

  // Stored on every answer, and each minute while live so the stored age stays right.
  useEffect(() => {
    if (dataUpdatedAt === 0 || data === undefined) return
    reportPaint()
    // After the effect: React refuses a synchronous render from inside one.
    queueMicrotask(() => writeStored(data, dataUpdatedAt))
  }, [data, dataUpdatedAt])
  const liveMinute = live ? Math.floor(now / MINUTE_MS) : 0
  const latest = useRef(data)
  latest.current = data
  useEffect(() => {
    const snapshot = latest.current
    if (liveMinute === 0 || snapshot === undefined) return
    queueMicrotask(() => writeStored(snapshot, Date.now()))
  }, [liveMinute])

  return (
    <View snapshot={data} pageId={pageId} mark={{ live, away, seenAt: confirmedAt }} now={now} />
  )
}
