"""Architecture rules for the skills, reported before they are enforced.

A skill folder holds instructions only. A portable skill names no other skill,
and an engine or a driver names no skill at all. Code stays out of the skill
folders, and Python stays in the installer and the tests.

The gate runs in report mode. Each rule lists its findings as ``path:line`` and
never fails the build. A rule joins ``BLOCKING_RULES`` once its findings reach
zero, and from then on any finding of that rule fails the build.

The rules are checked against the layered tree through the path map below: the
layer a skill folder sits in gives its class. A folder under ``portable/`` or
``toolkit/`` that is not a known layer is a finding of its own, and every path in
the map is asserted to exist, so the map cannot go stale without a failing test.

Each portable skill carries a ``skill.json`` manifest, and the portable skill set
built from ``portable/`` by ``scripts/build-release.mjs`` is scanned with the same
rules as its sources. The manifests are checked by that script, so the schema has
one validator. Article ids are checked against a clio-knowledge bundle when one is
given with ``--knowledge <manifest.json>`` or ``CLIO_KNOWLEDGE_MANIFEST``.

The Toolkit plugins by domain are cut from the full plugin by
``installer/build_plugin.py``. Each one is built and checked: its skills are the
full plugin's folders, byte for byte, every skill its Toolkit-only skills name
ships with it, the RCA hooks and servers ship only in the RCA plugin, and each
marketplace file lists it.

The RCA agent's skills are synced whole from the RCA team's repository and ship
together in the RCA plugin. So the ``rca-*`` skills the manifest puts in that
plugin may read each other's files by a single ``../rca-<name>/`` segment, name
each other and keep the frontmatter keys in ``RCA_FRONTMATTER``. Every other rule
holds for them, and no other skill shares the exception.

Run ``python3 tests/test_architecture_rules.py --report [--knowledge <file>]`` to
print the findings, and ``--built <dir>`` to check a portable set built before;
``--built`` exits non-zero on a finding of a blocking rule.
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
import warnings
from unittest import mock
from collections import namedtuple
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

Finding = namedtuple("Finding", "rule path line text")

# Path map of the layers. A skill folder is ``<layer>/<name>/``, and its layer
# gives its class: "portable" skills are wrappers and procedures that need only
# clio, "toolkit-only" skills need a command, a hook or a server from the
# Toolkit. "Retiring" skills sit in the Toolkit layer until they become articles
# and leave the skill set. Engines and drivers sit beside the skills, and a
# driver leads the agent through steps. Every class is delivered with the skills
# today, built into one flat ``skills/`` folder.
SKILL_LAYERS = {
    "portable/wrappers": "portable",
    "portable/procedures": "portable",
    "toolkit/skills": "toolkit-only",
}
# A portable procedure may name a portable wrapper: both ship in the portable set.
WRAPPER_LAYER = "portable/wrappers"
PROCEDURE_LAYER = "portable/procedures"
# The generated workflow manifest spells each shipped script by its path inside the
# plugin, which runs through the skill folder the script ships in. The path is where
# the file is, not an instruction to the agent, so that one field may name the skill.
WORKFLOW_MANIFEST = "toolkit/drivers/workflow-core/workflows.json"
WORKFLOW_SCRIPT_FIELD = re.compile(r'^\s*"script":\s*"skills/[\w-]+/[\w.-]+\.workflow\.js",?\s*$')
# Python that never reaches a user: the local developer rebuild and a CI gate.
# Named one by one, so any other Python outside the installer and the tests is a finding.
PYTHON_TOOLING = frozenset({"scripts/build_dev_toolchain.py", "scripts/sonar_new_issues_gate.py"})
RETIRING_TODAY = frozenset({"classic-ui-expert"})
ENGINE_ROOT = "toolkit/engines"
DRIVER_ROOT = "toolkit/drivers"
# Folders of the Toolkit layer that hold no skills.
OTHER_LAYERS = frozenset({ENGINE_ROOT, DRIVER_ROOT, "toolkit/hooks", "toolkit/mcp"})
LAYER_ROOTS = ("portable", "toolkit")
# An engine's own tests sit in ``<engine>/tests/`` and are not engine code.
ENGINE_TESTS = "tests"

CODE_SUFFIXES = frozenset({".mjs", ".js", ".cjs", ".ts", ".py", ".sh", ".ps1"})
JS_SUFFIXES = frozenset({".mjs", ".js", ".cjs", ".ts"})

# Frontmatter keys a skill may carry. The optional ones are allowed, but no
# skill depends on them.
ALLOWED_FRONTMATTER = frozenset({"name", "description", "allowed-tools", "model", "shell"})
# Keys the RCA skills of the RCA plugin keep on top of those.
RCA_FRONTMATTER = frozenset({"required_tools", "supported_modes", "user-invocable"})
RCA_SKILL_PREFIX = "rca-"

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
RULE_MANIFEST = "portable-skill-manifest"
RULE_ARTICLE = "manifest-articles-off-skill-or-bundle"
RULE_DECISION = "manifest-decision-points-off-skill"
RULE_SKILL_GATE = "skill-sets-its-own-gate"
RULE_BUILT = "portable-set-not-built-from-the-layer"
RULE_PLUGIN = "plugin-not-built-from-the-layers"
RULE_RCA = "rca-runtime-outside-the-rca-plugin"
RULE_MARKETPLACE = "marketplace-misses-a-plugin"

BUILD_SCRIPT = ROOT / "scripts" / "build-release.mjs"
KNOWLEDGE_ENV = "CLIO_KNOWLEDGE_MANIFEST"
# The class of a built skill folder, from the kind in its skill.json.
KIND_CLASS = {"wrapper": "portable", "procedure": "portable", "toolkit-only": "toolkit-only"}
BUILT_PREFIX = "<built>/"
FULL_PLUGIN_PREFIX = "<full plugin>/"
RELEASE_BRANCH_PREFIX = "<release branch>/"
# The domain plugins: their host manifests, the one that alone may ship the RCA runtime, and the marketplace files.
PLUGIN_HOST_MANIFESTS = (".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".github/plugin/plugin.json")
# The full plugin and the release branch tree also ship a Cursor manifest.
FULL_PLUGIN_HOST_MANIFESTS = PLUGIN_HOST_MANIFESTS + (".cursor-plugin/plugin.json",)
# Claude Code loads this hooks file of a plugin without a manifest naming it.
PLUGIN_HOOKS_FILE = "hooks/hooks.json"
PLUGIN_ROOT_PATH = re.compile(r"\$\{CLAUDE_PLUGIN_ROOT\}/([^\"'\s]+)")
RCA_PLUGIN = "rca"
RCA_SERVERS = frozenset({"rca-creatio-http", "rca-files"})
RCA_RUNTIME = ("hooks/hooks.json", "modules/rca/hooks", "modules/rca/mcp", "modules/rca/scripts")
MARKETPLACE_FILES = (
    ".claude-plugin/marketplace.json",
    ".agents/plugins/marketplace.json",
    ".github/plugin/marketplace.json",
)
SKILL_FOLDER_PATH = re.compile(r"\bskills/([A-Za-z0-9_][A-Za-z0-9_.-]*)/")
REPOSITORY = "Creatio-Platform/creatio-ai-app-development-toolkit"
REPOSITORY_URL = "https://github.com/" + REPOSITORY + ".git"

RULE_TEXT = {
    RULE_CODE: "A skill folder holds instructions only; code lives in an engine or a driver.",
    RULE_TOOLKIT_PATH: "A portable skill has no path into the Toolkit layer.",
    RULE_PORTABLE_NAMES: "A portable skill names no other skill; a portable procedure may name a portable wrapper.",
    RULE_TOOLKIT_NAMES: "A Toolkit-only skill names only portable skills.",
    RULE_CODE_NAMES: "Engine and driver code and text name no skill; the script path of the generated workflow manifest may.",
    RULE_PREFIX: "No delivered file carries the plugin-qualified skill name.",
    RULE_PARENT: "A skill folder refers to no file outside itself, by parent segment or by root artifact.",
    RULE_FRONTMATTER: "A skill's frontmatter holds name and description, plus the optional keys.",
    RULE_INLINE: "A portable skill runs no inline shell command.",
    RULE_GATE: "Engine and driver output carries no hard-gate or stop text.",
    RULE_PYTHON: "Python appears only in the installer and the tests, and in the named developer and CI scripts.",
    RULE_UNCLASSIFIED: "Every folder of the layers is one the path map knows.",
    RULE_MANIFEST: "A portable skill has a skill.json that matches the schema, its name and its folder.",
    RULE_ARTICLE: "A manifest lists exactly the articles the skill reads, and each one is in the current clio-knowledge bundle.",
    RULE_DECISION: "A manifest lists exactly the decision points the skill names, each with two options or more.",
    RULE_SKILL_GATE: "A skill names decision points; it sets no gate of its own and does not say how the host asks.",
    RULE_BUILT: "The portable skill set is built from portable/ alone, one folder per portable skill.",
    RULE_PLUGIN: "Each Toolkit plugin is cut from the full plugin and carries every skill its Toolkit-only skills name; "
                 "every built tree holds each path its host manifests and hook commands name.",
    RULE_RCA: "The RCA hooks and MCP servers ship whole in the RCA plugin, without clio, and in no other plugin.",
    RULE_MARKETPLACE: "Every marketplace file lists each plugin once, by a release sub-folder on main and by relative path on the release branch.",
}

# Rules the gate does not check yet, with the reason. A person or a later change
# covers each of them.
NOT_CHECKED = (
    ("guidelines live only in the knowledge base", "a person judges it in review"),
    ("a skill holds a trigger, a procedure and calls only", "a person judges it in review"),
    ("a skill.json manifest for a Toolkit-only skill", "no Toolkit-only skill has one yet"),
    ("the analysis command makes no change requests", "needs a test site"),
    ("a change to a portable skill comes with a release note", "needs the release build"),
    ("engines run on Node without outside dependencies", "partly covered by the Python rule"),
    ("tool names without the server prefix", "not yet a script"),
    ("every tool a decision point's `before` names exists in clio", "the build has no catalog of clio's tools"),
    ("articles describe the result and hold no steps", "waits for the clio-knowledge release that moves the mobile steps out"),
    ("a skill with its own server is read-only", "needs the server layout"),
)

# Rules that fail the build: each one has reached zero findings.
BLOCKING_RULES = frozenset({
    RULE_FRONTMATTER,
    RULE_PARENT,
    RULE_CODE,
    RULE_GATE,
    RULE_TOOLKIT_PATH,
    RULE_UNCLASSIFIED,
    RULE_MANIFEST,
    RULE_ARTICLE,
    RULE_DECISION,
    RULE_SKILL_GATE,
    RULE_BUILT,
    RULE_PLUGIN,
    RULE_RCA,
    RULE_MARKETPLACE,
    RULE_PREFIX,
    RULE_INLINE,
    RULE_PYTHON,
})

PARENT_SEGMENT = re.compile(r"(?<![\w.-])(?:\.\./)+")
# One parent segment into an ``rca-*`` folder: how an RCA skill reaches a sibling RCA skill.
RCA_SIBLING_PATH = re.compile(r"(?<![\w.-])\.\./(rca-[A-Za-z0-9_-]+)/")
# Repository-root artifacts, named in prose or in a code span. The file-shaped
# forms only: a bare word such as "runtime" or "context" is not a path.
ROOT_ARTIFACT = re.compile(
    r"(?<![\w./-])(?:AGENTS\.md|CLAUDE\.md|runbooks/[\w.-]+|context/[\w.-]+\.md"
    r"|runtime/[\w./-]+\.(?:py|mjs|js|md)|hooks/[\w./-]+)"
)
INLINE_COMMAND = re.compile(r"!`[^`\n]+`")
TOOLKIT_PATH = re.compile(r"(?<![\w-])toolkit/")
FRONTMATTER_KEY = re.compile(r"^([A-Za-z][\w-]*)\s*:")
STOP_WORD = re.compile(r"\bSTOP\b")
HARD_GATE = re.compile("HARD GATE")
# A named gate ("Gate M"), a hard stop or gate, or an order to end the turn: the host owns how a decision is asked.
SKILL_GATE = re.compile(r"\bGate [A-Z]\b|\bHARD (?:GATE|STOP)\b|\bEND THE TURN\b")
PREFIX_PATTERN = re.compile(re.escape(PLUGIN_PREFIX))


def skill_class(layer, name):
    """The class a skill folder holds, from its layer in the path map."""
    cls = SKILL_LAYERS.get(layer, "unclassified")
    if cls == "toolkit-only" and name in RETIRING_TODAY:
        return "retiring"
    return cls


def skill_folders(root):
    """``(layer, name)`` of each folder directly under a skill layer."""
    found = []
    for layer in SKILL_LAYERS:
        base = root / layer
        if base.is_dir():
            found.extend((layer, p.name) for p in base.iterdir() if p.is_dir() and not p.name.startswith("."))
    return sorted(found)


def unknown_layers(root):
    """Folders directly under a layer root that the path map does not know."""
    known = set(SKILL_LAYERS) | OTHER_LAYERS
    found = []
    for top in LAYER_ROOTS:
        base = root / top
        if base.is_dir():
            found.extend(
                top + "/" + p.name for p in base.iterdir()
                if p.is_dir() and not p.name.startswith(".") and top + "/" + p.name not in known
            )
    return sorted(found)


def skill_location(rel):
    """``(layer, name)`` when ``rel`` is a file inside a skill folder, else ``None``."""
    for layer in SKILL_LAYERS:
        prefix = layer + "/"
        if rel.startswith(prefix):
            rest = rel[len(prefix):].split("/")
            if len(rest) >= 2:
                return layer, rest[0]
    return None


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
    """The delivered source paths: ``plugin_runtime`` entries and the sources they are built from."""
    try:
        manifest = json.loads((root / ".release-manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return ()
    sources = manifest.get("sources") or {}
    return tuple(manifest.get("plugin_runtime", [])) + tuple(sources.values())


def is_delivered(rel, roots):
    return any(rel == entry or rel.startswith(entry + "/") for entry in roots)


def in_engine_or_driver(rel):
    """True for engine and driver files, an engine's own tests left out."""
    parts = rel.split("/")
    if rel.startswith(DRIVER_ROOT + "/"):
        return len(parts) >= 4
    if rel.startswith(ENGINE_ROOT + "/"):
        return len(parts) >= 4 and parts[3] != ENGINE_TESTS
    return False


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


