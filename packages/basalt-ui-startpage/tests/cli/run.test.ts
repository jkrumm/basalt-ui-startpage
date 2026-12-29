import { afterAll, describe, expect, test } from 'bun:test'
import { folder, removeFolders, startpage } from './bin.ts'

afterAll(removeFolders)

const VERBS = ['schema', 'list', 'show', 'check', 'apply', 'history', 'undo']

test('help on stdout, under 2 KB for each verb', async () => {
  for (const args of [['--help'], ...VERBS.map((verb) => [verb, '--help'])]) {
    const { code, stdout, stderr } = await startpage(args)
    expect([code, stderr]).toEqual([0, ''])
    expect(stdout).toStartWith('usage: startpage')
    expect(Buffer.byteLength(stdout)).toBeLessThan(2048)
  }
  expect((await startpage(['--version'])).stdout).toBe('0.0.0\n')
})

test('wrong usage is exit 2 with a JSON error on stderr and nothing on stdout', async () => {
  const wrong = [
    ['nope'],
    ['check', '--nope'],
    ['check', 'extra'],
    ['list', 'gadgets'],
    ['schema', '--format', 'xml'],
    ['schema', '--live'],
    ['show', '--url', 'file:///etc/hosts'],
  ]
  for (const args of wrong) {
    const { code, stdout, stderr } = await startpage(args)
    expect([code, stdout]).toEqual([2, ''])
    const { error } = JSON.parse(stderr) as { error: { kind: string; fix: string } }
    expect(error.kind).toBe('usage')
    expect((await startpage(error.fix.split(' ').slice(1))).code).toBe(0)
  }
})

describe('every verb answers --format json with one JSON document', () => {
  // apply and undo need something to change: apply.test.ts has them.
  test.each(['schema', 'list', 'show', 'check', 'history'])('%s', async (verb) => {
    const env = { STARTPAGE_DIR: await folder(), PORT: '1' }
    const { stdout, stderr } = await startpage([verb, '--format', 'json'], env)
    expect(stderr).toBe('')
    expect(JSON.parse(stdout)).toBeObject()
  })
})
