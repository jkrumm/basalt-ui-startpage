import { join } from 'node:path'
import { configJsonSchemaText } from '../src/node/json-schema.ts'

await Bun.write(join(import.meta.dir, '../schema/startpage.schema.json'), configJsonSchemaText())
