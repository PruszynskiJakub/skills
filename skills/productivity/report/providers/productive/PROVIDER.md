# Productive provider

Productive.io, via `productive.js` in this folder (Node). Invoke as
`node <this folder>/productive.js <command>`; `--help` lists everything. Add `--json`
when you compute on the result.

## Credentials

`PRODUCTIVE_TOKEN`, `PRODUCTIVE_ORG_ID`, `PRODUCTIVE_PERSON_ID`. Exit 3 = one is missing.

## One-person rule

The CLI is locked to `PRODUCTIVE_PERSON_ID`. It cannot read or write anybody else;
`--person` is refused with exit 4. If the user asks about a colleague's time, say this
tool is scoped to them alone.

## Commands

| Operation | Command |
|---|---|
| whoami | `whoami` |
| budgets | `budgets` (open only), `--mine`, `--search <text>`, `--all` to include closed |
| services | `services` (the ones this person logged to), `--budget <id>` |
| tasks | `tasks --project <id>` or `tasks --search <text>` |
| absence categories | `events [--search <text>] [--all]` (active time-off categories; `--all` also includes remote work) |
| show | `time` (today), `--week`, `--month`, `--yesterday`, `--date YYYY-MM-DD`, `--from A --to B`, `--days N` |
| log | `log --budget <name> --service <name> --time 2h [--date YYYY-MM-DD] [--note TEXT]` |
| request time off | `absence --event <exact name or id> --from YYYY-MM-DD --to YYYY-MM-DD (--hours-per-day 8h | --total-hours 40h) [--note TEXT]` |
| note | `edit <id> --append-note TEXT` (keeps the old note; plain `--note` replaces it) |
| edit | `edit <id>` with any of `--time --date --note --service` |
| delete | `delete <id>` |

All writes are dry runs until `--confirm`. `delete` names the entry it destroys. An absence request uses the `/bookings` API and is verified after creation; the request may be pending approval or approved automatically, depending on the category's workflow. Omit `--note` to submit with no note.

## Quirks

- Durations: `2h`, `1h30m`, `1:30`, `90` (a bare number is minutes). `log` defaults to
  today.
- `--service` takes an id or a name fragment, matched against services this person
  uses. Ambiguous or unmatched → exit 2 with candidates. `--any` widens to every service
  in the organization; only when the person has never logged to the one they mean.
- **Never reuse a service id from an earlier entry.** Projects get a new budget every period,
  with new service ids, and an ended budget may stay open for weeks. `--budget` picks the open
  one whose dates cover the day being logged. None covers it → exit 2: tell the user, since
  someone has to open that budget; don't log to a neighbouring one. `422 ... outside budget
  date range` means a stale id was used.
- `edit` and `delete` refuse entries that are not this person's (exit 4).
- Absence categories are organization-defined Productive Events. `events` lists active time-off categories; `--all` also shows remote work. `absence` only accepts an exact active time-off category name or ID, never remote work. If none or several match, choose from the displayed candidates rather than guessing or creating a category.
- Event names may encode contract-specific eligibility (for example UoP versus B2B). Confirm that the selected category matches the user's contract; an exact name match alone is not enough. If no suitable category exists, stop and ask instead of substituting one.
- `absence` requires a date range, an exact category, and exactly one allocation: `--hours-per-day` uses Productive's per-day booking method; `--total-hours` uses its total-hours method. It refuses overlapping active absence bookings and reports them; review the existing booking instead of submitting a duplicate.
