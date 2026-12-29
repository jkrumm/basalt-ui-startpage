import { CONNECTIONS_FILE, DASHBOARD_FILE } from '../core/index.ts'
import type { Problem } from '../core/index.ts'
import { parseConfig, readConfigTexts, readText, secretFiles } from './config.ts'
import type { Config, LoadOptions } from './config.ts'

export interface ConfigState {
  /** The last version without a problem; undefined while there never was one. */
  readonly config: Config | undefined
  /** What is wrong with the files as they are now. */
  readonly problems: readonly Problem[]
  /** Neither file is there: a folder nobody has written to yet. */
  readonly empty: boolean
}

export interface ConfigWatch {
  state(): ConfigState
  close(): void
}

/** Half of the second a change may take: a new text is loaded when it reads the same twice. */
const INTERVAL_MS = 250

/**
 * Loads the folder and keeps it loaded. It reads the two files and the secret files they name on a timer and listens to no file events: an atomic
 * rename, a linked file and a folder made later all look the same to a read.
 */
export async function watchConfig(
  folder: string,
  {
    onChange,
    interval = INTERVAL_MS,
    ...options
  }: LoadOptions & { onChange?: (state: ConfigState) => void; interval?: number },
): Promise<ConfigWatch> {
  let state: ConfigState = { config: undefined, problems: [], empty: false }
  let loaded = ''
  let seen = ''
  let closed = false
  let timer: ReturnType<typeof setTimeout> | undefined

  async function read(settled: boolean): Promise<boolean> {
    const texts = await readConfigTexts(folder)
    // A secret file is part of the version: one that is made or changed later loads again.
    const secrets = await Promise.all(secretFiles(texts[CONNECTIONS_FILE]).map(readText))
    const version = JSON.stringify([Object.entries(texts), secrets])
    const stable = settled || version === seen
    seen = version
    if (version === loaded || !stable) return false
    loaded = version
    const empty = Object.values(texts).every((text) => text === undefined)
    try {
      const { config, problems } = await parseConfig(texts, options)
      state = { config: config ?? state.config, problems, empty }
    } catch {
      // The error may quote a file, so none of it is kept.
      const problem = { file: DASHBOARD_FILE, message: 'the files could not be loaded' } as const
      state = { config: state.config, problems: [problem], empty }
    }
    return true
  }

  function schedule(): void {
    if (closed) return
    timer = setTimeout(() => void tick(), interval)
  }

  async function tick(): Promise<void> {
    const changed = await read(false)
    schedule()
    if (changed && !closed) onChange?.(state)
  }

  await read(true)
  schedule()
  return {
    state: () => state,
    close() {
      closed = true
      clearTimeout(timer)
    },
  }
}
