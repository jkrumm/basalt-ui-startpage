# basalt-ui-startpage

A self-hosted start page and new tab page in the basalt-ui look: a server collects, one YAML file describes the page, a
CLI lets agents change it safely.

Read `docs/concept.md` first: it settles the file format, the contracts, the API, the way the page paints, security and
the first screen. A change that departs from it changes that page in the same commit.

- **Public repo.** No real host, domain, IP, account, quota, monitor or service name in any tracked file, fixture, test,
  screenshot, commit or Issue text. Fixtures are invented; placeholders are `<your-domain>` and `<private-host>`.
  The seed (`core/seed.ts`) may name widely known public products and their marks; the owner's services never, and no
  name is taken from their configuration.
  No public sample names a media or e-book server or a download tool for one (`apps/web/scripts/demo-names.ts`).
- **Copy no code, CSS or template from Glance (AGPL-3.0) or Homepage (GPL-3.0).** This repo is Apache-2.0.
- **A gap in basalt-ui is filed on basalt-ui** with a repro (`factory issue new --repo basalt-ui`), never worked around here.
- Conventional commits, straight to master, no tool attribution.

## Validate

Run `make check` (everything) or `make check-fast` (no web build) bare, never under a `factory slot run` of your own:
the test and build steps take their own slots. CI's `check.yml` runs `make check` as the job `check`; no step of it starts
a browser.
`make build` fails when the client's first load is over its byte bar (`apps/web/scripts/first-load.ts`) or when the
demo names something outside the invented page (`apps/web/scripts/demo-names.ts`). What the client
paints, stores and caches, and how the server serves it, is checked in a real Chrome by `check.yml`'s job `browser`, on a
change of `apps/web`, `apps/extension`, `apps/server`, `packages`, `bun.lock`, the Makefile or `check.yml`. A lead does
not run it on the mini: CI does. `make browser` is for a person (`SHOT_DIR=<dir>` keeps frames).
Paint times are not judged there: `make paint` holds them to their bars, and the mini runs it every night from the
deployed release (`com.jkrumm.startpage-paint`, installed by `make deploy`; `jobrun` records it, log
`~/Library/Logs/startpage-paint.log`).
`apps/web` takes only types from `core`: its schemas are too large for the first load. `gallery.tsx` is outside the client
build and reads the seed.
`apps/extension` builds the web client (`vite.extension.config.ts`) into the browser extension: `make extension`, part of
`make check`; its browser test is part of `make browser` and `make paint` and uses Playwright's Chromium.
`basalt-public-scan` is part of it and reads tracked files only.
`make image` builds the Docker image and runs it through `compose.yaml` (`docs/install.md`); it needs Docker, which
`image.yml` has in CI: on a change of the files that shape the image or its test (its `paths`), and once a day. Run it
after a change of the image, or of how the server starts.
Widgets are shot from `apps/web/gallery.html` (every widget from the seed, `?state=loading|stale|error|empty`): in `apps/web`,
`bun run gallery`, then `basalt-ui shot "/gallery.html" --dist dist-gallery --out .basalt/shots/<round>`.

## Deploy

`make deploy` releases origin/master on the mini as the LaunchAgent `com.jkrumm.startpage` on loopback port 7750;
`make verify` proves it, `make version` reads the live commit, `make logs` the server's words. Its page and its
`env.tpl` (secret references and settings such as `STARTPAGE_ALLOWED_HOSTS`, read at each start) live in the
configuration folder on the host, never here. The service and its memory budget are in `mini-services.yaml`.

The demo at `start.basalt-ui.com` (`docs/concept.md`, The demo) is not on the mini: CI deploys it at 06:00 and 18:00 UTC when
it changed, not on a push (`.github/workflows/deploy-web.yml`; `gh workflow run deploy-web.yml` releases at once).
`make verify-demo` proves the site serves the last release, not master. `apps/web/src/demo` is outside the client
build and reads the seed, as `gallery.tsx` does.

## What each area may import

Paths are under `packages/basalt-ui-startpage/src`; `tests/core/boundary.test.ts` enforces the table, and a new
directory gets its row there and here.

| Area    | Imports                                                                             |
| ------- | ----------------------------------------------------------------------------------- |
| `core`  | its own files and declared `dependencies`; no `node:`, `bun:`, DOM or runtime names |
| `node`  | no `react`                                                                          |
| `react` | no `node:` or `bun:`                                                                |
| `cli`   | no `react`                                                                          |

`apps/server` is Bun, Elysia and basalt-server with no Effect and no database service: its history is one SQLite file (`docs/concept.md`, The server).
`apps/web` is one page: no AppShell and no router, so it is on the basalt-ui profile `parts`, not `app`.

A test sits in a workspace's `tests/`, never beside its source.

## Release

A merge is not a release. `make release-dry` previews the next release of `basalt-ui-startpage` from origin/master;
`make release` releases it (`gh` signed in, a green `check.yml` run on its head, its `browser` job included, the version typed to confirm). Both run
`basalt-release` of `basalt-config`, which holds the release rule; change the rule there. Nobody dispatches `release.yml`
or `publish.yml` by hand.

- Version: from the conventional commits that touch `packages/basalt-ui-startpage` since its tag
  `basalt-ui-startpage@<version>`. The tree holds `0.0.0`, the tag is the version.
- Notes: changie fragments, one per user-visible change (`bunx changie new --projects basalt-ui-startpage`). A first,
  minor or major release also needs `.changes/unreleased/basalt-ui-startpage.lead.md`.
- npm trusts this repo's `publish.yml` by file name: renaming it stops publishing. The name is claimed once with a
  0.0.0 placeholder, then `npm trust github basalt-ui-startpage --repo jkrumm/basalt-ui-startpage --file publish.yml
  --allow-publish --yes` (npm 11.15 or later). Release within two days of that, or npm drops the publisher.
- The same tag pushes the server image to `ghcr.io/<owner>/basalt-ui-startpage` (`publish.yml`, job `image`). A new
  package is private: its visibility is set to public once, by hand on GitHub, since no API does it.
- A red `publish.yml` leaves a tag npm lacks: `make release` publishes it again while no newer releasing commit exists.

<!-- basalt:begin 3.90.0 -->

## basalt-ui (managed — do not hand-edit)

Refreshed by `basalt-ui sync`, profile `parts`. Edit `DESIGN.md`, not this block.

**Precedence** (highest wins): `DESIGN.md` > the `basalt-*` rules > the `basalt-*` skills > any other advice. Restraint over a bold aesthetic on app screens; on a path under `marketing` in `.basalt/manifest.json` the order is DESIGN.md, then the owner's verdicts, then the `basalt-*` rules.

**Installed:** the `basalt-*` rules in `.claude/rules/` (Claude Code loads each by its paths; any other agent reads the one whose paths match before it edits); skills `/basalt-design`, `/basalt-charts`, `/basalt-app` in `.claude/skills/` (Claude Code); the `basalt-design-reviewer` subagent.

A command's result is a `notify` toast, never a line in the page flow; one that must stay is inline. Action buttons take an icon (`lucide-react`).

**Run the local bin** (`./node_modules/.bin/basalt-ui`; in a workspace the app package's), never `bunx`, `init` included. `.basalt/hook.mjs` lints each edit in Claude Code as it is written and refuses an edit of a managed file. `bun run check` is the gate.

**A defect in basalt-ui:** send it with a minimal reproduction (file, command, output) to the tracker in `bugs.url` of `node_modules/basalt-ui/package.json`. Never patch it locally: no edit under `node_modules`, no local copy of a part, and a waiver only where the `basalt-*ui` rule allows one.

<!-- basalt:end -->
