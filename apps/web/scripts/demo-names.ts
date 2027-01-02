/**
 * The gate on the public demo: the built files name no host, path, address or token from outside the invented page. A
 * host has to be one the seed names or one of the few a library carries, and the shapes of the repo's public scan (an
 * address, an internal host, a token) are refused too. The only plain words it reads are the public products of
 * `UNWANTED`: it knows no real name of anybody's service, since a list of those would itself publish them.
 */
import { scanText } from 'basalt-config/public-scan'
import { seedPage } from 'basalt-ui-startpage/core'
import { join, resolve } from 'node:path'

/** Named by React, Tailwind, the XML and JSON Schema namespaces and the search widget's default engine. */
const LIBRARY_HOSTS = [
  'www.w3.org',
  'react.dev',
  'tailwindcss.com',
  'json-schema.org',
  'duckduckgo.com',
]

/** The demo's own address, which its share card names (`demo.html`). */
const OWN_HOST = 'start.basalt-ui.com'

/** Media and e-book servers and their download tools: no public sample shows them. */
const UNWANTED =
  /\b(?:jellyfin|plex|emby|kodi|navidrome|audiobookshelf|calibre|calibreweb|kavita|komga|sonarr|radarr|lidarr|readarr|bazarr|prowlarr|overseerr|jellyseerr|tautulli|qbittorrent|sabnzbd|nzbget)\b/gi

const URL_HOST = /\b(?:https?|wss?):\/\/([a-z0-9][a-z0-9.-]*)/gi
/** A host written without a scheme, as a whole string of a script or a value, with or without a port. */
const BARE_HOST =
  /(?<=["'`]|: |- )(?:[a-z0-9-]+\.)+(?:com|de|dev|app|io|net|org|eu|cloud|ch|at|uk|fr|nl|me|tv|xyz|lan|home|internal)(?=(?::\d+)?(?:["'`/]|$))/gim
/**
 * The YAML holds no code, so there every dotted word is a host, wherever it stands and whatever it ends in, unless it
 * names a file. A script is full of dotted keys (`common.local`), so there only the endings above are read.
 */
const YAML_HOST = /(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi
const FILE_NAME = /\.(?:yaml|json|xml)$/i
const HOME_PATH = /\/(?:Users|home)\/[a-z0-9._-]+/gi
const EMAIL = /[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi
const TEXT_FILE =
  /(?:\.(?:html|js|mjs|css|json|yaml|txt|xml|svg|map|webmanifest)|_headers|api\/icons\/[^/.]+)$/

const hostsIn = (text: string) => [...text.matchAll(URL_HOST)].map((match) => match[1]!)

const ALLOWED = new Set([
  ...LIBRARY_HOSTS,
  OWN_HOST,
  ...hostsIn(JSON.stringify(seedPage(new Date(0)))),
])

/** The numbers of a drawn shape in an icon, which can run together into what reads as an address. */
const SHAPE_DATA = / d="[MmZzLlHhVvCcSsQqTtAaEe0-9 .,+-]*"/g
const ICON_FILE = /api\/icons\/[^/.]+$/

/** What one built file names that it must not, each once. */
export function strangers(path: string, built: string): string[] {
  const text = ICON_FILE.test(path) ? built.replace(SHAPE_DATA, '') : built
  const bare = [BARE_HOST, ...(path.endsWith('.yaml') ? [YAML_HOST] : [])]
    .flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[0]))
    .filter((word) => !FILE_NAME.test(word))
  const hosts = [...hostsIn(text), ...bare]
  const named = [
    ...hosts.filter((host) => !ALLOWED.has(host.toLowerCase())),
    ...[HOME_PATH, EMAIL, UNWANTED].flatMap((pattern) =>
      [...text.matchAll(pattern)].map((match) => match[0]),
    ),
    ...scanText(path, text).map(({ line, rule }) => `${rule} on line ${line}`),
  ]
  return [...new Set(named)]
}

export async function scanBuild(dir: string): Promise<{ files: number; found: string[] }> {
  let files = 0
  const found: string[] = []
  for await (const path of new Bun.Glob('**/*').scan({ cwd: dir, onlyFiles: true, dot: true })) {
    if (!TEXT_FILE.test(path)) continue
    files += 1
    const text = await Bun.file(join(dir, path)).text()
    found.push(...strangers(path, text).map((name) => `${path}: ${name}`))
  }
  if (files === 0) throw new Error(`${dir} holds no file to scan: the gate would pass anything`)
  return { files, found }
}

if (import.meta.main) {
  const { files, found } = await scanBuild(resolve(import.meta.dir, '../dist-demo'))
  if (found.length > 0) {
    console.error(`demo names: outside the invented page\n${found.join('\n')}`)
    process.exit(1)
  }
  console.log(`demo names: ${files} files name nothing outside the invented page`)
}
