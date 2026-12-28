#!/usr/bin/env python3
"""Liczy dni robocze (B2B) wg polskiego kalendarza.

Dzien roboczy = pon-pt, ktory nie jest dniem ustawowo wolnym od pracy.
Zasada B2B: swieto wypadajace w sobote NIE daje dnia wolnego (brak art. 130 par. 2 KP).

Uzycie:
  count_working_days.py                 # biezacy miesiac
  count_working_days.py 2026-03         # wskazany miesiac
  count_working_days.py 2026-01 2026-02 # kilka miesiecy + suma
  count_working_days.py 2026            # caly rok, miesiac po miesiacu + suma
  count_working_days.py --json 2026-03  # wynik maszynowy
  count_working_days.py --selftest      # weryfikacja obliczen
"""

import calendar
import datetime as dt
import json
import re
import sys

MONTHS_PL = [
    "styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec",
    "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień",
]
WEEKDAYS_PL = ["pon", "wt", "śr", "czw", "pt", "sob", "nd"]

FIXED_HOLIDAYS = {
    (1, 1): "Nowy Rok",
    (1, 6): "Święto Trzech Króli",
    (5, 1): "Święto Pracy",
    (5, 3): "Święto Konstytucji 3 Maja",
    (8, 15): "Wniebowzięcie NMP / Święto Wojska Polskiego",
    (11, 1): "Wszystkich Świętych",
    (11, 11): "Narodowe Święto Niepodległości",
    (12, 25): "Boże Narodzenie (1. dzień)",
    (12, 26): "Boże Narodzenie (2. dzień)",
}

# Wigilia jest dniem ustawowo wolnym od pracy dopiero od 2025 r.
WIGILIA_FROM_YEAR = 2025


def easter_sunday(year):
    """Niedziela Wielkanocna wg algorytmu Meeusa/Butchera (kalendarz gregoriański)."""
    a = year % 19
    b, c = divmod(year, 100)
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month, day = divmod(h + l - 7 * m + 114, 31)
    return dt.date(year, month, day + 1)


def holidays(year):
    """Mapa {data: nazwa} dni ustawowo wolnych od pracy w danym roku."""
    out = {dt.date(year, m, d): name for (m, d), name in FIXED_HOLIDAYS.items()}
    if year >= WIGILIA_FROM_YEAR:
        out[dt.date(year, 12, 24)] = "Wigilia Bożego Narodzenia"
    easter = easter_sunday(year)
    out[easter] = "Wielkanoc"
    out[easter + dt.timedelta(days=1)] = "Poniedziałek Wielkanocny"
    out[easter + dt.timedelta(days=49)] = "Zielone Świątki"
    out[easter + dt.timedelta(days=60)] = "Boże Ciało"
    return out


def analyse(year, month):
    hol = holidays(year)
    weekdays = 0
    subtracted = []   # swieta w dni robocze (odliczone)
    saturdays = []    # swieta w sobote (pominiete - istotne dla B2B)
    for day in range(1, calendar.monthrange(year, month)[1] + 1):
        date = dt.date(year, month, day)
        dow = date.weekday()
        if dow < 5:
            weekdays += 1
            if date in hol:
                subtracted.append((date, hol[date]))
        elif dow == 5 and date in hol:
            saturdays.append((date, hol[date]))
    return {
        "period": f"{year}-{month:02d}",
        "label": f"{MONTHS_PL[month - 1]} {year}",
        "working_days": weekdays - len(subtracted),
        "weekdays": weekdays,
        "holidays": [
            {"date": d.isoformat(), "weekday": WEEKDAYS_PL[d.weekday()], "name": n}
            for d, n in subtracted
        ],
        "saturday_holidays": [
            {"date": d.isoformat(), "name": n} for d, n in saturdays
        ],
    }


def plural(n, one, few, many):
    if n == 1:
        return one
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return few
    return many


def days_pl(n):
    return f"{n} {plural(n, 'dzień roboczy', 'dni robocze', 'dni roboczych')}"


def render_one(r):
    lines = [f"{r['label']} — {days_pl(r['working_days'])}"]
    n = len(r["holidays"])
    if n:
        lines.append(
            f"{r['weekdays']} dni pon–pt − {n} {plural(n, 'święto', 'święta', 'świąt')}"
        )
        for h in r["holidays"]:
            d = dt.date.fromisoformat(h["date"])
            lines.append(f"  {d.day:02d}.{d.month:02d} ({h['weekday']}) {h['name']}")
    else:
        lines.append(f"{r['weekdays']} dni pon–pt, brak świąt w dni robocze")
    for h in r["saturday_holidays"]:
        d = dt.date.fromisoformat(h["date"])
        lines.append(f"  [{d.day:02d}.{d.month:02d} sob — {h['name']}, pomijane: B2B bez dnia odbioru]")
    return "\n".join(lines)


