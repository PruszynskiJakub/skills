#!/usr/bin/env python3
"""Reads the sessions a person had with AI agents. Reads only, sends nothing.

  sessions.py list                      one line per session, with counts
  sessions.py show ID [--full]          one session in order
  sessions.py prompts [--context]       every prompt a person typed (--context: what the agent said just before)
  sessions.py find REGEX [--kind K,K]   where something was said or done
  sessions.py count KIND [--by project|agent|day|session]

Kinds: user, agent, tool, skill, failed (a tool error), refused (a person, rule or hook said no),
interrupted (a person stopped the agent). A skill typed as a command is /name; one the agent loaded is name.

Which sessions: --date DAY, or --since DAY [--until DAY]; default the last 7 days. A session counts when
something happened in it in that time, whenever it started, and only that part is read. Only sessions where
a person typed something are read; --automated adds the runs nobody typed in. Subagents are left out.

Read here: Claude Code (~/.claude), Codex (~/.codex), Hermes (~/.hermes).
--remote HOST also reads them on a machine you reach with ssh (repeatable; needs python3 there).
"""
import argparse
import collections
import concurrent.futures
import datetime as dt
import glob
import json
import os
import re
import shlex
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

KEEP = 4000  # characters kept of each event
KINDS = ("user", "agent", "tool", "skill", "failed", "refused", "interrupted")
SECRET = re.compile(
    r"sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|xox[a-z]-[\w-]{10,}|AKIA[A-Z0-9]{16}"
    r"|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*|-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)"
    r"|(?<=[?&]code=)[\w%.~-]{12,}"
    r"|(?i:(?<=bearer )[\w.~+/-]{16,}=*)"
    r"|(?i:(?:password|passwd|secret|token|api[_-]?key)[\"']?\s*[=:]\s*[\"']?)(?![$<{])[^\s\"',;]{8,}", re.S)
REFUSED = re.compile(r"\s*(?:The user doesn't want to proceed|Permission (?:to use|for this)|Claude requested permissions?"
                     r"|\w+:\S+ hook error|(?:User|Command|Tool) (?:denied|rejected)|.{0,80}denied by the user)", re.I)


