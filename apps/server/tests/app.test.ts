import { createHealth } from 'basalt-server/lifecycle'
import { expect, test } from 'bun:test'
import { createApp } from '../src/http/app.ts'
import { fakeTime, testPage } from './fakes.ts'

test('/health names the commit and answers 503 while draining', async () => {
  const health = createHealth('abc')
  const app = createApp({
    health,
    page: testPage([], fakeTime()),
    access: { token: undefined, allowedHosts: [], allowedOrigins: [] },
    recordPaint: () => {},
    client: [],
  })
  const call = () => app.handle(new Request('http://localhost/health'))

  const ok = await call()
  expect([ok.status, await ok.json()]).toEqual([200, { status: 'ok', version: 'abc', reasons: [] }])
  health.drain()
  expect((await call()).status).toBe(503)
})
