# basalt-ui-startpage — Design

> Seeded by `basalt-ui init`, then yours: `sync` never rewrites it and no version is stamped here
> (run `basalt-ui doctor` for the version). It records this app's intent and its narrow deltas; the law is in
> the `basalt-*` rules the `AGENTS.md` block points at. The managed `AGENTS.md` block states the precedence once and does not
> import this file, so an agent reads it by name before it designs a screen.

## Identity

basalt-ui-startpage inherits the basalt-ui identity. Every color is derived by `basalt-ui tokens:css` from
the flags recorded in `.basalt/manifest.json`, so this region names no value. Silence means "the defaults, unchanged".

- **Accent hue:** set by `--accent` in the `tokens` rows of `.basalt/manifest.json`, the default where none is (one accent, spent where a decision turns on it)
- **Palette flags:** for each non-default `--accent`, `--neutral`, `--vibrancy` or `--accents` there, record the reason here and no value.
- **Density:** `dense`, set on `<html>` in every page of `apps/web`. The owner, 2026-12-30: "too spacious. It could be more tight and more concise. Better overview, more dense, less space wasted also in specific widgets". Radius has no knob and the three faces ship in `fonts.css`.
- **Instead of:** what the reader uses today, named: a product, a stack of tools, nothing.
- **Their words:** how that reader says the job, quoted from a source.
- **Taken:** the angle this product takes that the alternative does not, in one line.
- **checked:** the date each field above was last checked against its source.
- **References:** shelf ids, rows of the repo root's `docs/design/shelf.md`, that a person picked for this look.

A person's verdicts on this product's look and words are in `docs/design/verdicts.md` beside this file, which the first sitting creates: one row per point with where it is, his words, what is true now, its status, the change and a crop. No agent writes a rule from one note.

## Direction

`docs/concept.md`, "The first screen", settles the look: a start page first, dense and alive, with colour from brand marks
and pictures and from the direction of a change, never from frames or backgrounds; no app shell, no frame in a frame,
nothing that moves under the pointer. A healthy state is said and takes no colour: a neutral mark on an app, neutral
uptime ticks.

## Series

The color of a metric is authored once, as a `{ light, dark }` pair under `series.<group>.<key>` in
apps/web/src/basalt.tokens.ts; a chart takes the pair, an HTML mark `groupTokens('<group>', …)`'s variable. A
series earns a hue for a trend, a status or a split a reader must tell apart; the rest stay neutral.

| Series  | Key                                          | Why it earned a hue                                                                                                                                                                                                                                                                                                   |
| ------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| weather | freezing, cold, mild, warm, hot, rain, night | Whether it is cold or warm is read before any figure: the temperature curve is one series whose colour runs with the temperature. The box that reads it takes no tint. Rain is its own blue, apart from the curve above it, and the night is a slightly darker band in both schemes, just enough to tell it from day. |

## Deviations

A deviation only narrows a default (a smaller set, a stricter limit) and carries its reason on the
same line, set off by " — ", " -- ", " because " or "reason:" (`- no dark charts — print needs light`). A deviation that widens the law is an eject or a waiver, recorded where it lives.

- _none yet_