def clean(text):
    text = re.sub(r"<system-reminder>.*?</system-reminder>", " ", text or "", flags=re.S)
    text = SECRET.sub("[secret]", text)
    text = " ".join(text.split())
    return text if len(text) <= KEEP else text[:KEEP // 2] + " […] " + text[-KEEP // 2:]


def words(content):
    if isinstance(content, str):
        return content
    return " ".join(b.get("text", "") for b in content or []
                    if isinstance(b, dict) and b.get("type") in ("text", "input_text", "output_text"))


def epoch(stamp):
    return dt.datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp()


def is_temporary(folder):
    roots = {"/tmp", "/private/tmp", "/var/folders", "/private/var/folders", os.path.realpath(tempfile.gettempdir())}
    return any(folder == r or folder.startswith(r + "/") for r in roots)


def session(agent, key, start=None, title=None, folder=""):
    return {"agent": agent, "id": key, "host": None, "title": title, "folder": folder, "start": start,
            "links": [], "events": []}


def lines(path, marks):
    """The events of a file, skipping lines that hold none of the marks without parsing them."""
    with open(path, errors="ignore") as f:
        for line in f:
            if not any(m in line for m in marks):
                continue
            try:
                event = json.loads(line)
            except ValueError:
                continue
            if isinstance(event, dict):
                yield event


def place_of(variable, usual):
    """SESSIONS_HOME stands in for the home folder, whatever the agents' own variables say."""
    return usual if os.environ.get("SESSIONS_HOME") else Path(os.environ.get(variable) or usual)


# Claude Code

CLAUDE_MARKS = ('"type":"user"', '"type":"assistant"', '-title"', '"pr-link"', '"queued_command"',
                '"type": "user"', '"type": "assistant"')
# Commands that only manage the app. Any other command a person ran is a request, though the log doesn't mark it as typed.
CLAUDE_HOUSEKEEPING = set("clear compact config context copy cost effort exit export fast fork help hooks ide login logout "
                          "mcp memory model permissions plugin quit reload-plugins reload-skills rename resume rewind "
                          "sandbox status statusline tasks theme usage vim".split())
# Claude Code names a project's folder after its path, with every other character as a dash.
CLAUDE_TEMPORARY = ("-private-tmp", "-private-var-folders", "-var-folders", "-tmp")


def claude(home, since, until, automated, only=""):
    root = place_of("CLAUDE_CONFIG_DIR", home / ".claude") / "projects"
    seen = set()  # a resumed or forked session repeats the lines of the one it came from
    paths = [p for p in root.glob(f"*/{glob.escape(only)}*.jsonl") if p.stat().st_mtime >= since
             and (automated or not p.parent.name.startswith(CLAUDE_TEMPORARY))]
    for path in sorted(paths, key=lambda p: p.stat().st_mtime):
        s = session("claude", path.stem)
        for o in lines(path, CLAUDE_MARKS):
            kind = o.get("type")
            if kind in ("custom-title", "ai-title"):
                s["title"] = o.get("customTitle") or o.get("aiTitle") or s["title"]
            if kind == "pr-link" and o.get("prUrl") and o["prUrl"] not in s["links"]:
                if since <= epoch(o.get("timestamp") or "1970-01-01T00:00:00Z") < until:
                    s["links"].append(o["prUrl"])
            if kind == "attachment":  # typed while the agent was working
                sent = o.get("attachment") or {}
                if sent.get("type") != "queued_command" or (sent.get("origin") or {}).get("kind") != "human":
                    continue
                kind, o = "user", {**o, "isMeta": False, "origin": sent["origin"], "uuid": sent.get("source_uuid") or o.get("uuid"),
                                   "message": {"content": sent.get("prompt")}}
            if kind not in ("user", "assistant") or o.get("isSidechain") or o.get("isMeta") or not o.get("timestamp"):
                continue
            at = epoch(o["timestamp"])
            s["start"] = min(s["start"] or at, at)
            s["folder"] = s["folder"] or o.get("cwd") or ""
            if not since <= at < until or o.get("uuid") in seen:
                continue
            seen.add(o.get("uuid"))
            content = (o.get("message") or {}).get("content")
            s["events"] += [{"at": at, "folder": o.get("cwd") or "", **e} for e in claude_events(kind, o, content)]
        yield s


def claude_events(kind, o, content):
    blocks = [b for b in content if isinstance(b, dict)] if isinstance(content, list) else []
    if kind == "assistant":
        for b in blocks:
            if b.get("type") == "text" and b["text"].strip():
                yield {"kind": "agent", "text": b["text"]}
            elif b.get("type") == "tool_use":
                given = b.get("input") or {}
                if b.get("name") == "Skill":
                    yield {"kind": "skill", "name": given.get("skill") or "?", "text": given.get("args") or ""}
                else:
                    yield {"kind": "tool", "name": b.get("name"), "text": given.get("command")
                           or given.get("file_path") or json.dumps(given, ensure_ascii=False)}
        return
    for b in blocks:
        if b.get("type") == "tool_result" and b.get("is_error"):
            text = words(b.get("content"))
            yield {"kind": "refused" if REFUSED.match(text) else "failed", "text": text}
    result = o.get("toolUseResult")
    if isinstance(result, dict) and isinstance(result.get("answers"), dict):  # picked from a question menu
        for question, answer in result["answers"].items():
            yield {"kind": "agent", "text": question}
            yield {"kind": "user", "text": ", ".join(answer) if isinstance(answer, list) else str(answer)}
    text = words(content)
    ran = re.match(r"\s*<command-name>/?([^<]*)</command-name>", text) if o.get("entrypoint") == "cli" else None
    if text.startswith("[Request interrupted by user"):
        yield {"kind": "interrupted", "text": text}
    elif (o.get("origin") or {}).get("kind") == "human" or ran and ran[1].strip() not in CLAUDE_HOUSEKEEPING:
        name = re.search(r"<command-name>/?(.*?)</command-name>", text, re.S)
        if name:
            rest = re.search(r"<command-args>(.*?)</command-args>", text, re.S)
            rest = rest[1].strip() if rest else ""
            yield {"kind": "skill", "name": "/" + name[1].strip(), "text": rest}
            text = f"/{name[1].strip()} {rest}"
        if text.strip():
            yield {"kind": "user", "text": text}


# Codex

def codex(home, since, until, automated, only=""):
    root = place_of("CODEX_HOME", home / ".codex") / "sessions"
    for path in sorted(p for p in root.glob("**/*.jsonl") if only in p.name and p.stat().st_mtime >= since):
        s = session("codex", path.stem[-36:])
        for o in lines(path, ("",)):
            p = o.get("payload") or {}
            if not o.get("timestamp"):
                continue
            at = epoch(o["timestamp"])
            if o.get("type") == "session_meta":
                if isinstance(p.get("source"), dict) and "subagent" in p["source"]:
                    break
                s["folder"], s["start"] = p.get("cwd") or "", s["start"] or at
            if not since <= at < until:
                continue
            kind, event = p.get("type"), None
            if o.get("type") == "event_msg" and kind == "user_message":
                event = {"kind": "user", "text": p.get("message")}
            elif o.get("type") == "event_msg" and kind == "agent_message":
                event = {"kind": "agent", "text": p.get("message")}
            elif o.get("type") == "event_msg" and kind == "turn_aborted":
                event = {"kind": "interrupted", "text": p.get("reason") or ""}
            elif kind == "exec_command_end" and p.get("exit_code"):
                event = {"kind": "failed", "text": f'exit {p["exit_code"]}: {p.get("aggregated_output") or ""}'}
            elif kind in ("function_call", "custom_tool_call"):
                event = {"kind": "tool", "name": p.get("name"), "text": p.get("arguments") or p.get("input")}
            if event and (event["text"] or event["kind"] != "user"):
                s["events"].append({"at": at, **event})
        yield s


# Hermes

HERMES_AUTOMATED = {"cron", "oneshot", "subagent"}
HERMES_SKILL = re.compile(r'^\[IMPORTANT: The user has invoked the "([^"]+)" skill')


def hermes(home, since, until, automated, only=""):
    root = place_of("HERMES_HOME", home / ".hermes")
    for path in [root / "state.db", *sorted(root.glob("profiles/*/state.db"))]:
        if not path.exists():
            continue
        db = sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True)
        db.row_factory = sqlite3.Row
        found = {}
        for row in db.execute(
                "select m.*, s.source, s.title as s_title, s.cwd as s_cwd, s.started_at from messages m "
                "join sessions s on s.id = m.session_id where m.timestamp >= ? and m.timestamp < ? "
                "and substr(s.id, 1, ?) = ? order by m.timestamp, m.id", (since, until, len(only), only)):
            m = dict(row)
            s = found.get(m["session_id"])
            if not s:
                s = found[m["session_id"]] = session("hermes", m["session_id"], m["started_at"], m["s_title"],
                                                     m["s_cwd"] or "")
                s["automated"] = m["source"] in HERMES_AUTOMATED
                s["said"] = set()
            for event in hermes_events(m, s["said"]):
                s["events"].append({"at": m["timestamp"], **event})
        db.close()
        for s in found.values():
            del s["said"]
            yield s


