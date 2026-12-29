/** `apply`: a patch by id, written into dashboard.yaml only when the result has no problem. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DASHBOARD_FILE, SOURCE_FILE } from '../core/index.ts'
import {
  configFolder,
  dashboardOf,
  diffText,
  isBuilt,
  keepVersion,
  parseConfig,
  PatchError,
  patchSchema,
  patchText,
  readConfigTexts,
  revisionOf,
  stateFolder,
  withLock,
  writeDashboard,
} from '../node/index.ts'
import type { Patch } from '../node/index.ts'
import type { Env } from './check.ts'
import { EXIT, failure, findingOf, findingText, printable, report } from './output.ts'
import type { Format, Outcome } from './output.ts'
import { registry } from './registry.ts'

const HELP = 'startpage apply --help'

export async function readPatch(path: string): Promise<Patch | Outcome> {
  const wrong = (message: string) => failure(EXIT.usage, { kind: 'patch', message, fix: HELP })
  let value: unknown
  try {
    value = JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    return wrong(`cannot read ${path}: ${(error as Error).message}`)
  }
  const parsed = patchSchema.safeParse(value)
  if (parsed.success) return parsed.data
  const [issue] = parsed.error.issues
  return wrong(`${path} at ${issue?.path.join('.') || 'the top'}: ${issue?.message}`)
}

export async function apply(
  format: Format,
  env: Env,
  { path, rev, dryRun }: { path: string; rev: string; dryRun: boolean },
): Promise<Outcome> {
  const patch = await readPatch(path)
  if ('code' in patch) return patch
  const folder = configFolder(env)
  const dashboard = await dashboardOf(folder, stateFolder(env))
  const check = (texts: Awaited<ReturnType<typeof readConfigTexts>>) =>
    parseConfig(texts, { registry, env, secrets: false })

  const run = async (): Promise<Outcome> => {
    const texts = await readConfigTexts(folder)
    const text = texts[DASHBOARD_FILE]
    if (typeof text !== 'string') {
      const message = `there is no ${DASHBOARD_FILE} in ${folder} that can be read`
      return failure(EXIT.failed, { kind: 'file', message, fix: 'startpage list widgets' })
    }
    const current = revisionOf(text)
    const stale = (now: string) =>
      failure(EXIT.failed, {
        kind: 'stale',
        message: `the file is at revision ${now}, not ${rev}: nothing was written`,
        hint: 'read the page again and write the patch for what is there',
        fix: 'startpage show --format json',
      })
    if (current !== rev) return stale(current)
    if (isBuilt(text)) {
      const message = `${DASHBOARD_FILE} is built from ${SOURCE_FILE}: change ${join(folder, SOURCE_FILE)} and build it`
      const hint = `to write the page in YAML from now on, take the first line of ${DASHBOARD_FILE} out`
      return failure(EXIT.usage, { kind: 'built', message, hint, fix: 'startpage build' })
    }

    let next: string
    try {
      next = patchText(text, patch)
    } catch (error) {
      if (!(error instanceof PatchError)) throw error
      return failure(EXIT.usage, { kind: 'patch', message: error.message, fix: 'startpage show' })
    }
    const result = await check({ ...texts, [DASHBOARD_FILE]: next })
    if (result.problems.length > 0) {
      // The places are those of the result, which was not written.
      const findings = result.problems.map((problem) => findingOf(folder, problem))
      const data = { ok: false, rev: current, findings, diff: diffText(text, next) }
      const plain = () => `${findings.map(findingText).join('')}nothing was written\n`
      return report(format, data, plain, EXIT.problems)
    }

    const diff = diffText(text, next)
    if (!dryRun && next !== text) {
      // What was there is a version too, so it can be brought back.
      if ((await check(texts)).problems.length === 0) await keepVersion(dashboard, text, 'hand')
      // An editor takes no lock.
      const now = (await readConfigTexts(folder))[DASHBOARD_FILE]
      if (now !== text) return stale(typeof now === 'string' ? revisionOf(now) : 'none')
      await writeDashboard(dashboard, next, 'apply')
    }
    const data = { ok: true, dryRun, previous: current, rev: revisionOf(next), diff }
    const done = () => {
      if (next === text) return `no change, revision ${current}\n`
      if (dryRun) return `${diff.split('\n').map(printable).join('\n')}nothing was written\n`
      return `written, revision ${data.rev} (was ${current}); startpage undo takes it back\n`
    }
    return report(format, data, done, EXIT.ok)
  }
  // A dry run writes nothing, so it waits for nobody.
  return dryRun ? run() : withLock(dashboard, run)
}
