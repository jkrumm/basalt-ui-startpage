/**
 * The process: the only place that reads `process.env`. Boot is env, telemetry, listen; the drain is the listener, then
 * the telemetry flush. Signals, the deadline and the exit are `basalt-server/lifecycle`'s. It listens on loopback only:
 * another address needs a token first (docs/concept.md, Security).
 */
import { createLifecycle, drainListener } from 'basalt-server/lifecycle'
import { createLog } from 'basalt-server/telemetry'
import { parseEnv } from './core/env.ts'
import { createApp } from './http/app.ts'
import { startAppTelemetry } from './telemetry.ts'

const log = createLog({ scope: 'basalt-ui-startpage' })
const lifecycle = createLifecycle({ version: process.env['GIT_SHA'] })

const env = await lifecycle.boot('env', () => parseEnv(process.env))
const telemetry = await lifecycle.boot('telemetry', () => startAppTelemetry(env))
lifecycle.onDrain('telemetry', () => telemetry.shutdown(), { last: true })

let stopListener: (() => Promise<void>) | undefined
lifecycle.onDrain('listener', () => stopListener?.())

const app = createApp({ health: lifecycle.health })
const server = await lifecycle.boot('listen', () => {
  const listening = app.listen({ port: env.port, hostname: '127.0.0.1' }).server
  if (!listening) throw new Error('no server')
  stopListener = () => drainListener(listening)
  return listening
})

log.info(`listening on ${server.url.origin} (${env.appEnv}, ${env.version})`)
