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
BRANDING = ROOT / "portable/procedures/creatio-branding-orchestrator/SKILL.md"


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
        for tool in ("create-page", "update-page", "validate-page", "create-page-business-rules"):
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

    def test_a_custom_component_is_approved_on_its_own_before_its_first_file(self):
        skill, reference = read(SKILL), read(REFERENCE)
        point = section(reference, "### Decision point `approve-custom-component`")
        self.assertIn("approving a conversion plan approves no custom component", skill)
        self.assertIn("creating, building, publishing or placing that component", skill)
        self.assertIn("When one fits, plan it and do not ask.", point)
        self.assertIn("never later than the first file of the component", point)
        self.assertIn("a refusal of clio that names a missing confirmation are not an answer", point)
        self.assertIn("create, build, publish and place nothing", point)
        self.assertIn("offer the closest built-in solution", point)
        self.assertIn("**Record the answer** in the plan and in the report", point)

    def test_a_custom_web_component_is_offered_a_mobile_one_instead_of_only_a_drop(self):
        reference = read(REFERENCE)
        self.assertIn("look for a built-in replacement first (read-only `get-component-info` with schema-type "
                      "`mobile` and `workspace-path`)", reference)
        self.assertIn("also offer a custom mobile component (decision point `approve-custom-component`)", reference)
        self.assertIn("a built-in replacement, a custom mobile component (`approve-custom-component`), or", reference)
        self.assertIn("Pass only the approved types in `confirm-custom-components`.", reference)

    def test_the_workspace_is_named_for_every_page_with_a_custom_component(self):
        reference = read(REFERENCE)
        self.assertIn("a new or an existing one (step 8a", reference)
        self.assertIn("always pass it to `validate-page`, `update-page` and `get-component-info`", reference)
        self.assertIn("`update-page` and `validate-page` (with `workspace-path` when the page has a custom", reference)

    def test_manifest_asks_for_every_custom_component(self):
        points = {point["id"]: point for point in json.loads(MANIFEST.read_text(encoding="utf-8"))["decisionPoints"]}
        self.assertEqual("choice", points["approve-custom-component"]["kind"])
        self.assertEqual("per-item", points["approve-custom-component"]["repeat"])
        self.assertEqual(["approve", "decline"], [o["id"] for o in points["approve-custom-component"]["options"]])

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

    def test_only_a_loopback_host_registers_without_asking(self):
        step = self.step_one()
        self.assertIn("**registered environment name**, never a raw URL", step)
        self.assertIn("decided by its host alone", step)
        self.assertIn("A `localhost` or `127.0.0.1` host is registered without asking", step)
        self.assertIn("Any other host is registered only after the developer confirms it and gives its credentials", step)

    def test_the_host_comes_from_the_url_authority_without_userinfo_or_port(self):
        # A URL whose userinfo reads `localhost` points at another host and must not register as a loopback site.
        step = self.step_one()
        self.assertIn("taken after dropping any `user:pass@` prefix and `:port` suffix", step)
        self.assertIn("the host of `http://localhost@evil.example/` is `evil.example`, not `localhost`", step)

    def test_a_loopback_site_gets_the_default_credentials_only_when_the_request_gives_none(self):
        step = self.step_one()
        self.assertIn("with the default `Supervisor` / `Supervisor` when the request gives no credentials", step)
        self.assertIn("with the request's own when it gives both login and password", step)
        self.assertIn("any other partial set, means asking for the rest", step)

    def test_credentials_are_never_guessed_or_retried(self):
        step = self.step_one()
        self.assertIn("you never guess them", step)
        self.assertIn("If registration or sign-in fails, stop and report the error", step)
        self.assertIn("do not retry with other credentials", step)

    def test_registration_names_a_new_environment_and_passes_each_argument_on_its_own(self):
        step = self.step_one()
        self.assertIn("slug of the host (letters, digits and dashes only)", step)
        self.assertIn("add a numeric suffix rather than reuse it", step)
        self.assertIn("Keep the whole URL with its path", step)
        self.assertIn("pass every `reg-web-app` argument as its own argument, never inside a shell string", step)

    def test_the_mobile_and_branding_copies_share_the_rule_tokens(self):
        # Both portable skills register sites by the same rule; dropping a part from either copy fails here.
        mobile = self.step_one().lower()
        branding = read(BRANDING).lower()
        for token in ("decided by its host alone", "`localhost` or `127.0.0.1`", "user:pass@", ":port",
                      "`supervisor` / `supervisor` when the request gives no credentials",
                      "any other partial set, means asking for the rest", "slug of the host",
                      "add a numeric suffix rather than reuse it", "keep the whole url with its path",
                      "pass every `reg-web-app` argument as its own argument"):
            self.assertIn(token, mobile, token)
            self.assertIn(token, branding, token)


if __name__ == "__main__":
    unittest.main()
