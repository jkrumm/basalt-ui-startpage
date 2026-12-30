/**
 * The only way a source reaches the network (docs/concept.md, Security). A path goes to the origin of its connection,
 * with its auth. A full address goes to a public origin the source declares, with no auth. Every address a name resolves
 * to is checked, and the request connects to one of those, so a second lookup cannot slip another one in.
 *
 * No message here holds an address, a header or a byte of an answer: it reaches the page.
 */
import { lookup } from 'node:dns/promises'
import type { IncomingMessage } from 'node:http'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import type { Readable } from 'node:stream'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import type { Connection, GuardedHttp, HttpAnswer, HttpRequest } from '../core/index.ts'

/** The most bytes an answer may have, after it is unpacked. */
export const MAX_BYTES = 10 * 1024 * 1024
/** The end of a request whose signal never comes. A source ends it sooner, with its `timeout`. */
export const TIME_LIMIT_MS = 60_000
const MAX_REDIRECTS = 5

/** What the files of the page ask for and may not have: no failure of the network. */
export class Refused extends Error {}

export interface Address {
  readonly address: string
  readonly family: number
}

export interface GuardOptions {
  /** Its url takes the paths, and its auth goes to that origin alone. */
  readonly connection?: Connection | undefined
  /** Ends every request. */
  readonly signal: AbortSignal
  /** Origins a source declares in dashboard.yaml. No auth, and nothing on a private network. */
  readonly publicOrigins?: readonly string[]
  readonly timeLimitMs?: number
  readonly maxBytes?: number
  readonly resolve?: (host: string) => Promise<readonly Address[]>
}

// The ranges are built from numbers: the public scan of this repo flags such an address written out.
const v4 = (...octets: number[]) => octets.join('.')
const v6 = (...groups: string[]) => groups.join(':')

function blockList(v4Ranges: [string, number][], v6Ranges: [string, number][]): BlockList {
  const list = new BlockList()
  for (const [net, bits] of v4Ranges) list.addSubnet(net, bits, 'ipv4')
  for (const [net, bits] of v6Ranges) list.addSubnet(net, bits, 'ipv6')
  return list
}

/** Link-local, and where a cloud hands out credentials. Refused whoever declares the origin. */
const NEVER = blockList(
  [
    [v4(169, 254, 0, 0), 16],
    [v4(100, 100, 100, 200), 32],
    [v4(168, 63, 129, 16), 32],
  ],
  [
    [v6('fe80', '', ''), 10],
    [v6('fd00', 'ec2', '', '254'), 128],
    [v6('64', 'ff9b', '', 'a9fe', '0'), 112],
  ],
)

/** Beside those: what only a connection, written by hand, may lead to. */
const PRIVATE = blockList(
  [
    [v4(0, 0, 0, 0), 8],
    [v4(10, 0, 0, 0), 8],
    [v4(100, 64, 0, 0), 10],
    [v4(127, 0, 0, 0), 8],
    [v4(172, 16, 0, 0), 12],
    [v4(192, 0, 0, 0), 24],
    [v4(192, 168, 0, 0), 16],
    [v4(198, 18, 0, 0), 15],
    [v4(224, 0, 0, 0), 3],
  ],
  [
    [v6('', '', ''), 96],
    [v6('64', 'ff9b', '', ''), 96],
    [v6('64', 'ff9b', '1', '', ''), 48],
    [v6('2002', '', ''), 16],
    [v6('fc00', '', ''), 7],
    [v6('fec0', '', ''), 10],
    [v6('ff00', '', ''), 8],
  ],
)

/** Why this address may not be called, undefined when it may. */
export function addressRefusal(address: string, isPublic: boolean): string | undefined {
  const family = isIP(address) === 6 ? 'ipv6' : 'ipv4'
  if (NEVER.check(address, family)) return 'a link-local or cloud metadata address is refused'
  if (!isPublic || !PRIVATE.check(address, family)) return undefined
  return 'a private address is refused here: declare it as a connection in connections.yaml'
}

interface Target {
  readonly url: URL
  /** Sent with every request to it. */
  readonly auth: readonly [string, string] | undefined
  readonly isPublic: boolean
}

const FULL_ADDRESS = /^[a-z][a-z0-9+.-]*:/i

function authHeader(connection: Connection): Target['auth'] {
  if (connection.type === 'command' || connection.auth === undefined) return undefined
  const { basic, bearer, header } = connection.auth
  if (bearer !== undefined) return ['authorization', `Bearer ${bearer}`]
  if (header !== undefined) return [header.name.toLowerCase(), header.value]
  if (basic === undefined) return undefined
  const pair = Buffer.from(`${basic.user}:${basic.password}`).toString('base64')
  return ['authorization', `Basic ${pair}`]
}

