#!/usr/bin/env python3
"""Compares what brokers say the user holds with what the ledger says. Reads files only; writes to no sheet.

  portfolio.py xtb EXPORT.zip|EXPORT.xlsx            the open and closed positions, as a lots file (JSON on stdout)
  portfolio.py compare SETTINGS VALUES LOTS [LOTS..] what is new, what differs, and the exact rows to add

SETTINGS  the user's portfolio settings (JSON): accounts, tickers, same_day_deposit, yearly_limits
VALUES    the ledger tab as a JSON array of rows, header first, unformatted values
LOTS      {"complete": [account], "lots": [{"account","date","ticker","qty","price","cost_pln","id"}], "closed": [...]}
          account and ticker are the broker's own. "complete" lists accounts whose lots are everything held now.
          Leave out price and give "fx" when the broker settles in PLN: the price is worked out from the cost.

Exit codes: 0 ok, 2 bad input or something the settings don't know.
"""
import datetime as dt
import io
import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from collections import defaultdict

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
EPOCH = dt.date(1899, 12, 30)  # spreadsheet day 0; 1900-01-01 is two days off
QTY = 0.0001


def stop(msg):
    print("STOP: " + msg, file=sys.stderr)
    sys.exit(2)


def day(v):
    if isinstance(v, (int, float)):
        return EPOCH + dt.timedelta(days=int(v))
    try:
        return dt.date.fromisoformat(str(v)[:10])
    except ValueError:
        stop(f"can't read the date {v!r}; use YYYY-MM-DD")


# ---- XTB export

def sheets(data):
    """{sheet name: [row as a list of cells]} from an xlsx, with the standard library only."""
    z = zipfile.ZipFile(io.BytesIO(data))
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        shared = ["".join(t.text or "" for t in si.iter(NS + "t")) for si in ET.fromstring(z.read("xl/sharedStrings.xml"))]
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
    out = {}
    for s in ET.fromstring(z.read("xl/workbook.xml")).iter(NS + "sheet"):
        target = rels[s.get(REL)].lstrip("/")
        rows = []
        for row in ET.fromstring(z.read(target if target.startswith("xl/") else "xl/" + target)).iter(NS + "row"):
            cells = {}
            for c in row.iter(NS + "c"):
                v = c.find(NS + "v")
                text = v.text if v is not None else "".join(t.text or "" for t in c.iter(NS + "t"))
                if c.get("t") == "s" and v is not None:
                    text = shared[int(text)]
                n = 0
                for ch in re.match(r"[A-Z]+", c.get("r"))[0]:
                    n = n * 26 + ord(ch) - 64
                cells[n - 1] = text or ""
            rows.append([cells.get(i, "") for i in range(max(cells, default=-1) + 1)])
        out[s.get("name")] = rows
    return out


def table(rows, first):
    """The rows under the header whose first cell is `first` and that has a Ticker column, as dicts."""
    for i, r in enumerate(rows):
        if r and r[0] == first and "Ticker" in r:
            return [dict(zip(r, x + [""] * (len(r) - len(x)))) for x in rows[i + 1:]]
    stop(f"the export has no table starting with {first!r}; XTB may have changed its layout")


def xtb(path):
    try:
        z = zipfile.ZipFile(path)
        books = [path] if "xl/workbook.xml" in z.namelist() else [n for n in z.namelist() if n.lower().endswith(".xlsx")]
        files = [open(path, "rb").read()] if books == [path] else [z.read(n) for n in books]
    except (OSError, zipfile.BadZipFile, RuntimeError) as e:
        stop(f"can't open {path}: {e}")
    if not files:
        stop("no .xlsx in the export")
    out = {"complete": [], "lots": [], "closed": [], "warnings": []}
    for name, data in zip(books, files):
        s = sheets(data)
        missing = {"Open Positions", "Closed Positions", "Cash Operations"} - set(s)
        if missing:
            stop(f"{name}: no sheet {', '.join(sorted(missing))}")
        # In the file of a second account, Open Positions carries the main account's number. The other sheets are right.
        account = s["Cash Operations"][0][1]
        if account != s["Closed Positions"][0][1]:
            stop(f"{name}: its sheets name different accounts")
        total = 0
        for r in table(s["Open Positions"], "Product"):
            if not r["Open time (UTC)"]:
                continue  # the per-instrument sum
            if r["Type"] != "BUY":
                stop(f"{name}: position {r['Instrument/Position']} is {r['Type']!r}; only bought positions are supported")
            value, profit = float(r["Value"]), float(r["Net Profit"])
            total += value
            out["lots"].append({
                "account": account, "date": day(float(r["Open time (UTC)"])).isoformat(), "ticker": r["Ticker"],
                "qty": float(r["Volume"]), "price": float(r["Open price"]), "cost_pln": round(value - profit, 2),
                "id": r["Instrument/Position"], "note": r["Product"]})
            if float(r["Open Commission"] or 0):
                out["warnings"].append(f"{r['Instrument/Position']}: has a commission of {r['Open Commission']}; check it is in the cost")
        stated = sum(float(r[2]) for r in s["Open Positions"] if len(r) > 2 and r[1] == "Open position value")
        if abs(stated - total) > 0.05:
            stop(f"{name}: positions add up to {total:.2f} but the export says {stated:.2f}")
        for r in table(s["Closed Positions"], "Instrument"):
            if r.get("Position ID"):
                out["closed"].append({
                    "account": account, "ticker": r["Ticker"], "qty": float(r["Volume"]), "id": r["Position ID"],
                    "date": day(float(r["Close Time (UTC)"])).isoformat(), "price": float(r["Close Price"]),
                    "fx": float(r["Close Conversion Rate"] or 0), "received_pln": float(r["Sale Value"] or 0)})
        out["complete"].append(account)
    return out


