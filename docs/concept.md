# Concept

Settled on 2026-12-28. The owner's words: "amazing compact and beautiful overview", "amazing capabilities for configuration
with agents", "Machines, Subscriptions, Apps", "work as a startpage for new tabs, very fast rendered", then more data
"loaded in the background", "open, flexible, agnostic". Every other choice on this page is the plan's and may be
changed by a better reason.

## What it is, against the others

| | Glance | Homarr | Here |
|-|-|-|-|
| The page is | YAML | rows in a database | YAML with a schema, checked by meaning |
| A new tab | waits for the slowest source | asks the server for a snapshot | paints the browser's own last page, then live |
| An agent | edits the file blind | calls an API | reads, checks, renders a picture, applies, undoes |
| Data for a widget | Go templates to HTML | an integration per app | a typed shape any source can fill |
| Memory, idle | about 6 MiB | about 200 MiB | under 120 MiB, one process |

Both competitors, and Homepage, have an agent door by now. The difference is the loop: a semantic check, a picture of the
result before it is live, and an undo.

## Two files

Folder `$STARTPAGE_DIR`, default `~/.config/basalt-startpage/`.

- `dashboard.yaml`: sources and pages. Agents and tools write it, or `startpage build` does from `dashboard.ts`.
- `connections.yaml`: origins, secrets by reference, commands. Written by hand only; no tool of this repo writes it.

```yaml
# connections.yaml
apiVersion: startpage/v1
connections:
  kuma: { type: uptime-kuma, url: https://status.example.com, auth: { basic: { user: '', password: '${env:KUMA_KEY}' } } }
  queue: { type: http, url: http://127.0.0.1:9000, auth: { bearer: '${file:/run/secrets/queue}' } }
```

```yaml
# dashboard.yaml
# yaml-language-server: $schema=https://raw.githubusercontent.com/jkrumm/basalt-ui-startpage/master/packages/basalt-ui-startpage/schema/startpage.schema.json
apiVersion: startpage/v1
sources:
  apps: { type: uptime-kuma, use: kuma, every: 60s }
  jobs:
    type: http
    use: queue
    path: /v1/jobs
    every: 30s
    shape: list
    map: 'jobs[].{id: id, label: title, value: state}'
pages:
  - id: home
    sections:
      - id: apps
        title: Apps
        span: 8
        widgets: [{ id: apps, type: apps, source: apps }]
      - id: work
        title: Work
        span: 4
        widgets: [{ id: jobs, type: list, source: jobs, link: 'https://jobs.example.com' }]
```

A section has an order and a span of twelve columns, never x and y. Narrower screens follow from order and span. Every
section and widget has an `id`, unique in the file among its kind, so a patch can address it.

A source also takes `timeout` and `staleAfter` (three times `every` if left out), a widget `title` and `link`. The other keys are
the settings of its type; a key the type does not know is an error. A widget's `link` is where the title of its card leads;
`search` and `clock` stand in the top line with no card, so they take neither `title` nor `link`. `auth` is one of `basic`, `bearer` and `header`, and its secret
is always written `${env:NAME}` or `${file:/path}`. The schemas are in `packages/basalt-ui-startpage/src/core`.

Editors get the JSON Schema of both config files from `packages/basalt-ui-startpage/schema/startpage.schema.json`, which is written from the schemas in code. The server reads both files every quarter second and takes a new version once it reads the same twice.
A secret file that `connections.yaml` names is read with them. A folder without `connections.yaml` has no connections.

## A page in TypeScript

A page can be written in TypeScript as `dashboard.ts`, so a wrong name or shape fails while you write it. The file
default-exports `defineDashboard({ sources, pages })` from `basalt-ui-startpage/config`, takes the keys of
`dashboard.yaml` without `apiVersion`, and imports nothing else (see
`packages/basalt-ui-startpage/examples/dashboard.ts`). Its types come from the same schemas as the check: source settings,
spans of 1 to 12 and http or https links. A widget takes only an existing source whose shape it draws.

