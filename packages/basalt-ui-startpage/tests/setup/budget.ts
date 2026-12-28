/**
 * The suite's time budget, one place. A test is sized for a host shared with other work: the timeout is a hang guard
 * a green test never reaches. Preloaded by the root and the workspace bunfigs (bun reads only the cwd's).
 */
import { setDefaultTimeout } from 'bun:test'

setDefaultTimeout(120_000)
