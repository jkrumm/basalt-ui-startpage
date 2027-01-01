// The sample page of dashboard.yaml, written in TypeScript. Copy it as dashboard.ts into your configuration folder and
// run `startpage build`.
import { defineDashboard } from 'basalt-ui-startpage/config'

export default defineDashboard({
  sources: {
    apps: {
      type: 'uptime-kuma',
      use: 'monitor',
      every: '60s',
    },
    'alder-services': {
      type: 'uptime-kuma',
      use: 'monitor',
      every: '60s',
      groups: ['Alder'],
    },
    'birch-services': {
      type: 'uptime-kuma',
      use: 'monitor',
      every: '60s',
      groups: ['Birch'],
    },
    'cedar-services': {
      type: 'uptime-kuma',
      use: 'monitor',
      every: '60s',
      groups: ['Cedar'],
    },
    machines: {
      type: 'clickhouse',
      use: 'telemetry',
      every: '60s',
      preset: 'hosts',
      shape: 'machine',
    },
    limits: {
      type: 'command',
      use: 'limits',
      every: '5m',
      staleAfter: '30m',
      shape: 'meter',
      map: 'limits[].{id: id, group: plan, icon: icon, label: name, value: used, max: total, unit: unit, target: pace, resetsAt: reset}',
    },
    queue: {
      type: 'http',
      use: 'queue',
      path: '/v1/figures',
      every: '30s',
      shape: 'stat',
      map: 'figures[].{id: id, label: name, value: count}',
    },
    jobs: {
      type: 'http',
      use: 'queue',
      path: '/v1/jobs',
      every: '30s',
      shape: 'list',
      map: 'jobs[].{id: id, label: title, value: state, at: started}',
    },
    mail: {
      type: 'http',
      use: 'queue',
      path: '/v1/mail',
      every: '1m',
      shape: 'list',
      map: 'mails[].{id: id, label: subject, detail: from, at: received}',
    },
    videos: {
      type: 'feed',
      every: '15m',
      feeds: ['https://videos.example.com/feed.xml'],
    },
    news: {
      type: 'feed',
      every: '15m',
      feeds: ['https://news.example.com/feed.xml'],
    },
    releases: {
      type: 'feed',
      every: '1h',
      feeds: ['https://releases.example.com/feed.xml'],
    },
    workshop: {
      type: 'feed',
      every: '1h',
      feeds: ['https://workshop.example.com/feed.xml'],
    },
    reading: {
      type: 'feed',
      every: '1h',
      feeds: ['https://reading.example.com/feed.xml'],
    },
    markets: {
      type: 'http',
      use: 'queue',
      path: '/v1/markets',
      every: '5m',
      staleAfter: '30m',
      shape: 'quote',
      map: 'markets[].{id: id, label: name, price: last, currency: currency, day: day, week: week, year: year, series: closes}',
    },
    orders: {
      type: 'http',
      use: 'queue',
      path: '/v1/orders',
      every: '5m',
      shape: 'row',
      map: 'orders[].{id: id, link: url, title: title, customer: customer, status: state, items: count, updated: changed}',
    },
    weather: {
      type: 'open-meteo',
      every: '15m',
      places: [
        {
          id: 'london',
          label: 'London',
          latitude: 51.5,
          longitude: -0.1,
        },
        {
          id: 'reykjavik',
          label: 'Reykjavik',
          latitude: 64.1,
          longitude: -21.9,
        },
        {
          id: 'lisbon',
          label: 'Lisbon',
          latitude: 38.7,
          longitude: -9.1,
        },
      ],
    },
  },
  pages: [
    {
      id: 'home',
      title: 'Home',
      sections: [
        {
          id: 'top',
          span: 12,
          widgets: [
            {
              id: 'search',
              type: 'search',
              engine: 'https://search.example.com/?q={query}',
              bangs: {
                docs: 'https://docs.example.com/search?q={query}',
                code: 'https://git.example.com/search?q={query}',
              },
            },
            {
              id: 'clock',
              type: 'clock',
              zones: [
                {
                  label: 'Tokyo',
                  zone: 'Asia/Tokyo',
                },
              ],
            },
          ],
        },
        {
          id: 'links',
          title: 'Links',
          span: 12,
          widgets: [
            {
              id: 'links',
              type: 'links',
              items: [
                {
                  label: 'GitHub',
                  link: 'https://github.com',
                  icon: 'si-github',
                },
                {
                  label: 'YouTube',
                  link: 'https://www.youtube.com',
                  icon: 'si-youtube',
                },
                {
                  label: 'Wikipedia',
                  link: 'https://www.wikipedia.org',
                  icon: 'si-wikipedia',
                },
                {
                  label: 'Hacker News',
                  link: 'https://news.ycombinator.com',
                  icon: 'si-ycombinator',
                },
                {
                  label: 'Spotify',
                  link: 'https://open.spotify.com',
                  icon: 'si-spotify',
                },
                {
                  label: 'Netflix',
                  link: 'https://www.netflix.com',
                  icon: 'si-netflix',
                },
                {
                  label: 'OpenStreetMap',
                  link: 'https://www.openstreetmap.org',
                  icon: 'si-openstreetmap',
                },
                {
                  label: 'Handbook',
                  link: 'https://docs.example.com',
                  icon: 'book-open',
                },
                {
                  label: 'Train times',
                  link: 'https://trains.example.com',
                  icon: 'train-front',
                },
              ],
            },
          ],
        },
        {
          id: 'weather',
          title: 'Weather',
          span: 8,
          widgets: [
            {
              id: 'weather',
              type: 'weather',
              source: 'weather',
            },
          ],
        },
        {
          id: 'markets',
          title: 'Markets',
          span: 4,
          widgets: [
            {
              id: 'markets',
              type: 'markets',
              source: 'markets',
            },
          ],
        },
        {
          id: 'mail',
          title: 'Mail',
          span: 4,
          widgets: [
            {
              id: 'mail',
              type: 'list',
              source: 'mail',
              link: 'https://mail.example.com',
              limit: 6,
            },
          ],
        },
        {
          id: 'news',
          title: 'Field notes',
          span: 4,
          widgets: [
            {
              id: 'news',
              type: 'feed',
              source: 'news',
              limit: 5,
              images: true,
            },
          ],
        },
        {
          id: 'releases',
          title: 'Release notes',
          span: 4,
          widgets: [
            {
              id: 'releases',
              type: 'feed',
              source: 'releases',
              limit: 5,
              images: true,
            },
          ],
        },
        {
          id: 'videos',
          title: 'Videos',
          span: 4,
          widgets: [
            {
              id: 'videos',
              type: 'feed',
              source: 'videos',
              limit: 5,
              images: true,
            },
          ],
        },
        {
          id: 'workshop',
          title: 'Workshop',
          span: 4,
          widgets: [
            {
              id: 'workshop',
              type: 'feed',
              source: 'workshop',
              limit: 5,
              images: true,
            },
          ],
        },
        {
          id: 'reading',
          title: 'Reading room',
          span: 4,
          widgets: [
            {
              id: 'reading',
              type: 'feed',
              source: 'reading',
              limit: 5,
              images: true,
            },
          ],
        },
        {
          id: 'services',
          title: 'Running',
          span: 12,
          widgets: [
            {
              id: 'services',
              type: 'services',
              source: 'apps',
              link: 'https://status.example.com',
              tabs: [
                {
                  label: 'Alder',
                  source: 'alder-services',
                },
                {
                  label: 'Birch',
                  source: 'birch-services',
                },
                {
                  label: 'Cedar',
                  source: 'cedar-services',
                },
              ],
            },
          ],
        },
        {
          id: 'machines',
          title: 'Machines',
          span: 4,
          widgets: [
            {
              id: 'machines',
              type: 'machines',
              source: 'machines',
            },
          ],
        },
        {
          id: 'jobs',
          title: 'Jobs',
          span: 4,
          widgets: [
            {
              id: 'jobs',
              type: 'list',
              source: 'jobs',
              link: 'https://queue.example.com/jobs',
              limit: 5,
            },
          ],
        },
        {
          id: 'queue',
          title: 'Queue',
          span: 4,
          widgets: [
            {
              id: 'queue',
              type: 'figures',
              source: 'queue',
              series: true,
              rise: { waiting: 'bad', running: 'neutral', wait: 'bad' },
            },
          ],
        },
        {
          id: 'limits',
          title: 'Limits',
          span: 12,
          widgets: [
            {
              id: 'limits',
              type: 'limits',
              source: 'limits',
            },
          ],
        },
        {
          id: 'apps',
          title: 'Apps',
          span: 12,
          widgets: [
            {
              id: 'apps',
              type: 'apps',
              source: 'apps',
              link: 'https://status.example.com',
              pinned: [
                'immich',
                'jellyfin',
                'nextcloud',
                'homeassistant',
                'paperlessngx',
                'gitea',
                'vaultwarden',
                'mealie',
              ],
            },
          ],
        },
        {
          id: 'uptime',
          title: 'Uptime',
          span: 12,
          widgets: [
            {
              id: 'uptime',
              type: 'uptime',
              source: 'apps',
            },
          ],
        },
        {
          id: 'orders',
          title: 'Orders',
          span: 12,
          widgets: [
            {
              id: 'orders',
              type: 'table',
              source: 'orders',
              link: 'https://orders.example.com',
              columns: [
                { key: 'id', label: 'Order' },
                { key: 'title', label: 'Item', kind: 'link' },
                { key: 'customer', label: 'Customer' },
                {
                  key: 'status',
                  label: 'Status',
                  kind: 'state',
                  tones: { Late: 'warn', Returned: 'bad' },
                  filter: true,
                },
                { key: 'items', label: 'Items', kind: 'number' },
                { key: 'updated', label: 'Updated', kind: 'time' },
              ],
            },
          ],
        },
      ],
    },
  ],
})
