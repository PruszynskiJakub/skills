---
name: repo-kick-off
description: Interviews the user about a project, then scaffolds AGENTS.md and .agents/ to match the answers. Use when starting a repo, onboarding one for agents, or setting up a hub repo that coordinates several repos.
disable-model-invocation: true
---

# Repo kick-off

Without an interview, agents get a generic `AGENTS.md` that fits no project. Ask first, write second. Invoking this skill authorises creating the planned files in the current repo once the user approves the plan. Editing any other repo needs a fresh yes for that repo.

## 1. Look before asking

Read `git remote -v`, any existing `AGENTS.md` / `CLAUDE.md` / `.agents/` / `.claude/`, manifests, CI config and `README`. Confirm what you detect (stack, commands, default branch) instead of asking. If `AGENTS.md` exists, merge into it and keep the user's content.

## 2. Interview

Interview the user, using a grilling or interview skill if one is available, otherwise your own question tool or plain chat. Ask a few questions at a time, recommended answer first. Skip what the directory already answers. Keep this order; later questions depend on earlier answers.

1. **Personal or business?** Business means others read the file, so it gets ownership and rules.
2. **Solo-repo or hub-repo?** Solo: this repo holds its own `AGENTS.md` and `.agents/`. Hub: this repo holds shared context, skills and decisions for several other repos, which stay code-only.
3. **Which agents?** Claude Code, others (Codex, Cursor), or several. Decides the links in step 4.
4. **Business only:** team or product, owner, review and merge rules, areas an agent must never touch.
5. **Hub only:** member repos (name, path or remote, one-line role), and whether the hub has code of its own.
6. **New solo project only:** one-sentence purpose, stack.
7. **Issue tracker:** where specs and slices live (GitHub Issues, Linear, other), and the label that marks work an agent may take (default `ready-for-agent`). In a hub, this is the hub's tracker. Default when unsure: local files under `.scratch/`.
8. **Optional, default none:** `GLOSSARY.md`, `docs/adr/`, starter skills.

If an answer is unclear, ask once more. Do not guess the pattern.

## 3. Show the plan

Show every file and link to create or change as a tree, one line of reason each. Wait for a yes.

## 4. Write

`AGENTS.md` is the source of truth; everything else points at it.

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
| Hub | `## Repos` table (name, path, role) and `## Working across repos`: how to tell which repo a task belongs to, that shared context and skills in `.agents/skills/` apply to all members. List members, never copy them in |
| Issue tracker | `## Issue tracker`, in the shape below. Read by `to-spec`, `to-slices`, `implement-spec` and `code-review` |
| `GLOSSARY.md` | One line pointing at it; create it from the terms the user gave |
| ADRs | One line pointing at `docs/adr/`; create it with a `README.md` explaining numbering |

Issue tracker section (fill from the answers; for local files write `Local files under .scratch/<feature-slug>/`):

```markdown
## Issue tracker

Tracker: <GitHub Issues | Linear | local files under .scratch/<feature-slug>/>
Project: <owner/repo, team key or path>
Agent label: ready-for-agent
Blocking edges: <native links | "Blocked by" list in the body>
```

**Hub members.** For each member whose path exists locally, offer to add this to its `AGENTS.md` (creating it if absent), per repo, and never commit there:

```markdown
Shared context, skills and decisions live in the hub repo: <path or remote>. Read its `AGENTS.md` first.
```

Write starter skills with `skill-shaper`, not inline.

## 5. Finish

Check the symlinks resolve. Do not commit. Report what was created, merged, left untouched, and any command you left out for lack of confirmation.