def parent_findings(rel, text, siblings=frozenset()):
    """Lines that leave the skill folder by a parent segment; one ``../`` into a folder of ``siblings`` is left out."""
    found = []
    for number, line in enumerate(text.splitlines(), start=1):
        rest = RCA_SIBLING_PATH.sub(lambda m: "" if m.group(1) in siblings else m.group(0), line)
        if PARENT_SEGMENT.search(rest):
            found.append(Finding(RULE_PARENT, rel, number, line.strip()))
    return found


def rca_skills(root, folders):
    """The Toolkit-only ``rca-*`` skills of ``folders`` that the manifest ships in the RCA plugin."""
    try:
        listed = json.loads((root / ".release-manifest.json").read_text(encoding="utf-8"))["plugins"][RCA_PLUGIN]
    except (OSError, ValueError, KeyError, TypeError):
        return frozenset()
    return frozenset(
        name for layer, name in folders
        if name.startswith(RCA_SKILL_PREFIX) and skill_class(layer, name) == "toolkit-only"
        and "skills/" + name in listed
    )


def lines_matching(rel, text, pattern, rule):
    """One finding per line of ``text`` that the pattern matches."""
    if pattern is None:
        return []
    found = []
    for number, line in enumerate(text.splitlines(), start=1):
        if pattern.search(line):
            found.append(Finding(rule, rel, number, line.strip()))
    return found


def frontmatter_findings(rel, text, allowed=ALLOWED_FRONTMATTER):
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return []
    found = []
    for number, line in enumerate(lines[1:], start=2):
        if line.strip() == "---":
            break
        match = FRONTMATTER_KEY.match(line)
        if match and match.group(1) not in allowed:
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


def scan(root=ROOT, knowledge=None):
    """Every finding in the tree at ``root``, in the order of ``RULE_TEXT``."""
    files = repo_files(root)
    folders = skill_folders(root)
    classes = {folder: skill_class(*folder) for folder in folders}
    names = sorted({name for _, name in folders})
    portable_names = {name for (_, name), cls in classes.items() if cls == "portable"}
    all_names = name_pattern(names)
    rca = rca_skills(root, folders)
    wrappers = frozenset(name for layer, name in folders if layer == WRAPPER_LAYER)
    roots = delivered_roots(root)
    findings = []

    for layer in unknown_layers(root):
        findings.append(Finding(RULE_UNCLASSIFIED, layer, 0, "not in the path map"))

    for rel in files:
        if rel.endswith(".py") and not rel.startswith(("installer/", "tests/")) and rel not in PYTHON_TOOLING:
            findings.append(Finding(RULE_PYTHON, rel, 0, "Python outside the installer and the tests"))

        if is_delivered(rel, roots):
            text = read_text(root, rel)
            if text is not None:
                findings.extend(lines_matching(rel, text, PREFIX_PATTERN, RULE_PREFIX))

        if in_engine_or_driver(rel):
            text = read_text(root, rel)
            if text is not None:
                findings.extend(code_name_findings(rel, text, all_names))
                if Path(rel).suffix in JS_SUFFIXES:
                    findings.extend(gate_findings(rel, text))
            continue

        location = skill_location(rel)
        if location is None:
            continue
        layer, folder = location
        text = read_text(root, rel)
        cls = classes.get(location, "unclassified")
        may_name = wrappers if layer == PROCEDURE_LAYER else frozenset()
        findings.extend(skill_file_findings(
            rel, rel, text, layer, folder, cls, names, portable_names, rca, may_name))

    findings.extend(manifest_findings(root, knowledge))
    return ordered(findings)


def ordered(findings):
    order = {rule: index for index, rule in enumerate(RULE_TEXT)}
    unique = {(f.rule, f.path, f.line, f.text): f for f in findings}
    return sorted(unique.values(), key=lambda f: (order[f.rule], f.path, f.line, f.text))


def code_name_findings(rel, text, pattern):
    """Engine and driver lines that name a skill; the workflow manifest's script paths are left out."""
    found = lines_matching(rel, text, pattern, RULE_CODE_NAMES)
    if rel != WORKFLOW_MANIFEST:
        return found
    return [f for f in found if not WORKFLOW_SCRIPT_FIELD.match(text.splitlines()[f.line - 1])]


def skill_file_findings(rel, shown, text, layer, folder, cls, names, portable_names, rca=frozenset(),
                        may_name=frozenset()):
    """The findings of one file inside a skill folder, reported under ``shown``.

    A code file is a finding by its suffix alone, so one that is not UTF-8 text is
    still caught; ``text`` is ``None`` for such a file. ``rca`` holds the RCA skills
    of the RCA plugin, which reach and name each other. ``may_name`` holds the
    portable wrappers a portable procedure may name.
    """
    siblings = rca if folder in rca else frozenset()
    findings = []
    if Path(rel).suffix in CODE_SUFFIXES:
        findings.append(Finding(RULE_CODE, shown, 0, "code file inside a skill folder"))
        if text is not None:
            findings.extend(lines_matching(shown, text, name_pattern(names), RULE_CODE_NAMES))
        return findings
    if text is None:
        return findings
    findings.extend(parent_findings(shown, text, siblings))
    findings.extend(lines_matching(shown, text, ROOT_ARTIFACT, RULE_PARENT))
    findings.extend(lines_matching(shown, text, SKILL_GATE, RULE_SKILL_GATE))
    if rel == layer + "/" + folder + "/SKILL.md":
        findings.extend(frontmatter_findings(
            shown, text, ALLOWED_FRONTMATTER | RCA_FRONTMATTER if siblings else ALLOWED_FRONTMATTER))
    if cls in ("portable", "retiring"):
        others = name_pattern([name for name in names if name != folder and name not in may_name])
        findings.extend(lines_matching(shown, text, others, RULE_PORTABLE_NAMES))
        findings.extend(lines_matching(shown, text, TOOLKIT_PATH, RULE_TOOLKIT_PATH))
        findings.extend(lines_matching(shown, text, INLINE_COMMAND, RULE_INLINE))
    if cls == "toolkit-only":
        allowed = portable_names | {folder} | siblings
        findings.extend(lines_matching(
            shown, text, name_pattern([n for n in names if n not in allowed]), RULE_TOOLKIT_NAMES))
    return findings


def option_value(argv, flag):
    """The value after ``flag``; a flag with no value stops with a usage error."""
    position = list(argv).index(flag) + 1
    if position >= len(argv) or argv[position].startswith("--"):
        raise SystemExit("{0} needs a value".format(flag))
    return argv[position]


def knowledge_file(argv=()):
    """The clio-knowledge manifest given on the command line or in the environment, else ``None``."""
    if "--knowledge" in argv:
        return option_value(argv, "--knowledge")
    return os.environ.get(KNOWLEDGE_ENV) or None


def run_build_script(*args):
    """Run ``scripts/build-release.mjs`` with Node; a missing Node fails loudly, never skips a rule."""
    node = shutil.which("node")
    if node is None:
        raise RuntimeError("node is needed to check the skill manifests and build the portable skill set")
    return subprocess.run(
        [node, str(BUILD_SCRIPT), *args],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False,
    )


def manifest_findings(root, knowledge=None):
    """The build script's manifest problems as findings: one schema check, in the script."""
    args = ["--check", "--json", "--root", str(root)]
    if knowledge:
        args += ["--knowledge", str(knowledge)]
    result = run_build_script(*args)
    try:
        problems = json.loads(result.stdout.decode("utf-8"))["problems"]
    except (ValueError, KeyError):
        raise RuntimeError("build-release.mjs --check failed: " + result.stderr.decode("utf-8", "replace"))
    rules = {"manifest": RULE_MANIFEST, "article": RULE_ARTICLE, "decision": RULE_DECISION}
    return [Finding(rules[p["rule"]], p["path"], 0, p["text"]) for p in problems]


def build_portable_set(root, out, knowledge=None):
    """Build the portable skill set of ``root`` into ``out``; a failed build is a finding."""
    args = ["--root", str(root), "--out", str(out)]
    if knowledge:
        args += ["--knowledge", str(knowledge)]
    result = run_build_script(*args)
    if result.returncode != 0:
        return [Finding(RULE_BUILT, "scripts/build-release.mjs", 0,
                        "build failed: " + result.stderr.decode("utf-8", "replace").strip())]
    return []


