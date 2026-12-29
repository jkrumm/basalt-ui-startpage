/** The source types of a server. A new type adds its line here. */
import type { SourceDefinition } from '../../core/index.ts'
import { fileSource } from './file.ts'
import { httpSource } from './http.ts'

export const sources: readonly SourceDefinition[] = [httpSource, fileSource]
