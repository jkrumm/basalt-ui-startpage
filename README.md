# Basalt Startpage

Basalt Startpage is a start page and new tab page for your own apps and machines, in the [Basalt UI](https://basalt-ui.com) look. You describe it in a YAML or TypeScript file that is checked for meaning before anyone sees it, and that you or an agent can change safely. Its sources are generic (JSON over HTTP, RSS, probes, Prometheus, Uptime Kuma, weather), so it needs no integration for each app.

![Sample start page with invented data, showing from top to bottom links, weather, markets, mail, news and video feeds, what is running, machines, jobs, queue, limits, apps and 30 days of uptime.](docs/images/start-page.png)

[Try the demo](https://start.basalt-ui.com). All its data is invented.

## Start

It is not yet published to npm or an image registry, so you run it from a clone. Until you add your own files, it shows an invented sample page.

With [Bun](https://bun.com) 1.5:

```sh
git clone https://github.com/jkrumm/basalt-ui-startpage
cd basalt-ui-startpage
bun install --frozen-lockfile
bun run build
bun apps/server/src/main.ts
```

Open <http://localhost:7750>. It listens on this machine only. If the port is taken, start it with `PORT=7751 bun apps/server/src/main.ts`.

With Docker and Compose, from the clone:

```sh
echo "STARTPAGE_TOKEN=$(openssl rand -hex 32)" > .env
docker compose up -d
```

Open `http://localhost:7750/?token=<the token in .env>` once. To reach it under another name, see [Run it with Docker](docs/install.md).

## Your first page

Your page is two files in `~/.config/basalt-startpage/` (with Docker, in the `config` folder of the clone). `connections.yaml` holds addresses and is written by hand; `dashboard.yaml` holds what the page shows. Create the folder and both files (`mkdir -p ~/.config/basalt-startpage`), and the page updates within a second. For an app you run, change its address (in `url` of the connection and in `link`) and the `id` and `label` of the target. The `icon` is a name from [Lucide](https://lucide.dev/icons), or `si-` and a name from [Simple Icons](https://simpleicons.org).

`connections.yaml`:

```yaml
apiVersion: startpage/v1
connections:
  media: { type: http, url: http://nas.example.com:8096 }
```

`dashboard.yaml`:

```yaml
apiVersion: startpage/v1
sources:
  apps:
    type: probe
    use: media
    every: 60s
    targets:
      - { id: media, label: Media, url: /, link: http://nas.example.com:8096, icon: si-jellyfin }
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

The server asks the target's `url`, a path on the address of the connection, and shows the app as up or down with its response time. With Docker, `localhost` is the container itself, so write the address of the machine the app runs on. A file with a mistake leaves the page as it was and names the line on it; `bun packages/basalt-ui-startpage/src/cli/main.ts check` does the same in the terminal (with Docker, put `STARTPAGE_DIR=config` before it).

Every key is in [Configuration](docs/configuration.md).

## Agents

An agent can read your page, check a change, draw a picture of it, apply it and undo it. It never needs a secret. [Set up your agent](docs/agents.md).

## New tab

A new tab paints the last page at once from the browser's memory and then turns live, so a slow source never delays it. A browser extension makes the page Chrome's new tab; in Safari you only set the server's address as your homepage.

### Chrome

1. Run `make install extension`. It writes `apps/extension/dist/unpacked` and `apps/extension/dist/startpage-extension.zip`.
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

| Recipe                                               | Shows                                       |
| ---------------------------------------------------- | ------------------------------------------- |
| [weather](docs/recipes/weather.yaml)                 | The weather of your places, from Open-Meteo |
| [markets](docs/recipes/markets.yaml)                 | Crypto prices, from CoinGecko               |
| [hacker-news](docs/recipes/hacker-news.yaml)         | The front page of Hacker News               |
| [releases](docs/recipes/releases.yaml)               | New releases of projects on GitHub          |
| [videos](docs/recipes/videos.yaml)                   | New videos of YouTube channels              |
| [github](docs/recipes/github.yaml)                   | Open pull requests                          |
| [beszel](docs/recipes/beszel.yaml)                   | Machines from Beszel                        |
| [docker](docs/recipes/docker.yaml)                   | Containers, through a socket proxy          |
| [prometheus-node](docs/recipes/prometheus-node.yaml) | Machines from node_exporter                 |
| [uptime-kuma](docs/recipes/uptime-kuma.yaml)         | Apps and their uptime                       |
| [probe](docs/recipes/probe.yaml)                     | Apps up or down without a monitor           |
| [links](docs/recipes/links.yaml)                     | Search, links and a clock                   |

## Compared

[Glance](https://github.com/glanceapp/glance), [Homarr](https://github.com/homarr-labs/homarr) and [Homepage](https://github.com/gethomepage/homepage) are mature projects. Each of them does several things better than Basalt Startpage.

|                  | Configured by           | Better than Basalt Startpage at                                                            |
| ---------------- | ----------------------- | ------------------------------------------------------------------------------------------ |
| Glance           | YAML                    | Ready feed widgets (Reddit, Hacker News, YouTube, markets), custom HTML widgets, themes    |
| Homarr           | Dragging in the browser | Editing by mouse, users and groups with OIDC or LDAP, more than 80 integrations, actions   |
| Homepage         | YAML and Docker labels  | More than 100 service integrations, finding containers by their labels                     |
| Basalt Startpage | YAML or TypeScript      | A check of meaning, a picture before a change is live, undo, a new tab that paints at once |

Basalt Startpage has no users, no editing by mouse and no integration per app: where a service has a JSON API you write the mapping yourself, or take a recipe.

## More

[Configuration](docs/configuration.md), [agents](docs/agents.md), [Docker](docs/install.md), [design](docs/concept.md), [open work](docs/plan). Apache-2.0.
