import { cpus } from 'node:os'

// A paint's bar is judged only while at least half the host's CPU is idle, over the second before the loads and the
// second after them: a loaded host stretches the loads and cannot be told from a slow page. Above that the loads are
// printed and no timing is judged; layout, typing and content are judged on every host.
export const IDLE_MIN = 0.5

/** The share of the host's CPU time that is idle over one second, from the kernel's own counters. */
export async function idleShare(): Promise<number> {
  const before = cpus()
  await Bun.sleep(1_000)
  const after = cpus()
  let idle = 0
  let total = 0
  after.forEach((cpu, index) => {
    const was = before[index]!.times
    const now = cpu.times
    idle += now.idle - was.idle
    total +=
      now.user -
      was.user +
      (now.nice - was.nice) +
      (now.sys - was.sys) +
      (now.idle - was.idle) +
      (now.irq - was.irq)
  })
  if (total === 0) throw new Error('the host CPU counters did not move over a second')
  return idle / total
}
