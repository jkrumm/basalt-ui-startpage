import manifest from '../../package.json' with { type: 'json' }

export interface Outcome {
  code: number
  stdout: string
  stderr: string
}

const USAGE = `usage: startpage --help | --version
`

/** The command line as a function: JSON errors on stderr, never a prompt (docs/concept.md, For agents). */
export function run(argv: readonly string[]): Outcome {
  const [verb] = argv
  if (verb === '--version') return { code: 0, stdout: `${manifest.version}\n`, stderr: '' }
  if (verb === undefined || verb === '--help') return { code: 0, stdout: USAGE, stderr: '' }
  const error = { kind: 'usage', message: `unknown verb: ${verb}`, fix: 'startpage --help' }
  return { code: 2, stdout: '', stderr: `${JSON.stringify({ error })}\n` }
}
