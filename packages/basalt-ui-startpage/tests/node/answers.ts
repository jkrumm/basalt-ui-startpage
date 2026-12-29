/**
 * Answers in the form recorded from Uptime Kuma 2.5.13 and Prometheus 3.16.0, every name, address and figure invented
 * afterwards.
 */

const monitor = (id: number, name: string, type: string, extra = '') =>
  `${extra}monitor_id="${id}",monitor_name="${name}",monitor_type="${type}",monitor_url="https://",monitor_hostname="null",monitor_port="null"`

const wiki = monitor(1, 'Home - Wiki', 'http', 'area="Home",')
const photos = monitor(2, 'Home - Photos \\"old\\"', 'docker', 'area="Home",')
const backup = monitor(3, 'Backup', 'push')
const shop = monitor(4, 'Shop', 'keyword', 'area="Work",critical="",')
const all = monitor(9, 'Everything', 'group')

/** Monitor 5 is paused: Kuma drops it here and keeps it on the status page. */
export const KUMA_METRICS = `# HELP monitor_cert_days_remaining The number of days remaining until the certificate expires
# TYPE monitor_cert_days_remaining gauge
monitor_cert_days_remaining{${wiki}} 51

# HELP monitor_uptime_ratio Uptime ratio calculated over sliding window specified by the 'window' label. (0.0 - 1.0)
# TYPE monitor_uptime_ratio gauge
monitor_uptime_ratio{${wiki},window="1d"} 1
monitor_uptime_ratio{${wiki},window="30d"} 0.9875085390846101
monitor_uptime_ratio{${wiki},window="365d"} 0.8408272564979273

# HELP monitor_response_time Monitor Response Time (ms)
# TYPE monitor_response_time gauge
monitor_response_time{${wiki}} 41
monitor_response_time{${backup}} -1

# HELP monitor_status Monitor Status (1 = UP, 0= DOWN, 2= PENDING, 3= MAINTENANCE)
# TYPE monitor_status gauge
monitor_status{${wiki}} 1
monitor_status{${photos}} 0
monitor_status{${backup}} 3
monitor_status{${shop}} 2
monitor_status{${all}} 0

# HELP process_cpu_seconds_total Total user and system CPU time spent in seconds.
# TYPE process_cpu_seconds_total counter
process_cpu_seconds_total 12.5
`

const listed = (id: number, name: string, type: string, url?: string) => ({
  id,
  name,
  sendUrl: url === undefined ? 0 : 1,
  type,
  ...(url !== undefined && { url }),
})

export const KUMA_PAGE = {
  config: { slug: 'home', title: 'Home', published: true, showTags: false },
  incidents: [],
  publicGroupList: [
    {
      id: 1,
      name: 'Apps',
      weight: 1,
      monitorList: [
        listed(1, 'Home - Wiki', 'http', 'https://wiki.example.com'),
        listed(3, 'Backup', 'push'),
        listed(5, 'Paused', 'http'),
        listed(9, 'Everything', 'group'),
      ],
    },
  ],
  maintenanceList: [],
}

const beat = (status: number, ping: number | null) => ({
  status,
  time: '2030-01-01 09:00:00.000',
  msg: '',
  ping,
})

export const KUMA_BEATS = {
  heartbeatList: {
    '1': [beat(0, null), beat(1, 39)],
    '3': [beat(3, null)],
    '5': [],
    '9': [beat(1, null)],
  },
  uptimeList: { '1_24': 1, '3_24': 1, '5_24': 0 },
}

const vector = (result: unknown[]) => ({
  status: 'success',
  data: { resultType: 'vector', result },
})

const sample = (metric: Record<string, string>, value: string) => ({
  metric,
  value: [1893456000.09, value],
})

const node = (instance: string, name: string) => ({
  __name__: 'up',
  instance,
  job: 'node',
  nodename: name,
})

/** Answers of /api/v1/query by the query. */
export const PROMETHEUS: Record<string, unknown> = {
  up: vector([sample(node('alder:9100', 'Alder'), '1'), sample(node('birch:9100', 'Birch'), '0')]),
  cpu: vector([sample({ instance: 'alder:9100' }, '6.442105262948772')]),
  memory: vector([sample({ instance: 'alder:9100' }, '100.00000000001')]),
  disk: vector([sample({ instance: 'alder:9100' }, 'NaN')]),
  jobs: vector([sample({ instance: 'alder:9100' }, '7')]),
  change: vector([sample({ instance: 'alder:9100' }, '-2')]),
  nothing: vector([]),
  unlabelled: vector([sample({}, '1')]),
  doubled: vector([
    sample({ instance: 'alder:9100', cpu: '0' }, '1'),
    sample({ instance: 'alder:9100', cpu: '1' }, '1'),
  ]),
  scalar: { status: 'success', data: { resultType: 'scalar', result: [1893456000.09, '1'] } },
}
