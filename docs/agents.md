# Agents

An agent changes your page with the `startpage` command line. Every change is checked before it is written, can be drawn as a picture before it goes live and can be taken back.

## Set up

The command line runs from your clone, with [Bun](https://bun.com) 1.5:

```sh
make install build
alias startpage="bun $PWD/packages/basalt-ui-startpage/src/cli/main.ts"
export STARTPAGE_DIR=~/.config/basalt-startpage   # the default; for Docker, the config folder of the clone
```

An agent's shell may not read your aliases, so tell it the full command. Then give it the skill [SKILL.md](../packages/basalt-ui-startpage/skill/SKILL.md): for Claude Code, copy it to `~/.claude/skills/startpage/SKILL.md`; for another agent, paste it into its instructions.

Now ask in your own words: "add the releases of the projects I run", "move the machines above the news".

## The loop

| Step | Command |
|-|-|
| Read the page, its ids and revision | `startpage show --format json` |
| See what can be written, with examples | `startpage list sources` (or `widgets`, `shapes`) |
| Find what is wrong | `startpage check` |
| Draw a change before it is live | `startpage render --patch patch.json` |
| Write it | `startpage apply patch.json --rev <rev>`, or `startpage build` for `dashboard.ts` |
| Take it back | `startpage history`, `startpage undo` |

A patch is a JSON list of `add`, `set`, `move` and `remove` on a source, page, section or widget, addressed by id; `startpage apply --help` shows each. A stale revision is refused, so an agent never overwrites an edit it has not seen. Every refusal names a command that fixes it.

`render` needs Google Chrome, or another Chromium named in `STARTPAGE_CHROME`.

## Secrets

An agent never needs one. `check`, `show`, `render` and `apply` read none, and no command writes `connections.yaml`. Where a change needs a new connection, the agent says which lines you add yourself.
