import { describe, expect, test } from 'bun:test'
import { seedPage } from '../../src/core/index.ts'
import { createIcons } from '../../src/node/index.ts'

/** Every `icon` named anywhere in the sample. */
function seedIcons(): string[] {
  const names = new Set<string>()
  JSON.stringify(seedPage(new Date(0)), (key, value: unknown) => {
    if (key === 'icon' && typeof value === 'string') names.add(value)
    return value
  })
  return [...names]
}

describe('the icon sets', () => {
  const icon = createIcons()

  test('have a picture for every icon the sample names, never the letter', async () => {
    const names = seedIcons()
    expect(names.length).toBeGreaterThan(20)
    for (const name of names) {
      const svg = await icon(name)
      expect(svg, name).toContain('<svg')
      expect(svg, name).not.toContain('<text')
    }
  })

  test('answer a product mark they do not have with the first letter of its slug', async () => {
    expect(await icon('si-nothing-here')).toContain('>N</text>')
  })
})
