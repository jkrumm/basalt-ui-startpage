/** The process's configuration, parsed once at boot from the environment object `main.ts` passes in. */
import { MIN_TOKEN_LENGTH } from 'basalt-server/elysia'
import { parseEnv as parseVariables } from 'basalt-server/env'
import { parseOtlpHeaders } from 'basalt-server/telemetry'
import { configFolder, DEFAULT_HOST, DEFAULT_PORT, LOOPBACK } from 'basalt-ui-startpage/node'
import { join } from 'node:path'
import { z } from 'zod'

export type Env = {
  readonly port: number
  /** The address it listens on; anything but loopback needs a token */
  readonly host: string
  readonly token: string | undefined
  /** Host names a request may name beside the loopback ones */
  readonly allowedHosts: readonly string[]
  /** The folder of dashboard.yaml and connections.yaml */
  readonly folder: string
  /** Where the last answers of the sources are kept */
  readonly stateFolder: string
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

const hosts = z.string().transform((value) =>
  value
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== ''),
)

const schema = z.object({
  STARTPAGE_HOST: z.string().default(DEFAULT_HOST),
  STARTPAGE_TOKEN: z
    .string()
    .min(MIN_TOKEN_LENGTH, `must have ${MIN_TOKEN_LENGTH} characters or more`)
    // It also travels in an address once, so nothing that an address rewrites.
    .regex(/^[A-Za-z0-9._~-]+$/, 'must hold letters, digits and . _ ~ - only')
    .optional(),
  STARTPAGE_ALLOWED_HOSTS: hosts.default([]),
  STARTPAGE_STATE_DIR: z.string().optional(),
  XDG_STATE_HOME: z.string().optional(),
  HOME: z.string().optional(),
  PORT: z.coerce.number().int().min(0).max(65_535).default(DEFAULT_PORT),
  APP_ENV: z.enum(['prod', 'dev']).default('dev'),
  GIT_SHA: z.string().default('unknown'),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
  OTEL_EXPORTER_OTLP_HEADERS: headers.default({}),
})

/** Throws one line that names every wrong variable and never quotes a value. */
export function parseEnv(source: Readonly<Record<string, string | undefined>>): Env {
  const env = parseVariables(schema, source)
  if (env.STARTPAGE_TOKEN === undefined && !LOOPBACK.test(env.STARTPAGE_HOST)) {
    throw new Error('STARTPAGE_TOKEN: needed when STARTPAGE_HOST is not a loopback address')
  }
  const states = env.XDG_STATE_HOME ?? join(env.HOME ?? '.', '.local', 'state')
  return {
    port: env.PORT,
    host: env.STARTPAGE_HOST,
    token: env.STARTPAGE_TOKEN,
    allowedHosts: env.STARTPAGE_ALLOWED_HOSTS,
    folder: configFolder(source),
    stateFolder: env.STARTPAGE_STATE_DIR ?? join(states, 'basalt-startpage'),
    appEnv: env.APP_ENV,
    version: env.GIT_SHA,
    otlpEndpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT,
    otlpHeaders: env.OTEL_EXPORTER_OTLP_HEADERS,
  }
}