def hermes_events(m, said):
    text = m["content"] or ""
    if m["role"] == "assistant":
        if text.strip():
            yield {"kind": "agent", "text": text}
        try:
            calls = json.loads(m.get("tool_calls") or "[]")
        except ValueError:
            calls = []
        for c in calls or []:
            f = c.get("function") or {}
            try:
                given = json.loads(f.get("arguments") or "{}")
            except ValueError:
                given = {}
            if f.get("name") == "skill_view" and isinstance(given, dict) and not given.get("file_path"):
                yield {"kind": "skill", "name": given.get("name") or "?", "text": ""}
            else:
                yield {"kind": "tool", "name": f.get("name"), "text": f.get("arguments") or ""}
    elif m["role"] == "tool":
        try:
            result = json.loads(text)
        except ValueError:
            return
        if isinstance(result, dict) and (result.get("error") or result.get("exit_code")):
            why = str(result.get("error") or result.get("output") or "")
            yield {"kind": "refused" if REFUSED.match(why) or "approval" in why.lower() else "failed", "text": why}
    elif m["role"] == "user" and not m.get("_compressed_summary"):
        invoked = HERMES_SKILL.match(text)
        if invoked:
            # The skill's whole text follows; what the person added comes after a fixed phrase.
            rest = re.search(r"The user has provided the following instruction[^:]*:\s*(.*)", text, re.S)
            rest = rest[1].split("\n\n[")[0] if rest else ""
            yield {"kind": "skill", "name": "/" + invoked[1], "text": rest}
            text = f"/{invoked[1]} {rest}"
        elif m.get("display_kind") == "steer":
            text = re.sub(r"^\[[^\]]*\]\s*|\s*\[/OUT-OF-BAND USER MESSAGE\]\s*$", "", text)
        elif m.get("display_kind") or re.match(r"\[[A-Z]?[^\]\n]{0,40}(?:IMPORTANT|Cron|CONTEXT COMPACTION|ASYNC "
                                               r"DELEGATION|STILL IN PROGRESS|System:|Session was)", text):
            return
        key = " ".join(text.split())
        if key and key not in said:  # after a compaction the same message is stored again
            said.add(key)
            yield {"kind": "user", "text": text}