def built_set_findings(out, knowledge=None):
    """The build script's check of a built set: layout, manifests, articles, index fields and folder hashes."""
    args = ["--check-built", str(out), "--json"]
    if knowledge:
        args += ["--knowledge", str(knowledge)]
    result = run_build_script(*args)
    try:
        problems = json.loads(result.stdout.decode("utf-8"))["problems"]
    except (ValueError, KeyError):
        raise RuntimeError("build-release.mjs --check-built failed: " + result.stderr.decode("utf-8", "replace"))
    return [Finding(RULE_BUILT, BUILT_PREFIX + p["path"], 0, p["text"]) for p in problems]


def scan_built(out, source_root=ROOT, knowledge=None):
    """Every finding in a built portable skill set, with the rules the sources are held to.

    The build script checks the set itself: index.json and skills/ only, a SKILL.md
    and a valid portable skill.json in each skill folder, and an index that lists
    exactly those folders with their manifest fields and hashes. Here the set must
    hold exactly the portable skills of the source tree, each folder the same files
    with the same bytes as its source, so an empty, partial or altered build cannot
    pass, and every built file is scanned with the source
    rules. A built skill's class comes from the kind in its ``skill.json``, and the
    skill names are the source tree's, so a built skill that names a Toolkit skill
    is caught.
    """
    out = Path(out)
    findings = built_set_findings(out, knowledge)
    source_folders = skill_folders(source_root)
    portable_names = {name for layer, name in source_folders if skill_class(layer, name) == "portable"}
    skills_dir = out / "skills"
    built = sorted(p.name for p in skills_dir.iterdir() if p.is_dir()) if skills_dir.is_dir() else []
    names = sorted({name for _, name in source_folders} | set(built))
    if not portable_names or built != sorted(portable_names):
        findings.append(Finding(RULE_BUILT, BUILT_PREFIX + "skills", 0,
                                "built {0}, the portable layer holds {1}".format(built, sorted(portable_names))))

    layers = {name: layer for layer, name in source_folders}
    for name in sorted(set(built) & portable_names):
        findings.extend(copy_findings(Path(source_root) / layers[name] / name, skills_dir / name, name))

    classes = {}
    kinds = {}
    for name in built:
        try:
            kind = json.loads((skills_dir / name / "skill.json").read_text(encoding="utf-8")).get("kind")
        except (OSError, ValueError, AttributeError):
            kind = None
        kinds[name] = kind
        classes[name] = KIND_CLASS.get(kind, "unclassified")
    wrappers = frozenset(name for name, kind in kinds.items() if kind == "wrapper")

    for base, directories, files in os.walk(out):
        directories.sort()
        for file_name in sorted(files):
            rel = (Path(base) / file_name).relative_to(out).as_posix()
            shown = BUILT_PREFIX + rel
            text = read_text(out, rel)
            if rel.endswith(".py"):
                findings.append(Finding(RULE_PYTHON, shown, 0, "Python in the portable skill set"))
            if text is not None:
                findings.extend(lines_matching(shown, text, PREFIX_PATTERN, RULE_PREFIX))
            parts = rel.split("/")
            if len(parts) >= 3 and parts[0] == "skills":
                may_name = wrappers if kinds.get(parts[1]) == "procedure" else frozenset()
                findings.extend(skill_file_findings(
                    rel, shown, text, "skills", parts[1], classes.get(parts[1], "unclassified"),
                    names, portable_names, may_name=may_name))
    return ordered(findings)


def build_plugin_module():
    sys.path.insert(0, str(ROOT / "installer"))
    try:
        import build_plugin
    finally:
        sys.path.pop(0)
    return build_plugin


def files_under(base):
    """Relative posix paths of every file under ``base``."""
    found = []
    for path_base, directories, names in os.walk(base):
        directories.sort()
        found.extend((Path(path_base) / name).relative_to(base).as_posix() for name in sorted(names))
    return found


def same_tree(left, right):
    """True when two folders hold the same files with the same bytes."""
    names = files_under(left)
    if names != files_under(right):
        return False
    return all((left / n).read_bytes() == (right / n).read_bytes() for n in names)


def server_names(data):
    """Server names of one MCP configuration, wrapped in ``mcpServers`` or not."""
    if not isinstance(data, dict):
        return set()
    servers = data["mcpServers"] if isinstance(data.get("mcpServers"), dict) else data
    return {name for name, value in servers.items() if isinstance(value, dict) and ("command" in value or "url" in value)}