`startpage build` type-checks the file with the checker inside Bun, so there is nothing to install. It runs the file in
its own process with only `PATH` in the environment, checks the result like YAML and writes `dashboard.yaml` under the
same lock and history. With any problem, nothing is written. The written file names its origin in line one, and `apply`
refuses to patch it; removing that line makes it a YAML page again. `undo` brings back both files. The server only reads
YAML and never runs code. `connections.yaml` stays YAML written by hand, and YAML alone remains a full way to write a
page.

## Sources and widgets

A **source** runs on the server only: `{ type, settings, shapes, shapeOf?, fetch(ctx) }`, `ctx` holding an abort signal, the
guarded `http`, the time and `shared` (see The server). A type that can fill several shapes has the file name one, unless its settings settle it
(`shapeOf`, as a preset of `clickhouse` does). A **widget** declares the shapes it accepts. The
checker refuses a pair that does not fit.

| Shape | One item | Drawn by |
|-|-|-|
| `status` | id, label, state (ok, warn, down, paused, unknown), since, link, icon, group, latency, uptime, series, incidents | apps, uptime |
| `machine` | id, label, state, since, at (last sample), cpu, memory, disk (percent), note | machines |
| `meter` | id, label, value, max, unit, target, resetsAt, group, icon | limits |
| `stat` | id, label, value, unit, trend, link, series | figures |
| `list` | id, label, value, state, detail, link, at, image | list, feed |
| `row` | id, link, and any further key with a text, number or boolean | table |
| `weather` | id, label, zone, units, credit, here, now, hours (48), days (8) | weather |
| `quote` | id, label, detail, link, price, currency, day, week, year (percent since January), series (closes of the last month, at most 400) | markets |

Source types: `http` (JSON, mapped with JMESPath), `file`, `feed` (RSS and Atom), `probe`, `uptime-kuma`,
`prometheus`, `clickhouse` (OpenTelemetry tables), `open-meteo` and `command` (off unless the server starts with `--allow-commands`;
an argument list, no shell, defined in `connections.yaml`). Widgets with no source: `search`, `links`, `clock`.

`http` takes `path`, `query`, `method` (`GET` or `POST`), `body` and `map`; `file` takes `path` (absolute or `~/…`) and `map`,
and reads only a file that holds an object or a list. A request over HTTP names its client `basalt-ui-startpage` unless the source names one. `command` takes `map` alone: its connection holds the program, its
arguments and its environment, and no shell reads them; the source's `timeout` ends the command and the children in its
process group, and a child that leaves the group keeps running; the output is 10 MB at most. A program that fails shows as its exit code, since its stderr is
dropped; the connection's `exitHints` can say for a code what to do (a login that ran out), and that line stands
over the last data. A `map` gives the list of items, a key that comes out `null` is left
out, and a map that misses names the keys the answer has at that place, never a value. A filter that compares a key no
element has is such a miss; `not_null(key, '')` compares one that is only sometimes there. The types are listed in
`packages/basalt-ui-startpage/src/node/sources/index.ts`.

**`open-meteo`** takes a list of places, one `weather` item each. Settings: `places` (id, label, latitude, longitude;
the first is shown), `units` (`metric`, the default, or `imperial`), `here` (off unless set). It asks
`https://api.open-meteo.com/v1/forecast` without a key, one request for all places, every 15 minutes. Each item holds now
(temperature, felt temperature, condition, day or night, wind), the next 48 hours and 8 days. A condition is a word from
a closed list made from the WMO code, never the number. Times are absolute; a day's `date` is in its place's zone. An
hour without a temperature and a day without a low or high are left out.

Free use is non-commercial, under 10,000 calls a day (5,000 an hour, 600 a minute), with attribution under CC BY 4.0:
every item carries the credit, and whoever draws it shows it. With `here` on, the server also answers for the reader's
own place without storing it: `GET /api/weather/:source?lat=&lon=` (see The server). Its items say `here: true`, so a
page knows it may ask.

