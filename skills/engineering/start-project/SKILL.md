---
name: start-project
description: Works out what a new project or client needs before its first task can start, from AGENTS.md and a hub over several repos to a tracker, a sandbox and where the hours go, then sets up what the user approves. Use when starting a project, taking on a client or onboarding a repo for agents.
---

# Start a project

Left alone, an agent sets up whatever it was asked for by name and nothing else, so the first real task stops halfway on a missing tracker, a token, or hours nobody knows where to log. **A project is ready when its first task can be started, done and handed over without stopping to set something up.** Set up only what that first task would trip on; everything else waits until a task needs it.

Planning is free. Nothing is written, created or changed until the user approves the plan. Editing any repo other than the current one needs a fresh yes for that repo.

## 1. Look before asking

Read what exists: `git remote -v`, any `AGENTS.md` / `CLAUDE.md` / `.agents/` / `.claude/`, manifests, CI config, `README`, sibling or nested repos. No folder yet (the user describes a project they haven't cloned): plan from the description and say which steps wait for the repo. Confirm what you detect instead of asking.

## 2. Settle three things

From the request and the directory first; ask only what is left, a few questions at a time, recommended answer first.

- **Whose is it?** The user's own, their team's, or a client's. A client means billed hours, code the user doesn't own, and maybe a fence around it.
- **How many repos?** One: a solo repo. Several that one task can touch: a hub.
- **What is the first task?** It decides what is missing. A feature needs a spec in a tracker; UI work may need a lab or a catalog; a client's backend may need the enclave before anything else.

## 3. Choose what's missing

| Missing | Who sets it up |
|---|---|
| What an agent must know here: `AGENTS.md`, `.agents/`, links | this skill: [references/agents-file.md](references/agents-file.md), with [solo.md](references/solo.md) or [hub.md](references/hub.md) |
| Where hours go, a customer to invoice (client work) | this skill: [references/client.md](references/client.md) |
| A fence around a client's code and tokens | `project-enclave` |
| Checking UI work in a real browser | `ui-lab-setup` |
| The time tracker or invoicing provider itself, taxes | `setup-productivity`, `setup-finance` (per person, once) |
| The first spec | `to-spec`, once the tracker is recorded |
| Nothing | say so, and let them start |

Something already in place is not missing: say it is there, and leave it.

## 4. Show the plan

One tree of every file and link to create or change, one line of reason each, then the steps other skills take, in order, each with what it will ask for. Then end your turn. Answers are not a yes, even when they cover every question at once: the yes comes after the user has seen the plan. A yes covers this skill's files only; each skill handed to keeps its own permissions.

## 5. Write, then hand over

Write this skill's part, then name the next skill to run. Do not commit. Report what was created, merged, left untouched, any command you left out for lack of confirmation, and which steps of the plan are still open.
