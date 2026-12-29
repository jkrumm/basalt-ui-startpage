/** `history`: the accepted versions of dashboard.yaml, newest first. */
import { stat } from 'node:fs/promises'
import { DASHBOARD_FILE } from '../core/index.ts'
import {
  configFolder,
  dashboardOf,
  readConfigTexts,
  revisionOf,
  stateFolder,
  versionsOf,
} from '../node/index.ts'
import type { Env } from './check.ts'
import { EXIT, failure, report } from './output.ts'
import type { Format, Outcome } from './output.ts'

export async function history(format: Format, env: Env): Promise<Outcome> {
  const folder = configFolder(env)
  const dashboard = await dashboardOf(folder, stateFolder(env))
  const text = (await readConfigTexts(folder))[DASHBOARD_FILE]
  if (typeof text === 'object') {
    const message = `cannot read ${dashboard.file}: ${text.error}`
    return failure(EXIT.failed, { kind: 'file', message, fix: 'startpage check' })
  }
  const rev = text === undefined ? undefined : revisionOf(text)
  const versions = await Promise.all(
    (await versionsOf(dashboard)).toReversed().map(async ({ rev, by, path }) => ({
      rev,
      at: (await stat(path)).mtime.toISOString(),
      by,
    })),
  )
  const data = { ...(rev && { rev }), versions }
  const plain = () => {
    if (versions.length === 0) return 'no version is kept yet\n'
    const lines = versions.map(
      (version) =>
        `${version.rev}  ${version.at}  ${version.by}${version.rev === rev ? '  (the file)' : ''}\n`,
    )
    if (!versions.some((version) => version.rev === rev)) {
      lines.unshift(`the file is at ${rev ?? 'none'}, which is not kept\n`)
    }
    return lines.join('')
  }
  return report(format, data, plain, EXIT.ok)
}
