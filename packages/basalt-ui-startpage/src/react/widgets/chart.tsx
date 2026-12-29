/**
 * The charts of the widgets arrive after the first load: they are the one part of a widget that says nothing by
 * itself, and their code would put the page over its first-load budget (docs/concept.md, Painting). Each stands in a
 * box of fixed height, so its arrival moves nothing.
 */
import { lazy, Suspense, type ComponentProps, type ReactElement } from 'react'
import type * as marks from './marks.ts'

const load = () => import('./marks.ts')

const LazySparkline = lazy(() => load().then((module) => ({ default: module.Sparkline })))
const LazyMiniBars = lazy(() => load().then((module) => ({ default: module.MiniBars })))

export function Sparkline(props: ComponentProps<typeof marks.Sparkline>): ReactElement {
  return (
    <Suspense fallback={null}>
      <LazySparkline {...props} />
    </Suspense>
  )
}

export function MiniBars(props: ComponentProps<typeof marks.MiniBars>): ReactElement {
  return (
    <Suspense fallback={null}>
      <LazyMiniBars {...props} />
    </Suspense>
  )
}
