---
name: setup-communication
description: Configures the communication skills for a project or machine — picks each skill's provider, checks credentials, and records the choice. Use once, or when adding or switching a provider for any communication skill.
disable-model-invocation: true
---

# Setup communication

Writes one section per configurable communication skill to `AGENTS.md` (or `CLAUDE.md`
if that is what the project uses; the user's global memory file for a personal setup),
so each skill knows where to go. Keep everything else in the file untouched.

## Configurable skills

| Skill | Section | Fields |
|---|---|---|
| _none yet_ | | |

A new communication skill with `providers/` adds a row here; nothing else in this file
changes.

## For each skill

Tell the user which skills are listed and let them skip any. Then, for each:

1. List the folders in the skill's `providers/` directory. Ask which the user uses;
   where the fields allow several, more than one is fine. If theirs is missing, explain
   that a provider is a `PROVIDER.md` plus optional script (see "Adding a provider" in
   that skill) and offer to write one.
2. Read each chosen provider's `PROVIDER.md` and check its environment variables are
   set, without printing their values. Tell the user which are missing and where to
   export them.
3. Run each provider's `whoami` to confirm the login works.
4. Ask for the remaining fields, then add or replace the section, using the heading and
   fields from the table above.
