/**
 * The built server with the built client in a real Chrome (`make browser`): a folder, a source over HTTP, the value on
 * the page, and a change of the file that arrives without a reload.
 */
import { startServer, writeDashboard } from '../../server/tests/process.ts'
import { CHROME } from './host.ts'
import { until } from './until.ts'

const upstream = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: () => Response.json({ jobs: [{ id: 'a', title: 'Sweep the yard', state: 'waiting' }] }),
})
// Null-safe: a page that never took its root says so in the until() message instead of a bare TypeError.
const text = '(document.getElementById("root")?.textContent ?? "")'
const server = await startServer()
try {
  await using view = new Bun.WebView({ backend: CHROME, width: 1800, height: 1200 })
  await writeDashboard(server.folder, upstream.url.href, 'Work')
  await view.navigate(server.url)
  await until(
    view,
    `${text}.includes("Sweep the yard") && ${text}.includes("waiting") && ${text}.includes("Work")`,
  )
  await view.evaluate('(window.stayed = true)')
  await writeDashboard(server.folder, upstream.url.href, 'Chores')
  await until(view, `${text}.includes("Chores")`)
  if ((await view.evaluate('window.stayed ?? false')) !== true) {
    throw new Error('the new title came with a reload')
  }
  const shot = process.env['SHOT_DIR']
  if (shot !== undefined) await Bun.write(`${shot}/served.png`, await view.screenshot())
  console.log('the built server: the value shows, a changed title arrives without a reload')
} finally {
  await server.stop()
  await upstream.stop(true)
}
