import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

GUIDELINES = ROOT / "skills/creatio-ui-guidelines/references"
LAYOUT = GUIDELINES / "stand-and-components.md"
CHECKLISTS = GUIDELINES / "review-checklists.md"
BUILD_PAGE = ROOT / "skills/classic-to-freedom-migration/references/build-page.md"


def prose(path):
    """Text with every whitespace run collapsed, so a sentence may be rewrapped without
    breaking an assertion about what it says."""
    return " ".join(path.read_text(encoding="utf-8").split())


def paragraph(path, opening):
    """The bullet or paragraph that starts with `opening`, up to the next bullet or heading.
    Scoping each assertion to one rule keeps a mention elsewhere in the file from passing it."""
    text = path.read_text(encoding="utf-8")
    start = text.find(opening)
    if start < 0:
        raise AssertionError(f"{path.name} has no paragraph opening with {opening!r}")
    rest = text[start:]
    end = re.search(r"\n(?:- |#|\n)", rest[len(opening):])
    body = rest if end is None else rest[: len(opening) + end.start()]
    return " ".join(body.split())


class ReadOnlyRowMenuRecipeTests(unittest.TestCase):
    """The read-only list rule names the four steps and sends the row-menu shape to the
    component contract: the platform injects its default row actions (Open, Copy, Delete) only
    while `rowToolbarItems` is unset, so a value of its own replaces all three."""

    def rule(self):
        return paragraph(LAYOUT, "- **On a `crt.DataGrid`, a read-only detail takes four steps")

    def test_rule_names_the_four_steps_and_the_contract(self):
        rule = self.rule()
        self.assertIn("`features.editable`", rule)
        self.assertIn("`rowToolbarItems`", rule)
        self.assertIn("`bulkActions`", rule)
        self.assertIn("Open alone", rule)
        self.assertIn("component contract", rule)
        self.assertIn("`get-component-info crt.DataGrid`", prose(LAYOUT))

    def test_checklist_item_checks_the_open_only_row_menu(self):
        item = paragraph(CHECKLISTS, "- [ ] A read-only detail changes no record from any control")
        self.assertIn("Open alone", item)
        self.assertIn("`get-component-info crt.DataGrid`", item)

    def note(self):
        return paragraph(BUILD_PAGE, "- **Removed row actions are their own line.**")

    def test_migration_row_actions_note_points_at_the_guideline_recipe(self):
        note = self.note()
        self.assertIn("`rowToolbarItems`", note)
        self.assertIn("stand-and-components.md", note)
        self.assertNotIn("the row-action property comes from `get-component-info`", note)

    def test_migration_row_actions_note_carries_the_short_recipe_inline(self):
        # Builders read build-page.md during the build task; the ui-guidelines pass runs last,
        # so the note itself must say what to build, not only where the rule lives.
        note = self.note()
        self.assertIn("Open alone when both Copy and Delete are gone", note)
        self.assertIn("`crt.MenuItem`", note)
        self.assertIn("`crt.UpdateRecordRequest`", note)
        self.assertIn("`edit-row-action`", note)
        self.assertIn("localized caption", note)
        self.assertIn("Never set it to `[]`", note)
        self.assertIn("never set `features.rows.toolbar: false`", note)
        self.assertIsNone(re.search(r"(?<!features\.)rows\.toolbar", note))


if __name__ == "__main__":
    unittest.main()
