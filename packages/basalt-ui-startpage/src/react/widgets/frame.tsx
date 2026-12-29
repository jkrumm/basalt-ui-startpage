import { useFormat } from 'basalt-ui'
import { Card, Inset } from 'basalt-ui/ui/card'
import { Skeleton } from 'basalt-ui/ui/skeleton'
import { Status } from 'basalt-ui/ui/status'
import type { ReactElement, ReactNode } from 'react'
// Types only: the schemas stay out of the client's first load.
import type { Shape, ShapeItem } from '../../core/shapes.ts'
import type { Envelope } from '../../core/snapshot.ts'
import { Head } from './head.tsx'

export type WidgetProps<S extends Shape> = {
  readonly title: string
  /** Where the title leads. */
  readonly link?: string | undefined
  /** Left out: the source has not answered yet. */
  readonly envelope: Envelope<S> | undefined
  readonly now: number
}

/** How many placeholder items hold the size of a widget that has nothing to draw. */
type Expected = { readonly expected?: number | undefined }

type FrameProps<S extends Shape> = WidgetProps<S> &
  Expected & {
    readonly emptyText: string
    /** What the figures cover, said while there is nothing else to say. */
    readonly period?: string
    /** An item that is `undefined` draws its placeholder in the shape of a loaded one. */
    readonly children: (items: readonly (ShapeItem<S> | undefined)[], loading: boolean) => ReactNode
  }

// A line that is always there, so the age can appear without moving the body.
const HELD = '\u200b'

/**
 * One card per widget in every state. Data that has arrived is drawn whether it is fresh, stale or left over from a
 * failed read, so those states have one size; without data a placeholder of the same layout holds it and the head says why.
 */
export function Frame<S extends Shape>({
  title,
  link,
  envelope,
  now,
  expected = 4,
  emptyText,
  period,
  children,
}: FrameProps<S>): ReactElement {
  const f = useFormat()
  const data = envelope?.data as readonly ShapeItem<S>[] | null | undefined
  const error = envelope?.state === 'error' ? envelope.error : null
  const at = envelope?.at ?? null
  // A stored page does not know the time (`now` 0): it says no age, and the live page takes over.
  const old =
    now !== 0 &&
    envelope !== undefined &&
    at !== null &&
    (envelope.state === 'stale' ||
      envelope.state === 'error' ||
      now - Date.parse(at) > envelope.staleAfter)
  const age = old ? `Updated ${f.relative(Date.parse(at), now, { style: 'short' })}` : null
  const hasData = data !== null && data !== undefined && data.length > 0
  const loading = !hasData && error === null && (data === null || data === undefined)
  const items = hasData ? data : Array.from({ length: expected }, () => undefined)
  const facts = [period, age, error, hasData || loading || error !== null ? null : emptyText]

  return (
    <Card flush>
      <Head
        title={title}
        link={link}
        facts={facts.filter(Boolean).join(' · ') || HELD}
        mark={
          error !== null ? (
            <Status tone="bad">Failed</Status>
          ) : (
            age !== null && <Status tone="warn">Stale</Status>
          )
        }
      />
      <Inset>
        <div className="@container" aria-busy={loading}>
          {children(items, loading)}
        </div>
      </Inset>
    </Card>
  )
}

/** One missing value: a skeleton while it may still arrive, else a dash, in the same box. */
export function Hold({
  loading,
  className,
  height,
}: {
  loading: boolean
  className?: string
  height?: number
}): ReactElement {
  if (height !== undefined) {
    return loading ? (
      <Skeleton height={height} />
    ) : (
      <Skeleton height={height} className="invisible" />
    )
  }
  return loading ? (
    <Skeleton {...(className !== undefined && { className })} />
  ) : (
    <span className="text-muted-foreground">–</span>
  )
}
