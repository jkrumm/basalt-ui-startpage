/**
 * From what an upstream says to the items of a shape, by a JMESPath expression. A map that misses names the keys the
 * answer had at that place, and never a value.
 */
import { compile, TreeInterpreter } from '@jmespath-community/jmespath'
import type { ExpressionNode, JSONValue } from '@jmespath-community/jmespath'
import { z } from 'zod'
import { dataSchemas } from '../../core/index.ts'
import type { Shape, ShapeItem } from '../../core/index.ts'

const LIMITS = { timeoutMs: 2000, maxOutputSize: 100_000 }
const KEYS_SHOWN = 20
const KEY_LENGTH = 40

/** A `map` setting: an expression that can be read. */
export const mapSchema = z
  .string()
  .min(1)
  .superRefine((expression, context) => {
    try {
      compile(expression)
    } catch {
      context.addIssue({ code: 'custom', message: 'is not a JMESPath expression' })
    }
  })
  .describe('A JMESPath expression from the JSON to the list of items')

function run(node: ExpressionNode, value: unknown): unknown {
  return TreeInterpreter.search(node, value as JSONValue, LIMITS)
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function found(value: unknown): string {
  if (Array.isArray(value)) return `a list of ${value.length}`
  if (value === null || value === undefined) return 'nothing'
  if (!isObject(value)) return `a ${typeof value === 'string' ? 'text' : typeof value}`
  const keys = Object.keys(value)
  if (keys.length === 0) return 'an object with no keys'
  const shown = keys.slice(0, KEYS_SHOWN).map((key) => key.slice(0, KEY_LENGTH))
  const more = keys.length > KEYS_SHOWN ? ` and ${keys.length - KEYS_SHOWN} more` : ''
  return `the keys ${shown.join(', ')}${more}`
}

/** The expression as a place in the answer: `data.jobs[]`. */
function placeOf(node: ExpressionNode): string {
  switch (node.type) {
    case 'Field':
      return node.name
    case 'Index':
      return `[${node.value}]`
    case 'Flatten':
      return `${placeOf(node.child)}[]`
    case 'Subexpression':
    case 'Pipe':
      return joined(placeOf(node.left), placeOf(node.right))
    case 'IndexExpression':
      return `${placeOf(node.left)}${placeOf(node.right)}`
    case 'Projection':
    case 'FilterProjection':
      return joined(placeOf(node.left), placeOf(node.right))
    case 'ValueProjection':
      return joined(`${placeOf(node.left)}.*`, placeOf(node.right))
    default:
      return ''
  }
}

function joined(left: string, right: string): string {
  if (left === '' || right === '') return `${left}${right}`
  return right.startsWith('[') ? `${left}${right}` : `${left}.${right}`
}

function at(place: string): string {
  return place === '' ? 'the top' : place
}

const PATHS = ['Field', 'Subexpression', 'IndexExpression']

/**
 * A key a filter compares with a value and no element has: such a filter lets nothing through whatever the data says. A
 * bare `[?error]` asks whether the key is there, so it misses nothing.
 */
function missedCondition(
  condition: ExpressionNode,
  elements: readonly unknown[],
  place: string,
): string | undefined {
  switch (condition.type) {
    case 'Comparator': {
      const { left, right } = condition
      for (const [side, other] of [
        [left, right],
        [right, left],
      ] as const) {
        if (other.type !== 'Literal' || other.value === null || !PATHS.includes(side.type)) continue
        const missed = elements.map((element) => miss(side, element, place, undefined))
        if (missed.every((each) => each !== undefined)) return missed[0]
      }
      return undefined
    }
    case 'AndExpression':
    case 'OrExpression':
      return (
        missedCondition(condition.left, elements, place) ??
        missedCondition(condition.right, elements, place)
      )
    case 'NotExpression':
      return missedCondition(condition.child, elements, place)
    default:
      return undefined
  }
}

/** The first place where the expression asks for something the answer does not have. */
function miss(
  node: ExpressionNode,
  value: unknown,
  place: string,
  key: string | undefined,
): string | undefined {
  const first = (nodes: readonly ExpressionNode[]) => {
    for (const child of nodes) {
      const missed = miss(child, value, place, key)
      if (missed !== undefined) return missed
    }
    return undefined
  }
  switch (node.type) {
    case 'Field':
      if (isObject(value) && Object.hasOwn(value, node.name)) return undefined
      return `no ${node.name} at ${at(place)}, where the answer has ${found(value)}`
    case 'Subexpression':
    case 'IndexExpression':
    case 'Pipe':
      return (
        miss(node.left, value, place, key) ??
        miss(node.right, run(node.left, value), joined(place, placeOf(node.left)), key)
      )
    case 'Projection':
    case 'FilterProjection':
    case 'ValueProjection': {
      const missed = miss(node.left, value, place, key)
      if (missed !== undefined) return missed
      // What a filter lets through, not all it is asked about.
      const list =
        node.type === 'FilterProjection'
          ? run({ ...node, right: { type: 'Identity' } }, value)
          : run(node.left, value)
      const over = node.type === 'ValueProjection' ? isObject(list) : Array.isArray(list)
      const here = joined(place, placeOf(node.left))
      if (!over) return `at ${at(here)} the answer has ${found(list)}`
      const each = here.endsWith('[]') ? here : `${here}[]`
      const elements = Object.values(list as object)
      if (node.type === 'FilterProjection' && elements.length === 0) {
        const all = run(node.left, value) as unknown[]
        return all.length === 0 ? undefined : missedCondition(node.condition, all, each)
      }
      for (const element of elements) {
        const inside = miss(node.right, element, each, key)
        if (inside !== undefined) return inside
      }
      return undefined
    }
    case 'MultiSelectHash': {
      const pairs = node.children.filter((pair) => key === undefined || pair.name === key)
      return first(pairs.map((pair) => pair.value))
    }
    case 'MultiSelectList':
    case 'Function':
      return first(node.children)
    case 'Flatten':
    case 'NotExpression':
      return miss(node.child, value, place, key)
    default:
      return undefined
  }
}

/** A key the answer lacks is null in a map, and an item has no null. */
export function withoutNulls(item: unknown): unknown {
  if (!isObject(item)) return item
  return Object.fromEntries(Object.entries(item).filter(([, value]) => value !== null))
}

/** The items the expression finds in the answer. Throws where they are not of the shape. */
export function mapAnswer<S extends Shape>(
  answer: unknown,
  expression: string,
  shape: S,
): ShapeItem<S>[] {
  const tree = compile(expression)
  let result: unknown
  try {
    result = run(tree, answer)
  } catch (error) {
    // Only the kind of the failure: the rest of the message can quote the answer.
    const kind = error instanceof Error ? error.message.split(':')[0] : undefined
    throw new Error(`the map failed on this answer: ${kind ?? 'unknown'}`)
  }
  if (!Array.isArray(result)) {
    const why = miss(tree, answer, '', undefined) ?? `the answer has ${found(answer)}`
    const what = result === null ? 'nothing' : 'no list'
    throw new Error(`the map gives ${what}: ${why}`)
  }
  // A projection drops what it does not find, so a wrong key in front of it leaves nothing.
  const nothing = result.length === 0 ? miss(tree, answer, '', undefined) : undefined
  if (nothing !== undefined) throw new Error(`the map gives nothing: ${nothing}`)
  const parsed = dataSchemas[shape].safeParse(result.map(withoutNulls))
  if (parsed.success) return parsed.data as ShapeItem<S>[]
  const issue = parsed.error.issues[0]
  const [index, field] = issue?.path ?? []
  const key = typeof field === 'string' ? field : undefined
  // The message of a doubled id quotes it.
  const wrong = issue?.code === 'custom' ? 'two items have one id' : (issue?.message ?? '')
  const where = [typeof index === 'number' ? `item ${index}` : '', key ?? ''].filter(Boolean)
  const missed = key === undefined ? undefined : miss(tree, answer, '', key)
  throw new Error(
    [`the map does not fill the shape ${shape}`, ...where, missed ?? wrong].join(': '),
  )
}
