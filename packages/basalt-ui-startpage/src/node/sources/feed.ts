/**
 * Many RSS and Atom feeds as one list, newest first. An address is public and written in dashboard.yaml; a private one
 * is a path on a connection. What a feed says is drawn as text, and only an http or https link survives.
 */
import { isIP } from 'node:net'
import { decodeHTML } from 'entities'
import { DomUtils, parseDocument } from 'htmlparser2'
import { z } from 'zod'
import { defineSource, isWebLink } from '../../core/index.ts'
import type { GuardedHttp, ListItem } from '../../core/index.ts'
import { addressRefusal, onConnection } from '../guarded-fetch.ts'
import { feedSettings, PER_FEED_MAX, sourceSpecs } from '../../core/sources.ts'

const TEXT_MAX = 300
/** What of a text is looked at at all. */
const RAW_MAX = 10_000
/** Of the time of one read, what each feed gets: the rest is left to answer with what came. */
const FEED_SHARE = 0.8

const PRIVATE_NAME = /(^[^.]*|\.(localhost|local|lan|internal|home\.arpa))$/
const HINT = 'declare it as a connection in connections.yaml, name it in use and give the path here'

/** Why a written address may not be a public feed, as far as the address alone says it. */
function refusal(address: string): string | undefined {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return 'is not an address'
  }
  if (url.username !== '' || url.password !== '') return 'must hold no user or password'
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (isIP(host) !== 0) {
    const refused = addressRefusal(host, true)
    return refused === undefined ? undefined : `${refused.split(':')[0]}: ${HINT}`
  }
  return PRIVATE_NAME.test(host) ? `a private address is refused here: ${HINT}` : undefined
}

const addressSchema = z
  .string()
  .regex(/^(\/|[Hh][Tt][Tt][Pp][Ss]?:\/\/)\S*$/, 'must be an http or https address, or a path')
  .superRefine((address, context) => {
    if (address.startsWith('/')) return
    const message = refusal(address)
    if (message !== undefined) context.addIssue({ code: 'custom', message })
  })

const settings = feedSettings(addressSchema)

// --- reading a document

type Element = ReturnType<typeof DomUtils.findAll>[number]
type Node = NonNullable<ReturnType<typeof DomUtils.getChildren>>[number]

const isElement = (node: Node): node is Element => 'attribs' in node

function childrenOf(element: Element, name: string): Element[] {
  return (DomUtils.getChildren(element) ?? [])
    .filter(isElement)
    .filter((node) => node.name === name)
}

function child(element: Element, ...names: string[]): Element | undefined {
  for (const name of names) {
    const [found] = childrenOf(element, name)
    if (found !== undefined) return found
  }
  return undefined
}

function textOf(element: Element | undefined): string {
  return element === undefined ? '' : DomUtils.textContent(element).trim()
}

// --- text

const HTML_TAGS =
  'a|abbr|address|article|aside|audio|b|bdi|bdo|blockquote|body|br|button|caption|cite|code|col|data|dd|del|details|dfn|dialog|div|dl|dt|em|embed|fieldset|figcaption|figure|font|footer|form|h[1-6]|head|header|hr|html|i|iframe|img|input|ins|kbd|label|li|link|main|mark|math|meta|nav|noscript|object|ol|option|p|picture|pre|q|rp|rt|ruby|s|samp|script|section|select|small|source|span|strike|strong|style|sub|summary|sup|svg|table|tbody|td|template|textarea|tfoot|th|thead|time|tr|tt|u|ul|var|video|wbr'
// A tag is HTML by its name, so that `List<T>` in the title of a release stays as it is.
const HIDDEN = /<(script|style)(?=[\s/>])[^>]*>[\s\S]*?(<\/\1\s*>|$)/gi
const TAG = new RegExp(`<!--[\\s\\S]*?-->|</?(${HTML_TAGS})(?=[\\s/>])[^<>]*>`, 'gi')
// Control characters and the marks that turn the direction of the text around.
const UNSEEN = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu

/** One line of text. `html`: the text is HTML, its entities still written out. */
function plain(raw: string, html: boolean): string {
  const text = raw.slice(0, RAW_MAX)
  const line = (html ? decodeHTML(text) : text)
    .replace(HIDDEN, ' ')
    .replace(TAG, '')
    .replace(/\s+/g, ' ')
    .replace(UNSEEN, '')
    .trim()
  // By code points, so that no character is cut in half.
  return line.length > TEXT_MAX
    ? `${Array.from(line)
        .slice(0, TEXT_MAX - 1)
        .join('')}…`
    : line
}

