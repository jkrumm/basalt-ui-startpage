/**
 * The process: the only place that reads `process.env`. Boot is env, telemetry, state, listen; the drain is the event
 * streams, the listener, the sources and the state, then the telemetry flush. Signals, the deadline and the exit are
 * `basalt-server/lifecycle`'s. It listens on loopback unless a host and a token say otherwise (docs/concept.md,
 * Security). Until it reads the two files it serves the invented page.
 */
import { createLifecycle, drainListener } from 'basalt-server/lifecycle'
import { createLog } from 'basalt-server/telemetry'
import { createRegistry, widgets } from 'basalt-ui-startpage/core'
import { guardedFetch, keepHandEdit, sourcesOf } from 'basalt-ui-startpage/node'
import { join } from 'node:path'
import { parseEnv } from './core/env.ts'
import { followFiles } from './files.ts'
import { createHistory } from './history.ts'
import { createApp } from './http/app.ts'
import { readClient } from './http/static.ts'
import { inventedSource } from './invented.ts'
import { createPage } from './page.ts'
import { schedule } from './schedule.ts'
import { createStateStore } from './state.ts'
import { paintRecorder, startAppTelemetry } from './telemetry.ts'

const log = createLog({ scope: 'basalt-ui-startpage' })
const lifecycle = createLifecycle({ version: process.env['GIT_SHA'] })

const env = await lifecycle.boot('env', () => parseEnv(process.env))
const telemetry = await lifecycle.boot('telemetry', () => startAppTelemetry(env))
lifecycle.onDrain('telemetry', () => telemetry.shutdown(), { last: true })

const store = createStateStore({
  folder: env.stateFolder,
  schedule,
  report: (message, error) => log.error(message, { error }),
})

// Opens on first use, so a file that cannot be opened never stops the server.
const history = createHistory({
  folder: env.stateFolder,
  schedule,
  now: () => new Date(),
  report: (message, error) => log.error(message, { error }),
})

// A command source runs a program of connections.yaml only when the server starts with --allow-commands.
const allowCommands = process.argv.includes('--allow-commands')
// The files name the real source types alone; the invented one is the server's own.
const types = sourcesOf({ commands: allowCommands })
const fileRegistry = createRegistry({ sources: types, widgets })
const serverRegistry = createRegistry({ sources: [...types, inventedSource], widgets })

const page = await lifecycle.boot('page', async () =>
  createPage({
    definitions: serverRegistry.sources,
    widgets: serverRegistry.widgets,
    http: (connection, signal, publicOrigins) =>
      guardedFetch({ connection, signal, publicOrigins }),
    restored: await store.load(),
    now: () => new Date(),
    schedule,
    save: store.save,
    history,
  }),
)
const files = await lifecycle.boot('files', () =>
  followFiles({
    folder: env.folder,
    registry: fileRegistry,
    env: process.env,
    now: () => new Date(),
    load: page.load,
    keep: (text) =>
      void keepHandEdit(env.folder, env.stateFolder, text).catch((error: unknown) =>
        log.error('the version could not be kept', { error }),
      ),
    report: ({ file, line, message }) => log.warn(`${file}${line ? `:${line}` : ''}: ${message}`),
  }),
)

const dist = join(import.meta.dir, '../../web/dist')
const client = await lifecycle.boot('client', () => readClient(dist))
if (client === undefined) log.error(`no built client in ${dist}, serving the API alone: make build`)

let stopListener: (() => Promise<void>) | undefined
// An open event stream would hold the listener until the deadline.
lifecycle.onDrain('events', () => page.close())
lifecycle.onDrain('listener', () => stopListener?.())
lifecycle.onDrain('files', () => files.close())
lifecycle.onDrain('sources', () => page.stop())
lifecycle.onDrain('state', () => store.flush())
lifecycle.onDrain('history', () => history.close())

const app = createApp({
  health: lifecycle.health,
  page,
  access: {
    token: env.token,
    allowedHosts: env.allowedHosts,
    allowedOrigins: env.allowedOrigins,
  },
  recordPaint: paintRecorder(),
  client: client ?? [],
})
const server = await lifecycle.boot('listen', () => {
  // The one body it takes is a paint timing.
  const listening = app.listen({
    port: env.port,
    hostname: env.host,
    maxRequestBodySize: 16_384,
  }).server
  if (!listening) throw new Error('no server')
  stopListener = () => drainListener(listening)
  return listening
})
page.start()

if (allowCommands) log.warn('commands are on: a command source runs its program')
log.info(`listening on ${server.url.origin} (${env.appEnv}, ${env.version})`)
