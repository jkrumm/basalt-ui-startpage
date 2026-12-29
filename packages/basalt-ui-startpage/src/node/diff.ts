/** The changed lines of a text, as a unified diff with three lines around them. */
const AROUND = 3

interface Line {
  readonly mark: ' ' | '-' | '+'
  readonly text: string
}

/** The longest common run of lines, kept; everything else removed and added. */
function compare(a: readonly string[], b: readonly string[]): Line[] {
  const length = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      const below = length[i + 1] as Uint32Array
      const row = length[i] as Uint32Array
      row[j] =
        a[i] === b[j]
          ? (below[j + 1] as number) + 1
          : Math.max(below[j] as number, row[j + 1] as number)
    }
  }
  const out: Line[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ mark: ' ', text: a[i] as string })
      i += 1
      j += 1
    } else if (
      j >= b.length ||
      (i < a.length && (length[i + 1]?.[j] ?? 0) >= (length[i]?.[j + 1] ?? 0))
    ) {
      out.push({ mark: '-', text: a[i] as string })
      i += 1
    } else {
      out.push({ mark: '+', text: b[j] as string })
      j += 1
    }
  }
  return out
}

export function diffText(before: string, after: string): string {
  if (before === after) return ''
  const split = (text: string) => text.replace(/\n$/, '').split('\n')
  const lines = compare(split(before), split(after))
  const near = lines.map((_, i) =>
    lines.slice(Math.max(i - AROUND, 0), i + AROUND + 1).some((line) => line.mark !== ' '),
  )
  let old = 1
  let now = 1
  let out = ''
  for (let i = 0; i < lines.length;) {
    if (!near[i]) {
      old += 1
      now += 1
      i += 1
      continue
    }
    let end = i
    while (near[end]) end += 1
    const hunk = lines.slice(i, end)
    const removed = hunk.filter((entry) => entry.mark !== '+').length
    const added = hunk.filter((entry) => entry.mark !== '-').length
    out += `@@ -${old},${removed} +${now},${added} @@\n`
    out += hunk.map((entry) => `${entry.mark}${entry.text}\n`).join('')
    old += removed
    now += added
    i = end
  }
  return out
}
