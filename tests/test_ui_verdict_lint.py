"""The verdict linter of creatio-ui-guidelines on a well-formed verdict and on the 1222 failure shapes.

A page judge's verdict is chat text; the linter is what stops a verdict with holes from reaching the
builder. These tests pin that a verdict in the grammar of page-judge.md, *What the judge returns*, is
accepted, and that each hole the 1222 taste round let through is rejected by its own rule: questions
left *not checked* for the window, a self-critique *no* with no Failed line, an excuse with no
evidence, a claim with no status, a Failed line with no rating or *Done when*.
"""

import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "portable/wrappers/creatio-ui-guidelines"
SCRIPT = SKILL / "scripts/verdict-lint.js"
JUDGE = SKILL / "references/page-judge.md"

TABS = ["Overview", "Schedule"]


def question_rows():
    rows = []
    for n in range(1, 15):
        cells = ["pass", "pass"]
        if n == 1:
            cells = ["fail — Budget tile title — F2", "pass"]
        if n == 7:
            cells = ["pass", "n/a — one series"]
        rows.append(f"| {n} | Question {n} | {' | '.join(cells)} |")
    return rows


def good_verdict():
    lines = [
        "Judge — UsrProject_FormPage, dev, record 1f0e, reference Tasks_FormPage",
        "Window: 1470×830, zoom 100 %",
        "Opened: tabs all; states all; navigation panel expanded checked; reference yes",
        "Question 0: pass",
        f"| # | Question | {' | '.join(TABS)} |",
        "|---|---|---|---|",
        *question_rows(),
        "Card lines:",
        f"| # | Line | {' | '.join(TABS)} |",
        "|---|---|---|---|",
        "| L1 | + in the panel header | n/a — no list | pass |",
        "Claims:",
        "C1 [placement] holds",
        "C2 [platform: same cut on the reference Tasks_FormPage] holds",
        '''C3 [decided: the user said "no list widgets on this page"] holds''',
        "C4 [conflict: brief \"KPI row in the first tab\" vs page-record.md, The brief answers, 8] holds",
        "Self-critique:",
        *[f"S{n} yes" for n in range(1, 15) if n not in (2, 3)],
        "S2 no — F1",
        "S3 no — no defect, because a monitor is read at a glance",
        "Failed:",
        "1. [major] Overview, KPI row — four tiles at 40 % fill. Done when: every tile is at least half full.",
        "2. [minor] Overview, Budget tile — title ellipsised.",
        "   Done when: the title shows whole at the check window.",
        "Not checked: none",
    ]
    return "\n".join(lines) + "\n"


def lint(text):
    node = shutil.which("node")
    proc = subprocess.run([node, str(SCRIPT), "-"], input=text, capture_output=True, text=True, timeout=30)
    return proc.returncode, proc.stdout


def rules(output):
    return set(re.findall(r"\[([a-z0-9-]+)\]", "\n".join(l for l in output.splitlines() if l.startswith("  line"))))


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class VerdictLintTest(unittest.TestCase):
    def assertRejectedFor(self, text, rule):
        code, out = lint(text)
        self.assertEqual(code, 1, out)
        self.assertIn(rule, rules(out), out)

    def test_a_verdict_in_the_grammar_is_accepted(self):
        code, out = lint(good_verdict())
        self.assertEqual(code, 0, out)
        self.assertTrue(out.startswith("ACCEPTED — 0 blockers, 1 majors, 1 minors"), out)

    def test_the_grammar_example_of_page_judge_names_the_linter(self):
        text = JUDGE.read_text(encoding="utf-8")
        self.assertIn("scripts/verdict-lint.js", text)
        self.assertIn("Window: <innerWidth>×<innerHeight>, zoom <n> %", text)

    def test_no_measured_window(self):
        self.assertRejectedFor(good_verdict().replace("Window: 1470×830, zoom 100 %\n", ""), "window")

    def test_a_zoomed_tab(self):
        self.assertRejectedFor(good_verdict().replace("zoom 100 %", "zoom 110 %"), "zoom")

    def test_questions_not_checked_for_the_window(self):
        for q in (1, 4, 12):
            text = re.sub(rf"^\| {q} \| Question {q} \|.*$", f"| {q} | Question {q} | not checked — window 1336×729 | pass |",
                          good_verdict(), flags=re.M)
            self.assertRejectedFor(text, "window-excuse")

    def test_a_question_without_an_answer(self):
        self.assertRejectedFor(good_verdict().replace("| 9 | Question 9 | pass | pass |", "| 9 | Question 9 | pass |  |"), "answer")
        self.assertRejectedFor(good_verdict().replace("| 9 | Question 9 | pass | pass |\n", ""), "table")
        self.assertRejectedFor(good_verdict().replace("| 11 | Question 11 | pass | pass |", "| 11 | Question 11 | see Claims | pass |"), "answer")

    def test_a_fail_that_names_no_failed_line(self):
        self.assertRejectedFor(good_verdict().replace("Budget tile title — F2", "Budget tile title"), "answer")
        self.assertRejectedFor(good_verdict().replace("Budget tile title — F2", "Budget tile title — F9"), "failed-ref")

    def test_a_self_critique_no_without_a_failed_line(self):
        self.assertRejectedFor(good_verdict().replace("S2 no — F1", "S2 no — no defect, because the islands are native"), "self-critique-no")
        self.assertRejectedFor(good_verdict().replace("S3 no — no defect, because a monitor is read at a glance", "S3 no"), "self-critique-no")

    def test_a_hedged_self_critique_answer(self):
        code, out = lint(good_verdict().replace("S12 yes", "12. Looks deliberate: mostly. The fixed tab height looks assembled."))
        self.assertEqual(code, 1, out)
        self.assertTrue({"self-critique", "self-critique-no"} <= rules(out), out)

    def test_a_failed_line_without_rating_or_done_when(self):
        self.assertRejectedFor(good_verdict().replace("1. [major] Overview", "1. Overview"), "failed-rating")
        self.assertRejectedFor(good_verdict().replace(" Done when: every tile is at least half full.", ""), "failed-done-when")

    def test_a_claim_without_status(self):
        self.assertRejectedFor(good_verdict().replace("C1 [placement] holds", "1. Holds."), "claim-status")
        self.assertRejectedFor(good_verdict().replace("C1 [placement] holds", "| 1 | Name 220 | holds |"), "claim-status")

    def test_an_excuse_without_evidence_and_demo_data(self):
        self.assertRejectedFor(good_verdict().replace("C2 [platform: same cut on the reference Tasks_FormPage] holds",
                                                      "C2 [platform: the widget cannot] holds"), "platform-evidence")
        self.assertRejectedFor(good_verdict().replace("C2 [platform: same cut on the reference Tasks_FormPage] holds",
                                                      "C2 [platform: the demo contacts have no phone, as on the reference] holds"), "demo-data")
        self.assertRejectedFor(good_verdict().replace('C3 [decided: the user said "no list widgets on this page"] holds',
                                                      "C3 [decided: no list widgets] holds"), "decided-quote")

    def test_an_open_claim_stops_the_build(self):
        code, out = lint(good_verdict().replace("C1 [placement] holds", "C1 [open] does not hold — the profile shows the name only — F1"))
        self.assertEqual(code, 0, out)
        self.assertIn("STOP: open deviation C1", out)

    def test_question_0_is_required(self):
        self.assertRejectedFor(good_verdict().replace("Question 0: pass\n", ""), "question-0")
        self.assertRejectedFor(good_verdict().replace("Question 0: pass", "Question 0: fail — the prominent block lists counts"), "question-0")


if __name__ == "__main__":
    unittest.main()
