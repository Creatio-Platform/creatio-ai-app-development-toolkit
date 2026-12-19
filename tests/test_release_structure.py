import json
import re
import unittest
from pathlib import Path

from plugin_tree import assemble_for_module
from test_architecture_rules import RCA_SIBLING_PATH, rca_skills, skill_folders


ROOT = Path(__file__).resolve().parents[1]

# GitHub Copilot's skill loader drops any skill whose `description` exceeds this
# limit; Claude Code / Codex do not enforce it. The
# creatio-ui-guidelines description silently grew past the cap and Copilot
# stopped loading the skill. Pin the invariant so a future edit fails CI here
# rather than shipping green and breaking Copilot discovery.
#
# Measured in UTF-8 BYTES, not code points (hence the _BYTES name): descriptions
# may contain multi-byte chars, so a byte-based loader cap can trip while the
# code-point count still looks safe. Always compare against
# len(description.encode("utf-8")).
#
# PROVISIONAL VALUE. 1024 is inferred, not documented by Copilot:
# measured ~1084-byte description dropped, ~646 loaded, and ~1024 is the working
# estimate of the threshold. The inclusive-vs-exclusive boundary is likewise
# unconfirmed. Keep real headroom below this number (do not tune a description
# right up to it), and tighten the value if Copilot's true cap is established.
MAX_SKILL_DESCRIPTION_BYTES = 1024

# Exact substrings a skill's description MUST keep so keyword/substring routers
# (some agents) still auto-load it. This pins the LOWER bound the byte cap does
# not: trimming under the cap must not silently drop a load-bearing trigger.
LOAD_BEARING_DESCRIPTION_SUBSTRINGS = {
    # The orchestrator is the ENTRYPOINT, so its description is the only thing that can attract a
    # cold "create an app" request. Naming only the toolkit's own artifacts ("Business
    # Plans", "approved plan"); a live run on the plain prompt "Create Verrify1 app. It should
    # have..." never selected the skill and fell through to clio MCP alone, so none of the toolkit's
    # gates applied. These substrings are the user-intent triggers that recovery depends on — a
    # future trim must not drop them the way a cap-driven trim drops the ui-guidelines ones.
    "creatio-app-orchestrator": [
        "Creatio app", "create", "generate", "scaffold", "add", "section", "Apply proactively",
    ],
    "creatio-ui-guidelines": [
        "Creatio", "Freedom UI", "record page", "form page", "list page", "detail",
        "expanded list", "expansion panel", "datagrid", "lookup", "field group", "tab",
        "profile island", "mini page", "dialog", "section", "page layout",
        "UI review", "UX audit",
    ],
}


def setUpModule():
    global PLUGIN
    PLUGIN = assemble_for_module()


def read_json(relative_path):
    return json.loads((PLUGIN / relative_path).read_text(encoding="utf-8"))


def skill_dirs():
    """Skill directories exposed to hosts by the assembled plugin."""
    return sorted(p for p in (PLUGIN / "skills").iterdir()
                  if p.is_dir() and not p.name.startswith("_"))


def parse_fenced_flat_mapping(text):
    """Parse a ``---``-fenced flat ``key: "value"`` mapping without PyYAML.

    The skill openai.yaml manifests are a fixed, self-authored shape — a few flat
    string keys between ``---`` fences — so a small line parser is enough and
    keeps these structural checks free of a YAML library. Only
    TOP-LEVEL (non-indented) keys are collected, so a divergent nested shape
    (e.g. keys under an ``interface:`` wrapper) is NOT silently flattened — it
    surfaces as a missing required key.
    """
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        raise ValueError("missing opening '---' fence")
    closed = False
    mapping = {}
    for line in lines[1:]:
        if line.strip() == "---":
            closed = True
            break
        if not line or line[0].isspace() or line.lstrip().startswith("#"):
            continue
        if ":" not in line:
            continue
        key, _, value = line.partition(":")
        mapping[key.strip()] = value.strip().strip('"').strip("'").strip()
    if not closed:
        raise ValueError("missing closing '---' fence")
    return mapping


def looks_like_path(token):
    """True if a backtick token looks like a file path: a directory separator
    plus a final ``name.ext`` segment with an alphanumeric extension.

    Plain string logic (no regex) so it cannot trip a ReDoS hotspot (Sonar
    python:S5852); equivalent to the former ``.+/.+\\.[A-Za-z0-9]+$`` pattern.
    """
    head, sep, tail = token.rpartition("/")
    if not sep or not head:
        return False
    name, dot, ext = tail.rpartition(".")
    # A real file extension is never all-digits, so a version-ish token like
    # `3.3.1/3.3.3` is not treated as a path.
    return bool(name) and bool(dot) and ext.isalnum() and not ext.isdigit()


