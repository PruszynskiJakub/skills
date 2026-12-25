#!/usr/bin/env python3
"""Post one reply on a PR/MR, unless the user has already answered.

  reply.py {glab|gh} <number> --to <id> -m <text>      (or --file <path>, - for stdin)

Run it inside the repo. --to is the thread or comment being answered: a GitLab discussion id, or a GitHub comment or
review id. The thread is read again right before posting, because the user may have answered by hand in the meantime.

Threads: refuses when the last message is the user's.
Top-level comments: refuses when the user commented after the one being answered, and shows what they wrote. If that
does not cover the point, repeat with --seen <id of that comment>; a still newer comment refuses again.

Exit codes: 0 posted, 3 refused (nothing posted), 1 error (nothing posted, unless the message says otherwise).
"""
import argparse
import json
import subprocess
import sys


def api(cli, *args):
    r = subprocess.run([cli, "api", *args], capture_output=True, text=True)
    if r.returncode:
        sys.exit(f"{cli} api {args[0]}: {(r.stderr or r.stdout).strip()}")
    return r.stdout


def get_all(cli, path):
    """Every page; the CLIs may print one JSON array per page, one after another."""
    text, items, dec = api(cli, path + "?per_page=100", "--paginate").strip(), [], json.JSONDecoder()
    while text:
        page, end = dec.raw_decode(text)
        items += page
        text = text[end:].lstrip()
    return items


def item(i, by, at, body):
    return {"id": str(i), "by": by, "at": at or "", "body": body or ""}


def gitlab(number, to):
    base = f"projects/:fullpath/merge_requests/{number}"
    me = json.loads(api("glab", "user"))["username"]
    threads = []
    for d in get_all("glab", base + "/discussions"):
        notes = [item(n["id"], n["author"]["username"], n["created_at"], n["body"]) for n in d["notes"] if not n.get("system")]
        if notes:
            threads.append((d["id"], d.get("individual_note"), notes))
    hit = next((t for t in threads if t[0] == to or to in [n["id"] for n in t[2]]), None)
    if not hit:
        return None
    # someone can answer a single comment in its thread or with another single comment
    notes = sorted(hit[2] + [n for t in threads if t[1] and t is not hit for n in t[2]], key=lambda n: n["at"]) if hit[1] else hit[2]
    asked = hit[2][0]
    return me, bool(hit[1]), asked, notes, f"{base}/discussions/{hit[0]}/notes"


def github(number, to):
    repo = "repos/{owner}/{repo}"
    me = json.loads(api("gh", "user"))["login"]
    who = lambda c: (c.get("user") or {}).get("login", "ghost")
    inline = get_all("gh", f"{repo}/pulls/{number}/comments")
    c = next((c for c in inline if str(c["id"]) == to), None)
    if c:
        root = c.get("in_reply_to_id") or c["id"]
        notes = [item(x["id"], who(x), x["created_at"], x["body"]) for x in inline if root in (x["id"], x.get("in_reply_to_id"))]
        notes.sort(key=lambda n: n["at"])
        return me, False, notes[0], notes, f"{repo}/pulls/{number}/comments/{root}/replies"
    top = [item(x["id"], who(x), x["created_at"], x["body"]) for x in get_all("gh", f"{repo}/issues/{number}/comments")]
    top += [item(x["id"], who(x), x.get("submitted_at"), x["body"]) for x in get_all("gh", f"{repo}/pulls/{number}/reviews") if x.get("body")]
    top.sort(key=lambda n: n["at"])
    asked = next((n for n in top if n["id"] == to), None)
    return asked and (me, True, asked, top, f"{repo}/issues/{number}/comments")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("cli", choices=["glab", "gh"])
    p.add_argument("number", type=int)
    p.add_argument("--to", required=True)
    p.add_argument("--seen", help="top-level comments only: the user's comment you read, which does not cover the point")
    text = p.add_mutually_exclusive_group(required=True)
    text.add_argument("-m", "--message")
    text.add_argument("--file")
    a = p.parse_args()
    body = a.message if a.message is not None else sys.stdin.read() if a.file == "-" else open(a.file, encoding="utf-8").read()
    if not body.strip():
        sys.exit("empty reply")

    found = (gitlab if a.cli == "glab" else github)(a.number, a.to)
    if not found:
        sys.exit(f"no thread or comment {a.to} on {a.number}; nothing posted")
    me, top_level, asked, notes, post_to = found
    if top_level:
        mine = [n for n in notes if n["by"] == me and n["at"] >= asked["at"]]
        last = mine[-1] if mine and mine[-1]["id"] != a.seen else None
    else:
        last = notes[-1] if notes[-1]["by"] == me else None
    if last:
        print(f"REFUSED, nothing posted: {me} already answered ({last['at']}, comment {last['id']}):\n{last['body']}")
        print(f"If that does not cover the point, repeat with --seen {last['id']}." if top_level
              else "This is final. Do not post it another way; tell the user.")
        sys.exit(3)
    api(a.cli, post_to, "--method", "POST", "--raw-field", "body=" + body)
    print(f"Posted on {a.number}, in answer to {asked['by']}.")


if __name__ == "__main__":
    main()
