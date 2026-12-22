"""The shared page-quality engine and its two consumers run from the built plugins.

An engine sits at ``toolkit/engines/<engine>/engine/`` in the source tree and at ``skills/<skill>/engine/`` in a
plugin, so a relative import between engines has to hold in both layouts. The goldens run the source tree; these
tests run the trees ``installer/build_plugin.py`` builds: the full plugin and the two domain plugins that carry a
consumer.
"""

import importlib.util
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
BUILDER_PATH = ROOT / "installer/build_plugin.py"
SHARED_ENGINE = "skills/_page-quality/engine"
MIGRATION_ENGINE = "skills/classic-to-freedom-migration/engine"
OPTIMIZER_ENGINE = "skills/freedom-page-optimizer/engine"
FIXTURE = ROOT / "toolkit/engines/page-optimizer/tests/fixtures/UsrDemo_FormPage.body.js"
FULL_PLUGIN = "full"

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


# The migration modules that import the shared set, each through its own relative path.
MIGRATION_SCRIPT = """
import path from "node:path";
import { pathToFileURL } from "node:url";
const engine = path.resolve(process.argv[1]);
const load = (file) => import(pathToFileURL(path.join(engine, file)).href);
const { parseSchema } = await load("engine.mjs");
for (const file of ["codemap.mjs", "conventions.mjs", "csharp.mjs", "designspec.mjs", "diagnostics.mjs"]) await load(file);
const parsed = parseSchema('define("UsrPage", [], function() { return { entitySchemaName: "UsrOrder", diff: [] }; });');
console.log(JSON.stringify({ entity: parsed.entitySchemaName }));
"""


def load_builder():
    spec = importlib.util.spec_from_file_location("caadt_build_plugin", BUILDER_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def run_node(*args):
    return subprocess.run(["node", *args], capture_output=True, text=True, timeout=120, check=False)


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class SharedPageQualityInstallTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        builder = load_builder()
        directory = tempfile.TemporaryDirectory()
        cls.addClassCleanup(directory.cleanup)
        cls.scratch = Path(directory.name)
        full = cls.scratch / "full-plugin"
        builder.assemble(ROOT, full, runtime_only=True)
        domains = cls.scratch / "plugins"
        builder.build_plugins(ROOT, domains)
        cls.plugins = {FULL_PLUGIN: full, "app-dev": domains / "app-dev", "migration": domains / "migration"}

    def each_plugin(self, *names):
        for name in names:
            with self.subTest(plugin=name):
                yield name, self.plugins[name]

    def test_shared_set_imports_from_every_plugin_that_ships_a_consumer(self):
        for _, plugin in self.each_plugin(FULL_PLUGIN, "app-dev", "migration"):
            result = run_node("--input-type=module", "-e", CONSUMER_SCRIPT, str(plugin / SHARED_ENGINE))
            self.assertEqual(result.returncode, 0, result.stderr)
            report = json.loads(result.stdout)
            self.assertNotIn(report["planCodeRule"], report["findings"], "planCodes:false drops the plan-code check")
            self.assertEqual(report["deps"], ["UsrA"])
            self.assertEqual(report["types"], ["function", "function", "function"])

    def test_optimizer_runs_from_the_built_plugins(self):
        for name, plugin in self.each_plugin(FULL_PLUGIN, "app-dev"):
            page = self.scratch / f"page-{name}"
            page.mkdir()
            shutil.copy(FIXTURE, page / "body.js")
            run = self.scratch / f"run-{name}"
            result = run_node(
                str(plugin / OPTIMIZER_ENGINE / "page-quality.mjs"),
                "--input", str(page), "--out", str(run), "--no-clio", "--propose",
            )
            self.assertIn(result.returncode, (0, 2), result.stderr)
            findings = json.loads((run / "findings.json").read_text(encoding="utf-8"))
            self.assertEqual(findings["page"]["schemaName"], "UsrDemo_FormPage")
            self.assertTrue((run / "proposals.json").is_file())
            self.assertTrue((plugin / "skills/freedom-page-optimizer/SKILL.md").is_file())

    def test_migration_engine_parses_from_the_built_plugins(self):
        for _, plugin in self.each_plugin(FULL_PLUGIN, "migration"):
            result = run_node("--input-type=module", "-e", MIGRATION_SCRIPT, str(plugin / MIGRATION_ENGINE))
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout), {"entity": "UsrOrder"})


if __name__ == "__main__":
    unittest.main()
