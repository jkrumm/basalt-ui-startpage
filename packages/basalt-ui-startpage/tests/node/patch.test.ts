/** Golden tests: what a patch writes, and that every other byte stays. */
import { describe, expect, test } from 'bun:test'
import { patchSchema, patchText, PatchError } from '../../src/node/index.ts'

const PAGE = `# the page
apiVersion: startpage/v1

sources:
  # monitors
  apps: { type: uptime-kuma, use: kuma,  every: 60s }   # flow, two spaces
  jobs:
    type: http
    use: queue
    path: '/v1/jobs'
    map: "jobs[].{id: id, label: title, value: state, detail: a very long expression that nobody would ever want to see folded over two lines}"

pages:
  - id: home
    sections:
      # first section
      - id: apps
        title: Apps   # what it says
        span: 8
        widgets:
          # the grid
          - id: grid
            type: apps
            source: apps

          - id: queue
            type: list
            source: jobs
            link: 'https://jobs.example.com'
      - id: work
        title: Work
        span: 4
        widgets: [{ id: clock, type: clock }, { id: search, type: search }]
# the end
`

const run = (operations: unknown[], text = PAGE) => patchText(text, patchSchema.parse(operations))

/** The text with one part exchanged, which has to be there once. */
function swapped(from: string, to: string, text = PAGE): string {
  expect(text.split(from)).toHaveLength(2)
  return text.replace(from, () => to)
}

const GRID = `          # the grid
          - id: grid
            type: apps
            source: apps
`
const QUEUE = `          - id: queue
            type: list
            source: jobs
            link: 'https://jobs.example.com'
`

describe('set', () => {
  test('a value keeps its place, its quotes and the comment beside it', () => {
    expect(run([{ op: 'set', kind: 'section', id: 'apps', value: { title: 'Machines' } }])).toBe(
      swapped('title: Apps   # what', 'title: Machines   # what'),
    )
    expect(run([{ op: 'set', kind: 'source', id: 'jobs', value: { path: '/v2' } }])).toBe(
      swapped("'/v1/jobs'", "'/v2'"),
    )
    expect(run([{ op: 'set', kind: 'source', id: 'apps', value: { every: '30s' } }])).toBe(
      swapped('every: 60s', 'every: 30s'),
    )
  })

  test('a new key goes to the end of its entry, null takes one out', () => {
    expect(run([{ op: 'set', kind: 'widget', id: 'grid', value: { title: 'All' } }])).toBe(
      swapped('source: apps\n', 'source: apps\n            title: All\n'),
    )
    expect(run([{ op: 'set', kind: 'widget', id: 'queue', value: { link: null } }])).toBe(
      swapped("            link: 'https://jobs.example.com'\n", ''),
    )
    expect(run([{ op: 'set', kind: 'widget', id: 'clock', value: { title: 'a, b}' } }])).toBe(
      swapped('type: clock }', 'type: clock, title: "a, b}" }'),
    )
  })

  test('comments below a removed first key stay', () => {
    const text =
      'sources: {}\npages:\n  - title: Old\n    # about the id\n    id: home\n    sections: []\n'
    expect(run([{ op: 'set', kind: 'page', id: 'home', value: { title: null } }], text)).toBe(
      text.replace('title: Old\n    ', ''),
    )
  })

  test('the first key of a list item leaves its dash', () => {
    const text = swapped(
      '- id: grid\n            type: apps',
      '- title: T\n            id: grid\n            type: apps',
    )
    expect(run([{ op: 'set', kind: 'widget', id: 'grid', value: { title: null } }], text)).toBe(
      PAGE,
    )
  })
})

describe('set on a block of text', () => {
  test('it takes one line, and what follows stays', () => {
    const text =
      'sources:\n  a:\n    type: http\n    body: |\n      one\n      # no comment\n\n    every: 30s\npages: []\n'
    expect(run([{ op: 'set', kind: 'source', id: 'a', value: { body: 'x\ny' } }], text)).toBe(
      text.replace('|\n      one\n      # no comment', '"x\\ny"'),
    )
  })
})

describe('add', () => {
  test('a source goes to the end of the sources', () => {
    const value = { type: 'file', path: '/tmp/x.json' }
    expect(run([{ op: 'add', kind: 'source', id: 'notes', value }])).toBe(
      swapped('two lines}"\n', 'two lines}"\n  notes:\n    type: file\n    path: /tmp/x.json\n'),
    )
  })

  test('a widget keeps the spacing and the style of its list', () => {
    const value = { id: 'new', type: 'clock' }
    const block = '          - id: new\n            type: clock\n'
    expect(run([{ op: 'add', kind: 'widget', in: 'apps', value }])).toBe(
      swapped(QUEUE, `${QUEUE}\n${block}`),
    )
    expect(run([{ op: 'add', kind: 'widget', in: 'apps', before: 'grid', value }])).toBe(
      swapped(GRID, `${block}\n${GRID}`),
    )
    expect(run([{ op: 'add', kind: 'widget', in: 'work', after: 'clock', value }])).toBe(
      swapped('clock }, ', 'clock }, { id: new, type: clock }, '),
    )
  })

  test('a section and a page', () => {
    const section = { id: 'more', span: 12, widgets: [] }
    expect(run([{ op: 'add', kind: 'section', in: 'home', value: section }])).toBe(
      swapped(
        'search }]\n',
        'search }]\n      - id: more\n        span: 12\n        widgets: []\n',
      ),
    )
    const page = { id: 'two', sections: [] }
    expect(run([{ op: 'add', kind: 'page', value: page }])).toBe(
      swapped('search }]\n', 'search }]\n  - id: two\n    sections: []\n'),
    )
  })

  test('into an empty list, and the last one out leaves it empty', () => {
    const empty =
      'apiVersion: startpage/v1\nsources: {} # none\npages:\n  - id: home\n    sections: []\n'
    const filled = run(
      [
        { op: 'add', kind: 'source', id: 'a', value: { type: 'file' } },
        { op: 'add', kind: 'section', in: 'home', value: { id: 's', span: 1, widgets: [] } },
      ],
      empty,
    )
    expect(filled).toBe(
      'apiVersion: startpage/v1\nsources: # none\n  a:\n    type: file\npages:\n  - id: home\n    sections:\n      - id: s\n        span: 1\n        widgets: []\n',
    )
    const emptied = run(
      [
        { op: 'remove', kind: 'source', id: 'a' },
        { op: 'remove', kind: 'section', id: 's' },
      ],
      filled,
    )
    expect(emptied).toBe(empty.replace('{} # none', '{} # none'))
  })
})

