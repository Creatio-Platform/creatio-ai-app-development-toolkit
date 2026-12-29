import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def build_plugin_module():
    sys.path.insert(0, str(ROOT / "installer"))
    try:
        import build_plugin
    finally:
        sys.path.pop(0)
    return build_plugin


class VersionBumpTests(unittest.TestCase):
    def require_node(self):
        node = shutil.which("node")
        if not node:
            raise unittest.SkipTest("node is required")
        return node

    def test_version_bump_config_covers_release_version_fields(self):
        config = json.loads((ROOT / ".version-bump.json").read_text(encoding="utf-8"))
        configured = {(entry["path"], entry["field"]) for entry in config["files"]}
        domains = json.loads((ROOT / ".release-manifest.json").read_text(encoding="utf-8"))["plugins"]
        listed = [d for d in domains if d not in build_plugin_module().PLUGINS_PENDING_RELEASE]
        catalogs = (".agents/plugins/marketplace.json", ".claude-plugin/marketplace.json", ".github/plugin/marketplace.json")
        hosts = (".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".github/plugin/plugin.json")
        # The full plugin is entry 0 of each marketplace; one entry per listed domain plugin follows it.
        domain_fields = {(catalog, f"plugins.{i}.version") for catalog in catalogs for i in range(1, len(listed) + 1)}
        domain_fields |= {(f"plugins/{domain}/{host}", "version") for domain in domains for host in hosts}

        self.assertEqual(
            configured - domain_fields,
            {
                (".claude-plugin/plugin.json", "version"),
                (".codex-plugin/plugin.json", "version"),
                (".cursor-plugin/plugin.json", "version"),
                (".github/plugin/plugin.json", "version"),
                (".agents/plugins/marketplace.json", "plugins.0.version"),
                (".claude-plugin/marketplace.json", "plugins.0.version"),
                (".github/plugin/marketplace.json", "plugins.0.version"),
                ("portable/wrappers/creatio-schema-naming/skill.json", "version"),
                ("portable/wrappers/creatio-ui-guidelines/skill.json", "version"),
                ("portable/procedures/creatio-mobile-page-conversion/skill.json", "version"),
                ("portable/procedures/creatio-branding-orchestrator/skill.json", "version"),
            },
        )
        self.assertLessEqual(domain_fields, configured, domain_fields - configured)

    def test_repo_versions_are_in_sync(self):
        node = self.require_node()
        result = subprocess.run(
            [node, "scripts/bump-version.js", "--check"],
            cwd=ROOT,
            text=True,
            capture_output=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)

    def test_check_detects_version_drift(self):
        node = self.require_node()
        with tempfile.TemporaryDirectory() as temp:
            temp_root = Path(temp)
            shutil.copytree(ROOT / "scripts", temp_root / "scripts")
            (temp_root / ".version-bump.json").write_text(
                json.dumps({
                    "files": [
                        {"path": "a.json", "field": "version"},
                        {"path": "nested.json", "field": "plugins.0.version"},
                    ]
                }),
                encoding="utf-8",
            )
            (temp_root / "a.json").write_text('{"version":"1.0.0"}\n', encoding="utf-8")
            (temp_root / "nested.json").write_text('{"plugins":[{"version":"1.0.1"}]}\n', encoding="utf-8")

            result = subprocess.run(
                [node, "scripts/bump-version.js", "--check"],
                cwd=temp_root,
                text=True,
                capture_output=True,
            )

        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Version drift", result.stderr + result.stdout)

    def test_bump_updates_nested_fields(self):
        node = self.require_node()
        with tempfile.TemporaryDirectory() as temp:
            temp_root = Path(temp)
            shutil.copytree(ROOT / "scripts", temp_root / "scripts")
            (temp_root / ".version-bump.json").write_text(
                json.dumps({
                    "files": [
                        {"path": "a.json", "field": "version"},
                        {"path": "nested.json", "field": "plugins.0.version"},
                    ]
                }),
                encoding="utf-8",
            )
            (temp_root / "a.json").write_text('{"version":"1.0.0"}\n', encoding="utf-8")
            (temp_root / "nested.json").write_text('{"plugins":[{"version":"1.0.0"}]}\n', encoding="utf-8")

            result = subprocess.run(
                [node, "scripts/bump-version.js", "2.3.4"],
                cwd=temp_root,
                text=True,
                capture_output=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr or result.stdout)

            a = json.loads((temp_root / "a.json").read_text(encoding="utf-8"))
            nested = json.loads((temp_root / "nested.json").read_text(encoding="utf-8"))

        self.assertEqual(a["version"], "2.3.4")
        self.assertEqual(nested["plugins"][0]["version"], "2.3.4")

    def test_audit_reports_undeclared_files_and_skips_oversized_ones(self):
        node = self.require_node()
        version = "9.8.7"
        with tempfile.TemporaryDirectory() as temp:
            temp_root = Path(temp)
            shutil.copytree(ROOT / "scripts", temp_root / "scripts")
            (temp_root / ".version-bump.json").write_text(
                json.dumps({"files": [{"path": "a.json", "field": "version"}]}),
                encoding="utf-8",
            )
            (temp_root / "a.json").write_text(f'{{"version":"{version}"}}\n', encoding="utf-8")
            (temp_root / "notes.md").write_text(f"intro\nreleased as {version}\n", encoding="utf-8")
            # Just over the 5 MiB scan limit, with the version string inside.
            (temp_root / "huge.txt").write_text(
                f"{version}\n" + "x" * (5 * 1024 * 1024), encoding="utf-8"
            )

            result = subprocess.run(
                [node, "scripts/bump-version.js", "--audit"],
                cwd=temp_root,
                text=True,
                capture_output=True,
            )

        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)
        self.assertIn(f"notes.md:2: released as {version}", result.stdout)
        self.assertNotIn("huge.txt", result.stdout)
        self.assertNotIn("a.json", result.stdout)


if __name__ == "__main__":
    unittest.main()