The `feed` source turns RSS or Atom feeds into one list, newest first. An entry's picture is the one the feed names, else the first in its text. It takes `feeds` (their addresses), `limit` (entries in all, 30 by default) and `perFeed` (entries of one feed, 10 by default). An entry held by two feeds appears once. Text is plain, and links are only http or https. Unchanged feeds are asked conditionally, and a failing feed keeps the entries it gave last.

Write a public address in full; literal private addresses and local host names are refused. To read private feeds, set `use` to an `http` connection and give each feed as a path starting with `/`, which is read from that connection.

`clickhouse` takes a `preset` or a `query`. `preset: hosts` turns the OpenTelemetry host metrics
(`system.cpu`, `system.memory` and `system.filesystem` `.utilization`) into one machine per `host.name`: CPU without idle
and disk wait, used memory, the fullest writable disk. A host is `ok` while its newest sample is under ten minutes old and
`unknown` after; one silent for seven days drops out unless `hosts` names it. `preset: errors` counts error logs and spans
with an error status per service over `window` (24h), its trend the change against the window before; `services` picks them.
A `query` is one SELECT whose columns are named after the keys of the shape, a time as ISO 8601 text; anything else is
refused before it is sent. Every read is a GET, which ClickHouse runs read-only, and `limit` (100) is in the SQL. Its time
limit is the source's `timeout`: a `readonly=1` user may send no setting, so the server's own limit comes from that user's
profile. Give the connection a user with `SELECT` on the telemetry database and nothing else.

`uptime-kuma` reads `/metrics` when its connection has an auth (basic, the API key as password), else the public status
page named by `page`. `/metrics` has no group, leaves out group monitors and drops paused or deleted ones, so groups come
from `page` or `groupBy` (a tag, or a pattern of the name). A status page counts every listed entry and cannot tell a
paused monitor apart. It filters by `groups`, `name` and `notUp`.

`prometheus` takes named `queries`, joined by the label in `by`: `state`, `cpu`, `memory` and `disk` for machines, `state`
and `latency` for status, `value` and `trend` for figures. `probe` takes `targets`, each a path on its connection or a
full public address that needs no connection. A redirect counts as an answer.

`series` is a short run of past values, there only when a widget draws it: `uptime` always, `figures` with `series: true`.
`limits` draws the meters of one `group`, such as the windows of a subscription, as one block under its mark and name.
`services` says whether everything runs, per host (see The card of services). `apps` takes `pinned`, the ids a phone shows first, followed by whatever is off; the rest is behind one press. It draws
`latency` and `uptime` where a source gives them. `search` takes `engine` and `bangs`, addresses with `{query}` in them. `markets` takes `with`, further sources of quotes for the same table (see The market table). `figures` takes `period`, what its line and change cover, where a source brings its own past, `rise`, what a rise means per figure id: `good` (the default), `bad` or `neutral`, and `with`, further sources whose figures stand in the same card. A row reads as label, line over the free width and value at the right edge, so the values of a card end on one edge. A change stands before the value, green or red, only where a rise is good or bad; a neutral figure shows none. A card of one figure sets its value large at the bottom right and takes the card's height.

Every source result travels in one envelope: `{ shape, data, at, state: loading | fresh | stale | error, error, staleAfter }`. An
error keeps the last good data. A source that read only part of what it was asked for gives what it has with state
`error` and says which part is missing; it is read again on its usual clock.

## The server

One Bun process on Elysia with basalt-server, no Effect and no database service, as basalt-ui-draw opts out. It collects on its
own clock: `every`, a timeout (5 s), one flight per source, backoff on errors. Sources of type `http`, `command` or
`clickhouse` whose request is the same (connection, and path, query, method and body, or command, or statement) and whose
`every` and `timeout` are the same share one flight: the upstream is asked once and each source maps the answer for
itself, so they never disagree, and a failure reaches each of them. They back off only when all of them fail. A request never waits for an upstream. The last
state is on disk, in `state.json` in `STARTPAGE_STATE_DIR` (default `~/.local/state/basalt-startpage/`), so a restart or a
changed file loses nothing.

