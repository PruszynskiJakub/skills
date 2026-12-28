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
| show | `time` (today), `--week`, `--month`, `--yesterday`, `--date YYYY-MM-DD`, `--from A --to B`, `--days N` |
| log | `log --service <id or name> --time 2h [--date YYYY-MM-DD] [--note TEXT]` |
| note | `edit <id> --append-note TEXT` (keeps the old note; plain `--note` replaces it) |
| edit | `edit <id>` with any of `--time --date --note --service` |
| delete | `delete <id>` |

All writes are dry runs until `--confirm`. `delete` names the entry it destroys.

## Quirks

- Durations: `2h`, `1h30m`, `1:30`, `90` (a bare number is minutes). `log` defaults to
  today.
- `--service` takes an id or a name fragment, matched against services this person
  uses. Ambiguous or unmatched → exit 2 with candidates. `--any` widens to every service
  in the organization; only when the person has never logged to the one they mean.
- `422 ... outside budget date range; budget is closed`: the project moved to a new budget and
  the old service id is dead. Find the open one with `budgets --search <project>`, then
  `services --budget <id>`, and show the user the service you found.
- `edit` and `delete` refuse entries that are not this person's (exit 4).
