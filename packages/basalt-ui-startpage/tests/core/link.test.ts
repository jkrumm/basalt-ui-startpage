import { expect, test } from 'bun:test'
import { isWebLink } from '../../src/core/index.ts'

test('only http and https are links', () => {
  expect(isWebLink('https://example.com/a')).toBe(true)
  expect(isWebLink('HTTP://example.com')).toBe(true)
  for (const value of [
    'javascript:alert(1)',
    'file:///etc/passwd',
    '//example.com',
    'http://',
    '',
  ]) {
    expect(isWebLink(value)).toBe(false)
  }
})
