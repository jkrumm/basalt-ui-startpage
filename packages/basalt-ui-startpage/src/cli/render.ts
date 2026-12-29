/**
 * `render`: pictures of the page as it is, or as a patch or an unbuilt dashboard.ts would leave it. The built client
 * draws it in an installed Chrome, fed with the data there is; nothing of the page's folders is written.
 */
import { mkdir, mkdtemp, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'
import type { Browser, BrowserContext } from 'playwright-core'
import {
  API_VERSION,
  DASHBOARD_FILE,
  dataSchemas,
  SOURCE_FILE,
  snapshotPages,
  snapshotSchema,
  sourceShape,
  sourceTiming,
} from '../core/index.ts'
import type { Dashboard, Envelope, Shape, Snapshot, SourceConfig } from '../core/index.ts'
import {
  buildDashboard,
  configFolder,
  createIcons,
  isBuilt,
  parseConfig,
  patchText,
  PatchError,
  readConfigTexts,
  readText,
  STATE_FILE,
  stateFileSchema,
  stateFolder,
} from '../node/index.ts'
import type { ConfigTexts } from '../node/index.ts'
import { readPatch } from './apply.ts'
import { builtProblem } from './build.ts'
import type { Env } from './check.ts'
import { EXIT, failure, findingOf, findingText, printable, report } from './output.ts'
import type { ErrorShape, Format, Outcome } from './output.ts'
import { registry } from './registry.ts'
import { askServer, authorization, serverUrl } from './show.ts'

export const SCREENS = {
  phone: { width: 390, height: 844 },
  tablet: { width: 820, height: 1180 },
  desk: { width: 1440, height: 900 },
  wide: { width: 1800, height: 1200 },
} as const
export type Screen = keyof typeof SCREENS

export const isScreen = (name: string): name is Screen => Object.hasOwn(SCREENS, name)

export interface RenderOptions {
  readonly screens: readonly Screen[]
  readonly patch?: string | undefined
  readonly fixtures?: string | undefined
  readonly out?: string | undefined
  readonly page?: string | undefined
  readonly url?: URL | undefined
}

/** Where the data of a source in the pictures comes from. */
export type Origin = 'live' | 'before-the-change' | 'fixtures' | 'none'

const HELP = 'startpage render --help'
const READY_MS = 20_000
const QUIET_MS = 300

const wrong = (kind: string, message: string, fix = HELP, hint?: string) =>
  failure(EXIT.usage, { kind, message, ...(hint !== undefined && { hint }), fix })
const unable = (kind: string, message: string, fix: string, hint?: string) =>
  failure(EXIT.failed, { kind, message, ...(hint !== undefined && { hint }), fix })

/** What the pictures are drawn of: the text of dashboard.yaml, built from dashboard.ts where that is the source. */
interface Draft {
  readonly texts: ConfigTexts
  readonly built: boolean
}

async function draftOf(folder: string, format: Format): Promise<Draft | Outcome> {
  const texts = await readConfigTexts(folder)
  const yaml = texts[DASHBOARD_FILE]
  const path = join(folder, SOURCE_FILE)
  const source = await readText(path)
  // A hand written dashboard.yaml is the page, whatever lies beside it.
  if (typeof source !== 'string' || (typeof yaml === 'string' && !isBuilt(yaml))) {
    return { texts, built: typeof yaml === 'string' && isBuilt(yaml) }
  }
  const built = await buildDashboard(path, source)
  if ('problems' in built) {
    const findings = built.problems.map((problem) => ({ ...problem, file: path, fix: HELP }))
    return refused(format, findings)
  }
  return { texts: { ...texts, [DASHBOARD_FILE]: built.yaml }, built: true }
}

function refused(format: Format, findings: readonly ErrorShape[]): Outcome {
  const plain = () => `${findings.map(findingText).join('')}nothing was drawn\n`
  return report(format, { ok: false, findings }, plain, EXIT.problems)
}

/** Data by source id, as the file of --fixtures holds it. */
async function readFixtures(path: string): Promise<Record<string, unknown> | Outcome> {
  let value: unknown
  try {
    value = JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    return wrong('fixtures', `cannot read ${path}: ${(error as Error).message}`)
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return wrong('fixtures', `${path} has to hold an object: each source id with its list of items`)
  }
  return value as Record<string, unknown>
}

/** What is known of a source before the pictures: an envelope of the server, or an entry of its state. */
interface Last {
  readonly shape?: Shape
  readonly data: unknown
  readonly at: string | null
  readonly error: string | null
}

/** The server's state on disk: empty where there is none, a `StateError` where it cannot be read. */
async function savedData(env: Env): Promise<Record<string, Last>> {
  const path = join(stateFolder(env), STATE_FILE)
  const text = await readText(path)
  if (text === undefined) return {}
  if (typeof text !== 'string') throw new StateError(`cannot read ${path}: ${text.error}`)
  try {
    return stateFileSchema.parse(JSON.parse(text)).sources as Record<string, Last>
  } catch {
    throw new StateError(`${path} is not a state the server wrote`)
  }
}

export class StateError extends Error {}

interface Known {
  readonly last: Readonly<Record<string, Last>>
  /** The running server the data came from. */
  readonly server: URL | undefined
  /** Why a server that answers gave no data. */
  readonly refused?: string
}

async function lastData(env: Env, url: URL): Promise<Known> {
  const server = await askServer(url, env)
  if (server.state === 'ok') {
    const last: Record<string, Last> = {}
    for (const [id, { shape, data, at, error }] of Object.entries(server.snapshot.sources)) {
      last[id] = { shape, data, at, error }
    }
    return { last, server: url }
  }
  return {
    last: await savedData(env),
    server: undefined,
    // A server that is there and says no is not one that is away.
    ...(server.state === 'refused' && { refused: `${server.url}: ${server.error}` }),
  }
}

/** The settings of a source without its clock: whether old data still answers the same question. */
function asked({ every: _every, timeout: _timeout, staleAfter: _stale, ...what }: SourceConfig) {
  return JSON.stringify(Object.entries(what).toSorted(([a], [b]) => a.localeCompare(b)))
}

export interface Composed {
  readonly snapshot: Snapshot
  readonly origins: Readonly<Record<string, Origin>>
}

/** The snapshot a server would give for this page, from the data there is. Throws on fixtures that do not fit. */
export function composeSnapshot({
  dashboard,
  current,
  rev,
  last,
  fixtures,
  now,
}: {
  readonly dashboard: Dashboard
  /** The page as the files have it, to tell which sources the patch changed. */
  readonly current: Dashboard | undefined
  readonly rev: string
  readonly last: Readonly<Record<string, Last>>
  readonly fixtures: Readonly<Record<string, unknown>> | undefined
  readonly now: Date
}): Composed {
  const stray = Object.keys(fixtures ?? {}).find((id) => !Object.hasOwn(dashboard.sources, id))
  if (stray !== undefined) throw new FixtureError(`there is no source ${stray}`)
  const origins: Record<string, Origin> = {}
  const sources: Record<string, unknown> = {}
  for (const [id, source] of Object.entries(dashboard.sources)) {
    const definition = registry.sources.get(source.type)!
    const shape = sourceShape(source, definition)!
    const { staleAfter } = sourceTiming(source, definition)
    const empty = { shape, staleAfter, state: 'loading', data: null, at: null, error: null }
    origins[id] = 'none'
    sources[id] = empty

    if (fixtures !== undefined) {
      if (!Object.hasOwn(fixtures, id)) continue
      const data = dataSchemas[shape].safeParse(fixtures[id])
      if (!data.success) {
        const [issue] = data.error.issues
        const at = [id, ...(issue?.path ?? [])].join('.')
        throw new FixtureError(`at ${at}: ${issue?.message} (a list of ${shape} items)`)
      }
      origins[id] = 'fixtures'
      sources[id] = { ...empty, state: 'fresh', data: data.data, at: now.toISOString() }
      continue
    }

    const known = Object.hasOwn(last, id) ? last[id] : undefined
    if (known === undefined || (known.shape !== undefined && known.shape !== shape)) continue
    const data = dataSchemas[shape].safeParse(known.data)
    const good = data.success && known.at !== null
    if (!good && known.error === null) continue
    const age = good ? now.getTime() - Date.parse(known.at!) : 0
    const state = known.error !== null ? 'error' : age > staleAfter ? 'stale' : 'fresh'
    const before = current?.sources[id]
    origins[id] = !good
      ? 'none'
      : before !== undefined && asked(before) === asked(source)
        ? 'live'
        : 'before-the-change'
    sources[id] = {
      ...empty,
      state,
      data: good ? data.data : null,
      at: good ? known.at : null,
      error: known.error,
    }
  }
  const snapshot = snapshotSchema.parse({
    apiVersion: API_VERSION,
    rev,
    pages: snapshotPages(dashboard, registry),
    sources: sources as Record<string, Envelope>,
    problems: [],
  })
  return { snapshot, origins }
}

export class FixtureError extends Error {}

/** The built client: the one named, the one the package ships, or the one of a checkout. */
async function clientFolder(env: Env): Promise<string | undefined> {
  const named = env['STARTPAGE_CLIENT']
  const places = named
    ? [resolve(named)]
    : [join(import.meta.dir, '../../client'), join(import.meta.dir, '../../../../apps/web/dist')]
  for (const place of places) {
    if (await Bun.file(join(place, 'index.html')).exists()) return place
  }
  return undefined
}

/**
 * The page's own server for the time of the pictures, on a free loopback port. It answers only the browser that holds
 * its cookie, since it gives out the data of the page.
 */
async function serve(client: string, snapshot: Snapshot, server: URL | undefined, env: Env) {
  const secret = crypto.randomUUID()
  const icon = createIcons()
  const files = new Map(
    (await readdir(client, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry): [string, string] => {
        const file = join(entry.parentPath, entry.name)
        return [`/${relative(client, file)}`, file]
      }),
  )
  const served = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    async fetch(request) {
      const { pathname, search } = new URL(request.url)
      if (!request.headers.get('cookie')?.includes(`render=${secret}`)) {
        return new Response(null, { status: 404 })
      }
      if (pathname === '/api/snapshot') return Response.json(snapshot)
      if (pathname === '/api/paint') return new Response(null, { status: 204 })
      if (pathname === '/api/events') {
        const hello = `id: render-1\ndata: ${JSON.stringify({ type: 'page', rev: snapshot.rev })}\n\n`
        const stream = new ReadableStream({ start: (out) => out.enqueue(hello) })
        return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
      }
      if (pathname.startsWith('/api/icons/')) {
        const svg = await icon(pathname.slice('/api/icons/'.length))
        if (svg === undefined) return new Response(null, { status: 404 })
        return new Response(svg, { headers: { 'content-type': 'image/svg+xml; charset=utf-8' } })
      }
      // The pictures of a feed are the running server's to fetch.
      if (pathname.startsWith('/api/images/') && server !== undefined) {
        const answer = await fetch(new URL(`${pathname}${search}`, server), {
          headers: authorization(server, env),
          redirect: 'manual',
          signal: AbortSignal.timeout(5000),
        }).catch(() => undefined)
        const type = answer?.headers.get('content-type') ?? ''
        if (!answer?.ok || !type.startsWith('image/')) return new Response(null, { status: 404 })
        return new Response(await answer.arrayBuffer(), { headers: { 'content-type': type } })
      }
      const file = files.get(pathname === '/' ? '/index.html' : pathname)
      return file ? new Response(Bun.file(file)) : new Response(null, { status: 404 })
    },
  })
  return { url: served.url, secret, stop: () => served.stop(true) }
}

