/** `build`: dashboard.ts into dashboard.yaml, written only when neither the types nor the check find a problem. */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DASHBOARD_FILE, SOURCE_FILE } from '../core/index.ts'
import type { Problem } from '../core/index.ts'
import {
  buildDashboard,
  configFolder,
  dashboardOf,
  diffText,
  keepVersion,
  parseConfig,
  readConfigTexts,
  readText,
  revisionOf,
  stateFolder,
  withLock,
  writeDashboard,
} from '../node/index.ts'
import type { Env } from './check.ts'
import { EXIT, failure, findingOf, findingText, printable, report } from './output.ts'
import type { ErrorShape, Format, Outcome } from './output.ts'
import { registry } from './registry.ts'

const fix = 'startpage build'

/** A problem of the built page, shown with the line it is at: that file is not written, so its number says nothing. */
export function builtProblem(folder: string, yaml: string, problem: Problem): ErrorShape {
  const { line, column: _, ...shape } = findingOf(folder, problem)
  if (problem.file !== DASHBOARD_FILE) return { ...shape, ...(line !== undefined && { line }) }
  const near = line === undefined ? undefined : yaml.split('\n')[line - 1]?.trim()
  return {
    ...shape,
    file: join(folder, SOURCE_FILE),
    ...(near && { message: `${shape.message} (at ${near})` }),
  }
}

function refused(format: Format, findings: readonly ErrorShape[]): Outcome {
  const plain = () => `${findings.map(findingText).join('')}nothing was written\n`
  return report(format, { ok: false, findings }, plain, EXIT.problems)
}

export async function build(format: Format, env: Env): Promise<Outcome> {
  const folder = configFolder(env)
  const path = join(folder, SOURCE_FILE)
  const source = await readText(path)
  if (typeof source !== 'string') {
    const message =
      source === undefined
        ? `there is no ${SOURCE_FILE} in ${folder}`
        : `cannot read ${path}: ${source.error}`
    return failure(EXIT.failed, { kind: 'file', message, fix: 'startpage list' })
  }
  const built = await buildDashboard(path, source)
  if ('problems' in built) {
    return refused(
      format,
      built.problems.map((problem) => ({ ...problem, file: path, fix })),
    )
  }
  const next = built.yaml
  const dashboard = await dashboardOf(folder, stateFolder(env))
  const check = (texts: Awaited<ReturnType<typeof readConfigTexts>>) =>
    parseConfig(texts, { registry, env, secrets: false })

  return withLock(dashboard, async () => {
    if ((await readText(path)) !== source) {
      const message = `${SOURCE_FILE} changed while it was built: nothing was written`
      return failure(EXIT.failed, { kind: 'stale', message, fix })
    }
    const texts = await readConfigTexts(folder)
    const found = texts[DASHBOARD_FILE]
    if (typeof found === 'object') {
      const message = `cannot read ${dashboard.file}: ${found.error}`
      return failure(EXIT.failed, { kind: 'file', message, fix: 'startpage check' })
    }
    const result = await check({ ...texts, [DASHBOARD_FILE]: next })
    if (result.problems.length > 0) {
      return refused(
        format,
        result.problems.map((problem) => builtProblem(folder, next, problem)),
      )
    }

    // What was there is a version too; a text with problems is none, so it is set aside.
    let aside: string | undefined
    if (found !== undefined && found !== next) {
      if ((await check(texts)).problems.length === 0) await keepVersion(dashboard, found, 'hand')
      else {
        aside = join(folder, `${DASHBOARD_FILE}.replaced`)
        await writeFile(aside, found)
      }
    }
    await writeDashboard(dashboard, next, 'build', { source })

    const current = found === undefined ? undefined : revisionOf(found)
    const diff = diffText(found ?? '', next)
    const data = {
      ok: true,
      ...(current && { previous: current }),
      rev: revisionOf(next),
      diff,
      ...(aside && { aside }),
    }
    const plain = () => {
      if (found === next) return `no change, revision ${data.rev}\n`
      const lines = diff.split('\n').map(printable).join('\n')
      const note = aside ? `the file had problems and is now in ${aside}\n` : ''
      return `${lines}${note}written, revision ${data.rev}; startpage undo takes it back\n`
    }
    return report(format, data, plain, EXIT.ok)
  })
}
