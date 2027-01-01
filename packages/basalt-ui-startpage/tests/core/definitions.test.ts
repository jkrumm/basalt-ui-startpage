import { expect, test } from 'bun:test'
import { z } from 'zod'
import {
  dataSchemas,
  defineSource,
  figuresWidget,
  parseOptions,
  parseSettings,
  searchWidget,
  SHAPES,
  shapeExamples,
  sourceConfigSchema,
  sourceTiming,
  uptimeWidget,
  widgetConfigSchema,
  widgets,
} from '../../src/core/index.ts'
import type { SourceContext } from '../../src/core/index.ts'
import { registry } from './fixtures.ts'

test('every example fits its own schema', () => {
  for (const shape of SHAPES) {
    expect(dataSchemas[shape].parse([shapeExamples[shape]])).toEqual([
      shapeExamples[shape],
    ] as never)
  }
  for (const widget of widgets) {
    const example = widgetConfigSchema.parse(widget.example)
    expect(example.type).toBe(widget.type)
    expect(parseOptions(example, widget).error).toBeUndefined()
  }
  for (const source of registry.sources.values()) {
    const example = sourceConfigSchema.parse(source.example)
    expect(parseSettings(example, source).error).toBeUndefined()
  }
})

test('one source gives an item id once', () => {
  const item = shapeExamples.stat
  const { error } = dataSchemas.stat.safeParse([item, item])
  expect(error?.issues[0]?.path).toEqual([1, 'id'])
})

test('a link of an item is http or https', () => {
  const item = { ...shapeExamples.list, link: 'javascript:alert(1)' }
  expect(dataSchemas.list.safeParse([item]).success).toBe(false)
})

test('the clock of a source has defaults', () => {
  const definition = { every: '60s' }
  expect(sourceTiming({ type: 'x' }, definition)).toEqual({
    every: 60_000,
    timeout: 5000,
    staleAfter: 180_000,
  })
  expect(
    sourceTiming({ type: 'x', every: '5m', timeout: '20s', staleAfter: '1h' }, definition),
  ).toEqual({ every: 300_000, timeout: 20_000, staleAfter: 3_600_000 })
})

test('a search address keeps the host out of reach of what is typed', () => {
  const engine = (value: string) =>
    parseOptions({ id: 's', type: 'search', engine: value }, searchWidget).success
  expect(engine('https://example.com/?q={query}')).toBe(true)
  for (const value of [
    'https://{query}/',
    'https://{query}.example.com/?q={query}',
    'https://example.com/',
    'javascript:{query}',
  ]) {
    expect(engine(value)).toBe(false)
  }
})

test('only a widget that draws past points asks for them', () => {
  expect(uptimeWidget.seriesPoints?.({})).toBe(30)
  expect(figuresWidget.seriesPoints?.({ series: true, with: [] })).toBe(24)
  expect(figuresWidget.seriesPoints?.({ series: false, with: [] })).toBe(0)
})

test('fetch gets typed settings and the signal of the runtime', async () => {
  const source = defineSource({
    type: 'one',
    shapes: ['stat'],
    settings: z.object({ path: z.string() }),
    every: '60s',
    example: { type: 'one', path: '/v1' },
    async fetch({ http, settings, signal }) {
      signal.throwIfAborted()
      const answer = await http(settings.path)
      return [{ id: 'one', label: 'One', value: answer.status }]
    },
  })
  const context: SourceContext<'stat', typeof source.settings> = {
    signal: AbortSignal.timeout(1000),
    timeoutMs: 1000,
    partial: () => {},
    shared: (ask) => ask(),
    http: () => Promise.resolve(new Response('', { status: 204 })),
    now: new Date(0),
    settings: { path: '/v1' },
    shape: 'stat',
    connection: undefined,
  }
  expect(await source.fetch(context)).toEqual([{ id: 'one', label: 'One', value: 204 }])
})
