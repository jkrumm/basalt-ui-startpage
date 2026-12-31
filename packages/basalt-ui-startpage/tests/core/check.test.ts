import { describe, expect, test } from 'bun:test'
import { z } from 'zod'
import {
  checkPage,
  connectionsSchema,
  createRegistry,
  dashboardSchema,
  defineWidget,
  schemaFindings,
  seedPage,
  widgets,
} from '../../src/core/index.ts'
import type { Dashboard, Finding, FindingKind, FindingPath } from '../../src/core/index.ts'
import { registry } from './fixtures.ts'

const connections = connectionsSchema.parse({
  apiVersion: 'startpage/v1',
  connections: {
    monitor: { type: 'uptime-kuma', url: 'https://status.example.com' },
    queue: { type: 'http', url: 'https://queue.example.com' },
  },
})

type Input = z.input<typeof dashboardSchema>

/** A page with no finding, for each case to break in one place. */
function page(change: (input: Input) => void): Dashboard {
  const input: Input = {
    apiVersion: 'startpage/v1',
    sources: {
      apps: { type: 'uptime-kuma', use: 'monitor' },
      jobs: { type: 'http', use: 'queue', path: '/v1/jobs', shape: 'list', map: 'jobs[]' },
    },
    pages: [
      {
        id: 'home',
        sections: [
          { id: 'apps', span: 8, widgets: [{ id: 'apps', type: 'apps', source: 'apps' }] },
          { id: 'work', span: 4, widgets: [{ id: 'jobs', type: 'list', source: 'jobs' }] },
        ],
      },
    ],
  }
  change(input)
  return dashboardSchema.parse(input)
}

const check = (change: (input: Input) => void): Finding[] =>
  checkPage(page(change), connections, registry)

test('a title or a link on a widget without a card is an unknown key', () => {
  for (const type of ['search', 'clock']) {
    for (const [key, value] of [
      ['title', 'Top'],
      ['link', 'https://docs.example.com'],
    ] as const) {
      const findings = check((d) =>
        d.pages[0]!.sections[0]!.widgets.push({ id: 'top', type, [key]: value }),
      )
      expect(findings.map(({ kind, message }) => [kind, message])).toEqual([
        ['unknown-key', `unknown key: ${key}`],
      ])
    }
  }
})

const firstWidget = ['pages', 0, 'sections', 0, 'widgets', 0]

const CASES: Record<
  FindingKind,
  [name: string, change: (input: Input) => void, path: FindingPath][]
