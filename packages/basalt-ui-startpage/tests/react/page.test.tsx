import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { seedPage, type Snapshot, type SourceState } from '../../src/core/index.ts'
import { sentence, StartPage } from '../../src/react/index.ts'

const NOW = new Date('2030-01-01T12:00:00Z')
const moments = {
  time: (at: number) => new Date(at).toISOString().slice(11, 16),
  day: (at: number) => new Date(at).toISOString().slice(0, 10),
}

const seed = (state?: SourceState): Snapshot => seedPage(NOW, state).snapshot

/** The seed with every app up, in every list that holds one. */
function allUp(): Snapshot {
  const snapshot = seed()
  for (const source of Object.values(snapshot.sources)) {
    if (source.shape !== 'status' || source.data === null) continue
    source.data = source.data.map((item) => ({ ...item, state: 'ok' }))
  }
  return snapshot
}

function draw(snapshot: Snapshot, pageId?: string): string {
  return renderToStaticMarkup(
    <StartPage snapshot={snapshot} pageId={pageId} now={NOW.getTime()} mark={null} />,
  )
}

describe('the sentence', () => {
  test('says all is well when nothing is off', () => {
    expect(sentence(allUp(), moments)).toBe('All well')
  })

  test('names what is off and since when', () => {
    expect(sentence(seed(), moments)).toBe('Mealie down since 11:18')
  })

  test('says the day for what began longer ago, the worst first, and counts the rest', () => {
    const snapshot = seed()
    const machines = snapshot.sources['machines']
    if (machines?.shape !== 'machine' || machines.data === null) throw new Error('machines')
    machines.data = machines.data.map((item, index) => ({
      id: item.id,
      label: item.label,
      state: index === 0 ? ('unknown' as const) : ('warn' as const),
      since: '2029-12-28T09:00:00Z',
    }))
    expect(sentence(snapshot, moments)).toBe(
      'Mealie down since 11:18, Birch warning since 2029-12-28, Cedar warning since 2029-12-28 and 2 more',
    )
  })

  test('says which source was not read, never that all is well', () => {
    const snapshot = allUp()
    const queue = snapshot.sources['queue']!
    snapshot.sources['queue'] = { ...queue, state: 'error', error: 'refused' } as typeof queue
    expect(sentence(snapshot, moments)).toBe('Queue not read since 12:00')
  })

  test('says nothing before there is something to say', () => {
    expect(sentence(undefined, moments)).toBe('')
    expect(sentence(seed('loading'), moments)).toBe('')
  })
})

describe('the page', () => {
  test('a widget with a link draws its card title as that link', () => {
    const snapshot = allUp()
    const widgets = snapshot.pages[0]!.sections.flatMap((section) => section.widgets)
    for (const widget of widgets) widget.link = `https://${widget.id}.example.org`
    const markup = draw(snapshot)
    // The links are a row under no card: their title is a small word of the row.
    const carded = widgets.filter((widget) => !['search', 'clock', 'links'].includes(widget.type))
    for (const widget of carded) {
      expect(markup).toMatch(new RegExp(`<h3[^>]*><a href="https://${widget.id}\\.example\\.org"`))
    }
  })

  test('puts search and clock in the top line and draws no card for them', () => {
    const markup = draw(seed())
    const [header, rest] = markup.split('</header>')
    expect(header).toContain('role="combobox"')
    expect(header).toContain('Tokyo')
    expect(rest).not.toContain('role="combobox"')
  })

  test('shows no tabs for one page', () => {
    expect(draw(seed())).not.toContain('<nav')
  })

  test('shows a tab with a key for each of several pages and draws the named one', () => {
    const snapshot = seed()
    snapshot.pages.push({
      id: 'work',
      title: 'Work',
      sections: snapshot.pages[0]!.sections.filter((section) => section.id === 'limits'),
    })
    const home = draw(snapshot)
    expect(home).toContain('href="#work"')
    expect(home).toContain('aria-keyshortcuts="2"')
    expect(home).toContain('>Apps</a></h3>')
    const work = draw(snapshot, 'work')
    expect(work).not.toContain('>Apps</a></h3>')
    expect(work).toContain('>Limits</h3>')
    expect(draw(snapshot, 'nowhere')).toContain('>Apps</a></h3>')
  })

  test('says a problem of the files in one line with its place', () => {
    const snapshot = seed()
    snapshot.problems = [
      { file: 'dashboard.yaml', line: 12, message: 'unknown widget type: clocks' },
      { file: 'connections.yaml', message: 'not a mapping' },
    ]
    expect(draw(snapshot)).toContain(
      'dashboard.yaml line 12: unknown widget type: clocks (and 1 more)',
    )
  })

  test('a phone gets three rows of a long list, and the rest behind one press', () => {
    const markup = draw(seed())
    for (const words of ['All 5 entries', 'All 6 entries', 'All 20 strips']) {
      expect(markup).toContain(`aria-label="${words}"`)
    }
    expect(draw(seed('loading'))).not.toContain('aria-label="All')
  })

  test('folds a narrow card to the pinned apps, what is off, and the two tightest limits', () => {
    const markup = draw(seed())
    expect(markup).toContain('aria-label="All 20 apps"')
    expect(markup).toContain('aria-label="All 6 limits"')
    expect(markup.match(/@max-regular:hidden/g)!.length).toBeGreaterThan(3)
  })
})
