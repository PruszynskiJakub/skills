# /// script
# requires-python = ">=3.11"
# dependencies = ["httpx>=0.28,<1.0", "playwright==1.62.0"]
# ///
"""uv run tests/hrnest_note_test.py - the panel is replaced, nothing is sent."""
import sys
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent.parent / "providers/hrnest"))
import hrnest  # noqa: E402


def row(comment="", empty=False):
    work = {"workFrom": "08:00:00", "workTo": "16:30:00",
            "breakMinutes": 30, "timeWorkedInMinutes": 480, "comment": comment, "realworkId": 7}
    return {"day": f"{date.today()}T00:00:00", "realworks": [] if empty else [work],
            "requests": [], "editable": True, "addable": False, "dayIdentifier": "d", "dayType": 1,
            "projectEditable": False, "previousDayException": False, "isInTimetable": True,
            "worktimeRegisterMode": 1, "timetable": None}


class Note(unittest.TestCase):
    def run_note(self, the_row, *extra):
        session = mock.Mock()
        with mock.patch.multiple(hrnest, day_row=lambda *_: the_row, employee_id=lambda *_: "e",
                                 antiforgery_token=lambda *_: "t"):
            args = hrnest.build_parser().parse_args(["note", "--text", "new", *extra])
            code = args.func(session, args)
        return code, session

    def test_keeps_hours_break_and_old_comment(self):
        code, session = self.run_note(row("old"), "--confirm")
        form = session.request.call_args.kwargs["data"]
        self.assertEqual(code, 0)
        self.assertEqual([form[f"realworks[0].{k}"] for k in
                          ("realworkId", "workFrom", "workTo", "breakMinutes", "comment")],
                         ["7", "08:00", "16:30", "30", "old; new"])

    def test_dry_run_sends_nothing(self):
        _, session = self.run_note(row())
        session.request.assert_not_called()

    def test_refuses_without_an_entry_or_twice(self):
        for r in (row(empty=True), row("x; new")):
            with self.assertRaises(hrnest.CliError):
                self.run_note(r, "--confirm")


if __name__ == "__main__":
    unittest.main()
