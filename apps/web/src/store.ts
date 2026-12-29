import { persisted } from 'basalt-ui'
import type { Snapshot } from 'basalt-ui-startpage/core'
import { isSnapshot } from './guard.ts'
import { renderMarkup } from './markup.tsx'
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

export function writeStored(snapshot: Snapshot, seenAt: number): void {
  last.set({ markup: renderMarkup(snapshot), page: snapshot.pages[0]!.id, snapshot, seenAt })
}
