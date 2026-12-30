# Build the costs script

For a user whose invoice carries extra costs that follow rules: limits, markups, purchase documents,
amounts from a sheet or a mail. An agent that applies such rules from prose gets them wrong now and
then, and the total still looks fine. So the rules become a script once, the user accepts it on
months they already billed, and from then on it only runs.

The script is the user's and private: it may name their accounts, folders and tools. Keep it out of
any shared repo and out of the skill's folder. Nothing in `get-paid` changes for it.

## 1. Collect the rules

Read before you ask: the `Rules`, the current sheet, an old automation, two or three closed months
with their documents. Then ask only what those don't settle. For every cost line, know:

- where the amount comes from: fixed, typed each month, a document, a message, a calculation
- net or gross, the currency and rate, any markup, any limit, and which comes first
- whether documents that look alike share a rule: a ticket and a mileage log can each have a limit, one
  per trip and one per invoice. Look for limits printed on the documents and their templates too
- what must exist for it to be billed, when it starts or ends, and how a document is matched to
  the month: by its date, the period it covers, or just by being in this month's folder
- what else can be on such a document that isn't billed
- where the user changes the value later

Also: where this month's files are and where closed months go, what gets merged under which name,
what may be removed afterwards, and which customer and product it is billed to.

Write the rules back as a short table with one real amount worked through per line. The user
corrects it and says yes before you write any code. Two sources that disagree are a question.

**Only the user's rules stop an invoice.** A check you thought of yourself, such as a date that looks
wrong, is a warning in the dry run and a question in your report. A made-up rule passes every closed
month and then blocks a correct one.

## 2. Write it

One folder, with its config and tests; what it records each month goes elsewhere. Use what runs on
the machine that will bill. Credentials come from the environment. Values the user changes stay
where they change them, such as their sheet; rules live in the script or its config. The records
folder comes from a setting (missing: exit 3). Record the last closed months from the start, so a
document billed before the script existed is recognised.

| Command | Does |
|---|---|
| `scan --month --into` | fetches the month's documents and writes the documents file, one entry per file, for the agent to fill in |
| `fill --month --documents <json> [--set <input>=<number>] [--confirm]` | takes what was read, works out every line, shows it with the reason and what `bundle` will remove, writes it |
| `bundle --month [--confirm]` | merges or files the documents; only if the user wants that |
| `check --month --hours --customer --json` | read-only, right before the draft |

`--help` shows the documents file with an example, and every input.

`check --json` prints `{ "ok": true, "product": "<id>", "extra": 0.00, "net": 0.00 }`: the extra
costs, and the whole invoice's net or `null` when the user's records don't hold it. For a customer
it doesn't cover it prints `{ "applies": false }` and exits 0.

Exit codes: `0` ok, `1` API error, `2` bad input, `3` missing credentials, `5` something is missing
or disagrees, a refused document included. Leave out a command the user's rules don't need, except `check`.

It has to hold these, each with a test:

- Without `--confirm` nothing changes anywhere.
- The agent passes only what a document says. Limits, markups, rates and totals are the script's.
- Money is counted in whole cents. `1,323.00` or text where a number belongs is refused.
- A document is refused when what it prints doesn't add up (net + VAT = gross, per rate if it has
  several), when it was used before (same file, or same seller and number), or when nobody read it.
- An amount that isn't found in the document's text is pointed out: the agent may have misread it.
- It compares the user's formulas and fixed values with the last closed month and shows what changed.
- It writes only to input fields, never over a formula, then reads back and compares its own total
  with the user's. A difference is exit 5.
- It works on the current month's place only and never falls back to another month.
- An original is removed only after the merged copy was uploaded and compared page by page. A run
  that stopped halfway can be repeated, and a late document can still be added.
- `check` fails while a document it billed isn't in the merged copy, if the user wants one.

## 3. Prove it on closed months

Run it on two or three months the user already billed, with the real documents, but never against the
live accounts: use a local stand-in for each service, filled with copies. The copies are private and
belong outside the script's folder, because the seal covers every file in it.

Pick months that differ. For a rule that none of them touches, such as a limit nobody reached, make up
a document and work the amount out by hand. Say which rules only have that proof.


Each total must equal what was invoiced. A difference is a wrong rule or an old mistake: show it and
let the user say which. Never adjust the script just to hit the number. Then break one thing at a
time (a missing document, wrong hours, an overwritten formula) and see `check` exit 5.

## 4. Accept it

Show the rules, the closed months and what was not tested. After the user's yes, run
`scripts/costs.mjs seal <script>` from the `get-paid` skill and have the printed `GET_PAID_COSTS`
line set in the environment of whoever bills. From then on a changed file stops the invoice. Where
the machine allows it, make the folder read-only for the agent as well: the seal catches a change,
it doesn't prevent a determined one.

A rule changed? Change the script here, rerun its tests and the closed months, show the difference,
and seal again after a yes.
