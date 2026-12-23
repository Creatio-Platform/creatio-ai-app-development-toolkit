"""No tracked file carries an internal address or an employee's login.

This repository is public. ``CONTRIBUTING.md`` bans internal hostnames, URLs and
ticket links, and a rule nobody checks is broken by the first pasted log or
recorded fixture. The patterns name address *shapes*, so a new host of a known
family is refused without being listed here.

Customer names and copied source code have no shape to match. Those stay with
whoever approves the change, and with the pull request checklist.
"""

import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# Each entry is (kind, pattern). Public Creatio addresses (academy, marketplace,
# *.creatio.com sites) match none of them.
PATTERNS = (
    ("internal_host", re.compile(r"\btscrm\.com\b|\bts1-[a-z0-9]", re.IGNORECASE)),
    ("internal_build_site", re.compile(r"workbuild_?\d", re.IGNORECASE)),
    ("private_git_host", re.compile(r"\b[\w-]+\.ghe\.com\b", re.IGNORECASE)),
    ("private_document", re.compile(r"\b[\w-]+\.sharepoint\.com\b", re.IGNORECASE)),
    (
        "ticket_or_wiki_link",
        re.compile(r"\b[\w-]+\.atlassian\.net/(?:browse/[A-Z]+-\d|wiki/)", re.IGNORECASE),
    ),
    # A home folder named ``first.last`` is a person's login. ``j.doe`` is the
    # placeholder to write instead.
    (
        "employee_login",
        re.compile(r"\bUsers(?:\\{1,2}|/)(?!j\.doe\b)[a-z]+\.[a-z]{2,}", re.IGNORECASE),
    ),
)

# Generated from a published npm package, which carries the link in its own
# typings. An edit here would be undone by the next regeneration.
EXEMPT_PATHS = frozenset(
    {"toolkit/engines/classic-to-freedom/engine/registry/component-index.json"}
)


def tracked_files():
    listed = subprocess.run(
        ["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True
    ).stdout.decode("utf-8")
    return [name for name in listed.split("\0") if name]


def kinds_in(line):
    return [kind for kind, pattern in PATTERNS if pattern.search(line)]


class InternalDataTests(unittest.TestCase):
    def test_no_tracked_file_carries_internal_data(self):
        found = []
        read = 0
        for name in tracked_files():
            path = ROOT / name
            if name in EXEMPT_PATHS or not path.is_file():
                continue
            data = path.read_bytes()
            if b"\0" in data:
                continue
            read += 1
            text = data.decode("utf-8", errors="replace")
            for number, line in enumerate(text.splitlines(), 1):
                # The place and the kind only: a CI log of a public repository
                # must not repeat the value.
                found.extend(f"{name}:{number} [{kind}]" for kind in kinds_in(line))
        self.assertGreater(read, 100, "git ls-files returned too few files to trust this check")
        self.assertEqual([], found, "Replace with a placeholder:\n" + "\n".join(found))

    def test_each_pattern_matches_its_shape(self):
        # Joined at run time, so this file passes the check it defines.
        samples = {
            "internal_host": ["host.tscrm" + ".com", "http://" + "ts1-" + "example"],
            "internal_build_site": ["demo_" + "workbuild" + "1_2"],
            "private_git_host": ["https://example." + "ghe.com/org/repo"],
            "private_document": ["https://example." + "sharepoint.com/x"],
            "ticket_or_wiki_link": [
                "https://example." + "atlassian.net/browse/ABC-1",
                "https://example." + "atlassian.net/wiki/x",
            ],
            "employee_login": ["C:\\Users\\" + "ann.example\\x", "C:/Users/" + "ann.example"],
        }
        self.assertEqual({kind for kind, _ in PATTERNS}, set(samples))
        for kind, lines in samples.items():
            for line in lines:
                self.assertEqual([kind], kinds_in(line), line)

    def test_public_addresses_and_placeholders_pass(self):
        for line in (
            "https://academy.creatio.com/docs",
            "https://marketplace.creatio.com/app",
            "https://mysite.creatio.com",
            "http://localhost:88",
            "https://github.com/Creatio-Platform",
            "C:\\Users\\j.doe\\project",
            "https://example.atlassian.net/browse/${key}",
        ):
            self.assertEqual([], kinds_in(line), line)

    def test_exemptions_are_live_paths_that_need_one(self):
        for name in EXEMPT_PATHS:
            text = (ROOT / name).read_text(encoding="utf-8")
            self.assertTrue(any(kinds_in(line) for line in text.splitlines()), name)


if __name__ == "__main__":
    unittest.main()
