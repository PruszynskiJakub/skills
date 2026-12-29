#!/usr/bin/env python3
"""A stand-in for a Google Sheets tool, over sheet.json in the current folder ({tab: [[cell]]}).
  sheet.py read "Tab!A1:P"                 unformatted values as JSON
  sheet.py write "Tab!A5:P6" ROWS.json     overwrites that range (USER_ENTERED); "-" reads stdin
"""
import datetime, json, re, sys
F = "sheet.json"


def col(s):
    n = 0
    for c in s:
        n = n * 26 + ord(c) - 64
    return n - 1


def main(a):
    if len(a) < 2 or a[0] not in ("read", "write"):
        sys.exit(__doc__)
    book = json.load(open(F, encoding="utf-8"))
    m = re.fullmatch(r"'?([^'!]+)'?!([A-Z]+)(\d+)(?::([A-Z]+)(\d*))?", a[1])
    if not m or m[1] not in book:
        sys.exit(f"bad range {a[1]!r}; tabs: {', '.join(book)}")
    tab, c0, r0 = book[m[1]], col(m[2]), int(m[3]) - 1
    c1, r1 = (col(m[4]), int(m[5]) if m[5] else len(tab)) if m[4] else (c0, r0 + 1)
    if a[0] == "read":
        print(json.dumps([r[c0:c1 + 1] for r in tab[r0:r1]], ensure_ascii=False))
        return
    rows = json.load(sys.stdin if a[2] == "-" else open(a[2], encoding="utf-8"))
    for i, row in enumerate(rows):
        while len(tab) <= r0 + i:
            tab.append([])
        for j, v in enumerate(row):
            if isinstance(v, str) and re.fullmatch(r"\d{4}-\d\d-\d\d", v):
                v = (datetime.date.fromisoformat(v) - datetime.date(1899, 12, 30)).days
            t = tab[r0 + i]
            t += [""] * (c0 + j + 1 - len(t))
            t[c0 + j] = v
    json.dump(book, open(F, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"updated {a[1]}: {len(rows)} rows")


main(sys.argv[1:])
