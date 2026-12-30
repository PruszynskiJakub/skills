#!/usr/bin/env python3
"""Turns one day of sessions into notes. The script decides what there is to read and checks what was written.

  notes.py prepare [--date DAY] [--notes FOLDER] [--work PARENT] [--remote HOST]
                                                                   cuts the day into extracts, prints who reads what
  notes.py check WORK [--save FOLDER]                              checks every record; --save keeps the notes
  notes.py show FOLDER [--since DAY] [--until DAY] [--kind K,K] [--about TEXT]   prints saved notes

prepare makes a private WORK folder: one extract per session (s01.md, ...) and an empty notes/ for the records.
A session counts when a person typed in it that day, whenever it started; only that day's part is in the extract.
With --notes, a session that hasn't moved since it was saved gets its record back, so a day can be redone or added to.
check fails while a session has no record, a quote is not in its session, or a proof can't be found. With --save it
writes FOLDER/DAY.json and deletes WORK, so no copy of a session stays behind.
"""
import argparse
import collections
import datetime as dt
import hashlib
import json
import os
import re
import secrets
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sessions as S  # noqa: E402

KINDS = ("result", "decision", "open", "friction", "idea")
SPOKE = {"user": ("USER",), "agent": ("AGENT", "FAILED", "REFUSED"), "reader": None}
AGENT_KEEP, ERROR_KEEP, ERRORS = 2400, 300, 30  # characters of a reply, of an error, and errors per session
BATCH = 80_000  # characters one reader takes; a longer session gets a reader of its own
MANIFEST = "day.json"


def flat(text):
    text = str(text).translate(str.maketrans("’‘“”„", "''\"\"\""))
    return " ".join(text.split()).casefold()


def middle_cut(text, keep):
    return text if len(text) <= keep else f"{text[:keep // 2]} […] {text[-keep // 2:]}"


def blocks_of(events):
    """What the reader sees: everything typed, the agent's last words before each, and what went wrong."""
    out, errors, tools = [], 0, 0
    for i, e in enumerate(events):
        kind, text = e["kind"], e["text"]
        if kind == "tool":
            tools += 1
        elif kind == "user":
            out.append((e["at"], "USER", text))
        elif kind == "agent":
            later = next((n["kind"] for n in events[i + 1:] if n["kind"] in ("user", "agent", "interrupted")), None)
            if later != "agent":
                out.append((e["at"], "AGENT", middle_cut(text, AGENT_KEEP)))
        elif kind == "skill" and not e["name"].startswith("/"):
            out.append((e["at"], "SKILL", e["name"]))
        elif kind == "interrupted":
            out.append((e["at"], "STOPPED", "the person stopped the agent"))
        elif kind in ("failed", "refused"):
            errors += 1
            if errors <= ERRORS:
                out.append((e["at"], kind.upper(), middle_cut(text, ERROR_KEEP)))
    return out, tools, max(0, errors - ERRORS)


def earlier(s, since):
    """The last exchange before this day, so a session picked up again makes sense."""
    if s["host"] or not s["start"] or s["start"] >= since:
        return []
    found, _ = S.collect(0, since, True, only=s["id"])
    events = [e for f in found if f["id"] == s["id"] for e in f["events"] if e["kind"] in ("user", "agent")]
    return events[-3:]


def sealed(end):
    """The code on an extract's last line, as the manifest keeps it: comparable, not copyable."""
    return hashlib.sha256(end.encode()).hexdigest()


def names_used(folder):
    """What earlier notes were about, most common first, so the same thing keeps one name."""
    seen = collections.Counter(n["about"] for day in saved(folder) for s in day["sessions"] for n in s["notes"])
    return [name for name, _ in seen.most_common(60)]


def saved(folder, since=None, until=None):
    for path in sorted(Path(folder).expanduser().glob("????-??-??.json")):
        if (since and path.stem < str(since)) or (until and path.stem > str(until)):
            continue
        yield json.loads(path.read_text())


