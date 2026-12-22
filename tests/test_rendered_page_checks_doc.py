import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

GUIDELINES = ROOT / "portable/wrappers/creatio-ui-guidelines/references"
COLORS = GUIDELINES / "accessibility-and-colors.md"
CHECKLISTS = GUIDELINES / "review-checklists.md"


def prose(path):
    """Text with every whitespace run collapsed, so a sentence may be rewrapped without
    breaking an assertion about what it says."""
    return " ".join(path.read_text(encoding="utf-8").split())


class RenderedPageChecksTests(unittest.TestCase):
    """What a schema read cannot show is checked on the rendered page: how a rating scale's
    colors read, whether captions fit, how much of a list is visible, and whether counts follow
    the data."""

    def test_a_rating_scale_reads_in_its_order_and_is_judged_from_a_picture(self):
        text = prose(COLORS)
        for words in ["Hot / Warm / Cold", "never two values in near shades of one hue", "meets 4.5:1", "Judge it from a picture of the rendered page"]:
            self.assertIn(words, text)

    def test_the_checklist_covers_captions_list_height_counters_axes_and_empty_values(self):
        text = prose(CHECKLISTS)
        for words in [
            "whole at the check window (about 1470 px wide)",
            "shows as many rows as the free space allows",
            "change after a record is added to or removed from the list they count",
            "reported as not done, never as passed",
            "step in whole numbers, with no repeated label",
            "shows as empty, not as 0",
            "Rating and temperature chips (Hot / Warm / Cold) use distinct hues",
        ]:
            self.assertIn(words, text)


if __name__ == "__main__":
    unittest.main()