# ---- Ledger (Inwestomat: 16 columns, see ledgers/inwestomat.md)

NAME = ('=iferror(GOOGLEFINANCE(if(and(INDIRECT("F"&row())="Akcje polskie";LEFT(INDIRECT("C"&row());4)<>"WSE:");"WSE:";"")'
        '&INDIRECT("C"&row());"name");INDIRECT("C"&row()))')
KEY = '=INDIRECT("A"&row())&"##"&INDIRECT("C"&row())&"##"&INDIRECT("F"&row())&"##"&INDIRECT("D"&row())'
HEAD = {0: "Konto", 1: "Data", 2: "Ticker", 3: "Waluta", 6: "Rodzaj transakcji", 7: "Liczba", 12: "Total PLN"}


def read_ledger(values):
    if not values or any(len(values[0]) <= i or values[0][i] != h for i, h in HEAD.items()):
        stop("the first ledger row isn't the expected header; the template's columns may have changed")
    out = []
    for n, r in enumerate(values[1:], 2):
        r = r + [""] * (16 - len(r))
        if r[0]:
            out.append({"row": n, "account": r[0], "date": day(r[1]), "ticker": r[2], "currency": r[3], "kind": r[6],
                        "qty": float(r[7] or 0), "price": float(r[8] or 0), "total": float(r[12] or 0), "comment": str(r[15])})
    return out


