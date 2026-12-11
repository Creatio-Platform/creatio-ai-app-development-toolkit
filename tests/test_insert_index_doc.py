import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

SKILL = ROOT / "skills/creatio-ui-guidelines/SKILL.md"
GUIDELINES = ROOT / "skills/creatio-ui-guidelines/references"
LAYOUT = GUIDELINES / "layout-mechanics.md"
CHECKLISTS = GUIDELINES / "review-checklists.md"

CHECKLIST_RULE = "- [ ] Every insert's `index` counts the parent's existing children"


def paragraph(path, opening):
    """The bullet or paragraph that starts with `opening`, up to the next bullet or heading,
    with whitespace collapsed. Scoping each assertion to one rule keeps a mention elsewhere in
    the file from passing it."""
    text = path.read_text(encoding="utf-8")
    start = text.find(opening)
    if start < 0:
        raise AssertionError(f"{path.name} has no paragraph opening with {opening!r}")
    rest = text[start:]
    end = re.search(r"\n(?:- |#|\n)", rest[len(opening):])
    body = rest if end is None else rest[: len(opening) + end.start()]
    return " ".join(body.split())


class InsertIndexRuleTests(unittest.TestCase):
    """An insert's `index` is its position among all of the parent's children, the ones the
    parent template already has included. clio's `page-modification-containers` guide owns the
    rule (*Insertion index*) and the row numbering (*Grid coordinates*); the skill routes the
    agent there and its checklist keeps the item."""

    def test_checklist_states_the_rule(self):
        rule = paragraph(CHECKLISTS, CHECKLIST_RULE)
        self.assertIn("`index`", rule)
        self.assertIn("template", rule)
        self.assertIn("get-page", rule)
        self.assertIn("row, then column", rule)

    def test_skill_core_rule_routes_to_the_containers_guide(self):
        rule = paragraph(SKILL, "- **Grid mechanics.**")
        self.assertIn("page-modification-containers", rule)
        self.assertIn("*Insertion index*", rule)
        self.assertIn("*Grid coordinates*", rule)
        self.assertIn("template", rule)

    def test_reference_routes_to_the_containers_guide(self):
        text = " ".join(LAYOUT.read_text(encoding="utf-8").split())
        start = text.index("### Layout coordinates and container nesting")
        section = text[start:text.index("###", start + 3)]
        self.assertIn("page-modification-containers", section)
        self.assertIn("*Insertion index*", section)
        self.assertIn("*Grid coordinates*", section)


if __name__ == "__main__":
    unittest.main()
