import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterEach, describe, expect, test } from 'bun:test'
import { suggest } from '../../src/react/index.ts'

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register()
// After the DOM is there: the library looks for one when it loads.
const { act, cleanup, fireEvent, render, screen } = await import('@testing-library/react')
const { SearchWidget } = await import('../../src/react/index.ts')

const ENGINE = 'https://search.example.com/?q={query}'
const BANGS = { docs: 'https://docs.example.com/search?q={query}' }
const ENTRIES = [
  { label: 'Photos', link: 'https://photos.example.com', icon: 'image', group: 'Media' },
  { label: 'Git', link: 'https://git.example.com', group: 'Work' },
  { label: 'My Photo Book', link: 'https://book.example.com' },
]

afterEach(cleanup)

function open(entries = ENTRIES) {
  const opened: string[] = []
  render(
    <SearchWidget
      entries={entries}
      engine={ENGINE}
      bangs={BANGS}
      open={(link) => opened.push(link)}
    />,
  )
  const field = screen.getByRole<HTMLInputElement>('combobox', { name: 'Search' })
  return {
    field,
    opened,
    type: (value: string) => fireEvent.change(field, { target: { value } }),
    press: (key: string, more: KeyboardEventInit = {}) =>
      fireEvent.keyDown(field, { key, ...more }),
    rows: () => screen.queryAllByRole('option').map((row) => row.textContent),
    chosen: () => screen.queryByRole('option', { selected: true })?.textContent,
  }
}

describe('what a text leads to', () => {
  const settings = { engine: ENGINE, bangs: BANGS }

  test('apps and links of the page first, a name that starts with it before a word, then the web', () => {
    expect(suggest('photo', ENTRIES, settings).map((row) => row.label)).toEqual([
      'Photos',
      'My Photo Book',
      'Search the web for “photo”',
    ])
  })

  test('a bang goes where the configuration says, at either end', () => {
    for (const typed of ['!docs grid $& more', 'grid $& more !docs']) {
      expect(suggest(typed, ENTRIES, settings).map((row) => row.link)).toEqual([
        'https://docs.example.com/search?q=grid%20%24%26%20more',
      ])
    }
  })

  test('a word that is no bang is searched for as it is', () => {
    for (const typed of ['!nope grid', '!constructor']) {
      const [row, ...rest] = suggest(typed, ENTRIES, settings)
      expect(rest).toEqual([])
      expect(row?.link).toBe(`https://search.example.com/?q=${encodeURIComponent(typed)}`)
    }
  })

  test('nothing typed, nothing offered', () => {
    expect(suggest('  ', ENTRIES, settings)).toEqual([])
  })
})

describe('the search field', () => {
  test('does not take the focus by itself; / brings it', async () => {
    const { field } = open()
    expect(document.activeElement).not.toBe(field)
    expect(field.autofocus).toBe(false)
    // The keyboard library is loaded after the first paint.
    await act(() => import('@tanstack/hotkeys'))
    fireEvent.keyDown(document, { key: '/' })
    expect(document.activeElement).toBe(field)
  })

  test('Enter opens the first match of an app', () => {
    const { type, press, opened } = open()
    type('pho')
    press('Enter')
    expect(opened).toEqual(['https://photos.example.com'])
  })

  test('arrows choose, around both ends', () => {
    const { type, press, chosen, opened } = open()
    type('pho')
    expect(chosen()).toContain('Photos')
    press('ArrowDown')
    expect(chosen()).toContain('My Photo Book')
    press('ArrowUp')
    press('ArrowUp')
    expect(chosen()).toContain('Search the web')
    press('Enter')
    expect(opened).toEqual(['https://search.example.com/?q=pho'])
  })

  test('a bang opens its address', () => {
    const { type, press, rows, opened } = open()
    type('!docs grid')
    expect(rows()).toEqual(['Search docs for “grid”'])
    press('Enter')
    expect(opened).toEqual(['https://docs.example.com/search?q=grid'])
  })

  test('Escape closes the list, then empties the field', () => {
    const { field, type, press, rows } = open()
    type('git')
    press('Escape')
    expect(rows()).toEqual([])
    expect(field.value).toBe('git')
    press('Escape')
    expect(field.value).toBe('')
  })

  test('Enter of an input method opens nothing', () => {
    const { type, press, opened } = open()
    type('git')
    press('Enter', { isComposing: true })
    expect(opened).toEqual([])
  })
})
