import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { platform } from 'node:os'

/**
 * The desktop's pointer, said to a headless Chrome: on a Linux host with no input device it reports none, and the
 * client gives the search field the focus only where the pointer is fine.
 */
export const DESKTOP_POINTER =
  '--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2'
export const CHROME = { type: 'chrome' as const, argv: [DESKTOP_POINTER] }

// A paint's bar is judged only while at least half the host's CPU is idle, over the second before the loads and the
// second after them: a loaded host stretches the loads and cannot be told from a slow page. On a busy host, or one
// whose idle share cannot be read, the loads are held to a gross ceiling instead: host load moves a load by tens of
// milliseconds, while a paint that waits on the page's own work takes hundreds, so that paint fails on any host.
export const IDLE_MIN = 0.5
export const BUSY_MAX_MS = 250

export type Idle = number | 'unreadable'

/** The host's idle CPU share over one second, from the kernel's own counters, or 'unreadable' when they do not move. */
export async function idleShare(): Promise<Idle> {
  return platform() === 'darwin' ? idleShareTop() : idleShareProc()
}

/** The lower of two readings; a pair with an unreadable reading is unreadable. */
export function lowerIdle(before: Idle, after: Idle): Idle {
  if (before === 'unreadable' || after === 'unreadable') return 'unreadable'
  return Math.min(before, after)
}

/** The bar a load is held to: the judged bar while the host is idle, the gross ceiling otherwise. */
export function paintBar(idle: Idle, judgedMs: number): number {
  return idle !== 'unreadable' && idle >= IDLE_MIN ? judgedMs : BUSY_MAX_MS
}

/**
 * Says what a paint measured and, on a run that judges (`before` is the idle share read ahead of the loads), holds
 * `ms` to the bar of the host's lower idle reading. Without `before` nothing is judged.
 */
export async function judgePaint({
  measured,
  what,
  ms,
  judgedMs,
  before,
}: {
  measured: string
  what: string
  ms: number
  judgedMs: number
  before: Idle | undefined
}): Promise<void> {
  if (before === undefined) {
    console.log(`${measured}; no bar`)
    return
  }
  const idle = lowerIdle(before, await idleShare())
  const bar = paintBar(idle, judgedMs)
  console.log(`${measured}; ${idleNote(idle)}, bar ${bar} ms`)
  assert(ms < bar, `${what}, ${ms} ms, is not under ${bar} ms (${idleNote(idle)})`)
}

export function idleNote(idle: Idle): string {
  return idle === 'unreadable' ? 'host idle unreadable' : `host idle ${(idle * 100).toFixed(0)}%`
}

async function idleShareTop(): Promise<Idle> {
  const out = await Bun.$`top -l 2 -n 0 -s 1`.quiet().nothrow().text()
  const samples = [...out.matchAll(/CPU usage:.*?([\d.]+)% idle/g)]
  const last = samples.at(-1)
  return samples.length < 2 || !last ? 'unreadable' : Number(last[1]) / 100
}

async function idleShareProc(): Promise<Idle> {
  const before = await procCpu()
  await Bun.sleep(1_000)
  const after = await procCpu()
  if (before === undefined || after === undefined) return 'unreadable'
  const total = after.total - before.total
  return total > 0 ? (after.idle - before.idle) / total : 'unreadable'
}

/** The first line of /proc/stat: the CPU time of all CPUs since boot, in user nice system idle iowait irq softirq steal. */
async function procCpu(): Promise<{ idle: number; total: number } | undefined> {
  // Bun's file reader returns nothing for procfs, whose files report no size. A file that cannot be read is the
  // unreadable state, not a throw.
  const text = await readFile('/proc/stat', 'utf8').catch(() => undefined)
  if (text === undefined) return undefined
  const [label = '', ...fields] = text.split('\n')[0]!.trim().split(/\s+/)
  const times = fields.map(Number)
  if (label !== 'cpu' || times.length < 8 || times.some(Number.isNaN)) return undefined
  return {
    idle: times[3]! + times[4]!,
    total: times.slice(0, 8).reduce((sum, time) => sum + time, 0),
  }
}
