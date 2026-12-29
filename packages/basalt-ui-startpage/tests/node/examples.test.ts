import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { parse } from 'yaml'
import { seedPage } from '../../src/core/index.ts'

const folder = join(import.meta.dir, '../../examples')
const read = async (name: string): Promise<unknown> =>
  parse(await Bun.file(join(folder, name)).text())

// The sample is the invented page, which passes its own check (tests/core/seed.test.ts).
test('the sample files are the invented page', async () => {
  const { dashboard, connections } = seedPage(new Date())
  expect(await read('dashboard.yaml')).toEqual(JSON.parse(JSON.stringify(dashboard)))
  expect(await read('connections.yaml')).toEqual(JSON.parse(JSON.stringify(connections)))
})
