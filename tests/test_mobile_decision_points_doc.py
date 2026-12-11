"""The mobile conversion's approval rules are prose an agent follows, so a later edit could drop one and
every other test would stay green. These checks pin each rule where the agent reads it."""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FOLDER = ROOT / "portable/procedures/creatio-mobile-page-conversion"
SKILL = FOLDER / "SKILL.md"
REFERENCE = FOLDER / "references/page-to-mobile-conversion.md"
MANIFEST = FOLDER / "skill.json"


def read(path):
    return re.sub(r"\s+", " ", path.read_text(encoding="utf-8"))


def section(text, heading):
    start = text.index(heading)
    end = text.find(" ### ", start + len(heading))
    return text[start:] if end < 0 else text[start:end]


class MobileDecisionPointDocTests(unittest.TestCase):

    def test_skill_says_the_request_is_not_a_decision_and_no_one_decides_for_the_developer(self):
        skill = read(SKILL)
        self.assertIn("The request that started the run states what the developer wants, not a decision", skill)
        self.assertIn("nobody else decides for the developer, even in an autonomous or headless run", skill)
        self.assertIn("without their answer, nothing listed under a point runs", skill)

    def test_skill_asks_both_approvals_per_page_and_the_missing_pages_offer_approves_none(self):
        skill = read(SKILL)
        self.assertIn("`approve-conversion-plan` comes up for **every** page", skill)
        self.assertIn("`approve-section-registration` for every page that has a registration to decide", skill)
        self.assertIn("accepting `convert-missing-pages` approves no page's plan", skill)

    def test_skill_table_names_the_tools_each_approval_holds_back(self):
        skill = read(SKILL)
        plan_row = re.search(r"\| decision point `approve-conversion-plan` \|[^|]*\|[^|]*\| ([^|]+) \|", skill)
        section_row = re.search(r"\| decision point `approve-section-registration` \|[^|]*\|[^|]*\| ([^|]+) \|", skill)
        self.assertIsNotNone(plan_row)
        self.assertIsNotNone(section_row)
        for tool in ("create-page", "update-page", "validate-page", "create-page-business-rule"):
            self.assertIn("`%s`" % tool, plan_row.group(1))
        for tool in ("odata-update", "odata-create", "create-related-page-addon"):
            self.assertIn("`%s`" % tool, section_row.group(1))

    def test_reference_keeps_the_conversion_plan_approval_rules(self):
        plan = section(read(REFERENCE), "### Decision point `approve-conversion-plan`")
        self.assertIn("The initial task message is NOT a confirmation.", plan)
        self.assertIn("Only this approves it.", plan)
        self.assertIn("even in an autonomous or headless run. Never approve on the developer's behalf.", plan)
        self.assertIn("**Applies per page, including step 8a follow-ups.**", plan)
        self.assertIn("never treat that acceptance as `approve-conversion-plan`", plan)

    def test_reference_keeps_the_registration_rules_and_decides_before_the_report(self):
        registration = section(read(REFERENCE), "### Decision point `approve-section-registration`")
        self.assertIn("that is the request, not approval of the registration plan", registration)
        self.assertIn("no `odata-*` write runs", registration)
        self.assertIn("even in an autonomous or headless run", registration)
        self.assertIn("**Decided BEFORE step 8.**", registration)
        self.assertIn("the step 8 report is never delivered while this point is still open", registration)

    def test_manifest_holds_back_the_same_tools_as_the_text(self):
        points = {point["id"]: point for point in json.loads(MANIFEST.read_text(encoding="utf-8"))["decisionPoints"]}
        self.assertEqual(
            ["create-page", "update-page", "validate-page", "create-page-business-rule"],
            points["approve-conversion-plan"]["before"])
        self.assertEqual(
            ["odata-update", "odata-create", "create-related-page-addon"],
            points["approve-section-registration"]["before"])
        self.assertEqual("per-page", points["approve-conversion-plan"]["repeat"])
        self.assertEqual("per-page", points["approve-section-registration"]["repeat"])


if __name__ == "__main__":
    unittest.main()
