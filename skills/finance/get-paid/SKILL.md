---
name: get-paid
description: Gets the user paid for their work. Issues the recurring sales invoice through the configured invoicing provider — builds a draft from customer and billed hours, clears it with the tax authority if required, and archives the PDF. Use for "invoice <customer> for 168h", "wystaw fakturę", "send the invoice", "download invoice PDF". Also answers read-only earnings questions — what was invoiced or billed per month, comparing months, forecasts, gross with VAT, take-home after tax. Run setup-finance first if no provider is configured.
argument-hint: "[customer and hours | send <id> | pdf <id> | ...]"
---

# Get paid

Invoice ids, customer ids and product ids are just numbers and look alike; never
answer from memory and never guess one. The provider's tool is the only source of
truth. This skill holds the workflow; the provider file holds the commands.

## Find the provider

Read the `## Invoicing` section of `AGENTS.md` / `CLAUDE.md` in the project (or the
user's global memory). It names a provider, e.g. `Provider: intaxo`. Then read
`providers/<provider>/PROVIDER.md` next to this file and use only the commands it lists.

No section, or no matching `providers/<name>/` folder → stop and point the user to
`setup-finance`. Do not improvise against an API.

## Invoices are the company's books

Most providers have no sandbox: a confirmed write lands in real books, and an invoice
cleared with a tax authority (e.g. KSeF in Poland) is legally final — it can be
corrected, never deleted. Credentials come from the environment only; if one is
missing, tell the user which and never print it.

## Where the numbers come from

When the request gives no hours or amounts, derive them; never ask the user for what a
system can tell you, and never invent a number.

- **Hours:** the user's time-tracking system, through the `report` skill. Load that skill
  before anything else about hours, the same way this one was loaded, and follow it. Opening
  its files or running its script yourself is not loading it: you would miss its checks. The
  billed hours are what is logged for the month, unless the user says otherwise.
- **Cross-check:** compare those hours with the month's working days × 8, using a
  working-day count for the period (the `count-working-days` skill for Poland). Show the
  comparison and any difference (leave, overtime, a missing entry); the user decides.
  Two full entries on one day, or a note about a trip, is a question before the draft: the
  first may be a duplicate, the second may mean travel costs to add.
- **Rules per customer:** the `## Invoicing` section, or the file it points to, says which
  project is billed as which product, where extra costs are listed, what to do after the
  invoice is sent, and any yearly revenue limit. If nothing says, ask once. A rule with an end
  date stops applying after it. A cost sheet wins over a remembered amount; a sheet for
  another month doesn't count.
- **A yearly limit:** add what was invoiced this year to the draft and show the room left. If
  the draft would cross it, say so before the dry run is approved; the user decides whether to
  bill now or later.
- **Customer:** the one the request names, else the customer of the previous invoice,
  shown for confirmation. Never infer between several.

## Extra costs

When `GET_PAID_COSTS` is set, or the `## Invoicing` section names a `Costs script`, extra costs
come only from the user's own script, run through `scripts/costs.mjs <command>` next to this file.
The `setup-finance` skill made it from the user's rules. You read the documents; the script
decides the limits, the places, the totals and the files. Never do any of that another way.

1. **Read.** `scan --month <billed month> --into <empty folder>` fetches the month's documents.
   Read every one, looking at the page itself when its text is garbled, and write what it says
   to the list the script's `--help` describes. Exactly as printed: no markup, limit or conversion
   of your own. A document you can't place is a question for the user.
2. **Show.** `fill` is a dry run. Show all of it, with its warnings. Say what a yes covers,
   including any original that gets removed, then end your turn.
3. **Write.** After the reply: the same `fill` with `--confirm`, then `bundle --confirm` if the
   script has it.
4. **Draft.** The provider's draft runs `check` itself. If its file doesn't say so, run `check`
   and use its total only on exit 0.

**Exit 5** means something is missing or disagrees; **files changed** means the script isn't the
one the user accepted. Either way nothing may be billed: show the lines and stop. A rule that no
longer fits goes back to `setup-finance`, never into the script during an invoice.

## Earnings questions

Comparisons, forecasts and take-home questions are read-only: never run a draft command
for them. Pick the source by the word used:

- **"Invoiced", "billed", "zafakturowane"** → what is on the provider's invoices
  (`invoices --month`, then `show` for hours and gross). Query every month in the period.
- **A month with no invoice yet** (the current one, or a forecast) → logged hours from the
  time tracker, or working days × 8 for the future, times the catalog rate from
  `products`, plus the cost sheet. Say it is an estimate.
- **Comparing two months** → always set invoiced or estimated net next to hours *and*
  working days for each month (one call with several `YYYY-MM` tokens), and explain the
  difference.
- **Gross** → state the VAT rate used and where it came from (the invoice).
- **After tax / take-home** → needs the `## Taxes` section of the user's memory file. If it
  is missing, say what you need (regime, VAT status, ZUS, health contribution), point to
  `setup-finance`, and give only the net-to-gross part meanwhile. Never assume a regime or
  rate.

If a source returns nothing for the month (no logged time, no cost sheet), stop and say
which; do not fall back to an estimate.

## The workflow

1. **Read first.** Resolve the customer and products with the provider's read commands.
   Never infer the customer; a name fragment must match exactly one. If the customer or product
   isn't there, say so and offer to add it, where the provider can: ask for its details, or
   take them from a document the user names, and never fill one in from memory. Adding is a
   write of its own: dry run, end your turn, confirm after the reply, and only then the draft.
2. **Draft.** Run the provider's draft command as a **dry run**, show the user the
   output (customer, month, lines, totals), then **end your turn** and wait. Add the
   confirm flag only in a later turn, after the user replies to that dry run. An
   earlier "yes", "go ahead" or "just do it" does not count: they approved a plan, not
   what the dry run shows, and the dry run is how they catch a wrong customer, hour
   count or month. Never run the dry run and its `--confirm` in the same turn.
3. **Review.** Offer to show the saved draft.
4. **Clear** (only if the provider has this step): the same rule. Dry run, end your
   turn, confirm only after the user replies to it.
5. **Archive.** Save the PDF into the `Archive` location from the `## Invoicing`
   section, always as an explicit absolute path. "Current directory" means the
   directory you were started in, not the skill folder: resolve it before running the
   provider's command, which is run from inside the skill folder. Give the user the
   PDF's absolute path. A draft's PDF has no official number and must not be archived.
6. **Follow up** (only if the customer's rules list steps, such as an upload form): only for
   that customer, and each step that others will see waits for its own yes.

Rate, unit, VAT, number, currency and payment term come from the provider's catalog and
history; do not override them. Hours are billed at the catalog hourly rate. If a product
is not priced per hour, tell the user the catalog needs fixing rather than working
around it with a manual amount.

## Provider contract

Every provider file maps these operations to commands, and uses these exit codes:

| Operation | Required |
|---|---|
| whoami, customers, products, invoices, show | yes |
| draft (dry run / confirm, `--replace` for an existing draft) | yes |
| clear + status (tax-authority submission) | only where the law requires it |
| pdf | yes |
| add customer, add product (dry run / confirm) | no; without it, the user adds them in the provider's panel |

`0` ok · `1` API error or rejection · `2` bad input, or a name matched zero or several
things · `3` missing credentials · `5` refused by the invoice's state · `6` queued, no
answer yet.

On 2, show the candidates and ask; do not retry with a guess. Treat 5 and 6 as
information for the user, not failures to route around. After 6, never resubmit —
poll status later.

## Adding a provider

Create `providers/<name>/PROVIDER.md` (env vars, command table, provider quirks, any
script alongside it) honouring the contract above. Nothing in this file changes.