def compare(settings, values, sources):
    accounts, tickers = settings["accounts"], settings["tickers"]
    ledger = read_ledger(values)
    lots, complete, closed = [], set(), []
    for s in sources:
        unknown = sorted(({x["account"] for x in s["lots"] + s.get("closed", [])} | set(s.get("complete", []))) - set(accounts))
        if unknown:
            stop("accounts not in the settings: " + ", ".join(unknown))
        unknown = sorted({x["ticker"] for x in s["lots"] + s.get("closed", [])} - set(tickers))
        if unknown:
            stop("tickers not in the settings: " + ", ".join(unknown) + ". Ask the user, then add them; don't guess")
        complete |= {accounts[a] for a in s.get("complete", [])}
        closed += [{**c, "account": accounts[c["account"]], "ticker": tickers[c["ticker"]]["ticker"]} for c in s.get("closed", [])]
        for x in s["lots"]:
            t, qty = tickers[x["ticker"]], float(x["qty"])
            price, fx, cost = x.get("price"), x.get("fx"), x.get("cost_pln")
            if t["currency"] == "PLN":
                fx = 1
            if qty <= 0 or sum(v is not None for v in (price, fx, cost)) < 2:
                stop(f"{x['ticker']} {x['date']}: needs a quantity and two of price, fx, cost_pln")
            cost = cost if cost is not None else qty * price * fx
            price = price if price is not None else cost / (qty * fx)
            fx = fx if fx is not None else cost / (qty * price)
            lots.append({"account": accounts[x["account"]], "date": day(x["date"]), "ticker": t["ticker"],
                         "currency": t["currency"], "class": t["class"], "qty": qty, "price": price, "fx": fx,
                         "nominal": t.get("nominal", 1), "cost": round(cost, 2), "id": str(x.get("id") or ""), "note": x.get("note", "")})

    free = [r for r in ledger if r["kind"] == "Zakup"]
    already, differs, new, left = [], [], [], []

    def same(x, r):
        return (r["account"], r["ticker"]) == (x["account"], x["ticker"])

    def take(x, r):
        free.remove(r)
        (already if abs(r["qty"] - x["qty"]) <= QTY else differs).append((x, r))

    for x in lots:  # the broker's own id first: it can't be a coincidence
        hit = x["id"] and next((r for r in free if same(x, r) and re.search(rf"(?<!\w){re.escape(x['id'])}(?!\w)", r["comment"])), None)
        take(x, hit) if hit else left.append(x)
    lots2, left = left, []
    for x in lots2:  # then day and quantity; brokers date in UTC, so a day either way
        hit = next((r for r in free if same(x, r) and abs((r["date"] - x["date"]).days) <= 1 and abs(r["qty"] - x["qty"]) <= QTY), None)
        take(x, hit) if hit else left.append(x)
    for x in left:  # the same day with another quantity is a wrong row, not a missing one
        hit = next((r for r in free if same(x, r) and abs((r["date"] - x["date"]).days) <= 1), None)
        take(x, hit) if hit else new.append(x)

    new.sort(key=lambda x: (x["date"], x["account"], x["ticker"]))
    rows = []
    for x in new:
        if x["account"] in settings.get("same_day_deposit", []):
            rows.append([x["account"], x["date"].isoformat(), "Gotówka", "PLN", NAME, "Gotówka", "Wpłata środków", 1, 1, 0, 1, 1,
                         x["cost"], KEY, -x["cost"], f"Assumed immediate deposit for {x['ticker']} purchase"])
        rows.append([x["account"], x["date"].isoformat(), x["ticker"], x["currency"], NAME, x["class"], "Zakup", round(x["qty"], 6),
                     round(x["price"], 4), 0, round(x["fx"], 4), x["nominal"], x["cost"], KEY, 0,
                     " ".join(p for p in (x["note"], "pos " + x["id"] if x["id"] else "") if p)])

    def cells(x, r):
        """The corrections for a wrong purchase row, and for the deposit that was assumed from it."""
        n = r["row"]
        out = {f"D{n}": x["currency"], f"H{n}": round(x["qty"], 6), f"I{n}": round(x["price"], 4), f"K{n}": round(x["fx"], 4), f"M{n}": x["cost"]}
        if x["id"]:
            out[f"P{n}"] = " ".join(p for p in (x["note"], "pos " + x["id"]) if p)
        if x["account"] in settings.get("same_day_deposit", []):
            d = next((d for d in ledger if d["kind"] == "Wpłata środków" and d["account"] == r["account"] and d["date"] == r["date"]
                      and abs(d["total"] - r["total"]) <= 0.01), None)
            if d:
                out |= {f"M{d['row']}": x["cost"], f"O{d['row']}": -x["cost"]}
        return out

    held, broker = defaultdict(float), defaultdict(float)
    for r in ledger:
        if r["kind"] in ("Zakup", "Sprzedaż"):
            held[r["account"], r["ticker"]] += r["qty"] if r["kind"] == "Zakup" else -abs(r["qty"])
    for x in lots:
        broker[x["account"], x["ticker"]] += x["qty"]
    added = defaultdict(float)
    for x in new:
        added[x["account"], x["ticker"]] += x["qty"]
    totals = [{"account": a, "ticker": t, "ledger": round(held[a, t], 4), "new": round(added[a, t], 4), "broker": round(broker[a, t], 4),
               "match": abs(held[a, t] + added[a, t] - broker[a, t]) <= QTY * 5}
              for a, t in sorted(set(held) | set(broker)) if a in complete and (abs(held[a, t]) > QTY or broker[a, t])]

    currency = {t["ticker"]: t["currency"] for t in tickers.values()}
    paid = defaultdict(float)
    for r in ledger:
        if r["kind"] == "Wpłata środków":
            paid[r["account"], str(r["date"].year)] += r["total"]
    for r in rows:
        if r[6] == "Wpłata środków":
            paid[r[0], r[1][:4]] += r[12]
    limits = [{"account": a, "year": y, "paid": round(paid[a, y], 2), "limit": lim, "room": round(lim - paid[a, y], 2),
               "estimated": a in settings.get("same_day_deposit", [])}
              for a, years in settings.get("yearly_limits", {}).items() for y, lim in years.items()]
    return {
        "already_recorded": len(already),
        "differs": [{"row": r["row"], "account": x["account"], "ticker": x["ticker"], "ledger": [r["date"].isoformat(), r["qty"], r["price"]],
                     "broker": [x["date"].isoformat(), x["qty"], round(x["price"], 4)], "cost_pln": x["cost"], "id": x["id"], "cells_to_fix": cells(x, r)}
                    for x, r in differs],
        "wrong_currency": [{"row": r["row"], "ticker": r["ticker"], "ledger": r["currency"], "should_be": currency[r["ticker"]]}
                           for r in ledger if r["ticker"] in currency and r["currency"] != currency[r["ticker"]]],
        "new": [{"account": x["account"], "date": x["date"].isoformat(), "ticker": x["ticker"], "qty": x["qty"], "cost_pln": x["cost"]} for x in new],
        "closed_at_broker": closed,
        "totals": totals,
        "yearly_limits": limits,
        "first_free_row": len(values) + 1,
        "rows_to_add": rows,
    }


def load(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError) as e:
        stop(f"can't read {path}: {e}")


def main(a):
    if len(a) == 2 and a[0] == "xtb":
        out = xtb(a[1])
    elif len(a) >= 4 and a[0] == "compare":
        out = compare(load(a[1]), load(a[2]), [load(p) for p in a[3:]])
    else:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(sys.argv[1:])
