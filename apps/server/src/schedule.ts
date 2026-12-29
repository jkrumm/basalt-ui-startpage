/** A timer the collector and the state file set, so a test can move time itself. Returns its own cancel. */
export type Schedule = (run: () => void, ms: number) => () => void

/** The longest delay a timer takes; a longer one would fire at once. */
const LONGEST_MS = 2_147_483_647

export const schedule: Schedule = (run, ms) => {
  const timer = setTimeout(run, Math.min(ms, LONGEST_MS))
  return () => clearTimeout(timer)
}
