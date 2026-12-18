"""Architecture rules for the skills, reported before they are enforced.

A skill folder holds instructions only. A portable skill names no other skill,
and an engine or a driver names no skill at all. Code stays out of the skill
folders, and Python stays in the installer and the tests.

The gate runs in report mode. Each rule lists its findings as ``path:line`` and
never fails the build. A rule joins ``BLOCKING_RULES`` once its findings reach
zero, and from then on any finding of that rule fails the build.

The rules are checked against today's tree through the path map below. A skill
folder missing from the map is a finding of its own, and every path in the map
is asserted to exist, so the map cannot go stale without a failing test.

Run ``python3 tests/test_architecture_rules.py --report`` to print the findings.
"""

import json
import os
import posixpath
import re
import subprocess
import sys
import tempfile
import unittest
import warnings
from collections import namedtuple
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

Finding = namedtuple("Finding", "rule path line text")

# Path map for today's tree. "portable" skills become wrappers and procedures,
# "retiring" skills become articles and leave the skill set, "toolkit-only"
# skills need a command, a hook or a server from the Toolkit, and a "driver"
# leads the agent through steps. Every class is delivered with the skills today.
PORTABLE_TODAY = frozenset({
    "creatio-schema-naming",
    "creatio-mobile-page-conversion",
    "creatio-branding-orchestrator",
})
RETIRING_TODAY = frozenset({"creatio-ui-guidelines", "classic-ui-expert"})
TOOLKIT_ONLY_TODAY = frozenset({
    "classic-to-freedom-migration",
    "freedom-page-optimizer",
    "creatio-app-orchestrator",
})
TOOLKIT_ONLY_PREFIXES = ("rca-",)
DRIVER_TODAY = frozenset({"_workflow-core"})

# Engine and driver folders today, relative to the repository root.
ENGINE_DIRS_TODAY = (
    "skills/classic-to-freedom-migration/engine",
    "skills/freedom-page-optimizer/engine",
)
DRIVER_DIRS_TODAY = ("skills/_workflow-core",)

# Recorded exemptions of ``engine-or-driver-names-a-skill``: (engine folder, the
# engine folder it imports from, reason). Only a one-line ``import ... from``
# of a file under the second folder, made from a file under the first, is left
# out; any other line that names a skill is still reported. Temporary: the
# move of the optimizer into the Toolkit layout drops the entry, and the reason
# names the follow-up that does it.
SHARED_ENGINE_IMPORTS = (
    (
        "skills/freedom-page-optimizer/engine",
        "skills/classic-to-freedom-migration/engine",
        "decision B (ENG-108326, .ai/specs/freedom-page-optimizer.md): the shared page-quality "
        "modules stay in the migration engine folder, made migration-agnostic, and the optimizer "
        "imports them by relative path until ENG-110681 moves it into toolkit/engines",
    ),
)

CODE_SUFFIXES = frozenset({".mjs", ".js", ".cjs", ".ts", ".py", ".sh", ".ps1"})
JS_SUFFIXES = frozenset({".mjs", ".js", ".cjs", ".ts"})

# Frontmatter keys a skill may carry. The optional ones are allowed, but no
# skill depends on them.
ALLOWED_FRONTMATTER = frozenset({"name", "description", "allowed-tools", "model", "shell"})

PLUGIN_PREFIX = "creatio-ai-app-development-toolkit:"

# Directories the filesystem fallback never walks: version control, linked
# worktrees, dependencies, vendored code, build output and scratch space.
SKIPPED_PARTS = frozenset({
    ".git", ".claude", ".worktrees", "node_modules", "__pycache__", ".venv",
    "vendor", ".tmp-tests", "dist", "build", "output",
})

RULE_CODE = "skill-folder-holds-code"
RULE_TOOLKIT_PATH = "portable-refers-to-toolkit"
RULE_PORTABLE_NAMES = "portable-names-a-skill"
RULE_TOOLKIT_NAMES = "toolkit-only-names-a-non-portable-skill"
RULE_CODE_NAMES = "engine-or-driver-names-a-skill"
RULE_PREFIX = "plugin-prefix-in-delivered-text"
RULE_PARENT = "skill-reaches-outside-its-folder"
RULE_FRONTMATTER = "frontmatter-beyond-optional-fields"
RULE_INLINE = "portable-inline-command"
RULE_GATE = "engine-or-driver-generates-gate"
RULE_PYTHON = "python-outside-installer-and-tests"
RULE_UNCLASSIFIED = "skill-folder-not-in-path-map"

