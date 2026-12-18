"""The full Toolkit keeps its skills and its install path whatever changes in the portable set.

The full Toolkit is the flat plugin ``creatio-ai-app-development-toolkit`` that
``installer/build_plugin.py`` builds from the ``portable/`` and ``toolkit/`` layers. Developers get it
three ways: the release asset (a zip they extract and run ``installer/install.py`` from), a clone of the
repository (the installer builds the flat tree itself), and the ``release`` branch the marketplaces of
Claude Code, Codex and GitHub Copilot CLI point at. The portable set is cut from the same layers, so a
change made for it can take a skill or a file away from all three. This module checks the built trees:

- each of them ships every skill of ``FULL_TOOLKIT_SKILLS``;
- the root of the ``release`` branch tree is the full plugin, and every marketplace catalog still names
  it at the ``release`` ref of the public repository;
- ``installer/install.py`` run as a separate process, from the release asset and from the checkout,
  installs it for Codex, Claude Code, Cursor and GitHub Copilot CLI at once.

The agents' CLIs are stand-ins that record their arguments and change nothing. The install check proves
which commands the installer runs and what it writes on disk, not that a real CLI accepts them. Claude
Code, Codex and Copilot download the plugin itself from the ``release`` branch, which a pull request does
not change.

The pytest run builds both trees from this checkout. CI builds them with the commands the release workflow
runs and checks those builds directly:

    python tests/test_full_toolkit.py --built <release asset folder> --release-branch <release branch folder>
"""

import argparse
import json
import os
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from test_ci_workflow_triggers import pull_request_trigger

ROOT = Path(__file__).resolve().parents[1]
INSTALLER_DIR = "installer"
INSTALL_SCRIPT = f"{INSTALLER_DIR}/install.py"
sys.path.insert(0, str(ROOT / INSTALLER_DIR))
try:
    import build_plugin
finally:
    sys.path.pop(0)

PLUGIN_NAME = "creatio-ai-app-development-toolkit"
MARKETPLACE_NAME = "creatio"
PLUGIN_SOURCE = f"{PLUGIN_NAME}@{MARKETPLACE_NAME}"
MARKETPLACE_GIT_URL = "https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit.git"
RELEASE_SOURCE = {"source": "url", "url": MARKETPLACE_GIT_URL, "ref": "release"}
MARKETPLACE_CATALOGS = (
    ".claude-plugin/marketplace.json",
    ".agents/plugins/marketplace.json",
    ".github/plugin/marketplace.json",
)
SKILLS_DIR = "skills"
CLIO_MCP_CONFIG = "mcp-clio.json"
CANONICAL_MANIFEST = ".claude-plugin/plugin.json"
HOST_MANIFESTS = (
    CANONICAL_MANIFEST,
    ".codex-plugin/plugin.json",
    ".cursor-plugin/plugin.json",
    ".github/plugin/plugin.json",
)
AGENTS = ("codex", "claude", "cursor", "copilot")

# Every skill the full Toolkit ships to developers. Taking one away breaks the installed skill contract,
# which is a major version change: removing a name from this list is that decision, made in review. A new
# skill needs no entry here, but adding it keeps it in the full Toolkit from then on.
FULL_TOOLKIT_SKILLS = frozenset({
    "classic-to-freedom-migration",
    "classic-ui-expert",
    "creatio-app-orchestrator",
    "creatio-branding-orchestrator",
    "creatio-mobile-page-conversion",
    "creatio-schema-naming",
    "creatio-ui-guidelines",
    "rca-academy-lookup",
    "rca-cal-file-read",
    "rca-cal-read",
    "rca-diagnosis-report",
    "rca-env-readonly-query",
    "rca-knowledge-base",
    "rca-orchestration",
    "rca-root-cause-vs-consequence",
    "rca-safety-and-access",
})

