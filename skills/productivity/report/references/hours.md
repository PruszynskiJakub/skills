# Hours

A timesheet is a record other people bill and pay from, and ids, services and budgets look alike. Never answer from memory and never guess what is already logged or which id is meant. The provider's tool is the only source of truth.

## Find the provider

Read the `## Time tracking` section of `AGENTS.md` / `CLAUDE.md` in the project (or the user's global memory). It lists `Providers:`, a `Default:` and sometimes `Rules:`, the user's own habits per provider (usual hours, current assignment, calendars, when requests are due). A rule with an end date stops applying after it; then ask. Then read `../providers/<provider>/PROVIDER.md` and use only the commands it lists. Use the provider the request names, else the `Default`; if neither exists, ask.

No section, or no matching `providers/<name>/` folder → stop and point the user to `setup-productivity`. Do not improvise against an API.

## Reading

Safe to run freely, in any number. Add `--json` when you compute on the result (totals, comparisons) rather than just show it. When summing across providers, report each separately; their hours are different records, not duplicates.

## Writing: dry run first, always

Every write (log, edit, note, delete, request) does nothing without `--confirm` and prints the exact change instead. **Run it without `--confirm`, show the user the output, and add `--confirm` only after they approve.** This holds even when the request sounded decisive: the dry run is how they catch a wrong service, date or overwritten day. For delete, always show it; the deletion cannot be undone.

**Propose hours only for a day the user works, checked for each provider on its own.** Working for one payer says nothing about another. Look for a public holiday (the `count-working-days` skill, if installed), leave or a closed day in the provider, an entry already there, and days off in the calendars `Rules:` names. Can't check one? Say so. When the user names the day themselves, it is their call: show the dry run as usual, with what you found next to it.

Durations, dates and times are whatever the provider's script accepts; do not convert them yourself. Never guess a missing hour count, date or service; ask.

Credentials come from the environment only. If one is missing (exit 3), tell the user which and never print it.

## Provider contract

Every provider maps these operations to commands, or states in `PROVIDER.md` that it does not support one. Say so to the user rather than approximating with another operation.

| Operation | Required |
|---|---|
| whoami | yes |
| show (a day, week or month) | yes |
| log | yes |
| note (add to an entry, keeping its hours and old note) | only where the system allows it |
| edit, delete | only where the system allows it |
| catalog lookup (projects, services, budgets, request types) | only where logging needs a target |
| request days off or remote work | only where the provider exposes a request operation; use its exact category and dry run |

Exit codes: `0` ok · `1` API or network failure · `2` bad input, or a name matched zero or several things · `3` missing credentials · `4` refused by the system's own rule (another person's data, a closed day).

On 2, show the candidates and ask; do not retry with a guess. On 4, tell the user what the rule is and who can lift it; do not look for a way around it.

In Productive, absence requests are event bookings, not time entries. Use `events` to inspect the organization's active categories and `absence` to preview a request; never use `log` to represent time off. Use `--hours-per-day` for a per-day booking or `--total-hours` for a total-hours booking; the CLI requires exactly one.
Before a request, verify that a contract-specific event category (such as UoP or B2B) matches the user's actual arrangement. Do not select a nearby or unpaid category just because no exact paternity/leave category appears; ask first.

## Adding a provider

Create `providers/<name>/PROVIDER.md` (env vars, command table, the system's rules and quirks, any script alongside it) honouring the contract above, and add its commands that only read to `allowed-tools` in `SKILL.md`, one by one. Never the whole script: that would let a write or delete through without a permission prompt. Nothing else changes.
