/**
 * The page with the one mark only this client knows: whether the server confirms what is shown. Drawn from the same
 * snapshot by the live app and by `markup.tsx`.
 */
import { useFormat, type Format } from 'basalt-ui'
import type { Snapshot } from 'basalt-ui-startpage/core'
import { StartPage } from 'basalt-ui-startpage/react'
import { Status } from 'basalt-ui/ui/status'
import type { ReactElement } from 'react'

/** Whether the server confirms what is shown, and if not, how old it is. */
export type Mark = {
  readonly live: boolean
  readonly away: boolean
  readonly seenAt: number | null
}

const JUST_NOW_MS = 60_000

function ageOf(seenAt: number, now: number, f: Format): string {
  return now - seenAt < JUST_NOW_MS
    ? 'Updated just now'
    : `Updated ${f.relative(seenAt, now, { style: 'short' })}`
}

function MarkText({ mark, now }: { mark: Mark; now: number }): ReactElement {
  const f = useFormat()
  if (mark.live) return <Status tone="neutral">Live</Status>
  const age = mark.seenAt === null ? 'No data yet' : ageOf(mark.seenAt, now, f)
  return <Status tone={mark.away ? 'warn' : 'neutral'}>{age}</Status>
}

export function View({
  snapshot,
  pageId,
  mark,
  now,
}: {
  snapshot: Snapshot | undefined
  pageId?: string | undefined
  /** null leaves the mark's box empty: the stored page does not know its own age. */
  mark: Mark | null
  now: number
}): ReactElement {
  return (
    <StartPage
      snapshot={snapshot}
      pageId={pageId}
      now={now}
      mark={mark !== null && <MarkText mark={mark} now={now} />}
    />
  )
}
