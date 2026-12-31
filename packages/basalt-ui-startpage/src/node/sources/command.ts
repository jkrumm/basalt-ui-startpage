/**
 * A local program's JSON output, mapped into a shape. The program, its arguments and its environment come from the
 * connection of connections.yaml. No shell reads them, and a stopped command takes its children with it (docs/concept.md,
 * Sources).
 */
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { defineSource, SHAPES } from '../../core/index.ts'
import type { Connection } from '../../core/index.ts'
import { mapAnswer } from './map.ts'
import { commandSettings } from '../../core/sources.ts'

/** The most bytes of output a command may print. */
export const MAX_OUTPUT_BYTES = 10 * 1024 * 1024

const STOPPED = 'the command was stopped before it answered'

type CommandConnection = Extract<Connection, { type: 'command' }>

// A dashboard names a connection and a map, never an argument: those are the connection's.
/** Ends the command and every child it started: it leads its own process group. */
function killGroup(child: ChildProcess): void {
  if (child.pid === undefined) return
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch {
    // The group has ended already.
  }
}

/** The hint leads: a card cuts a long line at its end. */
function failureOf(code: number, hint: string | undefined): string {
  if (hint === undefined) return `the command exited with code ${code}`
  return `${hint} (exit code ${code})`
}

/** The output of the program. Its stderr is dropped: it can quote the environment. */
function runCommand(
  { command, env = {}, exitHints = {} }: CommandConnection,
  signal: AbortSignal,
): Promise<string> {
  const [program = '', ...args] = command
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error(STOPPED))
      return
    }
    const child = spawn(program, args, { env, detached: true, stdio: ['ignore', 'pipe', 'ignore'] })
    const chunks: Buffer[] = []
    let size = 0
    let settled = false

    // Settles at once. A child that left the group can hold stdout open, and then 'close' would not come until it ends.
    const settle = (error?: Error) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onStop)
      if (error !== undefined) reject(error)
      else resolve(Buffer.concat(chunks).toString('utf8'))
    }
    const stop = (message: string) => {
      killGroup(child)
      settle(new Error(message))
    }
    const onStop = () => stop(STOPPED)
    signal.addEventListener('abort', onStop, { once: true })

    child.stdout.on('data', (chunk: Buffer) => {
      if (settled) return
      size += chunk.length
      if (size > MAX_OUTPUT_BYTES) {
        stop(`the output is larger than ${MAX_OUTPUT_BYTES / 1024 / 1024} MB`)
        return
      }
      chunks.push(chunk)
    })
    child.on('error', (error) => {
      const code = (error as { code?: unknown }).code
      settle(
        new Error(
          typeof code === 'string'
            ? `could not start the command (${code})`
            : 'could not start the command',
        ),
      )
    })
    child.on('close', (code, closedBy) => {
      if (code === null) return settle(new Error(`the command was stopped by ${closedBy}`))
      if (code !== 0) return settle(new Error(failureOf(code, exitHints[String(code)])))
      settle()
    })
  })
}

/** A command source is off unless the server starts with --allow-commands: then its fetch says why it reads nothing. */
export function commandSource(allowed: boolean) {
  return defineSource({
    type: 'command',
    shapes: SHAPES,
    connection: { types: ['command'] },
    settings: commandSettings,
    every: '60s',
    example: {
      type: 'command',
      use: 'local',
      shape: 'meter',
      map: 'limits[].{id: id, label: name, value: used, max: quota}',
    },
    // The connection holds the whole request.
    requestOf: () => null,
    async fetch({ signal, shared, settings: { map }, shape, connection }) {
      if (!allowed) throw new Error('commands are off: start the server with --allow-commands')
      if (connection?.type !== 'command') {
        throw new Error('a command source needs a command connection')
      }
      const answer = await shared(async () => {
        const text = await runCommand(connection, signal)
        try {
          return JSON.parse(text) as unknown
        } catch {
          throw new Error('the output is not JSON')
        }
      })
      return mapAnswer(answer, map, shape)
    },
  })
}
