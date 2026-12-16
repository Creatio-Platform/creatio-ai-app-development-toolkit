"""Every clio guide the creatio-ui-guidelines skill names exists in the clio-knowledge bundle.

The names are read from the skill's Markdown (`get-guidance name=<guide>` and the backticked
`page-modification-*`, `page-creation` and `page-schema-*` names) and compared with every string of
`bundle-source.json` on clio-knowledge `origin/master` and on the branches of the guides that are
still in review. A guide that exists only on a review branch is reported separately, so the list of
references that wait for a merge stays visible. The test is skipped when no clio-knowledge checkout
is available.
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
IN_REVIEW = ("origin/pr/410", "origin/pr/424")

BY_NAME = re.compile(r"get-guidance\s+name=([a-z0-9][a-z0-9-]*)")
BY_PREFIX = re.compile(r"`((?:page-modification|page-schema)-[a-z0-9-]+|page-creation)`")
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
        for pattern in (BY_NAME, BY_PREFIX):
            for name in pattern.findall(text):
                if name not in NOT_GUIDES:
                    names.setdefault(name, set()).add(str(path.relative_to(SKILL)))
    return names


@unittest.skipUnless((KNOWLEDGE / ".git").exists(), "no clio-knowledge checkout")
class GuideNameTests(unittest.TestCase):
    def test_every_named_guide_exists_on_master_or_a_review_branch(self):
        merged = bundle_strings(MERGED)
        self.assertIsNotNone(merged, f"{MERGED} has no bundle-source.json")
        review = set()
        for ref in IN_REVIEW:
            review |= bundle_strings(ref) or set()
        names = named_guides()
        self.assertGreater(len(names), 10)
        missing = sorted(n for n in names if n not in merged and n not in review)
        self.assertEqual(
            missing, [], "\n".join(f"{n}: {sorted(names[n])}" for n in missing)
        )

    def test_guides_that_wait_for_a_merge_are_known(self):
        merged = bundle_strings(MERGED) or set()
        waiting = sorted(n for n in named_guides() if n not in merged)
        self.assertLessEqual(
            set(waiting), {"page-modification-dialogs", "page-modification-step-by-step"},
            f"a new reference waits for an unmerged guide: {waiting}",
        )


if __name__ == "__main__":
    unittest.main()
