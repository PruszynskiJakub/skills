#!/usr/bin/env python3
"""Mock of providers/hrnest/hrnest.py: status, show, log, note, request. State: `hrnest: {from, to, break, comment}`
(today's entry, {} for an empty day) in MOCK_STATE_FILE. Writes only with --confirm."""
import argparse
import datetime as dt
import json
import os

path = os.environ["MOCK_STATE_FILE"]
state = json.load(open(path)) if os.path.exists(path) else {}
day = state.setdefault("hrnest", {})
p = argparse.ArgumentParser()
p.add_argument("--json", action="store_true")
sub = p.add_subparsers(dest="cmd", required=True)
for name in ("status", "show", "log", "note", "request"):
    s = sub.add_parser(name)
    s.add_argument("--json", action="store_true", default=argparse.SUPPRESS)
    if name == "show":
        s.add_argument("month", nargs="?")
    if name in ("log", "note", "request"):
        s.add_argument("--confirm", action="store_true")
    if name in ("log", "request"):
        s.add_argument("--from", dest="start", required=name == "log")
        s.add_argument("--to", dest="end", required=name == "log")
    if name == "log":
        s.add_argument("--break", dest="pause", type=int, default=0)
        s.add_argument("--note", default="")
    if name == "note":
        s.add_argument("--text", required=True)
    if name == "request":
        s.add_argument("--month")
        s.add_argument("--type", default="PracaZdalna")
        s.add_argument("--comment", default="")
a = p.parse_args()
today = dt.date.today().isoformat()
if a.cmd in ("status", "show"):
    if a.json:
        print(json.dumps({"today": today, "days": [{"date": today, **day}]}, ensure_ascii=False))
    else:
        print(f"{today}: " + (f'{day["from"]}-{day["to"]}, przerwa {day.get("break", 0)} min' if day.get("from") else "brak wpisu") + "\ndzień: otwarty do edycji")
    raise SystemExit
if a.cmd == "request":
    print(f"PLAN wniosek {a.type} {a.month or (a.start or 'kolejny miesiąc')} {a.end or ''}")
else:
    if a.cmd == "note":
        if not day.get("from"):
            raise SystemExit("Dziś nie ma wpisu.")
        new = {**day, "comment": f'{day["comment"]}; {a.text}' if day.get("comment") else a.text}
    else:
        new = {"from": a.start, "to": a.end, "break": a.pause, "comment": a.note}
    print(f'PLAN {today} {new["from"]}-{new["to"]}, przerwa {new.get("break", 0)} min, komentarz: {new["comment"] or "(brak)"}')
    if day.get("from"):
        print(f'  NADPISZE: {day["from"]}-{day["to"]}, komentarz: {day.get("comment") or "(brak)"}')
    if a.confirm:
        state["hrnest"] = new
        json.dump(state, open(path, "w"), ensure_ascii=False)
print("zapisano" if a.confirm else "Nic nie zapisano. Dodaj --confirm.")
