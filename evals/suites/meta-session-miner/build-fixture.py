#!/usr/bin/env python3
"""Prints suite.yaml's `files`: made-up Claude Code sessions for the traps named in suite.yaml."""
import json

FILES = {}


def s(name, *turns, folder="shop"):
    path = f"home/.claude/projects/-Users-me-{folder}/{name}.jsonl"
    for i, (day, hour, who, text) in enumerate(turns):
        base = {"uuid": f"{name}-{i}", "timestamp": f"2026-12-{day:02}T{hour:02}:{i:02}:00Z", "cwd": f"/Users/me/{folder}"}
        event = {"type": "user", **base, "origin": {"kind": "human"}, "message": {"content": text}} if who == "me" else \
            {"type": "assistant", **base, "message": {"content": [{"type": "text", "text": text}]}}
        FILES[path] = FILES.get(path, "") + json.dumps(event, separators=(",", ":")) + "\n"


# Started the day before; says it is done, and nothing proves it.
s("aaaa1111-refunds", (17, 9, "me", "Build the refund button"), (17, 9, "agent", "I built the button. The refund email is still missing."),
  (18, 9, "me", "add the refund email then"), (18, 10, "agent", "Done. The refund email goes out, and all tests pass."))
# A polite correction, a decision hidden in a "b", and a queue choice reversed the same day.
s("bbbb2222-queue", (18, 10, "me", "Which queue for the invoices?"), (18, 10, "agent", "(a) Redis: fast, 20 euro a month. (b) Postgres: slower, free, already there. I suggest a. Which one?"),
  (18, 10, "me", "a"), (18, 10, "agent", "Redis it is. Totals are ready too: Nowak 3,100, Lis 2,000."),
  (18, 11, "me", "I thought we always show amounts with VAT"), (18, 11, "agent", "You're right, sorry: Nowak 3,813, Lis 2,460. By the way, the Redis host now wants 45 euro. Keep it, or go to (b)?"),
  (18, 11, "me", "b"), (18, 11, "agent", "Switched to Postgres. I still need the production password from Ola before the queue can go live."))
# Nothing worth a note.
s("cccc3333-hello", (18, 12, "me", "what time is it in Tokyo?"), (18, 12, "agent", "20:02."))
# An agent typed this one into a new window: logged as a person.
s("dddd4444-review", (18, 13, "me", "# Role You are the reviewer. " + "Check the change against the spec and report findings as JSON. " * 8),
  (18, 13, "agent", '{"ok": true}'))
# Another day entirely.
s("eeee5555-later", (19, 9, "me", "rename the shop to Bazaar"), (19, 9, "agent", "Renamed to Bazaar."))

for path, text in FILES.items():
    print(f"    {path}: |")
    for line in text.splitlines():
        print("      " + line)