def prepare(a):
    since, until = S.day_start(a.date), S.day_start(a.date + dt.timedelta(days=1))
    found, unread = S.collect(since, until, False)
    for host in a.remote:
        there, missed = S.remote(host, since, until, False)
        found, unread = found + there, unread + missed
    found.sort(key=lambda s: s["events"][0]["at"])
    scripted = [s for s in found if S.looks_scripted(s) and not any(s["id"].startswith(i) for i in a.include)]
    found = [s for s in found if s not in scripted]
    if not found:
        print(f"{a.date}: nobody typed in any session" + (f"; {len(scripted)} looked scripted" if scripted else ""))
        for u in unread:
            print("NOT READ", u)
        return 0

    work = Path(tempfile.mkdtemp(prefix="session-notes-", dir=a.work and Path(a.work).expanduser().resolve()))
    (work / "notes").mkdir()
    log, manifest, shortened, ready = {}, [], 0, set()
    before_now = {s["id"]: s for day in (saved(a.notes, a.date, a.date) if a.notes else []) for s in day["sessions"]}
    for n, s in enumerate(found, 1):
        key, end = f"s{n:02}", secrets.token_hex(3)
        s["title"] = s["title"] or S.cut(max((e["text"] for e in s["events"] if e["kind"] == "user"),
                                               key=lambda t: len(t) > 15), 70)
        folders = {} if s["host"] else dict.fromkeys(S.project_of(f) for f in
                                                      dict.fromkeys(e.get("folder") or s["folder"] for e in s["events"]) if f)
        projects = list(folders) or [s["folder"]]
        for p in projects:
            log.setdefault(p, S.commits(p, a.date) if not s["host"] else [])
        blocks, tools, more = blocks_of(s["events"])
        cuts = sum(" […] " in text for _, _, text in blocks)
        shortened += cuts
        first, last = s["events"][0]["at"], s["events"][-1]["at"]
        out = [f"# {key}: {s['title']}",
               f"{s['agent']}{'@' + s['host'] if s['host'] else ''} {s['id']}",
               f"{a.date} {S.clock(first, '%H:%M')}-{S.clock(last, '%H:%M')}, {tools} tool calls not shown"
               + (f", {more} more errors not shown" if more else "")]
        for p in projects:
            out.append(f"Project: {p}")
            out += [f"  commit that day: {c}" for c in log[p]]
        out += [f"Link: {link}" for link in s["links"]]
        before = earlier(s, since)
        if before:
            out.append("\n## Before this day (to understand the rest; no notes from here)\n")
            out += [f"{e['kind'].upper()}: {middle_cut(e['text'], 800)}\n" for e in before]
        out.append("\n## This day\n")
        out += [f"[{S.clock(at, '%H:%M')}] {who}: {text}\n" for at, who, text in blocks]
        out.append(f"END {end}")
        text = "\n".join(out)
        (work / f"{key}.md").write_text(text)
        manifest.append({"key": key, "end": sealed(end), "id": s["id"], "agent": s["agent"], "host": s["host"], "title": s["title"],
                         "projects": projects, "first": S.clock(first), "last": S.clock(last), "links": s["links"],
                         "commits": [c for p in projects for c in log[p]], "size": len(text),
                         "said": [[who, text] for _, who, text in blocks]})
        old = before_now.get(s["id"])
        if old and old["last"] == S.clock(last):
            ready.add(key)
            record = {"skipped": old["skipped"]} if old["skipped"] else {"about": old["about"], "end": end, "notes": old["notes"]}
            (work / "notes" / f"{key}.json").write_text(json.dumps(record, ensure_ascii=False, indent=1))
    (work / MANIFEST).write_text(json.dumps({
        "date": str(a.date), "sessions": manifest, "unread": unread, "shortened": shortened,
        "elsewhere": a.remote, "scripted": [{"id": s["id"], "project": S.place(s), "title": S.cut(s["events"][0]["text"], 80)} for s in scripted]},
        ensure_ascii=False))

    batches = []
    for m in sorted((m for m in manifest if m["key"] not in ready), key=lambda m: -m["size"]):
        room = next((b for b in batches if sum(x["size"] for x in b) + m["size"] <= BATCH), None)
        room.append(m) if room else batches.append([m])
    size = lambda b: sum(x["size"] for x in b)
    batches.sort(key=size, reverse=True)
    while len(batches) > 1 and size(batches[-1]) < BATCH / 4:  # not worth a reader of its own
        small = batches.pop()
        batches[-1] += small
        batches.sort(key=size, reverse=True)
    print(f"WORK {work}\n{a.date}: {len(manifest)} sessions, readers needed: {len(batches)}")
    if ready:
        print(f"Already noted, record in place: {', '.join(sorted(ready))}")
    for i, b in enumerate(batches, 1):
        print(f"\nReader {i} ({sum(m['size'] for m in b) // 1000}k characters)")
        for m in sorted(b, key=lambda m: m["key"]):
            print(f"  {m['key']}.md  {m['first'][11:]}-{m['last'][11:]}  {os.path.basename(m['projects'][0]) or '-'}  "
                  f"{S.cut(m['title'], 70)}")
    if scripted:
        print(f"\nLeft out, one long brief an agent seems to have typed (--include ID to read one): {len(scripted)}")
        for s in scripted:
            print(f"  {s['id'][:8]}  {S.place(s)}  {S.cut(s['events'][0]['text'], 60)}")
    for u in unread:
        print("NOT READ", u)
    names = names_used(a.notes) if a.notes else []
    if names:
        print("\nNames used before:", ", ".join(names))
    return 0


