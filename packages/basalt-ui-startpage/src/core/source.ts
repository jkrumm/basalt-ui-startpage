import type { z } from 'zod'
import { durationMs, ownSettings, SOURCE_KEYS } from './config.ts'
import type { Connection, ConnectionType, SourceConfig } from './config.ts'
import type { Shape, ShapeItem } from './shapes.ts'

/** The runtime's own AbortSignal where its types are loaded; core itself is typed without them. */
export type StopSignal = typeof globalThis extends { AbortSignal: { prototype: infer Signal } }
  ? Signal
  : { readonly aborted: boolean }

export interface HttpRequest {
  method?: 'GET' | 'POST'
  query?: Readonly<Record<string, string>>
  headers?: Readonly<Record<string, string>>
  /** Sent as JSON. */
  body?: unknown
  /** Ends this one request before the read as a whole ends. */
  signal?: StopSignal
  /** The status and headers are the answer: no redirect is followed and no body read. */
  statusOnly?: boolean
}

/** The part of a `Response` a source may read. */
export interface HttpAnswer {
  readonly status: number
  readonly headers: { get(name: string): string | null }
  text(): Promise<string>
  json(): Promise<unknown>
  /** The body as it came, unpacked: for what is no text. */
  bytes(): Promise<Uint8Array>
}

/**
 * The only way a source reaches the network. `target` is a path on the source's connection, whose auth is added, or a
 * full public address, which gets none. It ends with the context's signal.
 */
export type GuardedHttp = (target: string, request?: HttpRequest) => Promise<HttpAnswer>

export interface SourceContext<
  S extends Shape = Shape,
  Settings extends z.ZodObject = z.ZodObject,
> {
  readonly signal: StopSignal
  /** How long this read may take. */
  readonly timeoutMs: number
  /** Says that the items are not all of it: the message stands beside them, like an error. */
  readonly partial: (message: string) => void
  readonly http: GuardedHttp
  readonly now: Date
  readonly settings: z.output<Settings>
  /** The shape this source has to fill. */
  readonly shape: S
  /**
   * Asks the upstream once for every source read in this flight (see `requestOf`): the first caller's `ask` runs and the
   * others get its answer or its failure. A source that reads alone runs its own.
   */
  readonly shared: <T>(ask: () => Promise<T>) => Promise<T>
  /** The connection named by `use`, its secrets filled in. For `command`; `http` already adds the auth. */
  readonly connection: Connection | undefined
}

export interface SourceDefinition<
  S extends Shape = Shape,
  Settings extends z.ZodObject = z.ZodObject,
> {
  readonly type: string
  /** The shapes it can fill. With more than one, the file has to name one. */
  readonly shapes: readonly S[]
  /** The shape the settings of an entry settle. An entry may then leave `shape` out, and may name no other. */
  readonly shapeOf?: (source: SourceConfig) => S | undefined
  /** The connection types `use` may name. Left out: it takes no connection. */
  readonly connection?: { readonly types: readonly ConnectionType[]; readonly optional?: boolean }
  readonly settings: Settings
  /** How often it is read when the file does not say. */
  readonly every: string
  /** A whole entry of `sources`. */
  readonly example: SourceConfig
  /** The public origins its settings declare: `http` takes a full address on one of them, without auth. */
  origins?(settings: z.output<Settings>): readonly string[]
  /**
   * Whether these settings keep or drop an item by its state. Such a list says nothing about the time an item was not in
   * it, so no past is kept or derived for it; what the items say themselves stays.
   */
  filtersByState?(settings: z.output<Settings>): boolean
  /**
   * What of the settings decides the request to the connection. Sources of one type that give equal values here, on one
   * connection and one clock, are read in one flight and ask once, through `shared`. Left out: each asks for itself.
   */
  requestOf?(settings: z.output<Settings>): unknown
  /** Throws on a failure; the message reaches the page, so it holds no secret. */
  fetch(context: SourceContext<S, Settings>): Promise<readonly ShapeItem<S>[]>
}

export function defineSource<const S extends Shape, Settings extends z.ZodObject>(
  definition: SourceDefinition<S, Settings>,
): SourceDefinition<S, Settings> {
  return definition
}

/** Reads the settings of the type. A key it does not know is an issue. */
export function parseSettings<Settings extends z.ZodObject>(
  source: SourceConfig,
  definition: Pick<SourceDefinition<Shape, Settings>, 'settings'>,
) {
  return definition.settings.strict().safeParse(ownSettings(source, SOURCE_KEYS))
}

/** The shape a source fills, or undefined when the file has to name one and does not. */
export function sourceShape(
  source: SourceConfig,
  definition: Pick<SourceDefinition, 'shapes' | 'shapeOf'>,
): Shape | undefined {
  const named = source.shape ?? definition.shapeOf?.(source)
  if (named !== undefined) return named
  return definition.shapes.length === 1 ? definition.shapes[0] : undefined
}

const TIMEOUT = '5s'
const STALE_AFTER_READS = 3

/** The clock of a source in milliseconds, defaults filled in. */
export function sourceTiming(
  source: SourceConfig,
  definition: Pick<SourceDefinition, 'every'>,
): { every: number; timeout: number; staleAfter: number } {
  const every = durationMs(source.every ?? definition.every)
  return {
    every,
    timeout: durationMs(source.timeout ?? TIMEOUT),
    staleAfter:
      source.staleAfter === undefined ? every * STALE_AFTER_READS : durationMs(source.staleAfter),
  }
}
