"""Per-role byte budgets for the classic-to-freedom-migration sub-agent briefs.

A brief is read whole, so every byte of it is in the sub-agent's context for the
rest of its task. Generic Freedom UI rules belong to the clio-knowledge guides,
which a builder looks up by heading; a brief holds what only a migration run
needs. The budget keeps that split: a brief that regrows past it has taken back
text a guide owns.

The skill must also never send the agent after a request the platform does not
have: the stage progress bar's handlers are wired by the platform itself.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL_DIR = ROOT / "toolkit/skills/classic-to-freedom-migration"
REFERENCES = SKILL_DIR / "references"
ORCHESTRATE = REFERENCES / "orchestrate-build.md"

# The briefs a page builder reads whole, and their ceiling in bytes: 85% of the
# 90,786 bytes they held before the generic rules moved to clio-knowledge.
PAGE_BUILDER_BRIEFS = ("build-task-execution.md", "build-page.md", "page-code-architecture.md")
PAGE_BUILDER_BASELINE = 90_786
PAGE_BUILDER_BUDGET = PAGE_BUILDER_BASELINE * 85 // 100

# A request name the platform does not have; the bar's real handlers are wired by
# the platform to every crt.EntityStageProgressBar.
PHANTOM_REQUESTS = ("crt.EntityStageProgressBarLoadDataRequest",)
TEXT_SUFFIXES = {".md", ".mjs", ".json", ".js", ".py", ".txt"}


def routed_briefs(task_kind_prefix):
    """The briefs the routing table hands a task kind, without the conditional ones."""
    for line in ORCHESTRATE.read_text(encoding="utf-8").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) >= 3 and cells[0].startswith(task_kind_prefix):
            unconditional = cells[2].split(" — and ")[0]
            return tuple(re.findall(r"`\./references/([\w.-]+\.md)`", unconditional))
    raise AssertionError(f"no routing row for {task_kind_prefix!r}")


class PageBuilderBudgetTest(unittest.TestCase):
    def test_the_budget_covers_the_briefs_the_page_build_row_hands(self):
        self.assertEqual(routed_briefs("Page build"), PAGE_BUILDER_BRIEFS)

    def test_a_page_builder_reads_at_most_its_budget(self):
        size = sum(len((REFERENCES / name).read_bytes()) for name in PAGE_BUILDER_BRIEFS)
        self.assertLessEqual(
            size, PAGE_BUILDER_BUDGET,
            f"the page builder's briefs hold {size} bytes, over the {PAGE_BUILDER_BUDGET}-byte budget: "
            "point at the clio-knowledge guide that owns a generic rule instead of restating it",
        )

    def test_the_code_architecture_brief_points_at_the_guide(self):
        brief = (REFERENCES / "page-code-architecture.md").read_text(encoding="utf-8")
        self.assertIn("`page-schema-code-architecture`", brief)


class PhantomRequestTest(unittest.TestCase):
    def test_no_skill_file_names_a_request_the_platform_does_not_have(self):
        hits = []
        for path in SKILL_DIR.rglob("*"):
            if path.is_file() and path.suffix in TEXT_SUFFIXES:
                text = path.read_text(encoding="utf-8", errors="replace")
                hits += [f"{path.relative_to(ROOT)}: {name}" for name in PHANTOM_REQUESTS if name in text]
        self.assertEqual(hits, [])

    def test_the_stage_bar_advice_wires_nothing(self):
        mapping = (REFERENCES / "classic-to-freedom-mapping.md").read_text(encoding="utf-8")
        self.assertIn("Wire no handler for it", mapping)
        self.assertNotRegex(mapping, r"wire the\s+page-level DCM handlers")


if __name__ == "__main__":
    unittest.main()
