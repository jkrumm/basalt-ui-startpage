/** `state.json` of the state folder: the last answer of every source. The server writes it, `render` reads it. */
import { z } from 'zod'

export const STATE_FILE = 'state.json'

export const stateFileSchema = z.object({
  version: z.literal(1),
  sources: z.record(
    z.string(),
    z.object({
      fingerprint: z.string(),
      data: z.array(z.unknown()).nullable(),
      at: z.iso.datetime({ offset: true }).nullable(),
      error: z.string().nullable(),
    }),
  ),
})
