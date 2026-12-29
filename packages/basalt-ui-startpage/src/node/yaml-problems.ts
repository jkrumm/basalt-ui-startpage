import { isAlias, isMap, isScalar, isSeq, LineCounter, parseDocument } from 'yaml'
import type { Document, ErrorCode, YAMLError } from 'yaml'
import { CONNECTIONS_FILE } from '../core/index.ts'
import type { ConfigFile, Finding, FindingKind, FindingPath, Problem } from '../core/index.ts'

export interface YamlFile {
  readonly file: ConfigFile
  readonly document: Document
  readonly lines: LineCounter
}

/** The messages of `yaml` quote the source, so a file that holds secrets gets these instead. */
const SYNTAX: Partial<Record<ErrorCode, string>> = {
  BAD_DQ_ESCAPE: 'bad escape in a double quoted string',
  BAD_INDENT: 'wrong indentation',
  BAD_SCALAR_START: 'a value cannot start like this: quote it',
  BLOCK_AS_IMPLICIT_KEY: 'a mapping cannot start here: check the indentation or quote the value',
  DUPLICATE_KEY: 'the same key twice',
  MISSING_CHAR: 'a character is missing, such as a quote, a colon or a bracket',
  MULTILINE_IMPLICIT_KEY: 'a key has to fit on one line: a colon may be missing',
  MULTIPLE_DOCS: 'the file holds more than one document',
  TAB_AS_INDENT: 'a tab cannot indent',
  UNEXPECTED_TOKEN: 'unexpected character',
}

function at(
  source: YamlFile,
  offset: number,
  { kind, message, hint }: { kind: string; message: string; hint: string },
): Problem {
  const { line, col } = source.lines.linePos(offset)
  // An empty file has no line start to count from.
  const position = { line: Math.max(line, 1), column: Math.max(col, 1) }
  return { file: source.file, kind, ...position, message, hint }
}

function syntaxProblem(source: YamlFile, error: YAMLError): Problem {
  const message =
    source.file === CONNECTIONS_FILE
      ? (SYNTAX[error.code] ?? 'this is not valid YAML')
      : error.message
  return at(source, error.pos[0], { kind: 'syntax', message, hint: 'fix the YAML at this place' })
}

/** The document with its value, or the first syntax problem: the ones after it mostly follow from it. */
export function parseYaml(
  file: ConfigFile,
  text: string,
): { source: YamlFile; value: unknown } | { problem: Problem } {
  const lines = new LineCounter()
  // logLevel: a warning of `yaml` quotes the source and would reach the log.
  const document = parseDocument(text, {
    lineCounter: lines,
    prettyErrors: false,
    logLevel: 'error',
  })
  const source = { file, document, lines }
  const [error] = document.errors
  if (error !== undefined) return { problem: syntaxProblem(source, error) }
  try {
    return { source, value: document.toJS() }
  } catch {
    // An alias with no anchor, or too many of them. The message would name what follows the *.
    const problem = { file, kind: 'syntax', message: 'an alias (*name) cannot be resolved' }
    return { problem: { ...problem, hint: 'quote a value that starts with *' } }
  }
}

interface Range {
  readonly range?: readonly [number, number, number] | null | undefined
}

/** The key and the value at `path`, or the deepest of them the file holds. */
function locate({ document }: YamlFile, path: FindingPath) {
  let node: unknown = document.contents
  let key: unknown
  for (const segment of path) {
    const parent = isAlias(node) ? node.resolve(document) : node
    if (isMap(parent)) {
      const pair = parent.items.find(
        (item) => String(isScalar(item.key) ? item.key.value : item.key) === String(segment),
      )
      if (pair === undefined) return { key, node, found: false }
      key = pair.key
      node = pair.value
    } else if (isSeq(parent) && parent.items[Number(segment)] !== undefined) {
      key = undefined
      node = parent.items[Number(segment)]
    } else {
      return { key, node, found: false }
    }
  }
  return { key, node, found: true }
}

/** Findings about the key itself or the whole entry point at its key, those about a value at the value. */
const AT_KEY: ReadonlySet<FindingKind> = new Set([
  'unknown-key',
  'invalid-key',
  'missing-key',
  'missing-reference',
])

const HINTS: Record<FindingKind, string> = {
  'invalid-value': 'change the value',
  'invalid-key': 'rename the key',
  'unknown-key': 'remove it or check its spelling',
  'missing-key': 'add the key here',
  'unknown-type': 'check the spelling of the type',
  'unknown-reference': 'check the spelling of the name',
  'missing-reference': 'add the reference',
  'unexpected-reference': 'remove it',
  'connection-mismatch': 'name a connection of another type',
  'shape-mismatch': 'check the shape',
  'span-over-twelve': 'make the span smaller',
  'doubled-id': 'give it its own id',
}

function offsetOf(value: unknown): number | undefined {
  const range = (value as Range | null | undefined)?.range
  // A key with nothing after it holds an empty value at the next token.
  return range && range[0] !== range[1] ? range[0] : undefined
}

export function findingProblem(source: YamlFile, finding: Finding): Problem {
  const { key, node, found } = locate(source, finding.path)
  const preferKey = !found || AT_KEY.has(finding.kind)
  const offset = preferKey ? (offsetOf(key) ?? offsetOf(node)) : (offsetOf(node) ?? offsetOf(key))
  const { kind, message, hint = HINTS[kind] } = finding
  return at(source, offset ?? 0, { kind, message, hint })
}
