---
product: basalt-ui-startpage
name: Start page
about:
  - basalt-ui-startpage
  - basalt-ui
outcome: "A new tab shows his machines, limits, apps and queue at once and then live, agents set it up safely, and anyone can run their own."
title: "A start page of our own instead of Glance and Homarr"
concept: docs/concept.md
decided:
  - date: 2026-12-28
    words: "I want to have my own version with BasaltUI [...] for a Homerr or Glance alternative with amazing compact and beatiful overview and rendering while amazing capabilites for configuration with agents and to view: Machines, Subscriptions, Apps (UptimeKuma, Otel, more data liek factory queue etc.)"
  - date: 2026-12-28
    words: "work as a startpage for new tabs very fast rendered than ore data eventualy loaded in the background. Open flexible agnostic BasaltUI dogfooded back and forth"
  - date: 2026-12-28
    words: "Public repo full factory integration optimal CI and lens the competitors and pland and queue everythign in best decisions and for my needs while remaining open and flexible for everybody else"
  - date: 2026-12-29
    words: "we can definitely shut down the old glance page and this cloud for the tunnel stuff and everything for that and the authorization [...] let it be plainly in my Tail scale and yeah, we don't need any authorization user accounts, MCP or by mouse"
  - date: 2026-12-29
    words: "I think YAML is a good idea. Maybe something more type safe would also make sense. The agents write it now, so maybe even some TypeScript or some stricter format for YAML."
  - date: 2026-12-29
    words: "Maybe we even want a second version with Google Chrome where we then inject my stuff for the for work [...] like my tickets in the Jira board. Or pull requests I maybe have open, or software factory stuff"
  - date: 2026-12-30
    words: "too spacious. It could be more tight and more concise. Better overview, more dense, less space wasted also in specific widgets"
  - date: 2026-12-30
    words: "we could list recent mails or so, which we can personally achieve all of Argo. Yeah, also the connections to Uptime Kuma should personally probably also work over Argo endpoint"
---

Seven studies read Glance, Homarr, the rest of the field, the owner's data, the sibling repos, the look and the ways to
configure such a page on 2026-12-28. What they settled is docs/concept.md. Only the quoted words are the owner's.

**Order.** Ground and contract first. Then sources, server, CLI and client side by side, while basalt-ui gets the two parts
that are missing. Then the widgets, the page, his own data, and after his look at the demo a tighter page with weather, shared incidents and
mail. Demo, image and extension run
beside that.

**Speed.** Glance lets a new tab wait for its slowest source. Here the browser paints its own last page and the server never
makes a request wait.

## Not in this plan

- Editing on the page by mouse. The files and the CLI come first; it returns when he misses it.
- An MCP server. The CLI serves every agent he runs.
- Users, roles and sign-in beyond one token.
- Calendar and money: Argo keeps them. Recent mail is on his page since 2026-12-30, read through Argo.
- Extensions for Firefox and Safari, and store listings.
