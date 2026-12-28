/** What this server says about itself to the telemetry bootstrap. Without an endpoint nothing is built. */
import { dropLogErrorMessages, startTelemetry, type Telemetry } from 'basalt-server/telemetry'
import type { Env } from './core/env.ts'

export function startAppTelemetry(env: Env): Telemetry {
  return startTelemetry({
    serviceName: 'basalt-ui-startpage',
    namespace: 'startpage',
    appEnv: env.appEnv,
    gitSha: env.version,
    // No machine label: left unset.
    hostName: '',
    endpoint: env.otlpEndpoint,
    headers: env.otlpHeaders,
    // An error's message can quote an upstream: exported log records leave without it, the console keeps it.
    logRecordProcessors: [dropLogErrorMessages],
  })
}
