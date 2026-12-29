import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { configJsonSchemaText } from '../../src/node/json-schema.ts'

test('schema/startpage.schema.json is what the zod schemas say', async () => {
  const committed = await Bun.file(
    join(import.meta.dir, '../../schema/startpage.schema.json'),
  ).text()
  // Stale: run `bun run --cwd packages/basalt-ui-startpage schema` and commit the file.
  expect(committed).toBe(configJsonSchemaText())
})
