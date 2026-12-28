---
name: count-working-days
description: Counts working days (dni robocze) in a given month, quarter, or year using the Polish calendar — Mon–Fri minus public holidays, on B2B terms (a holiday falling on a Saturday is simply ignored, no compensating day off). Use whenever a count of working, billable, business, or invoice days is needed — for a faktura, day-rate estimate, capacity or budget planning — including future periods. Defaults to the current month.
argument-hint: "[YYYY-MM | YYYY | nazwa miesiąca]"
allowed-tools: Bash(python3 ${CLAUDE_SKILL_DIR}/scripts/count_working_days.py:*)
---

# Dni robocze B2B

Never count the days yourself and never answer from memory — Boże Ciało moves every
year and Wigilia became a holiday only in 2025. Run the script; it is the single
source of truth for the calendar.

```bash
python3 scripts/count_working_days.py [YYYY-MM ...] [YYYY]
```

The path is relative to this skill's folder, the one holding this file. Run the script by
its full path from there.

No arguments → current month. Several `YYYY-MM` tokens or a bare `YYYY` → a line per
month plus a final `RAZEM` line with total days and hours (8 h/day). `--json` for
machine-readable output (use when another skill or a further calculation consumes the
result). `--selftest` verifies the Easter arithmetic and pinned month values. `--help`
for the full usage.

## Your job: translate, then present

The script takes only `YYYY-MM` and `YYYY`. Turn whatever the user wrote — "listopad",
"next month", "przyszły kwartał", "Q1", nothing at all — into those tokens.

- **Bare month name, no year → the current year.** Predictable beats clever; the output
  names the period it resolved, so a wrong guess costs one correction.
- Relative phrasing ("za dwa miesiące", "do końca roku") resolves against today's date.
- A quarter or a range is one call with several tokens, not several calls. For any
  multi-month range, the output must end with a single `RAZEM` line showing total
  days and hours (at 8 h/day, printed by the script).

**Print the script's output as-is.** It is already formatted, correctly pluralised
Polish. Paraphrasing it is how a correct number turns into a wrong one. Add a sentence
of your own only when the user asked something beyond the count (an invoice total, a
comparison between months).

The bracketed `[… sob — …, pomijane]` line is the point of the skill: on B2B a Saturday
holiday earns no day off, unlike an employment contract (art. 130 § 2 KP). Keep it.

## Gotchas

_(empty — fill in as divergences show up)_
