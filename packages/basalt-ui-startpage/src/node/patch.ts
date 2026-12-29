/**
 * A patch on dashboard.yaml as a splice of its text: only the lines of what it changes are written anew, so every other
 * comment, blank line, quote and long line keeps its bytes. Each operation is checked against what it means on the
 * parsed data, and a splice that would mean anything else is refused.
 */
import { isMap, isScalar, isSeq, parseDocument, stringify } from 'yaml'
import type { Pair, ToStringOptions, YAMLMap, YAMLSeq } from 'yaml'
import { z } from 'zod'
import { idSchema } from '../core/index.ts'

const kind = z.enum(['source', 'page', 'section', 'widget'])
type Kind = z.infer<typeof kind>
const entry = z.record(z.string(), z.unknown())
const place = { in: idSchema.optional(), before: idSchema.optional(), after: idSchema.optional() }

export const patchSchema = z
  .array(
    z.discriminatedUnion('op', [
      z.strictObject({
        op: z.literal('add'),
        kind,
        id: idSchema.optional(),
        value: entry,
        ...place,
      }),
      z.strictObject({ op: z.literal('set'), kind, id: idSchema, value: entry }),
      z.strictObject({ op: z.literal('move'), kind, id: idSchema, ...place }),
      z.strictObject({ op: z.literal('remove'), kind, id: idSchema }),
    ]),
  )
  .min(1)
export type Patch = z.infer<typeof patchSchema>
export type Operation = Patch[number]

/** Why an operation cannot be done on this file. */
export class PatchError extends Error {}

const BY_HAND = 'edit this part of the file by hand'

/** The key of a section or a widget list, and of what holds them. */
const LISTS = { page: 'pages', section: 'sections', widget: 'widgets' } as const
const PARENT = { section: 'page', widget: 'section' } as const

// --- where things are, in the data and so in the document

type Path = (string | number)[]
type Data = Record<string, unknown>

function record(value: unknown): Data {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Data) : {}
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** Every page, section or widget with its path. */
function all(data: unknown, of: Exclude<Kind, 'source'>): { id: unknown; path: Path }[] {
  if (of === 'page') {
    return list(record(data)['pages']).map((page, i) => ({
      id: record(page)['id'],
      path: ['pages', i],
    }))
  }
  return all(data, PARENT[of]).flatMap(({ path }) =>
    list(record(at(data, path))[LISTS[of]]).map((item, i) => ({
      id: record(item)['id'],
      path: [...path, LISTS[of], i],
    })),
  )
}

function at(data: unknown, path: Path): unknown {
  return path.reduce<unknown>(
    (value, key) => (value as Record<string | number, unknown>)?.[key],
    data,
  )
}

function find(data: unknown, of: Kind, id: string): Path {
  if (of === 'source') {
    if (Object.hasOwn(record(record(data)['sources']), id)) return ['sources', id]
    throw new PatchError(`there is no source ${id}`)
  }
  const found = all(data, of).filter((one) => one.id === id)
  const [first] = found
  if (first === undefined) throw new PatchError(`there is no ${of} ${id}`)
  if (found.length > 1) throw new PatchError(`there are two of the ${of} ${id}: ${BY_HAND}`)
  return first.path
}

/** The list or map an entry of this kind goes into. */
function containerPath(data: unknown, of: Kind, parent: string | undefined): Path {
  if (of === 'source' || of === 'page') {
    if (parent !== undefined) throw new PatchError(`a ${of} has no in`)
    return [of === 'source' ? 'sources' : 'pages']
  }
  if (parent === undefined) {
    throw new PatchError(`a ${of} needs in, the id of its ${PARENT[of]}`)
  }
  return [...find(data, PARENT[of], parent), LISTS[of]]
}

// --- the text

interface Ranged {
  readonly range?: readonly [number, number, number] | null
  readonly flow?: boolean
}
type Collection = YAMLMap | YAMLSeq

interface File {
  readonly text: string
  readonly data: unknown
  readonly root: unknown
}

function read(text: string): File {
  const document = parseDocument(text, { prettyErrors: false, logLevel: 'error' })
  const [error] = document.errors
  if (error !== undefined) throw new PatchError(`the file is not valid YAML: ${error.message}`)
  return { text, data: document.toJS(), root: document.contents }
}

