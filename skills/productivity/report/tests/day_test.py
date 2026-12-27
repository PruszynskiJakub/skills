"""python3 tests/day_test.py"""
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
            (Path(d) / "p").mkdir()
            (Path(d) / "p/s.jsonl").write_text("\n".join([
                line("fix the login"),
                line("<command-name>/weekly</command-name><command-args>now</command-args>", hour=23),
                line("automated", origin=None), line("sub", isSidechain=True),
                line("scratch", cwd="/private/tmp/x"),
                line("other day").replace("2026-12-15", "2026-12-12"), "{broken \"human\""]))
            got = [t for _, _, t in day.typed_prompts(Path(d), DAY)]
        self.assertEqual(got, ["fix the login", "/weekly now"])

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
