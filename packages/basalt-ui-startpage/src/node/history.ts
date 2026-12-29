/**
 * Every accepted version of dashboard.yaml, and the only way this repo writes that file. The versions are files in the
 * state folder, one per version and 200 at most; nothing is committed to anybody's git. A lock beside the file keeps
 * writers apart, and a new text reaches it by an atomic rename.
 */
import { createHash, randomUUID } from 'node:crypto'
import {
  mkdir,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { DASHBOARD_FILE } from '../core/index.ts'

export const HISTORY_LIMIT = 200

/** What names a version: the start of the hash of its text. */
export function revisionOf(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 12)
}

export type WrittenBy = 'hand' | 'apply' | 'undo'

export interface Version {
  readonly seq: number
  readonly rev: string
  readonly by: WrittenBy
  /** The version an undo brought back. */
  readonly of?: number
  readonly path: string
}

const NAME = /^(\d{8})-([0-9a-f]{12})-(hand|apply|undo)(?:-(\d{8}))?\.yaml$/
const pad = (seq: number) => String(seq).padStart(8, '0')

/** A lock older than this was left by a writer that died. */
const STALE_MS = 10_000
const WAIT_MS = 20
const TRIES = 250

function unlessMissing(error: { code?: string }): undefined {
  if (error.code !== 'ENOENT') throw error
}

export interface Dashboard {
  /** The file itself, behind a link if it is one. */
  readonly file: string
  /** Where its versions are. */
  readonly versions: string
}

/** The file a path means, links followed, whether or not it is there. */
async function realFile(path: string): Promise<string> {
  const real = await realpath(path).catch(unlessMissing)
  if (real !== undefined) return real
  const link = await readlink(path).catch(unlessMissing)
  if (link !== undefined) return realFile(resolve(dirname(path), link))
  const parent = dirname(path)
  return parent === path ? path : join(await realFile(parent), basename(path))
}

/** The dashboard of a folder, with its own history: another folder shares none of it. */
export async function dashboardOf(folder: string, stateFolder: string): Promise<Dashboard> {
  const file = await realFile(resolve(folder, DASHBOARD_FILE))
  return { file, versions: join(stateFolder, 'history', revisionOf(file)) }
}

const isThere = (error: unknown) => (error as { code?: string }).code === 'EEXIST'

/** Makes the lock file, false when another holds it. */
async function claim(path: string, owner: string): Promise<boolean> {
  try {
    await writeFile(path, owner, { flag: 'wx' })
    return true
  } catch (error) {
    if (isThere(error)) return false
    throw error
  }
}

async function isStale(path: string): Promise<boolean> {
  const found = await stat(path).catch(unlessMissing)
  return found !== undefined && Date.now() - found.mtimeMs > STALE_MS
}

/**
 * Removes a lock whose writer died. One waiter at a time, and it looks again once it is the one: otherwise a second
 * would remove the fresh lock the first just made.
 */
async function breakStale(lock: string, owner: string): Promise<void> {
  const breaker = `${lock}.break`
  if (!(await claim(breaker, owner))) {
    if (await isStale(breaker)) await rm(breaker, { force: true })
    return
  }
  try {
    if (await isStale(lock)) await rm(lock, { force: true })
  } finally {
    await rm(breaker, { force: true })
  }
}

/** Runs `work` while no other writer of this file does. */
export async function withLock<T>({ file }: Dashboard, work: () => Promise<T>): Promise<T> {
  const lock = join(dirname(file), `.${basename(file)}.lock`)
  const owner = randomUUID()
  for (let tries = 0; !(await claim(lock, owner)); tries += 1) {
    if (tries >= TRIES) throw new Error(`another writer holds ${lock}`)
    if (await isStale(lock)) await breakStale(lock, owner)
    await new Promise((done) => setTimeout(done, WAIT_MS))
  }
  try {
    return await work()
  } finally {
    // Never the lock of another, should this one have been taken for stale.
    if ((await readFile(lock, 'utf8').catch(unlessMissing)) === owner)
      await rm(lock, { force: true })
  }
}

/** Oldest first. */
export async function versionsOf({ versions }: Dashboard): Promise<Version[]> {
  const names = await readdir(versions).catch((error: { code?: string }) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  return names.toSorted().flatMap((name) => {
    const [, seq, rev, by, of] = NAME.exec(name) ?? []
    if (!seq || !rev || !by) return []
    const path = join(versions, name)
    return [{ seq: Number(seq), rev, by: by as WrittenBy, ...(of && { of: Number(of) }), path }]
  })
}

export const textOf = ({ path }: Version) => readFile(path, 'utf8')

/** Writes a whole file in one step. */
async function replaceFile(path: string, text: string, mode: number): Promise<void> {
  const temporary = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`)
  try {
    await writeFile(temporary, text, { mode })
    await rename(temporary, path)
  } finally {
    await rm(temporary, { force: true })
  }
}

/** Notes a version, unless it is the newest one already. Call it under the lock. */
export async function keepVersion(
  dashboard: Dashboard,
  text: string,
  by: WrittenBy,
  of?: number,
): Promise<void> {
  const known = await versionsOf(dashboard)
  const newest = known.at(-1)
  const rev = revisionOf(text)
  if (newest?.rev === rev) return
  await mkdir(dashboard.versions, { recursive: true, mode: 0o700 })
  const seq = (newest?.seq ?? 0) + 1
  const from = of === undefined ? '' : `-${pad(of)}`
  await replaceFile(join(dashboard.versions, `${pad(seq)}-${rev}-${by}${from}.yaml`), text, 0o600)
  const old = known.slice(0, Math.max(known.length + 1 - HISTORY_LIMIT, 0))
  await Promise.all(old.map(({ path }) => rm(path, { force: true })))
}

/** Puts a new text into dashboard.yaml and keeps it as a version. Call it under the lock. */
export async function writeDashboard(
  dashboard: Dashboard,
  text: string,
  by: 'apply' | 'undo',
  of?: number,
): Promise<void> {
  const mode = await stat(dashboard.file).then(
    (found) => found.mode & 0o777,
    () => 0o644,
  )
  await replaceFile(dashboard.file, text, mode)
  await keepVersion(dashboard, text, by, of)
}

/** Keeps a version someone wrote by hand, if the file still holds it. */
export async function keepHandEdit(
  folder: string,
  stateFolder: string,
  text: string,
): Promise<void> {
  const dashboard = await dashboardOf(folder, stateFolder)
  await withLock(dashboard, async () => {
    // Gone is nothing to keep; a file that cannot be read is the caller's to report.
    const now = await readFile(dashboard.file, 'utf8').catch(unlessMissing)
    if (now === text) await keepVersion(dashboard, text, 'hand')
  })
}