Where a source does not say when a state began (`since`), the server notes it at the read that first finds the new state; a state already there at the first read has no beginning, and the sentence names none.

The server remembers thirty days of figures and states, and the page's short series come from that memory.
`history.sqlite` beside `state.json` holds every state and number per item for a day, then one row per hour for thirty
days. A status item's series is each day's worst state over thirty days, with the uptime of those days; a figure's is
the last value of each of 24 hours, with the change against a day before. A status item's `incidents` are when it was
off in those thirty days: at most the newest 20, each with `state` `warn` or `down`, `from` and `to`, with `to` left out
while it lasts. Times are exact for the last day and known to the hour before that; an incident known by the hour says
so with `byHour`. What a source says about its own past wins: one that gives a series or incidents gets none derived. A
source whose settings filter by state (`uptime-kuma` with `notUp`) lists an item only some of the time, so nothing of it
is remembered and it has no derived series, incidents or uptime. A lost or broken file starts anew.

The server serves the built client too, one route per file it has at its start: `index.html` and `sw.js` are never cached,
files under `assets/` for good. A folder with neither file shows the invented page. Files that never were good show an
empty page with their problems, never invented data.

- `GET /api/snapshot`: the pages, every envelope and the problems of the files, with an ETag. No setting of a source is in it.
- `GET /api/icons/:name`: an icon of the self-hosted sets by name: lucide, and the product marks of simple-icons as
  `si-<slug>`. A lucide icon is drawn in the colour of the text, a brand mark in its brand's colour, made lighter or darker where it would be lost on the page. A letter for a name the set does not have.
- `GET /api/images/:source?item=`: the picture of a feed entry, for a widget with `images: true`. The server reads the address the source gave, which has to be public, and passes on a raster picture of at most 2 MB. The browser asks nobody else.
- `GET /api/weather/:source?lat=&lon=`: one `weather` item for a point, only for an `open-meteo` source with `here` on (else
  403). The server rounds the point to 0.1 degree, keeps an answer 15 minutes, holds at most 50 points and asks upstream at
  most 60 times an hour (429 past that); see Security.
- `GET /api/events`: server-sent events, one per changed source, and one when the pages or problems changed. Each is an unnamed frame with an `id`, its data one `SnapshotEvent` as JSON.
- `GET /health`: with `version`, the commit.
- `POST /api/paint`: one paint timing per page open, `{ ms, device }` with device `phone`, `tablet`, `desk` or `wide`, into
  telemetry.
- No request ever carries a URL of an upstream. The browser asks by source id, and for the weather of its own place.

The image (`apps/server/Dockerfile`, for amd64 and arm64) is this process with the built client. It runs as a user
without root on a read-only file system with two mounts, `/config` (read only) and `/state`, and has a health check.
`compose.yaml` starts it with a token, since it listens on every address inside its container (docs/install.md). Goals:
120 MB compressed, 120 MiB idle.

## Painting

One static client, built once: the server serves it, the browser extension packs it, the public demo feeds it invented data.

1. `paint.js`, small and without React, puts the last rendered page from local storage on the screen.
2. After that frame, React takes over with the last snapshot from the same store. `paint.js` loads it: the build leaves
   the client's entry as a preload, since a script tag ran React before the first frame.
3. The client fetches `/api/snapshot`, then listens to events. A value changes in place; nothing moves.

Goal on a Mac: first content under 100 ms after the tab opens, measured in a test. On a phone's cold start it is measured
and written down, not promised. Data older than its `staleAfter` says its age. With the server away the page stays, says
once how old it is, and links and search work. JavaScript before the first live value: at most 130 KB gzip.

