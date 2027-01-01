import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  dataSchemas,
  seedPage,
  type Envelope,
  type Shape,
  type SourceState,
} from '../../src/core/index.ts'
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
  test('says of each app its state, response time and uptime, and since when it is off', () => {
    const page = text(<AppsWidget title="Apps" now={now} envelope={envelope('apps', 'status')} />)
    expect(page).toContain('Immich Up 36 ms 99.9%')
    expect(page).toContain('Mealie since 42m Down 98.7%')
    expect(page.match(/Down/g)).toHaveLength(1)
  })

  test('names what the uptime covers, and nothing where no app has one', () => {
    const apps = envelope('apps', 'status')
    const data = [{ id: 'a', label: 'A', state: 'ok' }]
    const draw = (given: typeof apps) =>
      text(<AppsWidget title="Apps" now={now} envelope={given} />)
    expect(draw(apps)).toContain('Uptime of the last 30 days')
    expect(draw({ ...apps, data } as typeof apps)).not.toContain('Uptime of')
  })

  test('says for how long an app is off in one unit', () => {
    const lasting = (ms: number) => {
      const apps = envelope('apps', 'status')
      const since = new Date(now - ms).toISOString()
      const data = [{ id: 'a', label: 'A', state: 'warn', since, latency: 1240, uptime: 99 }]
      return text(<AppsWidget title="Apps" now={now} envelope={{ ...apps, data } as typeof apps} />)
    }
    expect(lasting(20_000)).toContain('1m Warn 1.2 s 99%')
    expect(lasting(162 * 60_000)).toContain('2h Warn 1.2 s 99%')
    expect(lasting(75 * 3_600_000)).toContain('3d Warn 1.2 s 99%')
  })

  test('an app without figures says its state alone', () => {
    const apps = envelope('apps', 'status')
    const bare = apps.data!.slice(0, 1).map(({ id, label, state }) => ({ id, label, state }))
    const page = text(
      <AppsWidget title="Apps" now={now} envelope={{ ...apps, data: bare } as typeof apps} />,
    )
    expect(page.trim()).toBe('Apps J Jellyfin Up')
  })

  test('a narrow card holds the place of its pinned apps without data', () => {
    const draw = (state?: SourceState, data?: null) =>
      renderToStaticMarkup(
        <AppsWidget
          title="Apps"
          now={now}
          pinned={['immich', 'gitea', 'mealie']}
          envelope={
            { ...envelope('apps', 'status', state), ...(data === null && { data }) } as never
          }
        />,
      )
    const narrow = (markup: string) => markup.match(/<ul[^>]*@regular:hidden.*?<\/ul>/)![0]
    expect(narrow(draw('loading')).match(/<li/g)).toHaveLength(3)
    expect(narrow(draw('error', null)).match(/<li/g)).toHaveLength(3)
    expect(narrow(draw()).match(/<li/g)).toHaveLength(3)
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
    expect(markup).not.toContain('role="meter"')
    expect(markup).not.toContain('Alder CPU')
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
    expect(page).toContain('Resets in 2h')
    expect(
      renderToStaticMarkup(<LimitsWidget title="Limits" now={now} envelope={meters} />),
    ).toMatch(/Claude Week: 81%, pace 64, ahead of pace/)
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
    ['Apps', 'apps', 'status', AppsWidget, 'The source gave no apps'],
    ['Uptime', 'apps', 'status', UptimeWidget, 'The source gave no uptime'],
    ['Machines', 'machines', 'machine', MachinesWidget, 'No machines yet'],
    ['Limits', 'limits', 'meter', LimitsWidget, 'No limits yet'],
    ['Queue', 'queue', 'stat', FiguresWidget, 'No figures yet'],
    ['Jobs', 'jobs', 'list', ListWidget, 'Nothing here right now'],
  ] as const

  for (const [title, id, shape, Widget, nothing] of widgets) {
    const draw = (given: Envelope<Shape> | undefined) =>
      text(<Widget title={title} now={now} envelope={given as never} />)

    test(`${title}: loading, stale, failed and empty are each told apart`, () => {
      expect(draw(envelope(id, shape, 'fresh'))).not.toMatch(/Updated|no answer|Stale/)
      expect(draw(envelope(id, shape, 'loading'))).not.toMatch(/Updated|no answer|Stale/)
      expect(draw(envelope(id, shape, 'stale'))).toMatch(/Updated 2h ago.*Stale/)
      expect(draw(envelope(id, shape, 'error'))).toMatch(/Updated 2h ago no answer within 5 s/)
      const fresh = envelope(id, shape)
      expect(draw({ ...fresh, data: [] } as Envelope<Shape>)).toContain(nothing)
    })
  }

  test('an age or an error takes the place of the period', () => {
    const draw = (state?: SourceState) =>
      text(<FiguresWidget title="Queue" now={now} envelope={envelope('queue', 'stat', state)} />)
    expect(draw()).toContain('Last 24 hours')
    expect(draw('stale')).not.toContain('Last 24 hours')
    expect(draw('error')).not.toContain('Last 24 hours')
  })

  test('a change takes the colour of what a rise means for its figure', () => {
    const queue = envelope('queue', 'stat')
    const data = [{ id: 'waiting', label: 'Waiting', value: 7, trend: -2 }]
    const draw = (rise?: 'good' | 'bad' | 'neutral') =>
      renderToStaticMarkup(
        <FiguresWidget
          title="Queue"
          now={now}
          envelope={{ ...queue, data } as Envelope<'stat'>}
          {...(rise && { rise: { waiting: rise } })}
        />,
      )
    expect(draw()).toContain('text-bad')
    expect(draw('good')).toContain('text-bad')
    expect(draw('bad')).toContain('text-good')
    expect(draw('neutral')).not.toContain('data-slot="delta-badge"')
    expect(draw('neutral')).not.toMatch(/(text|bg)-(good|bad)/)
  })

  test('a neutral figure shows no change, one figure alone stands large', () => {
    const queue = envelope('queue', 'stat')
    const draw = (given: typeof queue) =>
      renderToStaticMarkup(
        <FiguresWidget title="Queue" now={now} envelope={given} rise={{ a: 'neutral' }} />,
      )
    const figure = { id: 'a', label: 'A', value: 4, trend: 2 }
    const two = [figure, { ...figure, id: 'b', label: 'B' }]
    expect(draw({ ...queue, data: [figure] } as typeof queue)).not.toContain('100%')
    expect(draw({ ...queue, data: [figure] } as typeof queue)).toContain('data-startpage="figure"')
    const both = draw({ ...queue, data: two } as typeof queue)
    expect(both).toContain('data-badges')
    expect(both.match(/100%/g)).toHaveLength(1)
  })

  test('a source that never answered says why and keeps no old data', () => {
    const never = envelope('news', 'list', 'error')
    const page = text(<ListWidget title="News" now={now} envelope={never} />)
    expect(page).toContain('no answer within 5 s')
    expect(page).not.toContain('Updated')
  })

  test('an old empty answer still says that it is empty', () => {
    const none = { ...envelope('jobs', 'list', 'stale'), data: [] } as Envelope<'list'>
    const page = text(<ListWidget title="Jobs" now={now} envelope={none} />)
    expect(page).toContain('Updated 2h ago Stale Nothing here right now')
  })

  test('a list item with a state of its upstream is kept without it', () => {
    const items = [{ id: 'a', label: 'A', state: 'completed' }]
    expect(dataSchemas.list.parse(items)[0]).toMatchObject({ id: 'a', state: undefined })
  })

  test('an entry with a detail and no state takes two lines on a phone, without an empty value', () => {
    const draw = (detail?: string) =>
      renderToStaticMarkup(
        <ListWidget
          title="Inbox"
          now={now}
          envelope={
            {
              ...envelope('jobs', 'list'),
              data: [{ id: 'a', label: 'A long subject', ...(detail && { detail }) }],
            } as Envelope<'list'>
          }
        />,
      )
    expect(draw('from a neighbour')).toContain('@max-regular/page:flex-col')
    expect(draw('from a neighbour')).toContain('@max-regular/page:empty:hidden')
    expect(draw()).not.toContain('@max-regular/page:flex-col')
  })

  test('data older than its staleAfter says its age, also while marked fresh', () => {
    const old = envelope('jobs', 'list')
    const page = text(<ListWidget title="Jobs" now={now + 3_600_000} envelope={old} />)
    expect(page).toContain('Stale')
  })
})
