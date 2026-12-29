import { createRegistry, widgets } from '../core/index.ts'
import { sources } from '../node/index.ts'

/** Every source and widget type a page may name. */
export const registry = createRegistry({ sources, widgets })
