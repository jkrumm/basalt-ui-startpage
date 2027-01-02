<!-- oxfmt-ignore-start -->
<!-- about:start -->
# Basalt Startpage

Start page for your machines, limits and apps, in the Basalt look.

[![CI](https://github.com/jkrumm/basalt-ui-startpage/actions/workflows/check.yml/badge.svg)](https://github.com/jkrumm/basalt-ui-startpage/actions/workflows/check.yml) [![Scan](https://github.com/jkrumm/basalt-ui-startpage/actions/workflows/security.yml/badge.svg)](https://github.com/jkrumm/basalt-ui-startpage/actions/workflows/security.yml) [![npm](https://img.shields.io/npm/v/basalt-ui-startpage)](https://www.npmjs.com/package/basalt-ui-startpage) [![Release](https://img.shields.io/github/v/release/jkrumm/basalt-ui-startpage)](https://github.com/jkrumm/basalt-ui-startpage/releases) [![Licence](https://img.shields.io/github/license/jkrumm/basalt-ui-startpage)](https://github.com/jkrumm/basalt-ui-startpage)

[Website](https://start.basalt-ui.com) · [GitHub](https://github.com/jkrumm/basalt-ui-startpage)

Built with [Basalt UI](https://basalt-ui.com) and [Basalt Server](https://basalt-ui.com).
<!-- about:end -->
<!-- oxfmt-ignore-end -->

Basalt Startpage is a start page and new tab page for people who run their own apps and machines, in the [Basalt UI](https://basalt-ui.com) look. The page is one YAML or TypeScript file that you or an agent can change safely, checked for meaning before anyone sees it. Its generic sources (JSON over HTTP, RSS, probes, Prometheus, Uptime Kuma, weather) need no integration for each app.

**[Try the demo](https://start.basalt-ui.com)**, where all the data is invented.

![Sample start page with invented data, showing from top to bottom links, weather, markets, mail, news and video feeds, what is running, machines, jobs, queue, limits, apps and 30 days of uptime.](https://raw.githubusercontent.com/jkrumm/basalt-ui-startpage/master/docs/images/start-page.png)

## Start

Run the server from the published image, `ghcr.io/jkrumm/basalt-ui-startpage`, with Docker:

```sh
mkdir -p startpage
TOKEN=$(openssl rand -hex 32)
docker run -d --name startpage -p 7750:7750 -e STARTPAGE_TOKEN=$TOKEN \
  -v "$PWD/startpage:/config:ro" -v startpage-state:/state \
  ghcr.io/jkrumm/basalt-ui-startpage
echo "http://localhost:7750/?token=$TOKEN"
```

The last line prints the address to open. While the `startpage` folder is empty, you see an invented sample page. To reach the server under another name, see [Run it with Docker](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/install.md).

The npm package `basalt-ui-startpage` is the command line that checks, draws, changes and undoes your page. It does not run the server. It needs [Bun](https://bun.com) 1.5, also when started with `npx`.

```sh
bunx basalt-ui-startpage list widgets   # what a page can hold, with examples
```

## Your first page

Your page is two files in the `startpage` folder of the Docker command above (without Docker, in `~/.config/basalt-startpage/`). `connections.yaml` holds addresses and is written by hand; `dashboard.yaml` holds what the page shows. Create both files there, and the page updates within a second. For an app you run, change its address (in `url` of the connection and in `link`) and the `id` and `label` of the target. The `icon` is a name from [Lucide](https://lucide.dev/icons), or `si-` and a name from [Simple Icons](https://simpleicons.org).

`connections.yaml`:

```yaml
apiVersion: startpage/v1
connections:
  photos: { type: http, url: http://nas.example.com:2283 }
```

`dashboard.yaml`:

```yaml
apiVersion: startpage/v1
sources:
  apps:
    type: probe
    use: photos
    every: 60s
    targets:
      - { id: photos, label: Photos, url: /, link: http://nas.example.com:2283, icon: si-immich }
pages:
  - id: home
    sections:
      - id: top
        span: 12
        widgets:
          - { id: search, type: search }
      - id: apps
        title: Apps
        span: 8
        widgets:
          - { id: apps, type: apps, source: apps }
      - id: links
        title: Links
        span: 4
        widgets:
          - id: links
            type: links
            items:
              - { label: GitHub, link: https://github.com, icon: si-github }
```

The server asks the target's `url`, a path on the address of the connection, and shows the app as up or down with its response time. With Docker, `localhost` is the container itself, so write the address of the machine the app runs on. A file with a mistake leaves the page as it was and names the line on it. The command line does the same in the terminal:

```sh
STARTPAGE_DIR=startpage bunx basalt-ui-startpage check
```

Every key is in [Configuration](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/configuration.md).

## Agents

An agent can read your page, check a change, draw a picture of it, apply it and undo it. It never needs a secret. [Set up your agent](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/agents.md).

## New tab

A new tab paints the last page at once from the browser's memory and then turns live, so a slow source never delays it. A browser extension makes the page Chrome's new tab; in Safari you only set the server's address as your homepage.

### Chrome

1. In a clone of this repository (see [Development](#development)), run `make install extension`. It writes `apps/extension/dist/unpacked` and `apps/extension/dist/startpage-extension.zip`.
2. Open `chrome://extensions`, switch on Developer mode, click "Load unpacked" and choose the `unpacked` folder.
3. If your server has a token, open `<address>/?token=<token>` in a tab once.
4. Open a new tab. On the setup page, enter the server address and connect. Allow Chrome's permission request for that address, then choose which page a new tab opens.
5. If the server refuses the extension, add its origin (`chrome-extension://<id>`, named in the refusal message) to `STARTPAGE_ALLOWED_ORIGINS`, and check that the server's host name is in `STARTPAGE_ALLOWED_HOSTS`, as for any browser. Restart the server and connect again.

You can build the extension folder already filled in with your server's address and a page's id, so you type nothing in Chrome:

```sh
VITE_STARTPAGE_SERVER=https://<host> VITE_STARTPAGE_PAGE=<page-id> make extension
```

Load that folder, and a new tab opens the page without a setup page or a permission prompt, because the folder already holds that host's permission.

Add `chrome-extension://<extension-id>` to the server's `STARTPAGE_ALLOWED_ORIGINS`, or it refuses icons and timing reports. Chrome derives this id from the folder's full path, so keep the folder in place. `chrome://extensions` shows it.

To return to the setup page, open the extension's "Options".

### Safari

Safari needs no extension. In Settings, General, set "New tabs open with" to "Homepage" and enter the server's address as Homepage.

## Recipes

Each recipe is a whole page you can copy, or you can take its source and widget into your own. Where a second file is named `…connections.yaml`, copy it as `connections.yaml`.

| Recipe                                                                                                         | Shows                                       |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| [weather](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/recipes/weather.yaml)                 | The weather of your places, from Open-Meteo |
| [markets](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/recipes/markets.yaml)                 | Crypto prices, from CoinGecko               |
| [hacker-news](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/recipes/hacker-news.yaml)         | The front page of Hacker News               |
| [releases](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/recipes/releases.yaml)               | New releases of projects on GitHub          |
| [videos](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/recipes/videos.yaml)                   | New videos of YouTube channels              |
| [github](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/recipes/github.yaml)                   | Open pull requests                          |
| [beszel](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/recipes/beszel.yaml)                   | Machines from Beszel                        |
| [docker](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/recipes/docker.yaml)                   | Containers, through a socket proxy          |
| [prometheus-node](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/recipes/prometheus-node.yaml) | Machines from node_exporter                 |
| [uptime-kuma](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/recipes/uptime-kuma.yaml)         | Apps and their uptime                       |
| [probe](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/recipes/probe.yaml)                     | Apps up or down without a monitor           |
| [links](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/recipes/links.yaml)                     | Search, links and a clock                   |

## Compared

[Glance](https://github.com/glanceapp/glance), [Homarr](https://github.com/homarr-labs/homarr) and [Homepage](https://github.com/gethomepage/homepage) are mature projects. Each of them does several things better than Basalt Startpage.

|                  | Configured by           | Better than Basalt Startpage at                                                            |
| ---------------- | ----------------------- | ------------------------------------------------------------------------------------------ |
| Glance           | YAML                    | Ready feed widgets (Reddit, Hacker News, YouTube, markets), custom HTML widgets, themes    |
| Homarr           | Dragging in the browser | Editing by mouse, users and groups with OIDC or LDAP, more than 80 integrations, actions   |
| Homepage         | YAML and Docker labels  | More than 100 service integrations, finding containers by their labels                     |
| Basalt Startpage | YAML or TypeScript      | A check of meaning, a picture before a change is live, undo, a new tab that paints at once |

Basalt Startpage has no users, no editing by mouse and no integration per app: where a service has a JSON API you write the mapping yourself, or take a recipe.

## Development

With Bun 1.5, from a clone:

```sh
git clone https://github.com/jkrumm/basalt-ui-startpage
cd basalt-ui-startpage
bun install --frozen-lockfile
bun run build
bun apps/server/src/main.ts
```

Open <http://localhost:7750>. It listens on this machine only. If the port is taken, start it with `PORT=7751 bun apps/server/src/main.ts`.

## More

[Configuration](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/configuration.md), [agents](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/agents.md), [Docker](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/install.md), [design](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/concept.md), [open work](https://github.com/jkrumm/basalt-ui-startpage/blob/master/docs/plan). Apache-2.0.
