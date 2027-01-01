/**
 * The parts a new tab is opened for, on the built server in a real Chrome (`make browser`): search by keyboard, icons
 * and feed pictures, and no request of the page that leaves the server.
 */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { startServer } from '../../server/tests/process.ts'
import { CHROME } from './host.ts'
import { until } from './until.ts'

// A public address that resolves nowhere: the browser must never be the one to ask it.
const PICTURE = 'https://pictures.invalid/entry.png'

const upstream = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: () =>
    Response.json({
      entries: [{ id: 'a', title: 'A quiet release', from: 'Field notes', image: PICTURE }],
    }),
})

const server = await startServer()
await writeFile(
  join(server.folder, 'connections.yaml'),
  `apiVersion: startpage/v1
connections:
  news: { type: http, url: ${upstream.url.href} }
`,
)
await writeFile(
  join(server.folder, 'dashboard.yaml'),
  `apiVersion: startpage/v1
sources:
  news: { type: http, use: news, shape: list, map: 'entries[].{id: id, label: title, detail: from, image: image}' }
pages:
  - id: home
    sections:
      - id: top
        span: 12
        widgets:
          - { id: search, type: search, bangs: { docs: 'https://docs.example.com/?q={query}' } }
          - { id: clock, type: clock, zones: [{ label: Tokyo, zone: Asia/Tokyo }] }
      - id: links
        title: Links
        span: 6
        widgets:
          - id: links
            type: links
            items:
              - { label: Photos, link: 'https://photos.example.com', icon: image }
              - { label: Unknown, link: 'https://unknown.example.com', icon: no-such-icon }
      - id: news
        title: News
        span: 6
        widgets: [{ id: news, type: feed, source: news, images: true }]
`,
)

// Null-safe: a page that never took its root says so in the until() message instead of a bare TypeError.
const text = '(document.getElementById("root")?.textContent ?? "")'
try {
  await using view = new Bun.WebView({ backend: CHROME, width: 1200, height: 900 })
  await view.navigate('about:blank')
  const asked: string[] = []
  view.addEventListener('Network.requestWillBeSent', (event) => {
    asked.push((event as MessageEvent<{ request: { url: string } }>).data.request.url)
  })
  await view.cdp('Network.enable')
  await view.navigate(server.url)
  await until(view, `${text}.includes("A quiet release") && ${text}.includes("Photos")`)

  // A desk has a fine pointer: the field has the focus, and `/` or any letter outside a field comes back to it.
  const focused = 'document.activeElement?.getAttribute("role") === "combobox"'
  await until(view, focused)
  await view.evaluate('document.activeElement.blur()')
  await view.press('/')
  assert(await view.evaluate(focused), '/ brings the focus to the search')
  await view.evaluate('document.activeElement.blur()')
  // A letter typed without a click or a focus of its own stands in the field.
  await view.press('p')
  await view.type('ho')
  assert.equal(await view.evaluate('document.activeElement.value'), 'pho')
  await until(view, `document.querySelectorAll("[role=option]").length === 2`)
  const shot = process.env['SHOT_DIR']
  if (shot !== undefined) await Bun.write(join(shot, 'search.png'), await view.screenshot())

  // Both icons answer, the unknown one with a letter, and so does the picture's own route.
  await until(view, 'performance.getEntriesByName(location.origin + "/api/icons/image").length > 0')
  assert.equal(
    await view.evaluate('fetch("/api/icons/no-such-icon").then((answer) => answer.status)'),
    200,
  )
  const origin = new URL(server.url).origin
  assert(
    asked.some((url) => url.includes('/api/images/news?item=a')),
    'the picture was asked for',
  )
  assert.deepEqual(
    asked.filter((url) => url.startsWith('http') && new URL(url).origin !== origin),
    [],
    'no request leaves the server',
  )

  // Enter opens the first match: the browser asks for its address.
  await view.press('Enter')
  for (
    let tries = 0;
    !asked.some((url) => url.startsWith('https://photos.example.com'));
    tries += 1
  ) {
    assert(tries < 100, 'Enter never opened the first match')
    await Bun.sleep(50)
  }

  // A phone would open its keyboard: nothing takes the focus.
  await view.navigate('about:blank')
  await view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  })
  await view.cdp('Emulation.setTouchEmulationEnabled', { enabled: true })
  await view.navigate(server.url)
  await until(view, `${text}.includes("A quiet release")`)
  assert.equal(await view.evaluate('matchMedia("(pointer: coarse)").matches'), true)
  assert.equal(
    await view.evaluate('document.activeElement === document.body'),
    true,
    'no focus on a phone',
  )
  console.log(`start widgets: keyboard works, ${asked.length} requests, none to a third party`)
} finally {
  await server.stop()
  await upstream.stop(true)
}
