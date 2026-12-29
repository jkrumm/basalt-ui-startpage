import type { ItemState } from '../../core/shapes.ts'

export type StateTone = 'good' | 'warn' | 'bad' | 'neutral'

/** A state is always said in a word; the tone only repeats it. */
export const STATE_WORD: Record<ItemState, string> = {
  ok: 'Up',
  warn: 'Warning',
  down: 'Down',
  paused: 'Paused',
  unknown: 'Unknown',
}

export const STATE_TONE: Record<ItemState, StateTone> = {
  ok: 'good',
  warn: 'warn',
  down: 'bad',
  paused: 'neutral',
  unknown: 'neutral',
}