The client paints a new tab from the markup and data of the last page, which it stored, then turns live. The stored page names no age: ages, reset times and relative times appear once the page knows the time. Some chunks are not part of the first load: the event stream, since the snapshot brings the first live value, the small charts of figures and uptime, the weather widget, the market table, the card of services and the table of rows, each in a box that holds their place. A service worker serves the client's own files cache first, so a new tab never waits for the server. `/api` and any address with a query string go to the network. A hidden page closes its event stream, because over plain HTTP a browser allows six connections per origin. To keep the first load small, the client checks only a snapshot's structure, and the full schemas stay on the server. The build fails when first-load JavaScript exceeds 130 KB gzip. It runs Vite on Bun everywhere, as the image does, which has no Node: Node chunks the same source differently, and a local build that measures less than the image lets a red image through. `make browser`, separate from `make check`, checks in a real Chrome that the last page paints first and that nothing moves; CI runs it on every change of what shapes it, and judges no time there. `make paint`, which the mini runs once a night from the deployed release, holds the paint times to their bars. It judges the second fastest of ten loads against 90 ms while at least half the host's CPU is idle over the second before the loads and the second after them: a loaded host stretches loads and never shortens one. On a busy host, or one whose idle share cannot be read (top's second sample on macOS, `/proc/stat` on Linux), the bar is a gross 250 ms: host load moves a load by tens of milliseconds, while a paint that waits on the page's own work takes hundreds, so that paint fails on any host. The extension's warm paint follows the same rule, under 100 ms while idle and 250 ms otherwise. A bar on the second fastest load tells a slow client from a busy host only while the first frame waits for no React: with it, an unchanged client measured 96 to 128 ms on a loaded mini, without it 80 to 84.

## The market table

The market table is one card with one table and one row per market. A row shows the name (with a second line where a source gives one), the last price in its currency (an index has none), a line of the closes of the last month (its column says `30 days`), and the change over a day, a week and since January, always in percent, never in points, with the sign and colour of its direction. A long name wraps at its spaces. A row opens its link. basalt-ui's `StaticTable` draws it without sorting, filtering, paging or column menus, because `DataTable` would add about 11 KB to the first load.

A table can read several sources, `source` and then those of `with`, each handing on numbers, never text. A row stands where its id is first given, and later sources fill only what it lacks, so one can give prices and closes and another finished figures or a second line. The card takes the worst state of its sources and the age of the one that gets old first. A narrow card drops the line and keeps the price and the three changes.

## The table of rows

`table` draws the rows of any source: the page file names its columns, their kind and their order, and the rows keep the order the source gives, so the source puts first what matters. A press on a column head sorts by it, a second turns the order, a third returns to the source's: a time starts with the latest, a state with the bad before the good, and a row without a value stands last. With `limit`, only that many rows are shown, after filter and sort, and one press in the head shows all; like the filter, neither is kept. A `link` column holds the name of a row: it wraps and opens the row's `link`, and the whole row is its target. A `state` column is a word with a mark, coloured only for the values its `tones` name. With `filter`, a press per value above the table shows only its rows; the choice is not kept. A `time` is drawn as an age. A card under 50 rem keeps the columns marked `narrow`, else the name, the first state and the first time. The card reads only and starts nothing.

basalt-ui's `StaticTable` draws it, with a press in each head and the order computed here: `DataTable` would put the page over its first-load budget, loaded with the widget or not. The table arrives after the first load, as the market table does.

## The card of services

One card with its tabs at the right of the head: plain buttons, as the weather's places are, because basalt-ui's `Tabs`
would add about 6 KB to the first load, drawn lazily or not. The first tab, Alerts, holds only what is down or in warning, with since
when, or one line that nothing is. It joins the widget's `source`, such as all monitors, with whatever is off in the
tabs, each id once, so nothing off on a host is missing from it. Then one tab per entry of `tabs`, such as one per host,
with the services of its source. A tab wears a count only while something in it is off. A row is one line: name, state,
then since when for one that is off, else the response time or the uptime. A service that is `paused` was stopped on
purpose: it says Stopped, stands last and counts nowhere. A source that could not be read is said, and Alerts never says
that nothing is off while one is. Only the open tab is drawn. A phone shows the first eight rows, and never fewer than
what is off. The card starts, stops and restarts nothing. It reads what a source already reports; there is no collector of
its own.

## The weather

