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
    news: {
      type: 'feed',
      every: '15m',
      feeds: ['https://news.example.com/feed.xml'],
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
    weather: {
      type: 'open-meteo',
      every: '15m',
      places: [
        { id: 'london', label: 'London', latitude: 51.5, longitude: -0.1 },
        { id: 'reykjavik', label: 'Reykjavik', latitude: 64.1, longitude: -21.9 },
        { id: 'lisbon', label: 'Lisbon', latitude: 38.7, longitude: -9.1 },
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
          id: 'links',
          title: 'Links',
          span: 4,
          widgets: [
            {
              id: 'links',
              type: 'links',
              items: [
                {
                  label: 'Handbook',
                  link: 'https://docs.example.com',
                  icon: 'book-open',
                  group: 'Work',
                },
                {
                  label: 'Project board',
                  link: 'https://board.example.com',
                  icon: 'kanban',
                  group: 'Work',
                },
                {
                  label: 'Weather',
                  link: 'https://weather.example.com',
                  icon: 'cloud-sun',
                },
                {
                  label: 'Train times',
                  link: 'https://trains.example.com',
                  icon: 'train-front',
                },
                {
                  label: 'Library',
                  link: 'https://library.example.com',
                  icon: 'library',
                  group: 'Home',
                },
                {
                  label: 'Recipes',
                  link: 'https://recipes.example.com',
                  icon: 'cooking-pot',
                  group: 'Home',
                },
              ],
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
          id: 'queue',
          title: 'Queue',
          span: 4,
          widgets: [
            {
              id: 'queue',
              type: 'figures',
              source: 'queue',
              series: true,
            },
          ],
        },
        {
          id: 'news',
          title: 'News',
          span: 8,
          widgets: [
            {
              id: 'news',
              type: 'feed',
              source: 'news',
              limit: 6,
              images: true,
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
                { label: 'Alder', source: 'alder-services' },
                { label: 'Birch', source: 'birch-services' },
                { label: 'Cedar', source: 'cedar-services' },
              ],
            },
          ],
        },
      ],
    },
  ],
})