def check_note(n, m, places):
    """What is wrong with one note, or nothing."""
    if not isinstance(n, dict):
        return "is not an object"
    if n.get("kind") not in KINDS:
        return f"kind must be one of {', '.join(KINDS)}"
    if n.get("from") not in SPOKE:
        return "from must be user, agent or reader"
    for field in ("about", "note", "quote"):
        if not isinstance(n.get(field), str) or not n[field].strip():
            return f"has no {field}"
    if len(n["note"]) > 300:
        return "note is longer than 300 characters; one line"
    who, quote = SPOKE[n["from"]], flat(n["quote"])
    said = [flat(text) for speaker, text in m["said"] if not who or speaker in who]
    if not any(quote == text or len(quote) >= 8 and quote in text for text in said):
        if len(quote) < 8 and any(quote in text for text in said):
            return f'the quote is too short to recognise, and not a whole message: "{n["quote"]}"'
        elsewhere = who and any(quote in flat(text) for _, text in m["said"])
        return (f"the quote was not said by the {n['from']}" if elsewhere else "the quote is not in this day's part")\
            + f': "{S.cut(n["quote"], 80)}"'
    if n.get("proof"):
        if n["kind"] != "result":
            return "proof belongs to a result"
        if not proven(str(n["proof"]).strip(), m, places):
            return f"proof is not a commit in one of the day's projects, a link from this session, or a file that exists: {n['proof']}"
    return None


def proven(proof, m, places):
    """Something the user can open: that it is there, not that it does what the note says."""
    if re.fullmatch(r"[0-9a-f]{7,40}", proof):
        return any(c.startswith(proof[:7]) for c in m["commits"]) or any(S.git(p, "cat-file", "-t", proof) == "commit" for p in places)
    if re.match(r"https?://\S+$", proof):
        said = " ".join(m["links"] + [text for _, text in m["said"]])
        return bool(re.search(re.escape(proof.rstrip("/")) + r"(?![\w-])", said))
    path = Path(proof).expanduser()
    return path.is_absolute() and path.is_file()


