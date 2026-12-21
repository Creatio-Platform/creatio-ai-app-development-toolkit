"""The flat plugin tree is built from the layered sources through the release manifest."""

import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "installer"))
try:
    import build_plugin
finally:
    sys.path.pop(0)


def make_tree(test, files, manifest):
    tmp = tempfile.TemporaryDirectory()
    test.addCleanup(tmp.cleanup)
    root = Path(tmp.name)
    for rel, text in files.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    (root / ".release-manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    return root


class AssembleTests(unittest.TestCase):
    def test_mapped_and_unmapped_paths_land_at_their_installed_paths(self):
        root = make_tree(self, {
            "portable/wrappers/naming/SKILL.md": "naming",
            "toolkit/skills/migration/SKILL.md": "migration",
            "toolkit/engines/migration/engine/run.mjs": "engine",
            "toolkit/engines/migration/tests/run.mjs": "tests",
            "AGENTS.md": "agents",
            "installer/install.py": "installer",
        }, {
            "plugin_runtime": ["AGENTS.md", "skills"],
            "release_extras": ["installer"],
            "sources": {
                "skills/naming": "portable/wrappers/naming",
                "skills/migration": "toolkit/skills/migration",
                "skills/migration/engine": "toolkit/engines/migration/engine",
            },
        })
        out = build_plugin.assemble(root, root / "out")
        built = sorted(p.relative_to(out).as_posix() for p in out.rglob("*") if p.is_file())
        self.assertEqual(
            [".release-manifest.json", "AGENTS.md", "installer/install.py", "skills/migration/SKILL.md",
             "skills/migration/engine/run.mjs", "skills/naming/SKILL.md"],
            built,
        )
        manifest = json.loads((out / ".release-manifest.json").read_text(encoding="utf-8"))
        self.assertNotIn("sources", manifest)
        self.assertFalse(build_plugin.is_layered(out))
        self.assertTrue(build_plugin.is_layered(root))

    def test_runtime_only_leaves_the_release_extras_out(self):
        root = make_tree(self, {"AGENTS.md": "a", "installer/install.py": "i"}, {
            "plugin_runtime": ["AGENTS.md"], "release_extras": ["installer"], "sources": {"x": "AGENTS.md"},
        })
        out = build_plugin.assemble(root, root / "out", runtime_only=True)
        self.assertFalse((out / "installer").exists())

    def test_an_installed_path_without_a_source_is_an_error(self):
        root = make_tree(self, {"AGENTS.md": "a"}, {
            "plugin_runtime": ["AGENTS.md", "skills"], "sources": {"skills/a": "portable/wrappers/a"},
        })
        with self.assertRaisesRegex(RuntimeError, "portable/wrappers/a"):
            build_plugin.assemble(root, root / "out")

    def test_an_unsafe_path_is_refused(self):
        root = make_tree(self, {"AGENTS.md": "a"}, {
            "plugin_runtime": ["AGENTS.md"], "sources": {"skills/a": "../outside"},
        })
        with self.assertRaisesRegex(RuntimeError, "unsafe path"):
            build_plugin.assemble(root, root / "out")

    @unittest.skipIf(os.name == "nt", "creating a symbolic link needs a privilege on Windows")
    def test_a_symbolic_link_in_the_sources_is_refused(self):
        root = make_tree(self, {"portable/wrappers/a/SKILL.md": "a"}, {
            "plugin_runtime": ["skills"], "sources": {"skills/a": "portable/wrappers/a"},
        })
        os.symlink(root / ".release-manifest.json", root / "portable/wrappers/a/link.md")
        with self.assertRaisesRegex(RuntimeError, "symbolic link"):
            build_plugin.assemble(root, root / "out")

    @unittest.skipIf(os.name == "nt", "creating a symbolic link needs a privilege on Windows")
    def test_a_link_in_a_parent_of_a_source_is_refused(self):
        root = make_tree(self, {"AGENTS.md": "a"}, {
            "plugin_runtime": ["skills"], "sources": {"skills/a": "portable/wrappers/a"},
        })
        outside = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, outside, True)
        (outside / "a").mkdir()
        (outside / "a" / "SECRET").write_text("s", encoding="utf-8")
        (root / "portable").mkdir()
        os.symlink(outside, root / "portable" / "wrappers")
        with self.assertRaisesRegex(RuntimeError, "outside the repository"):
            build_plugin.assemble(root, root / "out")

    def test_a_folder_left_at_an_installed_path_is_refused(self):
        root = make_tree(self, {
            "portable/wrappers/a/SKILL.md": "a",
            "skills/a/stale.md": "left by an older checkout",
        }, {
            "plugin_runtime": ["skills"], "sources": {"skills/a": "portable/wrappers/a"},
        })
        with self.assertRaisesRegex(RuntimeError, "skills/a exists beside its source"):
            build_plugin.assemble(root, root / "out")

    def test_the_source_tree_holds_no_installed_layout(self):
        manifest = json.loads((ROOT / ".release-manifest.json").read_text(encoding="utf-8"))
        for installed in manifest["sources"]:
            with self.subTest(installed=installed):
                self.assertFalse((ROOT / installed).exists(), f"{installed} exists beside its source")
        for legacy in ("skills", "hooks", "modules", "engine-tests"):
            with self.subTest(legacy=legacy):
                self.assertFalse((ROOT / legacy).exists(), f"{legacy}/ belongs to the built tree only")

    def test_the_repository_builds_a_flat_skills_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = build_plugin.assemble(ROOT, Path(tmp) / "plugin")
            skills = sorted(p.parent.name for p in (out / "skills").glob("*/SKILL.md"))
            layered = sorted(
                p.parent.name for layer in ("portable/wrappers", "portable/procedures", "toolkit/skills")
                for p in (ROOT / layer).glob("*/SKILL.md")
            )
            self.assertEqual(layered, skills)
            self.assertTrue((out / "skills" / "_workflow-core" / "workflows.json").is_file())