One card, of one place: now, the next 24 hours and the next 7 days, left to right on a wide card and stacked on a
narrow one, at most 200 px high when wide. The hours are one temperature curve with a figure and a condition mark every
third hour, rain as bars below with its chance above 20 percent, night lightly shaded between sunset and sunrise, with
each sunrise and sunset and its time in a row of its own under the curve. The current reading has no tint and names the
wind when the source gives it. The days are highs and lows as two curves on one scale, each day with its chance of rain
above 20 percent and, under it, the amount if there is any; where a day's column is too narrow for the unit, only the first amount carries it, and only the first chance its mark and "%", the mark hanging into the empty days before it. The curve takes its colour from the temperature, the only colour beside rain
(DESIGN.md, Series). Pointing at an hour or a day, or the arrow keys, reads it where "now" stands.

The places of the source are tabs in the card's head; the browser keeps the chosen one. A source with `here` on also
offers "Here", which rounds the location to 0.1 degree and never stores it. The choice itself is kept like any other
place. The browser asks the reader for the location only on a press: a new tab with "Here" chosen reads it only where it
is already granted, and otherwise shows the first place. The browser extension has no "Here". The credit to Open-Meteo stands in the card.

## The browser extension

Chrome takes no address for its new tab, so `apps/extension` is a Manifest V3 extension with
`chrome_url_overrides.newtab`: the web client packed in as it is built, with a setup page beside it, and no code loaded
from anywhere. `make extension` writes `apps/extension/dist/unpacked` and its zip.

- The setup page asks for the server's address, the page a new tab opens and the host permission of that one address. It
  is the only permission; the two settings are in the extension's own local storage.
- A folder can be built filled in (`VITE_STARTPAGE_SERVER`, `VITE_STARTPAGE_PAGE`): it declares that one host's permission
  in its manifest and needs no setup. What the setup page stores wins over it.
- The client keeps its relative `/api` requests; in the extension they are sent to that address with the server's cookie,
  and icons and pictures take the address too. There is no service worker: the files are at hand.
- The server answers the extension once its origin is named in `STARTPAGE_ALLOWED_ORIGINS` (whole origins, comma
  separated).
- The stored page paints with the server away. Under 100 ms holds while the extension's process runs; the first tab that
  starts it costs what an empty extension page costs.

Safari needs none of this: it takes the server's address as its home page for new tabs. Not built: the Web Store, a
signed Firefox add-on and a Safari extension.

## The demo

`https://start.basalt-ui.com` is the client's page over the invented data, as static files on a Cloudflare Worker: no
server, no account, nothing collected. A few values move; no state changes and nothing changes its place. One line above
the page says the data is invented and opens the YAML behind it, beside the page where it is wide enough and in its place
where not. A static site has no route for the pictures of a feed, so the demo's page and its YAML ask for none.

