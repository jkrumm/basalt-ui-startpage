/** `undo`: an earlier version written as a new one. */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DASHBOARD_FILE, SOURCE_FILE } from '../core/index.ts'
import {
  configFolder,
  dashboardOf,
  diffText,
  keepVersion,
  parseConfig,
  readConfigTexts,
  readText,
  revisionOf,
  sourceOf,
  stateFolder,
  textOf,
  versionsOf,
  withLock,
  writeDashboard,
  writeText,
} from '../node/index.ts'
import type { Env } from './check.ts'
import { EXIT, failure, findingOf, findingText, printable, report } from './output.ts'
import type { Format, Outcome } from './output.ts'
import { registry } from './registry.ts'

const fix = 'startpage history'

export async function undo(format: Format, env: Env, wanted?: string): Promise<Outcome> {
  const folder = configFolder(env)
  const dashboard = await dashboardOf(folder, stateFolder(env))
  const none = (message: string) => failure(EXIT.failed, { kind: 'history', message, fix })

  return withLock(dashboard, async () => {
    const texts = await readConfigTexts(folder)
    const found = texts[DASHBOARD_FILE]
    if (typeof found === 'object') {
      // What it holds could be an edit nobody has kept.
      const message = `cannot read ${dashboard.file}: ${found.error}`
      return failure(EXIT.failed, { kind: 'file', message, fix: 'startpage check' })
    }
    const text = found ?? ''
    const accepted =
      typeof found === 'string' &&
      (await parseConfig(texts, { registry, env, secrets: false })).problems.length === 0
    // A hand edit nobody noted yet is the version to step back from.
    if (accepted) await keepVersion(dashboard, text, 'hand')

    const versions = await versionsOf(dashboard)
    const newest = versions.at(-1)
    const current = revisionOf(text)
    // A file with problems is no version: the step back from it is the newest one.
    const here = newest?.rev === current ? (newest.of ?? newest.seq) : Number.POSITIVE_INFINITY
    const target =
      wanted === undefined
        ? versions.findLast((version) => version.seq < here && version.rev !== current)
        : versions.findLast((version) => version.rev === wanted)
    if (target === undefined) {
      return none(wanted === undefined ? 'there is no earlier version' : `no version ${wanted}`)
    }
    if (target.rev === current) return none(`the file is at ${current} already`)

    const next = await textOf(target)
    // A version can name a connection that is gone by now.
    const result = await parseConfig(
      { ...texts, [DASHBOARD_FILE]: next },
      { registry, env, secrets: false },
    )
    if (result.problems.length > 0) {
      const findings = result.problems.map((problem) => findingOf(folder, problem))
      const data = { ok: false, rev: current, findings }
      const plain = () =>
        `${findings.map(findingText).join('')}version ${target.rev} has problems now, nothing was written\n`
      return report(format, data, plain, EXIT.problems)
    }

    // A built version is two files: what it was built from goes back with it.
    const source = await sourceOf(target)
    const sourceFile = join(folder, SOURCE_FILE)
    const held = await readText(sourceFile)
    if (source !== undefined && typeof held === 'object') {
      const message = `cannot read ${sourceFile}: ${held.error}`
      return failure(EXIT.failed, { kind: 'file', message, fix: 'startpage history' })
    }
    // An edit that was never built is in no version, so it is set aside.
    let sourceAside: string | undefined
    if (source !== undefined && typeof held === 'string' && held !== source) {
      const built = newest?.rev === current ? await sourceOf(newest) : undefined
      if (held !== built) {
        sourceAside = `${sourceFile}.replaced`
        await writeFile(sourceAside, held)
      }
    }
    // A text with problems is kept nowhere else, so it is set aside.
    let aside: string | undefined
    if (typeof found === 'string' && !accepted) {
      aside = join(folder, `${DASHBOARD_FILE}.replaced`)
      await writeFile(aside, text)
    }
    if (source !== undefined) await writeText(sourceFile, source)
    await writeDashboard(dashboard, next, 'undo', { of: target.of ?? target.seq, source })

    const diff = diffText(text, next)
    const left = source === undefined && typeof held === 'string'
    const data = {
      ok: true,
      previous: current,
      rev: target.rev,
      diff,
      ...(aside && { aside }),
      ...(sourceAside && { sourceAside }),
    }
    const plain = () => {
      const note = [
        aside && `the file had problems and is now in ${aside}\n`,
        source !== undefined && `${SOURCE_FILE} went back with it\n`,
        sourceAside && `its edits were never built and are now in ${sourceAside}\n`,
        left && `${SOURCE_FILE} is as it was: this version was not built from it\n`,
      ]
        .filter(Boolean)
        .join('')
      const lines = diff.split('\n').map(printable).join('\n')
      return `${lines}${note}written, revision ${target.rev} (was ${current})\n`
    }
    return report(format, data, plain, EXIT.ok)
  })
}
