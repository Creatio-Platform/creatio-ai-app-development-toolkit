import importlib.util
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
INSTALLER_PATH = ROOT / "installer/install.py"
ENGINE = "skills/classic-to-freedom-migration/engine"
OPTIMIZER_ENGINE = "skills/freedom-page-optimizer/engine"
FIXTURE = ROOT / "engine-tests/page-optimizer/fixtures/UsrDemo_FormPage.body.js"

# What a second consumer of the shared page-quality set imports, by the relative path it uses.
CONSUMER_SCRIPT = """
import path from "node:path";
import { pathToFileURL } from "node:url";
const engine = path.resolve(process.argv[1]);
const load = (file) => import(pathToFileURL(path.join(engine, file)).href);
const { lintPage, lintRunQuality, QUALITY_RULES } = await load("quality.mjs");
const { bundleDeps, importedModulesOf } = await load("bundle.mjs");
const { walkModuleCalls } = await load("modulewalk.mjs");
const page = lintPage({ handlers: "[{ request: 'usr.Go', handler: async (request, next) => { // D8\\n return next?.handle(request); } }]" }, { planCodes: false });
console.log(JSON.stringify({
  findings: page.findings.map((f) => f.rule),
  planCodeRule: QUALITY_RULES.planCodeInComment,
  deps: bundleDeps({ deps: '["UsrA"]' }),
  types: [typeof lintRunQuality, typeof importedModulesOf, typeof walkModuleCalls],
}));
"""


def load_installer():
    spec = importlib.util.spec_from_file_location("caadt_installer", INSTALLER_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class SharedPageQualityInstallTests(unittest.TestCase):
    def test_shared_set_imports_from_the_installed_runtime_copy(self):
        installer = load_installer()
        with tempfile.TemporaryDirectory() as tmp:
            installed = Path(tmp) / "plugin"
            installer.copy_plugin_runtime_surface(ROOT, installed)
            engine = installed / ENGINE
            self.assertTrue((engine / "quality.mjs").is_file(), "the engine is part of the installed runtime surface")
            result = subprocess.run(
                ["node", "--input-type=module", "-e", CONSUMER_SCRIPT, str(engine)],
                capture_output=True,
                text=True,
                timeout=120,
                check=False,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            report = json.loads(result.stdout)
            self.assertNotIn(report["planCodeRule"], report["findings"], "planCodes:false drops the plan-code check")
            self.assertEqual(report["deps"], ["UsrA"])
            self.assertEqual(report["types"], ["function", "function", "function"])

    def test_optimizer_runs_from_the_installed_runtime_copy(self):
        installer = load_installer()
        with tempfile.TemporaryDirectory() as tmp:
            installed = Path(tmp) / "plugin"
            installer.copy_plugin_runtime_surface(ROOT, installed)
            page = Path(tmp) / "page"
            page.mkdir()
            shutil.copy(FIXTURE, page / "body.js")
            run = Path(tmp) / "run"
            result = subprocess.run(
                [
                    "node", str(installed / OPTIMIZER_ENGINE / "page-quality.mjs"),
                    "--input", str(page), "--out", str(run), "--no-clio", "--propose",
                ],
                capture_output=True,
                text=True,
                timeout=120,
                check=False,
            )
            self.assertIn(result.returncode, (0, 2), result.stderr)
            findings = json.loads((run / "findings.json").read_text(encoding="utf-8"))
            self.assertEqual(findings["page"]["schemaName"], "UsrDemo_FormPage")
            self.assertTrue((run / "proposals.json").is_file())
            self.assertTrue((installed / "skills/freedom-page-optimizer/SKILL.md").is_file())


if __name__ == "__main__":
    unittest.main()