def check(a):
    work = Path(a.work)
    if not (work / MANIFEST).is_file():
        print(f"{work} was not made by prepare", file=sys.stderr)
        return 2
    day = json.loads((work / MANIFEST).read_text())
    wrong, done = [], []
    places = {p for m in day["sessions"] if not m["host"] for p in m["projects"] if os.path.isdir(p)}
    for m in day["sessions"]:
        path = work / "notes" / f"{m['key']}.json"
        if not path.is_file():
            wrong.append(f"{m['key']}: no record; write notes/{m['key']}.json")
            continue
        try:
            r = json.loads(path.read_text())
            assert isinstance(r, dict)
        except (ValueError, AssertionError):
            wrong.append(f"{m['key']}: not a JSON object")
            continue
        entry = {k: m[k] for k in ("id", "agent", "host", "title", "projects", "first", "last")}
        if r.get("skipped"):
            done.append({**entry, "skipped": S.clean(str(r["skipped"])), "about": "", "notes": []})
            continue
        if sealed(str(r.get("end"))) != m["end"]:
            wrong.append(f"{m['key']}: end must be the code on the extract's last line; was it read to the end?")
        if not isinstance(r.get("about"), str) or not r["about"].strip():
            wrong.append(f"{m['key']}: about must say in one line what the session was about")
        if not isinstance(r.get("notes"), list):
            wrong.append(f"{m['key']}: notes must be a list; an empty one is fine")
            continue
        notes = []
        for i, n in enumerate(r["notes"], 1):
            problem = check_note(n, m, places)
            if problem:
                wrong.append(f"{m['key']} note {i}: {problem}")
                continue
            note = {k: S.clean(n[k]) for k in ("kind", "about", "note", "from", "quote")}
            if n["kind"] == "result":
                note["proof"] = n.get("proof") or None
            notes.append(note)
        done.append({**entry, "skipped": None, "about": S.clean(str(r.get("about"))), "notes": notes})
    if wrong:
        print("To fix:\n  " + "\n  ".join(wrong))
        return 1

    skipped = [s for s in done if s["skipped"]]
    coverage = f"{len(done) - len(skipped)} of {len(done)} sessions read"
    if skipped:
        coverage += "; skipped: " + ", ".join(f"{s['id'][:8]} ({s['skipped']})" for s in skipped)
    if day["scripted"]:
        coverage += f"; {len(day['scripted'])} left out because an agent seems to have typed them"
    if day["shortened"]:
        coverage += f"; {day['shortened']} long messages were shortened"
    coverage += "; this machine" + (" and " + ", ".join(day["elsewhere"]) if day["elsewhere"] else " only")
    if day["unread"]:
        coverage += "; NOT READ: " + ", ".join(day["unread"])
    result = {"date": day["date"], "coverage": coverage, "sessions": done}
    if a.save:
        folder = Path(a.save).expanduser()
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{day['date']}.json"
        if path.is_file():  # sessions that are gone from the machine by now keep their notes
            here = {s["id"] for s in done}
            kept = [s for s in json.loads(path.read_text())["sessions"] if s["id"] not in here]
            result["sessions"] = kept + done
            if kept:
                result["coverage"] += f"; {len(kept)} more kept from an earlier run"
        path.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n")
        path.chmod(0o600)
        shutil.rmtree(work)
        print(f"Saved {path}")
    show_day(result)
    return 0


def show_day(day, kinds=(), about=""):
    print(f"\n{day['date']}: {day['coverage']}")
    for s in day["sessions"]:
        notes = [n for n in s["notes"] if (not kinds or n["kind"] in kinds) and about.lower() in n["about"].lower()]
        if (kinds or about) and not notes:
            continue
        where = ", ".join(os.path.basename(p.rstrip("/")) for p in s["projects"]) or "-"
        print(f"\n{where}  {s['first'][11:]}-{s['last'][11:]}  {s['agent']} {s['id']}\n  {s['skipped'] and 'skipped: ' + s['skipped'] or s['about']}")
        for n in notes:
            proof = "" if n["kind"] != "result" else f"  [{'proof: ' + n['proof'] if n['proof'] else 'only the session says so'}]"
            print(f"  {n['kind']} · {n['about']} · from {n['from']}: {n['note']}{proof}\n      \"{S.cut(n['quote'], 200)}\"")


def show(a):
    kinds = [k for k in a.kind.split(",") if k]
    days = list(saved(a.folder, a.since, a.until))
    for day in days:
        show_day(day, kinds, a.about)
    if not days:
        print("no saved notes there for those days")
    return 0


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="command", required=True)
    q = sub.add_parser("prepare")
    q.add_argument("--date", type=dt.date.fromisoformat, default=dt.date.today())
    q.add_argument("--notes", help="where earlier notes are saved, to reuse their names")
    q.add_argument("--work", metavar="PARENT", help="an existing folder to make WORK in (default: the system's temporary one)")
    q.add_argument("--remote", action="append", default=[], metavar="HOST")
    q.add_argument("--include", action="append", default=[], metavar="ID")
    q = sub.add_parser("check")
    q.add_argument("work")
    q.add_argument("--save", metavar="FOLDER")
    q = sub.add_parser("show")
    q.add_argument("folder")
    q.add_argument("--since", type=dt.date.fromisoformat)
    q.add_argument("--until", type=dt.date.fromisoformat)
    q.add_argument("--kind", default="")
    q.add_argument("--about", default="")
    a = p.parse_args(argv)
    return {"prepare": prepare, "check": check, "show": show}[a.command](a)


if __name__ == "__main__":
    sys.exit(main())
