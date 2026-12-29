# Inwestomat (Google Sheets template, checked on version 1.2.6)

Read and write with whatever Google Sheets tool you have.

| Tab | What it is |
|---|---|
| `Transakcje` `A:P` | the ledger, the only tab a sync adds rows to |
| `Obligacje` | terms of each bond lot, and current prices |
| `Portfolio`, `Dashboard`, `Historia`, `Arkusz techniczny` | built by the template's own script. **Never write there** |

**Reading:** `Transakcje!A1:P` with `UNFORMATTED_VALUE`. Dates are numbers counted from 1899-12-30.

**Writing:** `USER_ENTERED`, so the Polish formulas in columns E and N work. Update the exact range from
`first_free_row`; an append can land below the empty formatted rows. The script gives the full row, formulas included.

- **Correcting a row:** only the cells in `cells_to_fix`. Two of them can be in another row: the deposit assumed from that
  purchase.
- **A sale:** one row with `Sprzedaż`, the quantity as a positive number, and the price, rate and PLN total from the
  broker. Everything else as in a purchase.
- **Currency** is the one the ticker is quoted in on that exchange, whatever the broker charged. A wrong one also adds an
  empty twin row in `Arkusz techniczny`, which breaks the price of the right one.

**Bonds need two more places**, or the sheet shows them as 0:

- `Obligacje!A:G`, one row per lot: series, date, first-year rate, margin from year two, number, `NIE` or `TAK` (bought
  at a discount), amount invested.
- `Obligacje!AK:AL`, one row per series: current value of one bond, averaged over the lots of that series. Refresh it
  from each new screenshot.

**Only the user can finish it:** after a write, ask them to run the template's refresh in the sheet. Until then
`Portfolio` and `Dashboard` show the old state.
