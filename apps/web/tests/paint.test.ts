import { expect, test } from 'bun:test'

/** Runs `paint.ts` once against a fake root and one storage entry, and returns what it put there. */
async function painted(entry: string | null, run: string, hash = ''): Promise<string> {
  const root = { innerHTML: '', querySelector: () => null }
  let listens = false
  const keys: string[] = []
  const before = { document: globalThis.document, window: globalThis.window }
  Object.assign(globalThis, {
    document: {
      getElementById: () => root,
      querySelector: () => null,
      addEventListener: (type: string) => (listens ||= type === 'keydown'),
    },
    window: {
      location: { hash },
      localStorage: {
        getItem(key: string) {
          keys.push(key)
          return entry
        },
      },
    },
  })
  try {
    await import(`../src/paint.ts?${run}`)
  } finally {
    Object.assign(globalThis, before)
  }
  expect(keys).toEqual(['basalt:startpage:last'])
  // Typing is followed whatever was painted.
  expect(listens).toBe(true)
  return root.innerHTML
}

test('the stored markup is put in place', async () => {
  const entry = JSON.stringify({ v: 4, value: { markup: '<main>last</main>', page: 'home' } })
  expect(await painted(entry, 'good')).toBe('<main>last</main>')
})

test('nothing, another version or a broken entry leaves the page empty', async () => {
  expect(await painted(null, 'none')).toBe('')
  expect(await painted(JSON.stringify({ v: 1, value: { markup: 'x' } }), 'version')).toBe('')
  expect(await painted(JSON.stringify({ v: 4, value: { markup: 7 } }), 'type')).toBe('')
  expect(await painted('{"v":1,', 'broken')).toBe('')
})

test('an address that names another page than the stored one is not painted with it', async () => {
  const entry = JSON.stringify({ v: 4, value: { markup: '<main>home</main>', page: 'home' } })
  expect(await painted(entry, 'same', '#home')).toBe('<main>home</main>')
  expect(await painted(entry, 'other', '#work')).toBe('')
})
