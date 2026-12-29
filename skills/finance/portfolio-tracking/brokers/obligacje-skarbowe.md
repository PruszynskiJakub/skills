# Polish Treasury bonds (obligacje skarbowe)

**Ask for:** a screenshot of the holdings, with series, number and value. For a new purchase, the series, number and
date are enough.

**Lots:** write the file yourself. Price is 100 per bond, the account is the name the settings use:

```json
{"complete": ["<account>"], "lots": [{"account": "<account>", "date": "2026-12-01", "ticker": "EDO1236", "qty": 20, "price": 100, "cost_pln": 2000}]}
```

- A series is the type, month and year it is redeemed: `EDO1236` is a 10-year bond redeemed in December 2036, so bought in
  December 2026. The redemption day is the purchase day.
- The same series bought on two days is two lots. `complete` only when the screenshot shows every holding.
- The cost is what was paid, not the value shown, which already includes interest.
- The ledger also needs each series' terms and current value: see the ledger's file. First-year rate and margin come
  from the issue's official terms, never from another series.
