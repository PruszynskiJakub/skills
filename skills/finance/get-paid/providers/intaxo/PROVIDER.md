# Intaxo provider

Polish B2B invoicing with KSeF clearance. Script: `intaxo.js` in this folder (Node, no
dependencies). Invoke as `node <this folder>/intaxo.js <command>`; `--help` or
`<command> --help` lists everything. Add `--json` when you compute on the result.

## Credentials

`INTAXO_LOGIN` and `INTAXO_PASSWORD` — the **main account** login: full access to every
invoice, cost and tax record. No sandbox. Exit 3 = one is missing.

## Commands

| Operation | Command |
|---|---|
| whoami | `whoami` |
| customers | `customers --search <name or NIP>` |
| products (ids, units, rates) | `products` |
| invoices | `invoices --month YYYY-MM [--customer <id>]` |
| show | `show <id>` |
| draft | `invoice --customer <id> --line <product>=<hours> [--cost <product>=<amount>]` (dry run; add `--confirm`) |
| clear | `ksef send <id>` (dry run; add `--confirm`) — waits for the KSeF number |
| status | `ksef status <id>` |
| add customer | `customer add --name <full name> --nip <NIP> --street <street and number> --code <00-000> --city <city>` (dry run; add `--confirm`) |
| add product | `product add --name <text on the invoice> --price <net> --unit <godz. or szt.> --vat <23%>` (dry run; add `--confirm`) |
| pdf | `pdf <id> --out <absolute archive dir>` — prints the absolute path; always pass `--out`, the default is the script's own working directory |

## Quirks

- `--customer` is required and never inferred.
- `--line` hours must be a positive multiple of 0.5 (`7.5` or `7,5`); the CLI never
  rounds. A product in `szt.` is refused (exit 2) — do not work around with `--cost`.
- `--cost <product>=<amount>` adds one unit at a net amount (extra costs).
- With `GET_PAID_COSTS` set, the draft takes the extra costs from the user's costs script. For a
  customer it covers, a typed `--cost` is refused (exit 2), and the draft stops (exit 5) when the
  costs are incomplete, or the hours or the net total differ.
- Number and currency come from Intaxo; payment term from the customer's previous
  sales invoice. `--due-date YYYY-MM-DD` overrides it and is required for a first invoice:
  ask the user what was agreed.
- Month defaults to last month until the 10th, then the current month. The dry run
  prints it; read it back. `--month`, `--sale-date`, `--issue-date` override.
- A `WARNING` that hours differ from working days × 8 is not an error; point it out and
  let the user decide (leave, overtime, a missing entry).
- `invoice` exits 5 if the customer already has a sales invoice that month. A **draft**
  can be rewritten with `--replace`; a non-draft can only be corrected in the Intaxo
  panel — say so.
- **Never delete a draft to fix it.** Rewrite it with `--replace`. The free plan counts every
  document created, three a month, and deleting one doesn't give it back. Over the limit
  ("przekroczono miesięczną ilość"): the user upgrades, waits for the 1st, or uses the panel.
- `customer add` exits 5 if the tax id is already there, `product add` if the name is. Exit 1
  with "Saved as <id>" means it exists but a field was stored wrong: never add it again, the
  user corrects it in the panel. `--country` takes the full Polish name (default `Polska`).
- Only `--line` needs a product priced in `godz.`; a lump sum is a product in `szt.` billed
  with `--cost`. KSeF error 450 usually means the customer lacks a postal code or a country.
- `ksef send` exits 5 for anything but an unsent draft. `pdf` refuses a draft unless
  `--draft` is passed.
- `ksef send --confirm` polls every 3 s for up to 2 min. Exit 6 = queued, KSeF has not
  answered: **never run it again**, use `ksef status <id>` later. Exit 1 after sending =
  KSeF rejected it; show its code and description.
