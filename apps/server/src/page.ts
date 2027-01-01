/**
 * The page the server holds: the checked files, the collector that fills their sources, and what changed since when.
 * The snapshot is built from memory alone, so it never waits for an upstream.
 */
import { createFeed } from 'basalt-server/elysia'
import {
  API_VERSION,
  parseOptions,
  snapshotPages,
  type Connections,
  type Dashboard,
  type Problem,
  type Registry,
  type Snapshot,
  type SnapshotEvent,
  type SourceConfig,
} from 'basalt-ui-startpage/core'
import { createCollector, type CollectorDeps, type Saved } from './collector.ts'

/** A valid version of the files, and what is wrong with a newer one. */
export type LoadedPage = {
  readonly dashboard: Dashboard
  readonly connections: Connections
  readonly rev: string
  readonly problems: readonly Problem[]
}

export type Numbered = { readonly id: string; readonly event: SnapshotEvent }

/** The most past points any widget of the file draws, by source id. */
function seriesPoints(dashboard: Dashboard, widgets: Registry['widgets']): Map<string, number> {
  const points = new Map<string, number>()
  for (const widget of dashboard.pages.flatMap((p) => p.sections.flatMap((s) => s.widgets))) {
    const definition = widgets.get(widget.type)
    if (widget.source === undefined || definition?.seriesPoints === undefined) continue
    const options = parseOptions(widget, definition)
    if (!options.success) continue
    const wanted = definition.seriesPoints(options.data)
    for (const source of [widget.source, ...(definition.alsoReads?.(options.data) ?? [])]) {
      points.set(source, Math.max(wanted, points.get(source) ?? 0))
    }
  }
  return points
}

export function createPage(
  deps: Omit<CollectorDeps, 'onChange'> & {
    readonly widgets: Registry['widgets']
    /** Told that something is worth writing down; the records are read when the write happens. */
    readonly save: (sources: () => Record<string, Saved>) => void
  },
) {
  const feed = createFeed<Numbered>()
  // Names this process: an event id of another one says nothing about what its client has.
  const boot = crypto.randomUUID().slice(0, 8)
  let count = 0
  let pageAt = 0
  const changedAt = new Map<string, number>()
  let loaded: Omit<Snapshot, 'apiVersion' | 'sources'> | undefined
  let configs: Dashboard['sources'] = {}

  function current(): Omit<Snapshot, 'apiVersion' | 'sources'> {
    if (loaded === undefined) throw new Error('no page is loaded')
    return loaded
  }

  function numbered(at: number, event: SnapshotEvent): Numbered {
    return { id: `${boot}-${at}`, event }
  }

  const collector = createCollector({
    ...deps,
    onChange(source, envelope) {
      count += 1
      changedAt.set(source, count)
      feed.publish(numbered(count, { type: 'source', source, envelope }))
      deps.save(() => collector.saved())
    },
  })

  return {
    load({ dashboard, connections, rev, problems }: LoadedPage): void {
      const pages = snapshotPages(dashboard, { widgets: deps.widgets })
      const before = loaded && JSON.stringify([loaded.rev, loaded.pages, loaded.problems])
      loaded = { rev, pages, problems: [...problems] }
      configs = dashboard.sources
      collector.configure(dashboard, connections, seriesPoints(dashboard, deps.widgets))
      deps.save(() => collector.saved())
      if (before === JSON.stringify([rev, pages, loaded.problems])) return
      count += 1
      pageAt = count
      feed.publish(numbered(count, { type: 'page', rev }))
    },
    /** The entry of the file behind a source id, for the server alone: no snapshot carries it. */
    source(id: string): SourceConfig | undefined {
      return Object.hasOwn(configs, id) ? configs[id] : undefined
    },
    snapshot(): Snapshot {
      return { apiVersion: API_VERSION, ...current(), sources: collector.envelopes() }
    },
    /**
     * What a client has to hear before the live events. With the id of the last event it got from this process: what
     * changed after it. Without one, or with one of another process: everything.
     */
    since(lastId: string | null): Numbered[] {
      const [from, at] = lastId?.split('-') ?? []
      const seen = from === boot && Number(at) <= count ? Number(at) : -1
      const { rev } = current()
      const events: [number, SnapshotEvent][] = Object.entries(collector.envelopes())
        .map(([source, envelope]): [number, SnapshotEvent] => [
          changedAt.get(source) ?? 0,
          { type: 'source', source, envelope },
        ])
        .filter(([changed]) => changed > seen)
      if (pageAt > seen) events.push([pageAt, { type: 'page', rev }])
      // In the order they happened, so the last id a client keeps covers all before it.
      return events.toSorted(([a], [b]) => a - b).map(([number, event]) => numbered(number, event))
    },
    subscribe: (signal: AbortSignal) => feed.subscribe(signal),
    start: () => collector.start(),
    /** Ends every event stream; the listener cannot drain while one is open. */
    close: () => feed.close(),
    stop: () => collector.stop(),
  }
}

export type Page = ReturnType<typeof createPage>
