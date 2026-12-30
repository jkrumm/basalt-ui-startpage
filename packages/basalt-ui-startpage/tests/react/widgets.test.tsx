import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { seedPage, type Envelope, type Shape, type SourceState } from '../../src/core/index.ts'
import {
  AppsWidget,
  FiguresWidget,
  LimitsWidget,
  ListWidget,
  MachinesWidget,
  tightestFirst,
  UptimeWidget,
} from '../../src/react/index.ts'

const NOW = new Date('2030-01-01T12:00:00Z')
const now = NOW.getTime()

function envelope<S extends Shape>(id: string, shape: S, state?: SourceState): Envelope<S> {
  const found = seedPage(NOW, state).snapshot.sources[id]
  if (found?.shape !== shape) throw new Error(`the seed has no ${shape} source ${id}`)
  return found as Envelope<S>
}

/** What a reader sees: the markup without its tags. */
function text(element: Parameters<typeof renderToStaticMarkup>[0]): string {
  return renderToStaticMarkup(element)
    .replaceAll(/<[^>]*>/g, ' ')
    .replaceAll(/\s+/g, ' ')
}

describe('apps', () => {
  test('says the word of a state, and a figure only for the app that is off', () => {
    const page = text(<AppsWidget title="Apps" now={now} envelope={envelope('apps', 'status')} />)
    expect(page).toContain('Mealie Down 42 min')
    expect(page.match(/Down/g)).toHaveLength(1)
    expect(page).toContain('Immich Up')
  })
})

describe('machines', () => {
  test('an unknown machine shows when it last reported and no meter', () => {
    const silent: Envelope<'machine'> = {
      shape: 'machine',
      state: 'fresh',
      staleAfter: 60_000,
      at: NOW.toISOString(),
      error: null,
      data: [{ id: 'a', label: 'Alder', state: 'unknown', at: '2030-01-01T09:00:00Z', cpu: 4 }],
    }
    const markup = renderToStaticMarkup(
      <MachinesWidget title="Machines" now={now} envelope={silent} />,
    )
    expect(markup).toContain('Unknown')
    expect(markup).toContain('Last seen 3 hr. ago')
    expect(markup).not.toContain('CPU')
  })
})

describe('limits', () => {
  test('puts the fullest first and says which one is ahead of its pace', () => {
    const meters = envelope('limits', 'meter')
    expect(tightestFirst(meters.data ?? []).map((item) => item.id)).toEqual([
      'claude-week',
      'chatgpt-week',
      'icloud-storage',
      'actions-minutes',
      'claude-hours',
      'chatgpt-hours',
    ])
    const page = text(<LimitsWidget title="Limits" now={now} envelope={meters} />)
    expect(page).toContain('Ahead of pace')
    expect(page).toContain('Resets in')
  })

  test('draws the windows of a subscription as one block, its name once', () => {
    const page = text(
      <LimitsWidget title="Limits" now={now} envelope={envelope('limits', 'meter')} />,
    )
    for (const name of ['Claude', 'ChatGPT', 'GitHub', 'iCloud']) {
      expect(page.match(new RegExp(`\\b${name}\\b`, 'g'))).toHaveLength(1)
    }
    // Within the block the source's order holds, though the week is the tighter one.
    expect(page.indexOf('5 hours')).toBeLessThan(page.indexOf('Week'))
  })
})

describe('every widget', () => {
  const widgets = [
    ['Apps', 'apps', 'status', AppsWidget],
    ['Uptime', 'apps', 'status', UptimeWidget],
    ['Machines', 'machines', 'machine', MachinesWidget],
    ['Limits', 'limits', 'meter', LimitsWidget],
    ['Queue', 'queue', 'stat', FiguresWidget],
    ['Jobs', 'jobs', 'list', ListWidget],
  ] as const

  for (const [title, id, shape, Widget] of widgets) {
    const draw = (given: Envelope<Shape> | undefined) =>
      text(<Widget title={title} now={now} envelope={given as never} />)

    test(`${title}: loading, stale, failed and empty are each told apart`, () => {
      expect(draw(envelope(id, shape, 'fresh'))).not.toMatch(/Updated|Failed|Stale/)
      expect(draw(envelope(id, shape, 'loading'))).not.toMatch(/Updated|Failed|Stale/)
      expect(draw(envelope(id, shape, 'stale'))).toMatch(/Stale.*Updated 2 hr\. ago/)
      expect(draw(envelope(id, shape, 'error'))).toMatch(
        /Failed.*Updated 2 hr\. ago · no answer within 5 s/,
      )
      const fresh = envelope(id, shape)
      expect(draw({ ...fresh, data: [] } as Envelope<Shape>)).toContain('The source gave')
    })
  }

  test('a source that never answered says why and keeps no old data', () => {
    const never = envelope('news', 'list', 'error')
    const page = text(<ListWidget title="News" now={now} envelope={never} />)
    expect(page).toContain('no answer within 5 s')
    expect(page).not.toContain('Updated')
  })

  test('data older than its staleAfter says its age, also while marked fresh', () => {
    const old = envelope('jobs', 'list')
    const page = text(<ListWidget title="Jobs" now={now + 3_600_000} envelope={old} />)
    expect(page).toContain('Stale')
  })
})
