"""Every clio guide the creatio-ui-guidelines skill names is a known clio-knowledge guide.

The names are read from the skill's Markdown (`get-guidance name=<guide>` and the backticked
`page-modification-*`, `page-creation` and `page-schema-*` names, and any backticked name after `clio`) and compared with the snapshot in
`tests/data/clio_guide_names.json`: the guides merged into clio-knowledge, and the ones still in
review. That comparison needs no checkout, so it runs everywhere.

When a clio-knowledge checkout is available, the snapshot is checked against its `bundle-source.json`
on `origin/master` and on the review branches: a merged name must be on master, an awaiting name must
be on a review branch and not yet on master (so a merge shows up as a snapshot to update). A review
branch that is not fetched fails the check with the command that fetches it.
"""

import json
import os
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "skills/creatio-ui-guidelines"
KNOWLEDGE = Path(os.environ.get("CLIO_KNOWLEDGE_REPO", Path.home() / "repos/clio-knowledge"))
MERGED = "origin/master"
SNAPSHOT = json.loads((ROOT / "tests/data/clio_guide_names.json").read_text(encoding="utf-8"))

BY_NAME = re.compile(r"get-guidance\s+name=([a-z0-9][a-z0-9-]*)")
BY_PREFIX = re.compile(r"`((?:page-modification|page-schema)-[a-z0-9-]+|page-creation)`")
BY_CLIO = re.compile(r"clio\s+`([a-z0-9][a-z0-9-]*)`")
NOT_GUIDES = {"list"}


def bundle_strings(ref):
    shown = subprocess.run(
        ["git", "-C", str(KNOWLEDGE), "show", f"{ref}:bundle-source.json"],
        capture_output=True, text=True,
    )
    if shown.returncode != 0:
        return None
    found = set()

    def walk(node):
        if isinstance(node, dict):
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)
        elif isinstance(node, str):
            found.add(node)

    walk(json.loads(shown.stdout))
    return found


def named_guides():
    names = {}
    for path in SKILL.rglob("*.md"):
        text = path.read_text(encoding="utf-8")
        for pattern in (BY_NAME, BY_PREFIX, BY_CLIO):
            for name in pattern.findall(text):
                if name not in NOT_GUIDES:
                    names.setdefault(name, set()).add(str(path.relative_to(SKILL)))
    return names


class SnapshotTests(unittest.TestCase):
    def test_every_named_guide_is_in_the_snapshot(self):
        names = named_guides()
        self.assertGreater(len(names), 10)
        known = set(SNAPSHOT["merged"]) | set(SNAPSHOT["awaiting_merge"])
        unknown = sorted(n for n in names if n not in known)
        self.assertEqual(
            unknown, [],
            "\n".join(f"{n}: {sorted(names[n])}" for n in unknown)
            + "\nadd the guide to tests/data/clio_guide_names.json once it exists in clio-knowledge",
        )


@unittest.skipUnless((KNOWLEDGE / ".git").exists(), "no clio-knowledge checkout")
class SnapshotMatchesClioKnowledgeTests(unittest.TestCase):
    def test_merged_names_are_on_master(self):
        merged = bundle_strings(MERGED)
        self.assertIsNotNone(merged, f"{MERGED} has no bundle-source.json: fetch clio-knowledge")
        missing = sorted(n for n in SNAPSHOT["merged"] if n not in merged)
        self.assertEqual(missing, [], "listed as merged but not on master")

    def test_awaiting_names_are_on_a_review_branch_and_not_yet_on_master(self):
        if not SNAPSHOT["awaiting_merge"]:
            self.skipTest("no guide awaits merge")
        merged = bundle_strings(MERGED) or set()
        review = set()
        for number in SNAPSHOT["review_prs"]:
            ref = f"origin/pr/{number}"
            strings = bundle_strings(ref)
            self.assertIsNotNone(
                strings,
                f"{ref} is not fetched: git -C {KNOWLEDGE} fetch origin "
                f"refs/pull/{number}/head:refs/remotes/{ref}",
            )
            review |= strings
        for name in SNAPSHOT["awaiting_merge"]:
            self.assertIn(name, review, f"{name} is on no review branch")
            self.assertNotIn(name, merged, f"{name} is merged: move it to \"merged\" in the snapshot")


if __name__ == "__main__":
    unittest.main()