`bun run demo` in `apps/web` builds it into `dist-demo`. The build fails when a built file names a host outside the
seed (beside the few a library carries and the demo's own address, which its share card names), a home folder, a mail address or anything the public scan knows; a plain word it
cannot judge, so the demo's data comes from the seed alone. It is part of
`make check`. CI deploys it through Alchemy (`infra/`) at 06:00 and 18:00 UTC when what it is built from changed, and on a
hand start, never on a push; `make verify-demo` proves it serves the commit of the last run that deployed. The hostname is attached to the Worker once by hand, not by the stack.

## For agents

The CLI is `startpage`. JSON on stdout with `--format json`, messages on stderr, never a prompt. An error is
`{error:{kind,message,file,line,column,hint,fix}}`, `fix` a command line to run as it is.

| Verb | Does |
|-|-|
| `schema`, `list sources\|widgets\|shapes` | what can be written, each with an example |
| `show` | the page as it is, with ids and the state of each source |
| `check [--live [--allow-commands]]` | parse, references, shapes; live also calls each source and prints the keys a map missed |
| `apply <patch.json> [--dry-run] --rev <rev>` | add, set, move or remove by id; a stale revision is refused |
| `render [--patch <patch.json>] [--screens phone,tablet,desk,wide]` | pictures of the page as it would be |
| `build` | `dashboard.yaml` from `dashboard.ts`, types checked |
| `history`, `undo [<rev>]` | every accepted version, hand edits included |

The `startpage` command line behaves the same way for every verb, and checking a page needs no secret. Every verb exits
0 when done, 1 when the page has problems, 2 on wrong usage and 3 when it could not run. `check` prints its findings on
stdout, each with the fields of an error, while wrong usage is an error on stderr. `show` asks the server at `--url`,
else at `STARTPAGE_HOST` and `PORT`, and a server that is away is not an error. It sends `STARTPAGE_TOKEN` only to
loopback and to the names in `STARTPAGE_HOST` and `STARTPAGE_ALLOWED_HOSTS`. `check` and `show` read no secret of `connections.yaml`;
`check --live` reads them. It runs the program of a command source only with `--allow-commands`, as the server does.

`render` draws one page with the built client in an installed Chrome, through `playwright-core`, an optional peer
(`STARTPAGE_CHROME` names another Chromium). It serves the client for that long on a loopback port that answers its own
browser alone. The data is the running server's last snapshot, else `state.json`, or with `--fixtures` an object of source
ids, each with a list of items; a source with none is drawn as loading, and it says which. It writes nothing to the
configuration or the state. A `dashboard.ts` that is the page is drawn as `build` would write it, so before it is built.
The client is the one the package ships (`client/`, written when it is packed), else a checkout's `apps/web/dist`, else
`STARTPAGE_CLIENT`.

The package ships the skill `skill/SKILL.md`: how an agent changes a page with these verbs, and what keeps it calm.

A patch changes the page safely and reversibly: it is a JSON list of `add`, `set`, `move`, `remove` on a `source`,
`page`, `section` or `widget` by id (`startpage apply --help` shows each). It splices the text, keeping comments and
formatting of untouched lines; comments directly above a list entry move or leave with it. A splice that would mean
anything else, or a result with a problem, is refused. The write is an atomic rename, one writer at a time, and
`connections.yaml` is never written. The server reloads on a change; an invalid file keeps the last good page and says so
on it.

Every accepted version of `dashboard.yaml` is kept under `history/` in the state folder, one history per page folder, 200
at most, never in anybody's git. A built version keeps the `dashboard.ts` it came from beside it, and `undo` sets
unbuilt edits of that file aside as `dashboard.ts.replaced`. `apply` and `undo` keep what they write and what they found, and a running server keeps
the edits made by hand. `undo` writes an earlier version as a new one, and running it again goes one further back. A file
with problems that it replaces is set aside as `dashboard.yaml.replaced`.

## Security

- It listens on loopback; `STARTPAGE_HOST` names another address, `PORT` the port. Another address needs `STARTPAGE_TOKEN`
  (32 characters or more: letters, digits and `. _ ~ -`), or the server refuses to start. A program sends it as a bearer
  header; a browser gives it once as `?token=` and keeps a cookie. `/health` needs none.
- `Host` and `Origin` are checked on loopback too. A name beside the loopback ones is listed in
  `STARTPAGE_ALLOWED_HOSTS`, comma separated, and an `Origin` has to be the host of the request, or one named in
  `STARTPAGE_ALLOWED_ORIGINS`.
- A secret is a reference and is only sent to the origin of its connection. Redirects to another origin are refused.
- A source reaches the network through `guardedFetch` alone: a path on its connection, or, for a source type that
  declares public origins in `dashboard.yaml` (`feed`, `probe`) or one of its own (`open-meteo`), a full address on one of
  them, which gets no auth and may not be private.
- The reader's place is rounded to 0.1 degree (about 11 km north to south) before the server does anything with it. It is
  held in memory only (at most 50 points, 15 minutes) and goes only to Open-Meteo. It is never logged, stored or put in
  telemetry: a request span holds no query. A proxy in front may log queries; turn that off for this path. No setting of
  a source and no coordinate of the file is in the snapshot.
- Private addresses are normal targets of a connection; link-local and cloud metadata addresses are refused. The request
  connects to an address that was checked. A body is at most 10 MB unpacked, and a request ends after 60 s at the latest.
- Text from upstreams is drawn as text. A link is http or https. No HTML and no scripts in what the server reads.
  `dashboard.ts` is code, run by `startpage build` alone, for whoever can already write the folder.

## The first screen

A start page first, a status board after. The owner, 2026-12-31: "the start page looks kind of dead", "there is so much
space lost in the cards", "the news are all in separate sizes", "it's more like a dashboard than like a real start
page". So what is read comes first and operations last, colour comes from brand marks and pictures (never from frames or
backgrounds), and a change takes the colour of its direction. Still dense (2026-12-30, "too spacious"): no app shell, no
frame in a frame, no explaining sentences, nothing that moves under the pointer.