async function launch(env: Env): Promise<Browser | Outcome> {
  let playwright: typeof import('playwright-core')
  try {
    playwright = await import('playwright-core')
  } catch {
    const message = 'render needs the package playwright-core, which is not installed'
    return unable('playwright', message, 'bun add playwright-core')
  }
  const program = env['STARTPAGE_CHROME']
  try {
    return await playwright.chromium.launch(
      program ? { executablePath: program } : { channel: 'chrome' },
    )
  } catch (error) {
    const [first = ''] = (error as Error).message.split('\n')
    const message = `there is no Chrome to draw with: ${first}`
    const hint = 'install Google Chrome, or set STARTPAGE_CHROME to the path of a Chromium program'
    return unable('chrome', message, 'bunx playwright-core install chrome', hint)
  }
}

async function draw(context: BrowserContext, url: URL, path: string): Promise<void> {
  const page = await context.newPage()
  const open = new Set<unknown>()
  let settledAt = Date.now()
  const ended = (request: unknown) => {
    open.delete(request)
    settledAt = Date.now()
  }
  page.on('request', (request) => {
    // The event stream stays open for as long as the page does.
    if (!request.url().endsWith('/api/events')) open.add(request)
  })
  page.on('requestfinished', ended)
  page.on('requestfailed', ended)
  await page.goto(url.href, { timeout: READY_MS })
  await page.waitForFunction(
    "document.getElementById('root')?.textContent.includes('Live')",
    null,
    {
      timeout: READY_MS,
    },
  )
  // Lazy chunks, icons and pictures come after the first render.
  const end = Date.now() + READY_MS
  while ((open.size > 0 || Date.now() - settledAt < QUIET_MS) && Date.now() < end) {
    await Bun.sleep(50)
  }
  await page.evaluate('document.fonts.ready.then(() => true)')
  await page.screenshot({ path, fullPage: true, animations: 'disabled' })
  await page.close()
}

