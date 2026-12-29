import { persisted } from 'basalt-ui'
import type { Snapshot } from 'basalt-ui-startpage/core'
import { isSnapshot } from './guard.ts'
import { renderMarkup } from './markup.tsx'
import { homePage, stillNamed } from './server.ts'
import { STORE_KEY, STORE_VERSION, type Stored } from './stored.ts'

const schema = {
  '~standard': {
    version: 1 as const,
    vendor: 'startpage',
    validate(value: unknown) {
      if (value === null) return { value: null }
      const entry = value as Partial<Stored>
      return isSnapshot(entry.snapshot) &&
        typeof entry.markup === 'string' &&
        typeof entry.page === 'string' &&
        typeof entry.seenAt === 'number'
        ? { value: entry as Stored }
        : { issues: [{ message: 'not a stored page' }] }
    },
  },
}

/** A broken or unknown entry reads as null: the empty page. */
const last = persisted<Stored | null>(STORE_KEY, { version: STORE_VERSION, initial: null, schema })

export function readStored(): Stored | null {
  return last.get()
}

/** Drops the last page: it is another server's, or another page than a new tab now opens. */
export function forgetStored(): void {
  last.set(null)
}

export function writeStored(snapshot: Snapshot, seenAt: number): void {
  // A tab left open on the server named before would put its page back.
  if (!stillNamed()) return
  const home = snapshot.pages.find(({ id }) => id === homePage()) ?? snapshot.pages[0]!
  last.set({ markup: renderMarkup(snapshot, home.id), page: home.id, snapshot, seenAt })
}
