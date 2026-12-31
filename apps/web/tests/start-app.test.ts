import { expect, test } from 'bun:test'

/** Runs `paint.ts` once over a built page, and returns the scripts it added before and after a frame. */
async function started(
  run: string,
  { stored, visibility }: { stored: boolean; visibility: 'visible' | 'hidden' },
): Promise<{ before: string[]; after: string[] }> {
  const added: string[] = []
  const frames: (() => void)[] = []
  const timers: { run: () => void; ms: number }[] = []
  const names = ['document', 'window', 'requestAnimationFrame', 'setTimeout'] as const
  const real = Object.fromEntries(names.map((name) => [name, globalThis[name]]))
  Object.assign(globalThis, {
    document: {
      visibilityState: visibility,
      getElementById: () => ({ innerHTML: '', querySelector: () => null }),
      querySelector: () => ({ href: '/assets/app.js' }),
      addEventListener: () => {},
      createElement: () => ({}),
      body: { append: (script: { src: string }) => added.push(script.src) },
    },
    window: {
      location: { hash: '' },
      localStorage: {
        getItem: () =>
          stored ? JSON.stringify({ v: 4, value: { markup: '<main></main>' } }) : null,
      },
    },
    requestAnimationFrame: (frame: () => void) => frames.push(frame),
    setTimeout: (timer: () => void, ms = 0) => timers.push({ run: timer, ms }),
  })
  try {
    await import(`../src/paint.ts?${run}`)
    const before = [...added]
    for (const frame of frames) frame()
    for (const timer of timers.toSorted((a, b) => a.ms - b.ms)) timer.run()
    return { before, after: added }
  } finally {
    Object.assign(globalThis, real)
  }
}

test('a painted page is drawn before the app runs, and the app runs once', async () => {
  expect(await started('painted', { stored: true, visibility: 'visible' })).toEqual({
    before: [],
    after: ['/assets/app.js'],
  })
})

test('with nothing to show, or in a hidden tab, the app runs at once', async () => {
  const atOnce = { before: ['/assets/app.js'], after: ['/assets/app.js'] }
  expect(await started('empty', { stored: false, visibility: 'visible' })).toEqual(atOnce)
  expect(await started('unseen', { stored: true, visibility: 'hidden' })).toEqual(atOnce)
})
