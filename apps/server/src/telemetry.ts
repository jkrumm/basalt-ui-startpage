/** What this server says about itself to the telemetry bootstrap. Without an endpoint nothing is built. */
import {
  dropLogErrorMessages,
  metrics,
  startTelemetry,
  type Telemetry,
} from 'basalt-server/telemetry'
import type { Env } from './core/env.ts'
import type { Paint } from './http/routes.ts'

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

/** The first paint the browser reports, by device class. Call after `startAppTelemetry`: an earlier one stays silent. */
export function paintRecorder(): (paint: Paint) => void {
  const paints = metrics
    .getMeter('basalt-ui-startpage')
    .createHistogram('startpage.paint.duration', { unit: 'ms' })
  return ({ ms, device }) => paints.record(ms, { 'startpage.device': device })
}
