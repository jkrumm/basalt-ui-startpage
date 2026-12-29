import { expect, test } from 'bun:test'
import { seedPage, type Snapshot } from 'basalt-ui-startpage/core'
import { renderToStaticMarkup } from 'react-dom/server'
import { View } from '../src/view.tsx'

const NOW = new Date('2030-01-01T12:00:00Z')
const { snapshot } = seedPage(NOW)

/** The invented page with one row's label and link taken from an upstream that means harm. */
function hostile(): Snapshot {
  const jobs = snapshot.sources['jobs']
  if (jobs?.shape !== 'list' || jobs.data === null) throw new Error('the seed has a jobs list')
  const [first, ...rest] = jobs.data
  return {
    ...snapshot,
    sources: {
      ...snapshot.sources,
      jobs: {
        ...jobs,
        data: [
          { ...first!, label: '<img src=x onerror=alert(1)>', link: 'javascript:alert(1)' },
          ...rest,
        ],
      },
    },
  }
}

test('every section with something to list is drawn', () => {
  const markup = renderToStaticMarkup(<View snapshot={snapshot} mark={null} now={0} />)
  expect(markup).toContain('>Apps</h2>')
  expect(markup).toContain('>Alder<')
})

test('a source with no data keeps its section and says why', () => {
  for (const [state, data, word] of [
    ['loading', null, 'loading'],
    ['error', null, 'failed'],
    ['error', [], 'failed'],
    ['fresh', [], 'none'],
  ] as const) {
    const jobs = snapshot.sources['jobs']!
    const bare = {
      ...jobs,
      state,
      data,
      at: null,
      error: state === 'error' ? 'refused' : null,
    } as typeof jobs
    const markup = renderToStaticMarkup(
      <View
        snapshot={{ ...snapshot, sources: { ...snapshot.sources, jobs: bare } }}
        mark={null}
        now={0}
      />,
    )
    expect(markup).toContain(`>${word}<`)
  }
})

test('hostile text stays text and a hostile link is no link', () => {
  const markup = renderToStaticMarkup(<View snapshot={hostile()} mark={null} now={0} />)
  expect(markup).toContain('&lt;img src=x onerror=alert(1)&gt;')
  // The only pictures are the feed's, and those come from the page's own server.
  expect(markup).not.toMatch(/<img(?! src="\/api\/images\/)/)
  expect(markup).not.toContain('javascript:')
})

test('a page the server does not confirm says how old it is', () => {
  const seenAt = NOW.getTime()
  const away = (now: number) =>
    renderToStaticMarkup(
      <View snapshot={snapshot} mark={{ live: false, away: true, seenAt }} now={now} />,
    )
  expect(away(seenAt + 1_000)).toContain('Updated just now')
  expect(away(seenAt + 5 * 60_000)).toContain('5 minutes ago')
})

test('without a stored page there is only the frame', () => {
  const markup = renderToStaticMarkup(<View snapshot={undefined} mark={null} now={0} />)
  expect(markup).toMatch(/<h1[^>]*>Start<\/h1>/)
  expect(markup).not.toContain('<h2')
})
