"""The app orchestrator has no skill.json, so no build check sees its decision points. These checks pin the
two ids and their approval rules where the agent reads them."""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "toolkit/skills/creatio-app-orchestrator/SKILL.md"
CONTRACT = ROOT / "toolkit/skills/creatio-app-orchestrator/references/orchestration-contract.md"
MIRROR = ROOT / "rules/creatio-app-orchestrator.mdc"
POINTS = ("confirm-understanding", "approve-business-plan")


def read(path):
    return re.sub(r"\s+", " ", path.read_text(encoding="utf-8"))


class OrchestratorDecisionPointDocTests(unittest.TestCase):

    def test_skill_contract_and_mirror_name_both_decision_points(self):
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


if __name__ == "__main__":
    unittest.main()
