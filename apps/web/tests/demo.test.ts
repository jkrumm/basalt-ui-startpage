import { expect, test } from 'bun:test'
import { chmod, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'
import { demoYaml, iconNames } from '../scripts/demo-files.ts'
import { strangers } from '../scripts/demo-names.ts'
import { moveSnapshot } from '../src/demo/move.ts'
import { demoPage } from '../src/demo/page.ts'

const NOW = new Date('2030-01-01T12:00:00Z')

test('the gate passes the invented page and refuses every other name', () => {
  const page = JSON.stringify(demoPage(NOW))
  expect(strangers('page.js', page)).toEqual([])
  expect(strangers('a.js', 'fetch("https://status.real-host.dev/x")')).toEqual([
    'status.real-host.dev',
  ])
  expect(strangers('a.yaml', 'url: kuma.real-host.de')).toEqual(['kuma.real-host.de'])
  expect(strangers('a.yaml', '  - kuma.real-host.de')).toEqual(['kuma.real-host.de'])
  expect(strangers('a.yaml', 'url: status.real-host.ch')).toEqual(['status.real-host.ch'])
  expect(strangers('a.yaml', 'url:     kuma.real-host.shop')).toEqual(['kuma.real-host.shop'])
  expect(strangers('a.yaml', 'feeds: [a.example.com,kuma.real-host.shop]')).toContain(
    'kuma.real-host.shop',
  )
  const local = ['kuma', 'home', 'local'].join('.')
  expect(strangers('a.yaml', `url: ${local}`)).toEqual([local])
  expect(strangers('a.yaml', 'url: kuma.real-host.de:3001')).toEqual(['kuma.real-host.de'])
  const internal = ['kuma', 'real-host', 'lan'].join('.')
  expect(strangers('a.js', `const host = "${internal}:3001"`)).not.toEqual([])
  expect(strangers('a.js', 'const at = "/Users/somebody/page"')).toEqual(['/Users/somebody'])
  expect(strangers('a.js', `const to = '${['someone', 'real-host.io'].join('@')}'`)).not.toEqual([])
  expect(strangers('a.js', 'const apps = ["Jellyfin", "si-plex", "Calibre-Web"]')).toEqual([
    'Jellyfin',
    'plex',
    'Calibre',
  ])
  // An icon's shape data can read as an address; the rest of the file is still scanned.
  const shape = `<path d="M${[10, 2, 3, 4].join('.')} 0z"/>`
  expect(strangers('api/icons/si-x', shape)).toEqual([])
  expect(strangers('api/icons/si-x', `${shape}<a href="https://real-host.dev"/>`)).toEqual([
    'real-host.dev',
  ])
})

test('the YAML beside the demo is the page it draws', async () => {
  const sample = await Bun.file(
    join(import.meta.dir, '../../../packages/basalt-ui-startpage/examples/dashboard.yaml'),
  ).text()
  expect(parse(demoYaml(sample))).toEqual(JSON.parse(JSON.stringify(demoPage(NOW).dashboard)))
})

test('every icon the demo draws gets a file', () => {
  const names = iconNames(demoPage(NOW))
  expect(names).toContain('si-immich')
  expect(names).toContain('book-open')
})

test('the live check of the demo asks for an icon the demo has', async () => {
  const script = await Bun.file(join(import.meta.dir, '../../../scripts/verify-demo.sh')).text()
  const asked = script.match(/\/api\/icons\/([a-z0-9-]+)/)?.[1] ?? ''
  expect(iconNames(demoPage(NOW))).toContain(asked)
})

// The live check against a site served here, with a stand-in `gh`. Its filtered run list lags, as GitHub's did: it leaves
// out the newest finished run. A newer run that deployed nothing must not count either.
test('the live check expects the commit of the last run that deployed', async () => {
  const deployed = 'c'.repeat(40)
  const skipped = 'b'.repeat(40)
  const older = 'a'.repeat(40)
  const dir = await mkdtemp(join(tmpdir(), 'verify-demo-'))
  const run = (databaseId: number, headSha: string) => ({
    databaseId,
    headSha,
    headBranch: 'master',
    status: 'completed',
    conclusion: 'success',
  })
  await Bun.write(
    join(dir, 'runs.json'),
    JSON.stringify([run(3, deployed), run(2, skipped), run(1, older)]),
  )
  await Bun.write(
    join(dir, 'gh'),
    `#!/usr/bin/env bash
case "$2 $3" in
"view 3") echo 1 ;;
"view 2") echo 0 ;;
"view 1") echo 1 ;;
"list --workflow")
  lagging=0 filter="" prev=""
  for arg in "$@"; do
    [[ "$arg" == --status ]] && lagging=1
    [[ "$prev" == --jq ]] && filter="$arg"
    prev="$arg"
  done
  json="$(cat "$(dirname "$0")/runs.json")"
  if ((lagging)); then json="$(jq -c '[.[] | select(.databaseId != 3)]' <<<"$json")"; fi
  if [[ -n "$filter" ]]; then jq -r "$filter" <<<"$json"; else echo "$json"; fi
  ;;
esac
`,
  )
  await chmod(join(dir, 'gh'), 0o755)

  let served = deployed
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname
      if (path === '/commit.txt') return new Response(served)
      if (path === '/') return new Response('<div id="root"></div><script src="/assets/a.js">')
      if (path === '/dashboard.yaml') return new Response('apiVersion: startpage/v1\n')
      return new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } })
    },
  })
  const verify = () =>
    Bun.spawn(
      ['bash', join(import.meta.dir, '../../../scripts/verify-demo.sh'), server.url.origin],
      {
        env: { ...process.env, PATH: `${dir}:${process.env['PATH']}`, VERIFY_TRIES: '1' },
        stdout: 'ignore',
        stderr: 'ignore',
      },
    ).exited

  try {
    expect(await verify()).toBe(0)
    served = skipped
    expect(await verify()).toBe(1)
  } finally {
    await server.stop(true)
    await rm(dir, { recursive: true })
  }
})

test('values move and nothing else does', () => {
  const { snapshot } = demoPage(NOW)
  const highest = moveSnapshot(snapshot, NOW.getTime() + 3_000, () => 1)
  const states = (moved: typeof snapshot) =>
    Object.values(moved.sources).map((envelope) =>
      (envelope.data ?? []).map((item) => [item.id, 'state' in item ? item.state : null]),
    )
  expect(states(highest)).toEqual(states(snapshot))
  expect(highest.sources['machines']).not.toEqual(snapshot.sources['machines'])
  const queue = highest.sources['queue']
  if (queue?.shape !== 'stat' || queue.data === null) throw new Error('the demo has a queue')
  for (const item of queue.data) expect(item.series?.at(-1)).toBe(item.value)
})
