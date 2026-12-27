#!/usr/bin/env python3
"""What the user worked on in one day, per project folder. Reads only, sends nothing.

  day.py [--date YYYY-MM-DD] [--folder DIR ...] [--json]

Prompts the user typed in Claude Code (~/.claude/projects; automated runs, subagents
and temporary folders are left out) and commits by the folder's own git user.
--folder adds a project that had no session that day.
"""
import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
import tempfile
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


def is_temporary(cwd):
    roots = {"/tmp", "/private/tmp", "/private/var/folders", "/var/folders",
             os.path.realpath(tempfile.gettempdir())}
    return any(cwd == r or cwd.startswith(r + "/") for r in roots)


def prompt_text(content):
    if isinstance(content, list):
        content = " ".join(b.get("text", "") for b in content
                           if isinstance(b, dict) and b.get("type") == "text")
    name = re.search(r"<command-name>(.*?)</command-name>", content, re.S)
    if name:
        rest = re.search(r"<command-args>(.*?)</command-args>", content, re.S)
        content = f"{name[1].strip()} {rest[1] if rest else ''}"
    content = re.sub(r"<system-reminder>.*?</system-reminder>", " ", content, flags=re.S)
    content = " ".join(content.split())
    return content if len(content) <= LIMIT else content[:LIMIT] + "…"


def typed_prompts(root, day):
    """(cwd, local time, text) of every prompt a person typed on that day."""
    start = dt.datetime.combine(day, dt.time()).timestamp()
    for path in root.glob("*/*.jsonl"):
        if path.stat().st_mtime < start:
            continue
        with open(path, errors="ignore") as lines:
            for line in lines:
                if '"human"' not in line:
                    continue
                try:
                    event = json.loads(line)
                    when = dt.datetime.fromisoformat(
                        event["timestamp"].replace("Z", "+00:00")).astimezone()
                    content = event["message"]["content"]
                except (ValueError, KeyError, TypeError):
                    continue
                cwd = event.get("cwd") or ""
                if (event.get("type") != "user" or (event.get("origin") or {}).get("kind") != "human"
                        or event.get("isSidechain") or event.get("isMeta")
                        or when.date() != day or not cwd or is_temporary(cwd)):
                    continue
                text = prompt_text(content)
                if text:
                    yield cwd, when, text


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

    root = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude") / "projects"
    found = {}
    for cwd, when, text in typed_prompts(root, args.date):
        found.setdefault(project_of(cwd), {})[(when, text)] = None  # a resumed session repeats lines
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
