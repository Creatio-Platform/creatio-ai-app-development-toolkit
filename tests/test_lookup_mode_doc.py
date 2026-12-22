import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

SKILL_LAYERS = (ROOT / "portable", ROOT / "toolkit")
GUIDELINES = ROOT / "portable/wrappers/creatio-ui-guidelines/references"
CHECKLISTS = GUIDELINES / "review-checklists.md"
SKILL = ROOT / "portable/wrappers/creatio-ui-guidelines/SKILL.md"
VERDICT = ROOT / "portable/wrappers/creatio-ui-guidelines/assets/templates/verdict.md"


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
    (ComboboxPreprocessor in creatio-ui). clio owns the rule (`page-modification-fields-and-lists`,
    *Lookups*) and which setting wins (`page-modification-field-contract`, *Lookup: dropdown or
    selection window*); the skill routes the agent to both and never forbids `mode` on the page."""

    GUIDES = ("page-modification-fields-and-lists", "*Lookups*",
              "page-modification-field-contract", "*Lookup: dropdown or selection window*")

    def test_core_rule_routes_to_both_guides(self):
        core = paragraph(SKILL, "- **Fields.**")
        for phrase in self.GUIDES:
            self.assertIn(phrase, core)

    def test_checklist_item_keeps_the_selection_window_for_growing_lookups(self):
        item = next(line for line in CHECKLISTS.read_text(encoding="utf-8").splitlines()
                    if "**F-04**" in line and line.startswith("- [ ]"))
        self.assertIn("open as dropdowns", item)
        self.assertIn("keep the selection window", item)
        self.assertIn("*Lookups*", item)

    def test_verdict_example_checks_mode_before_the_column_flag(self):
        row = next(line for line in VERDICT.read_text(encoding="utf-8").splitlines() if line.startswith("| F-04 |"))
        self.assertIn("the field has no `mode` and the `UsrStatus` column has no `simple-lookup`", row)

    def test_no_skill_text_forbids_mode_on_the_page(self):
        forbidding = re.compile(r"not (?:by |on )?the page\b|page-body property", re.IGNORECASE)
        lookup = re.compile(r"lookup|IsSimpleLookup|simple-lookup|crt\.ComboBox", re.IGNORECASE)
        offenders = []
        paths = [path for layer in SKILL_LAYERS for path in layer.rglob("*.md")]
        self.assertTrue(paths, "no skill text found under portable/ or toolkit/")
        for path in paths:
            text = " ".join(path.read_text(encoding="utf-8").split())
            for sentence in re.split(r"(?<=[.!?])\s+", text):
                if forbidding.search(sentence) and lookup.search(sentence):
                    offenders.append(f"{path.relative_to(ROOT)}: {sentence[:120]}")
        self.assertEqual(offenders, [])


if __name__ == "__main__":
    unittest.main()
