---
name: portfolio-tracking
description: Keeps the user's investment portfolio sheet true to what their brokers hold. Use to sync a broker export, statement or screenshot, record a purchase, check positions, or see how much of a yearly IKE/IKZE limit is left. Not for invoices or tax; use get-paid.
---

# Portfolio tracking

A wrong row in the ledger looks like a gain or a loss, so nobody notices it. **The broker says what is held, the
script compares, the user approves the rows.** Never copy quantities or work out a rate by eye.

## Find the settings

Read the `## Portfolio` section of `AGENTS.md` / `CLAUDE.md` in the project (or the user's global memory). It names:

- `Ledger`: the template and where the sheet is. Read `ledgers/<template>.md` next to this file.
- `Settings`: a private JSON file with the accounts, tickers and rules, in the format below.

Missing → point the user to `setup-finance`. An account or ticker the settings don't know → ask, then add it to
that file. Never guess a ticker: the wrong exchange gives a price in the wrong currency.

```json
{
  "accounts": {"<number at the broker>": "<name in the ledger>"},
  "tickers": {"<ticker at the broker>": {"ticker": "<in the ledger>", "currency": "<of that exchange>", "class": "<asset class>", "nominal": 1}},
  "same_day_deposit": ["<ledger accounts where each purchase counts as paid in that day>"],
  "yearly_limits": {"<ledger account>": {"<year>": 0}}
}
```

Limits change every year. Record only one the user states or an official source you opened; no entry for the year → say so.

## Sync

One purchase the user mentions goes through the same steps as a whole export. The script makes the rows, rates and
costs; don't type them yourself.

1. **Get the lots.** Each broker has a file in `brokers/` saying what to ask the user for and how to turn it into a
   lots file. No file for theirs → write the lots file by hand in the format `scripts/portfolio.py` prints without arguments.
2. **Read the ledger** fresh, unformatted, header included, and save it as a JSON array of rows.
3. **Compare:** `python3 scripts/portfolio.py compare SETTINGS VALUES LOTS...`
4. **Show the user** what it found, in this order, then **end your turn**:
   - `differs`: a row for that day is there with another quantity, often a copied placeholder. Say what it says and what the broker says.
   - `wrong_currency`: the sheet will multiply by the wrong rate.
   - `closed_at_broker`, and every total with `match: false`: something was sold or moved, or a purchase is missing. Find out which before adding anything for that ticker.
   - `new`: account, ticker, quantity, cost in PLN, and how many deposit rows come with them.
   - `yearly_limits`: paid, limit and room. `estimated` means the deposits are assumed, so the broker's own figure wins.
5. **Write** only after they answer that summary; an earlier "sync it" doesn't count. Correct the `cells_to_fix` and add
   `rows_to_add` from `first_free_row`, both exactly as given, the way the ledger file says. If the sheet changed since step 2, start again from there.
6. **Prove it:** read the sheet again and compare again. Done means `new` and `differs` are empty and every total
   matches. Otherwise say what is still off. Then tell the user the step only they can do, if the ledger has one.

Nothing new and everything matching is a good answer: say it in a sentence.

## Looking without changing

Questions about value, drift from targets, or room in a limit are read-only: take them from the ledger, and say the
date of its latest transaction per account, because an old ledger gives a confident wrong answer. Say what is above or
below target; what to buy or sell is the user's decision.
A scheduled run with nobody there stops after step 3 and leaves the summary for the user.

## Adding a broker or a ledger

A broker is `brokers/<name>.md`: what to ask for, and how it becomes a lots file. A ledger is `ledgers/<name>.md`:
its columns, how to write, and what must never be touched. Nothing in this file changes.
