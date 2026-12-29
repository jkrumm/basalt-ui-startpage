/**
 * The process: the only place that reads `process.env`. Boot is env, telemetry, state, listen; the drain is the event
 * streams, the listener, the sources and the state, then the telemetry flush. Signals, the deadline and the exit are
 * `basalt-server/lifecycle`'s. It listens on loopback unless a host and a token say otherwise (docs/concept.md,
 * Security). Until it reads the two files it serves the invented page.
 */
import { createLifecycle, drainListener } from 'basalt-server/lifecycle'
import { createLog } from 'basalt-server/telemetry'
import { createRegistry, widgets } from 'basalt-ui-startpage/core'
import { parseEnv } from './core/env.ts'
import { createHistory } from './history.ts'
import { createApp } from './http/app.ts'
import { inventedPage, inventedSource } from './invented.ts'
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

const page = await lifecycle.boot('page', async () => {
  const registry = createRegistry({ sources: [inventedSource], widgets })
  const built = createPage({
    definitions: registry.sources,
    widgets: registry.widgets,
    // The invented page reads nothing.
    http: () => () => Promise.reject(new Error('no source type that uses the network is loaded')),
    restored: await store.load(),
    now: () => new Date(),
    schedule,
    save: store.save,
    history,
  })
  built.load(inventedPage(new Date()))
  return built
})

let stopListener: (() => Promise<void>) | undefined
// An open event stream would hold the listener until the deadline.
lifecycle.onDrain('events', () => page.close())
lifecycle.onDrain('listener', () => stopListener?.())
lifecycle.onDrain('sources', () => page.stop())
lifecycle.onDrain('state', () => store.flush())
lifecycle.onDrain('history', () => history.close())

const app = createApp({
  health: lifecycle.health,
  page,
  access: { token: env.token, allowedHosts: env.allowedHosts },
  recordPaint: paintRecorder(),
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

log.info(`listening on ${server.url.origin} (${env.appEnv}, ${env.version})`)
