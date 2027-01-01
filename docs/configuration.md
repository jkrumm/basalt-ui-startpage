# Configuration

A page is two files in `$STARTPAGE_DIR`, else `~/.config/basalt-startpage/`:

- `connections.yaml`: the addresses, secrets and commands. You write it by hand; no tool of this repository writes it.
- `dashboard.yaml`: the sources and the pages. You, an agent or `startpage build` write it.

The server reads both again within a second of a change. A file with a problem keeps the last good page and says so on it. `startpage check` names each problem with its line; `check --live` also calls every source once.

This page is written from the schemas in `packages/basalt-ui-startpage/src/core`. An editor gets the same as JSON Schema from the first line of a file:

```text
# yaml-language-server: $schema=https://raw.githubusercontent.com/jkrumm/basalt-ui-startpage/master/packages/basalt-ui-startpage/schema/startpage.schema.json
```

## A whole page, twice

The connections are always YAML:

```yaml
apiVersion: startpage/v1
connections:
  queue:
    type: http
    url: https://queue.example.com
    auth: { bearer: '${env:QUEUE_TOKEN}' }
```

The page as `dashboard.yaml`:

```yaml
apiVersion: startpage/v1
sources:
  jobs:
    type: http
    use: queue
    path: /v1/jobs
    every: 30s
    shape: list
    map: 'jobs[].{id: id, label: title, value: state}'
  news:
    type: feed
    feeds: [https://news.example.com/feed.xml]
pages:
  - id: home
    title: Home
    sections:
      - id: work
        title: Work
        span: 4
        widgets:
          - { id: search, type: search }
          - { id: jobs, type: list, source: jobs, link: https://queue.example.com, limit: 5 }
      - id: reading
        title: Reading
        span: 8
        widgets:
          - { id: news, type: feed, source: news, images: true }
```

The same page as `dashboard.ts`:

```ts
import { defineDashboard } from 'basalt-ui-startpage/config'

export default defineDashboard({
  sources: {
    jobs: {
      type: 'http',
      use: 'queue',
      path: '/v1/jobs',
      every: '30s',
      shape: 'list',
      map: 'jobs[].{id: id, label: title, value: state}',
    },
    news: { type: 'feed', feeds: ['https://news.example.com/feed.xml'] },
  },
  pages: [
    {
      id: 'home',
      title: 'Home',
      sections: [
        {
          id: 'work',
          title: 'Work',
          span: 4,
          widgets: [
            { id: 'search', type: 'search' },
            { id: 'jobs', type: 'list', source: 'jobs', link: 'https://queue.example.com', limit: 5 },
          ],
        },
        {
          id: 'reading',
          title: 'Reading',
          span: 8,
          widgets: [{ id: 'news', type: 'feed', source: 'news', images: true }],
        },
      ],
    },
  ],
})
```

`startpage build` type-checks `dashboard.ts` and writes `dashboard.yaml` from it, so a wrong name, shape or span fails while you write. The file imports nothing else and takes the keys of `dashboard.yaml` without `apiVersion`. The written file names its origin in line one, and `startpage apply` refuses to patch it.

## Connections

| Key | Meaning |
|-|-|
| `type` | `http`, `uptime-kuma`, `prometheus`, `clickhouse` or `command` |
| `url` | For all but `command`: the address every path of a source is joined to |
| `auth` | Exactly one of `basic: { user, password }`, `bearer` or `header: { name, value }`; sent to the origin of `url` alone |
| `command` | For `command`: the program and its arguments; no shell reads them |
| `env` | For `command`: its environment |
| `exitHints` | For `command`: by exit code, what the page says to do |

A secret is always a reference, `${env:NAME}` or `${file:/path}`. A connection may point at a private address. A full address written in `dashboard.yaml`, as of a feed or a probe, has to be public.

## Sources

Every source takes these keys, beside the settings of its type:

| Key | Meaning |
|-|-|
| `type` | The source type |
| `use` | A connection by name |
| `every` | How often it is read: `30s`, `5m`, `2h`, `1d` |
| `timeout` | How long one read may take, 5s if left out |
| `staleAfter` | The age from which the page says how old the data is, three times `every` if left out |
| `shape` | What it fills; needed where the type can fill several |