class ReleaseStructureTests(unittest.TestCase):
    def test_root_plugin_manifests_exist_and_share_identity(self):
        manifests = [
            read_json(".claude-plugin/plugin.json"),
            read_json(".codex-plugin/plugin.json"),
            read_json(".cursor-plugin/plugin.json"),
            read_json(".github/plugin/plugin.json"),
        ]

        for manifest in manifests:
            self.assertEqual(manifest["name"], "creatio-ai-app-development-toolkit")
            self.assertRegex(manifest["version"], r"^\d+\.\d+\.\d+$")
            self.assertIn("Creatio", manifest["description"])

        for name in (".codex-plugin/plugin.json", ".cursor-plugin/plugin.json"):
            skills_path = read_json(name)["skills"]
            self.assertEqual(skills_path, "./skills/")
            self.assertTrue((PLUGIN / skills_path).is_dir(), name)

        cursor = read_json(".cursor-plugin/plugin.json")
        self.assertEqual(cursor["displayName"], "Creatio AI App Development Toolkit")
        self.assertEqual(cursor["rules"], "./rules/")
        self.assertEqual(cursor["mcpServers"], "./mcp-clio.json")

    def test_public_trigger_text_uses_general_creatio_app_wording(self):
        public_text_paths = [
            ".claude-plugin/plugin.json",
            ".codex-plugin/plugin.json",
            ".cursor-plugin/plugin.json",
            ".github/plugin/plugin.json",
            ".claude-plugin/marketplace.json",
            ".github/plugin/marketplace.json",
            "toolkit/skills/creatio-app-orchestrator/SKILL.md",
            "rules/creatio-app-orchestrator.mdc",
        ]

        for relative_path in public_text_paths:
            content = (ROOT / relative_path).read_text(encoding="utf-8").lower()
            self.assertIn("creatio app", content, relative_path)
            self.assertNotIn("composable app", content, relative_path)
            self.assertNotIn("composable application", content, relative_path)

    def test_mcp_config_runs_global_clio_mcp_server(self):
        config = read_json("mcp-clio.json")
        clio = config["mcpServers"]["clio"]
        self.assertEqual(clio["command"], "clio")
        self.assertEqual(clio["args"], ["mcp-server"])

    def test_cursor_plugin_rule_is_valid(self):
        self.assertFalse((ROOT / ".cursor").exists())
        rule_path = PLUGIN / "rules/creatio-app-orchestrator.mdc"
        rule = rule_path.read_text(encoding="utf-8")
        self.assertTrue(rule.startswith("---\n"))
        self.assertIn("description:", rule)
        self.assertIn("alwaysApply: false", rule)
        self.assertIn("Creatio App Orchestrator", rule)
        self.assertIn("../skills/creatio-app-orchestrator/references/requirements-gathering.md", rule)
        # The rule sits one level below the toolkit root, so every referenced
        # path must be anchored with `../` and resolve to a real file when
        # joined to the rule's own directory (how a host resolves it at
        # runtime), not when joined to the repo root.
        self._assert_anchored_paths_resolve(rule_path, ("../",))

    def test_marketplace_catalogs_point_to_plugin(self):
        claude = read_json(".claude-plugin/marketplace.json")
        codex = read_json(".agents/plugins/marketplace.json")
        copilot = read_json(".github/plugin/marketplace.json")
        canonical_version = read_json(".claude-plugin/plugin.json")["version"]
        cursor_version = read_json(".cursor-plugin/plugin.json")["version"]
        self.assertEqual(cursor_version, canonical_version)

        self.assertEqual(claude["plugins"][0]["name"], "creatio-ai-app-development-toolkit")
        self.assertEqual(claude["plugins"][0]["version"], canonical_version)
        # Claude and Copilot marketplaces pin the plugin payload to the moving
        # `release` branch so installs always fetch the latest published release
        # rather than whatever sits on main. The release workflow force-updates
        # `release` to the released SHA after `gh release create`. See
        # docs/install.md → "Release-pinned plugin source".
        self.assertEqual(
            claude["plugins"][0]["source"],
            {
                "source": "url",
                "url": "https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit.git",
                "ref": "release",
            },
        )

        plugin = codex["plugins"][0]
        self.assertEqual(plugin["name"], "creatio-ai-app-development-toolkit")
        self.assertEqual(plugin["version"], canonical_version)
        # Codex marketplace pins the plugin payload to the moving `release`
        # branch via `source.url + ref`, matching Claude/Copilot exactly. The
        # plugin payload is fetched separately at the `release` SHA into
        # Codex CLI's plugin cache; the marketplace clone itself tracks `main`
        # (where this marketplace.json lives).
        self.assertEqual(
            plugin["source"],
            {
                "source": "url",
                "url": "https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit.git",
                "ref": "release",
            },
        )

        self.assertEqual(copilot["plugins"][0]["name"], "creatio-ai-app-development-toolkit")
        self.assertEqual(copilot["plugins"][0]["version"], canonical_version)
        self.assertEqual(
            copilot["plugins"][0]["source"],
            {
                "source": "url",
                "url": "https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit.git",
                "ref": "release",
            },
        )

    def _assert_anchored_paths_resolve(self, entry_path, anchor_prefixes):
        """Check that read paths resolve from the installed entry file's directory."""
        content = entry_path.read_text(encoding="utf-8")
        references = re.findall(r"`([^`]+)`", content)
        root_read_files = {"AGENTS.md", "mcp-clio.json"}

        path_refs = [
            ref for ref in references
            if ("/" in ref and not ref.endswith("/")) or ref in root_read_files
        ]
        self.assertGreater(
            len(path_refs), 0, f"{entry_path.name}: no toolkit file references found"
        )
        for ref in path_refs:
            self.assertTrue(
                ref.startswith(anchor_prefixes),
                f"{entry_path.name}: `{ref}` has no allowed prefix {anchor_prefixes}",
            )
            resolved = (entry_path.parent / ref).resolve()
            self.assertTrue(resolved.is_file(), f"{entry_path.name}: `{ref}` -> {resolved}")
            self.assertTrue(resolved.is_relative_to(PLUGIN), ref)
            if entry_path.name == "SKILL.md":
                self.assertTrue(resolved.is_relative_to(entry_path.parent), ref)

    def test_main_skill_frontmatter_and_references_are_valid(self):
        skill = PLUGIN / "skills/creatio-app-orchestrator/SKILL.md"
        content = skill.read_text(encoding="utf-8")

        self.assertTrue(content.startswith("---\n"))
        self.assertIn("name: creatio-app-orchestrator", content)
        self.assertIn("description:", content)
        self._assert_anchored_paths_resolve(skill, ("references/", "engine/", "./"))

    def test_orchestrator_entry_files_share_the_skill_local_load_order(self):
        skill = (PLUGIN / "skills/creatio-app-orchestrator/SKILL.md").read_text(encoding="utf-8")
        rule = (PLUGIN / "rules/creatio-app-orchestrator.mdc").read_text(encoding="utf-8")
        prefix = "../skills/creatio-app-orchestrator/"
        validator = f" using `{prefix}engine/plan-validator.mjs`"

        def load_order(content):
            start = content.index("1. Read", content.index("## Load Order"))
            return content[start:content.index("## Analytics Context", start)].strip()

        self.assertIn("holds this `SKILL.md`", skill)
        self.assertIn("Resolve the paths below from the folder that holds this rule.", rule)
        self.assertIn(validator, load_order(rule))
        self.assertEqual(
            load_order(skill),
            load_order(rule).replace(validator, "").replace(prefix, ""),
        )
        for content in (skill, rule):
            self.assertNotIn("## File resolution", content)
            self.assertNotIn("If you cannot read", content)
        for shipped_skill in PLUGIN.glob("skills/*/SKILL.md"):
            shipped = shipped_skill.read_text(encoding="utf-8")
            self.assertNotIn("If you cannot read", shipped, shipped_skill.parent.name)
            self.assertNotIn("`../AGENTS.md`", shipped, shipped_skill.parent.name)

    def test_every_skill_frontmatter_is_valid(self):
        """All shipped skills — not just the orchestrator — must start with a
        YAML front-matter block whose `name:` matches the directory and that
        carries a non-empty `description:`. The orchestrator handoff now makes
        creatio-ui-guidelines load-bearing, so a malformed block in any skill
        breaks discovery with no other signal.
        """
        dirs = skill_dirs()
        self.assertGreaterEqual(len(dirs), 3, "expected at least the three shipped skills")
        for skill_dir in dirs:
            content = (skill_dir / "SKILL.md").read_text(encoding="utf-8")
            # Parse through the shared parser (single parsing path) — it raises
            # on a malformed / unclosed front-matter fence.
            data = parse_fenced_flat_mapping(content)
            self.assertEqual(data.get("name"), skill_dir.name, skill_dir.name)
            description = (data.get("description") or "").strip()
            self.assertTrue(description,
                            f"{skill_dir.name}: empty or missing description:")
            # Upper bound — pin the Copilot description-byte cap: a
            # description over the limit parses fine everywhere but is silently
            # dropped by Copilot, so it must fail here rather than ship green.
            description_bytes = len(description.encode("utf-8"))
            self.assertLessEqual(
                description_bytes, MAX_SKILL_DESCRIPTION_BYTES,
                f"{skill_dir.name}: description is {description_bytes} bytes, "
                f"exceeds Copilot cap of {MAX_SKILL_DESCRIPTION_BYTES}",
            )
            # Lower bound — a trim that stays under the cap must not drop a
            # load-bearing trigger substring (the recurring cap-driven failure).
            for phrase in LOAD_BEARING_DESCRIPTION_SUBSTRINGS.get(skill_dir.name, []):
                self.assertIn(
                    phrase, description,
                    f"{skill_dir.name}: description lost load-bearing trigger "
                    f"substring '{phrase}' — keyword routers may stop auto-loading it",
                )

    # Skills the orchestrator MUST hand off to mid-workflow. These are the
    # orchestrator-driven skills only — standalone skills the user invokes
    # directly (e.g. a migration skill) are deliberately NOT listed and are not
    # expected to be wired into the orchestrator.
    ORCHESTRATOR_HANDOFF_SKILLS = ("creatio-ui-guidelines", "creatio-schema-naming", "creatio-mobile-page-conversion")

    def test_orchestrator_wires_its_handoff_skills(self):
        """Each orchestrator-driven skill must exist and be referenced by name in
        the orchestrator SKILL.md. There is no generic skill registry, so the
        handoff is hand-written prose — this test is what enforces that a
        load-bearing handoff skill was actually wired (and keeps being wired).

        This intentionally does NOT require every shipped skill to be wired:
        standalone skills are invoked directly and have no orchestrator handoff.
        """
        orchestrator = (ROOT / "toolkit/skills/creatio-app-orchestrator/SKILL.md").read_text(encoding="utf-8")
        for name in self.ORCHESTRATOR_HANDOFF_SKILLS:
            self.assertTrue(
                (PLUGIN / "skills" / name / "SKILL.md").exists(),
                f"{name}/SKILL.md is required by the orchestrator handoff",
            )
            self.assertIn(
                name, orchestrator,
                f"orchestrator SKILL.md must hand off to `{name}` by name "
                f"(no generic skill registry enforces this otherwise)",
            )

    def test_every_skill_openai_manifest_has_consistent_shape(self):
        """Every skills/*/agents/openai.yaml must be a single flat YAML document
        with the same keys the launcher reads (display_name, short_description,
        default_prompt) — and must NOT nest them under an `interface:` wrapper.
        A divergent shape makes the skill present/launch inconsistently with its
        siblings.
        """
        for skill_dir in skill_dirs():
            manifest_path = skill_dir / "agents" / "openai.yaml"
            self.assertTrue(manifest_path.exists(), f"{skill_dir.name}: missing agents/openai.yaml")
            # The manifest is a `---`-fenced flat mapping; parse top-level keys
            # only so a nested `interface:` shape surfaces as missing keys rather
            # than being silently flattened.
            data = parse_fenced_flat_mapping(manifest_path.read_text(encoding="utf-8"))
            self.assertNotIn(
                "interface", data,
                f"{skill_dir.name}: openai.yaml must not nest keys under `interface:`",
            )
            for key in ("display_name", "short_description", "default_prompt"):
                self.assertIn(key, data, f"{skill_dir.name}: openai.yaml missing `{key}`")
                self.assertTrue(data[key].strip(), f"{skill_dir.name}: `{key}` is empty")

    def test_orchestrator_openai_manifest_carries_the_same_load_bearing_triggers(self):
        """`agents/openai.yaml` is the ONLY trigger surface an OpenAI-format host reads.

        `LOAD_BEARING_DESCRIPTION_SUBSTRINGS` is enforced above against the SKILL.md front matter
        only, and `test_every_skill_openai_manifest_has_consistent_shape` checks this file's keys but
        never a word of their content. So the entrypoint-trigger fix reached SKILL.md and the Cursor
        rule while this manifest kept the artifact-name-only wording, and nothing failed.

        Scoped to the ENTRYPOINT skill on purpose. It is the one that must fire from a cold request,
        so its three copies have to say the same thing. The other skills' manifests carry deliberately
        shorter summaries than their SKILL.md descriptions, and holding them to the same substring
        list is a separate decision, not this fix.

        `Apply proactively` is excluded: it instructs a Claude-style skill router and has no meaning
        in an OpenAI manifest, which routes on `short_description` / `default_prompt`.
        """
        skill_name = "creatio-app-orchestrator"
        manifest_path = ROOT / "toolkit/skills" / skill_name / "agents" / "openai.yaml"
        data = parse_fenced_flat_mapping(manifest_path.read_text(encoding="utf-8"))
        manifest_text = " ".join(
            data.get(key, "") for key in ("short_description", "default_prompt"))
        for phrase in LOAD_BEARING_DESCRIPTION_SUBSTRINGS[skill_name]:
            if phrase == "Apply proactively":
                continue
            self.assertIn(
                phrase, manifest_text,
                f"{skill_name}: openai.yaml lost load-bearing trigger substring '{phrase}' — "
                f"OpenAI-format hosts would stop matching a plain request",
            )

    def test_skill_relative_references_are_anchored_and_resolve(self):
        """Every link inside a skill's SKILL.md that points to a file the skill
        ships (any folder, not just `references/`) must use an explicit `./`
        anchor and resolve against the skill's own directory at runtime.

        The app orchestrator declares its own folder as the base and uses bare
        `references/` and `engine/` paths. Parent references are covered by the
        architecture rules; the one they allow, an RCA skill's `../rca-<name>/`
        path to a sibling RCA skill, must stay in that sibling's folder here and
        name a file it ships, or a folder for a `<placeholder>`. Detection keys
        on the path shape (a slash + a file extension), NOT on a folder name, so
        a future `./guides/x.md` or `./helpers/x.md` is covered too and a bare
        `guides/x.md` is rejected.

        Both link forms are inspected: backtick code spans (`` `./references/x.md` ``)
        AND markdown links (`[text](./references/x.md)`). External targets
        (`http(s)://…`, anchors, absolute `/…`) are out of scope and ignored.
        """
        checked = 0
        rca = rca_skills(ROOT, skill_folders(ROOT))
        for skill_dir in skill_dirs():
            siblings = rca if skill_dir.name in rca else frozenset()
            content = (skill_dir / "SKILL.md").read_text(encoding="utf-8")
            # Candidates from backtick code spans AND markdown link targets.
            # Both extractions use a single bounded character class (no ambiguous
            # quantifier adjacency), so neither is a ReDoS hotspot.
            backtick = re.findall(r"`([^`]+)`", content)
            md_links = re.findall(r"\]\(([^)\s]+)", content)
            refs = [
                r for r in (backtick + md_links)
                if "://" not in r and not r.startswith(("#", "/")) and looks_like_path(r)
            ]
            for ref in refs:
                sibling = RCA_SIBLING_PATH.match(ref)
                if sibling and sibling.group(1) in siblings:
                    folder = (skill_dir.parent / sibling.group(1)).resolve()
                    target = skill_dir / ref
                    if "<" in target.name:
                        resolved = target.parent.resolve()
                        shipped = resolved.is_dir()
                    else:
                        resolved = target.resolve()
                        shipped = resolved.is_file()
                    self.assertTrue(resolved.is_relative_to(folder), f"{skill_dir.name}: `{ref}` leaves {folder}")
                    self.assertTrue(shipped, f"{skill_dir.name}: `{ref}` -> {resolved}")
                    checked += 1
                    continue
                prefixes = ("./",)
                if skill_dir.name == "creatio-app-orchestrator":
                    prefixes = ("./", "references/", "engine/")
                self.assertTrue(
                    ref.startswith(prefixes),
                    f"{skill_dir.name}: `{ref}` must use a skill-relative prefix {prefixes}",
                )
                resolved = (skill_dir / ref).resolve()
                self.assertTrue(resolved.is_file(), f"{skill_dir.name}: `{ref}` -> {resolved}")
                self.assertTrue(resolved.is_relative_to(skill_dir), ref)
                checked += 1
        # Non-vacuous guard (mirrors _assert_anchored_paths_resolve): at least one
        # skill-relative reference must actually have been checked,
        # so a silently-empty extraction can't let this test pass proving nothing.
        self.assertGreater(
            checked, 0,
            "no skill-relative references were checked — extraction may match nothing",
        )

    def test_no_mcp_registry_or_custom_mcp_package_in_v1(self):
        self.assertFalse((ROOT / "server.json").exists())
        self.assertFalse((ROOT / "packages/caadt-mcp").exists())

    def test_docs_and_runbooks_do_not_reference_deleted_runtime_helper_paths(self):
        docs = [
            *Path(ROOT / "docs").glob("*.md"),
            *(ROOT / "toolkit/skills/creatio-app-orchestrator/references").glob("*.md"),
            *Path(ROOT / "runtime" / "scripts").glob("find_python.*"),
            ROOT / "README.md",
        ]
        stale_paths = [
            r"(?<!runtime/)scripts/mcp_client\.py",
            r"(?<!runtime\\)scripts\\mcp_client\.py",
            r"(?<!runtime/)scripts/workflow_validators\.py",
            r"(?<!runtime\\)scripts\\workflow_validators\.py",
            r"(?<!runtime/)scripts/find_python\.ps1",
            r"(?<!runtime\\)scripts\\find_python\.ps1",
            r"(?<!runtime/)scripts/find_python\.sh",
            r"(?<!runtime\\)scripts\\find_python\.sh",
            r"sys\.path\.insert\(0, ['\"]scripts['\"]\)",
            r"from workflow_validators import",
        ]
        for path in docs:
            content = path.read_text(encoding="utf-8")
            for stale_path in stale_paths:
                self.assertIsNone(re.search(stale_path, content), f"{path}: {stale_path}")

    # The Cursor rule `clio install-toolkit` writes (CursorRuleWriter in clio) reads these files of the installed
    # plugin. They stay as short pointers into the orchestrator skill, so a rule an older clio wrote keeps working.
    CLIO_CURSOR_RULE_POINTERS = {
        "context/INDEX.md": "references/orchestration-contract.md",
        "runbooks/01-environment-setup.md": "references/environment-setup.md",
        "runbooks/02-requirements-gathering.md": "references/requirements-gathering.md",
    }

    def test_removed_workflow_paths_stay_out_of_the_plugin(self):
        retired_paths = (
            "context/business-checklist.md",
            "context/essentials.md",
            "context/naming-conventions.md",
            "context/clio-cli-reference.md",
            "context/model-discovery-evidence.md",
            "runbooks/03-app-implementation.md",
            "runtime/scripts/plan-validator.mjs",
        )
        for retired in retired_paths:
            self.assertFalse((PLUGIN / retired).exists(), retired)
        for path in PLUGIN.rglob("*"):
            if path.is_file() and path.suffix in {".md", ".mdc", ".mjs", ".js", ".json", ".py"}:
                content = path.read_text(encoding="utf-8")
                for retired in (*retired_paths, *self.CLIO_CURSOR_RULE_POINTERS):
                    self.assertNotIn(retired, content, str(path.relative_to(PLUGIN)))

    def test_the_files_the_clio_cursor_rule_reads_point_into_the_orchestrator_skill(self):
        skill = "../skills/creatio-app-orchestrator/"
        for pointer, reference in self.CLIO_CURSOR_RULE_POINTERS.items():
            with self.subTest(pointer=pointer):
                path = PLUGIN / pointer
                content = path.read_text(encoding="utf-8")
                self.assertLessEqual(len(content.splitlines()), 10, "a pointer, not a copy of the workflow")
                self.assertIn("Resolve the paths below from the folder that holds this file.", content)
                refs = re.findall(r"`(\.\./[^`]+)`", content)
                self.assertEqual(refs, [skill + "SKILL.md", skill + reference])
                for ref in refs:
                    self.assertTrue((path.parent / ref).resolve().is_file(), ref)

    def test_shipped_text_names_no_python_under_runtime(self):
        # `runtime/` ships to hosts that have Node but may have no Python, so nothing the
        # release delivers may point the agent at a Python script there.
        shipped = [PLUGIN / "AGENTS.md", PLUGIN / "README.md", ROOT / "docs" / "install.md"]
        for folder in ("context", "rules", "skills", "hooks", "installer", "runtime"):
            shipped.extend(
                path for path in (PLUGIN / folder).rglob("*")
                if path.is_file() and path.suffix in {".md", ".mdc", ".mjs", ".js", ".py", ".json"}
            )
        python_under_runtime = re.compile(
            r"\b(?:mcp_client|clio_mcp_preflight|workflow_validators|path_store)\.py\b"
            r"|from runtime\.scripts|import (?:mcp_client|clio_mcp_preflight|workflow_validators)\b"
        )
        for path in shipped:
            match = python_under_runtime.search(path.read_text(encoding="utf-8", errors="replace"))
            self.assertIsNone(match, f"{path}: {match and match.group(0)}")
        self.assertEqual(sorted(p.name for p in (PLUGIN / "runtime").rglob("*.py")
                                    if p.name != "version_check.py"), [])

    def test_install_docs_lead_with_local_install_command(self):
        install_doc = (ROOT / "docs/install.md").read_text(encoding="utf-8")

        self.assertIn("python installer/install.py", install_doc)
        self.assertIn("Advanced users", install_doc)
        self.assertLess(
            install_doc.index("python installer/install.py"),
            install_doc.index("Advanced users"),
        )

    def test_release_workflow_uses_canonical_manifest_and_safe_input_variable(self):
        workflow = (ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")

        self.assertIn("RELEASE_VERSION: ${{ inputs.version || needs.detect.outputs.version }}", workflow)
        direct_input_lines = [
            line
            for line in workflow.splitlines()
            if "${{ inputs.version }}" in line
            and "RELEASE_VERSION:" not in line
            and "description:" not in line
        ]
        self.assertEqual(direct_input_lines, [])
        self.assertIn("PJ_VERSION=$(jq -r .version .claude-plugin/plugin.json)", workflow)
        self.assertNotIn("jq -r .version plugin.json", workflow)
        self.assertEqual(re.findall(r"- name: Gate (\d+) ", workflow), ["1", "2", "3", "4", "5", "6"])
        # Gate 6 protects against pointing `release` at a SHA whose plugin.json
        # version equals the current release branch's plugin.json version —
        # client cache is keyed by plugin.json:version, so a same-version
        # re-point would be invisible to installed plugins.
        self.assertIn("Gate 6 — new version differs from current `release` branch version", workflow)
        # Release branch must be force-pushed AFTER `gh release create` succeeds
        # so a failed asset upload doesn't strand the pointer ahead of a
        # missing release.
        # Explicit --force-with-lease=<ref>:<expect> is required — bare
        # --force-with-lease degrades to plain --force when pushing a raw
        # SHA:refspec without a tracked local branch.
        self.assertIn(
            'git push origin "$BUILD_SHA:refs/heads/release" --force-with-lease="refs/heads/release:${EXPECTED}"',
            workflow,
        )
        self.assertIn("Verify `release` branch now points to the build commit", workflow)
        self.assertNotIn('node scripts/bump-version.js "$RELEASE_VERSION"', workflow)
        self.assertNotRegex(workflow, r"\bgit commit(?:\s|$)")
        self.assertNotIn("git push origin main", workflow)
        self.assertIn('git push origin "refs/tags/$RELEASE_VERSION"', workflow)

    def test_release_notes_do_not_reference_removed_copilot_manifest_path(self):
        release_notes = (ROOT / "RELEASE-NOTES.md").read_text(encoding="utf-8")

        self.assertNotIn(".copilot-plugin/plugin.json", release_notes)

    def test_release_manifest_has_required_sections(self):
        manifest = read_json(".release-manifest.json")
        self.assertIn("plugin_runtime", manifest)
        self.assertIn("release_extras", manifest)
        self.assertIsInstance(manifest["plugin_runtime"], list)
        self.assertIsInstance(manifest["release_extras"], list)
        self.assertGreater(len(manifest["plugin_runtime"]), 0)
        self.assertGreater(len(manifest["release_extras"]), 0)

    def test_release_manifest_paths_exist(self):
        manifest = read_json(".release-manifest.json")
        for relative_path in [*manifest["plugin_runtime"], *manifest["release_extras"]]:
            self.assertTrue(
                (PLUGIN / relative_path).exists(),
                f"{relative_path} listed in .release-manifest.json but does not exist",
            )

    def test_release_manifest_no_duplicates(self):
        manifest = read_json(".release-manifest.json")
        combined = [*manifest["plugin_runtime"], *manifest["release_extras"]]
        self.assertEqual(len(combined), len(set(combined)),
                         "Duplicate path between plugin_runtime and release_extras")
        self.assertEqual(len(manifest["plugin_runtime"]), len(set(manifest["plugin_runtime"])))
        self.assertEqual(len(manifest["release_extras"]), len(set(manifest["release_extras"])))

    def test_plugin_runtime_excludes_dev_artifacts(self):
        manifest = read_json(".release-manifest.json")
        forbidden_prefixes = (
            "tests",
            "docs",
            "tmp",
            "installer",
            ".github/workflows",
            ".pytest_cache",
            ".git",
            "node_modules",
        )
        for relative_path in manifest["plugin_runtime"]:
            for prefix in forbidden_prefixes:
                self.assertFalse(
                    relative_path == prefix or relative_path.startswith(prefix + "/"),
                    f"plugin_runtime must not include dev artifact: {relative_path}",
                )

    def test_release_manifest_covers_installer_and_excludes_release_notes(self):
        manifest = read_json(".release-manifest.json")
        self.assertIn("installer", manifest["release_extras"])
        self.assertNotIn("RELEASE-NOTES.md", manifest["release_extras"])

    def test_release_workflow_builds_and_uploads_curated_asset(self):
        workflow = (ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")
        self.assertIn(".release-manifest.json", workflow)
        self.assertIn('python3 installer/build_plugin.py --out "$OUT"', workflow)
        self.assertIn("creatio-ai-app-development-toolkit-${RELEASE_VERSION}.zip", workflow)
        # Asset is attached via `gh release create` (draft → upload → publish in
        # one call) so a transient upload failure leaves a draft instead of a
        # published release whose asset 404s. A separate `gh release upload`
        # step must NOT exist — it would re-introduce the partial-state window.
        self.assertNotIn("gh release upload", workflow)
        self.assertRegex(
            workflow,
            r'gh release create "\$RELEASE_VERSION"[^\n]*\\\n'
            r'(?:[ \t]*--[^\n]*\\\n)*'
            r'[ \t]*"/tmp/creatio-ai-app-development-toolkit-\$\{RELEASE_VERSION\}\.zip"',
        )

    def test_gh_steps_set_gh_host_for_custom_hosts(self):
        """gh CLI on non-github.com hosts refuses commands when it
        cannot identify the API host. `GH_TOKEN` alone is not enough — gh only
        auto-detects github.com from git remotes; custom hostnames require
        GH_HOST to be set explicitly. Derive it from GITHUB_SERVER_URL so the
        workflow remains host-agnostic."""
        workflow = (ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")
        release_step = re.search(
            r"- name: Create GitHub Release with asset\n"
            r"(?P<body>(?:[ \t]+.*\n)+?)(?=\n[ \t]{6}- name:|\Z)",
            workflow,
        )
        self.assertIsNotNone(release_step, "release workflow must create the GitHub Release")
        step_body = release_step.group("body")
        self.assertIn('gh release create "$RELEASE_VERSION"', step_body)
        self.assertIn('export GH_HOST="${GITHUB_SERVER_URL#http://}"', step_body)
        self.assertIn('export GH_HOST="${GH_HOST#https://}"', step_body)
        self.assertIn('export GH_HOST="${GH_HOST%/}"', step_body)


class HelperFunctionTests(unittest.TestCase):
    """Unit tests for the non-trivial helpers that replace a library
    (parse_fenced_flat_mapping ~ PyYAML, looks_like_path ~ a path regex)."""

    def test_parse_valid_flat_mapping(self):
        text = '---\ndisplay_name: "A"\nshort_description: "B"\ndefault_prompt: "C"\n---\n'
        self.assertEqual(
            parse_fenced_flat_mapping(text),
            {"display_name": "A", "short_description": "B", "default_prompt": "C"},
        )

    def test_parse_collects_top_level_keys_only(self):
        # A nested `interface:` shape must NOT be flattened — only the top-level
        # `interface` key is seen, so required keys read as absent.
        text = '---\ninterface:\n  display_name: "A"\n---\n'
        data = parse_fenced_flat_mapping(text)
        self.assertEqual(set(data), {"interface"})
        self.assertNotIn("display_name", data)

    def test_parse_ignores_comments_and_blank_lines(self):
        text = '---\n# a comment\n\ndisplay_name: "A"\n---\n'
        self.assertEqual(parse_fenced_flat_mapping(text), {"display_name": "A"})

    def test_parse_strips_surrounding_quotes(self):
        self.assertEqual(parse_fenced_flat_mapping("---\nk: 'v'\n---\n"), {"k": "v"})

    def test_parse_requires_opening_fence(self):
        with self.assertRaises(ValueError):
            parse_fenced_flat_mapping('display_name: "A"\n---\n')

    def test_parse_requires_closing_fence(self):
        with self.assertRaises(ValueError):
            parse_fenced_flat_mapping('---\ndisplay_name: "A"\n')

    def test_looks_like_path_accepts_relative_file_paths(self):
        for token in ("./references/x.md", "../../AGENTS.md", "a/b.json", "x/y/z.yaml"):
            self.assertTrue(looks_like_path(token), token)

    def test_looks_like_path_rejects_non_paths(self):
        for token in ("crt.Input", "layoutConfig", "get-tool-contract",
                      "a/b", "a/.md", "3.3.1/3.3.3", "plain"):
            self.assertFalse(looks_like_path(token), token)


if __name__ == "__main__":
    unittest.main()
