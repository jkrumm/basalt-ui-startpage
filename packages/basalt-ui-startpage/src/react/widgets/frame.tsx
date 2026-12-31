import { cn, useFormat } from 'basalt-ui'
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
    /** The body brings its own insets, as a table's cells do. */
    readonly flush?: boolean
    /** The action is a row of tabs (see the head). */
    readonly tabbed?: boolean
    /** The action is there without data too, such as tabs that lead to other sources. */
    readonly standing?: boolean
    /** Stands at the right edge of the head once there is data, given what is drawn. */
    readonly action?: (items: readonly ShapeItem<S>[]) => ReactNode
    /** An item that is `undefined` draws its placeholder in the shape of a loaded one. */
    readonly children: (
      items: readonly (ShapeItem<S> | undefined)[],
      loading: boolean,
      /** The head says the data is old, by its state or its age. */
      old: boolean,
    ) => ReactNode
  }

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
  tabbed,
  action,
  standing,
  flush,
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
  const ago = old ? f.relative(Date.parse(at), now, { style: 'compact' }) : undefined
  const age = ago !== undefined && (
    <>
      <span className={cn(error !== null && '@max-regular:sr-only')}>Updated </span>
      {ago}
    </>
  )
  const hasData = data !== null && data !== undefined && data.length > 0
  const loading = !hasData && error === null && (data === null || data === undefined)
  const items = hasData ? data : Array.from({ length: expected }, () => undefined)
  // Whatever is wrong takes the place of the period, on the same line.
  const facts = error !== null || ago !== undefined ? age : hasData || loading ? period : undefined

  return (
    // The card is the container, so its head and its body fold at one width.
    <Card flush className="@container">
      <Head
        title={title}
        link={link}
        facts={facts}
        mark={
          error !== null ? (
            <span
              title={error}
              data-shot-cut="an upstream writes the error, of any length"
              className="flex min-w-0"
            >
              <Status tone="bad" truncate>
                {error}
              </Status>
            </span>
          ) : (
            ago !== undefined && <Status tone="warn">Stale</Status>
          )
        }
        action={(hasData || standing) && action?.(data ?? [])}
        tabbed={tabbed}
      />
      <Body flush={flush}>
        <div aria-busy={loading} className="flex flex-1 flex-col">
          {data?.length === 0 && error === null && standing !== true ? (
            // One calm line, in the middle of whatever height the row gives the card.
            <p
              className={cn(
                'flex min-h-7 flex-1 items-center text-sm text-muted-foreground',
                // A flush card has no inset of its own.
                flush === true && 'px-4 @max-regular:px-3',
              )}
            >
              {emptyText}
            </p>
          ) : (
            children(items, loading, old)
          )}
        </div>
      </Body>
    </Card>
  )
}

function Body({ flush, children }: { flush: boolean | undefined; children: ReactNode }) {
  return flush === true ? (
    <div className="flex flex-1 flex-col pb-2">{children}</div>
  ) : (
    <Inset className="flex flex-1 flex-col">{children}</Inset>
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