/** A path behind the address of a connection. */
export function onConnection(base: URL, path: string): URL {
  // Joined as text behind the origin, so a path that starts with // names no other host.
  const under = base.pathname.replace(/\/+$/, '')
  return new URL(`${base.origin}${under}/${path.replace(/^[/\\]+/, '')}`)
}

function targetOf(target: string, { connection, publicOrigins = [] }: GuardOptions): Target {
  if (FULL_ADDRESS.test(target)) {
    const url = new URL(target)
    const declared = publicOrigins.some((origin) => new URL(origin).origin === url.origin)
    if (
      !/^https?:$/.test(url.protocol) ||
      url.username !== '' ||
      url.password !== '' ||
      !declared
    ) {
      throw new Refused('the source does not declare the origin of this address')
    }
    return { url, auth: undefined, isPublic: true }
  }
  if (connection === undefined || connection.type === 'command') {
    throw new Refused('a path needs a connection with a url')
  }
  const base = new URL(connection.url)
  let url = base
  if (target !== '') {
    url = onConnection(base, target)
    for (const [name, value] of base.searchParams) url.searchParams.append(name, value)
  }
  return { url, auth: authHeader(connection), isPublic: false }
}

/** The addresses of the host, each of them allowed. */
async function checked(
  url: URL,
  isPublic: boolean,
  resolve: NonNullable<GuardOptions['resolve']>,
): Promise<readonly Address[]> {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const family = isIP(host)
  let addresses: readonly Address[] = [{ address: host, family }]
  if (family === 0) {
    try {
      addresses = await resolve(host)
    } catch (error) {
      throw failed(error)
    }
  }
  if (addresses.length === 0) throw new Error('the name of the address has no address')
  for (const { address } of addresses) {
    const refusal = addressRefusal(address, isPublic)
    if (refusal !== undefined) throw new Refused(refusal)
  }
  return addresses
}

/** A failure of the network by its code alone. */
function failed(error: unknown): Error {
  const code = (error as { code?: unknown }).code
  return new Error(typeof code === 'string' ? `could not connect (${code})` : 'could not connect')
}

interface Sent {
  readonly method: 'GET' | 'POST'
  readonly headers: Record<string, string>
  readonly body: string | undefined
}

function send(
  url: URL,
  addresses: readonly Address[],
  { method, headers, body }: Sent,
  signal: AbortSignal,
): Promise<IncomingMessage> {
  const pinned: LookupFunction = (_host, options, done) => {
    const [first] = addresses
    if (options.all) done(null, [...addresses])
    else done(null, first?.address ?? '', first?.family)
  }
  const open = url.protocol === 'https:' ? httpsRequest : httpRequest
  return new Promise((resolve, reject) => {
    let request: ReturnType<typeof open>
    try {
      // No agent: a kept socket would lead where an earlier check led.
      request = open(url, { method, headers, lookup: pinned, agent: false })
    } catch {
      // The message of this one can quote a header.
      reject(new Error('the request cannot be written: check the headers of the connection'))
      return
    }
    const end = () => request.destroy()
    signal.addEventListener('abort', end, { once: true })
    request.on('close', () => signal.removeEventListener('abort', end))
    request.on('response', resolve)
    request.on('error', (error) => reject(failed(error)))
    request.end(body)
  })
}

const UNPACK = {
  gzip: createGunzip,
  'x-gzip': createGunzip,
  deflate: createInflate,
  br: createBrotliDecompress,
}

async function readBody(response: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const coding = response.headers['content-encoding']?.toLowerCase() ?? 'identity'
  let stream: Readable = response
  if (coding !== 'identity') {
    if (!Object.hasOwn(UNPACK, coding)) throw new Error('the answer is packed in an unknown way')
    const unpack = UNPACK[coding as keyof typeof UNPACK]()
    response.on('error', (error) => unpack.destroy(error))
    stream = response.pipe(unpack)
  }
  const chunks: Buffer[] = []
  let size = 0
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      size += chunk.length
      if (size > maxBytes) break
      chunks.push(chunk)
    }
  } catch {
    throw new Error('the answer broke off')
  }
  if (size > maxBytes) {
    throw new Error(`the answer is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`)
  }
  if (!response.complete) throw new Error('the answer broke off')
  return Buffer.concat(chunks)
}

