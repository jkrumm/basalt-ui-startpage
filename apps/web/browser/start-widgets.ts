/**
 * The parts a new tab is opened for, on the built server in a real Chrome (`make browser`): search by keyboard, icons
 * and feed pictures, and no request of the page that leaves the server.
 */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { startServer } from '../../server/tests/process.ts'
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

const text = 'document.getElementById("root").textContent'
await using view = new Bun.WebView({ backend: 'chrome', width: 1200, height: 900 })
try {
  await view.navigate('about:blank')
  const asked: string[] = []
  view.addEventListener('Network.requestWillBeSent', (event) => {
    asked.push((event as MessageEvent<{ request: { url: string } }>).data.request.url)
  })
  await view.cdp('Network.enable')
  await view.navigate(server.url)
  await until(view, `${text}.includes("A quiet release") && ${text}.includes("Photos")`)

  assert.equal(
    await view.evaluate('document.activeElement === document.body'),
    true,
    'nothing takes the focus by itself',
  )
  // `/` is bound a moment after the first paint.
  const focused = 'document.activeElement?.getAttribute("role") === "combobox"'
  for (let tries = 0; !(await view.evaluate<boolean>(focused)); tries += 1) {
    assert(tries < 50, '/ never brought the focus to the search')
    await view.press('/')
    await Bun.sleep(100)
  }
  await view.type('pho')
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
  console.log(`start widgets: keyboard works, ${asked.length} requests, none to a third party`)
} finally {
  await server.stop()
  await upstream.stop(true)
}
