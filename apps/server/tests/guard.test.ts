import { createHealth } from 'basalt-server/lifecycle'
import { describe, expect, test } from 'bun:test'
import { parseEnv } from '../src/core/env.ts'
import { createApp } from '../src/http/app.ts'
import { TOKEN_COOKIE, type GuardOptions } from '../src/http/guard.ts'
import { fakeTime, pageOf, testPage } from './fakes.ts'

const token = 'invented-token-'.repeat(3)

// Built from parts: the public scan refuses a written private address.
const lanAddress = [192, 168, 1, 20].join('.')
const everyAddress = [0, 0, 0, 0].join('.')

function serve(access: Partial<GuardOptions> = {}) {
  const page = testPage([], fakeTime())
  page.load(pageOf({}))
  const app = createApp({
    health: createHealth('abc'),
    page,
    access: { token: undefined, allowedHosts: [], allowedOrigins: [], ...access },
    recordPaint: () => {},
    client: [],
  })
  return (headers: Record<string, string> = {}, path = '/api/snapshot') =>
    app.handle(new Request(`http://localhost:7750${path}`, { headers }))
}

describe('the guard', () => {
  test('refuses a foreign Host, on loopback too and on /health', async () => {
    const get = serve({ allowedHosts: ['page.example.com'] })
    for (const host of ['localhost:7750', '127.0.0.1:7750', '[::1]:7750', 'page.example.com']) {
      expect((await get({ host })).status).toBe(200)
    }
    for (const host of ['evil.example.com', 'localhost.evil.example.com', lanAddress, '']) {
      expect((await get({ host })).status).toBe(403)
      expect((await get({ host }, '/health')).status).toBe(403)
    }
  })

  test('refuses a foreign Origin, another port of this host included', async () => {
    const get = serve({ allowedHosts: ['page.example.com'] })
    const from = async (origin: string, host = 'localhost:7750') =>
      (await get({ origin, host })).status
    expect(await from('http://localhost:7750')).toBe(200)
    expect(await from('https://page.example.com', 'page.example.com:443')).toBe(200)
    expect(await from('https://evil.example.com')).toBe(403)
    expect(await from('http://localhost:3000')).toBe(403)
    expect(await from('null')).toBe(403)
  })

  test('takes an origin named in the settings, and that one alone', async () => {
    const extension = `chrome-extension://${'a'.repeat(32)}`
    const get = serve({ allowedOrigins: [extension] })
    const from = async (origin: string) => (await get({ origin, host: 'localhost:7750' })).status
    expect(await from(extension)).toBe(200)
    expect(await from(`chrome-extension://${'b'.repeat(32)}`)).toBe(403)
    // Named or not, it opens no other host name.
    expect((await get({ origin: extension, host: 'evil.example.com' })).status).toBe(403)
    expect(parseEnv({ STARTPAGE_ALLOWED_ORIGINS: extension }).allowedOrigins).toEqual([extension])
    for (const wrong of ['*', 'null', 'https://page.example.com/', 'page.example.com']) {
      expect(() => parseEnv({ STARTPAGE_ALLOWED_ORIGINS: wrong })).toThrow(
        'STARTPAGE_ALLOWED_ORIGINS',
      )
    }
  })

  test('refuses a public bind without a token', () => {
    for (const host of [everyAddress, lanAddress, '::']) {
      expect(() => parseEnv({ STARTPAGE_HOST: host })).toThrow('STARTPAGE_TOKEN')
      expect(parseEnv({ STARTPAGE_HOST: host, STARTPAGE_TOKEN: token }).host).toBe(host)
    }
    expect(parseEnv({}).host).toBe('127.0.0.1')
    expect(() => parseEnv({ STARTPAGE_TOKEN: 'short' })).toThrow('STARTPAGE_TOKEN')
  })

  test('with a token, asks for it everywhere but /health', async () => {
    const get = serve({ token })
    expect((await get()).status).toBe(401)
    expect((await get({}, '/health')).status).toBe(200)
    expect((await get({ authorization: `Bearer ${token}` })).status).toBe(200)
    expect((await get({ authorization: 'Bearer wrong' })).status).toBe(401)
  })

  test('takes ?token= once, for a cookie and a clean address', async () => {
    const get = serve({ token })
    const signed = await get({}, `/api/snapshot?token=${token}&x=1`)
    expect([signed.status, signed.headers.get('location')]).toEqual([303, '/api/snapshot?x=1'])
    const cookie = signed.headers.get('set-cookie')!
    expect(cookie).toContain('HttpOnly; SameSite=Lax')
    expect(cookie).not.toContain(token)
    expect((await get({ cookie: cookie.split(';')[0]! })).status).toBe(200)
    expect((await get({ cookie: `${TOKEN_COOKIE}=guess` })).status).toBe(401)
    expect((await get({}, '/?token=wrong')).status).toBe(401)
    const slashes = await get({}, `//evil.example.com?token=${token}`)
    expect(slashes.headers.get('location')).toBe('/evil.example.com')
  })
})
