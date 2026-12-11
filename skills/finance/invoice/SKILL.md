---
name: invoice
description: Issues the recurring sales invoice through the configured invoicing provider — builds a draft from customer and billed hours, clears it with the tax authority if required, and archives the PDF. Use for "invoice <customer> for 168h", "wystaw fakturę", "send the invoice", "download invoice PDF". Run setup-invoicing first if no provider is configured.
argument-hint: "[customer and hours | send <id> | pdf <id> | ...]"
---

# Invoice

Invoice ids, customer ids and product ids are just numbers and look alike; never
answer from memory and never guess one. The provider's tool is the only source of
truth. This skill holds the workflow; the provider file holds the commands.

## Find the provider

Read the `## Invoicing` section of `AGENTS.md` / `CLAUDE.md` in the project (or the
user's global memory). It names a provider, e.g. `Provider: intaxo`. Then read
`providers/<provider>/PROVIDER.md` next to this file and use only the commands it lists.

No section, or no matching `providers/<name>/` folder → stop and point the user to
`setup-invoicing`. Do not improvise against an API.

## Invoices are the company's books

Most providers have no sandbox: a confirmed write lands in real books, and an invoice
cleared with a tax authority (e.g. KSeF in Poland) is legally final — it can be
corrected, never deleted. Credentials come from the environment only; if one is
missing, tell the user which and never print it.

## The workflow

1. **Read first.** Resolve the customer and products with the provider's read commands.
   Never infer the customer; a name fragment must match exactly one.
2. **Draft.** Run the provider's draft command as a **dry run**, show the user the
   output (customer, month, lines, totals), and add the confirm flag only after they
   approve. This holds even when the request sounded decisive: the dry run is how the
   user catches a wrong customer, hour count or month.
3. **Review.** Offer to show the saved draft.
4. **Clear** (only if the provider has this step): again dry run → approval → confirm.
5. **Archive.** Save the PDF and give the user its absolute path. A draft's PDF has no
   official number and must not be archived.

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

`0` ok · `1` API error or rejection · `2` bad input, or a name matched zero or several
things · `3` missing credentials · `5` refused by the invoice's state · `6` queued, no
answer yet.

On 2, show the candidates and ask; do not retry with a guess. Treat 5 and 6 as
information for the user, not failures to route around. After 6, never resubmit —
poll status later.

## Adding a provider

Create `providers/<name>/PROVIDER.md` (env vars, command table, provider quirks, any
script alongside it) honouring the contract above. Nothing in this file changes.
