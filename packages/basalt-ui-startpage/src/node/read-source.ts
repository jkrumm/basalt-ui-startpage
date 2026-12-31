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

/** What one source of a flight brings along; the rest of a read is the same for all of them. */
export type SourceMember = Pick<SourceRead, 'definition' | 'config' | 'shape'>

export interface SourceAnswer {
  readonly items: Promise<readonly ShapeItem[]>
  /** What the source said it could not read, once `items` is there. */
  readonly missing: () => string | undefined
}

/**
 * One flight for sources whose request is the same: one signal, one timeout, one `now`, and one upstream question
 * through `shared`. Each maps the answer for itself. `items` fails at the timeout even when a source does not heed its
 * signal; `flight` ends when the sources themselves do.
 */
export function readTogether(
  read: Omit<SourceRead, keyof SourceMember>,
  members: readonly SourceMember[],
): { answers: readonly SourceAnswer[]; flight: Promise<unknown>; abort: () => void } {
  const { connection, timeout } = read
  const stop = new AbortController()
  const late = Promise.withResolvers<never>()
  const cancel = read.schedule(() => {
    stop.abort()
    late.reject(new Error(`no answer within ${timeout / 1000} s`))
  }, timeout)
  let asked: Promise<unknown> | undefined
  const shared = <T>(ask: () => Promise<T>): Promise<T> => (asked ??= ask()) as Promise<T>

  const fetches = members.map(({ definition, config, shape }) => {
    let missing: string | undefined
    const fetched = (async () => {
      const settings = parseSettings(config, definition)
      if (!settings.success) throw new Error('the settings of this source are not valid')
      return definition.fetch({
        signal: stop.signal,
        timeoutMs: timeout,
        partial: (message) => {
          missing = message
        },
        http: read.http(connection, stop.signal, definition.origins?.(settings.data) ?? []),
        shared,
        now: read.now,
        settings: settings.data,
        shape,
        connection,
      })
    })()
    const items = Promise.race([fetched, late.promise]).then((answer) => itemsOf(shape, answer))
    return { fetched, items, missing: () => missing }
  })

  void Promise.allSettled(fetches.map(({ items }) => items)).then(cancel)
  return {
    answers: fetches.map(({ items, missing }) => ({ items, missing })),
    flight: Promise.allSettled(fetches.map(({ fetched }) => fetched)),
    abort: () => stop.abort(),
  }
}

/** A flight of one. */
export function readSource(read: SourceRead): SourceAnswer & {
  flight: Promise<unknown>
  abort: () => void
} {
  const { answers, flight, abort } = readTogether(read, [read])
  return { ...(answers[0] as SourceAnswer), flight, abort }
}
