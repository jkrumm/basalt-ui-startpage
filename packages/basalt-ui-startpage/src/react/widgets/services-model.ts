// Types only: the schemas stay out of the client's first load.
import type { ItemState, StatusItem } from '../../core/shapes.ts'
import type { Envelope } from '../../core/snapshot.ts'

/** One tab of the card: its name and what its source last gave. */
export type ServiceTab = {
  readonly label: string
  readonly source: string
  readonly envelope: Envelope<'status'> | undefined
}

/** A service that is off, and the tab that lists it; one only the monitors know has none. */
export type Alert = { readonly item: StatusItem; readonly tab: string | undefined }

/** Stopped on purpose (`paused`) and not known are not off. */
export const isOff = (state: ItemState) => state === 'down' || state === 'warn'

const RANK: Record<ItemState, number> = { down: 0, warn: 1, ok: 2, unknown: 2, paused: 3 }

const began = (item: StatusItem) => (item.since === undefined ? 0 : Date.parse(item.since))

/** What is off first (the newest of them first), what is stopped last, the rest as the source gave it. */
export function inOrder(items: readonly StatusItem[]): StatusItem[] {
  return items.toSorted(
    (a, b) => RANK[a.state] - RANK[b.state] || (isOff(a.state) ? began(b) - began(a) : 0),
  )
}

/** Everything off in the monitors and in the tabs, each once. */
export function alertsOf(monitors: readonly StatusItem[], tabs: readonly ServiceTab[]): Alert[] {
  const alerts = new Map<string, Alert>()
  for (const tab of tabs) {
    for (const item of tab.envelope?.data ?? []) {
      if (isOff(item.state) && !alerts.has(item.id)) alerts.set(item.id, { item, tab: tab.label })
    }
  }
  for (const item of monitors) {
    if (isOff(item.state) && !alerts.has(item.id)) alerts.set(item.id, { item, tab: undefined })
  }
  const byId = new Map([...alerts.values()].map((alert) => [alert.item.id, alert]))
  return inOrder([...alerts.values()].map((alert) => alert.item)).map((item) => byId.get(item.id)!)
}
