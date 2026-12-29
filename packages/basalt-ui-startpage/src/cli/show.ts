/** `show`: the page with its ids, and the state of each source as the running server has it. */
import { snapshotPages, snapshotSchema } from '../core/index.ts'
import type { Snapshot, SnapshotPage } from '../core/index.ts'
import {
  configFolder,
  DEFAULT_HOST,
  DEFAULT_PORT,
  LOOPBACK,
  parseConfig,
  readConfigTexts,
} from '../node/index.ts'
import type { Env } from './check.ts'
import { EXIT, findingOf, findingText, printable, report } from './output.ts'
import type { Format, Outcome } from './output.ts'
import { registry } from './registry.ts'

const TIMEOUT_MS = 3000

/** Where the server listens, by the variables it reads itself. */
export function serverUrl(env: Env): string {
  const host = (env['STARTPAGE_HOST'] || DEFAULT_HOST).replace(/^\[|\]$/g, '')
  // An address that means every interface is reached on loopback.
  const name = host === '0.0.0.0' || host === '::' ? DEFAULT_HOST : host
  return `http://${name.includes(':') ? `[${name}]` : name}:${env['PORT'] || DEFAULT_PORT}`
}

/** The token goes to the server's own names and nowhere else: loopback and what the variables list. */
export function mayHaveToken({ hostname }: URL, env: Env): boolean {
  const own = [env['STARTPAGE_HOST'], ...(env['STARTPAGE_ALLOWED_HOSTS'] ?? '').split(',')]
  // A URL has its host name in lower case, the variables as they were written; the server compares the same way.
  const bare = (name: string) =>
    name
      .trim()
      .toLowerCase()
      .replace(/^\[|\]$/g, '')
  const asked = bare(hostname)
  return LOOPBACK.test(asked) || own.some((name) => name !== undefined && bare(name) === asked)
}

type Server =
  | { url: string; state: 'ok'; rev: string; snapshot: Snapshot }
  | { url: string; state: 'away' | 'refused'; error: string }

/** The header that names this program to a server of its own, and to no other. */
export function authorization(url: URL, env: Env): Record<string, string> {
  const token = env['STARTPAGE_TOKEN']
  return token && mayHaveToken(url, env) ? { authorization: `Bearer ${token}` } : {}
}

export async function askServer(url: URL, env: Env): Promise<Server> {
  const at = url.origin
  const headers = authorization(url, env)
  let answer: Response
  let body: unknown
  try {
    answer = await fetch(new URL('/api/snapshot', url), {
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    body = answer.ok ? await answer.json() : undefined
  } catch {
    return { url: at, state: 'away', error: 'no server answers there' }
  }
  const parsed = snapshotSchema.safeParse(body)
  if (parsed.success) {
    return { url: at, state: 'ok', rev: parsed.data.rev, snapshot: parsed.data }
  }
  let error = answer.ok ? 'it answers with no page' : `it answered ${answer.status}`
  if (answer.status === 401) error += ': set STARTPAGE_TOKEN to the token of the server'
  if (answer.status === 403) {
    error += `: name ${url.hostname} in STARTPAGE_ALLOWED_HOSTS where the server runs`
  }
  return { url: at, state: 'refused', error }
}

function outline(pages: readonly SnapshotPage[]) {
  return pages.map(({ id, title, sections }) => ({
    id,
    ...(title !== undefined && { title }),
    sections: sections.map((section) => ({
      id: section.id,
      ...(section.title !== undefined && { title: section.title }),
      span: section.span,
      widgets: section.widgets.map(({ id, type, source, title }) => ({
        id,
        type,
        ...(source !== undefined && { source }),
        ...(title !== undefined && { title }),
      })),
    })),
  }))
}

export async function show(format: Format, env: Env, address?: URL): Promise<Outcome> {
  const folder = configFolder(env)
  const [texts, server] = await Promise.all([
    readConfigTexts(folder),
    askServer(address ?? new URL(serverUrl(env)), env),
  ])
  const { config, problems } = await parseConfig(texts, { registry, env, secrets: false })
  const served = server.state === 'ok' ? server.snapshot : undefined
  // With a broken file the server still has the last good page.
  const pages = outline(config ? snapshotPages(config.dashboard, registry) : (served?.pages ?? []))
  const ids = config ? Object.keys(config.dashboard.sources) : Object.keys(served?.sources ?? {})
  const sources = ids.map((id) => {
    const envelope = served?.sources[id]
    const type = config?.dashboard.sources[id]?.type
    return {
      id,
      ...(type !== undefined && { type }),
      state: envelope?.state ?? 'unknown',
      ...(envelope?.data && { items: envelope.data.length, at: envelope.at }),
      ...(envelope?.state === 'error' && { error: envelope.error }),
    }
  })
  const findings = problems.map((problem) => findingOf(folder, problem))
  const data = {
    folder,
    ...(config && { rev: config.rev }),
    from: config ? 'files' : 'server',
    server:
      server.state === 'ok'
        ? {
            url: server.url,
            state: server.state,
            rev: server.rev,
            problems: served?.problems ?? [],
          }
        : server,
    pages,
    sources,
    findings,
  }

  const plain = () => {
    const lines: string[] = []
    if (server.state !== 'ok') {
      lines.push(`server ${server.url} is ${server.state}: ${server.error}; source states unknown`)
    } else if (config && server.rev !== config.rev) {
      lines.push(`server ${server.url} shows revision ${server.rev}, the files are ${config.rev}`)
    } else lines.push(`server ${server.url}`)
    for (const { file, message } of served?.problems ?? []) {
      lines.push(`server problem in ${file}: ${message}`)
    }
    for (const page of pages) {
      lines.push(`page ${page.id}`)
      for (const section of page.sections) {
        lines.push(`  section ${section.id} (span ${section.span})`)
        for (const { id, type, source } of section.widgets) {
          lines.push(`    widget ${id}: ${type}${source ? ` <- ${source}` : ''}`)
        }
      }
    }
    for (const { id, type, state, items, error } of sources) {
      const more = error ? `: ${error}` : items === undefined ? '' : `, ${items} items`
      lines.push(`source ${id}${type ? ` (${type})` : ''}: ${state}${more}`)
    }
    return (
      lines.map((line) => `${printable(line.trimEnd())}\n`).join('') +
      findings.map(findingText).join('')
    )
  }
  return report(format, data, plain, findings.length === 0 ? EXIT.ok : EXIT.problems)
}
