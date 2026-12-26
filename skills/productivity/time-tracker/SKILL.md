---
name: time-tracker
description: Logs, reads, edits and deletes the user's work time in the configured time-tracking system. Use for "log 3h", "how much did I log this week", "godziny w HRnest", "delete that entry". Run setup-productivity first if no provider is configured. Not for invoicing; use invoice.
argument-hint: "[log 2h ... | show | edit <id> | delete <id> | ...]"
allowed-tools: Bash(node ${CLAUDE_SKILL_DIR}/providers/productive/productive.js whoami:*), Bash(node ${CLAUDE_SKILL_DIR}/providers/productive/productive.js budgets:*), Bash(node ${CLAUDE_SKILL_DIR}/providers/productive/productive.js projects:*), Bash(node ${CLAUDE_SKILL_DIR}/providers/productive/productive.js services:*), Bash(node ${CLAUDE_SKILL_DIR}/providers/productive/productive.js tasks:*), Bash(node ${CLAUDE_SKILL_DIR}/providers/productive/productive.js time:*), Bash(uv run ${CLAUDE_SKILL_DIR}/providers/hrnest/hrnest.py status:*), Bash(uv run ${CLAUDE_SKILL_DIR}/providers/hrnest/hrnest.py show:*)
---

# Time tracker

A timesheet is a record other people bill and pay from, and ids, services and budgets
look alike. Never answer from memory and never guess what is already logged or which
id is meant. The provider's tool is the only source of truth. This skill holds the
workflow; the provider file holds the commands and the system's own rules.

## Find the provider

Read the `## Time tracking` section of `AGENTS.md` / `CLAUDE.md` in the project (or the
user's global memory). It lists `Providers:` and a `Default:`.
Then read `providers/<provider>/PROVIDER.md` next to this file and use only the
commands it lists. Use the provider the request names, else the `Default`; if neither exists, ask.

No section, or no matching `providers/<name>/` folder → stop and point the user to
`setup-productivity`. Do not improvise against an API.

## Reading

Safe to run freely, in any number. Add `--json` when you compute on the result (totals,
comparisons) rather than just show it. When summing across providers, report each
separately; their hours are different records, not duplicates.

## Writing: dry run first, always

Every write (log, edit, delete, request) does nothing without `--confirm` and prints the
exact change instead. **Run it without `--confirm`, show the user the output, and add
`--confirm` only after they approve.** This holds even when the request sounded
decisive: the dry run is how they catch a wrong service, date or overwritten day. For
delete, always show it; the deletion cannot be undone.

Durations, dates and times are whatever the provider's script accepts; do not convert
them yourself. Never guess a missing hour count, date or service; ask.

Credentials come from the environment only. If one is missing (exit 3), tell the user
which and never print it.

## Provider contract

Every provider maps these operations to commands, or states in `PROVIDER.md` that it
does not support one. Say so to the user rather than approximating with another
operation.

| Operation | Required |
|---|---|
| whoami | yes |
| show (a day, week or month) | yes |
| log | yes |
| edit, delete | only where the system allows it |
| catalog lookup (projects, services, budgets, request types) | only where logging needs a target |

Exit codes: `0` ok · `1` API or network failure · `2` bad input, or a name matched zero
or several things · `3` missing credentials · `4` refused by the system's own rule
(another person's data, a closed day).

On 2, show the candidates and ask; do not retry with a guess. On 4, tell the user what
the rule is and who can lift it; do not look for a way around it.

## Adding a provider

Create `providers/<name>/PROVIDER.md` (env vars, command table, the system's rules and
quirks, any script alongside it) honouring the contract above, and add its commands
that only read to `allowed-tools` in this file's frontmatter, one by one. Never the whole script: that would let a
write or delete through without a permission prompt. Nothing else in this file changes.
