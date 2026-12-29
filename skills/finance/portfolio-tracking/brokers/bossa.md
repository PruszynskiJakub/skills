# DM BOŚ (bossa.pl)

**Ask for:** the account's `Historia` as CSV or XLSX, or a short slow screen recording of it on the phone. BOSSA sends
no trade confirmations by email.

**Lots:** write the file yourself, one lot per purchase:

```json
{"complete": [], "lots": [{"account": "<number>", "date": "2026-03-02", "ticker": "IWDA", "qty": 9, "cost_pln": 4286.70, "fx": 4.33, "id": "<order number>"}]}
```

- BOSSA settles foreign ETFs in PLN. Give the PLN amount as `cost_pln` and that day's NBP rate as `fx`, no `price`: the
  script works out the price in the exchange's currency. Recording the PLN price instead makes the sheet value
  the position more than four times too low.
- From a recording, check every row: quantity × price must give the settled amount. Say which rows you couldn't read.
- `complete` stays empty unless the user also gives the list of what the account holds now.
- `Przelew do DM BOŚ` rows are real deposits. Compare them with the ledger's deposits by date and amount yourself, and
  show the missing ones; the script only makes deposits that are assumed.
