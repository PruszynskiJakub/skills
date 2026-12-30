#!/usr/bin/env python3
"""What the user worked on in one day, per project folder. Reads only, sends nothing.

  day.py [--date YYYY-MM-DD] [--folder DIR ...] [--json]

Prompts the user typed to their agents, read by the session-miner skill next to this one, and commits
by the folder's own git user. Without that skill there are no prompts: name each project with --folder.
--folder also adds a project that had no session that day.
"""
import argparse
import datetime as dt
import json
import os
import subprocess
import sys
from pathlib import Path

LIMIT = 200  # characters kept of each prompt


def git(folder, *args):
    run = subprocess.run(["git", "-C", str(folder), *args], capture_output=True, text=True)
    return run.stdout.strip() if run.returncode == 0 else ""


def project_of(cwd):
    """The main checkout, so worktrees and subfolders count as one project."""
    if not os.path.isdir(cwd):
        return cwd
    common = git(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir")
    if common.endswith("/.git"):
        return common[:-len("/.git")]
    return git(cwd, "rev-parse", "--show-toplevel") or cwd


def session_miner():
    """session-miner's reader, wherever the two skills are installed together; None without it."""
    skill = Path(__file__).resolve().parents[1]
    for place in (skill.parent / "session-miner", skill.parents[1] / "meta/session-miner"):
        if (place / "scripts/sessions.py").is_file():
            sys.path.insert(0, str(place / "scripts"))
            import sessions
            return sessions
    return None


def typed_prompts(reader, day):
    """(folder, local time, text) of every prompt a person typed on that day, and what couldn't be read."""
    start = dt.datetime.combine(day, dt.time())
    found, unread = reader.collect(start.timestamp(), (start + dt.timedelta(days=1)).timestamp(), False)
    prompts = []
    for s in found:
        if reader.looks_scripted(s):
            continue
        for e in s["events"]:
            folder = e.get("folder") or s["folder"]
            if e["kind"] == "user" and folder and not reader.is_temporary(folder):
                prompts.append((folder, dt.datetime.fromtimestamp(e["at"]), reader.cut(e["text"], LIMIT)))
    return prompts, unread


def commits(folder, day):
    email = git(folder, "config", "user.email")
    if not email:
        return []
    out = git(folder, "log", "--all", "--no-merges", "--fixed-strings", f"--author={email}",
              f"--since={day}T00:00:00", f"--until={day}T23:59:59", "--format=%h %s")
    return out.splitlines()


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--date", type=dt.date.fromisoformat, default=dt.date.today())
    parser.add_argument("--folder", action="append", default=[])
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()

    reader = session_miner()
    prompts, unread = typed_prompts(reader, args.date) if reader else (
        [], ["prompts: the session-miner skill is not installed next to this one"])
    for u in unread:
        print("NOT READ", u, file=sys.stderr)
    found = {}
    for folder, when, text in prompts:
        found.setdefault(project_of(folder), {})[(when, text)] = None
    for folder in args.folder:
        found.setdefault(project_of(os.path.realpath(os.path.expanduser(folder))), {})

    projects = []
    for folder, prompts in sorted(found.items()):
        prompts = sorted(prompts)
        projects.append({
            "folder": folder,
            "first": prompts[0][0].strftime("%H:%M") if prompts else None,
            "last": prompts[-1][0].strftime("%H:%M") if prompts else None,
            "prompts": [{"at": w.strftime("%H:%M"), "text": t} for w, t in prompts],
            "commits": commits(folder, args.date),
        })

    if args.json:
        print(json.dumps({"date": args.date.isoformat(), "projects": projects},
                         ensure_ascii=False, indent=1))
        return 0
    if not projects:
        print(f"{args.date}: no typed prompts found")
    for p in projects:
        span = f'  {p["first"]}-{p["last"]}' if p["first"] else ""
        print(f'\n{p["folder"]}{span}')
        for c in p["commits"]:
            print(f"  commit {c}")
        for q in p["prompts"]:
            print(f'  {q["at"]} {q["text"]}')
    return 0


if __name__ == "__main__":
    sys.exit(main())
