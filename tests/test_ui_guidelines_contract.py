"""Contracts of the creatio-ui-guidelines skill that no single paragraph test covers.

1. Every cross-reference written as *Section* in `file.md` names a heading that exists in that file, so a
   renamed heading cannot silently send the agent nowhere (docs/ui-guidelines-structure.md).
2. Every evals/ui-* case has the shape evals/README.md describes: a prompt with frontmatter, a skill-fired
   grader, llm graders with weight 1, and Read graders that name a file the skill ships.
"""

import re
import tempfile
import unittest
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "portable/wrappers/creatio-ui-guidelines"
MIGRATION = ROOT / "toolkit/skills/classic-to-freedom-migration"
EVALS = ROOT / "evals"

# A sentence often cites several sections of one file at once (*A*, *B* and *C* in `x.md`); each must resolve.
ITALIC = r"(?<![*\w])\*[^*\n]+\*"
REFERENCE = re.compile(
    rf"({ITALIC}(?:(?:,\s*|,?\s+and\s+|\s*/\s*){ITALIC})*)\s+in\s+`([^`\s]+\.md)`"
)
SECTION = re.compile(r"\*([^*\n]+)\*")
NUMBERED = re.compile(r"^\d+\.\s+")


def headings(path):
    names = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("#"):
            name = line.lstrip("#").strip()
            names.append(name)
            names.append(NUMBERED.sub("", name))
    return names


def names_heading(section, names):
    """A reference may drop a heading's number (*Empty states* for "5. Empty states") or its
    parenthesised qualifier (*Choosing the page template* for "… (before you create the page)")."""
    return any(h == section or h.startswith(section + " (") for h in names)


def sources():
    assert SKILL.is_dir(), SKILL
    assert MIGRATION.is_dir(), MIGRATION
    files = list(SKILL.rglob("*.md")) + list(MIGRATION.rglob("*.md"))
    files += list(EVALS.glob("ui-*/**/*.md"))
    files += [EVALS / "README.md", ROOT / "docs/ui-guidelines-structure.md"]
    return files


def resolve(name, source):
    """A file name resolves within the source's own skill first, then within the UI guidelines skill."""
    own = MIGRATION if MIGRATION in source.parents else SKILL
    for base in (own, SKILL):
        found = sorted(base.rglob(name))
        if found:
            return found[0]
    return None


def shown(path):
    return str(path.relative_to(ROOT)) if ROOT in path.parents else path.name


def broken_references(paths):
    broken, count = [], 0
    for source in paths:
        for match in REFERENCE.finditer(source.read_text(encoding="utf-8")):
            target = resolve(Path(match.group(2)).name, source)
            if target is None:
                broken.append(f"{shown(source)}: no file {match.group(2)}")
                continue
            names = headings(target)
            for section in SECTION.findall(match.group(1)):
                count += 1
                if not names_heading(section.strip(), names):
                    broken.append(
                        f"{shown(source)}: *{section}* is not a heading of {shown(target)}"
                    )
    return broken, count


class CrossReferenceTests(unittest.TestCase):
    def test_every_section_reference_names_an_existing_heading(self):
        broken, count = broken_references(sources())
        self.assertGreater(count, 100, "the reference pattern stopped matching the skill's references")
        self.assertEqual(broken, [], "\n".join(broken))

    def test_a_renamed_heading_is_caught(self):
        text = "See *How dense* and *A heading that does not exist* in `design-judgement.md`."
        with tempfile.TemporaryDirectory() as folder:
            probe = Path(folder) / "probe.md"
            probe.write_text(text, encoding="utf-8")
            broken, count = broken_references([probe])
        self.assertEqual(count, 2)
        self.assertEqual(len(broken), 1)
        self.assertIn("A heading that does not exist", broken[0])

    def test_skill_file_names_are_unique(self):
        seen = defaultdict(list)
        for path in SKILL.rglob("*.md"):
            seen[path.name].append(path)
        self.assertEqual({k: v for k, v in seen.items() if len(v) > 1}, {})


def frontmatter(path):
    text = path.read_text(encoding="utf-8")
    match = re.match(r"---\n(.*?)\n---\n?(.*)", text, re.S)
    if match is None:
        raise AssertionError(f"{path.relative_to(ROOT)} has no frontmatter")
    fields = {}
    for line in match.group(1).splitlines():
        key, _, value = line.partition(":")
        fields[key.strip()] = value.strip()
    return fields, match.group(2).strip()


def cases():
    return sorted(p for p in EVALS.glob("ui-*") if p.is_dir())


class EvalCaseContractTests(unittest.TestCase):
    def test_there_are_cases(self):
        self.assertGreaterEqual(len(cases()), 10)

    def test_every_case_has_a_prompt_with_frontmatter(self):
        for case in cases():
            with self.subTest(case=case.name):
                fields, body = frontmatter(case / "prompt.md")
                self.assertEqual(fields.get("name"), case.name)
                self.assertIn("ui-guidelines", fields.get("tags", ""))
                self.assertIn("Skill", fields.get("allowed_tools", ""))
                self.assertTrue(body)

    def test_every_case_checks_that_the_skill_fired(self):
        for case in cases():
            with self.subTest(case=case.name):
                fields, _ = frontmatter(case / "graders" / "skill-fired.md")
                self.assertEqual(fields.get("type"), "tool_used")
                self.assertEqual(fields.get("tool"), "Skill")
                self.assertIn("creatio-ui-guidelines", fields.get("input_match", ""))

    def test_every_case_checks_that_its_reference_was_read(self):
        for case in cases():
            with self.subTest(case=case.name):
                reads = [
                    g for g in (case / "graders").glob("*.md")
                    if frontmatter(g)[0].get("tool") == "Read"
                ]
                self.assertTrue(reads, "no grader checks that the case's reference was read")

    def test_llm_graders_weigh_one_and_say_what_they_check(self):
        for grader in EVALS.glob("ui-*/graders/*.md"):
            fields, body = frontmatter(grader)
            if fields.get("type") != "llm":
                continue
            with self.subTest(grader=str(grader.relative_to(EVALS))):
                self.assertEqual(fields.get("weight"), "1")
                self.assertTrue(body)

    def test_graders_have_a_known_type(self):
        for grader in EVALS.glob("ui-*/graders/*.md"):
            fields, _ = frontmatter(grader)
            with self.subTest(grader=str(grader.relative_to(EVALS))):
                self.assertIn(fields.get("type"), {"llm", "tool_used"})
                if fields["type"] == "tool_used":
                    self.assertTrue(fields.get("tool"))
                    self.assertTrue(fields.get("input_match"))

    def test_read_graders_name_a_file_the_skill_ships(self):
        shipped = {p.name for p in SKILL.rglob("*.md")}
        for grader in EVALS.glob("ui-*/graders/*.md"):
            fields, _ = frontmatter(grader)
            if fields.get("tool") != "Read":
                continue
            with self.subTest(grader=str(grader.relative_to(EVALS))):
                pattern = fields["input_match"].strip("'\"")
                name = pattern.replace("\\.", ".").rstrip('"')
                self.assertIn(name, shipped)


if __name__ == "__main__":
    unittest.main()
