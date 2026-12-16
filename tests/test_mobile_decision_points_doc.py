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
        self.assertIn("**Adjust** changes the intent and shows it again: the point stays open and nothing is written", registration)
        self.assertIn("only after the developer answers **Register** at `approve-section-registration`", read(REFERENCE))
        self.assertIn("the step 8 report is never delivered while this point is still open", registration)

    def test_the_repoint_after_a_missing_page_is_shown_before_it_is_decided(self):
        points = {point["id"]: point for point in json.loads(MANIFEST.read_text(encoding="utf-8"))["decisionPoints"]}
        self.assertIn("are repointed to it", points["convert-missing-pages"]["shows"])
        reuse = {option["id"]: option for option in points["reuse-existing-mobile-page"]["options"]}["reuse"]
        self.assertIn("are repointed to it", reuse["description"])
        self.assertIn("`convert-missing-pages` shows the pages that point at each target and get repointed", read(REFERENCE))

    def test_manifest_holds_back_the_same_tools_as_the_text(self):
        skill = read(SKILL)
        points = {point["id"]: point for point in json.loads(MANIFEST.read_text(encoding="utf-8"))["decisionPoints"]}
        for point_id in ("approve-conversion-plan", "approve-section-registration"):
            row = re.search(r"\| decision point `%s` \|[^|]*\|[^|]*\| ([^|]+) \|" % point_id, skill)
            self.assertIsNotNone(row, point_id)
            cell = re.sub(r"\([^)]*\)", "", row.group(1))
            self.assertEqual(re.findall(r"`([a-z0-9-]+)`", cell), points[point_id]["before"], point_id)
            self.assertEqual("per-page", points[point_id]["repeat"])

    def test_registration_hold_covers_the_whole_tool_because_the_skill_only_calls_it_for_mobile(self):
        skill = read(SKILL)
        self.assertIn("`create-related-page-addon` (this skill calls it only with `schema-type=mobile`)", skill)


class MobileEnvironmentRuleTests(unittest.TestCase):
    """The portable mobile skill ships without the orchestrator's environment setup, so it states the
    site registration and credential rule itself (step 1 of the reference)."""

    @staticmethod
    def step_one():
        text = read(REFERENCE)
        start = text.index("1. **Select the source page and resolve the environment.**")
        return text[start:text.index("2. **Analyze the source page", start)]

    def test_only_a_loopback_site_registers_without_asking(self):
        step = self.step_one()
        self.assertIn("**registered environment name**, never a raw URL", step)
        self.assertIn("Register a `localhost` or `127.0.0.1` site without asking", step)
        self.assertIn("register any other site only after the developer confirms it and gives its credentials", step)

    def test_credentials_are_never_guessed_or_retried(self):
        step = self.step_one()
        self.assertIn("Never guess credentials.", step)
        self.assertIn("If registration or sign-in fails, stop and report the error", step)
        self.assertIn("do not retry with other credentials", step)


if __name__ == "__main__":
    unittest.main()
