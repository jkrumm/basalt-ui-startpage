# Search, clock, links, feed

**Who and what.** The owner, opening a new tab to go somewhere.
**Answering parts.** One field that reaches every app, link and the web; one row of links; the time; the newest entries,
with their pictures.

The parts are in `packages/basalt-ui-startpage/src/react/widgets`; where each stands is the page's work. With a fine pointer search
has the focus from the first paint; a key typed outside a field, `/` too, brings it back. Its result list is the widget's own over basalt-ui's `Input`: the shipped
`Autocomplete` adds about 90 KB gzip to a first load bounded at 130 KB. Icons and feed pictures come from the page's own
server.

## Shot rounds

- 2026-12-29 r3: detect 100 (P0 0, P1 0); reviewer findings (P1 0)
