# The agents' file

Without an interview, agents get a generic `AGENTS.md` that fits no project. Ask first, write second.

## Interview

Use a grilling or interview skill if one is available, otherwise your own question tool or plain chat. Ask a few questions at a time, recommended answer first. Skip what the directory or the user's first message already answers. Keep this order; later questions depend on earlier answers.

1. **Personal or business?** Business means others read the file, so it gets ownership and rules.
2. **Solo-repo or hub-repo?** Solo: this repo holds its own `AGENTS.md` and `.agents/`. Hub: this repo holds shared context, skills and decisions for several other repos. Once answered, read [solo.md](solo.md) or [hub.md](hub.md). Ask its questions after this list, and get their answers before showing the plan.
3. **Which agents?** Claude Code, others (Codex, Cursor), or several. Decides the links below.
4. **Business only:** team or product, owner, review and merge rules, areas an agent must never touch.
5. **Issue tracker:** where specs and slices live (GitHub Issues, Linear, other), and the label that marks work an agent may take (default `ready-for-agent`). In a hub, this is the hub's tracker. If the user is unsure, use local files under `.scratch/`, even when the remote is on GitHub; record a hosted tracker only when the user names it.
6. **Optional, default none:** `GLOSSARY.md`, `docs/adr/`, starter skills. For a product, recommend `docs/adr/`.

If an answer is unclear, ask once more. Do not guess the pattern.

## Write

`AGENTS.md` is the source of truth; everything else points at it. If it exists, merge into it and keep the user's content.

```text
AGENTS.md
CLAUDE.md -> AGENTS.md                # Claude Code only
.agents/skills/                       # canonical project skills, with .gitkeep
.claude/skills -> ../.agents/skills   # Claude Code only
```

Use relative symlinks. A real `CLAUDE.md` with content gets merged into `AGENTS.md` first, then replaced by the link. Where symlinks aren't possible, write `CLAUDE.md` containing only `@AGENTS.md`.

`AGENTS.md` stays under about 60 lines and holds only what code can't tell an agent. Always: name, one-sentence purpose, `## Commands` (only ones the user confirmed).

| Answer | Add |
|---|---|
| Business | `## Ownership` (team, owner, where to ask) and `## Rules` (review and merge, secrets handling, never-touch areas, in the user's words) |
| Personal | Nothing; `## Conventions` only for preferences that apply just here |
| Solo or hub | The sections and files its reference names |
| Issue tracker | `## Issue tracker`, in the shape below. Read by `to-spec`, `to-slices`, `implement-spec` and `code-review` |
| `GLOSSARY.md` | One line pointing at it; create it from the terms the user gave |
| ADRs | One line pointing at `docs/adr/`; create it with a `README.md` explaining numbering and, if the `remember` skill is installed, its `assets/adr-template.md` copied as `0000-template.md` |

Issue tracker section (fill from the answers; for local files write `Local files under .scratch/<feature-slug>/`):

```markdown
## Issue tracker

Tracker: <GitHub Issues | Linear | local files under .scratch/<feature-slug>/>
Project: <owner/repo, team key or path>
Agent label: ready-for-agent
Blocking edges: <native links | "Blocked by" list in the body>
```

Write starter skills with `skill-shaper`, not inline.

Check the symlinks resolve.