# Whose words, whose work

BRIEF = re.compile(r"\s*(?:<pasted_content[^>]*>\s*)?(?:#+ (?:Role|Task|Project rules)\b|You are (?:the|a|an|in a)\b)")


def looks_scripted(s):
    """An agent that starts another one by typing into its window is logged as a person. One long brief and nothing after it."""
    typed = [e["text"] for e in s["events"] if e["kind"] == "user"]
    return len(typed) == 1 and len(typed[0]) > 300 and bool(BRIEF.match(typed[0]))


def git(folder, *args):
    run = subprocess.run(["git", "-C", str(folder), *args], capture_output=True, text=True)
    return run.stdout.strip() if run.returncode == 0 else ""


def project_of(folder):
    """The main checkout, so worktrees and subfolders count as one project."""
    if not os.path.isdir(folder):
        return re.sub(r"/\.claude/worktrees/.*", "", folder)
    common = git(folder, "rev-parse", "--path-format=absolute", "--git-common-dir")
    if common.endswith("/.git"):
        return common[:-len("/.git")]
    return git(folder, "rev-parse", "--show-toplevel") or folder


def commits(folder, day):
    """What the folder's own git user committed that day."""
    email = os.path.isdir(folder) and git(folder, "config", "user.email")
    if not email:
        return []
    return git(folder, "log", "--all", "--no-merges", "--fixed-strings", f"--author={email}", f"--since={day}T00:00:00",
               f"--until={day}T23:59:59", "--format=%h %s").splitlines()


# Choosing and showing

def collect(since, until, automated, home=None, only=""):
    home = home or Path(os.environ.get("SESSIONS_HOME") or Path.home())
    out, unread = [], []
    for name, read in (("claude", claude), ("codex", codex), ("hermes", hermes)):
        try:
            out += list(read(home, since, until, automated, only))
        except (OSError, sqlite3.Error) as e:
            unread.append(f"{name}: {e}")
    kept = []
    for s in out:
        typed = any(e["kind"] == "user" for e in s["events"])
        s["automated"] = s.get("automated") or not typed or is_temporary(s["folder"])
        if not s["events"] or (s["automated"] and not automated):
            continue
        for e in s["events"]:
            e["text"] = clean(e.get("text"))
        s["title"] = clean(s["title"]) or None
        s["events"].sort(key=lambda e: e["at"])
        kept.append(s)
    return kept, unread


