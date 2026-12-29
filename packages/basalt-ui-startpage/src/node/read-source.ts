/** One read of a source, the same for the server and for `check --live`. */
import { dataSchemas, parseSettings } from '../core/index.ts'
import type {
  Connection,
  GuardedHttp,
  Shape,
  ShapeItem,
  SourceConfig,
  SourceDefinition,
} from '../core/index.ts'

export interface SourceRead {
  readonly definition: SourceDefinition
  readonly config: SourceConfig
  readonly shape: Shape
  readonly connection: Connection | undefined
  /** The guarded client of this read: it ends with the signal. */
  readonly http: (
    connection: Connection | undefined,
    signal: AbortSignal,
    publicOrigins: readonly string[],
  ) => GuardedHttp
  readonly now: Date
  /** In milliseconds. */
  readonly timeout: number
  /** Runs once after `ms`; the result cancels it. */
  readonly schedule: (run: () => void, ms: number) => () => void
}

/** The items of an answer, or the first place where it is not one of the shape. */
function itemsOf(shape: Shape, answer: unknown): readonly ShapeItem[] {
  const parsed = dataSchemas[shape].safeParse(answer)
  if (parsed.success) return parsed.data
  const issue = parsed.error.issues[0]
  const at = issue?.path.join('.') ?? ''
  throw new Error(
    `the answer does not fill the shape ${shape}: ${at === '' ? '' : `${at}: `}${issue?.message ?? ''}`,
  )
}

/**
 * `items` fails at the timeout even when the source does not heed its signal; `flight` ends when the source itself
 * does. `missing` is what the source said it could not read, once `items` is there.
 */
export function readSource(read: SourceRead): {
  items: Promise<readonly ShapeItem[]>
  flight: Promise<unknown>
  abort: () => void
  missing: () => string | undefined
} {
  const { definition, config, shape, connection, timeout } = read
  const stop = new AbortController()
  const late = Promise.withResolvers<never>()
  let missing: string | undefined
  const cancel = read.schedule(() => {
    stop.abort()
    late.reject(new Error(`no answer within ${timeout / 1000} s`))
  }, timeout)

  const flight = (async () => {
    const settings = parseSettings(config, definition)
    if (!settings.success) throw new Error('the settings of this source are not valid')
    return definition.fetch({
      signal: stop.signal,
      timeoutMs: timeout,
      partial: (message) => {
        missing = message
      },
      http: read.http(connection, stop.signal, definition.origins?.(settings.data) ?? []),
      now: read.now,
      settings: settings.data,
      shape,
      connection,
    })
  })()

  const items = Promise.race([flight, late.promise])
    .then((answer) => itemsOf(shape, answer))
    .finally(cancel)
  return { items, flight, abort: () => stop.abort(), missing: () => missing }
}
