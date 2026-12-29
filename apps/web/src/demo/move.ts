/**
 * A few values of the invented page move, so it reads as a running one. No state changes and no item comes or goes:
 * the sentence stays, and nothing on the page changes its place.
 */
import type {
  Envelope,
  MachineItem,
  Snapshot,
  StatItem,
  StatusItem,
} from 'basalt-ui-startpage/core'

/** A step of at most `size` either way, kept within the bounds. */
function step(value: number, size: number, random: () => number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value + Math.round((random() * 2 - 1) * size)))
}

function movedMachine(item: MachineItem, at: string, random: () => number): MachineItem {
  return {
    ...item,
    at,
    ...(item.cpu !== undefined && { cpu: step(item.cpu, 6, random, 3, 80) }),
    ...(item.memory !== undefined && { memory: step(item.memory, 2, random, 25, 80) }),
  }
}

const QUEUE_BOUNDS: Readonly<Record<string, readonly [number, number]>> = {
  waiting: [4, 12],
  running: [1, 5],
}

function movedStat(item: StatItem, random: () => number): StatItem {
  const bounds = QUEUE_BOUNDS[item.id]
  if (bounds === undefined) return item
  const value = step(item.value, 1, random, ...bounds)
  return {
    ...item,
    value,
    // The last point of the line is the figure beside it.
    ...(item.series !== undefined && { series: [...item.series.slice(0, -1), value] }),
  }
}

function movedApp(item: StatusItem, random: () => number): StatusItem {
  return item.latency === undefined
    ? item
    : { ...item, latency: step(item.latency, 4, random, 12, 140) }
}

export function moveSnapshot(
  snapshot: Snapshot,
  now: number,
  random: () => number = Math.random,
): Snapshot {
  const at = new Date(now).toISOString()
  const sources = Object.fromEntries(
    Object.entries(snapshot.sources).map(([id, envelope]) => {
      if (envelope.data === null) return [id, envelope]
      // Every source was just read, so none goes stale on a tab left open.
      const read = { ...envelope, at }
      if (read.shape === 'machine') {
        return [id, { ...read, data: read.data!.map((item) => movedMachine(item, at, random)) }]
      }
      if (read.shape === 'stat') {
        return [id, { ...read, data: read.data!.map((item) => movedStat(item, random)) }]
      }
      if (read.shape === 'status') {
        return [id, { ...read, data: read.data!.map((item) => movedApp(item, random)) }]
      }
      return [id, read]
    }),
  ) as Record<string, Envelope>
  return { ...snapshot, sources }
}