def remote(host, since, until, automated, only=""):
    """Runs this file on the other machine; nothing is left there."""
    if host.startswith("-"):
        return [], [f"{host}: not a host name"]
    command = f"python3 - _collect {since} {until} {shlex.quote(only)}" + (" --automated" if automated else "")
    try:
        run = subprocess.run(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", host, command],
                             input=Path(__file__).read_text(), capture_output=True, text=True, timeout=300)
        if run.returncode:
            return [], [f"{host}: {run.stderr.strip()[-300:] or 'ssh failed'}"]
        found = json.loads(run.stdout)
    except (OSError, subprocess.TimeoutExpired, ValueError) as e:
        return [], [f"{host}: {e}"]
    for s in found["sessions"]:
        s["host"] = host
    return found["sessions"], [f"{host} {u}" for u in found["unread"]]


def clock(at, form="%Y-%m-%d %H:%M"):
    return dt.datetime.fromtimestamp(at).strftime(form)


def cut(text, limit):
    return text if len(text) <= limit else text[:limit] + "…"


def place(s):
    folder = re.sub(r"/\.claude/worktrees/.*", "", s["folder"])
    return os.path.basename(folder.rstrip("/")) or "-"


def head(s):
    n = collections.Counter(e["kind"] for e in s["events"])
    first, last = s["events"][0]["at"], s["events"][-1]["at"]
    older = f' (started {clock(s["start"], "%Y-%m-%d")})' if s["start"] and clock(s["start"], "%F") != clock(first, "%F") else ""
    title = s["title"] or next((cut(e["text"], 70) for e in s["events"] if e["kind"] == "user"), "no prompt")
    counts = ", ".join(f"{n[k]} {k}" for k in ("user", "failed", "refused", "interrupted") if n[k])
    where = s["agent"] + (f'@{s["host"]}' if s["host"] else "")
    return f'{s["id"]}  {clock(first)} - {clock(last)}{older}  {where}  {place(s)}  "{title}"  {counts}'