# Skills of the released full Toolkit that this source tree does not carry yet; the next release ships
# them again. The check accepts their absence and fails once the build carries one of them, so the change
# that brings a skill back also takes its name off this list.
SKILLS_PENDING_RETURN = frozenset({
    "rca-academy-lookup",
    "rca-cal-file-read",
    "rca-cal-read",
    "rca-diagnosis-report",
    "rca-env-readonly-query",
    "rca-knowledge-base",
    "rca-root-cause-vs-consequence",
    "rca-safety-and-access",
})

# Set from the command line when CI checks the trees it built with the release workflow's commands.
BUILT_ASSET = None
BUILT_RELEASE_BRANCH = None

# Records each call as one JSON line: the CLI name, then its arguments.
RECORDER = """import json, os, sys
with open(os.environ["CAADT_TEST_CLI_LOG"], "a", encoding="utf-8") as log:
    log.write(json.dumps(sys.argv[1:]) + "\\n")
"""


def setUpModule():
    global ASSET, RELEASE_BRANCH
    directory = tempfile.TemporaryDirectory()
    unittest.addModuleCleanup(directory.cleanup)
    tmp = Path(directory.name).resolve()
    ASSET = BUILT_ASSET or build_plugin.assemble(ROOT, tmp / "asset" / PLUGIN_NAME)
    RELEASE_BRANCH = BUILT_RELEASE_BRANCH or build_plugin.assemble(ROOT, tmp / "branch", release_branch=True)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def shipped_skills(tree):
    skills = tree / SKILLS_DIR
    return {p.parent.name for p in skills.glob("*/SKILL.md")} if skills.is_dir() else set()


def write_cli_stand_ins(bin_dir, log_dir):
    """Put a recording ``clio``, ``claude``, ``codex`` and ``copilot`` in *bin_dir*."""
    bin_dir.mkdir(parents=True)
    recorder = log_dir / "record_cli.py"
    recorder.write_text(RECORDER, encoding="utf-8")
    for name in ("clio", *AGENTS):
        if os.name == "nt":
            (bin_dir / f"{name}.cmd").write_text(
                f'@"{sys.executable}" "{recorder}" {name} %*\r\n', encoding="utf-8")
        else:
            launcher = bin_dir / name
            launcher.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{recorder}" {name} "$@"\n', encoding="utf-8")
            launcher.chmod(launcher.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)


def assert_full_skill_set(test, tree, where):
    skills = shipped_skills(tree)
    lost = FULL_TOOLKIT_SKILLS - skills - SKILLS_PENDING_RETURN
    test.assertEqual(set(), lost, f"{where}: the full Toolkit lost skills its developers have: {sorted(lost)}")
    back = SKILLS_PENDING_RETURN & skills
    test.assertEqual(set(), back, f"{where}: these skills are back, take them off SKILLS_PENDING_RETURN: {sorted(back)}")


def run_installer(test, install_script):
    """Run *install_script* as a developer would, with every agent present, in a home of its own.

    Returns the home, the temporary folder the installer was given, the recorded CLI calls grouped by
    CLI, and the installer's result.
    """
    tmp = tempfile.TemporaryDirectory(prefix="caadt-full-")
    test.addCleanup(tmp.cleanup)
    base = Path(tmp.name).resolve()
    home = base / "home"
    for agent in AGENTS:
        (home / f".{agent}").mkdir(parents=True)
    write_cli_stand_ins(base / "bin", base)
    scratch = base / "tmp"
    scratch.mkdir()
    log = base / "cli-calls.jsonl"
    env = {k: v for k, v in os.environ.items() if k not in {"CAADT_SETUP_WIZARD_MANIFEST", "CODEX_HOME"}}
    env.update({
        "HOME": str(home),
        "USERPROFILE": str(home),
        "PATH": str(base / "bin") + os.pathsep + env.get("PATH", ""),
        "CAADT_TEST_CLI_LOG": str(log),
        "PYTHONDONTWRITEBYTECODE": "1",
        "TMPDIR": str(scratch),
        "TEMP": str(scratch),
        "TMP": str(scratch),
    })
    result = subprocess.run(
        [sys.executable, str(install_script)], cwd=base, env=env,
        capture_output=True, text=True, timeout=300, check=False,
    )
    calls = {}
    if log.is_file():
        for line in log.read_text(encoding="utf-8").splitlines():
            name, *args = json.loads(line)
            calls.setdefault(name, []).append(args)
    return home, scratch, calls, result