RULE_TEXT = {
    RULE_CODE: "A skill folder holds instructions only; code lives in an engine or a driver.",
    RULE_TOOLKIT_PATH: "A portable skill has no path into the Toolkit layer.",
    RULE_PORTABLE_NAMES: "A portable skill names no other skill.",
    RULE_TOOLKIT_NAMES: "A Toolkit-only skill names only portable skills.",
    RULE_CODE_NAMES: "Engine and driver code and text name no skill.",
    RULE_PREFIX: "No delivered file carries the plugin-qualified skill name.",
    RULE_PARENT: "A skill folder refers to no file outside itself, by parent segment or by root artifact.",
    RULE_FRONTMATTER: "A skill's frontmatter holds name and description, plus the optional keys.",
    RULE_INLINE: "A portable skill runs no inline shell command.",
    RULE_GATE: "Engine and driver output carries no hard-gate or stop text.",
    RULE_PYTHON: "Python appears only in the installer and the tests.",
    RULE_UNCLASSIFIED: "Every skill folder has a class in the path map.",
}

# Rules the gate does not check yet, with the reason. A person or a later change
# covers each of them.
NOT_CHECKED = (
    ("guidelines live only in the knowledge base", "a person judges it in review"),
    ("a skill holds a trigger, a procedure and calls only", "a person judges it in review"),
    ("a skill.json manifest with kind, version and article ids", "the manifest format is not built"),
    ("article ids in manifests exist in the bundle", "needs the manifests first"),
    ("the analysis command makes no change requests", "needs a test site"),
    ("a change to a portable skill comes with a release note", "needs the release build"),
    ("the portable set and the plugins are built from the layers", "needs the build script"),
    ("engines run on Node without outside dependencies", "partly covered by the Python rule"),
    ("decision points instead of gates in skill text", "not yet a script"),
    ("tool names without the server prefix", "not yet a script"),
    ("articles describe the result and hold no steps", "needs the knowledge base"),
    ("a skill with its own server is read-only", "needs the server layout"),
)

# Rules that fail the build. Empty while the gate is in report mode.
BLOCKING_RULES = frozenset()

PARENT_SEGMENT = re.compile(r"(?<![\w./-])(?:\.\./)+")
# Repository-root artifacts, named in prose or in a code span. The file-shaped
# forms only: a bare word such as "runtime" or "context" is not a path.
ROOT_ARTIFACT = re.compile(
    r"(?<![\w./-])(?:AGENTS\.md|CLAUDE\.md|runbooks/[\w.-]+|context/[\w.-]+\.md"
    r"|runtime/[\w./-]+\.(?:py|mjs|js|md)|hooks/[\w./-]+)"
)
INLINE_COMMAND = re.compile(r"!`[^`\n]+`")
TOOLKIT_PATH = re.compile(r"(?<![\w-])toolkit/")
FRONTMATTER_KEY = re.compile(r"^([A-Za-z][\w-]*)\s*:")
IMPORT_FROM = re.compile(r"""^import\b[^"'`]*\bfrom\s+(["'])([^"'`]+)\1\s*;?$""")
STOP_WORD = re.compile(r"\bSTOP\b")
HARD_GATE = re.compile("HARD GATE")
PREFIX_PATTERN = re.compile(re.escape(PLUGIN_PREFIX))


def skill_class(name):
    """The class a skill folder holds in the target layout, from the path map."""
    if name in PORTABLE_TODAY:
        return "portable"
    if name in RETIRING_TODAY:
        return "retiring"
    if name in TOOLKIT_ONLY_TODAY or name.startswith(TOOLKIT_ONLY_PREFIXES):
        return "toolkit-only"
    if name in DRIVER_TODAY:
        return "driver"
    return "unclassified"


def skill_folders(root):
    """Names of the folders directly under ``skills/``."""
    base = root / "skills"
    if not base.is_dir():
        return []
    return sorted(p.name for p in base.iterdir() if p.is_dir() and not p.name.startswith("."))


def in_skipped_directory(rel):
    """True when a directory on the path is one the walk prunes."""
    return any(part in SKIPPED_PARTS for part in rel.split("/")[:-1])


