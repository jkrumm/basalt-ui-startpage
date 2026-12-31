import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterEach, describe, expect, test } from 'bun:test'
import { suggest } from '../../src/react/index.ts'

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register()
// After the DOM is there: the library looks for one when it loads.
const { act, cleanup, fireEvent, render, screen } = await import('@testing-library/react')
const { SearchWidget } = await import('../../src/react/index.ts')
const { carryTyped } = await import('../../src/react/widgets/search-focus.ts')

const ENGINE = 'https://search.example.com/?q={query}'
const BANGS = { docs: 'https://docs.example.com/search?q={query}' }
const ENTRIES = [
  { label: 'Photos', link: 'https://photos.example.com', icon: 'image', group: 'Media' },
  { label: 'Git', link: 'https://git.example.com', group: 'Work' },
  { label: 'My Photo Book', link: 'https://book.example.com' },
]

const real = window.matchMedia
afterEach(() => {
  cleanup()
  window.matchMedia = real
})

/** The listener of the whole page is loaded after the first paint. */
const listening = () => act(() => import('../../src/react/widgets/follow-keys.ts').then(() => {}))

/** A desk with a keyboard, or a phone. */
function pointer(fine: boolean): void {
  window.matchMedia = ((query: string) => ({
    matches: fine && query === '(pointer: fine)',
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
}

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
  test('takes the focus where the pointer is fine', async () => {
    pointer(true)
    const { field } = open()
    await listening()
    expect(document.activeElement).toBe(field)
  })

  test('takes none where the pointer is coarse, as a phone would open its keyboard', async () => {
    pointer(false)
    const { field } = open()
    await listening()
    expect(document.activeElement).not.toBe(field)
  })

  test('a character typed outside a field is its own; shortcuts and Space are not', async () => {
    pointer(false)
    const { field } = open()
    await listening()
    for (const more of [
      { key: 'k', ctrlKey: true },
      { key: 'k', metaKey: true },
      { key: ' ' },
      { key: 'Tab' },
    ]) {
      fireEvent.keyDown(document.body, more)
      expect(document.activeElement).not.toBe(field)
    }
    // Not prevented, so the browser writes it into the field.
    expect(fireEvent.keyDown(document.body, { key: 'g' })).toBe(true)
    expect(document.activeElement).toBe(field)
  })

  test('/ brings the reader without being written', async () => {
    pointer(false)
    const { field } = open()
    await listening()
    expect(fireEvent.keyDown(document.body, { key: '/' })).toBe(false)
    expect(document.activeElement).toBe(field)
  })

  test('takes over what was typed before it was there', async () => {
    pointer(true)
    ;(window as { startpageTyped?: string }).startpageTyped = 'pho'
    const { field, rows } = open()
    await listening()
    expect(field.value).toBe('pho')
    expect(rows()[0]).toContain('Photos')
  })

  test('keeps the order when keys reach the field before its code is there', async () => {
    pointer(true)
    ;(window as { startpageTyped?: string }).startpageTyped = 'g'
    const { field, type } = open()
    type('it')
    await listening()
    expect(field.value).toBe('git')
  })

  test('carries the painted text and focus into the field that replaces it', () => {
    pointer(false)
    const painted = document.body.appendChild(document.createElement('input'))
    painted.dataset['search'] = ''
    painted.value = 'git'
    painted.focus()
    const restore = carryTyped()
    painted.remove()
    const { field } = open()
    act(() => restore())
    expect(field.value).toBe('git')
    expect(document.activeElement).toBe(field)
  })

  test('Escape on the empty field lets go, and a digit that opens a page stays its key', async () => {
    pointer(true)
    const { field, press } = open()
    await listening()
    press('Escape')
    expect(document.activeElement).not.toBe(field)
    const tab = document.body.appendChild(document.createElement('a'))
    tab.setAttribute('aria-keyshortcuts', '2')
    fireEvent.keyDown(document.body, { key: '2' })
    expect(document.activeElement).not.toBe(field)
    tab.remove()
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
