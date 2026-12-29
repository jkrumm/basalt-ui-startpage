/**
 * The two queries of the `clickhouse` source over the OpenTelemetry tables, as ClickStack lays them out, and what their
 * rows become. Times go in as milliseconds, so no time zone of the server is asked.
 */
import type { MachineItem, StatItem } from '../../core/index.ts'

/** A host with no sample for this long is unknown. */
export const SILENT_AFTER_MS = 10 * 60_000
/** How far back a silent host is still found. One that is older shows only when `hosts` names it. */
export const HOSTS_KEPT_MS = 7 * 24 * 3_600_000

/**
 * One row per host of the metrics of the OpenTelemetry host receiver: each figure from the newest sample of its series,
 * null when that sample is older than the host may be silent. CPU is what is neither idle nor waiting for a disk, over
 * all logical CPUs when the collector reports each on its own; the
 * disk is the fullest one that can be written to and is no memory or image file system.
 */
export const HOSTS_SQL = `SELECT
  host,
  toUnixTimestamp64Milli(max(seen)) AS at,
  if(countIf(metric = 'system.cpu.utilization' AND seen >= fromUnixTimestamp64Milli({recent:Int64})) = 0, NULL,
    100 * sumIf(value, metric = 'system.cpu.utilization' AND state NOT IN ('idle', 'wait') AND seen >= fromUnixTimestamp64Milli({recent:Int64}))
      / uniqExactIf(core, metric = 'system.cpu.utilization' AND seen >= fromUnixTimestamp64Milli({recent:Int64}))) AS cpu,
  if(countIf(metric = 'system.memory.utilization' AND state = 'used' AND seen >= fromUnixTimestamp64Milli({recent:Int64})) = 0, NULL,
    100 * maxIf(value, metric = 'system.memory.utilization' AND state = 'used' AND seen >= fromUnixTimestamp64Milli({recent:Int64}))) AS memory,
  if(countIf(metric = 'system.filesystem.utilization' AND seen >= fromUnixTimestamp64Milli({recent:Int64})) = 0, NULL,
    100 * maxIf(value, metric = 'system.filesystem.utilization' AND seen >= fromUnixTimestamp64Milli({recent:Int64}))) AS disk
FROM (
  SELECT
    ResourceAttributes['host.name'] AS host,
    MetricName AS metric,
    Attributes['state'] AS state,
    Attributes['mountpoint'] AS mount,
    Attributes['cpu'] AS core,
    argMax(Value, TimeUnix) AS value,
    max(TimeUnix) AS seen
  FROM otel_metrics_gauge
  WHERE TimeUnix >= fromUnixTimestamp64Milli({from:Int64})
    AND MetricName IN ('system.cpu.utilization', 'system.memory.utilization', 'system.filesystem.utilization')
    AND host != ''
    AND (metric != 'system.filesystem.utilization'
      OR (Attributes['mode'] != 'ro'
        AND Attributes['type'] NOT IN ('tmpfs', 'devtmpfs', 'ramfs', 'overlay', 'squashfs', 'devfs', 'autofs', 'nullfs', 'iso9660')))
  GROUP BY host, metric, state, mount, core
)
GROUP BY host
ORDER BY host
LIMIT {limit:UInt32}
FORMAT JSON`

/**
 * Error logs (severity error and higher) and spans with an error status, per service: in the window up to now and in the
 * one before it.
 */
export const ERRORS_SQL = `SELECT
  service,
  countIf(at >= fromUnixTimestamp64Milli({since:Int64})) AS value,
  countIf(at < fromUnixTimestamp64Milli({since:Int64})) AS before
FROM (
  SELECT ServiceName AS service, toDateTime64(TimestampTime, 3) AS at
  FROM otel_logs
  WHERE TimestampTime >= toDateTime(fromUnixTimestamp64Milli({from:Int64}))
    AND TimestampTime < toDateTime(fromUnixTimestamp64Milli({now:Int64}))
    AND (SeverityNumber >= 17 OR (SeverityNumber = 0 AND lower(SeverityText) IN ('error', 'fatal', 'critical')))
  UNION ALL
  SELECT ServiceName AS service, toDateTime64(Timestamp, 3) AS at
  FROM otel_traces
  WHERE Timestamp >= fromUnixTimestamp64Milli({from:Int64})
    AND Timestamp < fromUnixTimestamp64Milli({now:Int64})
    AND StatusCode IN ('Error', 'STATUS_CODE_ERROR')
)
WHERE service != ''
GROUP BY service
ORDER BY value DESC, service
LIMIT {limit:UInt32}
FORMAT JSON`

export interface HostRow {
  readonly host: string
  /** Milliseconds, as text: ClickHouse quotes a 64 bit number. */
  readonly at: string | number
  readonly cpu: number | null
  readonly memory: number | null
  readonly disk: number | null
}

export interface ErrorRow {
  readonly service: string
  readonly value: string | number
  readonly before: string | number
}

/** A figure in percent. A sum of fractions can end a hair over one. */
function percent(value: number | null): number | undefined {
  return value === null ? undefined : Math.min(100, Math.max(0, Math.round(value * 10) / 10))
}

/** The rows of the hosts found, or of the `named` ones in their order: one that sent nothing is unknown too. */
export function machines(
  rows: readonly HostRow[],
  now: Date,
  named: readonly string[] | undefined,
): MachineItem[] {
  const found = new Map(rows.map((row) => [row.host, row]))
  return (named ?? [...found.keys()]).map((host) => {
    const row = found.get(host)
    if (row === undefined) return { id: host, label: host, state: 'unknown' }
    const sampled = Number(row.at)
    const at = new Date(sampled).toISOString()
    const base = { id: host, label: host, at }
    if (now.getTime() - sampled > SILENT_AFTER_MS) return { ...base, state: 'unknown', since: at }
    const cpu = percent(row.cpu)
    const memory = percent(row.memory)
    const disk = percent(row.disk)
    return {
      ...base,
      state: 'ok',
      ...(cpu !== undefined && { cpu }),
      ...(memory !== undefined && { memory }),
      ...(disk !== undefined && { disk }),
    }
  })
}

/** One figure per service that had an error in either window, or one per `named` service, zero included. */
export function errorStats(
  rows: readonly ErrorRow[],
  named: readonly string[] | undefined,
): StatItem[] {
  const found = new Map(rows.map((row) => [row.service, row]))
  return (named ?? [...found.keys()]).map((service) => {
    const row = found.get(service)
    const value = Number(row?.value ?? 0)
    return { id: service, label: service, value, trend: value - Number(row?.before ?? 0) }
  })
}