class PluginSplitTests(unittest.TestCase):
    def make_split_tree(self):
        catalog = {"plugins": [{"name": "full", "source": {"source": "url", "url": "u", "ref": "release"}},
                               {"name": "tk-app", "source": {"source": "git-subdir", "url": "u",
                                                             "path": "plugins/app", "ref": "release"}}]}
        files = {
            "portable/wrappers/a/SKILL.md": "a",
            "toolkit/skills/b/SKILL.md": "b",
            "LICENSE": "license",
            "plugins/app/.claude-plugin/plugin.json": json.dumps({"name": "tk-app"}),
            ".claude-plugin/marketplace.json": json.dumps(catalog),
            ".agents/plugins/marketplace.json": json.dumps(catalog),
            ".github/plugin/marketplace.json": json.dumps(catalog),
        }
        manifest = {
            "plugin_runtime": ["LICENSE", "skills", ".claude-plugin", ".agents", ".github/plugin"],
            "sources": {"skills/a": "portable/wrappers/a", "skills/b": "toolkit/skills/b"},
            "plugins": {"app": ["LICENSE", "skills/a"]},
        }
        return make_tree(self, files, manifest)

    def test_a_domain_plugin_is_its_paths_with_its_own_files_over_them(self):
        root = self.make_split_tree()
        out = build_plugin.build_plugins(root, root / "out")
        self.assertEqual([root / "out" / "app"], out)
        built = sorted(p.relative_to(out[0]).as_posix() for p in out[0].rglob("*") if p.is_file())
        self.assertEqual([".claude-plugin/plugin.json", "LICENSE", "skills/a/SKILL.md"], built)

    def test_the_full_build_leaves_the_plugins_out(self):
        root = self.make_split_tree()
        out = build_plugin.assemble(root, root / "out")
        self.assertFalse((out / "plugins").exists())
        self.assertNotIn("plugins", json.loads((out / ".release-manifest.json").read_text(encoding="utf-8")))

    def test_the_release_branch_holds_the_plugins_at_their_relative_paths(self):
        root = self.make_split_tree()
        out = build_plugin.assemble(root, root / "out", release_branch=True)
        self.assertTrue((out / "plugins/app/skills/a/SKILL.md").is_file())
        for rel in build_plugin.MARKETPLACE_FILES:
            with self.subTest(rel=rel):
                entries = json.loads((out / rel).read_text(encoding="utf-8"))["plugins"]
                self.assertEqual({"source": "url", "url": "u", "ref": "release"}, entries[0]["source"])
                self.assertEqual("./plugins/app", entries[1]["source"])

    def test_a_plugin_path_the_full_plugin_lacks_is_an_error(self):
        root = self.make_split_tree()
        manifest = json.loads((root / ".release-manifest.json").read_text(encoding="utf-8"))
        manifest["plugins"]["app"].append("skills/missing")
        (root / ".release-manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "skills/missing"):
            build_plugin.build_plugins(root, root / "out")

    def test_a_plugin_without_a_marketplace_entry_is_an_error(self):
        root = self.make_split_tree()
        (root / ".agents/plugins/marketplace.json").write_text(json.dumps({"plugins": []}), encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "no entry for the plugin tk-app"):
            build_plugin.assemble(root, root / "out", release_branch=True)

    def test_an_unreadable_marketplace_catalog_is_an_error(self):
        root = self.make_split_tree()
        (root / ".agents/plugins/marketplace.json").write_text("{", encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "no readable marketplace catalog"):
            build_plugin.assemble(root, root / "out", release_branch=True)

    def run_main(self, *argv):
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            return build_plugin.main(list(argv))

    def test_plugins_with_another_build_option_is_a_usage_error(self):
        with tempfile.TemporaryDirectory() as out:
            for option in ("--release-branch", "--runtime-only"):
                with self.subTest(option=option), self.assertRaises(SystemExit) as raised:
                    self.run_main("--out", out, "--plugins", option)
                self.assertEqual(2, raised.exception.code)

    def test_an_out_that_is_a_file_is_an_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "file"
            out.write_text("", encoding="utf-8")
            self.assertEqual(1, self.run_main("--out", str(out), "--plugins"))

    def test_plugins_alone_builds_one_folder_per_domain(self):
        repo_root = Path(build_plugin.__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "out"
            self.assertEqual(0, self.run_main("--out", str(out), "--plugins"))
            self.assertEqual(sorted(build_plugin.plugin_domains(repo_root)), sorted(p.name for p in out.iterdir()))

    @unittest.skipUnless(shutil.which("node"), "node is not on PATH")
    def test_the_rca_guard_of_the_built_rca_plugin_reads_its_list(self):
        guard = "modules/rca/hooks/rca-readonly-guard.mjs"
        with tempfile.TemporaryDirectory() as tmp:
            rca = Path(tmp) / "out" / "rca"
            self.assertEqual(0, self.run_main("--out", str(Path(tmp) / "out"), "--plugins"))
            for tool, decision in (("creatio_get_record", None), ("creatio_create_record", "deny")):
                with self.subTest(tool=tool):
                    run = subprocess.run(
                        [shutil.which("node"), str(rca / guard)], capture_output=True, text=True, timeout=30,
                        input=json.dumps({"tool_name": "mcp__plugin_creatio-toolkit-rca_rca-creatio-http__" + tool}),
                    )
                    self.assertEqual(0, run.returncode, run.stderr)
                    got = json.loads(run.stdout)["hookSpecificOutput"]["permissionDecision"] if run.stdout.strip() else None
                    self.assertEqual(decision, got, run.stdout)

    def test_a_plugin_listed_twice_is_an_error(self):
        root = self.make_split_tree()
        rel = ".claude-plugin/marketplace.json"
        catalog = json.loads((root / rel).read_text(encoding="utf-8"))
        catalog["plugins"].append(dict(catalog["plugins"][1]))
        (root / rel).write_text(json.dumps(catalog), encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "twice"):
            build_plugin.assemble(root, root / "out", release_branch=True)

    def test_two_plugins_with_one_name_are_an_error(self):
        root = self.make_split_tree()
        manifest = json.loads((root / ".release-manifest.json").read_text(encoding="utf-8"))
        manifest["plugins"]["other"] = ["LICENSE"]
        (root / ".release-manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        (root / "plugins/other/.claude-plugin").mkdir(parents=True)
        (root / "plugins/other/.claude-plugin/plugin.json").write_text(json.dumps({"name": "tk-app"}), encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "share a name"):
            build_plugin.assemble(root, root / "out", release_branch=True)

    def test_the_release_branch_is_not_built_from_a_built_tree(self):
        root = self.make_split_tree()
        built = build_plugin.assemble(root, root / "built")
        with self.assertRaisesRegex(RuntimeError, "source checkout"):
            build_plugin.assemble(built, root / "again", release_branch=True)

    def test_a_tree_without_plugins_is_an_error(self):
        root = self.make_split_tree()
        manifest = json.loads((root / ".release-manifest.json").read_text(encoding="utf-8"))
        del manifest["plugins"]
        (root / ".release-manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "lists no plugins"):
            build_plugin.build_plugins(root, root / "out")

    @unittest.skipIf(os.name == "nt", "symbolic links need extra rights on Windows")
    def test_a_linked_plugin_folder_is_refused(self):
        root = self.make_split_tree()
        outside = root / "outside"
        (root / "plugins/app").rename(outside)
        (root / "plugins/app").symlink_to(outside, target_is_directory=True)
        with self.assertRaisesRegex(RuntimeError, "outside the repository"):
            build_plugin.build_plugins(root, root / "out")

    def test_an_unsafe_plugin_path_is_refused(self):
        root = self.make_split_tree()
        manifest = json.loads((root / ".release-manifest.json").read_text(encoding="utf-8"))
        manifest["plugins"]["app"] = ["../LICENSE"]
        (root / ".release-manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "unsafe path"):
            build_plugin.build_plugins(root, root / "out")


if __name__ == "__main__":
    unittest.main()
