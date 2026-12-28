"""No tracked file carries an internal address or an employee's login.

This repository is public. ``CONTRIBUTING.md`` bans internal hostnames, URLs and
ticket links, and a rule nobody checks is broken by the first pasted log or
recorded fixture. The patterns name address *shapes*, so a new host of a known
family is refused without being listed here.

Customer names, people's names, nicknames of internal sites and copied source
code have no shape to match. Those stay with whoever approves the change, and
with the pull request checklist.
"""

import re
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# Each entry is (kind, pattern). Public Creatio addresses (academy, marketplace,
# *.creatio.com sites) match none of them.
PATTERNS = (
    (
        "internal_host",
        re.compile(
            r"\btscrm\.com\b|\bts1-[a-z0-9]"
            # Build servers and package repositories on a company domain.
            r"|\b(?:teamcity|jenkins|nexus|artifactory|cimetry)[\w-]*\.(?:[\w-]+\.)*(?:creatio|bpmonline)\.com\b",
            re.IGNORECASE,
        ),
    ),
    # A site deployed from a build is named for it: any prefix, the build number,
    # the month and day.
    (
        "internal_build_site",
        re.compile(r"[a-z]_\d{7,8}_\d{4}(?!\d)|workbuild_?\d", re.IGNORECASE),
    ),
    ("private_git_host", re.compile(r"\b[\w-]+\.ghe\.com\b", re.IGNORECASE)),
    ("private_document", re.compile(r"\b[\w-]+\.sharepoint\.com\b", re.IGNORECASE)),
    (
        "ticket_or_wiki_link",
        re.compile(
            r"\b[\w-]+\.atlassian\.net/"
            r"(?:browse/[A-Z]+-\d|(?:wiki|jira|issues|projects|secure|servicedesk)/)",
            re.IGNORECASE,
        ),
    ),
    # A home folder named ``first.last`` is a person's login. It counts only at
    # the root of a drive or of the file system, so ``src/Users/index.js`` is an
    # ordinary path. The second form is the same folder as an agent host writes
    # it, with every separator turned into a dash. ``j.doe`` is the placeholder.
    (
        "employee_login",
        re.compile(
            r"(?:[A-Za-z]:[\\/]{1,4}|(?<![\w.$}*-])/)(?:Users|home)[\\/]{1,4}(?!j\.doe\b)[A-Za-z]+\.[A-Za-z]{2,}"
            r"|\b[A-Z]--Users-(?!j-doe\b)[a-z]-[a-z]{2,}"
        ),
    ),
)

# (path, kind): one kind for one file, the other kinds still apply to it. The
# registry is generated from a published npm package, which carries the link in
# its own typings, and an edit here would be undone by the next regeneration.
EXEMPT = frozenset(
    {("toolkit/engines/classic-to-freedom/engine/registry/component-index.json", "ticket_or_wiki_link")}
)


def tracked_files():
    listed = subprocess.run(
        ["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True
    ).stdout.decode("utf-8")
    return [name for name in listed.split("\0") if name]


def kinds_in(line):
    return [kind for kind, pattern in PATTERNS if pattern.search(line)]


def scan(root, names, exempt=frozenset()):
    """Return ``(hits, files_read)`` for the text files *names* under *root*.

    A hit is the place and the kind only: a CI log of a public repository must
    not repeat the value.
    """
    hits = []
    read = 0
    for name in names:
        path = root / name
        if not path.is_file():
            continue
        data = path.read_bytes()
        if b"\0" in data:
            continue
        read += 1
        # Not splitlines(): it also breaks on a lone CR, and the numbers must be
        # the ones git and an editor show.
        for number, line in enumerate(data.decode("utf-8", errors="replace").split("\n"), 1):
            hits.extend(
                f"{name}:{number} [{kind}]" for kind in kinds_in(line) if (name, kind) not in exempt
            )
    return hits, read


class InternalDataTests(unittest.TestCase):
    def test_no_tracked_file_carries_internal_data(self):
        hits, read = scan(ROOT, tracked_files(), EXEMPT)
        self.assertGreater(read, 100, "git ls-files returned too few files to trust this check")
        self.assertEqual([], hits, "Replace with a placeholder:\n" + "\n".join(hits))

    def test_scan_reports_place_and_kind_without_the_value(self):
        address = "host.tscrm" + ".com"
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "page.js").write_bytes(f"one\r\r\ntwo\r\r\n{address}\r\r\n".encode())
            (root / "image.png").write_bytes(b"\0" + address.encode())
            (root / "clean.md").write_text("nothing here", encoding="utf-8")
            names = ["page.js", "image.png", "clean.md", "deleted.md"]
            hits, read = scan(root, names)
            self.assertEqual(["page.js:3 [internal_host]"], hits)
            self.assertEqual(2, read)
            self.assertNotIn(address, "".join(hits))
            self.assertEqual([], scan(root, names, {("page.js", "internal_host")})[0])
            # An exemption covers its own kind, not the whole file.
            self.assertEqual(hits, scan(root, names, {("page.js", "employee_login")})[0])

    def test_each_pattern_matches_its_shape(self):
        # Joined at run time, so this file passes the check it defines.
        samples = {
            "internal_host": [
                "host.tscrm" + ".com",
                "http://" + "ts1-" + "example",
                "https://teamcity" + ".creatio.com/build/1",
                "https://nexus-example.dev" + ".creatio.com",
            ],
            "internal_build_site": ["demo_" + "workbuild" + "1_2", "/product_" + "12345678_0101/"],
            "private_git_host": ["https://example." + "ghe.com/org/repo"],
            "private_document": ["https://example." + "sharepoint.com/x"],
            "ticket_or_wiki_link": [
                "https://example." + "atlassian.net/browse/ABC-1",
                "https://example." + "atlassian.net/wiki/x",
                "https://example." + "atlassian.net/jira/software/projects/ABC",
            ],
            "employee_login": [
                "C:\\Users\\" + "ann.example\\x",
                "C:/Users/" + "ann.example",
                "cwd=/home/" + "ann.example/x",
                "C--Users-" + "a-example-project",
            ],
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
            "C--Users-j-doe-project",
            "src/Users/index.js",
            "docs/users/guide.md",
            "https://example.com/users/guide.md",
            "id_1234567_12345",
            "https://example.atlassian.net/browse/${key}",
        ):
            self.assertEqual([], kinds_in(line), line)

    def test_exemptions_are_live_paths_that_need_one(self):
        for name, kind in EXEMPT:
            hits, _ = scan(ROOT, [name])
            self.assertTrue(any(hit.endswith(f"[{kind}]") for hit in hits), name)


if __name__ == "__main__":
    unittest.main()