| Type | Connection | Shapes | Settings |
|-|-|-|-|
| `http` | `http` | any | `map`, `path`, `query`, `method` (`GET` or `POST`), `body` |
| `file` | none | any | `path` (absolute or `~/…`, on the server's machine), `map` |
| `feed` | optional `http` | `list` | `feeds`, `limit` (30), `perFeed` (10) |
| `probe` | optional `http` | `status` | `targets` (`id`, `url`, `label`, `expect`, `link`, `group`, `icon`), `within` (4s) |
| `uptime-kuma` | `uptime-kuma` | `status` | `page`, `groupBy` (`tag` or `name`), `groups`, `name`, `notUp` |
| `prometheus` | `prometheus` | `machine`, `status`, `stat` | `queries` (`state`, `cpu`, `memory`, `disk`, `latency`, `value`, `trend`), `by`, `label`, `group`, `unit` |
| `clickhouse` | `clickhouse` | any | `preset` (`hosts` or `errors`) or `query`, `hosts`, `services`, `window`, `limit` (100) |
| `open-meteo` | none | `weather` | `places` (`id`, `label`, `latitude`, `longitude`), `units` (`metric` or `imperial`), `here` |
| `command` | `command` | any | `map`; runs only when the server starts with `--allow-commands` |

A `map` is a [JMESPath](https://jmespath.org) expression from the JSON of the answer to a list of items. A key that comes out `null` is left out, and a map that misses names the keys the answer has at that place.

## Shapes

A source fills a shape and a widget draws it. Every item has an `id` and, except where noted, a `label`.

| Shape | Further keys of an item | Drawn by |
|-|-|-|
| `status` | `state`, `since`, `link`, `icon`, `group`, `latency`, `uptime`, `series`, `incidents` | `apps`, `uptime`, `services` |
| `machine` | `state`, `since`, `at`, `cpu`, `memory`, `disk` (percent), `note` | `machines` |
| `meter` | `value`, `max`, `unit`, `target`, `resetsAt`, `group`, `icon` | `limits` |
| `stat` | `value`, `unit`, `trend`, `link`, `series` | `figures` |
| `list` | `value`, `state`, `detail`, `link`, `at`, `image` | `list`, `feed` |
| `weather` | `zone`, `units`, `now`, `hours`, `days`, `credit`, `here` | `weather` |
| `quote` | `detail`, `link`, `price`, `currency`, `day`, `week`, `year` (percent), `series` | `markets` |
| `row` | `link`, and any further key with a text, a number or a boolean; no `label` | `table` |

A `state` is `ok`, `warn`, `down`, `paused` or `unknown`. `startpage list shapes` prints an example of each.

## Pages, sections and widgets

A page has an `id`, a `title` and `sections`; the first page opens. A section has an `id`, a `title`, a `span` of 1 to 12 columns and `widgets`. There are no x and y: order and span settle every screen size.

A widget has an `id`, a `type`, a `source` where it draws one, a `title` and a `link` for the head of its card. `search` and `clock` stand in the top line and take neither `title` nor `link`.

| Widget | Options |
|-|-|
| `apps` | `pinned`: up to 8 item ids a phone shows first |
| `uptime` | none |
| `machines` | none |
| `limits` | none |
| `figures` | `series`: draw the last values; `period`: what they cover; `rise`: by figure id, whether a rise is `good` (left out), `bad` or `neutral` (no change is drawn); `with`: further figure sources for the same card |
| `list` | `limit` |
| `feed` | `limit`, `images` |
| `weather` | none |
| `markets` | `with`: further quote sources for the same table |
| `table` | `columns`: 1 to 8 of `key`, `label`, `kind` (`text`, `link`, `state`, `time`, `number`), `tones` (by value, `good`, `warn` or `bad`), `filter` and `narrow`; `limit`: the rows shown first |
| `services` | `tabs`: 1 to 8 of `label` and `source`, one tab each, such as one per host; `source` of the widget feeds the first tab, Alerts |
| `search` | `engine` (an address with `{query}`), `bangs` |
| `links` | `items` (`label`, `link`, `icon`, `group`) |
| `clock` | `zones` (`label`, `zone`) |

An icon is a name from [Lucide](https://lucide.dev/icons), or `si-<name>` for a mark of [Simple Icons](https://simpleicons.org). The server serves them itself.

## The server

| Variable | Meaning |
|-|-|
| `STARTPAGE_DIR` | The folder of the two files |
| `STARTPAGE_STATE_DIR` | The last answers, history and earlier versions; `~/.local/state/basalt-startpage` |
| `PORT` | 7750 |
| `STARTPAGE_HOST` | Loopback; another address needs a token |
| `STARTPAGE_TOKEN` | 32 characters or more; a browser gives it once as `?token=` |
| `STARTPAGE_ALLOWED_HOSTS` | Further host names the server answers to, comma separated |
| `STARTPAGE_ALLOWED_ORIGINS` | Further origins that may ask, such as the browser extension's |

What the server refuses and why is in [concept.md](concept.md#security).