/** The list or map at `path`, and the pair that holds it. */
function collectionAt(file: File, path: Path): { node: Collection; pair: Pair | undefined } {
  let node: unknown = file.root
  let pair: Pair | undefined
  for (const segment of path) {
    if (isMap(node)) {
      pair = node.items.find((item) => keyOf(item) === String(segment))
      node = pair?.value
    } else if (isSeq(node)) {
      pair = undefined
      node = node.items[Number(segment)]
    } else node = undefined
    if (node === undefined) throw new PatchError(`${path.join('.')} is not written out: ${BY_HAND}`)
  }
  if (!isMap(node) && !isSeq(node)) {
    throw new PatchError(`${path.join('.')} is not a list or a map: ${BY_HAND}`)
  }
  return { node, pair }
}

function keyOf({ key }: Pair): string {
  return String(isScalar(key) ? key.value : key)
}

const range = (node: unknown) => (node as Ranged | null | undefined)?.range
const empty = (node: unknown) => {
  const found = range(node)
  return !found || found[0] === found[1]
}

const lineStart = (text: string, at: number) => text.lastIndexOf('\n', at - 1) + 1
/** The offset behind the newline of the line `at` is in. */
function lineEnd(text: string, at: number): number {
  const next = text.indexOf('\n', at)
  return next === -1 ? text.length : next + 1
}
const lineAt = (text: string, start: number) => text.slice(start, lineEnd(text, start))
const indentOf = (line: string) => line.length - line.trimStart().length
const isComment = (line: string) => line.trimStart().startsWith('#')
const isBlank = (line: string) => line.trim() === ''

/** Behind the last character that belongs to the node: no comment or blank line that follows it. */
function contentEnd(text: string, node: unknown): number {
  if ((isMap(node) || isSeq(node)) && !node.flow && node.items.length > 0) {
    const last = node.items.at(-1)
    if (isMap(node)) {
      const { key, value } = last as Pair
      return empty(value) ? contentEnd(text, key) : contentEnd(text, value)
    }
    return contentEnd(text, last)
  }
  const [start, stop] = range(node) ?? [0, 0]
  let end = stop
  while (end > start && /\s/.test(text[end - 1] as string)) end -= 1
  return end
}

/** One entry of a list or map: where it starts and ends, without what surrounds it. */
interface Entry {
  readonly start: number
  readonly end: number
}

function dashOf(text: string, node: unknown): number {
  const [start] = range(node) as readonly [number, number, number]
  for (let line = lineStart(text, start); ; line = lineStart(text, line - 1)) {
    const here = text.slice(line, Math.max(line, start))
    const written = lineAt(text, line)
    if (written.trimStart().startsWith('-') && line + indentOf(written) < start) {
      return line + indentOf(written)
    }
    if (line === 0 || (here.trim() !== '' && !isComment(here) && line !== lineStart(text, start))) {
      throw new PatchError(`a list is written in a way no patch reads: ${BY_HAND}`)
    }
  }
}

function entriesOf(text: string, node: Collection): Entry[] {
  if (isMap(node)) {
    return node.items.map(({ key, value }) => ({
      start: (range(key) as readonly [number, number, number])[0],
      end: empty(value) ? contentEnd(text, key) : contentEnd(text, value),
    }))
  }
  return node.items.map((item) => ({
    start: node.flow ? (range(item) as readonly [number, number, number])[0] : dashOf(text, item),
    end: contentEnd(text, item),
  }))
}

const column = (text: string, at: number) => at - lineStart(text, at)
/** Whether only spaces stand before it on its line. */
const leads = (text: string, at: number) => isBlank(text.slice(lineStart(text, at), at))

/** The whole lines of an entry of a block: with the comments right above it and the deeper ones below it. */
function lines(text: string, { start, end }: Entry): { from: number; to: number } {
  const indent = column(text, start)
  let from = lineStart(text, start)
  while (from > 0) {
    const above = lineStart(text, from - 1)
    const line = lineAt(text, above)
    if (!isComment(line) || indentOf(line) !== indent) break
    from = above
  }
  let to = lineEnd(text, end)
  while (to < text.length) {
    const line = lineAt(text, to)
    if (!isComment(line) || indentOf(line) <= indent) break
    to = lineEnd(text, to)
  }
  return { from, to }
}