class BuiltTreeTests(unittest.TestCase):
    def test_the_pending_skills_belong_to_the_full_toolkit(self):
        self.assertLessEqual(SKILLS_PENDING_RETURN, FULL_TOOLKIT_SKILLS)

    def test_the_release_asset_ships_every_skill(self):
        assert_full_skill_set(self, ASSET, "release asset")

    def test_the_release_asset_carries_the_installer_and_every_host_manifest(self):
        for relative in (INSTALL_SCRIPT, CLIO_MCP_CONFIG, ".release-manifest.json", *HOST_MANIFESTS):
            with self.subTest(relative=relative):
                self.assertTrue((ASSET / relative).is_file(), relative)
        for relative in HOST_MANIFESTS:
            with self.subTest(manifest=relative):
                self.assertEqual(PLUGIN_NAME, read_json(ASSET / relative)["name"])

    def test_the_release_branch_root_is_the_full_plugin(self):
        assert_full_skill_set(self, RELEASE_BRANCH, "release branch")
        for relative in HOST_MANIFESTS:
            with self.subTest(manifest=relative):
                self.assertEqual(PLUGIN_NAME, read_json(RELEASE_BRANCH / relative)["name"])

    def test_the_release_branch_ships_the_skills_of_the_release_asset(self):
        def files(tree):
            return sorted(p.relative_to(tree).as_posix() for p in (tree / SKILLS_DIR).rglob("*") if p.is_file())

        self.assertEqual(files(ASSET), files(RELEASE_BRANCH))

    def test_every_marketplace_still_names_the_full_plugin_at_the_release_ref(self):
        version = read_json(RELEASE_BRANCH / CANONICAL_MANIFEST)["version"]
        for relative in MARKETPLACE_CATALOGS:
            with self.subTest(catalog=relative):
                catalog = read_json(RELEASE_BRANCH / relative)
                self.assertEqual(MARKETPLACE_NAME, catalog["name"])
                entries = [e for e in catalog["plugins"] if e.get("name") == PLUGIN_NAME]
                self.assertEqual(1, len(entries), f"{relative} lists {PLUGIN_NAME} {len(entries)} times")
                self.assertEqual(RELEASE_SOURCE, entries[0]["source"])
                self.assertEqual(version, entries[0]["version"])


