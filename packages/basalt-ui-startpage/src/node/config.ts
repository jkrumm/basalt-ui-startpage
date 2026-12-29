import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  checkPage,
  CONNECTIONS_FILE,
  connectionsSchema,
  DASHBOARD_FILE,
  dashboardSchema,
  API_VERSION,
  schemaFindings,
} from '../core/index.ts'
import type {
  ConfigFile,
  Connection,
  Connections,
  Dashboard,
  Finding,
  FindingPath,
  Problem,
  Registry,
} from '../core/index.ts'
import { revisionOf } from './history.ts'
import { findingProblem, parseYaml } from './yaml-problems.ts'
import type { YamlFile } from './yaml-problems.ts'

/** A version of the two files that has no problem. */
export interface Config {
  /** The revision of dashboard.yaml. */
  readonly rev: string
  /** dashboard.yaml as it was read. */
  readonly text: string
  readonly dashboard: Dashboard
  /** With the secrets filled in: never log it, send it or put it into a message. */
  readonly connections: Connections
}

export type LoadResult =
  | { readonly config: Config; readonly problems: readonly [] }
  | { readonly config: undefined; readonly problems: readonly Problem[] }

export interface LoadOptions {
  readonly registry: Registry
  readonly env?: Readonly<Record<string, string | undefined>>
  /** False leaves every reference as written and reads no secret: for a check by someone who has none. */
  readonly secrets?: boolean
}

/** The text of a file, undefined when there is none, or why it cannot be read. */
export type FileText = string | undefined | { readonly error: string }
export type ConfigTexts = Readonly<Record<ConfigFile, FileText>>

function errorCode(error: unknown): string {
  return (error as { code?: string }).code ?? 'unreadable'
}

export async function readText(path: string): Promise<FileText> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    const code = errorCode(error)
    return code === 'ENOENT' ? undefined : { error: code }
  }
}

export async function readConfigTexts(folder: string): Promise<ConfigTexts> {
  const [dashboard, connections] = await Promise.all([
    readText(join(folder, DASHBOARD_FILE)),
    readText(join(folder, CONNECTIONS_FILE)),
  ])
  return { [DASHBOARD_FILE]: dashboard, [CONNECTIONS_FILE]: connections }
}

interface Checked<T> {
  readonly source?: YamlFile
  readonly data?: T
  readonly problems: Problem[]
}

/** A secret written without a space after its colon is part of the key, so no key of connections.yaml is repeated. */
function quiet(finding: Finding): Finding {
  if (finding.file !== CONNECTIONS_FILE || finding.kind !== 'unknown-key') return finding
  return { ...finding, message: 'unknown key' }
}

function checkFile<T>(
  file: ConfigFile,
  text: FileText,
  schema: typeof dashboardSchema | typeof connectionsSchema,
): Checked<T> {
  if (typeof text !== 'string') {
    const message = text === undefined ? `there is no ${file}` : `cannot read it: ${text.error}`
    const hint = `write ${file} into the folder of the page`
    return { problems: [{ file, kind: 'file', message, hint }] }
  }
  const parsed = parseYaml(file, text)
  if ('problem' in parsed) return { problems: [parsed.problem] }
  const { source, value } = parsed
  const result = schema.safeParse(value)
  if (result.success) return { source, data: result.data as T, problems: [] }
  const findings = schemaFindings(result.error, { file, input: value })
  return { source, problems: findings.map((finding) => findingProblem(source, quiet(finding))) }
}

const REFERENCE = /^\$\{(env|file):(.+)\}$/

/** The files connections.yaml may take a secret from: every `${file:/path}` in its text. */
export function secretFiles(connections: FileText): string[] {
  if (typeof connections !== 'string') return []
  return Array.from(connections.matchAll(/\$\{file:(\/[^}]+)\}/g), ([, path]) => path as string)
}

type Resolve = (value: string, path: FindingPath) => Promise<string>