> = {
  'unknown-reference': [
    ['a connection', (d) => (d.sources['jobs']!.use = 'nope'), ['sources', 'jobs', 'use']],
    [
      'a name every object has',
      (d) => (d.sources['jobs']!.use = 'constructor'),
      ['sources', 'jobs', 'use'],
    ],
    [
      'a source',
      (d) => (d.pages[0]!.sections[0]!.widgets[0]!.source = 'nope'),
      [...firstWidget, 'source'],
    ],
  ],
  'missing-reference': [
    ['a connection', (d) => delete d.sources['apps']!.use, ['sources', 'apps']],
    ['a source', (d) => delete d.pages[0]!.sections[0]!.widgets[0]!.source, firstWidget],
  ],
  'unexpected-reference': [
    [
      'a connection',
      (d) => (d.sources['news'] = { type: 'feed', use: 'queue', feeds: ['x'] }),
      ['sources', 'news', 'use'],
    ],
    [
      'a source',
      (d) => (d.pages[0]!.sections[0]!.widgets[0] = { id: 'c', type: 'clock', source: 'apps' }),
      [...firstWidget, 'source'],
    ],
  ],
  'unknown-type': [
    ['a source', (d) => (d.sources['extra'] = { type: 'nope' }), ['sources', 'extra', 'type']],
    [
      'a widget',
      (d) => (d.pages[0]!.sections[0]!.widgets[0]!.type = 'nope'),
      [...firstWidget, 'type'],
    ],
  ],
  'connection-mismatch': [
    ['the type', (d) => (d.sources['jobs']!.use = 'monitor'), ['sources', 'jobs', 'use']],
  ],
  'shape-mismatch': [
    [
      'a further source of a market table does not fit',
      (d) => {
        d.sources['markets'] = { ...d.sources['jobs']!, shape: 'quote' }
        d.pages[0]!.sections[1]!.widgets.push({
          id: 'markets',
          type: 'markets',
          source: 'markets',
          with: ['jobs'],
        })
      },
      ['pages', 0, 'sections', 1, 'widgets', 1, 'with', 0],
    ],
    [
      'the widget does not accept it',
      (d) => (d.pages[0]!.sections[0]!.widgets[0]!.source = 'jobs'),
      [...firstWidget, 'source'],
    ],
    [
      'the source cannot fill it',
      (d) => {
        d.sources['extra'] = { type: 'uptime-kuma', use: 'monitor', shape: 'list' }
      },
      ['sources', 'extra', 'shape'],
    ],
    ['none is named', (d) => delete d.sources['jobs']!.shape, ['sources', 'jobs']],
  ],
  'span-over-twelve': [
    ['13', (d) => (d.pages[0]!.sections[1]!.span = 13), ['pages', 0, 'sections', 1, 'span']],
  ],
  'doubled-id': [
    ['a page', (d) => d.pages.push({ id: 'home', sections: [] }), ['pages', 1, 'id']],
    [
      'a section on another page',
      (d) => d.pages.push({ id: 'b', sections: [{ id: 'apps', span: 1, widgets: [] }] }),
      ['pages', 1, 'sections', 0, 'id'],
    ],
    [
      'a widget in another section',
      (d) => (d.pages[0]!.sections[1]!.widgets[0]!.id = 'apps'),
      ['pages', 0, 'sections', 1, 'widgets', 0, 'id'],
    ],
  ],
  'invalid-key': [
    [
      'a bang with a space',
      (d) =>
        (d.pages[0]!.sections[0]!.widgets[0] = {
          id: 'search',
          type: 'search',
          bangs: { 'a b': 'https://example.com/{query}' },
        }),
      [...firstWidget, 'bangs', 'a b'],
    ],
  ],
  'invalid-value': [
    ['a source setting', (d) => (d.sources['jobs']!['path'] = 5), ['sources', 'jobs', 'path']],
    [
      'a widget option',
      (d) => (d.pages[0]!.sections[1]!.widgets[0]!['limit'] = 0),
      ['pages', 0, 'sections', 1, 'widgets', 0, 'limit'],
    ],
  ],
  'missing-key': [
    ['a source setting', (d) => delete d.sources['jobs']!['path'], ['sources', 'jobs']],
    [
      'a widget option',
      (d) => (d.pages[0]!.sections[0]!.widgets[0] = { id: 'links', type: 'links' }),
      firstWidget,
    ],
  ],
  'unknown-key': [
    ['a source setting', (d) => (d.sources['jobs']!['evry'] = '5s'), ['sources', 'jobs', 'evry']],
    [
      'a widget option',
      (d) => (d.pages[0]!.sections[0]!.widgets[0]!['titel'] = 'Apps'),
      [...firstWidget, 'titel'],
    ],
  ],
}

describe('checkPage', () => {
  test('a page that fits has no finding, and an id may stand once per kind', () => {
    expect(check(() => {})).toEqual([])
  })

  for (const [kind, cases] of Object.entries(CASES) as [
    FindingKind,
    (typeof CASES)[FindingKind],
  ][]) {
    for (const [name, change, path] of cases) {
      test(`${kind}: ${name}`, () => {
        expect(check(change).map((found) => [found.kind, found.file, found.path])).toEqual([
          [kind, 'dashboard.yaml', path],
        ])
      })
    }
  }

  test('a reference says what there is', () => {
    const [found] = check((d) => (d.sources['jobs']!.use = 'nope'))
    expect(found).toMatchObject({
      message: 'unknown connection: nope',
      hint: 'known: monitor, queue',
    })
  })
})

test('schemaFindings names an unknown key at its own path and a missing one by its parent', () => {
  const input = {
    ...seedPage(new Date(0)).dashboard,
    pages: [{ id: 'home', sections: [{ id: 'top', widgets: [] }], colour: 'red' }],
  }
  const { error } = dashboardSchema.safeParse(input)
  const found = schemaFindings(error!, { file: 'dashboard.yaml', input })
  expect(found).toHaveLength(2)
  expect(found).toContainEqual({
    kind: 'unknown-key',
    file: 'dashboard.yaml',
    path: ['pages', 0, 'colour'],
    message: 'unknown key: colour',
  })
  expect(found).toContainEqual({
    kind: 'missing-key',
    file: 'dashboard.yaml',
    path: ['pages', 0, 'sections', 0],
    message: 'missing key: span',
  })
})

test('the registry refuses a doubled type and an option that hides a common key', () => {
  const titled = defineWidget({
    type: 'titled',
    shapes: [],
    options: z.object({ title: z.string() }),
    example: { id: 'titled', type: 'titled' },
  })
  expect(() => createRegistry({ sources: [], widgets: [...widgets, widgets[0]!] })).toThrow('twice')
  expect(() => createRegistry({ sources: [], widgets: [titled] })).toThrow('title')
})