function splice(text: string, from: number, to: number, insert = ''): string {
  return text.slice(0, from) + insert + text.slice(to)
}

/** Whether the entries of a block stand apart by blank lines. */
function apart(text: string, entries: readonly Entry[]): boolean {
  return entries.slice(1).some((next) => {
    const { from } = lines(text, next)
    return from > 0 && isBlank(lineAt(text, lineStart(text, from - 1)))
  })
}

// --- writing values

const ONE_LINE: ToStringOptions = { blockQuote: false, doubleQuotedAsJSON: true, lineWidth: 0 }

/** A value on one line, safe inside brackets too. */
function inline(value: unknown, quote?: 'QUOTE_SINGLE' | 'QUOTE_DOUBLE'): string {
  // Lines of their own would fold; JSON is YAML and stays on one.
  const json = JSON.stringify(value)
  if (json.includes('\\n')) return json
  const written = stringify([value], {
    ...ONE_LINE,
    collectionStyle: 'flow',
    ...(quote &&
      typeof value === 'string' && { defaultStringType: quote, defaultKeyType: 'PLAIN' }),
  }).trim()
  return written.slice(1, -1).trim()
}

const shift = (text: string, by: number) => text.replace(/^(?=.*\S)/gm, ' '.repeat(Math.max(by, 0)))

/** What goes into a list or map: the value of a list item, or a key with its value. */
type Written = { readonly key?: string; readonly value: unknown } | { readonly raw: string }

function flowText(written: Written): string {
  if ('raw' in written) return written.raw
  const { key, value } = written
  return key === undefined ? inline(value) : `${inline(key)}: ${inline(value)}`
}

/** A block entry at `indent`, ending in a newline. */
function blockText(written: Written, indent: number, list: boolean, flow: boolean): string {
  let body: string
  if ('raw' in written) body = written.raw
  else if (flow) body = flowText(written)
  else {
    const { key, value } = written
    body = stringify(key === undefined ? value : { [key]: value }, ONE_LINE).trimEnd()
  }
  if (!list) return `${shift(body, indent)}\n`
  const all = body.split('\n')
  // Comments that lead the entry stay above its dash.
  const above = all.findIndex((line) => !isComment(line))
  const comments = all.slice(0, above).map((line) => `${shift(line, indent)}\n`)
  const [first = '', ...rest] = all.slice(above)
  const more = rest.length === 0 ? '' : `\n${shift(rest.join('\n'), indent + 2)}`
  return `${comments.join('')}${' '.repeat(indent)}- ${first}${more}\n`
}

// --- the three splices

interface Target {
  readonly node: Collection
  readonly pair: Pair | undefined
}

/** Puts an entry in before the one at `index`, or at the end. */
function insert(
  text: string,
  { node, pair }: Target,
  index: number,
  written: Written,
  spaced = false,
): string {
  const entries = entriesOf(text, node)
  const isList = isSeq(node)
  const next = entries[index]
  const last = entries.at(-1)

  if (node.flow && (last !== undefined || pair === undefined)) {
    const [start, stop] = range(node) as readonly [number, number, number]
    if (last === undefined) {
      const body = flowText(written)
      return splice(text, start + 1, stop - 1, isList ? body : ` ${body} `)
    }
    const anchor = next ?? last
    const own = leads(text, anchor.start)
    const gap = own ? `\n${' '.repeat(column(text, anchor.start))}` : ' '
    if (next !== undefined)
      return splice(text, next.start, next.start, `${flowText(written)},${gap}`)
    const comma = /^\s*,/.exec(text.slice(last.end, stop - 1))
    if (!own) return splice(text, last.end, last.end, `, ${flowText(written)}`)
    // Behind a comment of the last entry, which stays beside it.
    const behind = last.end + (comma?.[0].length ?? 0)
    const rest = lineEnd(text, behind) - 1
    const end = rest < stop - 1 && isComment(text.slice(behind, rest)) ? rest : behind
    const added = splice(text, end, end, `${gap}${flowText(written)}${comma ? ',' : ''}`)
    return comma ? added : splice(added, last.end, last.end, ',')
  }

  if (last === undefined) {
    // An empty `[]` or `{}` behind a key becomes a block under it.
    const [start, stop] = range(node) as readonly [number, number, number]
    const keyStart = (range(pair?.key) as readonly [number, number, number])[0]
    let from = start
    while (text[from - 1] === ' ') from -= 1
    const bare = splice(text, from, stop)
    const under = lineEnd(bare, from)
    const head = under === bare.length && !bare.endsWith('\n') ? `${bare}\n` : bare
    const indent = column(text, keyStart) + 2
    const block = blockText(written, indent, isList, false)
    return splice(head, lineEnd(head, from), lineEnd(head, from), block)
  }

  const indent = column(text, last.start)
  const flow = isList && node.items.every((item) => (item as Ranged).flow === true)
  const block = blockText(written, indent, isList, flow)
  const gap = spaced || apart(text, entries) ? '\n' : ''
  if (next !== undefined) {
    const { from } = lines(text, next)
    return splice(text, from, from, block + gap)
  }
  const { to } = lines(text, last)
  const newline = to > 0 && text[to - 1] !== '\n' ? '\n' : ''
  return splice(text, to, to, newline + gap + block)
}

