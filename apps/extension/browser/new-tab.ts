/**
 * The acceptance of the extension in a real Chromium (`make browser`; Playwright's, as branded Chrome loads no unpacked
 * extension from a flag): set up against the built server, then a new tab paints the last page with the server stopped.
 * The browser's own permission prompt cannot be pressed, so the copy that is loaded has the hosts granted already.
 * The paint time is held to its bar only with `--bar` (`make paint`).
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cp, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, type BrowserContext, type Page } from 'playwright-core'
import { startServer, writeDashboard } from '../../server/tests/process.ts'
import { idleShare, judgePaint } from '../../web/browser/host.ts'
import manifest from '../manifest.json' with { type: 'json' }

const PAINT_MAX_MS = 100
const JUDGED = process.argv.includes('--bar')
const TOKEN = 'invented-token-'.repeat(3)

const root = await realpath(await mkdtemp(join(tmpdir(), 'startpage-extension-')))
const folder = join(root, 'unpacked')
await cp(resolve(import.meta.dir, '../dist/unpacked'), folder, { recursive: true })
const { optional_host_permissions: hosts, ...asked } = manifest
await Bun.write(
  join(folder, 'manifest.json'),
  JSON.stringify({ ...asked, host_permissions: hosts }),
)

// The id Chromium gives an unpacked extension: the hash of its folder, written with the letters a to p.
const id = createHash('sha256')
  .update(folder)
  .digest('hex')
  .slice(0, 32)
  .replaceAll(/./g, (digit) => String.fromCharCode(97 + Number.parseInt(digit, 16)))
const extension = `chrome-extension://${id}`

const upstream = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: () => Response.json({ jobs: [{ id: 'a', title: 'Sweep the yard', state: 'waiting' }] }),
})
// With a token, so the cookie of a sign-in has to reach the server from the extension's pages.
const server = await startServer({
  env: { STARTPAGE_ALLOWED_ORIGINS: extension, STARTPAGE_TOKEN: TOKEN },
})
const says = (page: Page, text: string) => page.getByText(text).first().waitFor({ timeout: 15_000 })

async function newTab(profile: BrowserContext): Promise<Page> {
  const page = await profile.newPage()
  page.on('console', (message) => {
    if (message.type() === 'error') console.log('page:', message.text())
  })
  await page.goto('chrome://newtab/')
  return page
}

// Opened right after the server: a launch that throws still stops the server in the finally.
let context: BrowserContext | undefined
try {
  context = await chromium.launchPersistentContext(join(root, 'profile'), {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`],
  })

  // What the first paint showed, kept by the page itself: text awaited afterwards could have arrived later.
  await context.addInitScript(`
  new PerformanceObserver((list, observer) => {
    if (!list.getEntries().some((entry) => entry.name === 'first-contentful-paint')) return
    observer.disconnect()
    window.painted = document.getElementById('root')?.textContent ?? ''
  }).observe({ type: 'paint', buffered: true })
`)

  await writeDashboard(server.folder, upstream.url.href, 'Work')
  // An icon too: it is a picture the page asks its server for, not a request of the client's.
  const dashboard = Bun.file(join(server.folder, 'dashboard.yaml'))
  await Bun.write(
    dashboard,
    `${await dashboard.text()}      - id: more
        span: 12
        widgets:
          - { id: nav, type: links, items: [{ label: Manual, link: 'https://example.com', icon: book }] }
`,
  )
  const origin = new URL(server.url).origin
  const signIn = await context.newPage()
  await signIn.goto(`${origin}/?token=${TOKEN}`)

  // Not set up yet: a new tab goes to the setup page.
  const setup = await newTab(context)
  setup.on('pageerror', (error) => console.log('page error:', error.message))
  await setup.waitForURL(`${extension}/setup.html`)
  // An address nobody answers is said as that, and the form stays.
  await setup.getByLabel('Server address').fill('http://127.0.0.1:1')
  await setup.getByRole('button', { name: 'Connect' }).click()
  await says(setup, 'No server answered at http://127.0.0.1:1.')
  const shot = process.env['SHOT_DIR']
  if (shot !== undefined) await setup.screenshot({ path: join(shot, 'extension-setup-error.png') })
  await setup.getByLabel('Server address').fill(origin)
  await setup.getByRole('button', { name: 'Connect' }).click()
  const icons: number[] = []
  setup.on('response', (response) => {
    if (response.url().startsWith(`${origin}/api/icons/`)) icons.push(response.status())
  })
  await setup.getByRole('button', { name: 'Save and open' }).waitFor()
  if (shot !== undefined) {
    await setup.waitForTimeout(600)
    await setup.screenshot({ path: join(shot, 'extension-setup-page.png') })
  }
  await setup.getByRole('button', { name: 'Save and open' }).click()
  await setup.waitForURL(`${extension}/newtab.html`)
  await says(setup, 'Sweep the yard')
  await says(setup, 'Live')
  await setup.waitForFunction(() => localStorage.getItem('basalt:startpage:last') !== null)
  if (shot !== undefined) await setup.screenshot({ path: join(shot, 'extension-live.png') })

  // Another server is named while this tab stays open: it must not put its page back into the store.
  const other = await context.newPage()
  await other.goto(`${extension}/setup.html`)
  const name = (address: string) =>
    other.evaluate((value) => {
      const key = 'basalt:startpage:server'
      localStorage.setItem(key, JSON.stringify({ v: 1, value: { server: value, page: '' } }))
      localStorage.removeItem('basalt:startpage:last')
    }, address)
  await name('http://127.0.0.1:2')
  await writeDashboard(server.folder, upstream.url.href, 'Chores')
  await says(setup, 'Chores')
  await setup.waitForTimeout(500)
  const kept = () => localStorage.getItem('basalt:startpage:last')
  assert.equal(await other.evaluate(kept), null, 'the old tab keeps nothing')
  await name(origin)
  await writeDashboard(server.folder, upstream.url.href, 'Work')
  await setup.waitForFunction(() => localStorage.getItem('basalt:startpage:last') !== null)
  await other.close()
  await setup.waitForTimeout(500)
  assert.deepEqual([...new Set(icons)], [200], 'the icons come from the server')
  await setup.close()

  await server.stop()
  // Twice, the first tab left open. The first starts the extension's process, which costs a bare page of one line the
  // same, so its time is said and not judged; the second is the page's own.
  const idleBefore = JUDGED ? await idleShare() : undefined
  const times: number[] = []
  let tab: Page | undefined
  for (let run = 1; run <= 2; run += 1) {
    tab = await newTab(context)
    await tab.waitForFunction(() => 'painted' in window)
    const painted = await tab.evaluate(() => (window as unknown as { painted: string }).painted)
    assert(painted.includes('Sweep the yard'), 'the last page is what paints first')
    times.push(
      await tab.evaluate(
        () => performance.getEntriesByName('first-contentful-paint')[0]!.startTime,
      ),
    )
    await says(tab, 'Updated')
  }
  const [cold, warm] = times.map(Math.round)
  await judgePaint({
    measured: `new tab, server stopped, first contentful paint: ${cold} ms starting the extension, ${warm} ms after`,
    what: 'the warm new tab',
    ms: warm!,
    judgedMs: PAINT_MAX_MS,
    before: idleBefore,
  })
  if (shot !== undefined) {
    await tab!.screenshot({ path: join(shot, 'extension-away.png') })
    await tab!.goto(`${extension}/setup.html`)
    await tab!.screenshot({ path: join(shot, 'extension-setup.png') })
  }
  console.log('passed')
} finally {
  await server.stop()
  await upstream.stop(true)
  await context?.close()
  await rm(root, { recursive: true, force: true })
}
