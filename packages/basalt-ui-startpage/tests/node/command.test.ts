import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createRegistry,
  parseSettings,
  widgets,
  type Connection,
  type SourceConfig,
  type SourceDefinition,
} from '../../src/core/index.ts'
import { sources, sourcesOf } from '../../src/node/index.ts'

const on = createRegistry({ sources: sourcesOf({ commands: true }), widgets })
const off = createRegistry({ sources, widgets })

let folder = ''

afterEach(async () => {
  if (folder !== '') await rm(folder, { recursive: true, force: true })
  folder = ''
})

/** One read of a command source, as the collector does it: the map and the shape are the dashboard's. */
async function read(
  definition: SourceDefinition,
  connection: Connection,
  { map = '@', signal = new AbortController().signal }: { map?: string; signal?: AbortSignal } = {},
) {
  const config: SourceConfig = { type: 'command', use: 'local', shape: 'list', map }
  const settings = parseSettings(config, definition)
  if (!settings.success) throw new Error(settings.error.message)
  return definition.fetch({
    signal,
    timeoutMs: 5000,
    partial: () => {},
    shared: (ask) => ask(),
    http: () => Promise.reject(new Error('a command makes no request')),
    now: new Date(),
    settings: settings.data,
    shape: 'list',
    connection,
  })
}

function failure(promise: Promise<unknown>): Promise<string> {
  return promise.then(
    () => 'it did not fail',
    (error: Error) => error.message,
  )
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** A process ends a moment after its kill: its zombie still answers to a signal 0 until it is reaped. */
async function gone(pid: number): Promise<boolean> {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (!alive(pid)) return true
    await Bun.sleep(20)
  }
  return false
}

const definition = on.sources.get('command') as SourceDefinition

describe('a command source', () => {
  test('is off by default and says how to turn it on', async () => {
    const offDefinition = off.sources.get('command') as SourceDefinition
    const connection: Connection = { type: 'command', command: ['/bin/sh', '-c', 'echo []'] }
    expect(await failure(read(offDefinition, connection))).toBe(
      'commands are off: start the server with --allow-commands',
    )
  })

  test('a dashboard names a connection and a map, never an argument', () => {
    const config = {
      type: 'command',
      use: 'local',
      shape: 'list' as const,
      map: '@',
      command: ['rm', '-rf'],
    }
    expect(parseSettings(config, definition).success).toBe(false)
  })

  test('the output of the program fills the shape by its map', async () => {
    const connection: Connection = {
      type: 'command',
      command: ['/bin/sh', '-c', 'echo \'[{"id": "a", "label": "Alpha"}]\''],
    }
    const items = await read(definition, connection)
    expect(items).toEqual([{ id: 'a', label: 'Alpha' }])
  })

  test('an argument stays text: $(id) is not run', async () => {
    const connection: Connection = {
      type: 'command',
      command: ['/usr/bin/printf', '[{"id":"%s","label":"x"}]', '$(id)'],
    }
    const [item] = await read(definition, connection)
    expect(item).toEqual({ id: '$(id)', label: 'x' })
  })

  test('a hanging command and its child are gone at the time limit', async () => {
    folder = await mkdtemp(join(tmpdir(), 'startpage-command-'))
    const shellPid = join(folder, 'shell.pid')
    const childPid = join(folder, 'child.pid')
    const connection: Connection = {
      type: 'command',
      command: [
        '/bin/sh',
        '-c',
        'echo $$ > "$SHELL_PID"; /bin/sleep 60 & echo $! > "$CHILD_PID"; wait',
      ],
      env: { SHELL_PID: shellPid, CHILD_PID: childPid },
    }
    const said = await failure(read(definition, connection, { signal: AbortSignal.timeout(1000) }))
    expect(said).toBe('the command was stopped before it answered')
    const shell = Number(await readFile(shellPid, 'utf8'))
    const child = Number(await readFile(childPid, 'utf8'))
    expect(await gone(shell)).toBe(true)
    expect(await gone(child)).toBe(true)
  })

  test('a child that leaves the group and keeps the output open does not hold the source', async () => {
    folder = await mkdtemp(join(tmpdir(), 'startpage-command-'))
    const escaped = join(folder, 'escaped.pid')
    const connection: Connection = {
      type: 'command',
      command: [
        '/bin/sh',
        '-c',
        "/usr/bin/perl -MPOSIX -e 'POSIX::setsid(); sleep 60' & echo $! > \"$ESCAPED\"; echo '[]'",
      ],
      env: { ESCAPED: escaped },
    }
    try {
      const said = await failure(
        read(definition, connection, { signal: AbortSignal.timeout(1000) }),
      )
      expect(said).toBe('the command was stopped before it answered')
    } finally {
      // It left the group, so the source did not end it: the test does.
      process.kill(Number(await readFile(escaped, 'utf8')), 'SIGKILL')
    }
  })

  test('a failing command gives its exit code and never its environment', async () => {
    const connection: Connection = {
      type: 'command',
      command: ['/bin/sh', '-c', 'echo "$TOKEN" >&2; exit 3'],
      env: { TOKEN: 'private-value' },
    }
    expect(await failure(read(definition, connection))).toBe('the command exited with code 3')
  })

  test('a hint of the exit code says what to do', async () => {
    const connection: Connection = {
      type: 'command',
      command: ['/bin/sh', '-c', 'exit 3'],
      exitHints: { '3': 'sign in again with tool login' },
    }
    expect(await failure(read(definition, connection))).toBe(
      'sign in again with tool login (exit code 3)',
    )
    const other: Connection = { ...connection, command: ['/bin/sh', '-c', 'exit 2'] }
    expect(await failure(read(definition, other))).toBe('the command exited with code 2')
  })

  test('a program that does not exist is named by its error code alone', async () => {
    const connection: Connection = { type: 'command', command: ['/nonexistent/private-program'] }
    const said = await failure(read(definition, connection))
    expect(said).toMatch(/^could not start the command/)
    expect(said).not.toContain('private-program')
  })

  test('output that is not JSON, and output over 10 MB, are refused', async () => {
    const text: Connection = { type: 'command', command: ['/bin/sh', '-c', 'echo hello'] }
    expect(await failure(read(definition, text))).toBe('the output is not JSON')
    const large: Connection = {
      type: 'command',
      command: ['/bin/sh', '-c', 'head -c 10485761 /dev/zero'],
    }
    expect(await failure(read(definition, large))).toBe('the output is larger than 10 MB')
  })
})
