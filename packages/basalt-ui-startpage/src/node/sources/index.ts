/** The source types of a server. A new type adds its line here. */
import type { SourceDefinition } from '../../core/index.ts'
import { clickhouseSource } from './clickhouse.ts'
import { commandSource } from './command.ts'
import { feedSource } from './feed.ts'
import { fileSource } from './file.ts'
import { httpSource } from './http.ts'
import { openMeteoSource } from './open-meteo.ts'
import { probeSource } from './probe.ts'
import { prometheusSource } from './prometheus.ts'
import { uptimeKumaSource } from './uptime-kuma.ts'

/** The types a server runs. A command runs only where the server allows commands (--allow-commands). */
export function sourcesOf({
  commands,
}: {
  readonly commands: boolean
}): readonly SourceDefinition[] {
  return [
    httpSource,
    fileSource,
    feedSource,
    clickhouseSource,
    commandSource(commands),
    uptimeKumaSource,
    prometheusSource,
    probeSource,
    openMeteoSource,
  ]
}

/** The types with commands off: how the files are checked and listed. */
export const sources = sourcesOf({ commands: false })
