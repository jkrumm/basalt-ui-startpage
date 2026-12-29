import { afterAll, expect, test } from 'bun:test'
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { STATE_FILE } from 'basalt-ui-startpage/node'
import { createStateStore } from '../src/state.ts'
import { fakeSource, fakeTime, items, pageOf, START, testPage } from './fakes.ts'

const folders: string[] = []
afterAll(() => Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true }))))

async function newFolder() {
  const folder = await mkdtemp(join(tmpdir(), 'startpage-'))
  folders.push(folder)
  return folder
}

test('after a restart the first answer holds the old data with its real age', async () => {
  const folder = await newFolder()
  const time = fakeTime()
  const reports: string[] = []
  const store = () =>
    createStateStore({
      folder,
      schedule: time.schedule,
      report: (message) => reports.push(message),
    })

  const first = store()
  const before = testPage([fakeSource('fake', () => Promise.resolve(items('old')))], time, {
    restored: await first.load(),
    save: first.save,
  })
  before.load(pageOf({ jobs: { type: 'fake' } }))
  before.start()
  await time.pass(0)
  before.stop()
  await first.flush()
  expect(await readdir(folder)).toEqual([STATE_FILE])
  expect((await stat(join(folder, STATE_FILE))).mode & 0o777).toBe(0o600)

  await time.pass(3_600_000)
  const second = store()
  const never = fakeSource('fake', () => new Promise(() => {}))
  const after = testPage([never], time, { restored: await second.load(), save: second.save })
  after.load(pageOf({ jobs: { type: 'fake' } }))
  after.start()
  expect(after.snapshot().sources['jobs']).toMatchObject({
    state: 'stale',
    data: items('old'),
    at: START,
  })
  after.stop()
  expect(reports).toEqual([])
})

test('a broken state file starts empty and says so', async () => {
  const folder = await newFolder()
  await writeFile(join(folder, STATE_FILE), '{"version":1,"sou')
  const reports: string[] = []
  const store = createStateStore({
    folder,
    schedule: fakeTime().schedule,
    report: (message) => reports.push(message),
  })
  expect((await store.load()).size).toBe(0)
  expect(reports).toHaveLength(1)
})
