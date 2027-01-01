/**
 * The acceptance of the painting, in a real Chrome over the built files (`make browser`; it needs a
 * Chrome on the machine, so it is no step of `make check`). A local server serves `dist` with the
 * invented page and can answer late or be gone. It fails on the first thing that is not so. The paint
 * time is said on every run and held to its bar only with `--bar` (`make paint`): it is wall clock, so
 * it belongs to a quiet host, and the behaviour to check.yml on a change of what shapes it (`make browser`).
 */
import { seedPage, type Snapshot } from 'basalt-ui-startpage/core'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { CHROME, idleShare, judgePaint } from './host.ts'
import { until } from './until.ts'

const DIST = resolve(import.meta.dir, '../dist')
const JUDGED = process.argv.includes('--bar')
// A load takes most of a minute. Ten are for the time's statistic; without a bar three show the behaviour.
const RUNS = JUDGED ? 10 : 3
const DELAY_MS = 3_000
// Judged on the second fastest load, not the median: this is wall clock on a shared host, where load stretches some
// loads far past the page's own cost and never shortens one. The bar sits under the 100 ms goal to make up for it, and
// one lucky load does not pass the check.
const PAINT_MAX_MS = 90
const HOSTILE = '<img src=x onerror="window.pwned=1"><script>window.pwned=1</script>'

/** The invented page, with one hostile label and, later, other values in the same rows. */
function snapshotAt(change: number): Snapshot {
  const { snapshot } = seedPage(new Date())
  const queue = snapshot.sources['queue']
  assert(queue?.shape === 'stat' && queue.data !== null)
  return {
    ...snapshot,
    sources: {
      ...snapshot.sources,
      queue: {
        ...queue,
        data: queue.data.map((item, index) => ({
          ...item,
          label: index === 0 ? HOSTILE : item.label,
          // Three digits in every run: a number that gains a digit moves its own start, which is no shift of
          // the page, and the observer reports it only now and then.
          value: 100 + item.value + change,
        })),
      },
    },
  }
}

let delay = 0
let change = 0
const paints: unknown[] = []
/** While set, the client's own script is held back, so the page on the screen is the painted one alone. */
let held: Promise<void> | undefined

function serve(port: number) {
  return Bun.serve({
    port,
    idleTimeout: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url)
      await Bun.sleep(delay)
      if (pathname.startsWith('/assets/') && pathname.endsWith('.js')) await held
      if (pathname === '/api/snapshot') return Response.json(snapshotAt(change))
      if (pathname === '/api/events') {
        // Framed as the server does it: the retry delay, the events it holds, then comment beats.
        let beat: ReturnType<typeof setInterval> | undefined
        const stream = new ReadableStream({
          start(controller) {
            const { rev } = snapshotAt(change)
            controller.enqueue(
              `retry: 2000\n\nid: a-1\ndata: ${JSON.stringify({ type: 'page', rev })}\n\n`,
            )
            beat = setInterval(() => controller.enqueue(': heartbeat\n\n'), 5_000)
          },
          cancel() {
            clearInterval(beat)
          },
        })
        return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
      }
      if (pathname === '/api/paint') {
        paints.push(await request.json())
        return new Response(null, { status: 204 })
      }
      const file = Bun.file(join(DIST, pathname === '/' ? 'index.html' : pathname))
      return (await file.exists())
        ? new Response(file, { headers: { 'cache-control': 'no-cache' } })
        : new Response('not found', { status: 404 })
    },
  })
}

/** Runs before the page's own scripts. The server answers late, so the first paint is the stored page. */
const PROBE = `
  window.boxes = () => [...document.querySelectorAll('#root :is(main, header, h1, section, h2, ul, li)')]
    .map((el) => { const r = el.getBoundingClientRect(); return [el.tagName, r.x, r.y, r.width, r.height].join(' ') })
  window.shifts = []
  new PerformanceObserver((list) => { for (const e of list.getEntries()) window.shifts.push(
    ...(e.sources ?? []).map((s) => (s.node?.parentElement?.outerHTML ?? '') + ' ' + JSON.stringify([s.previousRect.x, s.currentRect.x, s.previousRect.y, s.currentRect.y]))) })
    .observe({ type: 'layout-shift', buffered: true })
  // What a person sees first: measured after the first paint, not when parsing ends.
  new PerformanceObserver((list, observer) => {
    if (!list.getEntries().some((e) => e.name === 'first-contentful-paint')) return
    observer.disconnect()
    window.painted = { boxes: window.boxes(), text: document.getElementById('root')?.textContent ?? '' }
  }).observe({ type: 'paint', buffered: true })
`

/** Only the rows that differ, so a failure says which box moved. */
function same(actual: string[], expected: string[], message: string): void {
  const moved = expected.flatMap((box, index) =>
    actual[index] === box ? [] : [`${index}: ${box} -> ${actual[index]}`],
  )
  assert.deepEqual([moved.slice(0, 6), actual.length], [[], expected.length], message)
}

// Null-safe: a page that never took its root says so in the until() message instead of a bare TypeError.
const text = '(document.getElementById("root")?.textContent ?? "")'
const isLive = `${text}.includes("Live")`