/** Takes the entry at `index` out. */
function cut(text: string, { node, pair }: Target, index: number): string {
  const entries = entriesOf(text, node)
  const own = entries[index] as Entry
  const before = entries[index - 1]
  const next = entries[index + 1]

  if (node.flow) {
    const [start, stop] = range(node) as readonly [number, number, number]
    if (entries.length === 1) return splice(text, start + 1, stop - 1)
    const around = text.slice(before?.end ?? own.start, next?.start ?? own.end)
    if (!around.includes('\n') && !around.includes('#')) {
      return next
        ? splice(text, own.start, next.start)
        : splice(text, (before as Entry).end, own.end)
    }
    const comma = /^[ \t]*,[ \t]*/.exec(text.slice(own.end))
    let out = splice(text, own.start, own.end + (comma?.[0].length ?? 0))
    const from = lineStart(out, own.start)
    if (isBlank(lineAt(out, from))) out = splice(out, from, lineEnd(out, from))
    if (comma || next || !before) return out
    const trailing = /^\s*,/.exec(out.slice(before.end))
    return trailing ? splice(out, before.end, before.end + trailing[0].length) : out
  }

  // The first key of a list item shares its line with the dash: the next key moves up to it.
  if (!leads(text, own.start)) {
    if (next === undefined) throw new PatchError(`the only key of an entry: ${BY_HAND}`)
    // Up to the next key, or to the comments that stand above it.
    const after = own.end + (text.slice(own.end).length - text.slice(own.end).trimStart().length)
    return splice(text, own.start, after)
  }
  let { from, to } = lines(text, own)
  if (entries.length === 1) {
    if (pair === undefined) throw new PatchError(`the last entry of the file: ${BY_HAND}`)
    const [, keyEnd] = range(pair.key) as readonly [number, number, number]
    const colon = text.indexOf(':', keyEnd) + 1
    return splice(splice(text, from, to), colon, colon, isSeq(node) ? ' []' : ' {}')
  }
  // A blank line goes only where it would be left doubled, or at an edge of the list with nothing to set apart.
  const above = from > 0 ? lineStart(text, from - 1) : undefined
  const blankAbove = above !== undefined && isBlank(lineAt(text, above))
  const blankBelow = to < text.length && isBlank(lineAt(text, to))
  if (blankBelow && (blankAbove || before === undefined)) to = lineEnd(text, to)
  else if (blankAbove && next === undefined) from = above
  return splice(text, from, to)
}

