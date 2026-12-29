/**
 * Who may ask. Every request has to name a host this server answers to, and an Origin, where the browser sends one, has
 * to be that same host or one named in the settings (the browser extension): so no other site, and no name rebound to
 * this address, reads the page. With a token set, every
 * request but /health needs it, as a bearer header or as the cookie a browser got for it once.
 */
import { matchToken, parseTokens, problemResponse, type NamedToken } from 'basalt-server/elysia'
import { Elysia } from 'elysia'
import { createHmac, timingSafeEqual } from 'node:crypto'

export const TOKEN_COOKIE = 'startpage_token'
const COOKIE_SECONDS = 365 * 24 * 60 * 60

export type GuardOptions = {
  /** Without one, anyone who reaches the address may read: the process allows that on loopback only. */
  readonly token: string | undefined
  /** Host names beside the loopback ones, without a port. */
  readonly allowedHosts: readonly string[]
  /** Whole origins, matched as written. */
  readonly allowedOrigins: readonly string[]
}

export const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]']

function hostOf(url: string): URL | undefined {
  try {
    return new URL(url)
  } catch {
    return undefined
  }
}

function refuse(status: 401 | 403, detail: string): Response {
  return status === 401
    ? problemResponse(
        { status, type: 'unauthorized', title: 'Unauthorized', detail },
        { 'www-authenticate': 'Bearer' },
      )
    : problemResponse({ status, type: 'forbidden', title: 'Forbidden', detail })
}

/** What the cookie holds: it opens the same door, but the token itself stays out of the browser. */
function cookieOf(token: string): string {
  return createHmac('sha256', token).update(TOKEN_COOKIE).digest('hex')
}

function same(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

function hasCookie(request: Request, value: string): boolean {
  const cookies = request.headers.get('cookie')?.split(';') ?? []
  return cookies.some((cookie) => same(cookie.trim(), `${TOKEN_COOKIE}=${value}`))
}

/** `?token=` once: the cookie, and the same address without the token. */
function signIn(request: Request, url: URL, token: string): Response {
  url.searchParams.delete('token')
  // One leading slash: two would send the browser to another host.
  const path = url.pathname.replace(/^[/\\]+/, '/')
  const secure = request.headers.get('x-forwarded-proto') === 'https' ? '; Secure' : ''
  return new Response(null, {
    status: 303,
    headers: {
      location: `${path}${url.search}`,
      // Lax: a browser still sends it when the page is opened from a link elsewhere, and no request here changes data.
      'set-cookie': `${TOKEN_COOKIE}=${cookieOf(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${COOKIE_SECONDS}${secure}`,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    },
  })
}

/** The refusal of a request, the answer of a sign-in, or nothing: go on. */
function checkRequest(
  request: Request,
  { token, allowedHosts, allowedOrigins }: GuardOptions,
  named: readonly NamedToken[],
): Response | undefined {
  const url = new URL(request.url)
  const host = hostOf(`http://${request.headers.get('host') ?? url.host}`)
  const allowed = [...LOOPBACK_HOSTS, ...allowedHosts.map((name) => name.toLowerCase())]
  if (host === undefined || !allowed.includes(host.hostname)) {
    return refuse(403, 'This server does not answer to that host name.')
  }
  const origin = request.headers.get('origin')
  // The host as the Origin writes it, its scheme's default port left out. "null" parses to nothing.
  if (origin !== null && !allowedOrigins.includes(origin)) {
    const from = hostOf(origin)
    const asked = from && hostOf(`${from.protocol}//${host.host}`)
    if (from === undefined || from.host !== asked?.host) {
      return refuse(403, 'Requests from that origin are refused.')
    }
  }
  if (token === undefined || url.pathname === '/health') return undefined

  const offered = url.searchParams.get('token')
  if (offered !== null && request.method === 'GET') {
    return matchToken(named, offered) === undefined
      ? refuse(401, 'That token is not the one of this server.')
      : signIn(request, url, token)
  }
  const bearer = /^Bearer +(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  if (bearer !== undefined && matchToken(named, bearer) !== undefined) return undefined
  if (hasCookie(request, cookieOf(token))) return undefined
  return refuse(401, 'A token is required: open the page once with ?token=.')
}

export function guard(options: GuardOptions) {
  const { token } = options
  const named = token === undefined ? [] : parseTokens(`page:${token}`)
  return new Elysia().onRequest(({ request }) => checkRequest(request, options, named))
}
