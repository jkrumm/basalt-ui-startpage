import { join } from 'node:path'
import { stringify } from 'yaml'
import type { Problem } from '../core/index.ts'

export interface Outcome {
  code: number
  stdout: string
  stderr: string
}

/** The exit codes, the same for every verb. */
export const EXIT = { ok: 0, problems: 1, usage: 2, failed: 3 } as const

export type Format = 'plain' | 'json'

export interface ErrorShape {
  kind: string
  message: string
  file?: string
  line?: number
  column?: number
  hint?: string
  /** A command line to run as it is. */
  fix: string
}

/** JSON as data, or the lines a person reads. */
export function report(format: Format, data: unknown, plain: () => string, code: number): Outcome {
  const stdout = format === 'json' ? `${JSON.stringify(data)}\n` : plain()
  return { code, stdout, stderr: '' }
}

export function failure(code: number, error: ErrorShape): Outcome {
  return { code, stdout: '', stderr: `${JSON.stringify({ error })}\n` }
}

/** Text from a file or an upstream reaches a terminal as text: no escape sequence, no line break of its own. */
export function printable(value: string): string {
  // oxlint-disable-next-line no-control-regex -- control characters are what is taken out
  return value.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
}

export function yaml(value: unknown): string {
  return stringify(value, { lineWidth: 0 })
}

function fixOf({ kind, file, message }: Problem): string {
  if (kind === 'secret') return 'startpage check --live'
  if (kind === 'syntax') return 'startpage check'
  if (file === 'connections.yaml') return 'startpage schema connections'
  if (kind === 'file') return 'startpage list widgets'
  if (kind === 'unknown-type') {
    return message.startsWith('unknown widget')
      ? 'startpage list widgets'
      : 'startpage list sources'
  }
  if (kind === 'shape-mismatch') return 'startpage list shapes'
  return 'startpage list'
}

/** A problem of a file as the error an agent can act on. */
export function findingOf(folder: string, problem: Problem): ErrorShape {
  const { file, kind = 'invalid-value', message, line, column, hint } = problem
  return {
    kind,
    message,
    file: join(folder, file),
    ...(line !== undefined && { line }),
    ...(column !== undefined && { column }),
    ...(hint !== undefined && { hint }),
    fix: fixOf(problem),
  }
}

export function findingText({ kind, message, file, line, column, hint, fix }: ErrorShape): string {
  const place = [file, line, column].filter((part) => part !== undefined).join(':')
  const lines = [
    `${place} ${kind}: ${message}`,
    ...(hint ? [`  hint: ${hint}`] : []),
    `  fix: ${fix}`,
  ]
  return lines.map((line) => `${printable(line)}\n`).join('')
}
