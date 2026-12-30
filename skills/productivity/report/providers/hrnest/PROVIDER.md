# HRnest provider

HRnest panel (app.hrnest.io), via `hrnest.py` in this folder. Invoke as
`uv run <this folder>/hrnest.py <command>`; `--help` lists everything. Add `--json`
when you compute on the result. It drives the web panel through the panel's internal
endpoints, because the official API has no endpoint that creates a finished entry. An
HRnest update can break it without notice.

The user is Polish and so is every message the script prints. Quote its output rather
than translating it, especially the plan, where a paraphrase can misstate hours.

## Credentials

`HRNEST_PANEL_LOGIN`, `HRNEST_PANEL_PASSWORD`. Exit 3 = missing. With them set the
session renews silently in headless Chromium; without them the script opens a visible
window, which is also how 2FA or a CAPTCHA gets handled.

Session state lives in `.hrnest/` in the directory the script is run from (cookies, a
few KB, ignores itself in git). A different directory means one more login.

## Commands

| Operation | Command |
|---|---|
| whoami | `status` (session alive? is today filled in?) |
| show | `show` (this month), `show 2026-09` |
| log | `log --from 08:00 --to 16:00 [--break MIN] [--note TEXT]` |
| note | `note --text TEXT` (today's entry; keeps the hours, the break and the old comment) |
| request | `request [--from YYYY-MM-DD --to YYYY-MM-DD \| --month YYYY-MM] [--type TYPE] [--comment TEXT]` |
| edit, delete | not supported |

`log`, `note` and `request` are dry runs until `--confirm`. `show` prints no comments; use `show --json`.

## Rules of this system

- **Today only.** HRnest accepts worktime only for the current day; every other day is
  `editable: false` and `log` refuses it with exit 4. The employer set this; HR unlocks
  backdated entries and adds them. There is no `--date`. Say so and stop.
- **A day's entry is overwritten, not appended to.** The plan prints what it would
  replace, the old comment included; that is the user's only chance to notice.
- `--from` and `--to` are required `HH:MM`; hours are never guessed from a schedule.
  `--break` defaults to 0.
- `request` covers any date range or month: it checks for overlapping requests,
  computes working days and hours via the panel, and prints the plan. Default is next
  month, `Praca z domu`.
- One day in the range that already has a request or a day off makes HRnest refuse the whole
  range (HTTP 400, "istnieje już wniosek"). Run `show YYYY-MM` first and pick `--from`/`--to`
  around that day.
- A submitted request can't be withdrawn from here; the user does it in the panel.
- Request types: `zdalna` / `PracaZdalna` ("Praca z domu"), `okazjonalna`, `urlop` /
  `wypoczynkowy`, `nazadanie` ("Urlop na żądanie"), `okolicznosciowy`, `opieka`,
  `delegacja`, `wychowawczy` ("Urlop wychowawczy").
  `request-remote` is an alias for `--type PracaZdalna`.
- Exit 4 = day closed. Exit 5 = session dead and re-login failed; check the panel is
  reachable before retrying.