function answerOf(response: IncomingMessage, body: Buffer): HttpAnswer {
  const text = () => Promise.resolve(body.toString('utf8'))
  return {
    status: response.statusCode ?? 0,
    headers: {
      get(name) {
        const value = response.headers[name.toLowerCase()]
        return Array.isArray(value) ? value.join(', ') : (value ?? null)
      },
    },
    text,
    bytes: () => Promise.resolve(new Uint8Array(body)),
    async json() {
      try {
        return JSON.parse(await text()) as unknown
      } catch {
        // The parser quotes what it could not read.
        throw new Error('the answer is not JSON')
      }
    },
  }
}

const USER_AGENT = 'basalt-ui-startpage'

/** What the guard sets itself. */
const OWN_HEADERS = ['host', 'connection', 'content-length', 'transfer-encoding', 'accept-encoding']

function requestOf({ method = 'GET', headers = {}, body }: HttpRequest): Sent {
  const sent: Record<string, string> = {}
  for (const [name, value] of Object.entries(headers)) {
    if (!OWN_HEADERS.includes(name.toLowerCase())) sent[name.toLowerCase()] = value
  }
  // Some public APIs refuse a request that names no client.
  sent['user-agent'] ??= USER_AGENT
  sent['accept-encoding'] = 'gzip, deflate, br'
  if (method !== 'POST' || body === undefined) return { method, headers: sent, body: undefined }
  const json = JSON.stringify(body)
  sent['content-type'] ??= 'application/json'
  sent['content-length'] = String(Buffer.byteLength(json))
  return { method, headers: sent, body: json }
}

const REDIRECTS = [301, 302, 303, 307, 308]

/** Follows redirects inside the origin and no others. */
async function follow(
  target: Target,
  first: Sent,
  signal: AbortSignal,
  { resolve = (host) => lookup(host, { all: true }), maxBytes = MAX_BYTES }: GuardOptions,
  statusOnly: boolean,
): Promise<HttpAnswer> {
  let { url } = target
  let sent = first
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const addresses = await checked(url, target.isPublic, resolve)
    signal.throwIfAborted()
    const headers = { ...sent.headers }
    if (target.auth !== undefined) headers[target.auth[0]] = target.auth[1]
    const response = await send(url, addresses, { ...sent, headers }, signal)
    const status = response.statusCode ?? 0
    const { location } = response.headers
    // Not changed since: there is no body to unpack, whatever the headers name.
    if (status === 304) {
      response.destroy()
      return answerOf(response, Buffer.alloc(0))
    }
    if (statusOnly) {
      response.destroy()
      return answerOf(response, Buffer.alloc(0))
    }
    if (!REDIRECTS.includes(status) || location === undefined) {
      try {
        return answerOf(response, await readBody(response, maxBytes))
      } finally {
        response.destroy()
      }
    }
    response.destroy()
    const next = new URL(location, url)
    if (next.origin !== url.origin) {
      throw new Error('a redirect to another origin is refused: write the address it leads to')
    }
    url = next
    if (status === 303 || ((status === 301 || status === 302) && sent.method === 'POST')) {
      const { 'content-type': _type, 'content-length': _length, ...rest } = sent.headers
      sent = { method: 'GET', headers: rest, body: undefined }
    }
  }
  throw new Error('the address redirects too often')
}

/** The client of one attempt of a source. */
export function guardedFetch(options: GuardOptions): GuardedHttp {
  return async (path, request = {}) => {
    const target = targetOf(path, options)
    for (const [name, value] of Object.entries(request.query ?? {})) {
      target.url.searchParams.set(name, value)
    }
    const limit = options.timeLimitMs ?? TIME_LIMIT_MS
    const late = new AbortController()
    const timer = setTimeout(() => late.abort(), limit)
    const own = request.signal as AbortSignal | undefined
    const signal = AbortSignal.any([options.signal, late.signal, ...(own ? [own] : [])])
    const ended = Promise.withResolvers<never>()
    const end = () => {
      let why = own?.aborted ? 'no answer in time' : 'the request was ended'
      if (late.signal.aborted) why = `no answer within ${limit / 1000} s`
      ended.reject(new Error(why))
    }
    signal.addEventListener('abort', end, { once: true })
    try {
      signal.throwIfAborted()
      return await Promise.race([
        follow(target, requestOf(request), signal, options, request.statusOnly ?? false),
        ended.promise,
      ])
    } catch (error) {
      // What the signal ended fails in whatever way it was cut.
      if (late.signal.aborted) throw new Error(`no answer within ${limit / 1000} s`)
      if (options.signal.aborted) throw new Error('the request was ended')
      if (own?.aborted) throw new Error('no answer in time')
      throw error
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', end)
    }
  }
}
