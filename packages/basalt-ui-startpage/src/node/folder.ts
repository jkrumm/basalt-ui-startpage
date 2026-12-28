import { homedir } from 'node:os'
import { join } from 'node:path'

/** The folder of dashboard.yaml and connections.yaml: `$STARTPAGE_DIR`, else `~/.config/basalt-startpage`. */
export function configFolder(env: Readonly<Record<string, string | undefined>>): string {
  const named = env['STARTPAGE_DIR']
  if (named !== undefined && named !== '') return named
  return join(homedir(), '.config', 'basalt-startpage')
}
