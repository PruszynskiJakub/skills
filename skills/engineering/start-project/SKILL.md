---
name: start-project
description: Works out what a new project or client needs before its first task can start, from AGENTS.md and a hub over several repos to a tracker, a sandbox and where the hours go, then sets up what the user approves. Use when starting a project, taking on a client or onboarding a repo for agents.
---

# Start a project

Left alone, an agent runs at the first feature, and whatever that feature happened to need becomes the architecture. **Tools can wait until a task needs them; decisions that are expensive to undo can't.** Settle those few calmly, with the user, then set up only what the first task would trip on. A foundation is a handful of decisions, not a phase: whatever is cheap to change gets a sensible default and no discussion.

Planning is free. Nothing is written, created or changed until the user approves the plan. Editing any repo other than the current one needs a fresh yes for that repo.

## 1. Look before asking

Read what exists: `git remote -v`, any `AGENTS.md` / `CLAUDE.md` / `.agents/` / `.claude/`, manifests, CI config, `README`, sibling or nested repos. No folder yet (the user describes a project they haven't cloned): plan from the description and say which steps wait for the repo. Confirm what you detect instead of asking.

## 2. Settle four things

From the request and the directory first; ask only what is left, a few questions at a time, recommended answer first.

- **Whose is it?** The user's own, their team's, or a client's. A client means billed hours, code the user doesn't own, and maybe a fence around it.
- **How many repos?** One: a solo repo. Several that one task can touch: a hub.
- **Will it be kept?** A product, or an experiment to throw away. If the user hasn't said, ask. A product gets its foundation before its first feature: read [references/foundation.md](references/foundation.md). An experiment skips it. An existing codebase already has one: read it, and raise only what is missing.
- **What is the first task?** It decides what is missing. A feature needs a spec in a tracker; UI work may need a lab or a catalog; a client's backend may need the enclave before anything else.

## 3. Choose what's missing

| Missing | Who sets it up |
|---|---|
| Decisions that are expensive to undo (a product) | this skill finds them: [references/foundation.md](references/foundation.md); `remember` records them |
| What an agent must know here: `AGENTS.md`, `.agents/`, links | this skill: [references/agents-file.md](references/agents-file.md), with [solo.md](references/solo.md) or [hub.md](references/hub.md) |
| Where hours go, a customer to invoice (client work) | this skill: [references/client.md](references/client.md) |
| A fence around a client's code and tokens | `project-enclave` |
| Checking UI work in a real browser | `ui-lab-setup` |
| The time tracker or invoicing provider itself, taxes | `setup-productivity`, `setup-finance` (per person, once) |
| The first spec | `to-spec`, once the tracker is recorded |
| Nothing | say so, and let them start |

Something already in place is not missing: say it is there, and leave it.

## 4. Show the plan

One tree of every file and link to create or change, one line of reason each, then the open decisions, in order, then the steps other skills take, in order, each with what it will ask for. Then end your turn. Answers are not a yes, even when they cover every question at once: the yes comes after the user has seen the plan. A yes covers this skill's files only; each skill handed to keeps its own permissions.

## 5. Write, then hand over

Write this skill's part, then go to the first open decision, or name the next skill to run if there is none. No spec or slices for a feature that rests on an open decision. Do not commit. Report what was created, merged, left untouched, any command you left out for lack of confirmation, and which steps of the plan are still open.
