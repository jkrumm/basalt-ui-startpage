import { expect, test } from 'bun:test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { firstLoad } from '../scripts/closure.ts'
import { deviceClass } from '../src/report-send.ts'

test('the first load is the page scripts and their static imports, not what loads on demand', async () => {
  const dist = await mkdtemp(join(tmpdir(), 'first-load-'))
  await Bun.write(join(dist, 'index.html'), '<script type="module" src="/assets/a.js"></script>')
  await Bun.write(join(dist, 'assets/a.js'), 'import{x}from"./b.js";import("./later.js")')
  await Bun.write(join(dist, 'assets/b.js'), 'export const x=1')
  await Bun.write(join(dist, 'assets/later.js'), 'export const y=2')
  expect((await firstLoad(dist)).files).toEqual(['assets/a.js', 'assets/b.js'])
})

test('the device class follows width and pointer', () => {
  expect(deviceClass(390, true)).toBe('phone')
  expect(deviceClass(820, true)).toBe('tablet')
  expect(deviceClass(820, false)).toBe('desk')
  expect(deviceClass(1800, true)).toBe('desk')
  expect(deviceClass(2560, false)).toBe('wide')
})