function titleOf(element: Element | undefined, atom: boolean): string {
  if (element === undefined) return ''
  // RSS does not say what a title holds, and most hold HTML. Atom says it, and left out means text.
  return plain(textOf(element), !atom || element.attribs['type'] === 'html')
}

/** An http or https address, a relative one read from the address of the feed. */
function webLink(value: string | undefined, base: string | undefined): string | undefined {
  if (value === undefined || value.trim() === '') return undefined
  try {
    const { href } = new URL(value.trim(), base)
    return isWebLink(href) ? href : undefined
  } catch {
    return undefined
  }
}

function timeOf(value: string): string | undefined {
  const date = new Date(value)
  const year = date.getUTCFullYear()
  return year >= 1970 && year <= 9999 ? date.toISOString() : undefined
}

function imageOf(entry: Element, base: string | undefined): string | undefined {
  const group = child(entry, 'media:group') ?? entry
  const content = childrenOf(group, 'media:content').find(
    (each) => each.attribs['medium'] === 'image' || each.attribs['type']?.startsWith('image/'),
  )
  const enclosure = childrenOf(entry, 'enclosure').find((each) =>
    each.attribs['type']?.startsWith('image/'),
  )
  const thumbnail = child(group, 'media:thumbnail')
  const named = (thumbnail ?? content ?? enclosure)?.attribs['url']
  return webLink(named ?? inlineImage(entry), base)
}