/** Puts the secrets into connections.yaml: in auth and in the env of a command, nowhere else. */
async function fillSecrets(
  { connections }: Connections,
  source: YamlFile,
  env: NonNullable<LoadOptions['env']>,
): Promise<{ connections: Connections; problems: Problem[] }> {
  const problems: Problem[] = []
  const resolve: Resolve = async (value, path) => {
    const [, kind, name] = REFERENCE.exec(value) ?? []
    if (kind === undefined || name === undefined) return value
    let secret: string | undefined
    let message = `the environment variable ${name} is not set`
    if (kind === 'env') secret = env[name]
    else {
      const text = await readText(name)
      message = `there is no file ${name}`
      if (typeof text === 'object') message = `cannot read ${name}: ${text.error}`
      else if (text !== undefined) {
        secret = text.replace(/[\r\n]+$/, '')
        message = `the file ${name} is empty`
      }
    }
    if (secret !== undefined && secret !== '') return secret
    const finding: Finding = { kind: 'invalid-value', file: CONNECTIONS_FILE, path, message }
    const hint = 'set it where the server runs'
    problems.push({ ...findingProblem(source, { ...finding, hint }), kind: 'secret' })
    return value
  }

  const filled = await Promise.all(
    Object.entries(connections).map(
      async ([id, connection]) =>
        [id, await fillConnection(connection, ['connections', id], resolve)] as const,
    ),
  )
  return {
    connections: { apiVersion: API_VERSION, connections: Object.fromEntries(filled) },
    problems,
  }
}

async function fillConnection(
  connection: Connection,
  path: FindingPath,
  resolve: Resolve,
): Promise<Connection> {
  if (connection.type === 'command') {
    if (connection.env === undefined) return connection
    const env = await Promise.all(
      Object.entries(connection.env).map(
        async ([name, value]) => [name, await resolve(value, [...path, 'env', name])] as const,
      ),
    )
    return { ...connection, env: Object.fromEntries(env) }
  }
  const { auth } = connection
  if (auth === undefined) return connection
  const at = [...path, 'auth']
  const { basic, bearer, header } = auth
  return {
    ...connection,
    auth: {
      ...(basic !== undefined && {
        basic: {
          user: await resolve(basic.user, [...at, 'basic', 'user']),
          password: await resolve(basic.password, [...at, 'basic', 'password']),
        },
      }),
      ...(bearer !== undefined && { bearer: await resolve(bearer, [...at, 'bearer']) }),
      ...(header !== undefined && {
        header: {
          name: header.name,
          value: await resolve(header.value, [...at, 'header', 'value']),
        },
      }),
    },
  }
}

const NO_CONNECTIONS: Connections = { apiVersion: API_VERSION, connections: {} }

/** Checks one version of the two files. A page with no connections.yaml has no connections. */
export async function parseConfig(
  texts: ConfigTexts,
  { registry, env = process.env, secrets: fill = true }: LoadOptions,
): Promise<LoadResult> {
  const dashboard = checkFile<Dashboard>(DASHBOARD_FILE, texts[DASHBOARD_FILE], dashboardSchema)
  const connections: Checked<Connections> =
    texts[CONNECTIONS_FILE] === undefined
      ? { data: NO_CONNECTIONS, problems: [] }
      : checkFile(CONNECTIONS_FILE, texts[CONNECTIONS_FILE], connectionsSchema)
  const problems = [...dashboard.problems, ...connections.problems]

  let filled = connections.data
  if (fill && connections.data !== undefined && connections.source !== undefined) {
    const secrets = await fillSecrets(connections.data, connections.source, env)
    filled = secrets.connections
    problems.push(...secrets.problems)
  }
  if (dashboard.data !== undefined && dashboard.source !== undefined && connections.data) {
    const { source } = dashboard
    const findings = checkPage(dashboard.data, connections.data, registry)
    problems.push(...findings.map((finding) => findingProblem(source, finding)))
  }

  const text = texts[DASHBOARD_FILE]
  if (problems.length > 0 || !dashboard.data || !filled || typeof text !== 'string') {
    return { config: undefined, problems }
  }
  return {
    config: { rev: revisionOf(text), text, dashboard: dashboard.data, connections: filled },
    problems: [],
  }
}

export async function loadConfig(folder: string, options: LoadOptions): Promise<LoadResult> {
  return parseConfig(await readConfigTexts(folder), options)
}
