/** The process's configuration, parsed once at boot from the environment object `main.ts` passes in. */
import { parseEnv as parseVariables } from 'basalt-server/env'
import { parseOtlpHeaders } from 'basalt-server/telemetry'
import { z } from 'zod'

export type Env = {
  readonly port: number
  readonly appEnv: 'prod' | 'dev'
  /** `GIT_SHA`, what `/health` reports as the version */
  readonly version: string
  /** The OTLP base URL; absent sends no telemetry */
  readonly otlpEndpoint: string | undefined
  readonly otlpHeaders: Readonly<Record<string, string>>
}

const headers = z.string().transform((value, context) => {
  try {
    return parseOtlpHeaders(value)
  } catch (error) {
    context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : '' })
    return z.NEVER
  }
})

const schema = z.object({
  PORT: z.coerce.number().int().min(0).max(65_535).default(7750),
  APP_ENV: z.enum(['prod', 'dev']).default('dev'),
  GIT_SHA: z.string().default('unknown'),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
  OTEL_EXPORTER_OTLP_HEADERS: headers.default({}),
})

/** Throws one line that names every wrong variable and never quotes a value. */
export function parseEnv(source: Readonly<Record<string, string | undefined>>): Env {
  const env = parseVariables(schema, source)
  return {
    port: env.PORT,
    appEnv: env.APP_ENV,
    version: env.GIT_SHA,
    otlpEndpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT,
    otlpHeaders: env.OTEL_EXPORTER_OTLP_HEADERS,
  }
}
