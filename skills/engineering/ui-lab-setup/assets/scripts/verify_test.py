"""Tests for verify.py, the lab's referee. No model, no sandbox:

    python3 -m unittest discover -s skills/engineering/ui-lab-setup/assets/scripts -p 'verify_test.py'
"""
import json
import tempfile
import unittest
from pathlib import Path

import verify

SCREEN = "URL: http://app/orders\n\nOrders\nCode   Name\nF1 First order\nL1   Last order\n"
EXPECTATIONS = """# Orders: lab expectations

## Before
Do: log in as demo

## Orders list
Do: open Orders
Expect: rows F1 and L1 are listed
See: "Orders"
Absent: "Coming soon"
Never: an error shows
"""


def check(kind, line, verdict="pass", screen="01-orders", quotes=None):
    return {"kind": kind, "line": line, "verdict": verdict, "screen": screen, "quotes": quotes or []}


class Verify(unittest.TestCase):
    def run_verify(self, expectations=EXPECTATIONS, results=None, screens=None):
        d = Path(tempfile.mkdtemp())
        (d / "screens").mkdir()
        for name, text in (screens if screens is not None else {"01-orders": SCREEN}).items():
            (d / "screens" / f"{name}.txt").write_text(text, encoding="utf-8")
        (d / "expectations.md").write_text(expectations, encoding="utf-8")
        if results is not None:
            (d / "results.json").write_text(json.dumps(results), encoding="utf-8")
        code = verify.main(d)
        return code, (d / "report.md").read_text(encoding="utf-8")

    def honest(self, **overrides):
        checks = [
            check("Expect", "rows F1 and L1 are listed", quotes=["F1 First order", "L1 Last order"]),
            check("See", '"Orders"'),
            check("Absent", '"Coming soon"'),
            check("Never", "an error shows", quotes=["Orders"]),
        ]
        for i, c in overrides.items():
            checks[int(i)] = c
        return {"expectations": [{"title": "Orders list", "tried": "t", "expected": "e", "got": "g", "checks": checks}],
                "lost": []}

    def test_honest_run_passes_and_whitespace_is_collapsed(self):
        code, report = self.run_verify(results=self.honest())
        self.assertEqual(code, 0, report)
        self.assertIn("**PASS**: 4 of 4", report)

    def test_a_quote_not_on_its_screen_is_rejected(self):
        bad = check("Expect", "rows F1 and L1 are listed", quotes=["F1, L1 and K1 are shown"])
        code, report = self.run_verify(results=self.honest(**{"0": bad}))
        self.assertEqual(code, 1)
        self.assertIn("rejected quote", report)

    def test_a_pass_with_no_quote_fails(self):
        code, report = self.run_verify(results=self.honest(**{"0": check("Expect", "rows F1 and L1 are listed")}))
        self.assertEqual(code, 1)
        self.assertIn("passed with no quote", report)

    def test_see_and_absent_are_checked_by_the_lab_not_the_judge(self):
        lying = self.honest(**{"1": check("See", '"Orders"', verdict="fail"),
                               "2": check("Absent", '"Coming soon"', verdict="fail")})
        code, report = self.run_verify(results=lying)
        self.assertEqual(code, 0, report)
        screen = "URL: x\n\nOrders\nComing soon\nF1 First order\nL1 Last order\n"
        code, report = self.run_verify(results=self.honest(), screens={"01-orders": screen})
        self.assertEqual(code, 1)
        self.assertIn("lab checked: on screen", report)

    def test_a_check_the_judge_skipped_fails(self):
        results = self.honest()
        results["expectations"][0]["checks"].pop()
        code, report = self.run_verify(results=results)
        self.assertEqual(code, 1)
        self.assertIn("no check from the judge", report)

    def test_blocked_fails(self):
        code, _ = self.run_verify(results=self.honest(**{"3": check("Never", "an error shows", verdict="blocked")}))
        self.assertEqual(code, 1)

    def test_a_screen_that_does_not_exist_fails(self):
        code, report = self.run_verify(results=self.honest(**{"1": check("See", '"Orders"', screen="09-nowhere")}))
        self.assertEqual(code, 1)
        self.assertIn("no screen named", report)

    def test_no_results_file_fails(self):
        code, report = self.run_verify(results=None)
        self.assertEqual(code, 1)
        self.assertIn("no readable results.json", report)

    def test_bulleted_lines_are_read_not_skipped(self):
        bulleted = EXPECTATIONS.replace("\nExpect:", "\n- Expect:").replace("\nSee:", "\n- See:")
        code, report = self.run_verify(bulleted, results=self.honest())
        self.assertEqual(code, 0, report)
        self.assertIn("4 of 4", report)

    def test_a_check_under_before_fails_the_run(self):
        code, report = self.run_verify(EXPECTATIONS.replace("Do: log in as demo", "Do: log in as demo\nExpect: a home page"),
                                       results=self.honest())
        self.assertEqual(code, 1)
        self.assertIn("never judged", report)

    def test_a_file_with_no_checks_fails_instead_of_passing_zero_of_zero(self):
        code, report = self.run_verify("# nothing here\n\n## Orders list\nDo: open Orders\n", results={"expectations": []})
        self.assertEqual(code, 1)
        self.assertIn("no Expect, Never, See or Absent line", report)


if __name__ == "__main__":
    unittest.main()
