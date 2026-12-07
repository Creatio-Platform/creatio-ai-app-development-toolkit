import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

SKILLS = ROOT / "skills"
GUIDELINES = ROOT / "skills/creatio-ui-guidelines/references"
FIELDS = GUIDELINES / "block-fields.md"
CHECKLISTS = GUIDELINES / "review-checklists.md"
SKILL = ROOT / "skills/creatio-ui-guidelines/SKILL.md"
VERDICT = ROOT / "skills/creatio-ui-guidelines/assets/templates/verdict.md"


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


class LookupModeRuleTests(unittest.TestCase):
    """Whether a lookup field opens a dropdown or the selection window is decided by `mode` on the
    `crt.ComboBox` first and by the column's `IsSimpleLookup` only when `mode` is omitted
    (ComboboxPreprocessor in creatio-ui; ENG-108337). The skill once said the choice is made on the
    column only and forbade a page property, which left agents no fix for an inherited column."""

    def rule(self):
        return paragraph(FIELDS, "- **A lookup to a small fixed catalog opens as a dropdown")

    def test_rule_says_mode_wins_over_the_column_flag(self):
        rule = self.rule()
        for phrase in ("`mode` of the `crt.ComboBox`", "wins over the column in both directions",
                       "`IsSimpleLookup` decides", '`"List"`', '`"SelectionWindow"`'):
            self.assertIn(phrase, rule)

    def test_rule_sets_the_flag_on_own_columns_and_mode_on_inherited_ones(self):
        rule = self.rule()
        self.assertIn("on a column of your own, `IsSimpleLookup`", rule)
        self.assertIn("on a column inherited from a base object, `mode` on the field", rule)

    def test_checklist_item_reads_mode_then_the_column_flag(self):
        item = next(line for line in CHECKLISTS.read_text(encoding="utf-8").splitlines()
                    if "**F-04**" in line and line.startswith("- [ ]"))
        self.assertIn("`mode` first, then the column's `IsSimpleLookup`", item)

    def test_core_rule_names_both_places(self):
        core = paragraph(SKILL, "- **Fields.**")
        self.assertIn('`simple-lookup` on a column of your own, `mode: "List"` on an inherited one', core)

    def test_verdict_example_checks_mode_before_the_column_flag(self):
        row = next(line for line in VERDICT.read_text(encoding="utf-8").splitlines() if line.startswith("| F-04 |"))
        self.assertIn("the field has no `mode` and the `UsrStatus` column has no `simple-lookup`", row)

    def test_no_skill_text_forbids_mode_on_the_page(self):
        forbidding = re.compile(r"not (?:by |on )?the page\b|page-body property", re.IGNORECASE)
        lookup = re.compile(r"lookup|IsSimpleLookup|simple-lookup|crt\.ComboBox", re.IGNORECASE)
        offenders = []
        for path in SKILLS.rglob("*.md"):
            text = " ".join(path.read_text(encoding="utf-8").split())
            for sentence in re.split(r"(?<=[.!?])\s+", text):
                if forbidding.search(sentence) and lookup.search(sentence):
                    offenders.append(f"{path.relative_to(ROOT)}: {sentence[:120]}")
        self.assertEqual(offenders, [])


if __name__ == "__main__":
    unittest.main()
