import { expect, test } from 'bun:test'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { configFolder } from '../../src/node/index.ts'

test('STARTPAGE_DIR wins, empty counts as unset', () => {
  const fallback = join(homedir(), '.config', 'basalt-startpage')
  expect(configFolder({ STARTPAGE_DIR: '/srv/page' })).toBe('/srv/page')
  expect(configFolder({ STARTPAGE_DIR: '' })).toBe(fallback)
  expect(configFolder({})).toBe(fallback)
})
