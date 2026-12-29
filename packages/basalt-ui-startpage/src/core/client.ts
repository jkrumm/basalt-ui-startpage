import { z } from 'zod'

export const DEVICE_CLASSES = ['phone', 'tablet', 'desk', 'wide'] as const

/** The body of `POST /api/paint`, which the client sends once per page open (docs/concept.md, The server). */
export const paintSchema = z.object({
  /** From the start of the navigation to the first content. */
  ms: z.number().nonnegative().max(600_000),
  device: z.enum(DEVICE_CLASSES),
})
export type Paint = z.infer<typeof paintSchema>
export type DeviceClass = Paint['device']
