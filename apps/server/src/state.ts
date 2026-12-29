/**
 * The last answer of every source on disk, so a restart loses nothing. One JSON file, replaced by an atomic rename; a
 * missing or broken one starts empty. It holds data of upstreams, so only its owner reads it.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { Saved } from './collector.ts'
import type { Schedule } from './schedule.ts'

export const STATE_FILE = 'state.json'

/** Sources answer one after another; one write takes what arrived in this time. */
const WRITE_AFTER_MS = 1000

const fileSchema = z.object({
  version: z.literal(1),
  sources: z.record(
    z.string(),
    z.object({
      fingerprint: z.string(),
      data: z.array(z.unknown()).nullable(),
      at: z.iso.datetime({ offset: true }).nullable(),
      error: z.string().nullable(),
    }),
  ),
})

export function createStateStore(options: {
  readonly folder: string
  readonly schedule: Schedule
  /** A read or write that failed. The server goes on without it. */
  readonly report: (message: string, error: unknown) => void
}) {
  const file = join(options.folder, STATE_FILE)
  let cancel: (() => void) | undefined
  let take: (() => Record<string, Saved>) | undefined
  let writing = Promise.resolve()

  async function write(sources: Record<string, Saved>): Promise<void> {
    try {
      await mkdir(options.folder, { recursive: true, mode: 0o700 })
      const temporary = `${file}.${process.pid}.tmp`
      await writeFile(temporary, JSON.stringify({ version: 1, sources }), { mode: 0o600 })
      await rename(temporary, file)
    } catch (error) {
      options.report('the state could not be written', error)
    }
  }

  /** Writes what is due now and resolves when it is on disk. */
  function flush(): Promise<void> {
    cancel?.()
    cancel = undefined
    const current = take
    take = undefined
    if (current !== undefined) writing = writing.then(() => write(current()))
    return writing
  }

  return {
    async load(): Promise<ReadonlyMap<string, Saved>> {
      try {
        const { sources } = fileSchema.parse(JSON.parse(await readFile(file, 'utf8')))
        return new Map(Object.entries(sources))
      } catch (error) {
        const missing = error instanceof Error && 'code' in error && error.code === 'ENOENT'
        if (!missing) options.report('the state file is not readable, starting empty', error)
        return new Map()
      }
    },
    /** Asks for a write soon; `sources` is read when it happens. */
    save(sources: () => Record<string, Saved>): void {
      take = sources
      cancel ??= options.schedule(() => void flush(), WRITE_AFTER_MS)
    },
    flush,
  }
}