/** Writes another value behind a key that is there. */
function replace(text: string, map: YAMLMap, pair: Pair, value: unknown): string {
  const [, keyEnd] = range(pair.key) as readonly [number, number, number]
  const old = pair.value as (Ranged & { type?: string }) | null
  const colon = text.indexOf(':', keyEnd) + 1
  if (empty(old)) return splice(text, colon, colon, ` ${inline(value)}`)
  const [start] = range(old) as readonly [number, number, number]
  const end = contentEnd(text, old)
  if ((isMap(old) || isSeq(old)) && !old.flow) {
    const nested = typeof value === 'object' && value !== null && Object.keys(value).length > 0
    if (!nested) return splice(text, colon, end, ` ${inline(value)}`)
    const indent = column(text, start)
    const written = stringify(value, ONE_LINE).trimEnd()
    return splice(text, start - indent, end, shift(written, indent))
  }
  const style = (old as { type?: string }).type
  const quote = style === 'QUOTE_SINGLE' || style === 'QUOTE_DOUBLE' ? style : undefined
  // A block scalar ends behind its last line, and what replaces it goes beside the key.
  const block = style === 'BLOCK_LITERAL' || style === 'BLOCK_FOLDED'
  if (block) return splice(text, colon, end, ` ${inline(value)}`)
  const space = map.flow && text[start - 1] === ':' ? ' ' : ''
  return splice(text, start, end, space + inline(value, quote))
}

// --- the operations

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  const keys = Object.keys(a)
  return (
    Array.isArray(a) === Array.isArray(b) &&
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && same((a as Data)[key], (b as Data)[key]))
  )
}

/** Where in its list an entry goes, by `before` and `after`. */
function position(
  items: unknown[],
  of: Kind,
  { before, after }: { before?: string | undefined; after?: string | undefined },
) {
  if (before !== undefined && after !== undefined) throw new PatchError('before or after, not both')
  const named = before ?? after
  if (named === undefined) return items.length
  const index = items.indexOf(named)
  if (index === -1) throw new PatchError(`there is no ${of} ${named} in that place`)
  return before === undefined ? index + 1 : index
}

function idsOf(data: unknown, path: Path, of: Kind): unknown[] {
  const value = at(data, path)
  return of === 'source'
    ? Object.keys(record(value))
    : list(value).map((item) => record(item)['id'])
}

/** The entry to add, as it is written into the data and into the file. */
function added(operation: Extract<Operation, { op: 'add' }>): {
  id: string
  key?: string
  value: Data
} {
  const { kind: of, id, value } = operation
  if (of === 'source') {
    if (id === undefined) throw new PatchError('a new source needs an id')
    return { id, key: id, value }
  }
  const own = value['id']
  if (typeof own !== 'string') throw new PatchError(`a new ${of} needs an id in its value`)
  if (id !== undefined && id !== own) throw new PatchError(`two ids: ${id} and ${own}`)
  return { id: own, value }
}

function add(file: File, operation: Extract<Operation, { op: 'add' }>) {
  const { kind: of } = operation
  const { id, key, value } = added(operation)
  const taken =
    of === 'source' ? idsOf(file.data, ['sources'], of) : all(file.data, of).map((one) => one.id)
  if (taken.includes(id)) throw new PatchError(`there is a ${of} ${id} already`)
  const path = containerPath(file.data, of, operation.in)
  const target = collectionAt(file, path)
  const index = position(idsOf(file.data, path, of), of, operation)
  const data = structuredClone(file.data)
  if (of === 'source') record(at(data, path))[id] = value
  else list(at(data, path)).splice(index, 0, value)
  const written = key === undefined ? { value } : { key, value }
  return { text: insert(file.text, target, index, written), data }
}

function remove(file: File, of: Kind, id: string) {
  const path = find(file.data, of, id)
  const holder = path.slice(0, -1)
  const index = idsOf(file.data, holder, of).indexOf(id)
  const data = structuredClone(file.data)
  if (of === 'source') delete record(at(data, holder))[id]
  else list(at(data, holder)).splice(index, 1)
  return { text: cut(file.text, collectionAt(file, holder), index), data }
}

