"""python3 tests/day_test.py"""
import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent.parent / "scripts"))
import day  # noqa: E402
import datetime as dt  # noqa: E402

DAY = dt.date(2026, 12, 15)


def line(text, cwd="/work/acme", hour=10, **more):
    when = dt.datetime.combine(DAY, dt.time(hour)).astimezone(dt.timezone.utc)
    return json.dumps({"type": "user", "timestamp": when.isoformat().replace("+00:00", "Z"), "cwd": cwd,
                       "origin": {"kind": "human"}, "message": {"content": text}, **more})


class Day(unittest.TestCase):
    def test_only_what_a_person_typed_that_day(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d) / ".claude/projects/p"
            root.mkdir(parents=True)
            (root / "s.jsonl").write_text("\n".join([
                line("fix the login", uuid="1"),
                line("<command-name>/weekly</command-name><command-args>now</command-args>", hour=23, uuid="2"),
                line("automated", origin=None, uuid="3"), line("sub", isSidechain=True, uuid="4"),
                line("scratch", cwd="/private/tmp/x", uuid="5"),
                line("other day", uuid="6").replace("2026-12-15", "2026-12-12"), "{broken \"human\""]))
            with mock.patch.dict(os.environ, {"SESSIONS_HOME": d}):
                prompts, unread = day.typed_prompts(day.session_miner(), DAY)
        self.assertEqual([t for _, _, t in prompts], ["fix the login", "/weekly now"])
        self.assertEqual(unread, [])

    def test_without_session_miner_it_says_so_and_still_lists_a_folder(self):
        out = io.StringIO()
        with mock.patch.object(day, "session_miner", lambda: None), contextlib.redirect_stderr(out), \
                contextlib.redirect_stdout(io.StringIO()) as printed, mock.patch.object(sys, "argv", ["day.py", "--folder", "/work/acme"]):
            day.main()
        self.assertIn("session-miner skill is not installed", out.getvalue())
        self.assertIn("/work/acme", printed.getvalue())

    def test_worktree_counts_as_its_project_and_only_own_commits(self):
        with tempfile.TemporaryDirectory() as d:
            repo = os.path.realpath(d) + "/repo"
            env = {**os.environ, "GIT_AUTHOR_DATE": f"{DAY}T12:00:00", "GIT_COMMITTER_DATE": f"{DAY}T12:00:00"}
            git = lambda *a: subprocess.run(["git", "-C", repo, *a], check=True, capture_output=True, env=env)
            os.mkdir(repo)
            git("init", "-b", "main"); git("config", "user.email", "me@x.pl"); git("config", "user.name", "me")
            git("commit", "--allow-empty", "-m", "mine")
            git("commit", "--allow-empty", "-m", "theirs", "--author=o <o@x.pl>")
            git("worktree", "add", repo + "/../wt")
            self.assertEqual(day.project_of(os.path.realpath(repo + "/../wt")), repo)
            self.assertEqual([c.split(" ", 1)[1] for c in day.commits(repo, DAY)], ["mine"])


if __name__ == "__main__":
    unittest.main()