let server = serve(0)
const url = server.url.href
try {
  // Made inside the try: a launch that throws still reaches the finally, which stops the listener above.
  await using view = new Bun.WebView({
    // Without this Chrome keeps each load's page, renderer process and all, for a way back that no load here takes: ten
    // loads then hold ten pages, and the step goes past its memory budget.
    backend: { ...CHROME, argv: [...CHROME.argv, '--disable-back-forward-cache'] },
    width: 1800,
    height: 1200,
    console: (type, ...args) =>
      type === 'error' || type === 'warn' ? console.log('page:', ...args) : undefined,
  })
  await view.navigate('about:blank')
  await view.cdp('Page.enable')
  await view.cdp('Page.addScriptToEvaluateOnNewDocument', { source: PROBE })

  // The first visit: it fills the store and installs the worker.
  await view.navigate(url)
  await until(view, isLive)
  await view.evaluate('navigator.serviceWorker.ready.then(() => true)')
  await until(view, 'localStorage.getItem("basalt:startpage:last") !== null')
  await until(view, 'navigator.serviceWorker.controller !== null')

  const stored = await view.evaluate<string>(
    'JSON.parse(localStorage.getItem("basalt:startpage:last")).value.markup',
  )
  assert(stored.includes('&lt;img src=x'), 'the hostile label is stored as text')
  // The only pictures are the feed's and the brand marks, and those come from the page's own server.
  const pictures = stored.match(/<img\b[^>]*>/g) ?? []
  assert(
    pictures.every((tag) => / src="\/api\/(images|icons)\//.test(tag)) &&
      !stored.includes('<script'),
    'no element from a label',
  )

  delay = DELAY_MS
  const idleBefore = JUDGED ? await idleShare() : undefined
  const times: number[] = []
  for (let run = 1; run <= RUNS; run += 1) {
    change = run
    await view.navigate('about:blank')
    await view.navigate(url)
    await until(
      view,
      'window.painted !== undefined && performance.getEntriesByName("first-contentful-paint").length > 0',
    )
    const paint = await view.evaluate<{
      fcp: number
      boxes: string[]
      text: string
      now: string[]
    }>(
      // The faces arrive with the first layout; shifts are counted from here, the swap to live.
      '(window.shifts.length = 0, { fcp: performance.getEntriesByName("first-contentful-paint")[0].startTime, ...window.painted, now: window.boxes() })',
    )
    times.push(paint.fcp)
    assert(paint.text.includes(HOSTILE), 'the last page is there before anything answers')
    assert(!paint.text.includes('Live'), 'and it does not claim to be live')
    same(paint.now, paint.boxes, 'React takes over without moving a box')
    await until(view, isLive)
    same(await view.evaluate('window.boxes()'), paint.boxes, 'live moves no box')
    // The observer reports after the frame: read at once, a shift of the last frame is missed.
    await Bun.sleep(200)
    assert.deepEqual(await view.evaluate('window.shifts'), [], 'no layout shift')
  }
  assert.equal(await view.evaluate('window.pwned ?? null'), null)
  assert.equal(
    await view.evaluate(
      'document.querySelectorAll(\'#root img:not([src^="/api/images/"], [src^="/api/icons/"]), #root script\').length',
    ),
    0,
  )

  const sorted = times.toSorted((a, b) => a - b)
  const median = (sorted[Math.floor((RUNS - 1) / 2)]! + sorted[Math.ceil((RUNS - 1) / 2)]!) / 2
  const judged = sorted[1]!
  await judgePaint({
    measured: `first contentful paint, ms: ${sorted.map(Math.round).join(' ')}; median ${median.toFixed(0)}, judged ${judged.toFixed(0)}`,
    what: 'the second fastest load',
    ms: judged,
    judgedMs: PAINT_MAX_MS,
    before: idleBefore,
  })
  assert(paints.length > 0, 'the paint time was reported')
  console.log('paint report:', JSON.stringify(paints[0]))

  // Typed into the painted page before the client is there: it has the focus, and nothing typed is lost.
  delay = 0
  let release = () => {}
  held = new Promise((resolve) => (release = resolve))
  await view.navigate('about:blank')
  await view.cdp('Network.enable')
  await view.cdp('Network.setBypassServiceWorker', { bypass: true })
  const loaded = view.navigate(url)
  const field = 'document.querySelector("[data-search]")'
  await until(view, `document.activeElement !== null && document.activeElement === ${field}`)
  await view.type('ald')
  await view.evaluate(`(window.painted_field = ${field}, true)`)
  release()
  held = undefined
  await loaded
  await until(view, `${field} !== window.painted_field && ${isLive}`)
  assert.deepEqual(
    await view.evaluate(`[${field}.value, document.activeElement === ${field}]`),
    ['ald', true],
    'what was typed before the client was live stays, with the focus',
  )
  await view.cdp('Network.setBypassServiceWorker', { bypass: false })
  console.log('typing: the painted field takes it, and the live one keeps it')

  // A hidden tab confirms nothing; shown again it is live only once the server has answered.
  const visibility = (state: string) =>
    view.evaluate(
      `(Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => '${state}' }), document.dispatchEvent(new Event('visibilitychange')), true)`,
    )
  await visibility('hidden')
  await until(view, `${text}.includes("Updated")`)
  await visibility('visible')
  await until(view, isLive)

  // The server is gone: a reload shows the page and its age, and it comes back by itself.
  delay = 0
  const { port } = server
  await server.stop(true)
  await view.navigate('about:blank')
  await view.navigate(url)
  await until(view, `${text}.includes("Updated")`)
  assert(await view.evaluate(`${text}.includes("Alder")`), 'the page stays')
  const shot = process.env['SHOT_DIR']
  if (shot !== undefined) await Bun.write(join(shot, 'away.png'), await view.screenshot())

  server = serve(port!)
  await until(view, isLive, 60_000)
  if (shot !== undefined) {
    await Bun.write(join(shot, 'live.png'), await view.screenshot())
    // A phone, in each of the system's schemes.
    await view.cdp('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    })
    for (const scheme of ['light', 'dark']) {
      await view.cdp('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-color-scheme', value: scheme }],
      })
      await view.navigate(url)
      await until(view, isLive)
      await Bun.write(join(shot, `phone-${scheme}.png`), await view.screenshot())
    }
  }
  console.log('passed')
} finally {
  await server.stop(true)
}
