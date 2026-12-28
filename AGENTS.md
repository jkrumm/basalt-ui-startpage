# basalt-ui-startpage

A self-hosted start page and new tab page in the basalt-ui look: a server collects, one YAML file describes the page, a
CLI lets agents change it safely.

Read `docs/concept.md` first: it settles the file format, the contracts, the API, the way the page paints, security and
the first screen. A change that departs from it changes that page in the same commit.

- **Public repo.** No real host, domain, IP, account, quota, monitor or service name in any tracked file, fixture, test,
  screenshot, commit or Issue text. Fixtures are invented; placeholders are `<your-domain>` and `<private-host>`.
- **Copy no code, CSS or template from Glance (AGPL-3.0) or Homepage (GPL-3.0).** This repo is Apache-2.0.
- **A gap in basalt-ui is filed on basalt-ui** with a repro (`factory issue new --repo basalt-ui`), never worked around here.
- Conventional commits, straight to master, no tool attribution.
