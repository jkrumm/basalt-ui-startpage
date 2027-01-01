/**
 * No card of the invented page keeps an empty floor (docs/concept.md, The first screen): at each width, what is lowest
 * in a card ends within 24 px of the card's end. And the first screen of a laptop holds search, links, weather, mail,
 * the feeds and the markets without scrolling. Part of `make browser`, over the built files.
 */
import { seedPage } from 'basalt-ui-startpage/core'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { CHROME } from './host.ts'
import { until } from './until.ts'

const DIST = resolve(import.meta.dir, '../dist')
const FLOOR_MAX = 24
const SCREENS = [
  [1200, 860],
  [1512, 860],
  [1800, 1200],
] as const
/**
 * What is there only once each chunk that arrives after the first load has: weather, markets, the services' tabs, the
 * line under the uptime strips (40 px of floor while empty) and the small charts. A card measured before is not the card.
 */
const SETTLED = [
  '[data-shot=hours]',
  '[data-startpage=markets] svg',
  '[data-startpage=figures] [data-startpage=line] svg',
  'fieldset[aria-label=Services]',
  '[data-startpage=day]:not(:empty)',
]
/** What the first screen holds, by the name of its section. */
const FIRST = ['Links', 'Weather', 'Markets', 'Mail', 'Videos', 'Field notes', 'Reading room']

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url)
    if (pathname === '/api/snapshot') return Response.json(seedPage(new Date()).snapshot)
    if (pathname.startsWith('/api/')) return new Response(null, { status: 404 })
    const file = Bun.file(join(DIST, pathname === '/' ? 'index.html' : pathname))
    return (await file.exists()) ? new Response(file) : new Response('not found', { status: 404 })
  },
})

/** Per card its title and the room under its lowest word, row, meter or picture. */
const FLOORS = `[...document.querySelectorAll('#root [data-slot=card]')].map((card) => {
  const box = card.getBoundingClientRect()
  let low = box.top
  for (const node of card.querySelectorAll('*')) {
    const r = node.getBoundingClientRect()
    const shown = node.matches('img,svg,input,button,li,td,p') ||
      [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim() !== '')
    if (shown && r.height > 0 && r.bottom <= box.bottom + 1) low = Math.max(low, r.bottom)
  }
  return [card.querySelector('h3')?.textContent ?? '', Math.round(box.bottom - low)]
})`

try {
  await using view = new Bun.WebView({ backend: CHROME, width: 1800, height: 1200 })
  // A view takes protocol calls once it has a page.
  await view.navigate('about:blank')
  for (const [width, height] of SCREENS) {
    await view.cdp('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await view.navigate(server.url.href)
    for (const part of SETTLED) {
      await until(view, `document.querySelector('${part}') !== null`)
    }
    const floors = await view.evaluate<[string, number][]>(FLOORS)
    assert(floors.length > 10, 'the cards are there')
    assert.deepEqual(
      floors.filter(([, floor]) => floor > FLOOR_MAX),
      [],
      `at ${width} px no card keeps more than ${FLOOR_MAX} px of floor`,
    )
    const cut = await view.evaluate<string[]>(
      `${JSON.stringify(FIRST)}.filter((name) => {
        const section = document.querySelector('#root section[aria-label="' + name + '"]')
        return section === null || section.getBoundingClientRect().bottom > innerHeight
      })`,
    )
    assert.deepEqual(cut, [], `at ${width}x${height} the first screen holds these sections`)
    // A card no neighbour makes taller keeps its height too: each on its own row's top.
    await view.evaluate(
      `document.querySelectorAll('#root section[aria-label]').forEach((s) => { s.style.alignSelf = 'start' })`,
    )
    await Bun.sleep(200)
    assert.deepEqual(
      (await view.evaluate<[string, number][]>(FLOORS)).filter(([, floor]) => floor > FLOOR_MAX),
      [],
      `at ${width} px no card on its own keeps more than ${FLOOR_MAX} px of floor`,
    )
    console.log(
      `${width}x${height}: ${floors.length} cards end at their content, the first screen is whole`,
    )
  }
} finally {
  await server.stop(true)
}
