"""The app orchestrator has no skill.json, so no build check sees its decision points. These checks pin the
ids and their approval rules where the agent reads them."""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "toolkit/skills/creatio-app-orchestrator/SKILL.md"
CONTRACT = ROOT / "toolkit/skills/creatio-app-orchestrator/references/orchestration-contract.md"
REQUIREMENTS = ROOT / "toolkit/skills/creatio-app-orchestrator/references/requirements-gathering.md"
MIRROR = ROOT / "rules/creatio-app-orchestrator.mdc"
POINTS = ("confirm-understanding", "approve-business-plan", "approve-custom-component")


def read(path):
    return re.sub(r"\s+", " ", path.read_text(encoding="utf-8"))


class OrchestratorDecisionPointDocTests(unittest.TestCase):

    def test_skill_contract_and_mirror_name_every_decision_point(self):
        for path in (SKILL, CONTRACT, MIRROR):
            text = read(path)
            for point in POINTS:
                self.assertIn("`%s`" % point, text, "%s does not name %s" % (path.name, point))

    def test_contract_declares_both_decision_points_with_their_requirements(self):
        contract = read(CONTRACT)
        points = contract[contract.index("## Decision points"):]
        self.assertIn("Decision point `confirm-understanding`: - Requires short understanding summary, assumptions/risks, "
                      "and natural-language confirmation.", points)
        self.assertIn("Decision point `approve-business-plan`:", points)
        self.assertIn("Requires the full business checklist to be complete or explicitly assumed.", points)

    def test_contract_runs_nothing_before_the_developer_confirms_understanding(self):
        contract = read(CONTRACT)
        self.assertIn(
            "Before the developer confirms at `confirm-understanding`, do not run agents and do not run `clio`.",
            contract)
        self.assertIn("Ask for decision point `confirm-understanding` once at the start of each app workflow.", contract)

    def test_contract_decides_the_business_plan_only_by_the_developer_in_the_conversation(self):
        contract = read(CONTRACT)
        self.assertIn(
            "`approve-business-plan` is decided when the developer explicitly confirms the presented Business Plan.",
            contract)
        self.assertIn("do not decide `approve-business-plan` on their own", contract)
        self.assertIn("A file written to disk does not decide `approve-business-plan` either.", contract)
        self.assertIn(
            "Wait for the developer's explicit approval of the Business Plan (decision point `approve-business-plan`).",
            contract)

    def test_contract_leaves_a_custom_mobile_component_to_the_developer(self):
        contract = read(CONTRACT)
        point = contract[contract.index("Decision point `approve-custom-component`:"):
                         contract.index("When the decision points apply:")]
        for rule in ("when one fits, use it and do not ask",
                     "the built-in components considered and why each does not fit",
                     "Decided only by the developer's explicit answer about this component.",
                     "a clio refusal that asks for a confirmation are not an answer, even in autonomous or pre-approved runs",
                     "Before it is approved, do not scaffold, build, publish or place the component.",
                     "After a refusal, offer a solution with built-in components",
                     "Record the answer in the Technical Implementation Handoff",
                     "Name each approved component in the final summary.",
                     "always pass `workspace-path` to `validate-page`, `update-page`, `sync-pages` and `get-component-info`",
                     "pass only approved types in `confirm-custom-components`"):
            self.assertIn(rule, point)

    def test_skill_and_mirror_ask_before_the_first_file_of_a_custom_component(self):
        for path in (SKILL, MIRROR):
            text = read(path)
            self.assertIn("Use a built-in mobile component whenever one fits.", text, path.name)
            self.assertIn("before you create any file of the component", text, path.name)
            self.assertIn("name its cost in the question: code to maintain, a build, properties that cannot be edited in Mobile Designer", text, path.name)
            self.assertIn("without an explicit yes do not scaffold, build, publish or place it", text, path.name)

    def test_requirements_name_the_mobile_guide_and_the_decision_point(self):
        requirements = read(REQUIREMENTS)
        self.assertIn("is in `get-guidance name=mobile-page-modification`", requirements)
        self.assertIn("decision point `approve-custom-component`", requirements)


if __name__ == "__main__":
    unittest.main()
