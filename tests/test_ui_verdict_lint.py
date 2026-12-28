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
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "portable/wrappers/creatio-ui-guidelines"
GUIDE = SKILL / "references/verdict-lint.md"
JUDGE = SKILL / "references/page-judge.md"


def save_script():
    # run the guide's own command, so that a command that stops working fails here and not in a build
    command = re.search(r'^node -e "(.*)" "<this file>"', GUIDE.read_text(encoding="utf-8"), re.M)
    script = Path(tempfile.mkdtemp()) / "verdict-lint.js"
    subprocess.run([shutil.which("node"), "-e", command[1], str(GUIDE), str(script)], check=True, timeout=30)
    return script


SCRIPT = save_script() if shutil.which("node") else None

TABS = ["Overview", "Schedule"]


def question_rows():
    rows = []
    for n in range(1, 18):
        cells = ["pass", "pass"]
        if n == 1:
            cells = ["fail — Budget tile title — F2", "pass"]
        if n == 7:
            cells = ["pass", "n/a — one series"]
        if n == 16:
            cells = ["pass — tiles 73–1445, tabs 73–1445", "pass — tabs 73–1445, list 73–1445"]
        if n == 17:
            cells = ["pass — Budget 80 px, 12/12; Paid 80 px, 12/14", "n/a — no tile"]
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
    proc = subprocess.run([node, str(SCRIPT), "-"], input=text, capture_output=True, text=True, encoding="utf-8", timeout=30)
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
        self.assertIn("`verdict-lint.md`", text)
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
        self.assertLessEqual({"self-critique", "self-critique-no"}, rules(out), out)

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

    def test_a_delegated_claim_names_who_and_quotes_the_words(self):
        for detail, ok in (('the orchestrator, on "decide yourself tonight"', True), ("the orchestrator", False), ('"decide yourself tonight"', False)):
            text = good_verdict().replace("C1 [placement] holds", f"C1 [delegated: {detail}] holds")
            if ok:
                code, out = lint(text)
                self.assertEqual(code, 0, out)
                self.assertNotIn("STOP", out)
            else:
                self.assertRejectedFor(text, "delegated-by")

    def test_verdict_without_the_composition_question_is_rejected(self):
        rows = [l for l in good_verdict().split("\n") if not l.startswith("| 15 |")]
        self.assertRejectedFor("\n".join(rows), "table")

    def test_edges_and_tile_heights_are_measured(self):
        self.assertRejectedFor(good_verdict().replace("pass — tiles 73–1445, tabs 73–1445", "pass"), "measured")
        self.assertRejectedFor(good_verdict().replace("pass — Budget 80 px, 12/12; Paid 80 px, 12/14", "pass — compact"), "measured")

    def test_the_window_floor(self):
        self.assertRejectedFor(good_verdict().replace("1470×830", "1470×719"), "window-height")
        self.assertEqual(lint(good_verdict().replace("1470×830", "1470×720"))[0], 0)

    def test_question_0_is_required(self):
        self.assertRejectedFor(good_verdict().replace("Question 0: pass\n", ""), "question-0")
        self.assertRejectedFor(good_verdict().replace("Question 0: pass", "Question 0: fail — the prominent block lists counts"), "question-0")


def lint_runs(*texts, closed=None):
    node = shutil.which("node")
    with tempfile.TemporaryDirectory() as folder:
        files = []
        for k, text in enumerate(texts, 1):
            path = Path(folder) / f"run-{k}.txt"
            path.write_text(text, encoding="utf-8")
            files.append(str(path))
        args = [node, str(SCRIPT), "--runs", *files, *(["--closed", closed] if closed else [])]
        proc = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", timeout=30)
    return proc.returncode, proc.stdout


def run_with(rating, record):
    return good_verdict().replace("[major]", f"[{rating}]").replace("record 1f0e", f"record {record}")


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class JudgeRunsTest(unittest.TestCase):
    def assertRuns(self, result, code, status):
        self.assertEqual(result[0], code, result[1])
        self.assertTrue(result[1].startswith(status), result[1])

    def test_a_blocker_or_major_owes_the_next_run(self):
        for rating in ("blocker", "major"):
            self.assertRuns(lint_runs(run_with(rating, "a")), 1, "RUN OWED — 1 of at most 3")
            self.assertRuns(lint_runs(run_with(rating, "a"), run_with(rating, "b")), 1, "RUN OWED — 2 of at most 3")

    def test_minors_alone_owe_no_run(self):
        self.assertRuns(lint_runs(run_with("minor", "a")), 0, "COMPLETE")
        self.assertRuns(lint_runs(run_with("major", "a"), run_with("minor", "b")), 0, "COMPLETE")

    def test_the_third_run_is_the_last(self):
        three = [run_with("blocker", r) for r in "abc"]
        result = lint_runs(*three)
        self.assertRuns(result, 0, "COMPLETE")
        self.assertIn("no run is left for F1 [blocker]", result[1])
        self.assertRuns(lint_runs(*three, run_with("minor", "d")), 1, "REJECTED")

    def test_a_kept_or_disputed_line_owes_no_run_and_is_named(self):
        result = lint_runs(run_with("major", "a"), closed="1")
        self.assertRuns(result, 0, "COMPLETE")
        self.assertIn("closed without a fix: F1 [major]", result[1])
        self.assertRuns(lint_runs(run_with("major", "a"), closed="9"), 1, "REJECTED")

    def test_a_rejected_or_repeated_verdict_is_not_a_run(self):
        holes = run_with("minor", "b").replace("Question 0: pass\n", "")
        self.assertRuns(lint_runs(run_with("major", "a"), holes), 1, "REJECTED")
        same = run_with("minor", "a")
        self.assertRuns(lint_runs(same, same), 1, "REJECTED")

    def test_an_open_claim_is_still_named(self):
        text = run_with("minor", "a").replace("C1 [placement] holds", "C1 [open] does not hold — name only — F1")
        self.assertIn("STOP: open deviation C1", lint_runs(text)[1])

    def test_an_open_claim_is_closed_with_a_reason(self):
        first = run_with("major", "a").replace("C1 [placement] holds", "C1 [open] holds")
        second = run_with("minor", "b")
        for line, ok in (("C1 [placement] holds", False), ("C7 [placement] holds", False),
                         ("C1 [placement: was open, fixed: Import is in the header menu] holds", True),
                         ('C1 [placement: was open, the brief says "import in the menu"] holds', True),
                         ('C1 [decided: "leave it as it is"] holds', True)):
            result = lint_runs(first, second.replace("C1 [placement] holds", line))
            self.assertRuns(result, 0 if ok else 1, "COMPLETE" if ok else "REJECTED")

    def test_a_delegated_claim_waits_for_the_user(self):
        text = run_with("minor", "a").replace("C1 [placement] holds", 'C1 [delegated: the orchestrator, on "decide yourself"] holds')
        self.assertIn("delegated C1", lint_runs(text)[1])

    def test_the_rules_name_the_check(self):
        judge = JUDGE.read_text(encoding="utf-8")
        self.assertIn("verdict-lint.js --runs", judge)
        self.assertIn("undo that fix", judge)
        self.assertIn("there is no fourth run", judge)
        self.assertIn("RUN OWED", (SKILL / "SKILL.md").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