/** The lines of an entry as they are, moved to the depth of where they go. */
function lift(file: File, from: Target, index: number, to: Target): Written {
  const { text } = file
  const entry = entriesOf(text, from.node)[index] as Entry
  const isList = isSeq(from.node)
  const toFlow = to.node.flow === true && entriesOf(text, to.node).length > 0
  if (from.node.flow) {
    return { raw: text.slice(entry.start, entry.end) }
  }
  const { from: start, to: stop } = lines(text, entry)
  const indent = column(text, entry.start)
  const taken = text.slice(start, stop).trimEnd()
  const body = isList
    ? taken.slice(0, entry.start - start) + '  ' + taken.slice(entry.start - start + 2)
    : taken
  const moved = body.replace(new RegExp(`^ {0,${indent + (isList ? 2 : 0)}}`, 'gm'), '')
  if (!toFlow) return { raw: moved }
  if (/(^|\s)#/.test(moved))
    throw new PatchError(`a comment cannot move between brackets: ${BY_HAND}`)
  const node = isList ? (from.node as YAMLSeq).items[index] : undefined
  return {
    raw: (node as Ranged | undefined)?.flow ? moved.trim() : inline(parseDocument(moved).toJS()),
  }
}

function move(file: File, operation: Extract<Operation, { op: 'move' }>) {
  const { kind: of, id } = operation
  if (operation.before === id || operation.after === id)
    throw new PatchError(`${id} cannot move beside itself`)
  const path = find(file.data, of, id)
  const holder = path.slice(0, -1)
  const parent =
    operation.in === undefined && (of === 'section' || of === 'widget')
      ? holder.slice(0, -1).reduce<unknown>((value, key) => at(value, [key]), file.data)
      : undefined
  const into = operation.in ?? (parent === undefined ? undefined : String(record(parent)['id']))
  const target = containerPath(file.data, of, into)
  const index = idsOf(file.data, holder, of).indexOf(id)
  const taken = at(file.data, path)
  const written = lift(file, collectionAt(file, holder), index, collectionAt(file, target))

  const data = structuredClone(file.data)
  // Found before the entry leaves its list, which may shift the path of the list it goes to.
  const destination = at(data, target)
  if (of === 'source') delete record(at(data, holder))[id]
  else list(at(data, holder)).splice(index, 1)

  // Read before the entry leaves: a list of two that stood apart still does.
  const origin = collectionAt(file, target).node
  const spaced = !origin.flow && apart(file.text, entriesOf(file.text, origin))
  const without = cut(file.text, collectionAt(file, holder), index)
  const after = read(without)
  const now = containerPath(after.data, of, into)
  const place = position(idsOf(after.data, now, of), of, operation)
  if (of === 'source') record(destination)[id] = taken
  else list(destination).splice(place, 0, taken)
  return { text: insert(without, collectionAt(after, now), place, written, spaced), data }
}

function set(file: File, { kind: of, id, value }: Extract<Operation, { op: 'set' }>) {
  const path = find(file.data, of, id)
  const data = structuredClone(file.data)
  const entry = record(at(data, path))
  let text = file.text
  for (const [key, next] of Object.entries(value)) {
    if (key === 'id') throw new PatchError('an id cannot be set: remove the entry and add it anew')
    if (key === 'sections' || key === 'widgets') {
      throw new PatchError(`${key} are changed one by one, with add, move and remove`)
    }
    const current = read(text)
    const { node, pair } = collectionAt(current, path)
    const map = node as YAMLMap
    const index = map.items.findIndex((item) => keyOf(item) === key)
    const found = map.items[index]
    if (next === null) {
      if (found !== undefined) text = cut(text, { node, pair }, index)
      delete entry[key]
      continue
    }
    if (found === undefined)
      text = insert(text, { node, pair }, map.items.length, { key, value: next })
    else if (!same(entry[key], next)) text = replace(text, map, found, next)
    entry[key] = next
  }
  return { text, data }
}

function one(file: File, operation: Operation): { text: string; data: unknown } {
  if (operation.op === 'add') return add(file, operation)
  if (operation.op === 'remove') return remove(file, operation.kind, operation.id)
  if (operation.op === 'move') return move(file, operation)
  return set(file, operation)
}

/** The text of dashboard.yaml after the patch. Throws a PatchError, and then nothing of it is done. */
export function patchText(text: string, patch: Patch): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  let current = text.replaceAll('\r\n', '\n')
  for (const [number, operation] of patch.entries()) {
    try {
      const next = one(read(current), operation)
      if (!same(read(next.text).data, next.data)) {
        throw new PatchError(`it cannot be written without changing something else: ${BY_HAND}`)
      }
      current = next.text
    } catch (error) {
      if (!(error instanceof PatchError)) throw error
      throw new PatchError(
        `operation ${number + 1} (${operation.op} ${operation.kind}): ${error.message}`,
      )
    }
  }
  return eol === '\n' ? current : current.replaceAll('\n', eol)
}