def render_many(results):
    total = sum(r["working_days"] for r in results)
    total_hours = total * 8
    years = {r["period"][:4] for r in results}
    # Jeden rok → rok w naglowku, w wierszach same nazwy miesiecy.
    same_year = len(years) == 1
    names = [r["label"].rsplit(" ", 1)[0] if same_year else r["label"] for r in results]
    if same_year and len(results) == 12:
        header = years.pop()
    else:
        header = f"{results[0]['label']} – {results[-1]['label']}"
    width = max(len(n) for n in names + ["RAZEM"])
    lines = [f"{header} — {days_pl(total)}", ""]
    for name, r in zip(names, results):
        n = len(r["holidays"])
        suffix = f"   ({n} {plural(n, 'święto', 'święta', 'świąt')})" if n else ""
        lines.append(f"  {name:<{width}}  {r['working_days']:>3}{suffix}")
    lines.append("")
    lines.append(f"  {'RAZEM':<{width}}  {total:>3}   ({total_hours} godz.)")
    return "\n".join(lines)


def expand(tokens):
    periods = []
    for tok in tokens:
        if re.fullmatch(r"\d{4}", tok):
            periods += [(int(tok), m) for m in range(1, 13)]
        elif re.fullmatch(r"\d{4}-\d{2}", tok):
            y, m = int(tok[:4]), int(tok[5:])
            if not 1 <= m <= 12:
                sys.exit(f"Błędny miesiąc: {tok}")
            periods.append((y, m))
        else:
            sys.exit(f"Nieznany argument: {tok!r} (oczekiwano YYYY-MM lub YYYY)")
    return periods


SELFTEST_CASES = [
    # (rok, miesiac, oczekiwane dni robocze, dlaczego)
    (2025, 11, 19, "1.11 w sobotę → pomijane (B2B); odliczone tylko 11.11"),
    (2025, 12, 20, "Wigilia świętem od 2025 → odliczone 24, 25, 26.12"),
    (2024, 12, 20, "Wigilia 2024 jeszcze dniem roboczym → odliczone 25, 26.12"),
    (2025, 5, 21, "1.05 czw odliczone; 3.05 sob pomijane"),
    (2026, 1, 20, "1.01 czw i 6.01 wt odliczone"),
    (2024, 2, 21, "rok przestępny, 29 dni, brak świąt"),
]

SELFTEST_EASTER = [
    (2024, "2024-03-31"),
    (2025, "2025-04-20"),
    (2026, "2026-04-05"),
]


def selftest():
    failures = []
    for year, expected in SELFTEST_EASTER:
        got = easter_sunday(year).isoformat()
        status = "OK " if got == expected else "BŁĄD"
        if got != expected:
            failures.append(f"Wielkanoc {year}: {got} ≠ {expected}")
        print(f"  {status} Wielkanoc {year} = {got}")
    bc = (easter_sunday(2026) + dt.timedelta(days=60)).isoformat()
    if bc != "2026-06-04":
        failures.append(f"Boże Ciało 2026: {bc} ≠ 2026-06-04")
    print(f"  {'OK ' if bc == '2026-06-04' else 'BŁĄD'} Boże Ciało 2026 = {bc}")
    for year, month, expected, why in SELFTEST_CASES:
        got = analyse(year, month)["working_days"]
        if got != expected:
            failures.append(f"{year}-{month:02d}: {got} ≠ {expected} ({why})")
        print(f"  {'OK ' if got == expected else 'BŁĄD'} {year}-{month:02d} = {got}  # {why}")
    if failures:
        print("\nNIEPOWODZENIE:\n  " + "\n  ".join(failures))
        return 1
    print("\nWszystkie testy przeszły.")
    return 0


def main(argv):
    if "--help" in argv or "-h" in argv:
        print(__doc__)
        return 0
    if "--selftest" in argv:
        return selftest()
    as_json = "--json" in argv
    tokens = [a for a in argv if not a.startswith("-")]
    if not tokens:
        today = dt.date.today()
        periods = [(today.year, today.month)]
    else:
        periods = expand(tokens)
    results = [analyse(y, m) for y, m in periods]
    if as_json:
        print(json.dumps(
            {r["period"]: r for r in results}
            | {"total": sum(r["working_days"] for r in results)},
            ensure_ascii=False, indent=2,
        ))
    elif len(results) == 1:
        print(render_one(results[0]))
    else:
        print(render_many(results))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