def day_start(day):
    return dt.datetime.combine(day, dt.time()).timestamp()


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("command", choices=["list", "show", "prompts", "find", "count", "_collect"], metavar="COMMAND")
    p.add_argument("what", nargs="*")
    p.add_argument("--date", type=dt.date.fromisoformat)
    p.add_argument("--since", type=dt.date.fromisoformat)
    p.add_argument("--until", type=dt.date.fromisoformat, help="this day is included")
    p.add_argument("--project", help="part of the folder's path")
    p.add_argument("--agent", choices=["claude", "codex", "hermes"])
    p.add_argument("--remote", action="append", default=[], metavar="HOST")
    p.add_argument("--automated", action="store_true")
    p.add_argument("--kind", default="")
    p.add_argument("--by", choices=["project", "agent", "day", "session"])
    p.add_argument("--context", action="store_true")
    p.add_argument("--full", action="store_true")
    p.add_argument("--json", action="store_true")
    a = p.parse_args(argv)

    if a.command == "_collect":
        sessions, unread = collect(float(a.what[0]), float(a.what[1]), a.automated, only=a.what[2] if len(a.what) > 2 else "")
        json.dump({"sessions": sessions, "unread": unread}, sys.stdout)
        return 0

    needs = {"show": "a session id", "find": "a pattern", "count": "a kind"}.get(a.command)
    if needs and len(a.what) != 1:
        p.error(f"{a.command} needs {needs}")
    kinds = [k for k in a.kind.split(",") if k]
    if a.command == "count":
        kinds = [a.what[0]]
    if any(k not in KINDS for k in kinds):
        p.error("kinds are " + ", ".join(KINDS))
    try:
        pattern = re.compile(a.what[0], re.I) if a.command == "find" else None
    except re.error as e:
        p.error(f"bad pattern: {e}")

    today = dt.date.today()
    first = a.date or a.since or (dt.date(2000, 1, 1) if a.command == "show" else today - dt.timedelta(days=6))
    last = a.date or a.until or today
    since, until = day_start(first), day_start(last + dt.timedelta(days=1))
    only = a.what[0] if a.command == "show" else ""
    everything = a.automated or a.command == "show"
    with concurrent.futures.ThreadPoolExecutor(len(a.remote) + 1) as pool:
        elsewhere = [pool.submit(remote, host, since, until, everything, only) for host in a.remote]
        sessions, unread = collect(since, until, everything, only=only)
        for found in elsewhere:
            sessions, unread = sessions + found.result()[0], unread + found.result()[1]
    sessions = [s for s in sessions if (not a.project or a.project.lower() in s["folder"].lower())
                and (not a.agent or s["agent"] == a.agent)]
    sessions.sort(key=lambda s: s["events"][0]["at"])
    for u in unread:
        print(f"NOT READ {u}", file=sys.stderr)

    if a.command == "show":
        sessions = [s for s in sessions if s["id"].startswith(a.what[0])]
        if len(sessions) != 1:
            print(f"{len(sessions)} sessions match {a.what[0]}", file=sys.stderr)
            return 2
    if a.json:
        json.dump({"since": str(first), "until": str(last), "unread": unread, "sessions": sessions},
                  sys.stdout, ensure_ascii=False, indent=1)
        print()
        return 0

    if a.command != "show":
        where = collections.Counter(s["agent"] + (f'@{s["host"]}' if s["host"] else "") for s in sessions)
        print(f"{first} to {last}: {len(sessions)} sessions (" + ", ".join(f"{n} {w}" for w, n in where.items()) + ")")

    if a.command == "list":
        for s in sessions:
            print(head(s))
    elif a.command == "show":
        s = sessions[0]
        print(head(s))
        for link in s["links"]:
            print("  link", link)
        limit = KEEP * 2 if a.full else 600
        for i, e in enumerate(s["events"]):
            following = s["events"][i + 1]["kind"] if i + 1 < len(s["events"]) else "user"
            if not a.full and (e["kind"] == "tool" or e["kind"] == "agent" and following not in ("user", "interrupted")):
                continue  # keep what the agent said last before the person spoke
            name = f' {e["name"]}' if e.get("name") else ""
            print(f'{clock(e["at"])} {e["kind"].upper()}{name}: {cut(e["text"], limit)}')
    elif a.command == "prompts":
        for s in sessions:
            print("\n" + head(s))
            before = ""
            for e in s["events"]:
                if e["kind"] == "agent":
                    before = e["text"]
                elif e["kind"] == "interrupted":
                    print(f'  {clock(e["at"], "%d %b %H:%M")} STOPPED the agent')
                elif e["kind"] == "user":
                    if a.context and before:
                        print(f"      agent: …{before[-300:]}")
                    print(f'  {clock(e["at"], "%d %b %H:%M")} {cut(e["text"], KEEP if a.full else 300)}')
                    before = ""
    elif a.command == "find":
        hits = 0
        for s in sessions:
            for e in s["events"]:
                if kinds and e["kind"] not in kinds:
                    continue
                m = pattern.search(f'{e.get("name") or ""} {e["text"]}')
                if m:
                    hits += 1
                    text = f'{e.get("name") or ""} {e["text"]}'.strip()
                    at = max(0, m.start() - 120)
                    print(f'{s["id"][:18]}  {clock(e["at"])}  {place(s)}  {e["kind"]}: {cut(text[at:], 320)}')
        print(f"{hits} hits")
    elif a.command == "count":
        table, where = collections.Counter(), collections.defaultdict(set)
        for s in sessions:
            for e in s["events"]:
                if e["kind"] != kinds[0]:
                    continue
                what = e.get("name") or (cut(re.sub(r"\d+|/\S+", "#", e["text"]), 90) if kinds[0] != "user" else "prompts")
                group = {"project": place(s), "agent": s["agent"], "day": clock(e["at"], "%F"), "session": s["id"][:18],
                         None: ""}[a.by]
                table[(group, what)] += 1
                where[(group, what)].add(s["id"])
        for (group, what), n in table.most_common(None if a.full else 40):
            print(f'{n:5}  in {len(where[(group, what)])} sessions  {group + "  " if group else ""}{what}')
        if len(table) > 40 and not a.full:
            print(f"{len(table) - 40} more; --full shows all")
    return 0


if __name__ == "__main__":
    sys.exit(main())
