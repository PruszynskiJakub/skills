---
name: setup-productivity
description: Configures the productivity skills for a project or machine — picks each skill's provider, checks credentials, and records the choice. Use once, or when adding or switching a provider for time tracking or any other productivity skill.
disable-model-invocation: true
---

# Setup productivity

Writes one section per configurable productivity skill to `AGENTS.md` (or `CLAUDE.md`
if that is what the project uses; the user's global memory file for a personal setup),
so each skill knows where to go. Keep everything else in the file untouched.

## Configurable skills

| Skill | Section | Fields |
|---|---|---|
| `report` | `## Time tracking` | `Providers` (one or more), `Default` (used when a request names none; ask only if there is more than one provider), `Folders` (optional: which project folder's work belongs to which entry, for notes written from the day's work; `<folder> -> <provider>: <service>; <provider>`), `Rules` (optional: habits per provider, such as usual hours, the current assignment and its end date, calendars that show days off, when requests are due) |
| `report` | `## Reports` (in a project, optional) | `Source`: the file or project skill that says where the team's work is tracked, what counts as delivered, the template and where reports are saved |

A new productivity skill with `providers/` adds a row here; nothing else in this file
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
4. Ask for the remaining fields, then add or replace the section:

```markdown
## Time tracking

Providers: <name>[, <name>]
Default: <name>
Folders:
- <folder> -> <provider>: <service>
Rules:
- <provider>: <habit> [until YYYY-MM-DD]
```
