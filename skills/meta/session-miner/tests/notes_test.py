"""python3 -m unittest discover -s skills/meta/session-miner/tests -p notes_test.py"""
import contextlib
import datetime as dt
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import notes as N  # noqa: E402

DAY = dt.date(2026, 12, 8)


class Notes(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        self.saved = self.home / "saved"
        self.repo = self.home / "shop"
        env = {**os.environ, "SESSIONS_HOME": str(self.home), "GIT_AUTHOR_DATE": f"{DAY}T12:00:00", "GIT_COMMITTER_DATE": f"{DAY}T12:00:00"}
        for p in (mock.patch.dict(os.environ, env), mock.patch.object(N.S, "is_temporary", lambda f: False)):
            p.start()
            self.addCleanup(p.stop)
        self.repo.mkdir()
        for args in (["init", "-q"], ["config", "user.email", "me@x.pl"], ["config", "user.name", "me"],
                     ["commit", "-q", "--allow-empty", "-m", "Add the currency column"]):
            subprocess.run(["git", "-C", str(self.repo), *args], check=True)
        self.commit = subprocess.run(["git", "-C", str(self.repo), "log", "--format=%h"], capture_output=True, text=True).stdout.strip()

    def session(self, name, *turns, day=DAY):
        path = self.home / ".claude/projects/shop" / f"{name}.jsonl"
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "a") as f:
            for hour, who, text in turns:
                when = dt.datetime.combine(day, dt.time(hour)).astimezone(dt.timezone.utc).isoformat()
                base = {"uuid": f"{name}{day}{hour}", "timestamp": when, "cwd": str(self.repo)}
                f.write(json.dumps({"type": "user", **base, "origin": {"kind": "human"}, "message": {"content": text}} if who == "me" else
                                   {"type": "assistant", **base, "message": {"content": [{"type": "text", "text": text}]}}) + "\n")

    def cli(self, *args):
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            code = N.main([str(a) for a in args])
        return code, out.getvalue()

    def prepare(self, *more):
        _, out = self.cli("prepare", "--date", DAY, "--work", self.home, *more)
        self.out = out
        self.work = Path(out.split("\n")[0].split(" ", 1)[1])
        return self.work

    def end(self, key="s01"):
        return (self.work / f"{key}.md").read_text().rsplit("END ", 1)[1].strip()

    def record(self, *notes, key="s01", **more):
        (self.work / "notes" / f"{key}.json").write_text(json.dumps({"about": "the export", "end": self.end(key), "notes": list(notes), **more}))

    def note(self, **more):
        return {"kind": "friction", "about": "export", "from": "user", "note": "No currency again.", "quote": "still no currency", **more}

    def test_a_day_is_saved_and_no_copy_of_it_stays(self):
        self.session("a", (9, "me", "export it"), (10, "it", "Done, it has a currency column."), (11, "me", "still no  currency in the file"))
        self.prepare()
        self.record(self.note(), self.note(kind="result", quote="it has a currency column", proof=self.commit, **{"from": "agent"}),
                    self.note(kind="result", quote="Done, it has", **{"from": "agent"}))
        code, out = self.cli("check", self.work, "--save", self.saved)
        self.assertEqual(code, 0, out)
        self.assertFalse(self.work.exists())
        day = json.loads((self.saved / f"{DAY}.json").read_text())
        self.assertEqual([n.get("proof") for n in day["sessions"][0]["notes"]], [None, self.commit, None])
        self.assertIn("1 of 1 sessions read", day["coverage"])
        self.assertIn("only the session says so", out)
        self.assertIn("export", self.cli("prepare", "--date", DAY, "--work", self.home, "--notes", self.saved)[1].split("Names used before:")[1])

    def test_a_session_without_a_record_or_not_read_to_the_end_fails(self):
        self.session("a", (9, "me", "first thing"))
        self.session("b", (10, "me", "second thing"))
        self.prepare()
        self.record(end="abc123")
        code, out = self.cli("check", self.work, "--save", self.saved)
        self.assertEqual(code, 1)
        self.assertIn("s01: end must be", out)
        self.assertIn("s02: no record", out)
        self.assertFalse(self.saved.exists())
        self.assertTrue(self.work.exists())

    def test_quotes_and_proofs_that_do_not_hold_fail(self):
        self.session("a", (8, "me", "said yesterday only"), day=DAY - dt.timedelta(days=1))
        self.session("a", (9, "me", "still no currency"), (10, "it", "Added the column."))
        self.prepare()
        for bad, why in ((self.note(quote="never said this"), "not in this day's part"),
                         (self.note(quote="said yesterday only"), "not in this day's part"),
                         (self.note(quote="Added the column."), "not said by the user"),
                         (self.note(quote="still"), "too short"),
                         (self.note(kind="complaint"), "kind must be"),
                         (self.note(kind="result", proof="deadbeef"), "proof is not"),
                         (self.note(proof=self.commit), "proof belongs to a result")):
            self.record(bad)
            code, out = self.cli("check", self.work)
            self.assertEqual(code, 1, bad)
            self.assertIn(why, out)

    def test_only_that_day_with_a_little_before_it(self):
        self.session("a", (8, "me", "yesterday's question"), day=DAY - dt.timedelta(days=1))
        self.session("a", (9, "me", "go on"))
        text = (self.prepare() / "s01.md").read_text()
        before, today = text.split("## This day")
        self.assertIn("yesterday's question", before)
        self.assertNotIn("yesterday's question", today)
        self.assertIn(f"commit that day: {self.commit}", text)

    def test_what_was_left_out_is_said(self):
        self.session("a", (9, "me", "go on"), (10, "it", "x" * 3000))
        self.session("bot", (9, "me", "# Role You are the reviewer. " + "Check it. " * 60))
        self.prepare()
        self.assertIn("bot", self.out.split("Left out")[1])
        self.record()
        _, out = self.cli("check", self.work)
        self.assertIn("1 left out because an agent seems to have typed them; 1 long messages were shortened", out)
        self.prepare("--include", "bot")
        self.assertTrue((self.work / "s02.md").exists())

    def test_running_again_keeps_notes_on_sessions_that_are_gone(self):
        self.session("old", (9, "me", "still no currency"))
        self.prepare()
        self.record(self.note())
        self.cli("check", self.work, "--save", self.saved)
        (self.home / ".claude/projects/shop/old.jsonl").unlink()
        self.session("new", (10, "me", "another thing"))
        self.prepare()
        self.record()
        self.cli("check", self.work, "--save", self.saved)
        self.assertEqual([s["id"] for s in json.loads((self.saved / f"{DAY}.json").read_text())["sessions"]], ["old", "new"])

    def test_a_day_can_be_added_to_without_reading_it_again(self):
        self.session("a", (9, "me", "still no currency"))
        self.session("b", (9, "me", "another thing"))
        self.prepare()
        self.record(self.note())
        self.record(key="s02")
        self.cli("check", self.work, "--save", self.saved)
        self.session("b", (15, "me", "and one more thing"))
        self.prepare("--notes", self.saved)
        self.assertIn("record in place: s01\n", self.out)
        self.assertNotIn("s01.md", self.out)
        self.assertEqual(self.cli("check", self.work)[0], 1)  # b has moved, so it needs a new record
        self.record(key="s02")
        self.assertEqual(self.cli("check", self.work, "--save", self.saved)[0], 0)
        self.assertEqual(len(json.loads((self.saved / f"{DAY}.json").read_text())["sessions"][0]["notes"]), 1)

    def test_a_proof_is_something_to_open(self):
        self.session("a", (9, "me", "still no currency"), (10, "it", "See https://x.pl/pull/12 for it."))
        self.prepare()
        self.assertNotIn(self.end(), (self.work / N.MANIFEST).read_text())
        for proof, code in (("https://x.pl/pull/12", 0), ("https://x.pl/pull/1", 1), (self.commit, 0), ("deadbeef", 1),
                            (str(self.work / "s01.md"), 0), ("/no/such/file", 1)):
            self.record(self.note(kind="result", proof=proof))
            self.assertEqual(self.cli("check", self.work)[0], code, proof)

    def test_a_secret_never_reaches_an_extract(self):
        self.session("a", (9, "me", "use ghp_abcdefghijklmnopqrstuvwxyz0123 for it"))
        work = self.prepare()
        for f in work.rglob("*"):
            if f.is_file():
                self.assertNotIn("ghp_abc", f.read_text())


if __name__ == "__main__":
    unittest.main()
