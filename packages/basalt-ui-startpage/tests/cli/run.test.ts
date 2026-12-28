import { expect, test } from 'bun:test'
import { run } from '../../src/cli/run.ts'

test('help on stdout, an unknown verb as a JSON error on stderr', () => {
  expect(run(['--help']).stdout).toStartWith('usage: startpage')
  expect(run(['--version']).stdout).toBe('0.0.0\n')

  const unknown = run(['nope'])
  expect([unknown.code, unknown.stdout]).toEqual([2, ''])
  expect(JSON.parse(unknown.stderr)).toEqual({
    error: { kind: 'usage', message: 'unknown verb: nope', fix: 'startpage --help' },
  })
})
