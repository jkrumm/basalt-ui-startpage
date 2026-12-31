/**
 * The weather widget arrives after the first load, as the small charts do: its curve, marks and tabs would put the page
 * over its first-load budget (docs/concept.md, Painting). Until then a box of the same height holds its place.
 */
import { Skeleton } from 'basalt-ui/ui/skeleton'
import { lazy, Suspense, type ReactElement } from 'react'
import { Frame } from './frame.tsx'
import type { WeatherProps } from './weather.tsx'

const LazyWeather = lazy(() =>
  import('./weather.tsx').then((module) => ({ default: module.WeatherCard })),
)

export function WeatherWidget(props: WeatherProps): ReactElement {
  const { title, link, now } = props
  return (
    <Suspense
      fallback={
        <Frame title={title} link={link} now={now} envelope={undefined} emptyText="" tabbed>
          {() => (
            <div data-startpage="weather">
              <Skeleton height="100%" />
            </div>
          )}
        </Frame>
      }
    >
      <LazyWeather {...props} />
    </Suspense>
  )
}
