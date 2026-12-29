import { expect, test } from 'bun:test'
import manifest from '../manifest.json' with { type: 'json' }

test('asks for no permission but the host of the server, and only on request', () => {
  const asked = Object.keys(manifest).filter((key) => key.includes('permission'))
  expect(asked).toEqual(['optional_host_permissions'])
  expect(manifest.chrome_url_overrides).toEqual({ newtab: 'newtab.html' })
})