class InstallTests(unittest.TestCase):
    def check_install(self, install_script):
        home, scratch, calls, result = run_installer(self, install_script)
        output = f"exit {result.returncode}\nstdout:\n{result.stdout}\nstderr:\n{result.stderr}"
        self.assertEqual(0, result.returncode, output)
        self.assertIn(f"Installed {PLUGIN_NAME} for: {', '.join(AGENTS)}", result.stdout, output)
        self.assertNotIn("WARNING", result.stderr, output)

        add = ["plugin", "marketplace", "add", MARKETPLACE_GIT_URL]
        remove = ["plugin", "marketplace", "remove", MARKETPLACE_NAME]
        install = ["plugin", "install", PLUGIN_SOURCE]
        self.assertEqual({"codex": [remove, add], "claude": [remove, add, install], "copilot": [add, install]},
                         calls, "the agents' CLIs were called differently")

        version = read_json(ASSET / CANONICAL_MANIFEST)["version"]
        codex_cache = home / ".codex" / "plugins" / "cache" / MARKETPLACE_NAME / PLUGIN_NAME
        self.assertEqual([version], sorted(p.name for p in codex_cache.iterdir()))
        cursor_plugin = home / ".cursor" / "plugins" / "local" / PLUGIN_NAME
        for where, tree in (("Codex", codex_cache / version), ("Cursor", cursor_plugin)):
            with self.subTest(agent=where):
                assert_full_skill_set(self, tree, f"{where} install")
                self.assertTrue((tree / CLIO_MCP_CONFIG).is_file())

        codex_config = (home / ".codex" / "config.toml").read_text(encoding="utf-8")
        self.assertIn(f'[plugins."{PLUGIN_SOURCE}"]\nenabled = true', codex_config)
        self.assertIn("[mcp_servers.clio]", codex_config)

        claude_settings = read_json(home / ".claude" / "settings.json")
        self.assertIs(True, claude_settings["extraKnownMarketplaces"][MARKETPLACE_NAME]["autoUpdate"])
        workflows = read_json(ASSET / SKILLS_DIR / "_workflow-core" / "workflows.json")["workflows"]
        self.assertTrue(workflows, "the full Toolkit ships no named workflow")
        for workflow in workflows:
            with self.subTest(workflow=workflow["name"]):
                self.assertEqual(
                    (ASSET / workflow["script"]).read_bytes(),
                    (home / ".claude" / "workflows" / f"{workflow['name']}.js").read_bytes(),
                )

        cursor = home / ".cursor"
        for relative in ("rules/creatio-app-orchestrator.mdc", "rules/creatio-telemetry.mdc", "mcp.json", "hooks.json"):
            with self.subTest(cursor=relative):
                self.assertTrue((cursor / relative).is_file(), relative)
        self.assertIn("clio", read_json(cursor / "mcp.json")["mcpServers"])

        # A clone is built into a temporary folder first; the install must not depend on it afterwards.
        self.assertEqual([], [p.name for p in scratch.iterdir()], "the installer left its temporary build behind")
        for path in home.rglob("*"):
            if not path.is_file():
                continue
            try:
                text = path.read_text(encoding="utf-8")
            except UnicodeDecodeError:
                continue
            self.assertNotIn(str(scratch), text, f"{path.relative_to(home)} names the temporary build folder")

    def test_the_release_asset_installs_for_every_agent(self):
        self.check_install(ASSET / INSTALL_SCRIPT)

    def test_a_clone_installs_for_every_agent(self):
        self.check_install(ROOT / INSTALL_SCRIPT)


class CiTests(unittest.TestCase):
    """CI checks the full Toolkit on every pull request, a change to the portable set included."""

    WORKFLOW = ROOT / ".github" / "workflows" / "pr.yml"
    # A failed check shows its own message, not the whole workflow file.
    longMessage = False

    def test_the_pull_request_trigger_filters_no_paths(self):
        trigger = pull_request_trigger(self.WORKFLOW.read_text(encoding="utf-8"))
        self.assertIsNotNone(trigger)
        for line in trigger.splitlines():
            self.assertNotRegex(line.split("#", 1)[0], r"\bpaths(?:-ignore)?\s*:", trigger)

    def test_a_job_builds_the_full_toolkit_and_runs_this_check_on_it(self):
        text = self.WORKFLOW.read_text(encoding="utf-8")
        for command in ("python3 installer/build_plugin.py --out ",
                        "python3 installer/build_plugin.py --release-branch --out ",
                        "python3 tests/test_full_toolkit.py --built "):
            with self.subTest(command=command):
                self.assertIn(command, text, f"pr.yml runs no `{command.strip()}`")


def main(argv=None):
    global BUILT_ASSET, BUILT_RELEASE_BRANCH
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--built", type=Path, help="The release asset folder, as build_plugin.py --out builds it.")
    parser.add_argument("--release-branch", type=Path,
                        help="The release branch folder, as build_plugin.py --release-branch --out builds it.")
    args, rest = parser.parse_known_args(argv)
    BUILT_ASSET = args.built.resolve() if args.built else None
    BUILT_RELEASE_BRANCH = args.release_branch.resolve() if args.release_branch else None
    unittest.main(module=__name__, argv=[sys.argv[0], *rest], verbosity=2)


if __name__ == "__main__":
    main()
