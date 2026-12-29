import { parseArgs } from 'node:util'
import manifest from '../../package.json' with { type: 'json' }
import { apply } from './apply.ts'
import { build } from './build.ts'
import { check } from './check.ts'
import type { Env } from './check.ts'
import { history } from './history.ts'
import { EXIT, failure } from './output.ts'
import type { Format, Outcome } from './output.ts'
import { KINDS, list, schema, SCHEMA_FILES } from './schema.ts'
import { show } from './show.ts'
import { undo } from './undo.ts'

const COMMON = `  --format plain|json  plain is the default; json is one document on stdout
exit: 0 done, 1 the page has problems, 2 wrong usage, 3 it could not run
`
const FOLDER = `The page is in $STARTPAGE_DIR, else ~/.config/basalt-startpage.
`

const HELP = {
  usage: `usage: startpage <verb> [--help] | --version
  schema   the JSON Schema of dashboard.yaml and connections.yaml
  list     what can be written: sources, widgets and shapes, with examples
  show     the page as it is, with ids and the state of each source
  check    find what is wrong before anyone sees it
  build    write dashboard.yaml from dashboard.ts, its types checked
  apply    change the page by id, keeping every other line as it is
  history  the accepted versions, edits by hand included
  undo     bring an earlier version back
${FOLDER}${COMMON}`,
  schema: `usage: startpage schema [dashboard|connections]
Prints the JSON Schema of the two files, or of one.
${COMMON}`,
  list: `usage: startpage list [sources|widgets|shapes]
Each type with its keys and a whole example file that passes check.
Without a name, all three.
${COMMON}`,
  show: `usage: startpage show [--url <address>]
Pages, sections and widgets with their ids, and each source with the state the
running server has. The address is --url, else STARTPAGE_HOST and PORT, else
port 7750 on loopback. STARTPAGE_TOKEN is sent to loopback and to a host named
in STARTPAGE_HOST or STARTPAGE_ALLOWED_HOSTS only.
${FOLDER}${COMMON}`,
  check: `usage: startpage check [--live]
Parses both files and checks references and shapes. No secret is read.
  --live  also reads the secrets and calls each source once
${FOLDER}${COMMON}`,
  build: `usage: startpage build
Type-checks dashboard.ts, runs it, checks the page as check does and writes
dashboard.yaml. With any problem nothing is written. The file is
  import { defineDashboard } from 'basalt-ui-startpage/config'
  export default defineDashboard({ sources: {...}, pages: [...] })
with the keys of dashboard.yaml without apiVersion. It imports nothing else.
apply refuses a built dashboard.yaml; undo brings back both files.
${FOLDER}${COMMON}`,
  apply: `usage: startpage apply <patch.json> --rev <revision> [--dry-run]
Changes dashboard.yaml by id. Lines it does not touch stay as they are. The
result is checked first and written only without problems. --rev is the
revision the patch was written for, rev of show or check with --format json; a
newer file is refused.
connections.yaml is never written.
The patch is a list of operations; kind is source, page, section or widget:
  {"op":"add","kind":"source","id":"notes","value":{"type":"file","path":"~/notes.json","shape":"list"}}
  {"op":"add","kind":"widget","in":"main","after":"clock","value":{"id":"notes","type":"list","source":"notes"}}
  {"op":"set","kind":"widget","id":"notes","value":{"title":"Notes","link":null}}
  {"op":"move","kind":"widget","id":"notes","in":"side","before":"search"}
  {"op":"remove","kind":"source","id":"old"}
in names the page of a section or the section of a widget. set changes the keys
it names and null takes one out. Without before or after an entry goes last.
${FOLDER}${COMMON}`,
  history: `usage: startpage history
Revision, time and writer (hand, apply, build or undo) of each kept version, newest
first. 200 are kept in STARTPAGE_STATE_DIR, else the state folder of the server;
a running server notes edits by hand.
${FOLDER}${COMMON}`,
  undo: `usage: startpage undo [<revision>]
Writes the version before the present one as a new version; again goes one
further back. With a revision of history, that one.
${FOLDER}${COMMON}`,
}