def repo_files(root):
    """Relative posix paths: the tracked files when git answers, else a pruned walk.

    Both branches apply the same directory filter, so the scan covers the same files either way.
    """
    try:
        result = subprocess.run(
            ["git", "-C", str(root), "ls-files", "-z"],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            check=True,
        )
        names = [
            name for name in result.stdout.decode("utf-8").split("\0")
            if name and not in_skipped_directory(name)
        ]
        if names:
            return sorted(names)
    except (OSError, subprocess.SubprocessError):
        pass
    found = []
    for base, directories, names in os.walk(root):
        directories[:] = sorted(d for d in directories if d not in SKIPPED_PARTS)
        for name in names:
            found.append((Path(base) / name).relative_to(root).as_posix())
    return sorted(found)


def delivered_roots(root):
    """The ``plugin_runtime`` entries of the release manifest, or none without one."""
    try:
        manifest = json.loads((root / ".release-manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return ()
    return tuple(manifest.get("plugin_runtime", []))


def is_delivered(rel, roots):
    return any(rel == entry or rel.startswith(entry + "/") for entry in roots)


def in_engine_or_driver(rel):
    return any(rel.startswith(d + "/") for d in ENGINE_DIRS_TODAY + DRIVER_DIRS_TODAY)


def is_recorded_import(finding):
    """True for an import line that an entry of ``SHARED_ENGINE_IMPORTS`` records."""
    match = IMPORT_FROM.match(finding.text)
    if not match:
        return False
    target = posixpath.normpath(posixpath.join(posixpath.dirname(finding.path), match.group(2)))
    return any(
        finding.path.startswith(source + "/") and target.startswith(imported + "/")
        for source, imported, _ in SHARED_ENGINE_IMPORTS
    )


def code_name_findings(rel, text, pattern):
    """Lines of engine or driver code that name a skill, the recorded imports left out."""
    return [f for f in lines_matching(rel, text, pattern, RULE_CODE_NAMES) if not is_recorded_import(f)]


def read_text(root, rel):
    try:
        return (root / rel).read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return None


def name_pattern(names):
    """One regex matching any of the skill names as a whole name, or ``None``."""
    names = sorted(names, key=len, reverse=True)
    if not names:
        return None
    return re.compile(r"(?<![\w-])(?:{0})(?![\w-])".format("|".join(re.escape(n) for n in names)))


def lines_matching(rel, text, pattern, rule):
    """One finding per line of ``text`` that the pattern matches."""
    if pattern is None:
        return []
    found = []
    for number, line in enumerate(text.splitlines(), start=1):
        if pattern.search(line):
            found.append(Finding(rule, rel, number, line.strip()))
    return found


def frontmatter_findings(rel, text):
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return []
    found = []
    for number, line in enumerate(lines[1:], start=2):
        if line.strip() == "---":
            break
        match = FRONTMATTER_KEY.match(line)
        if match and match.group(1) not in ALLOWED_FRONTMATTER:
            found.append(Finding(RULE_FRONTMATTER, rel, number, line.strip()))
    return found


def js_literal_text(text):
    """(line number, text) for each stretch of a string literal in JavaScript source.

    Comments are skipped, so a quote inside prose opens no literal. A template
    literal may run over several lines, and each of its lines is reported.
    """
    found = []
    in_block = False
    in_template = False
    for number, line in enumerate(text.splitlines(), start=1):
        quote = "`" if in_template else None
        chunk = []
        index = 0
        while index < len(line):
            pair = line[index:index + 2]
            char = line[index]
            if in_block:
                if pair == "*/":
                    in_block = False
                    index += 2
                else:
                    index += 1
                continue
            if quote is None:
                if pair == "//":
                    break
                if pair == "/*":
                    in_block = True
                    index += 2
                elif char in "'\"`":
                    quote = char
                    index += 1
                else:
                    index += 1
                continue
            if char == "\\":
                chunk.append(line[index:index + 2])
                index += 2
            elif char == quote:
                found.append((number, "".join(chunk)))
                quote = None
                chunk = []
                index += 1
            else:
                chunk.append(char)
                index += 1
        if quote is not None:
            found.append((number, "".join(chunk)))
        in_template = quote == "`"
    return found


def gate_findings(rel, text):
    """Hard-gate wording anywhere, and the word STOP inside a string literal."""
    lines = text.splitlines()
    numbers = {number for number, line in enumerate(lines, start=1) if HARD_GATE.search(line)}
    for number, literal in js_literal_text(text):
        if STOP_WORD.search(literal):
            numbers.add(number)
    return [Finding(RULE_GATE, rel, number, lines[number - 1].strip()) for number in sorted(numbers)]


def scan(root=ROOT):
    """Every finding in the tree at ``root``, in the order of ``RULE_TEXT``."""
    files = repo_files(root)
    folders = skill_folders(root)
    classes = {folder: skill_class(folder) for folder in folders}
    names = [folder for folder in folders if not folder.startswith("_")]
    portable_names = {name for name in names if classes[name] == "portable"}
    all_names = name_pattern(names)
    roots = delivered_roots(root)
    findings = []

    for folder in folders:
        if classes[folder] == "unclassified":
            findings.append(Finding(RULE_UNCLASSIFIED, "skills/" + folder, 0, "not in the path map"))

    for rel in files:
        if rel.endswith(".py") and not rel.startswith(("installer/", "tests/")):
            findings.append(Finding(RULE_PYTHON, rel, 0, "Python outside the installer and the tests"))

        if is_delivered(rel, roots):
            text = read_text(root, rel)
            if text is not None:
                findings.extend(lines_matching(rel, text, PREFIX_PATTERN, RULE_PREFIX))

        parts = rel.split("/")
        if len(parts) < 3 or parts[0] != "skills":
            continue
        folder = parts[1]
        text = read_text(root, rel)
        if text is None:
            continue

        if Path(rel).suffix in CODE_SUFFIXES:
            findings.append(Finding(RULE_CODE, rel, 0, "code file inside a skill folder"))
            findings.extend(code_name_findings(rel, text, all_names))
            if in_engine_or_driver(rel) and Path(rel).suffix in JS_SUFFIXES:
                findings.extend(gate_findings(rel, text))
            continue

        cls = classes.get(folder, "unclassified")
        findings.extend(lines_matching(rel, text, PARENT_SEGMENT, RULE_PARENT))
        findings.extend(lines_matching(rel, text, ROOT_ARTIFACT, RULE_PARENT))
        if rel =="skills/" + folder + "/SKILL.md":
            findings.extend(frontmatter_findings(rel, text))
        if cls == "driver":
            findings.extend(lines_matching(rel, text, all_names, RULE_CODE_NAMES))
        if cls in ("portable", "retiring"):
            others = name_pattern([name for name in names if name != folder])
            findings.extend(lines_matching(rel, text, others, RULE_PORTABLE_NAMES))
            findings.extend(lines_matching(rel, text, TOOLKIT_PATH, RULE_TOOLKIT_PATH))
            findings.extend(lines_matching(rel, text, INLINE_COMMAND, RULE_INLINE))
        if cls == "toolkit-only":
            allowed = portable_names | {folder}
            findings.extend(lines_matching(
                rel, text, name_pattern([n for n in names if n not in allowed]), RULE_TOOLKIT_NAMES))

    order = {rule: index for index, rule in enumerate(RULE_TEXT)}
    unique = {(f.rule, f.path, f.line): f for f in findings}
    return sorted(unique.values(), key=lambda f: (order[f.rule], f.path, f.line))


def render_report(findings):
    lines = ["Architecture rules, report mode: {0} finding(s)".format(len(findings))]
    for rule, statement in RULE_TEXT.items():
        hits = [f for f in findings if f.rule == rule]
        lines.append("")
        lines.append("{0} [{1}]: {2}".format(rule, len(hits), statement))
        for hit in hits:
            where = hit.path if hit.line == 0 else "{0}:{1}".format(hit.path, hit.line)
            lines.append("  {0}  {1}".format(where, hit.text[:160]))
    lines.append("")
    lines.append("Recorded exemptions of {0}:".format(RULE_CODE_NAMES))
    for source, imported, reason in SHARED_ENGINE_IMPORTS:
        lines.append("  imports from {0} into {1}: {2}".format(source, imported, reason))
    lines.append("")
    lines.append("Not checked by this gate:")
    for name, reason in NOT_CHECKED:
        lines.append("  {0} ({1})".format(name, reason))
    return "\n".join(lines)


def make_repo(test, files, manifest=None):
    """A throwaway tree with the given files, returned as its root."""
    tmp = tempfile.TemporaryDirectory()
    test.addCleanup(tmp.cleanup)
    root = Path(tmp.name)
    for rel, text in files.items():
        target = root / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
    if manifest is not None:
        (root / ".release-manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    return root


def where(findings, rule):
    """(path, line) of each finding of one rule, sorted."""
    return sorted((f.path, f.line) for f in findings if f.rule == rule)


HEADER = "---\nname: {name}\ndescription: Does one thing.\n---\n\n"


def skill(name, body=""):
    return HEADER.format(name=name) + body


class FixtureTests(unittest.TestCase):
    def test_clean_tree_has_no_findings(self):
        root = make_repo(self, {
            "skills/creatio-schema-naming/SKILL.md": skill("creatio-schema-naming", "Steps.\n"),
            "skills/classic-to-freedom-migration/SKILL.md": skill("classic-to-freedom-migration", "Steps.\n"),
            "skills/classic-to-freedom-migration/engine/readme.md": "Engine notes.\n",
        }, manifest={"plugin_runtime": ["skills"]})
        self.assertEqual([], scan(root))

    def test_portable_skill_naming_another_skill_is_reported(self):
        root = make_repo(self, {
            "skills/creatio-schema-naming/SKILL.md": skill(
                "creatio-schema-naming", "Hand over to creatio-mobile-page-conversion.\n"),
            "skills/creatio-mobile-page-conversion/SKILL.md": skill("creatio-mobile-page-conversion"),
        })
        self.assertEqual(
            [("skills/creatio-schema-naming/SKILL.md", 6)],
            where(scan(root), RULE_PORTABLE_NAMES),
        )

    def test_toolkit_only_skill_may_name_a_portable_skill_only(self):
        root = make_repo(self, {
            "skills/classic-to-freedom-migration/SKILL.md": skill(
                "classic-to-freedom-migration",
                "Naming follows creatio-schema-naming.\nColours follow creatio-ui-guidelines.\n"),
            "skills/creatio-schema-naming/SKILL.md": skill("creatio-schema-naming"),
            "skills/creatio-ui-guidelines/SKILL.md": skill("creatio-ui-guidelines"),
        })
        self.assertEqual(
            [("skills/classic-to-freedom-migration/SKILL.md", 7)],
            where(scan(root), RULE_TOOLKIT_NAMES),
        )

    def test_engine_code_naming_a_skill_and_living_in_a_skill_is_reported(self):
        root = make_repo(self, {
            "skills/classic-to-freedom-migration/engine/mapper.mjs":
                "export const hint = 'creatio-ui-guidelines';\n",
            "skills/creatio-ui-guidelines/SKILL.md": skill("creatio-ui-guidelines"),
        })
        findings = scan(root)
        self.assertEqual(
            [("skills/classic-to-freedom-migration/engine/mapper.mjs", 1)],
            where(findings, RULE_CODE_NAMES),
        )
        self.assertEqual(
            [("skills/classic-to-freedom-migration/engine/mapper.mjs", 0)],
            where(findings, RULE_CODE),
        )

    def test_recorded_shared_engine_import_is_left_out_and_nothing_else(self):
        source = "skills/freedom-page-optimizer/engine/"
        root = make_repo(self, {
            source + "apply.mjs": (
                'import { lintPage } from "../../classic-to-freedom-migration/engine/quality.mjs";\n'
                "import { x } from '../../classic-to-freedom-migration/engine/ast.mjs';\n"
                'import { y } from "../../classic-to-freedom-migration/SKILL.md";\n'
                'import { z } from "../../classic-to-freedom-migration/engine/a.mjs"; // creatio-ui-guidelines\n'
                "const hint = 'classic-to-freedom-migration';\n"
            ),
            source + "nested/deep.mjs":
                'import { q } from "../../../classic-to-freedom-migration/engine/quality.mjs";\n',
            "skills/classic-to-freedom-migration/engine/mapper.mjs":
                'import { w } from "../../classic-to-freedom-migration/engine/ast.mjs";\n',
            "skills/classic-to-freedom-migration/SKILL.md": skill("classic-to-freedom-migration"),
            "skills/freedom-page-optimizer/SKILL.md": skill("freedom-page-optimizer"),
            "skills/creatio-ui-guidelines/SKILL.md": skill("creatio-ui-guidelines"),
        })
        self.assertEqual(
            [
                ("skills/classic-to-freedom-migration/engine/mapper.mjs", 1),
                (source + "apply.mjs", 3),
                (source + "apply.mjs", 4),
                (source + "apply.mjs", 5),
            ],
            where(scan(root), RULE_CODE_NAMES),
        )

    def test_driver_hard_gate_and_string_stop_are_reported_but_not_identifiers(self):
        root = make_repo(self, {
            "skills/_workflow-core/driver.mjs": (
                "// HARD GATE here\n"
                "const msg = `Read it. STOP now`;\n"
                "const STOP_REASON = 'x';\n"
                "// STOP in a comment\n"
            ),
        })
        self.assertEqual(
            [("skills/_workflow-core/driver.mjs", 1), ("skills/_workflow-core/driver.mjs", 2)],
            where(scan(root), RULE_GATE),
        )

    def test_frontmatter_key_outside_the_optional_set_is_reported(self):
        root = make_repo(self, {
            "skills/rca-cal-read/SKILL.md": (
                "---\nname: rca-cal-read\ndescription: Reads CAL.\n"
                "required_tools: [x]\n---\n\nSteps.\n"
            ),
        })
        self.assertEqual(
            [("skills/rca-cal-read/SKILL.md", 4)],
            where(scan(root), RULE_FRONTMATTER),
        )

    def test_parent_segment_is_reported_and_own_folder_path_is_not(self):
        root = make_repo(self, {
            "skills/rca-orchestration/SKILL.md": skill(
                "rca-orchestration",
                "See [kb](../rca-knowledge-base/references/a.md).\n"
                "Own file: [b](references/b.md).\n"),
            "skills/rca-knowledge-base/SKILL.md": skill("rca-knowledge-base"),
        })
        self.assertEqual(
            [("skills/rca-orchestration/SKILL.md", 6)],
            where(scan(root), RULE_PARENT),
        )

    def test_root_artifact_named_in_prose_or_code_is_reported_but_a_bare_word_is_not(self):
        root = make_repo(self, {
            "skills/creatio-app-orchestrator/SKILL.md": skill(
                "creatio-app-orchestrator",
                "The directory that contains AGENTS.md is the toolkit root.\n"
                "Read `context/product-telemetry.md` first.\n"
                "A runtime/service exception is a different thing.\n"),
        })
        self.assertEqual(
            [("skills/creatio-app-orchestrator/SKILL.md", 6),
             ("skills/creatio-app-orchestrator/SKILL.md", 7)],
            where(scan(root), RULE_PARENT),
        )

    def test_portable_inline_command_is_reported(self):
        root = make_repo(self, {
            "skills/creatio-branding-orchestrator/SKILL.md": skill(
                "creatio-branding-orchestrator", "Check first: !`git status`.\n"),
        })
        self.assertEqual(
            [("skills/creatio-branding-orchestrator/SKILL.md", 6)],
            where(scan(root), RULE_INLINE),
        )

    def test_python_is_reported_outside_the_installer_and_the_tests(self):
        root = make_repo(self, {
            "runtime/tool.py": "x = 1\n",
            "installer/install.py": "x = 1\n",
            "tests/test_a.py": "x = 1\n",
        })
        self.assertEqual([("runtime/tool.py", 0)], where(scan(root), RULE_PYTHON))

    def test_plugin_prefix_is_reported_only_in_delivered_files(self):
        root = make_repo(self, {
            "skills/creatio-schema-naming/SKILL.md": skill(
                "creatio-schema-naming", "Use " + PLUGIN_PREFIX + "creatio-schema-naming.\n"),
            "tests/notes.md": PLUGIN_PREFIX + "x\n",
        }, manifest={"plugin_runtime": ["skills"]})
        self.assertEqual(
            [("skills/creatio-schema-naming/SKILL.md", 6)],
            where(scan(root), RULE_PREFIX),
        )

    def test_portable_skill_referring_to_the_toolkit_is_reported(self):
        root = make_repo(self, {
            "skills/creatio-schema-naming/SKILL.md": skill(
                "creatio-schema-naming", "The engine lives in toolkit/engines/naming.\n"),
        })
        self.assertEqual(
            [("skills/creatio-schema-naming/SKILL.md", 6)],
            where(scan(root), RULE_TOOLKIT_PATH),
        )

    def test_skill_folder_missing_from_the_path_map_is_reported(self):
        root = make_repo(self, {"skills/brand-new-skill/SKILL.md": skill("brand-new-skill")})
        self.assertEqual(
            [("skills/brand-new-skill", 0)],
            where(scan(root), RULE_UNCLASSIFIED),
        )

    def test_files_outside_the_git_scope_are_not_walked(self):
        root = make_repo(self, {
            "skills/creatio-schema-naming/SKILL.md": skill("creatio-schema-naming"),
            ".claude/worktrees/other/skills/x/SKILL.md": skill("x"),
        })
        files = repo_files(root)
        self.assertIn("skills/creatio-schema-naming/SKILL.md", files)
        self.assertFalse(any(name.startswith(".claude/") for name in files))

    def test_tracked_vendor_files_are_skipped_like_the_walk_skips_them(self):
        root = make_repo(self, {
            "skills/creatio-schema-naming/SKILL.md": skill("creatio-schema-naming"),
            "skills/classic-to-freedom-migration/engine/vendor/acorn.cjs": "const s = 'HARD GATE';\n",
        })
        subprocess.run(["git", "-C", str(root), "init", "-q"], check=True)
        subprocess.run(["git", "-C", str(root), "add", "-A"], check=True)
        files = repo_files(root)
        self.assertIn("skills/creatio-schema-naming/SKILL.md", files)
        self.assertEqual([], [name for name in files if "/vendor/" in name])
        self.assertEqual([], [f for f in scan(root) if "/vendor/" in f.path])


class JsLiteralTests(unittest.TestCase):
    def test_comments_are_skipped(self):
        self.assertEqual(
            [(2, "x")],
            js_literal_text("// it's fine\nconst a = 'x';\n"),
        )

    def test_template_literal_is_reported_line_by_line(self):
        self.assertEqual(
            [(1, "one"), (2, "STOP two")],
            js_literal_text("const t = `one\nSTOP two`;\n"),
        )

    def test_escaped_quote_does_not_close_the_literal(self):
        found = js_literal_text("const s = 'it\\'s';\n")
        self.assertEqual([(1, "it\\'s")], found)

    def test_double_slash_inside_a_template_is_text_not_a_comment(self):
        self.assertEqual(
            [(1, "one"), (2, "// STOP two")],
            js_literal_text("const t = `one\n// STOP two`;\n"),
        )


class RealTreeTests(unittest.TestCase):
    def test_path_map_names_live_folders(self):
        for name in PORTABLE_TODAY | RETIRING_TODAY | TOOLKIT_ONLY_TODAY | DRIVER_TODAY:
            with self.subTest(name=name):
                self.assertTrue((ROOT / "skills" / name).is_dir(), name)
        for directory in ENGINE_DIRS_TODAY + DRIVER_DIRS_TODAY:
            with self.subTest(directory=directory):
                self.assertTrue((ROOT / directory).is_dir(), directory)

    def test_recorded_exemptions_are_live_and_still_used(self):
        names = name_pattern([f for f in skill_folders(ROOT) if not f.startswith("_")])
        files = repo_files(ROOT)
        for source, imported, reason in SHARED_ENGINE_IMPORTS:
            with self.subTest(source=source):
                self.assertTrue(reason.strip())
                self.assertTrue((ROOT / source).is_dir(), source)
                self.assertTrue((ROOT / imported).is_dir(), imported)
                used = [
                    f for rel in files if rel.startswith(source + "/") and Path(rel).suffix in JS_SUFFIXES
                    for f in lines_matching(rel, read_text(ROOT, rel) or "", names, RULE_CODE_NAMES)
                    if is_recorded_import(f)
                ]
                self.assertTrue(used, "no import uses the exemption any more; remove the entry")

    def test_blocking_rules_are_described(self):
        self.assertLessEqual(BLOCKING_RULES, set(RULE_TEXT), BLOCKING_RULES - set(RULE_TEXT))

    def test_scope_reaches_the_skill_tree(self):
        files = repo_files(ROOT)
        self.assertGreater(len(files), 100, "scan scope collapsed")
        self.assertIn("skills/creatio-schema-naming/SKILL.md", files)

    def test_report_mode_does_not_fail_on_findings(self):
        findings = scan(ROOT)
        blocking = [f for f in findings if f.rule in BLOCKING_RULES]
        self.assertEqual([], blocking, render_report(blocking))
        if findings:
            warnings.warn(render_report(findings), UserWarning)


if __name__ == "__main__":
    if "--report" in sys.argv:
        print(render_report(scan(ROOT)))
    else:
        unittest.main()