// An `img` tag with its address; one of a single pixel only counts the readers.
const INLINE_IMAGE = /<img(?![^>]*\s(?:width|height)=["']?1["'\s/>])[^>]*?\ssrc=["']([^"']+)["']/i

/** Many feeds name a picture only inside the text of an entry: the first one there. */
function inlineImage(entry: Element): string | undefined {
  const html = ['content:encoded', 'content', 'description', 'summary']
    .map((name) => textOf(child(entry, name)))
    .find((text) => text.includes('<img'))
  const src = INLINE_IMAGE.exec(html?.slice(0, RAW_MAX) ?? '')?.[1]
  return src === undefined ? undefined : decodeHTML(src)
}

/** One entry of a feed, before the feeds are merged. */
interface Entry {
  readonly item: ListItem
  readonly feed: string
}

function entryOf(
  entry: Element,
  { atom, feed, base, name }: { atom: boolean; feed: string; base?: string; name: string },
): Entry | undefined {
  const links = childrenOf(entry, 'link')
  const alternate = links.find((link) => (link.attribs['rel'] ?? 'alternate') === 'alternate')
  const guid = child(entry, atom ? 'id' : 'guid')
  const written = atom ? alternate?.attribs['href'] : textOf(links[0])
  // An RSS guid is the address of the entry unless it says otherwise.
  const permalink = !atom && guid?.attribs['isPermaLink'] !== 'false' ? textOf(guid) : ''
  const link =
    webLink(written, base) ?? (isWebLink(permalink) ? webLink(permalink, base) : undefined)

  const label =
    titleOf(child(entry, 'title'), atom) || titleOf(child(entry, 'description', 'summary'), atom)
  if (label === '') return undefined
  const date = textOf(
    child(entry, ...(atom ? ['published', 'updated'] : ['pubDate', 'dc:date', 'published'])),
  )
  const at = timeOf(date)
  const image = imageOf(entry, base)
  const own = textOf(guid)
  // A guid that is no address says nothing outside its own feed.
  const id = own.includes(':') ? own : `${feed}#${own || link || `${label} ${date}`}`
  return {
    feed,
    item: {
      id: id.slice(0, 2000),
      label,
      ...(name !== '' && { detail: name }),
      ...(link !== undefined && { link }),
      ...(at !== undefined && { at }),
      ...(image !== undefined && { image }),
    },
  }
}

const newestFirst = (a: Entry, b: Entry) => (b.item.at ?? '').localeCompare(a.item.at ?? '')

/** The entries of an RSS 2, RSS 1 or Atom document, newest first. Throws on anything else. */
export function readFeed(text: string, feed: string, base?: string): Entry[] {
  const document = parseDocument(text, { xmlMode: true })
  const root = (DomUtils.getChildren(document) ?? [])
    .filter(isElement)
    .find((node) => ['rss', 'feed', 'rdf:RDF'].includes(node.name))
  if (root === undefined) throw new Error('the answer is not an RSS or Atom feed')
  // The parser reads a document that was cut off as if it were whole.
  if (!text.includes(`</${root.name}`)) throw new Error('the feed is cut off')
  const atom = root.name === 'feed'
  const channel = atom ? root : (child(root, 'channel') ?? root)
  // RSS 1 has its items beside the channel, not in it.
  const holder = root.name === 'rdf:RDF' ? root : channel
  const name = titleOf(child(channel, 'title'), atom)
  return childrenOf(holder, atom ? 'entry' : 'item')
    .map((entry) => entryOf(entry, { atom, feed, name, ...(base !== undefined && { base }) }))
    .filter((entry) => entry !== undefined)
    .toSorted(newestFirst)
    .slice(0, PER_FEED_MAX)
}

/** One list of the feeds: newest first, an entry that two feeds hold once. */
function merged(feeds: readonly (readonly Entry[])[], limit: number): ListItem[] {
  const ids = new Set<string>()
  const links = new Map<string, string>()
  const items: ListItem[] = []
  for (const { item, feed } of feeds.flat().toSorted(newestFirst)) {
    const { id, link } = item
    const elsewhere = link !== undefined && (links.get(link) ?? feed) !== feed
    if (ids.has(id) || elsewhere) continue
    ids.add(id)
    if (link !== undefined) links.set(link, feed)
    items.push(item)
    if (items.length === limit) break
  }
  return items
}

// --- the source

/** What the last read of a feed left: its entries, and how to ask whether it changed. In memory alone. */
interface Cached {
  readonly entries: readonly Entry[]
  readonly etag: string | null
  readonly modified: string | null
}

const ACCEPT = 'application/atom+xml, application/rss+xml, application/xml;q=0.9, */*;q=0.8'

export function createFeedSource() {
  const cache = new Map<string, Cached>()

  async function readOne(
    http: GuardedHttp,
    address: string,
    key: string,
    base: string | undefined,
    signal: AbortSignal,
  ): Promise<readonly Entry[]> {
    const before = cache.get(key)
    const answer = await http(address, {
      signal,
      headers: {
        accept: ACCEPT,
        'user-agent': 'basalt-ui-startpage',
        ...(before?.etag && { 'if-none-match': before.etag }),
        ...(before?.modified && { 'if-modified-since': before.modified }),
      },
    })
    if (answer.status === 304 && before !== undefined) return before.entries
    if (answer.status < 200 || answer.status >= 300) {
      throw new Error(`the address answered ${answer.status}`)
    }
    const entries = readFeed(await answer.text(), address, base)
    cache.set(key, {
      entries,
      etag: answer.headers.get('etag'),
      modified: answer.headers.get('last-modified'),
    })
    return entries
  }

  return defineSource({
    type: 'feed',
    shapes: sourceSpecs.feed.shapes,
    connection: { types: ['http'], optional: true },
    settings,
    every: '15m',
    example: {
      type: 'feed',
      feeds: ['https://news.example.com/feed.xml', 'https://releases.example.com/releases.atom'],
    },
    origins: ({ feeds }) =>
      feeds.filter((feed) => !feed.startsWith('/')).map((feed) => new URL(feed).origin),
    async fetch(context) {
      const { http, settings: chosen, connection, timeoutMs, partial } = context
      const { feeds, limit, perFeed } = chosen
      const url = connection?.type === 'command' ? undefined : connection?.url
      if (url === undefined && feeds.some((feed) => feed.startsWith('/'))) {
        throw new Error('a feed given as a path needs use: a connection of type http')
      }
      const results = await Promise.all(
        feeds.map(async (address) => {
          const path = address.startsWith('/')
          const key = path ? `${url} ${address}` : address
          const signal = AbortSignal.timeout(Math.ceil(timeoutMs * FEED_SHARE))
          try {
            // A path has a connection, checked above.
            const base = path ? onConnection(new URL(url as string), address).href : address
            const entries = await readOne(http, address, key, base, signal)
            return { entries, failure: undefined }
          } catch (failure) {
            // A feed that does not answer keeps what it said last.
            return { entries: cache.get(key)?.entries ?? [], failure }
          }
        }),
      )
      // A feed is named by its place in the list: its address is a setting.
      const failures = results.flatMap(({ failure }, index) => {
        if (failure === undefined) return []
        const why = failure instanceof Error ? failure.message : 'it failed'
        return [`feed ${index + 1}: ${why}`]
      })
      if (failures.length === feeds.length) {
        throw new Error(`no feed could be read: ${failures.join('; ')}`)
      }
      if (failures.length > 0) {
        partial(`${failures.length} of ${feeds.length} feeds not read: ${failures.join('; ')}`)
      }
      return merged(
        results.map((result) => result.entries.slice(0, perFeed)),
        limit,
      )
    },
  })
}

export const feedSource = createFeedSource()
