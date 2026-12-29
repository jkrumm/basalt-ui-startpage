/**
 * What a typed text leads to: first the apps and links of the page, then the web. A bang (`!docs grid`, or
 * `grid !docs`) sends the rest to the address the configuration gives that word.
 */
import { isWebLink } from '../../core/link.ts'

export type SearchEntry = {
  readonly label: string
  readonly link: string
  readonly icon?: string | undefined
  readonly group?: string | undefined
}

export type Suggestion = SearchEntry & { readonly kind: 'entry' | 'bang' | 'web' }

export type SearchSettings = {
  /** An address with `{query}` in it. */
  readonly engine: string
  readonly bangs: Readonly<Record<string, string>>
}

const MOST = 8

/** A function, so `$` in what was typed means nothing to the replacement. */
function fill(address: string, query: string): string {
  return address.replaceAll('{query}', () => encodeURIComponent(query))
}

/** Lower is better; undefined does not match. */
function rank({ label, link }: SearchEntry, query: string): number | undefined {
  const name = label.toLowerCase()
  if (name.startsWith(query)) return 0
  if (name.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(query))) return 1
  if (name.includes(query)) return 2
  // The host, not the whole address: every link has `https://`.
  const host = link.replace(/^[a-z]+:\/\//i, '').split(/[/?#]/)[0]!
  return host.toLowerCase().includes(query) ? 3 : undefined
}

function bangOf(text: string, bangs: SearchSettings['bangs']) {
  const words = text.split(/\s+/)
  for (const at of [0, words.length - 1]) {
    const word = words[at]!
    if (!word.startsWith('!')) continue
    const name = word.slice(1)
    // `Object.hasOwn`: `!constructor` is no bang.
    if (!Object.hasOwn(bangs, name)) continue
    return { name, address: bangs[name]!, rest: words.toSpliced(at, 1).join(' ') }
  }
  return undefined
}

export function suggest(
  text: string,
  entries: readonly SearchEntry[],
  { engine, bangs }: SearchSettings,
): Suggestion[] {
  const typed = text.trim()
  if (typed === '') return []
  const bang = bangOf(typed, bangs)
  if (bang !== undefined) {
    const label =
      bang.rest === '' ? `Search ${bang.name}` : `Search ${bang.name} for “${bang.rest}”`
    return [{ kind: 'bang', label, link: fill(bang.address, bang.rest) }]
  }
  const query = typed.toLowerCase()
  const seen = new Set<string>()
  const found = entries
    .flatMap((entry) => {
      const at = isWebLink(entry.link) ? rank(entry, query) : undefined
      const key = `${entry.label}\n${entry.link}`
      if (at === undefined || seen.has(key)) return []
      seen.add(key)
      return [{ at, entry }]
    })
    .toSorted((a, b) => a.at - b.at)
    .slice(0, MOST)
  return [
    ...found.map(({ entry }): Suggestion => ({ ...entry, kind: 'entry' })),
    { kind: 'web', label: `Search the web for “${typed}”`, link: fill(engine, typed) },
  ]
}