type Verb = Exclude<keyof typeof HELP, 'usage'>

/** The options of each verb beside --format and --help. */
const OPTIONS: Record<Verb, readonly string[]> = {
  schema: [],
  list: [],
  show: ['url'],
  check: ['live'],
  build: [],
  apply: ['rev', 'dry-run'],
  history: [],
  undo: [],
}

/** The one word a verb may be followed by: one of these, or any. */
const WORDS: Record<Verb, readonly string[] | 'any'> = {
  schema: SCHEMA_FILES,
  list: KINDS,
  show: [],
  check: [],
  build: [],
  apply: 'any',
  history: [],
  undo: 'any',
}

function isVerb(word: string): word is Verb {
  return Object.hasOwn(OPTIONS, word)
}

function done(stdout: string): Outcome {
  return { code: EXIT.ok, stdout, stderr: '' }
}

function usage(message: string, verb?: Verb): Outcome {
  const fix = verb === undefined ? 'startpage --help' : `startpage ${verb} --help`
  return failure(EXIT.usage, { kind: 'usage', message, fix })
}

function parse(args: readonly string[]) {
  return parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      format: { type: 'string', default: 'plain' },
      help: { type: 'boolean', default: false },
      live: { type: 'boolean' },
      url: { type: 'string' },
      rev: { type: 'string' },
      'dry-run': { type: 'boolean' },
    },
  })
}

async function runVerb(verb: Verb, args: readonly string[], env: Env): Promise<Outcome> {
  let parsed: ReturnType<typeof parse>
  try {
    parsed = parse(args)
  } catch (error) {
    // The first sentence; the rest is advice about `--`.
    const [message = 'wrong arguments'] = (error as Error).message.split('. ')
    return usage(message, verb)
  }
  const { values, positionals } = parsed
  if (values.help) return done(HELP[verb])

  const { format, help: _, ...own } = values
  if (format !== 'plain' && format !== 'json') return usage('--format is plain or json', verb)
  const stray = Object.keys(own).find((name) => !OPTIONS[verb].includes(name))
  if (stray !== undefined) return usage(`${verb} takes no --${stray}`, verb)
  const [word, extra] = positionals
  const words = WORDS[verb]
  if (extra !== undefined || (word !== undefined && words !== 'any' && !words.includes(word))) {
    return usage(`${verb} does not take: ${extra ?? word}`, verb)
  }

  const as: Format = format
  if (verb === 'schema')
    return schema(
      as,
      SCHEMA_FILES.find((name) => name === word),
    )
  if (verb === 'list')
    return list(
      as,
      KINDS.find((name) => name === word),
    )
  if (verb === 'check') return check(as, env, own.live === true)
  if (verb === 'history') return history(as, env)
  if (verb === 'build') return build(as, env)
  if (verb === 'undo') return undo(as, env, word)
  if (verb === 'apply') {
    if (word === undefined) return usage('apply needs a patch file', verb)
    if (own.rev === undefined)
      return usage('apply needs --rev, the revision check --format json prints', verb)
    return apply(as, env, { path: word, rev: own.rev, dryRun: own['dry-run'] === true })
  }
  if (own.url === undefined) return show(as, env)
  const url = URL.parse(own.url)
  if (url === null || !/^https?:$/.test(url.protocol)) {
    return usage('--url is an http or https address', verb)
  }
  return show(as, env, url)
}

/** The command line as a function: JSON errors on stderr, never a prompt (docs/concept.md, For agents). */
export async function run(argv: readonly string[], env: Env): Promise<Outcome> {
  const [verb, ...args] = argv
  if (verb === '--version') return done(`${manifest.version}\n`)
  if (verb === undefined || verb === '--help') return done(HELP.usage)
  if (!isVerb(verb)) return usage(`unknown verb: ${verb}`)
  try {
    return await runVerb(verb, args, env)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown failure'
    return failure(EXIT.failed, { kind: 'internal', message, fix: `startpage ${verb} --help` })
  }
}