def host_servers(plugin, host):
    """The MCP servers one host loads from a built plugin, by name.

    Every host loads the configuration its manifest names in ``mcpServers``, a
    path or inline; Claude Code also loads ``.mcp.json`` at the plugin root.
    """
    loaded = [plugin / ".mcp.json"] if host == ".claude-plugin/plugin.json" else []
    configs = []
    try:
        manifest = json.loads((plugin / host).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        manifest = {}
    servers = manifest.get("mcpServers") if isinstance(manifest, dict) else None
    if isinstance(servers, str):
        loaded.append(plugin / servers)
    elif isinstance(servers, dict):
        configs.append({"mcpServers": servers})
    for path in loaded:
        try:
            configs.append(json.loads(path.read_text(encoding="utf-8")))
        except (OSError, ValueError):
            continue
    found = {}
    for data in configs:
        names = server_names(data)
        if names:
            servers = data["mcpServers"] if isinstance(data.get("mcpServers"), dict) else data
            found.update((name, servers[name]) for name in names)
    return found


def host_server_names(plugin, host):
    """Server names of the MCP configurations one host loads from a built plugin."""
    return set(host_servers(plugin, host))


def mcp_server_names(plugin):
    """Server names of every MCP configuration any host loads from a built plugin."""
    return set().union(*(host_server_names(plugin, host) for host in PLUGIN_HOST_MANIFESTS))


def hook_command_paths(value):
    """The plugin-relative paths the ``${CLAUDE_PLUGIN_ROOT}`` hook commands inside ``value`` run."""
    if isinstance(value, dict):
        found = []
        for key, item in value.items():
            if key == "command" and isinstance(item, str):
                found.extend(PLUGIN_ROOT_PATH.findall(item))
            else:
                found.extend(hook_command_paths(item))
        return found
    if isinstance(value, list):
        return [path for item in value for path in hook_command_paths(item)]
    return []


def manifest_paths(manifest):
    """The relative paths a host manifest names for its skills, servers, hooks and rules, and its hook commands run."""
    found = []
    for key in ("skills", "mcpServers", "hooks", "rules"):
        values = manifest.get(key)
        for value in values if isinstance(values, list) else [values]:
            if isinstance(value, str):
                found.append(value)
    found.extend(hook_command_paths(manifest.get("hooks")))
    return found


def missing_path_findings(tree, where, hosts):
    """A finding for each path a host manifest of the built ``tree`` names, or its hooks file runs, that the tree lacks.

    A host manifest the tree does not ship is skipped: which hosts a tree ships is
    checked elsewhere. Only built trees are checked, never the source checkout,
    whose manifests name paths only the build puts in place.
    """
    findings = []
    for host in hosts:
        try:
            manifest = json.loads((tree / host).read_text(encoding="utf-8"))
        except OSError:
            continue
        except ValueError:
            findings.append(Finding(RULE_PLUGIN, where + host, 0, "no readable host manifest"))
            continue
        for named in manifest_paths(manifest):
            if not (tree / named).exists():
                findings.append(Finding(RULE_PLUGIN, where + host, 0, "names a missing path " + named))
    try:
        hooks = json.loads((tree / PLUGIN_HOOKS_FILE).read_text(encoding="utf-8"))
    except OSError:
        hooks = None
    except ValueError:
        hooks = None
        findings.append(Finding(RULE_PLUGIN, where + PLUGIN_HOOKS_FILE, 0, "not readable JSON"))
    for named in hook_command_paths(hooks):
        if not (tree / named).exists():
            findings.append(Finding(RULE_PLUGIN, where + PLUGIN_HOOKS_FILE, 0, "runs a missing path " + named))
    return findings


def marketplace_sources(tree):
    """``{(marketplace file, plugin name): source}`` of the three marketplace files, and the names listed twice."""
    found = {}
    twice = []
    for rel in MARKETPLACE_FILES:
        try:
            catalog = json.loads((tree / rel).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        for entry in catalog.get("plugins", []):
            if isinstance(entry, dict):
                if (rel, entry.get("name")) in found:
                    twice.append((rel, entry.get("name")))
                found[(rel, entry.get("name"))] = entry.get("source")
    return found, twice


def release_sub_folder(rel, source, folder):
    """True for a source that reads ``folder`` of the repository at the ``release`` branch."""
    # A sha pin wins over the ref, and a commit before the split has no plugin folder.
    if not isinstance(source, dict) or source.get("ref") != "release" or source.get("path") != folder or "sha" in source:
        return False
    if rel == ".github/plugin/marketplace.json":
        return source.get("source") == "github" and source.get("repo") == REPOSITORY
    return source.get("source") == "git-subdir" and source.get("url") == REPOSITORY_URL


def plugin_findings(root=ROOT):
    """Build the Toolkit plugins of ``root`` and check them and the marketplace files.

    A plugin's skills come from the full plugin unchanged, so the rules the sources
    are held to cover them. Here: the build succeeds, every skill is in some plugin,
    a Toolkit-only skill finds each skill it names in its own plugin, every host
    manifest of a plugin has its name and the Toolkit version, every path the host
    manifests and hook commands of each built tree name (the domain plugins, the
    full plugin, the release branch tree) is in that tree, the RCA runtime stays in
    the RCA plugin, and the marketplace files list every plugin.
    """
    build_plugin = build_plugin_module()
    findings = []
    source_folders = skill_folders(root)
    classes = {name: skill_class(layer, name) for layer, name in source_folders}
    names = sorted(classes)
    try:
        version = json.loads((root / ".claude-plugin/plugin.json").read_text(encoding="utf-8"))["version"]
    except (OSError, ValueError, KeyError):
        version = None
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        try:
            domains = build_plugin.plugin_domains(root)
            full = build_plugin.assemble(root, tmp / "full", runtime_only=True)
            build_plugin.assemble_plugins(root, full, tmp / "plugins")
        except (RuntimeError, OSError, ValueError) as error:
            return [Finding(RULE_PLUGIN, "installer/build_plugin.py", 0, "build failed: {0}".format(error))]
        try:
            branch = build_plugin.assemble(root, tmp / "branch", release_branch=True)
        except (RuntimeError, OSError, ValueError) as error:
            branch = None
            findings.append(Finding(RULE_MARKETPLACE, "installer/build_plugin.py", 0,
                                    "release branch build failed: {0}".format(error)))
        if not domains:
            return [Finding(RULE_PLUGIN, ".release-manifest.json", 0, "no plugins")]

        shipped = set()
        plugin_names = {}
        for domain in domains:
            plugin = tmp / "plugins" / domain
            where = "<plugin {0}>/".format(domain)
            skills = sorted(p.name for p in (plugin / "skills").iterdir() if p.is_dir()) \
                if (plugin / "skills").is_dir() else []
            shipped |= set(skills)
            for name in skills:
                if not same_tree(plugin / "skills" / name, full / "skills" / name):
                    findings.append(Finding(RULE_PLUGIN, where + "skills/" + name, 0, "differs from the full plugin"))
                if classes.get(name) != "toolkit-only":
                    continue
                others = name_pattern([n for n in names if n != name and n not in skills])
                for rel in files_under(plugin / "skills" / name):
                    text = read_text(plugin / "skills" / name, rel)
                    if text is None:
                        continue
                    for folder in sorted(set(SKILL_FOLDER_PATH.findall(text))):
                        if (full / "skills" / folder).is_dir() and not (plugin / "skills" / folder).is_dir():
                            findings.append(Finding(RULE_PLUGIN, where + "skills/" + name + "/" + rel, 0,
                                                    "names skills/{0}/, which the plugin lacks".format(folder)))
                    if others is not None:
                        findings.extend(f._replace(text="names a skill the plugin lacks: " + f.text) for f in
                                        lines_matching(where + "skills/" + name + "/" + rel, text, others, RULE_PLUGIN))
            if domain != RCA_PLUGIN:
                for name in sorted(n for n, c in classes.items() if c == "portable" and n not in skills):
                    findings.append(Finding(RULE_PLUGIN, where + "skills", 0, "lacks the portable skill " + name))
            plugin_names[domain] = None
            for host in PLUGIN_HOST_MANIFESTS:
                try:
                    manifest = json.loads((plugin / host).read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    findings.append(Finding(RULE_PLUGIN, where + host, 0, "no readable host manifest"))
                    continue
                plugin_names[domain] = plugin_names[domain] or manifest.get("name")
                if manifest.get("name") != plugin_names[domain]:
                    findings.append(Finding(RULE_PLUGIN, where + host, 0, "name is not {0}".format(plugin_names[domain])))
                if manifest.get("version") != version:
                    findings.append(Finding(RULE_PLUGIN, where + host, 0, "version is not {0}".format(version)))
            findings.extend(missing_path_findings(plugin, where, PLUGIN_HOST_MANIFESTS))

            if domain == RCA_PLUGIN:
                for rel in RCA_RUNTIME:
                    if not (plugin / rel).exists():
                        findings.append(Finding(RULE_RCA, where + rel, 0, "the RCA plugin lacks it"))
                        continue
                    if (full / rel).is_dir():
                        for missing in sorted(set(files_under(full / rel)) - set(files_under(plugin / rel))):
                            findings.append(Finding(RULE_RCA, where + rel + "/" + missing, 0, "the RCA plugin lacks it"))
                for host in PLUGIN_HOST_MANIFESTS:
                    defined = host_servers(plugin, host)
                    servers = set(defined)
                    for server in sorted(RCA_SERVERS - servers):
                        findings.append(Finding(RULE_RCA, where + host, 0, "loads no MCP server " + server))
                    in_full = host_servers(full, host)
                    for server in sorted(RCA_SERVERS & servers):
                        if defined[server] != in_full.get(server):
                            findings.append(Finding(RULE_RCA, where + host, 0,
                                                    "MCP server {0} is not as the full plugin defines it".format(server)))
                    for server in sorted(s for s in servers if not s.startswith("rca-")):
                        findings.append(Finding(RULE_RCA, where + host, 0,
                                                "MCP server {0} in the read-only RCA plugin".format(server)))
            else:
                for host in PLUGIN_HOST_MANIFESTS:
                    if "clio" not in host_server_names(plugin, host):
                        findings.append(Finding(RULE_PLUGIN, where + host, 0, "loads no MCP server clio"))
                for rel in files_under(plugin):
                    if rel.startswith("modules/rca/") or rel == "hooks/hooks.json":
                        findings.append(Finding(RULE_RCA, where + rel, 0, "RCA runtime outside the RCA plugin"))
                for server in sorted(mcp_server_names(plugin)):
                    if server.startswith("rca-"):
                        findings.append(Finding(RULE_RCA, where, 0, "MCP server {0}".format(server)))

        for name in sorted(set(names) - shipped):
            findings.append(Finding(RULE_PLUGIN, ".release-manifest.json", 0, "skill {0} is in no plugin".format(name)))

        # The root host manifests ship unchanged in the full plugin and at the root of the release branch.
        findings.extend(missing_path_findings(full, FULL_PLUGIN_PREFIX, FULL_PLUGIN_HOST_MANIFESTS))
        if branch:
            findings.extend(missing_path_findings(branch, RELEASE_BRANCH_PREFIX, FULL_PLUGIN_HOST_MANIFESTS))

        on_main, twice = marketplace_sources(root)
        on_branch = marketplace_sources(branch)[0] if branch else {}
        for rel, name in twice:
            findings.append(Finding(RULE_MARKETPLACE, rel, 0, "{0} is listed twice".format(name)))
        for domain, name in plugin_names.items():
            folder = "{0}/{1}".format(build_plugin.PLUGIN_SOURCES, domain)
            for rel in MARKETPLACE_FILES:
                if domain in build_plugin.PLUGINS_PENDING_RELEASE and (rel, name) not in on_main:
                    continue
                if not release_sub_folder(rel, on_main.get((rel, name)), folder):
                    findings.append(Finding(RULE_MARKETPLACE, rel, 0,
                                            "{0} is not listed at {1} of the release branch".format(name, folder)))
                if branch and on_branch.get((rel, name)) != "./" + folder:
                    findings.append(Finding(RULE_MARKETPLACE, BUILT_PREFIX + rel, 0,
                                            "{0} is not listed at ./{1}".format(name, folder)))
            if branch and not same_tree(branch / folder, tmp / "plugins" / domain):
                findings.append(Finding(RULE_MARKETPLACE, BUILT_PREFIX + folder, 0, "not the built plugin"))
    return ordered(findings)


# The files the build copies from a skill folder: installer/build_plugin.py's filter (shutil.ignore_patterns).
COPY_SKIPPED_NAMES = frozenset({"__pycache__", "node_modules"})


def copied_files(folder):
    """``{relative posix path: bytes}`` of the files the build takes from ``folder``."""
    found = {}
    for base, directories, files in os.walk(folder):
        directories[:] = [d for d in directories if d.lower() not in COPY_SKIPPED_NAMES]
        for file_name in files:
            if file_name.lower() in COPY_SKIPPED_NAMES or file_name.lower().endswith(".pyc"):
                continue
            full = Path(base) / file_name
            found[full.relative_to(folder).as_posix()] = full.read_bytes()
    return found


def copy_findings(source, built, name):
    """A built skill folder that is not its source folder file for file and byte for byte."""
    expected, actual = copied_files(source), copied_files(built)
    shown = BUILT_PREFIX + "skills/" + name
    findings = [Finding(RULE_BUILT, shown + "/" + rel, 0, "missing from the built set")
                for rel in sorted(set(expected) - set(actual))]
    findings += [Finding(RULE_BUILT, shown + "/" + rel, 0, "not in the source skill folder")
                 for rel in sorted(set(actual) - set(expected))]
    findings += [Finding(RULE_BUILT, shown + "/" + rel, 0, "differs from the source file")
                 for rel in sorted(set(expected) & set(actual)) if expected[rel] != actual[rel]]
    return findings


def scan_fresh_build(root=ROOT, knowledge=None):
    """Build the portable skill set of ``root`` into a throwaway folder and scan it."""
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "portable-skills"
        failed = build_portable_set(root, out, knowledge)
        return failed or scan_built(out, root, knowledge)


def render_report(findings, knowledge=None):
    """The findings by rule; without ``knowledge`` the article rule is listed as not checked."""
    lines = ["Architecture rules, report mode: {0} finding(s)".format(len(findings))]
    for rule, statement in RULE_TEXT.items():
        hits = [f for f in findings if f.rule == rule]
        lines.append("")
        lines.append("{0} [{1}]: {2}".format(rule, len(hits), statement))
        for hit in hits:
            where = hit.path if hit.line == 0 else "{0}:{1}".format(hit.path, hit.line)
            lines.append("  {0}  {1}".format(where, hit.text[:160]))
    lines.append("")
    lines.append("Not checked by this gate:")
    for name, reason in NOT_CHECKED:
        lines.append("  {0} ({1})".format(name, reason))
    if not knowledge:
        lines.append("  {0} (no clio-knowledge manifest: --knowledge or {1})".format(RULE_ARTICLE, KNOWLEDGE_ENV))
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


def skill_json(name, kind, **fields):
    manifest = {"name": name, "kind": kind, "version": "1.0.0", "minClioVersion": "8.1.0", "articles": []}
    manifest.update(fields)
    return json.dumps(manifest)


def knowledge(test, root, *ids):
    path = Path(root) / "knowledge.json"
    path.write_text(json.dumps({"libraryVersion": "9.9.9", "resources": [{"itemId": i} for i in ids]}),
                    encoding="utf-8")
    return path


NAMING = "portable/wrappers/creatio-schema-naming/"
PLUGIN_JSON = {".claude-plugin/plugin.json": json.dumps({"version": "1.0.0"})}


class FixtureTests(unittest.TestCase):
    def test_clean_tree_has_no_findings(self):
        root = make_repo(self, {
            "portable/wrappers/creatio-schema-naming/SKILL.md": skill("creatio-schema-naming", "Steps.\n"),
            "portable/wrappers/creatio-schema-naming/skill.json": skill_json("creatio-schema-naming", "wrapper"),
            "toolkit/skills/classic-to-freedom-migration/SKILL.md": skill("classic-to-freedom-migration", "Steps.\n"),
            "toolkit/engines/classic-to-freedom/engine/readme.md": "Engine notes.\n",
        }, manifest={"plugin_runtime": ["skills"], "sources": {"skills/x": "portable/wrappers"}})
        self.assertEqual([], scan(root))

    def test_gate_wording_in_any_skill_file_is_reported(self):
        root = make_repo(self, {
            NAMING + "SKILL.md": skill("creatio-schema-naming", "Wait at Gate M.\nA gate keeper is fine.\n"),
            NAMING + "skill.json": skill_json("creatio-schema-naming", "wrapper"),
            NAMING + "references/flow.md": "HARD STOP before writing.\nThen END THE TURN.\nStop if clio is missing.\n",
            NAMING + "agents/openai.yaml": "default_prompt: \"follow Gate R\"\n",
            "toolkit/skills/creatio-app-orchestrator/SKILL.md": skill("creatio-app-orchestrator", "After Gate P/R.\n"),
        })
        self.assertEqual(
            [("portable/wrappers/creatio-schema-naming/SKILL.md", 6),
             ("portable/wrappers/creatio-schema-naming/agents/openai.yaml", 1),
             ("portable/wrappers/creatio-schema-naming/references/flow.md", 1),
             ("portable/wrappers/creatio-schema-naming/references/flow.md", 2),
             ("toolkit/skills/creatio-app-orchestrator/SKILL.md", 6)],
            where(scan(root), RULE_SKILL_GATE))

    def test_decision_points_must_match_the_skill_text(self):
        point = {"id": "approve-plan", "kind": "approval", "question": "Apply it?", "shows": "the plan",
                 "options": [{"id": "yes", "label": "Yes"}, {"id": "no", "label": "No"}], "repeat": "per-run"}
        root = make_repo(self, {
            NAMING + "SKILL.md": skill("creatio-schema-naming", "Then decision point `pick-one`.\n"),
            NAMING + "skill.json": skill_json("creatio-schema-naming", "wrapper", decisionPoints=[point]),
        })
        found = sorted(f.text for f in scan(root) if f.rule == RULE_DECISION)
        self.assertEqual(
            ["decision point approve-plan is listed, but the skill never names it",
             "decision point pick-one is named by the skill, but not listed"], found)

    def test_portable_skill_without_a_manifest_is_reported(self):
        root = make_repo(self, {NAMING + "SKILL.md": skill("creatio-schema-naming")})
        self.assertEqual([(NAMING + "skill.json", 0)], where(scan(root), RULE_MANIFEST))

    def test_manifest_kind_must_match_its_folder(self):
        root = make_repo(self, {
            NAMING + "SKILL.md": skill("creatio-schema-naming"),
            NAMING + "skill.json": skill_json("creatio-schema-naming", "procedure"),
        })
        found = [f.text for f in scan(root) if f.rule == RULE_MANIFEST]
        self.assertEqual(1, len(found), found)
        self.assertIn("does not match portable/wrappers", found[0])

    def test_manifest_outside_the_schema_is_reported(self):
        root = make_repo(self, {
            NAMING + "SKILL.md": skill("creatio-schema-naming"),
            NAMING + "skill.json": skill_json(
                "creatio-schema-naming", "wrapper", version="1.0", engine="classic-to-freedom",
                articles=["branding", "branding"], extra=True),
        })
        found = sorted(f.text for f in scan(root) if f.rule == RULE_MANIFEST)
        self.assertEqual(4, len(found), found)
        self.assertTrue(any("version" in t for t in found), found)
        self.assertTrue(any("unknown field extra" in t for t in found), found)
        self.assertTrue(any("not unique" in t for t in found), found)
        self.assertTrue(any("forbids" in t for t in found), found)

    def test_article_missing_from_the_bundle_is_reported_only_with_a_bundle(self):
        root = make_repo(self, {
            NAMING + "SKILL.md": skill("creatio-schema-naming", "Read the `branding` and `gone` guidance.\n"),
            NAMING + "skill.json": skill_json("creatio-schema-naming", "wrapper", articles=["branding", "gone"]),
        })
        self.assertEqual([], where(scan(root), RULE_ARTICLE))
        bundle = knowledge(self, root, "branding")
        found = [f for f in scan(root, bundle) if f.rule == RULE_ARTICLE]
        self.assertEqual([(NAMING + "skill.json", 0)], [(f.path, f.line) for f in found])
        self.assertIn("gone", found[0].text)

    def test_built_set_is_held_to_the_source_rules(self):
        root = make_repo(self, dict(PLUGIN_JSON, **{
            NAMING + "SKILL.md": skill("creatio-schema-naming", "Read `../../AGENTS.md` first.\n"),
            NAMING + "skill.json": skill_json("creatio-schema-naming", "wrapper"),
            "toolkit/skills/rca-orchestration/SKILL.md": skill("rca-orchestration"),
        }))
        findings = scan_fresh_build(root)
        expected = [("<built>/skills/creatio-schema-naming/SKILL.md", 6)]
        self.assertEqual(expected, where(findings, RULE_PARENT))
        self.assertEqual(
            [(RULE_PARENT, path, line) for path, line in expected],
            [(f.rule, f.path, f.line) for f in findings if f.rule in BLOCKING_RULES],
        )

    def test_built_set_naming_a_toolkit_skill_is_reported(self):
        root = make_repo(self, dict(PLUGIN_JSON, **{
            NAMING + "SKILL.md": skill("creatio-schema-naming", "Then run rca-orchestration.\n"),
            NAMING + "skill.json": skill_json("creatio-schema-naming", "wrapper"),
            "toolkit/skills/rca-orchestration/SKILL.md": skill("rca-orchestration"),
        }))
        self.assertEqual(
            [("<built>/skills/creatio-schema-naming/SKILL.md", 6)],
            where(scan_fresh_build(root), RULE_PORTABLE_NAMES),
        )

    def test_build_failure_is_a_blocking_finding(self):
        root = make_repo(self, dict(PLUGIN_JSON, **{NAMING + "SKILL.md": skill("creatio-schema-naming")}))
        self.assertEqual([("scripts/build-release.mjs", 0)], where(scan_fresh_build(root), RULE_BUILT))

    def test_built_skill_that_lost_or_changed_a_source_file_is_reported(self):
        root = make_repo(self, dict(PLUGIN_JSON, **{
            NAMING + "SKILL.md": skill("creatio-schema-naming"),
            NAMING + "skill.json": skill_json("creatio-schema-naming", "wrapper"),
            NAMING + "references/standard.md": "Names.\n",
            NAMING + "references/rules.md": "Rules.\n",
        }))
        out = root / "built"
        self.assertEqual([], build_portable_set(root, out))
        folder = out / "skills" / "creatio-schema-naming"
        (folder / "references" / "standard.md").unlink()
        (folder / "references" / "rules.md").write_text("Other.\n", encoding="utf-8")
        (folder / "references" / "extra.md").write_text("Extra.\n", encoding="utf-8")
        found = [(f.path, f.text) for f in scan_built(out, root) if f.rule == RULE_BUILT]
        shown = "<built>/skills/creatio-schema-naming/references/"
        self.assertIn((shown + "standard.md", "missing from the built set"), found)
        self.assertIn((shown + "rules.md", "differs from the source file"), found)
        self.assertIn((shown + "extra.md", "not in the source skill folder"), found)

    def test_partial_or_empty_built_set_is_reported(self):
        root = make_repo(self, {
            NAMING + "SKILL.md": skill("creatio-schema-naming"),
            "built/index.json": json.dumps({"skills": [{"name": "creatio-schema-naming"}]}),
        })
        found = [(f.path, f.text) for f in scan_built(root / "built", root) if f.rule == RULE_BUILT]
        self.assertIn(("<built>/skills", "no skill folder"), found)
        self.assertIn(("<built>/index.json", "lists creatio-schema-naming; the set holds "), found)
        self.assertIn(("<built>/skills", "built [], the portable layer holds ['creatio-schema-naming']"), found)

    def test_code_file_that_is_not_text_is_still_reported(self):
        root = make_repo(self, {NAMING + "SKILL.md": skill("creatio-schema-naming")})
        (root / NAMING / "run.js").write_bytes(b"\xff\xfe\x00code")
        self.assertEqual([(NAMING + "run.js", 0)], where(scan(root), RULE_CODE))

    def test_portable_skill_naming_another_skill_is_reported(self):
        root = make_repo(self, {
            "portable/wrappers/creatio-schema-naming/SKILL.md": skill(
                "creatio-schema-naming", "Hand over to creatio-mobile-page-conversion.\n"),
            "portable/procedures/creatio-mobile-page-conversion/SKILL.md": skill("creatio-mobile-page-conversion"),
        })
        self.assertEqual(
            [("portable/wrappers/creatio-schema-naming/SKILL.md", 6)],
            where(scan(root), RULE_PORTABLE_NAMES),
        )

    def test_toolkit_only_skill_may_name_a_portable_skill_only(self):
        root = make_repo(self, {
            "toolkit/skills/classic-to-freedom-migration/SKILL.md": skill(
                "classic-to-freedom-migration",
                "Naming follows creatio-schema-naming.\nA failed run goes to rca-orchestration.\n"),
            "portable/wrappers/creatio-schema-naming/SKILL.md": skill("creatio-schema-naming"),
            "toolkit/skills/rca-orchestration/SKILL.md": skill("rca-orchestration"),
        })
        self.assertEqual(
            [("toolkit/skills/classic-to-freedom-migration/SKILL.md", 7)],
            where(scan(root), RULE_TOOLKIT_NAMES),
        )

    def test_engine_code_naming_a_skill_is_reported_and_its_tests_are_not(self):
        root = make_repo(self, {
            "toolkit/engines/classic-to-freedom/engine/mapper.mjs":
                "export const hint = 'creatio-ui-guidelines';\n",
            "toolkit/engines/classic-to-freedom/tests/run.mjs":
                "const s = 'creatio-ui-guidelines HARD GATE';\n",
            "portable/wrappers/creatio-ui-guidelines/SKILL.md": skill("creatio-ui-guidelines"),
        })
        findings = scan(root)
        self.assertEqual(
            [("toolkit/engines/classic-to-freedom/engine/mapper.mjs", 1)],
            where(findings, RULE_CODE_NAMES),
        )
        self.assertEqual([], where(findings, RULE_GATE))
        self.assertEqual([], where(findings, RULE_CODE))

    def test_code_inside_a_skill_folder_is_reported(self):
        root = make_repo(self, {
            "toolkit/skills/classic-to-freedom-migration/SKILL.md": skill("classic-to-freedom-migration"),
            "toolkit/skills/classic-to-freedom-migration/helper.mjs": "export const x = 1;\n",
        })
        self.assertEqual(
            [("toolkit/skills/classic-to-freedom-migration/helper.mjs", 0)],
            where(scan(root), RULE_CODE),
        )

    def test_driver_hard_gate_and_string_stop_are_reported_but_not_identifiers(self):
        root = make_repo(self, {
            "toolkit/drivers/workflow-core/driver.mjs": (
                "// HARD GATE here\n"
                "const msg = `Read it. STOP now`;\n"
                "const STOP_REASON = 'x';\n"
                "// STOP in a comment\n"
            ),
        })
        self.assertEqual(
            [("toolkit/drivers/workflow-core/driver.mjs", 1), ("toolkit/drivers/workflow-core/driver.mjs", 2)],
            where(scan(root), RULE_GATE),
        )

    def test_frontmatter_key_outside_the_optional_set_is_reported(self):
        root = make_repo(self, {
            "toolkit/skills/creatio-app-orchestrator/SKILL.md": (
                "---\nname: creatio-app-orchestrator\ndescription: Builds apps.\n"
                "required_tools: [x]\n---\n\nSteps.\n"
            ),
        })
        self.assertEqual(
            [("toolkit/skills/creatio-app-orchestrator/SKILL.md", 4)],
            where(scan(root), RULE_FRONTMATTER),
        )

    def test_parent_segment_is_reported_and_own_folder_path_is_not(self):
        root = make_repo(self, {
            "toolkit/skills/classic-to-freedom-migration/SKILL.md": skill(
                "classic-to-freedom-migration",
                "See [plan](../creatio-app-orchestrator/references/a.md).\n"
                "Own file: [b](references/b.md).\n"),
            "toolkit/skills/creatio-app-orchestrator/SKILL.md": skill("creatio-app-orchestrator"),
        })
        self.assertEqual(
            [("toolkit/skills/classic-to-freedom-migration/SKILL.md", 6)],
            where(scan(root), RULE_PARENT),
        )

    def test_parent_segment_after_an_own_folder_is_reported(self):
        root = make_repo(self, {
            "toolkit/skills/rca-orchestration/SKILL.md": skill("rca-orchestration"),
            "toolkit/skills/rca-orchestration/references/run.md":
                "Read `references/../../outside.md` first.\n",
        })
        self.assertEqual(
            [("toolkit/skills/rca-orchestration/references/run.md", 1)],
            where(scan(root), RULE_PARENT),
        )

    def test_root_artifact_named_in_prose_or_code_is_reported_but_a_bare_word_is_not(self):
        root = make_repo(self, {
            "toolkit/skills/creatio-app-orchestrator/SKILL.md": skill(
                "creatio-app-orchestrator",
                "The directory that contains AGENTS.md is the toolkit root.\n"
                "Read `context/product-telemetry.md` first.\n"
                "A runtime/service exception is a different thing.\n"),
        })
        self.assertEqual(
            [("toolkit/skills/creatio-app-orchestrator/SKILL.md", 6),
             ("toolkit/skills/creatio-app-orchestrator/SKILL.md", 7)],
            where(scan(root), RULE_PARENT),
        )

    def test_portable_inline_command_is_reported(self):
        root = make_repo(self, {
            "portable/procedures/creatio-branding-orchestrator/SKILL.md": skill(
                "creatio-branding-orchestrator", "Check first: !`git status`.\n"),
        })
        self.assertEqual(
            [("portable/procedures/creatio-branding-orchestrator/SKILL.md", 6)],
            where(scan(root), RULE_INLINE),
        )

    def test_python_is_reported_outside_the_installer_and_the_tests(self):
        root = make_repo(self, {
            "runtime/tool.py": "x = 1\n",
            "installer/install.py": "x = 1\n",
            "tests/test_a.py": "x = 1\n",
        })
        self.assertEqual([("runtime/tool.py", 0)], where(scan(root), RULE_PYTHON))

    def test_python_is_allowed_only_in_the_named_developer_and_ci_scripts(self):
        root = make_repo(self, {
            "scripts/build_dev_toolchain.py": "x = 1\n",
            "scripts/sonar_new_issues_gate.py": "x = 1\n",
            "scripts/other_tool.py": "x = 1\n",
            "runtime/version_check.py": "x = 1\n",
        })
        self.assertEqual([("runtime/version_check.py", 0), ("scripts/other_tool.py", 0)],
                         where(scan(root), RULE_PYTHON))

    def test_python_outside_the_installer_and_the_tests_blocks(self):
        self.assertIn(RULE_PYTHON, BLOCKING_RULES)

    def test_portable_procedure_may_name_a_portable_wrapper(self):
        root = make_repo(self, {
            "portable/procedures/creatio-mobile-page-conversion/SKILL.md": skill(
                "creatio-mobile-page-conversion",
                "Invoke creatio-ui-guidelines.\nHand over to creatio-branding-orchestrator.\nRun classic-ui-expert.\n"),
            "portable/procedures/creatio-branding-orchestrator/SKILL.md": skill("creatio-branding-orchestrator"),
            "portable/wrappers/creatio-ui-guidelines/SKILL.md": skill(
                "creatio-ui-guidelines", "Hand over to creatio-mobile-page-conversion.\n"),
            "toolkit/skills/classic-ui-expert/SKILL.md": skill("classic-ui-expert"),
        })
        self.assertEqual(
            [("portable/procedures/creatio-mobile-page-conversion/SKILL.md", 7),
             ("portable/procedures/creatio-mobile-page-conversion/SKILL.md", 8),
             ("portable/wrappers/creatio-ui-guidelines/SKILL.md", 6)],
            where(scan(root), RULE_PORTABLE_NAMES),
        )

    def test_built_portable_procedure_may_name_a_portable_wrapper(self):
        procedure = "portable/procedures/creatio-mobile-page-conversion/"
        root = make_repo(self, dict(PLUGIN_JSON, **{
            procedure + "SKILL.md": skill(
                "creatio-mobile-page-conversion", "Invoke creatio-schema-naming.\nRun rca-orchestration.\n"),
            procedure + "skill.json": skill_json("creatio-mobile-page-conversion", "procedure"),
            NAMING + "SKILL.md": skill("creatio-schema-naming", "Then creatio-mobile-page-conversion.\n"),
            NAMING + "skill.json": skill_json("creatio-schema-naming", "wrapper"),
            "toolkit/skills/rca-orchestration/SKILL.md": skill("rca-orchestration"),
        }))
        self.assertEqual(
            [("<built>/skills/creatio-mobile-page-conversion/SKILL.md", 7),
             ("<built>/skills/creatio-schema-naming/SKILL.md", 6)],
            where(scan_fresh_build(root), RULE_PORTABLE_NAMES),
        )

    def test_workflow_manifest_script_path_may_name_its_skill_folder(self):
        root = make_repo(self, {
            "toolkit/drivers/workflow-core/workflows.json": (
                '{\n'
                '  "workflows": [\n'
                '    {\n'
                '      "name": "classic-to-freedom-migration",\n'
                '      "script": "skills/classic-to-freedom-migration/analysis.workflow.js",\n'
                '      "note": "Invoke classic-to-freedom-migration."\n'
                '    }\n'
                '  ]\n'
                '}\n'),
            "toolkit/drivers/workflow-core/other.json": (
                '{"script": "skills/classic-to-freedom-migration/analysis.workflow.js"}\n'),
            "toolkit/skills/classic-to-freedom-migration/SKILL.md": skill("classic-to-freedom-migration"),
        })
        self.assertEqual(
            [("toolkit/drivers/workflow-core/other.json", 1),
             ("toolkit/drivers/workflow-core/workflows.json", 4),
             ("toolkit/drivers/workflow-core/workflows.json", 6)],
            where(scan(root), RULE_CODE_NAMES),
        )

    def test_plugin_prefix_is_reported_only_in_delivered_files(self):
        root = make_repo(self, {
            "portable/wrappers/creatio-schema-naming/SKILL.md": skill(
                "creatio-schema-naming", "Use " + PLUGIN_PREFIX + "creatio-schema-naming.\n"),
            "tests/notes.md": PLUGIN_PREFIX + "x\n",
        }, manifest={"plugin_runtime": ["skills"], "sources": {"skills/x": "portable/wrappers"}})
        self.assertEqual(
            [("portable/wrappers/creatio-schema-naming/SKILL.md", 6)],
            where(scan(root), RULE_PREFIX),
        )

    def test_portable_skill_referring_to_the_toolkit_is_reported(self):
        root = make_repo(self, {
            "portable/wrappers/creatio-schema-naming/SKILL.md": skill(
                "creatio-schema-naming", "The engine lives in toolkit/engines/naming.\n"),
        })
        self.assertEqual(
            [("portable/wrappers/creatio-schema-naming/SKILL.md", 6)],
            where(scan(root), RULE_TOOLKIT_PATH),
        )

    def test_folder_of_a_layer_missing_from_the_path_map_is_reported(self):
        root = make_repo(self, {"portable/extras/brand-new-skill/SKILL.md": skill("brand-new-skill")})
        self.assertEqual(
            [("portable/extras", 0)],
            where(scan(root), RULE_UNCLASSIFIED),
        )

    def test_files_outside_the_git_scope_are_not_walked(self):
        root = make_repo(self, {
            "portable/wrappers/creatio-schema-naming/SKILL.md": skill("creatio-schema-naming"),
            ".claude/worktrees/other/portable/wrappers/x/SKILL.md": skill("x"),
        })
        files = repo_files(root)
        self.assertIn("portable/wrappers/creatio-schema-naming/SKILL.md", files)
        self.assertFalse(any(name.startswith(".claude/") for name in files))

    def test_tracked_vendor_files_are_skipped_like_the_walk_skips_them(self):
        root = make_repo(self, {
            "portable/wrappers/creatio-schema-naming/SKILL.md": skill("creatio-schema-naming"),
            "toolkit/engines/classic-to-freedom/engine/vendor/acorn.cjs": "const s = 'HARD GATE';\n",
        })
        subprocess.run(["git", "-C", str(root), "init", "-q"], check=True)
        subprocess.run(["git", "-C", str(root), "add", "-A"], check=True)
        files = repo_files(root)
        self.assertIn("portable/wrappers/creatio-schema-naming/SKILL.md", files)
        self.assertEqual([], [name for name in files if "/vendor/" in name])
        self.assertEqual([], [f for f in scan(root) if "/vendor/" in f.path])


RCA = "toolkit/skills/rca-orchestration/SKILL.md"
RCA_UNLISTED = "toolkit/skills/rca-unlisted/SKILL.md"
APP = "toolkit/skills/creatio-app-orchestrator/SKILL.md"


def rca_repo(test, files):
    """A tree whose RCA plugin ships rca-orchestration, rca-knowledge-base and, off the prefix, creatio-app-orchestrator.

    rca-unlisted sits in the Toolkit layer and in no plugin.
    """
    tree = {
        RCA: skill("rca-orchestration"),
        "toolkit/skills/rca-knowledge-base/SKILL.md": skill("rca-knowledge-base"),
        RCA_UNLISTED: skill("rca-unlisted"),
        APP: skill("creatio-app-orchestrator"),
        "toolkit/skills/classic-to-freedom-migration/SKILL.md": skill("classic-to-freedom-migration"),
    }
    tree.update(files)
    return make_repo(test, tree, manifest={"plugins": {RCA_PLUGIN: [
        "skills/rca-orchestration", "skills/rca-knowledge-base", "skills/creatio-app-orchestrator"]}})


class RcaSkillTests(unittest.TestCase):
    def test_rca_skills_are_the_rca_prefixed_toolkit_skills_of_the_rca_plugin(self):
        root = rca_repo(self, {NAMING + "SKILL.md": skill("creatio-schema-naming")})
        self.assertEqual({"rca-orchestration", "rca-knowledge-base"}, rca_skills(root, skill_folders(root)))
        (root / ".release-manifest.json").write_text(json.dumps({"plugins": {"app": ["skills/rca-orchestration"]}}),
                                                     encoding="utf-8")
        self.assertEqual(frozenset(), rca_skills(root, skill_folders(root)))
        (root / ".release-manifest.json").unlink()
        self.assertEqual(frozenset(), rca_skills(root, skill_folders(root)))

    def test_rca_skill_reaches_only_a_sibling_rca_skill_by_one_parent_segment(self):
        root = rca_repo(self, {
            RCA: skill("rca-orchestration", (
                "Read `../rca-knowledge-base/references/NAVIGATION.md`.\n"
                "Then [a](../rca-knowledge-base/references/a.md) and `../rca-knowledge-base/references/b.md`.\n"
                "Not `../rca-unlisted/references/x.md`.\n"
                "Not `../rca-missing/references/x.md`.\n"
                "Not `../../rca-knowledge-base/references/x.md`.\n"
                "Not `../rca-knowledge-base/../../outside.md`.\n"
                "Not `../classic-to-freedom-migration/references/x.md`.\n"
                "Not `../../AGENTS.md`.\n"
            )),
            "toolkit/skills/rca-orchestration/references/run.md": (
                "Not `../../rca-knowledge-base/references/a.md`.\n"
                "Not `references/../../outside.md`.\n"
            ),
        })
        self.assertEqual(
            [(RCA, line) for line in range(8, 14)]
            + [("toolkit/skills/rca-orchestration/references/run.md", 1),
               ("toolkit/skills/rca-orchestration/references/run.md", 2)],
            where(scan(root), RULE_PARENT),
        )

    def test_a_sibling_path_outside_the_rca_skills_of_the_rca_plugin_is_reported(self):
        body = "Read `../rca-knowledge-base/references/a.md`.\n"
        root = rca_repo(self, {
            RCA_UNLISTED: skill("rca-unlisted", body),
            APP: skill("creatio-app-orchestrator", body),
            NAMING + "SKILL.md": skill("creatio-schema-naming", body),
        })
        self.assertEqual(
            [(NAMING + "SKILL.md", 6), (APP, 6), (RCA_UNLISTED, 6)],
            where(scan(root), RULE_PARENT),
        )

    def test_rca_skill_keeps_only_its_own_frontmatter_keys(self):
        keys = "required_tools: [x]\nsupported_modes: [Builder]\nuser-invocable: false\n"
        root = rca_repo(self, {
            RCA: "---\nname: rca-orchestration\ndescription: Runs RCA.\n" + keys + "tool_hint: x\n---\n\nSteps.\n",
            RCA_UNLISTED: "---\nname: rca-unlisted\ndescription: Reads.\nsupported_modes: [Builder]\n---\n",
            APP: "---\nname: creatio-app-orchestrator\ndescription: Builds.\nrequired_tools: [x]\n---\n",
            NAMING + "SKILL.md": "---\nname: creatio-schema-naming\ndescription: Names.\nuser-invocable: false\n---\n",
        })
        self.assertEqual(
            [(NAMING + "SKILL.md", 4), (APP, 4), (RCA, 7), (RCA_UNLISTED, 4)],
            where(scan(root), RULE_FRONTMATTER),
        )

    def test_rca_skill_names_its_siblings_and_no_other_toolkit_skill(self):
        root = rca_repo(self, {
            RCA: skill("rca-orchestration", "Load rca-knowledge-base.\nThen classic-to-freedom-migration.\n"),
            RCA_UNLISTED: skill("rca-unlisted", "Load rca-knowledge-base.\n"),
        })
        self.assertEqual([(RCA, 7), (RCA_UNLISTED, 6)], where(scan(root), RULE_TOOLKIT_NAMES))


def plugin_repo(test, plugins=None, marketplace_drop=None, rca_mcp=False, catalog_extra=None, rca_servers=None):
    """A throwaway tree with a portable skill, two Toolkit-only skills, an RCA runtime and two domain plugins."""
    full_url = {"source": "url", "url": REPOSITORY_URL, "ref": "release"}

    def sub_folder(rel, folder):
        if rel == ".github/plugin/marketplace.json":
            return {"source": "github", "repo": REPOSITORY, "path": folder, "ref": "release"}
        return {"source": "git-subdir", "url": REPOSITORY_URL, "path": folder, "ref": "release"}

    domains = plugins or {
        "app": ["skills/naming", "skills/builder"],
        "rca": ["hooks/hooks.json", "modules/rca", "skills/rca-check"],
    }
    servers = rca_servers or {"rca-files": {"command": "node"}, "rca-creatio-http": {"url": "https://x"}}
    files = {
        "portable/wrappers/naming/SKILL.md": skill("naming"),
        "toolkit/skills/builder/SKILL.md": skill("builder", "Invoke naming first.\n"),
        "toolkit/skills/rca-check/SKILL.md": skill("rca-check"),
        "toolkit/hooks/hooks.json": "{}",
        "toolkit/hooks/rca/guard.mjs": "",
        "toolkit/mcp/rca/hosts/claude.json": json.dumps({"mcpServers": servers}),
        "toolkit/mcp/rca/server/files.mjs": "",
    }
    for host in PLUGIN_HOST_MANIFESTS:
        files[host] = json.dumps({"version": "1.0.0", "mcpServers": "./modules/rca/mcp/claude.json"})
    for domain in ("app", "rca"):
        for host in PLUGIN_HOST_MANIFESTS:
            manifest = {"name": "tk-" + domain, "version": "1.0.0"}
            manifest["mcpServers"] = "./modules/rca/mcp/claude.json" if domain == "rca" else "./.mcp.json"
            files["plugins/{0}/{1}".format(domain, host)] = json.dumps(manifest)
    app_servers = {"clio": {"command": "clio"}}
    if rca_mcp:
        app_servers["rca-files"] = {"command": "node"}
    files["plugins/app/.mcp.json"] = json.dumps({"mcpServers": app_servers})
    for rel in MARKETPLACE_FILES:
        entries = [{"name": "full", "source": full_url}] + [
            {"name": "tk-" + d, "source": sub_folder(rel, "plugins/" + d)}
            for d in ("app", "rca") if (rel, d) != marketplace_drop
        ] + [e for r, e in (catalog_extra or []) if r == rel]
        files[rel] = json.dumps({"plugins": entries})
    manifest = {
        "plugin_runtime": [".claude-plugin", ".codex-plugin", ".agents", ".github/plugin", "skills", "hooks",
                           "modules/rca"],
        "sources": {
            "skills/naming": "portable/wrappers/naming",
            "skills/builder": "toolkit/skills/builder",
            "skills/rca-check": "toolkit/skills/rca-check",
            "hooks/hooks.json": "toolkit/hooks/hooks.json",
            "modules/rca/hooks": "toolkit/hooks/rca",
            "modules/rca/mcp": "toolkit/mcp/rca/hosts",
            "modules/rca/scripts": "toolkit/mcp/rca/server",
        },
        "plugins": domains,
    }
    return make_repo(test, files, manifest)


class PluginRuleTests(unittest.TestCase):
    def test_a_well_split_tree_has_no_finding(self):
        self.assertEqual([], plugin_findings(plugin_repo(self)))

    def test_a_skill_in_no_plugin_is_a_finding(self):
        root = plugin_repo(self, plugins={"app": ["skills/naming", "skills/builder"], "rca": ["hooks/hooks.json"]})
        self.assertIn(
            (".release-manifest.json", "skill rca-check is in no plugin"),
            [(f.path, f.text) for f in plugin_findings(root) if f.rule == RULE_PLUGIN],
        )

    def test_a_named_skill_missing_from_the_plugin_is_a_finding(self):
        root = plugin_repo(self, plugins={
            "app": ["skills/builder"], "rca": ["skills/naming", "hooks/hooks.json", "modules/rca", "skills/rca-check"],
        })
        self.assertEqual(
            [("<plugin app>/skills", 0), ("<plugin app>/skills/builder/SKILL.md", 6)],
            where(plugin_findings(root), RULE_PLUGIN),
        )

    def test_a_file_that_is_not_utf8_in_a_toolkit_only_skill_is_no_finding(self):
        root = plugin_repo(self)
        (root / "toolkit/skills/builder/logo.png").write_bytes(b"\x89PNG\r\n\x1a\n\xff\xfe\x00")
        self.assertEqual([], plugin_findings(root))

    def test_a_manifest_path_the_plugin_lacks_is_a_finding(self):
        root = plugin_repo(self)
        (root / "plugins/app/.codex-plugin/plugin.json").write_text(
            json.dumps({"name": "tk-app", "version": "1.0.0", "skills": "./missing/", "mcpServers": "./.mcp.json"}), encoding="utf-8")
        self.assertEqual([("<plugin app>/.codex-plugin/plugin.json", 0)], where(plugin_findings(root), RULE_PLUGIN))

    def test_a_root_manifest_path_the_built_trees_lack_is_a_finding(self):
        root = plugin_repo(self)
        (root / ".codex-plugin/plugin.json").write_text(json.dumps(
            {"version": "1.0.0", "skills": "./missing/", "mcpServers": "./modules/rca/mcp/claude.json"}), encoding="utf-8")
        self.assertEqual(
            [("<full plugin>/.codex-plugin/plugin.json", "names a missing path ./missing/"),
             ("<release branch>/.codex-plugin/plugin.json", "names a missing path ./missing/")],
            [(f.path, f.text) for f in plugin_findings(root) if f.rule == RULE_PLUGIN],
        )

    def test_a_root_manifest_path_only_the_build_puts_in_place_is_no_finding(self):
        root = plugin_repo(self)
        self.assertFalse((root / "modules/rca/mcp/claude.json").exists())
        self.assertEqual([], [f for f in plugin_findings(root) if f.rule == RULE_PLUGIN])

    def test_a_hook_command_that_runs_a_missing_file_is_a_finding(self):
        root = plugin_repo(self)
        command = 'node "${{CLAUDE_PLUGIN_ROOT}}/{0}"'
        (root / ".claude-plugin/plugin.json").write_text(json.dumps({
            "version": "1.0.0", "mcpServers": "./modules/rca/mcp/claude.json",
            "hooks": {"Stop": [{"hooks": [
                {"type": "command", "command": command.format("hooks/missing.mjs")},
                {"type": "command", "command": command.format("modules/rca/hooks/guard.mjs")},
            ]}]},
        }), encoding="utf-8")
        self.assertEqual(
            [("<full plugin>/.claude-plugin/plugin.json", "names a missing path hooks/missing.mjs"),
             ("<release branch>/.claude-plugin/plugin.json", "names a missing path hooks/missing.mjs")],
            [(f.path, f.text) for f in plugin_findings(root) if f.rule == RULE_PLUGIN],
        )

    def test_a_hooks_file_command_that_runs_a_missing_file_is_a_finding(self):
        root = plugin_repo(self)
        (root / "toolkit/hooks/hooks.json").write_text(json.dumps({"hooks": {"PreToolUse": [{"hooks": [
            {"type": "command", "command": 'node "${CLAUDE_PLUGIN_ROOT}/modules/rca/hooks/gone.mjs" || exit 2'},
            {"type": "command", "command": 'node "${CLAUDE_PLUGIN_ROOT}/modules/rca/hooks/guard.mjs"'},
        ]}]}}), encoding="utf-8")
        self.assertEqual(
            [("<full plugin>/hooks/hooks.json", "runs a missing path modules/rca/hooks/gone.mjs"),
             ("<plugin rca>/hooks/hooks.json", "runs a missing path modules/rca/hooks/gone.mjs"),
             ("<release branch>/hooks/hooks.json", "runs a missing path modules/rca/hooks/gone.mjs")],
            [(f.path, f.text) for f in plugin_findings(root) if f.rule == RULE_PLUGIN],
        )

    def test_a_host_of_a_domain_plugin_without_clio_is_a_finding(self):
        root = plugin_repo(self)
        (root / "plugins/app/.codex-plugin/plugin.json").write_text(
            json.dumps({"name": "tk-app", "version": "1.0.0"}), encoding="utf-8")
        self.assertEqual(
            [("<plugin app>/.codex-plugin/plugin.json", "loads no MCP server clio")],
            [(f.path, f.text) for f in plugin_findings(root) if f.rule == RULE_PLUGIN],
        )

    def test_a_clio_server_in_the_rca_plugin_is_a_finding(self):
        root = plugin_repo(self, rca_servers={
            "rca-files": {"command": "node"}, "rca-creatio-http": {"url": "https://x"}, "clio": {"command": "clio"},
        })
        self.assertEqual(
            ["MCP server clio in the read-only RCA plugin"] * 3,
            [f.text for f in plugin_findings(root) if f.rule == RULE_RCA],
        )

    def test_an_rca_host_without_both_servers_is_a_finding(self):
        root = plugin_repo(self)
        (root / "plugins/rca/.codex-plugin/plugin.json").write_text(
            json.dumps({"name": "tk-rca", "version": "1.0.0", "mcpServers": {"rca-files": {"command": "node"}}}),
            encoding="utf-8")
        self.assertEqual(
            [("<plugin rca>/.codex-plugin/plugin.json", "loads no MCP server rca-creatio-http")],
            [(f.path, f.text) for f in plugin_findings(root) if f.rule == RULE_RCA],
        )

    def test_an_rca_server_unlike_the_full_plugin_is_a_finding(self):
        root = plugin_repo(self)
        (root / "plugins/rca/codex-mcp.json").write_text(json.dumps({"mcpServers": {
            "rca-files": {"command": "node", "env_vars": ["EXTRA"]}, "rca-creatio-http": {"url": "https://x"},
        }}), encoding="utf-8")
        (root / "plugins/rca/.codex-plugin/plugin.json").write_text(
            json.dumps({"name": "tk-rca", "version": "1.0.0", "mcpServers": "./codex-mcp.json"}), encoding="utf-8")
        self.assertEqual(
            [("<plugin rca>/.codex-plugin/plugin.json", "MCP server rca-files is not as the full plugin defines it")],
            [(f.path, f.text) for f in plugin_findings(root) if f.rule == RULE_RCA],
        )

    def test_clio_in_the_rca_plugin_root_mcp_json_is_a_finding_for_claude_only(self):
        root = plugin_repo(self)
        (root / "plugins/rca/.mcp.json").write_text(
            json.dumps({"mcpServers": {"clio": {"command": "clio"}}}), encoding="utf-8")
        self.assertEqual(
            [("<plugin rca>/.claude-plugin/plugin.json", "MCP server clio in the read-only RCA plugin")],
            [(f.path, f.text) for f in plugin_findings(root) if f.rule == RULE_RCA],
        )

    def test_an_rca_plugin_missing_a_file_of_its_runtime_is_a_finding(self):
        root = plugin_repo(self, plugins={
            "app": ["skills/naming", "skills/builder"],
            "rca": ["hooks/hooks.json", "modules/rca/hooks", "modules/rca/scripts", "skills/rca-check"],
        })
        (root / "toolkit/mcp/rca/hosts/codex.json").write_text("{}", encoding="utf-8")
        (root / "plugins/rca/modules/rca/mcp").mkdir(parents=True)
        (root / "plugins/rca/modules/rca/mcp/claude.json").write_text(
            (root / "toolkit/mcp/rca/hosts/claude.json").read_text(encoding="utf-8"), encoding="utf-8")
        self.assertEqual(
            [("<plugin rca>/modules/rca/mcp/codex.json", "the RCA plugin lacks it")],
            [(f.path, f.text) for f in plugin_findings(root) if f.rule == RULE_RCA],
        )

    def test_a_skill_folder_a_skill_names_but_its_plugin_lacks_is_a_finding(self):
        root = plugin_repo(self)
        (root / "toolkit/drivers/core").mkdir(parents=True)
        (root / "toolkit/drivers/core/cli.mjs").write_text("", encoding="utf-8")
        (root / "toolkit/skills/builder/SKILL.md").write_text(
            skill("builder", "Invoke naming first, then run node skills/_core/cli.mjs.\n"), encoding="utf-8")
        manifest = json.loads((root / ".release-manifest.json").read_text(encoding="utf-8"))
        manifest["sources"]["skills/_core"] = "toolkit/drivers/core"
        (root / ".release-manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        self.assertEqual(
            [("<plugin app>/skills/builder/SKILL.md", "names skills/_core/, which the plugin lacks")],
            [(f.path, f.text) for f in plugin_findings(root) if f.rule == RULE_PLUGIN],
        )
        manifest["plugins"]["app"].append("skills/_core")
        (root / ".release-manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        self.assertEqual([], [f for f in plugin_findings(root) if f.rule == RULE_PLUGIN])

    def test_an_rca_plugin_without_its_runtime_is_a_finding(self):
        root = plugin_repo(self, plugins={
            "app": ["skills/naming", "skills/builder"], "rca": ["skills/rca-check", "modules/rca/mcp"],
        })
        self.assertEqual(
            [("<plugin rca>/hooks/hooks.json", 0), ("<plugin rca>/modules/rca/hooks", 0),
             ("<plugin rca>/modules/rca/scripts", 0)],
            where(plugin_findings(root), RULE_RCA),
        )

    def test_a_plugin_file_over_a_skill_is_a_finding(self):
        root = plugin_repo(self)
        (root / "plugins/app/skills/builder").mkdir(parents=True)
        (root / "plugins/app/skills/builder/SKILL.md").write_text(skill("builder"), encoding="utf-8")
        self.assertEqual([("<plugin app>/skills/builder", 0)], where(plugin_findings(root), RULE_PLUGIN))

    def test_rca_runtime_outside_the_rca_plugin_is_a_finding(self):
        root = plugin_repo(self, plugins={
            "app": ["skills/naming", "skills/builder", "modules/rca"],
            "rca": ["hooks/hooks.json", "modules/rca", "skills/rca-check"],
        }, rca_mcp=True)
        self.assertEqual(
            [("<plugin app>/", 0), ("<plugin app>/modules/rca/hooks/guard.mjs", 0),
             ("<plugin app>/modules/rca/mcp/claude.json", 0), ("<plugin app>/modules/rca/scripts/files.mjs", 0)],
            where(plugin_findings(root), RULE_RCA),
        )

    def test_a_plugin_missing_from_a_marketplace_is_a_finding(self):
        root = plugin_repo(self, marketplace_drop=(".agents/plugins/marketplace.json", "app"))
        self.assertEqual(
            [(".agents/plugins/marketplace.json", 0), ("installer/build_plugin.py", 0)],
            where(plugin_findings(root), RULE_MARKETPLACE),
        )

    def test_a_domain_not_released_yet_needs_no_marketplace_entry(self):
        # Its own pending set, so the test does not depend on what the real release hold names.
        root = plugin_repo(self, marketplace_drop=(".agents/plugins/marketplace.json", "rca"))
        with mock.patch.object(build_plugin_module(), "PLUGINS_PENDING_RELEASE", frozenset({"rca"})):
            self.assertEqual([], where(plugin_findings(root), RULE_MARKETPLACE))

    def test_a_plugin_listed_twice_is_a_finding(self):
        extra = [(".claude-plugin/marketplace.json", {"name": "tk-app", "source": "./elsewhere"})]
        found = [f for f in plugin_findings(plugin_repo(self, catalog_extra=extra)) if f.rule == RULE_MARKETPLACE]
        self.assertIn((".claude-plugin/marketplace.json", "tk-app is listed twice"), [(f.path, f.text) for f in found])

    def test_a_sha_pin_is_a_finding(self):
        root = plugin_repo(self)
        rel = ".agents/plugins/marketplace.json"
        catalog = json.loads((root / rel).read_text(encoding="utf-8"))
        catalog["plugins"][1]["source"]["sha"] = "0" * 40
        (root / rel).write_text(json.dumps(catalog), encoding="utf-8")
        self.assertEqual([(rel, 0)], where(plugin_findings(root), RULE_MARKETPLACE))

    def test_a_wrong_ref_url_or_repo_is_a_finding(self):
        cases = [
            (".claude-plugin/marketplace.json", "ref", "main"),
            (".agents/plugins/marketplace.json", "url", "https://example.com/fork.git"),
            (".github/plugin/marketplace.json", "repo", "someone/fork"),
        ]
        for rel, key, value in cases:
            with self.subTest(rel=rel, key=key):
                root = plugin_repo(self)
                catalog = json.loads((root / rel).read_text(encoding="utf-8"))
                catalog["plugins"][1]["source"][key] = value
                (root / rel).write_text(json.dumps(catalog), encoding="utf-8")
                self.assertEqual([(rel, 0)], where(plugin_findings(root), RULE_MARKETPLACE))

    def test_a_failed_plugin_build_is_a_finding(self):
        root = plugin_repo(self, plugins={"app": ["skills/missing"]})
        self.assertEqual([("installer/build_plugin.py", 0)], where(plugin_findings(root), RULE_PLUGIN))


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


class OptionTests(unittest.TestCase):
    def test_a_flag_without_a_value_is_a_usage_error(self):
        cases = ((["--report", "--knowledge"], "--knowledge"), (["--built", "--knowledge", "x"], "--built"))
        for argv, flag in cases:
            with self.subTest(argv=argv):
                with self.assertRaises(SystemExit) as stop:
                    option_value(argv, flag)
                self.assertIn("needs a value", str(stop.exception))

    def test_a_flag_value_is_read(self):
        self.assertEqual("m.json", knowledge_file(["--report", "--knowledge", "m.json"]))


class RealTreeTests(unittest.TestCase):
    def test_path_map_names_live_folders(self):
        for layer in list(SKILL_LAYERS) + sorted(OTHER_LAYERS):
            with self.subTest(layer=layer):
                self.assertTrue((ROOT / layer).is_dir(), layer)
        names = {name for _, name in skill_folders(ROOT)}
        for name in RETIRING_TODAY:
            with self.subTest(name=name):
                self.assertTrue((ROOT / "toolkit" / "skills" / name).is_dir(), name)
        self.assertLessEqual(RETIRING_TODAY, names)

    def test_every_built_skill_comes_from_a_skill_layer(self):
        manifest = json.loads((ROOT / ".release-manifest.json").read_text(encoding="utf-8"))
        layered = {layer + "/" + name for layer, name in skill_folders(ROOT)}
        built = {
            source for target, source in manifest["sources"].items()
            if target.startswith("skills/") and target.count("/") == 1 and (ROOT / source / "SKILL.md").is_file()
        }
        self.assertEqual(layered, built)

    def test_every_rca_skill_ships_in_the_rca_plugin_and_in_no_other(self):
        manifest = json.loads((ROOT / ".release-manifest.json").read_text(encoding="utf-8"))
        folders = skill_folders(ROOT)
        rca = {name for _, name in folders if name.startswith(RCA_SKILL_PREFIX)}
        self.assertTrue(rca)
        self.assertEqual(rca, rca_skills(ROOT, folders))
        for domain, entries in manifest["plugins"].items():
            if domain != RCA_PLUGIN:
                with self.subTest(plugin=domain):
                    self.assertEqual([], [e for e in entries if e.startswith("skills/" + RCA_SKILL_PREFIX)])

    def test_blocking_rules_are_described(self):
        self.assertLessEqual(BLOCKING_RULES, set(RULE_TEXT), BLOCKING_RULES - set(RULE_TEXT))

    def test_scope_reaches_the_skill_tree(self):
        files = repo_files(ROOT)
        self.assertGreater(len(files), 100, "scan scope collapsed")
        self.assertIn("portable/wrappers/creatio-schema-naming/SKILL.md", files)

    def test_built_portable_set_passes_the_blocking_rules(self):
        findings = scan_fresh_build(ROOT)
        blocking = [f for f in findings if f.rule in BLOCKING_RULES]
        self.assertEqual([], blocking, render_report(blocking))

    def test_toolkit_plugins_pass_the_blocking_rules(self):
        blocking = [f for f in plugin_findings(ROOT) if f.rule in BLOCKING_RULES]
        self.assertEqual([], blocking, render_report(blocking))

    def test_report_mode_does_not_fail_on_findings(self):
        findings = scan(ROOT)
        blocking = [f for f in findings if f.rule in BLOCKING_RULES]
        self.assertEqual([], blocking, render_report(blocking))
        if findings:
            warnings.warn(render_report(findings), UserWarning)


def main(argv):
    knowledge = knowledge_file(argv)
    if "--built" in argv:
        findings = scan_built(Path(option_value(argv, "--built")), ROOT, knowledge)
        print(render_report(findings, knowledge))
        return 1 if any(f.rule in BLOCKING_RULES for f in findings) else 0
    print(render_report(ordered(scan(ROOT, knowledge) + scan_fresh_build(ROOT, knowledge) + plugin_findings(ROOT)),
                        knowledge))
    return 0


if __name__ == "__main__":
    if "--report" in sys.argv or "--built" in sys.argv:
        raise SystemExit(main(sys.argv[1:]))
    unittest.main()