A card is one head line of 32 px with its title, what it covers and, if something is wrong, the age of its data and the
error in place of what it covers. Under it stand rows of one line: 28 px, 32 px for an entry with a picture or a figure,
36 px for an app. A list with nothing in it is one calm line, such as "Nothing here right now".

**Cards of one row end together, and none keeps an empty floor** (at most 24 px; `apps/web/browser/floor.ts` holds it).
A list or a feed asks room for its `limit` of rows; where a neighbour makes the row taller it shows more of what it
holds, whole rows only (`styles.css` counts them by the list's height, so it needs no script), and the rows share what
is left. Machines, limits and figures spread their rows over the height; the weather's curves and the market table grow.
Stacked, on a phone, every card has its own height. There a machine's three meters stand on a second line under its name, each saying what it measures, and so do the value, detail and age of a list entry that has a detail, a value or a state, so its label has the first line to itself.

The sample, at 1512 by 860, holds search, links, weather, mail, the feeds and the markets without scrolling:

1. Top line: the search, the main thing of the page, with one mark for live or its age, clock and date at its end. Under
   it the sentence made from the states ("All well", or what is off since when).
2. Links as one row of marks with names, under no card.
3. Weather on 8 columns beside the markets on 4. The weather is the one large picture of the screen.
4. Mail and videos each on 4 beside four feeds, so the feeds stand two by two. Every entry has one size. A feed with
   pictures shows one beside each entry that has one; a card of one feed leaves the feed's name out of its rows.
5. Operations: the card of services on 12; machines, jobs and the queue on 4 each; limits on 12; then, for a page that
   draws every app, the tiles on 12 and the uptime strips on 12, each as wide as its cell. A tile says how its app is: a neutral mark while it is up, with response time and 30 day uptime; off, the
   state in colour and for how long. The value of a list entry whose `state` is off carries its colour. One day is
   focused across all strips at once. Pointing at a day, pressing it or moving to it with the arrow keys marks it in
   every strip and dims the other days. A line under the strips names that day and each app that was off then, with how
   long, worst first, and puts overlapping incidents together. With no focus, the line shows today. A day is a calendar
   day in the reader's own time zone.

Search and clock stand in the top line wherever the file puts them. A start page is for starting: with a fine pointer the
search has the focus from the first paint, and a key typed anywhere outside a field goes into it; Ctrl and Cmd shortcuts
stay the browser's, and Space still scrolls. What is typed into the painted page moves into the live one. `/` brings the
reader back, and Escape on the empty field lets go, so the keys of the pages work. A device with a coarse pointer gets no
focus, as its keyboard would cover the page. Whether a new tab gives the page the focus is the browser's choice. Several
pages are tabs in the top line, each with its key (1 to 9) and its own address (`#id`); a new tab shows the first. The
sentence names a time of day, or a day for what is older than one, never an age, and names a source that could not be
read. A problem of the files is one line under it, with file and line.

At 390 by 844: search without focus on its own line, the sentence with the mark, the links wrapped, then the sections in
the file's order: eight pinned apps two across, the two tightest limits, and three rows of every long list; the head of
a folded card has the press for the rest. What a finger opens is at least 40 px high, so a feed entry sets its source
and age under its title there. The apps, limits and uptime fold by the width of their card, lists and feeds by the width
of the page.
