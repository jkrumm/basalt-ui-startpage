---
name: startpage
description: Change a Basalt Startpage (start page, new tab page, dashboard) safely with the startpage CLI. Use when asked to add, move, remove or restyle anything on the page, add a source (a feed, a monitor, metrics, an API), or look at how the page would be.
---

# Changing a start page

The page is a folder, `$STARTPAGE_DIR`, else `~/.config/basalt-startpage`. Change it only with the loop below: every step
of it is checked, and every accepted version can be taken back.

## Which file is the page

- `dashboard.ts` present and `dashboard.yaml` missing or starting with `# Built from dashboard.ts`: **the TypeScript file
  is the page.** Edit it. This is the preferred way for a new page: a wrong name or shape fails while you write.
- Else `dashboard.yaml` is the page. Read it when you need a current value, and change it with a patch, never by editing
  the file.
- `connections.yaml` (addresses, secrets, commands) is written by hand only. Never write it and never print a secret. When
  a source needs a new connection, say which lines the person has to add.

## The loop

1. `startpage show --format json`: pages, sections and widgets with their ids, sources and their state, and `rev`.
2. `startpage list sources`, `list widgets`, `list shapes`: what can be written, each with an example. Take keys from here,
   never from memory.
3. Write the change.
   - TypeScript: edit `dashboard.ts` (`import { defineDashboard } from 'basalt-ui-startpage/config'`, nothing else).
   - YAML: write a patch, a JSON list of operations on `source`, `page`, `section` and `widget` by id, outside the folder.
4. `startpage check` checks the files as they are, not a patch: a patch is checked by `render --patch` and by
   `apply --dry-run`. After the write, `startpage check --live` calls each source once and names the keys a `map` missed;
   only where the secrets are. A command source fails there unless `--allow-commands` is added, which runs its program.
5. `startpage render --patch patch.json` (TypeScript: `startpage render`, before `build`). It prints one PNG per screen.
6. **Look at the pictures**, every one. A patch that checks can still look wrong: a list that pushes the machines below the
   fold, a card half empty, a phone that scrolls for three screens. A new source is drawn as loading until the server has
   read it; `--fixtures data.json` shows it with invented items. "Live" in a picture is the picture's own, not the state of
   a server.
7. YAML: `startpage apply patch.json --rev <rev>`. TypeScript: `startpage build`.
8. Wrong after all: `startpage undo` (`startpage history` lists the versions).

A refusal says what to run in `fix`. `stale` means someone else wrote: read `show` again and write the patch anew.

## A patch

```json
[
  {
    "op": "add",
    "kind": "source",
    "id": "releases",
    "value": { "type": "feed", "feeds": ["https://news.example.com/feed.xml"] }
  },
  {
    "op": "add",
    "kind": "section",
    "in": "home",
    "value": { "id": "reading", "title": "Reading", "span": 6, "widgets": [] }
  },
  {
    "op": "add",
    "kind": "widget",
    "in": "reading",
    "value": { "id": "releases", "type": "feed", "source": "releases" }
  },
  { "op": "move", "kind": "section", "id": "limits", "before": "apps" },
  {
    "op": "set",
    "kind": "widget",
    "id": "releases",
    "value": { "title": "Releases", "link": null }
  },
  { "op": "remove", "kind": "widget", "id": "old" }
]
```

`in` names the page of a section or the section of a widget. `before` and `after` name a neighbour; without one an entry
goes last. `set` changes the keys it names, on a source too; `null` takes one out, and a list is replaced whole, so
write the old entries with the new one (one more feed of a `feed` source is such a `set` of `feeds`). A section has an `order` in the list and a `span` of 12
columns, never x and y: narrower screens follow from the two. "Move it up" is a `move` before another section.
Sections fill rows of 12: one moved out of a row leaves a gap, so move its neighbour along or change the spans, and say so.

## A calm page

- Colour says something: a brand's mark, a picture, the direction of a change, or a state that is off. Never pick colours or icons to decorate.
- Each fact stands once. A figure already on a card is not repeated in another.
- No frame in a frame, no explaining sentences on the page.
- What is read comes first: links, mail and feeds; operations (apps, machines, limits, figures) last.
- A card per topic; a section that holds one short widget gets a smaller span, not filler.
- A phone shows the first screen only: `pinned` of `apps` names what it shows first.
- A list's `limit` is the room its card asks for; beside a taller card it shows more of what it holds.

Change what was asked and nothing beside it. Say what you changed, and that `startpage undo` takes it back.
