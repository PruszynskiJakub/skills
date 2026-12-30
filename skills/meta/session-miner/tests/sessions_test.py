"""python3 -m unittest discover -s skills/meta/session-miner/tests -p sessions_test.py"""
import contextlib
import datetime as dt
import io
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import sessions as S  # noqa: E402

MON, TUE = dt.date(2026, 12, 7), dt.date(2026, 12, 8)


def at(day, hour, minute=0):
    return dt.datetime.combine(day, dt.time(hour, minute)).timestamp()


def iso(stamp):
    return dt.datetime.fromtimestamp(stamp, dt.timezone.utc).isoformat().replace("+00:00", "Z")


class Sessions(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)
        env = {k: v for k, v in os.environ.items() if k not in ("CLAUDE_CONFIG_DIR", "CODEX_HOME", "HERMES_HOME")}
        for p in (mock.patch.dict(os.environ, {**env, "HOME": str(self.home)}, clear=True),
                  mock.patch.object(S, "is_temporary", lambda f: f.startswith("/tmp"))):
            p.start()
            self.addCleanup(p.stop)

    def claude(self, name, *events, folder="-Users-me-shop"):
        path = self.home / ".claude/projects" / folder / f"{name}.jsonl"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("".join(json.dumps(e, separators=(",", ":")) + "\n" for e in events))

    def typed(self, when, text, uuid=None, **more):
        return {"type": "user", "uuid": uuid or f"{when}{text}", "timestamp": iso(when), "cwd": "/Users/me/shop",
                "origin": {"kind": "human"}, "message": {"content": text}, **more}

    def agent(self, when, *blocks):
        return {"type": "assistant", "uuid": f"{when}a", "timestamp": iso(when), "cwd": "/Users/me/shop",
                "message": {"content": list(blocks)}}

    def result(self, when, text):
        return {"type": "user", "uuid": f"{when}r", "timestamp": iso(when), "cwd": "/Users/me/shop",
                "message": {"content": [{"type": "tool_result", "is_error": True, "content": text}]}}

    def hermes(self, *messages, source="local"):
        root = self.home / ".hermes"
        root.mkdir(exist_ok=True)
        db = sqlite3.connect(root / "state.db")
        db.execute("create table if not exists sessions (id, source, title, cwd, started_at)")
        db.execute("create table if not exists messages (id integer primary key, session_id, role, content, tool_calls,"
                   " timestamp, display_kind, _compressed_summary default 0)")
        db.execute("insert into sessions values (?,?,?,?,?)", (source, source, "Chat", "/home/me", messages[0][0]))
        for when, role, text, *kind in messages:
            db.execute("insert into messages (session_id, role, content, timestamp, display_kind) values (?,?,?,?,?)",
                       (source, role, text, when, kind[0] if kind else None))
        db.commit()
        db.close()

    def read(self, day=TUE, automated=False):
        found, unread = S.collect(at(day, 0), at(day, 0) + 86400, automated, self.home)
        self.assertEqual(unread, [])
        return found

    def of(self, session, kind):
        return [e["text"] for e in session["events"] if e["kind"] == kind]

    def run_cli(self, *args):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = S.main(list(args))
        return code, out.getvalue()

    def test_an_older_session_counts_with_only_that_days_part(self):
        self.claude("old", self.typed(at(MON, 9), "start"), self.typed(at(TUE, 9), "go on"))
        [s] = self.read()
        self.assertEqual(self.of(s, "user"), ["go on"])
        self.assertEqual(s["start"], at(MON, 9))

    def test_what_a_person_did_without_typing_a_prompt_counts(self):
        command = {**self.typed(at(TUE, 8), "<command-name>/big-bets</command-name><command-args></command-args>"),
                   "origin": None, "entrypoint": "cli"}
        clear = {**command, "uuid": "c", "message": {"content": "<command-name>/clear</command-name>"}}
        answer = {"type": "user", "uuid": "q", "timestamp": iso(at(TUE, 9)), "cwd": "/Users/me/shop",
                  "message": {"content": [{"type": "tool_result", "content": "answered"}]},
                  "toolUseResult": {"answers": {"Which limit?": "2 MB"}}}
        def queued(kind, text):
            return {"type": "attachment", "uuid": text, "timestamp": iso(at(TUE, 10)), "cwd": "/Users/me/shop", "isMeta": True,
                    "attachment": {"type": "queued_command", "prompt": text, "origin": {"kind": kind}}}
        self.claude("s", command, clear, answer, queued("human", "wait, use the other one"), queued("peer", "report"))
        [s] = self.read()
        self.assertEqual(self.of(s, "user"), ["/big-bets", "2 MB", "wait, use the other one"])
        self.assertIn("Which limit?", self.of(s, "agent"))

    def test_one_long_brief_looks_scripted_and_a_conversation_does_not(self):
        brief = "# Role You are the reviewer. " + "Check the change. " * 30
        self.claude("bot", self.typed(at(TUE, 9), brief))
        self.claude("me", self.typed(at(TUE, 9, 1), brief + "x"), self.typed(at(TUE, 10), "now the tests"))
        self.claude("short", self.typed(at(TUE, 11), "You are the best, thanks"))
        self.assertEqual({s["id"]: S.looks_scripted(s) for s in self.read()}, {"bot": True, "me": False, "short": False})

    def test_a_session_untouched_that_day_is_left_out(self):
        self.claude("old", self.typed(at(MON, 9), "start"))
        self.assertEqual(self.read(), [])

    def test_runs_nobody_typed_in_need_automated(self):
        self.claude("run", self.typed(at(TUE, 9), "judge this", origin=None))
        self.claude("run2", self.agent(at(TUE, 9), {"type": "text", "text": "hi"}))
        self.assertEqual(self.read(), [])
        self.assertEqual(len(self.read(automated=True)), 1)

    def test_a_forked_session_does_not_repeat_its_origin(self):
        first = self.typed(at(TUE, 9), "start", uuid="same")
        self.claude("a", first)
        self.claude("b", first, self.typed(at(TUE, 10), "other way"))
        self.assertEqual(sorted(t for s in self.read() for t in self.of(s, "user")), ["other way", "start"])

    def test_refused_failed_and_interrupted_differ(self):
        self.claude("a", self.typed(at(TUE, 9), "go"),
                    self.result(at(TUE, 9, 1), "The user doesn't want to proceed with this tool use."),
                    self.result(at(TUE, 9, 2), "Exit code 1 a test about a hook error and Permission to use"),
                    self.typed(at(TUE, 9, 3), "[Request interrupted by user]", origin=None))
        [s] = self.read()
        self.assertEqual([e["kind"] for e in s["events"]], ["user", "refused", "failed", "interrupted"])

    def test_a_typed_skill_and_a_loaded_one_are_told_apart(self):
        self.claude("a", self.typed(at(TUE, 9), "<command-name>/report</command-name><command-args>show</command-args>"),
                    self.agent(at(TUE, 9, 1), {"type": "tool_use", "name": "Skill", "input": {"skill": "explain"}}))
        [s] = self.read()
        self.assertEqual([e["name"] for e in s["events"] if e["kind"] == "skill"], ["/report", "explain"])
        self.assertEqual(self.of(s, "user"), ["/report show"])

    def test_secrets_are_masked(self):
        self.claude("a", self.typed(at(TUE, 9), "use sk-abcdefghijklmnopqrstuv and password=hunter2hunter2 ok"))
        [text] = self.of(self.read()[0], "user")
        self.assertEqual(text, "use [secret] and [secret] ok")

    def test_hermes_keeps_what_the_person_typed(self):
        self.hermes((at(TUE, 9), "user", "log my hours"), (at(TUE, 9, 1), "user", "log my hours"),
                    (at(TUE, 9, 2), "user", "[ASYNC DELEGATION BATCH COMPLETE - 1]", "async_delegation_complete"),
                    (at(TUE, 9, 3), "user", "[CONTEXT COMPACTION - REFERENCE ONLY] earlier"),
                    (at(TUE, 9, 4), "user", "[OUT-OF-BAND USER MESSAGE - direct]\nstop\n[/OUT-OF-BAND USER MESSAGE]", "steer"),
                    (at(TUE, 9, 5), "tool", '{"output": "boom", "exit_code": 1}'),
                    (at(TUE, 9, 6), "user", '[IMPORTANT: The user has invoked the "mail" skill, x]\n\nlong text'),
                    (at(TUE, 9, 7), "user", "[urgent] call the bank"))
        [s] = self.read()
        self.assertEqual(self.of(s, "user"), ["log my hours", "stop", "/mail", "[urgent] call the bank"])
        self.assertEqual(self.of(s, "failed"), ["boom"])

    def test_hermes_scheduled_runs_need_automated(self):
        self.hermes((at(TUE, 9), "user", "make the briefing"), source="cron")
        self.assertEqual(self.read(), [])
        self.assertEqual(len(self.read(automated=True)), 1)

    def test_codex(self):
        path = self.home / ".codex/sessions/2026/12/08/rollout-0b0b0b0b-0000-0000-0000-000000000001.jsonl"
        path.parent.mkdir(parents=True)
        rows = [("session_meta", {"cwd": "/Users/me/shop", "source": "cli"}),
                ("event_msg", {"type": "user_message", "message": "fix it"}),
                ("event_msg", {"type": "exec_command_end", "exit_code": 2, "aggregated_output": "no"}),
                ("event_msg", {"type": "agent_message", "message": "done"})]
        path.write_text("".join(json.dumps({"timestamp": iso(at(TUE, 9, i)), "type": t, "payload": p}) + "\n"
                                for i, (t, p) in enumerate(rows)))
        [s] = self.read()
        self.assertEqual([e["kind"] for e in s["events"]], ["user", "failed", "agent"])

    def test_a_source_that_cannot_be_read_is_named(self):
        (self.home / ".hermes").mkdir()
        (self.home / ".hermes/state.db").write_text("not a database, but long enough to be looked at as one" * 20)
        self.assertIn("hermes", S.collect(0, 9e9, False, self.home)[1][0])
        self.assertIn("not a host", S.remote("-oProxyCommand=x", 0, 1, False)[1][0])

    def test_the_commands(self):
        self.claude("abc", self.typed(at(TUE, 9), "start"), self.agent(at(TUE, 9, 1), {"type": "text", "text": "Shipped it."}),
                    self.typed(at(TUE, 9, 2), "no, not that one"))
        day = ("--date", str(TUE))
        self.assertIn("1 sessions (1 claude)", self.run_cli("list", *day)[1])
        self.assertIn("agent: …Shipped it.", self.run_cli("prompts", "--context", *day)[1])
        self.assertIn("1 hits", self.run_cli("find", "not that", "--kind", "user", *day)[1])
        self.assertIn("2  in 1 sessions", self.run_cli("count", "user", *day)[1])
        self.assertIn("AGENT: Shipped it.", self.run_cli("show", "abc")[1])


if __name__ == "__main__":
    unittest.main()