const inside = (folder: string, path: string) => {
  const way = relative(resolve(folder), resolve(path))
  return !way.startsWith('..') && !isAbsolute(way)
}

export async function render(format: Format, env: Env, options: RenderOptions): Promise<Outcome> {
  const folder = configFolder(env)
  if (
    options.out !== undefined &&
    [folder, stateFolder(env)].some((own) => inside(own, options.out!))
  ) {
    return wrong('usage', '--out is a folder of its own, not one of the page')
  }
  const draft = await draftOf(folder, format)
  if ('code' in draft) return draft
  const { texts, built } = draft
  const text = texts[DASHBOARD_FILE]
  if (typeof text !== 'string') {
    const message = `there is no ${DASHBOARD_FILE} in ${folder} that can be read`
    return unable('file', message, 'startpage list widgets')
  }

  let next = text
  if (options.patch !== undefined) {
    if (built) {
      const message = `${DASHBOARD_FILE} is built from ${SOURCE_FILE}: change ${join(folder, SOURCE_FILE)} and render it`
      return wrong('built', message, 'startpage render')
    }
    const patch = await readPatch(options.patch)
    if ('code' in patch) return patch
    try {
      next = patchText(text, patch)
    } catch (error) {
      if (!(error instanceof PatchError)) throw error
      return wrong('patch', error.message, 'startpage show')
    }
  }

  const parse = (dashboard: string) =>
    parseConfig({ ...texts, [DASHBOARD_FILE]: dashboard }, { registry, env, secrets: false })
  const { config, problems } = await parse(next)
  if (config === undefined) {
    const findings = problems.map((problem) =>
      built ? builtProblem(folder, next, problem) : findingOf(folder, problem),
    )
    return refused(format, findings)
  }
  const onDisk = await readConfigTexts(folder)
  const current = await parseConfig(onDisk, { registry, env, secrets: false })

  const fixtures = options.fixtures === undefined ? undefined : await readFixtures(options.fixtures)
  if (fixtures && 'code' in fixtures) return fixtures as Outcome
  let data: Known = { last: {}, server: undefined }
  try {
    if (fixtures === undefined) {
      data = await lastData(env, options.url ?? new URL(serverUrl(env)))
    }
  } catch (error) {
    if (!(error instanceof StateError)) throw error
    return unable('state', error.message, HELP, '--fixtures draws the page without it')
  }
  const { last, server, refused: serverNo } = data

  let composed: Composed
  try {
    composed = composeSnapshot({
      dashboard: config.dashboard,
      current: current.config?.dashboard,
      rev: config.rev,
      last,
      fixtures: fixtures as Record<string, unknown> | undefined,
      now: new Date(),
    })
  } catch (error) {
    if (!(error instanceof FixtureError)) throw error
    return wrong('fixtures', `${options.fixtures}: ${error.message}`)
  }
  const pages = composed.snapshot.pages.map(({ id }) => id)
  const pageId = options.page ?? pages[0]!
  if (!pages.includes(pageId)) {
    return wrong('usage', `there is no page ${pageId}: ${pages.join(', ')}`)
  }

  const client = await clientFolder(env)
  if (client === undefined) {
    const message = 'there is no built client to draw the page with'
    const hint = 'in a checkout make build writes it; else STARTPAGE_CLIENT names its folder'
    return unable('client', message, 'make build', hint)
  }
  const browser = await launch(env)
  if ('code' in browser) return browser

  const out = resolve(options.out ?? (await mkdtemp(join(tmpdir(), 'startpage-render-'))))
  const pictures: { screen: Screen; width: number; height: number; file: string }[] = []
  let server_: Awaited<ReturnType<typeof serve>> | undefined
  try {
    await mkdir(out, { recursive: true })
    server_ = await serve(client, composed.snapshot, server, env)
    const { url, secret } = server_
    const at = new URL(`#${pageId}`, url)
    for (const screen of options.screens) {
      const size = SCREENS[screen]
      const context = await browser.newContext({ viewport: size, serviceWorkers: 'block' })
      await context.addCookies([{ name: 'render', value: secret, url: url.href }])
      const file = join(out, `${screen}.png`)
      await draw(context, at, file)
      await context.close()
      pictures.push({ screen, ...size, file })
    }
  } finally {
    await server_?.stop()
    await browser.close()
  }

  const sources = Object.entries(composed.origins).map(([id, data]) => ({ id, data }))
  const written = {
    ok: true,
    rev: config.rev,
    page: pageId,
    pictures,
    sources,
    ...(serverNo !== undefined && { server: serverNo }),
  }
  const said: Record<Origin, string> = {
    live: 'last live data',
    'before-the-change': 'data from before the change',
    fixtures: 'fixtures',
    none: 'no data yet, drawn as loading',
  }
  const plain = () =>
    [
      ...pictures.map(({ screen, file }) => `${screen} ${file}`),
      ...(serverNo === undefined ? [] : [`server refused, ${serverNo}`]),
      ...sources.map(({ id, data }) => `source ${id}: ${said[data]}`),
    ]
      .map((line) => `${printable(line)}\n`)
      .join('')
  return report(format, written, plain, EXIT.ok)
}
