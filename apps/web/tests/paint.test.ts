import { expect, test } from 'bun:test'

/** Runs `paint.ts` once against a fake root and one storage entry, and returns what it put there. */
async function painted(entry: string | null, run: string): Promise<string> {
  const root = { innerHTML: '' }
  const keys: string[] = []
  const before = { document: globalThis.document, window: globalThis.window }
  Object.assign(globalThis, {
    document: { getElementById: () => root },
    window: {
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
  return root.innerHTML
}

test('the stored markup is put in place', async () => {
  const entry = JSON.stringify({ v: 1, value: { markup: '<main>last</main>' } })
  expect(await painted(entry, 'good')).toBe('<main>last</main>')
})

test('nothing, another version or a broken entry leaves the page empty', async () => {
  expect(await painted(null, 'none')).toBe('')
  expect(await painted(JSON.stringify({ v: 2, value: { markup: 'x' } }), 'version')).toBe('')
  expect(await painted(JSON.stringify({ v: 1, value: { markup: 7 } }), 'type')).toBe('')
  expect(await painted('{"v":1,', 'broken')).toBe('')
})
