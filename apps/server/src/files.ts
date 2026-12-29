/**
 * The page of a folder, kept loaded: every version of its files goes to the server's page. A folder nobody has written
 * to shows the invented page; files that never were good show an empty page with their problems, never invented data.
 */
import { API_VERSION, type Problem, type Registry } from 'basalt-ui-startpage/core'
import { watchConfig, type ConfigState, type ConfigWatch } from 'basalt-ui-startpage/node'
import { inventedPage } from './invented.ts'
import type { LoadedPage } from './page.ts'

function pageOf({ config, problems, empty }: ConfigState, now: Date): LoadedPage {
  if (config !== undefined) return { ...config, problems }
  if (empty) return inventedPage(now)
  return {
    dashboard: { apiVersion: API_VERSION, sources: {}, pages: [{ id: 'home', sections: [] }] },
    connections: { apiVersion: API_VERSION, connections: {} },
    // No good version has a revision.
    rev: 'none',
    problems,
  }
}

export async function followFiles(options: {
  readonly folder: string
  /** What the files are checked against, and where `${env:NAME}` secrets come from. */
  readonly registry: Registry
  readonly env: Readonly<Record<string, string | undefined>>
  readonly now: () => Date
  readonly load: (page: LoadedPage) => void
  /** Each accepted text of dashboard.yaml, so an edit by hand can be taken back. */
  readonly keep: (text: string) => void
  /** Each problem of a version that was loaded; none holds a secret. */
  readonly report: (problem: Problem) => void
}): Promise<ConfigWatch> {
  const { folder, registry, env, now } = options
  function apply(state: ConfigState): void {
    if (!state.empty) state.problems.forEach(options.report)
    options.load(pageOf(state, now()))
    if (state.config !== undefined && state.problems.length === 0) options.keep(state.config.text)
  }
  const watch = await watchConfig(folder, { registry, env, onChange: apply })
  apply(watch.state())
  return watch
}