describe('remove', () => {
  test('a widget leaves with its own comment and one blank line', () => {
    expect(run([{ op: 'remove', kind: 'widget', id: 'grid' }])).toBe(swapped(`${GRID}\n`, ''))
    expect(run([{ op: 'remove', kind: 'widget', id: 'queue' }])).toBe(swapped(`\n${QUEUE}`, ''))
    expect(run([{ op: 'remove', kind: 'widget', id: 'search' }])).toBe(
      swapped(', { id: search, type: search }', ''),
    )
  })

  test('entries in groups stay grouped', () => {
    const text =
      'sources:\n  a: { type: file }\n  b: { type: file }\n\n  c: { type: file }\n  d: { type: file }\n\npages: []\n'
    for (const id of ['a', 'b', 'c', 'd']) {
      expect(run([{ op: 'remove', kind: 'source', id }], text)).toBe(
        swapped(`  ${id}: { type: file }\n`, '', text),
      )
    }
  })

  test('a section keeps the comment at the end of the file', () => {
    const out = run([{ op: 'remove', kind: 'section', id: 'work' }])
    expect(out).toBe(PAGE.slice(0, PAGE.indexOf('      - id: work')) + '# the end\n')
  })
})

describe('move', () => {
  test('a widget moves with its comment', () => {
    expect(run([{ op: 'move', kind: 'widget', id: 'grid', after: 'queue' }])).toBe(
      swapped(`${GRID}\n${QUEUE}`, `${QUEUE}\n${GRID}`),
    )
  })

  test('out of a block into brackets and back out of them', () => {
    const out = run([{ op: 'move', kind: 'widget', id: 'queue', in: 'work', before: 'clock' }])
    expect(out).toBe(
      swapped(
        '[{ id: clock',
        '[{ id: queue, type: list, source: jobs, link: https://jobs.example.com }, { id: clock',
        swapped(`\n${QUEUE}`, ''),
      ),
    )
    const back = run([{ op: 'move', kind: 'widget', id: 'clock', in: 'apps' }])
    expect(back).toBe(
      swapped(
        '[{ id: clock, type: clock }, ',
        '[',
        swapped(QUEUE, `${QUEUE}\n          - { id: clock, type: clock }\n`),
      ),
    )
  })

  test('a section before another, at its own depth', () => {
    const out = run([{ op: 'move', kind: 'section', id: 'work', before: 'apps' }])
    expect(out.indexOf('- id: work')).toBeLessThan(out.indexOf('# first section'))
    expect(out).toContain(
      '        widgets: [{ id: clock, type: clock }, { id: search, type: search }]\n',
    )
    expect(out).toContain(GRID)
  })
})

describe('other shapes of a file', () => {
  test('brackets over several lines keep their comments', () => {
    const text =
      'sources: {}\npages:\n  - id: home\n    sections:\n      - id: s\n        widgets: [\n          { id: a, type: clock }, # a\n          { id: b, type: clock } # b\n        ]\n'
    expect(
      run([{ op: 'add', kind: 'widget', in: 's', value: { id: 'c', type: 'clock' } }], text),
    ).toBe(text.replace('clock } # b\n', 'clock }, # b\n          { id: c, type: clock }\n'))
    expect(run([{ op: 'remove', kind: 'widget', id: 'b' }], text)).toBe(
      text.replace(
        'clock }, # a\n          { id: b, type: clock } # b\n',
        'clock } # a\n           # b\n',
      ),
    )
  })

  test('Windows line ends stay', () => {
    const text = PAGE.replaceAll('\n', '\r\n')
    expect(run([{ op: 'set', kind: 'section', id: 'work', value: { span: 3 } }], text)).toBe(
      text.replace('span: 4', 'span: 3'),
    )
  })

  test('an operation that cannot be done changes nothing and says which', () => {
    const set = { op: 'set', kind: 'section', id: 'apps', value: { span: 6 } }
    expect(() => run([set, { op: 'remove', kind: 'widget', id: 'gone' }])).toThrow(
      new PatchError('operation 2 (remove widget): there is no widget gone'),
    )
    expect(() =>
      run([{ op: 'add', kind: 'widget', in: 'apps', value: { id: 'grid', type: 'clock' } }]),
    ).toThrow('already')
    expect(() => run([{ op: 'set', kind: 'widget', id: 'grid', value: { id: 'x' } }])).toThrow(
      'cannot be set',
    )
  })
})
