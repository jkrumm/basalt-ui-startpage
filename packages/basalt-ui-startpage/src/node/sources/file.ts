/** A local JSON file, mapped into a shape. */
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { defineSource, SHAPES } from '../../core/index.ts'
import { MAX_BYTES } from '../guarded-fetch.ts'
import { mapAnswer, mapSchema } from './map.ts'

/** The text of a regular file. No message names the path: a setting stays on the server. */
async function readRegular(path: string, signal: AbortSignal): Promise<string> {
  let handle
  try {
    // Not blocking: opening a pipe nobody writes to would never end.
    handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
  } catch (error) {
    const code = (error as { code?: string }).code
    throw new Error(code === 'ENOENT' ? 'there is no such file' : `cannot read the file (${code})`)
  }
  try {
    const stat = await handle.stat()
    if (!stat.isFile()) throw new Error('the path is not a file')
    if (stat.size > MAX_BYTES) throw new Error('the file is larger than 10 MB')
    return await handle.readFile({ encoding: 'utf8', signal })
  } finally {
    await handle.close()
  }
}

export const fileSource = defineSource({
  type: 'file',
  shapes: SHAPES,
  settings: z.object({
    path: z
      .string()
      .regex(/^~?\//, 'must be an absolute path or start with ~/')
      .describe('The JSON file, on the machine of the server'),
    map: mapSchema,
  }),
  every: '60s',
  example: {
    type: 'file',
    path: '~/.local/state/backup/last.json',
    shape: 'list',
    map: 'runs[].{id: id, label: name, value: result}',
  },
  async fetch({ signal, settings: { path, map }, shape }) {
    const full = path.startsWith('~/') ? join(homedir(), path.slice(2)) : path
    const text = await readRegular(full, signal)
    let answer: unknown
    try {
      answer = JSON.parse(text)
    } catch {
      throw new Error('the file is not JSON')
    }
    // A file that holds one bare value is how a secret is kept, not data for a page.
    if (typeof answer !== 'object' || answer === null) {
      throw new Error('the file holds neither an object nor a list')
    }
    return mapAnswer(answer, map, shape)
  },
})
