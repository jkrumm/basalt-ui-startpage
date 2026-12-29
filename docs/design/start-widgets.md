# Search, clock, links, feed

**Who and what.** The owner, opening a new tab to go somewhere.
**Answering parts.** One field that reaches every app, link and the web; the links by group; the time; the newest entries.

The parts are in `packages/basalt-ui-startpage/src/react/widgets`; where each stands is the page's work. Search takes no
focus by itself and `/` brings it. Its result list is the widget's own over basalt-ui's `Input`: the shipped
`Autocomplete` adds about 90 KB gzip to a first load bounded at 130 KB. Icons and feed pictures come from the page's own
server.

## Shot rounds

- 2026-12-29 r3: detect 100 (P0 0, P1 0); reviewer findings (P1 0)
