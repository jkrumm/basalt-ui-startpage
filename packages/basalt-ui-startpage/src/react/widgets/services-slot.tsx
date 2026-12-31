/**
 * The card of services arrives after the first load, as the market table does: with it in, the page is over its
 * first-load budget (docs/concept.md, Painting). Until then the card's body holds one empty row for each line Alerts
 * will have, so the stored page a new tab paints and the live one are the same height.
 */
import { Skeleton } from 'basalt-ui/ui/skeleton'
import { lazy, Suspense, type ReactElement } from 'react'
import { Frame } from './frame.tsx'
import { alertsOf } from './services-model.ts'
import type { ServicesProps } from './services.tsx'

const LazyServices = lazy(() =>
  import('./services.tsx').then((module) => ({ default: module.ServicesCard })),
)

/** A source that could not be read takes a line of its own, as an alert does. */
function Placeholder({ envelope, tabs }: ServicesProps): ReactElement {
  const data = envelope?.data
  if (data === undefined || data === null) return <Skeleton height={84} />
  const unread = tabs.filter(
    (tab) => tab.envelope?.state === 'error' || tab.envelope?.state === 'stale',
  )
  const rows = alertsOf(data, tabs).length
  return (
    <>
      {unread.map((tab) => (
        <div key={tab.source} className="h-7" />
      ))}
      <ul data-startpage="services">
        {Array.from({ length: rows }, (_, row) => (
          <li key={row} className="h-7 @max-regular/page:h-10" />
        ))}
      </ul>
      {rows === 0 && <div className="h-7" />}
    </>
  )
}

export function ServicesWidget(props: ServicesProps): ReactElement {
  const { title, link, now } = props
  return (
    <Suspense
      fallback={
        <Frame title={title} link={link} now={now} envelope={undefined} emptyText="" tabbed>
          {() => <Placeholder {...props} />}
        </Frame>
      }
    >
      <LazyServices {...props} />
    </Suspense>
  )
}
