import { homedir } from 'node:os'
import { join } from 'node:path'

/** Where the server keeps its state and every version of the page: `$STARTPAGE_STATE_DIR`, else under the XDG state folder. */
export function stateFolder(env: Readonly<Record<string, string | undefined>>): string {
  const named = env['STARTPAGE_STATE_DIR']
  if (named !== undefined && named !== '') return named
  const states = env['XDG_STATE_HOME'] || join(env['HOME'] || homedir(), '.local', 'state')
  return join(states, 'basalt-startpage')
}

/** The folder of dashboard.yaml and connections.yaml: `$STARTPAGE_DIR`, else `~/.config/basalt-startpage`. */
export function configFolder(env: Readonly<Record<string, string | undefined>>): string {
  const named = env['STARTPAGE_DIR']
  if (named !== undefined && named !== '') return named
  return join(homedir(), '.config', 'basalt-startpage')
}
