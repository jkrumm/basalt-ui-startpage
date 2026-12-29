/** The samples of a text in the Prometheus exposition format. A line that is none is skipped. */
export interface Sample {
  readonly name: string
  readonly labels: Readonly<Record<string, string>>
  readonly value: number
}

const LINE = /^([a-zA-Z_:][a-zA-Z0-9_:]*)\{(.*)\}\s+(\S+)/
const LABEL = /([a-zA-Z_][a-zA-Z0-9_]*)="((?:\\.|[^"\\])*)"/g

const unescaped = (value: string) =>
  value.replace(/\\(.)/g, (_match, char: string) => (char === 'n' ? '\n' : char))

/** Only samples with labels: a monitor has them all. */
export function samplesOf(text: string): Sample[] {
  return text.split('\n').flatMap((line): Sample[] => {
    const [, name, inside, value] = LINE.exec(line) ?? []
    if (name === undefined || inside === undefined) return []
    const labels = Object.fromEntries(
      [...inside.matchAll(LABEL)].map(([, key, raw]) => [key, unescaped(raw ?? '')]),
    )
    return [{ name, labels, value: Number(value) }]
  })
}
