/**
 * What the client checks of a snapshot, a stored one or a fetched one: the structure it walks to
 * draw. The full schemas are the server's (`basalt-ui-startpage/core`); loading them here would cost
 * more than the whole app beside React (the first-load budget). Anything else reads as no snapshot.
 */
import type { Snapshot, SnapshotEvent } from 'basalt-ui-startpage/core'

type Loose = Record<string, unknown>

const isObject = (value: unknown): value is Loose =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const everyObject = (value: unknown, check: (entry: Loose) => boolean): boolean =>
  Array.isArray(value) && value.every((entry) => isObject(entry) && check(entry))

const SHAPES = new Set(['status', 'machine', 'meter', 'stat', 'list', 'weather', 'quote', 'row'])

function isEnvelope(value: unknown): boolean {
  return (
    isObject(value) &&
    SHAPES.has(value['shape'] as string) &&
    typeof value['state'] === 'string' &&
    typeof value['staleAfter'] === 'number' &&
    (value['data'] === null || everyObject(value['data'], (item) => typeof item['id'] === 'string'))
  )
}

export function isSnapshot(value: unknown): value is Snapshot {
  return (
    isObject(value) &&
    value['apiVersion'] === 'startpage/v1' &&
    typeof value['rev'] === 'string' &&
    everyObject(value['pages'], (page) =>
      everyObject(page['sections'], (section) =>
        everyObject(
          section['widgets'],
          (widget) => typeof widget['id'] === 'string' && isObject(widget['options']),
        ),
      ),
    ) &&
    isObject(value['sources']) &&
    Object.values(value['sources']).every(isEnvelope)
  )
}

export function isSnapshotEvent(value: unknown): value is SnapshotEvent {
  if (!isObject(value)) return false
  if (value['type'] === 'page') return typeof value['rev'] === 'string'
  return (
    value['type'] === 'source' &&
    typeof value['source'] === 'string' &&
    isEnvelope(value['envelope'])
  )
}
