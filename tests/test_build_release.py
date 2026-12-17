"""The portable skill set is built from portable/ alone, laid out flat, and described by index.json.

scripts/build-release.mjs is a Node script; the tests drive it through ``node``, so a
missing Node fails them instead of skipping them.
"""

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "build-release.mjs"
sys.path.insert(0, str(ROOT / "installer"))
try:
    import build_plugin
finally:
    sys.path.pop(0)

NAMING = "portable/wrappers/creatio-schema-naming"
MOBILE = "portable/procedures/creatio-mobile-page-conversion"


def node(*args, cwd=None):
    executable = shutil.which("node")
    if executable is None:
        raise RuntimeError("node is needed to run scripts/build-release.mjs")
    return subprocess.run(
        [executable, *args], cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False,
    )


def files_under(base):
    return sorted(p.relative_to(base).as_posix() for p in base.rglob("*") if p.is_file())


def manifest(name, kind, version="1.0.0", **fields):
    data = {"name": name, "kind": kind, "version": version, "minClioVersion": "8.1.0", "articles": []}
    data.update(fields)
    return json.dumps(data)


def make_tree(test, files):
    tmp = tempfile.TemporaryDirectory()
    test.addCleanup(tmp.cleanup)
    root = Path(tmp.name)
    for rel, text in files.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    return root


def small_tree(test, **extra):
    files = {
        ".claude-plugin/plugin.json": json.dumps({"version": "1.0.0"}),
        NAMING + "/SKILL.md": "---\nname: creatio-schema-naming\ndescription: x\n---\nRead `get-guidance name=branding`.\n",
        NAMING + "/skill.json": manifest("creatio-schema-naming", "wrapper", articles=["branding"]),
        NAMING + "/references/standard.md": "Names.\n",
        NAMING + "/__pycache__/cache.pyc": "cache",
        MOBILE + "/SKILL.md": "---\nname: creatio-mobile-page-conversion\ndescription: x\n---\n",
        MOBILE + "/skill.json": manifest("creatio-mobile-page-conversion", "procedure"),
        "toolkit/skills/rca-orchestration/SKILL.md": "---\nname: rca-orchestration\ndescription: x\n---\n",
    }
    files.update(extra)
    return make_tree(test, files)


POINT = {
    "id": "approve-plan", "kind": "approval", "question": "Apply the plan?", "shows": "the plan",
    "options": [{"id": "approve", "label": "Approve"}, {"id": "adjust", "label": "Adjust"}],
    "before": ["create-page"], "repeat": "per-page",
}
MOBILE_WITH_POINT = ("---\nname: creatio-mobile-page-conversion\ndescription: x\n---\n"
                     "The person decides at decision point `approve-plan`.\n")


class BuildTests(unittest.TestCase):
    def build(self, root, *args):
        out = root / "out"
        result = node(str(SCRIPT), "--root", str(root), "--out", str(out), *args)
        return result, out

    def test_set_holds_the_portable_skills_flat_and_nothing_from_toolkit(self):
        root = small_tree(self)
        result, out = self.build(root)
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual(
            ["index.json",
             "skills/creatio-mobile-page-conversion/SKILL.md",
             "skills/creatio-mobile-page-conversion/skill.json",
             "skills/creatio-schema-naming/SKILL.md",
             "skills/creatio-schema-naming/references/standard.md",
             "skills/creatio-schema-naming/skill.json"],
            files_under(out),
        )

    def test_index_describes_each_skill_and_hashes_its_folder(self):
        root = small_tree(self)
        result, out = self.build(root)
        self.assertEqual(0, result.returncode, result.stderr)
        index = json.loads((out / "index.json").read_text(encoding="utf-8"))
        self.assertEqual(1, index["format"])
        self.assertEqual("1.0.0", index["version"])
        self.assertNotIn("knowledge", index)
        naming = next(s for s in index["skills"] if s["name"] == "creatio-schema-naming")
        self.assertEqual(
            {"name": "creatio-schema-naming", "kind": "wrapper", "version": "1.0.0", "minClioVersion": "8.1.0",
             "articles": ["branding"], "path": "skills/creatio-schema-naming"},
            {k: v for k, v in naming.items() if k != "sha256"},
        )
        folder = out / naming["path"]
        lines = "".join(
            "{0}\0{1}\n".format(rel, hashlib.sha256((folder / rel).read_bytes()).hexdigest())
            for rel in files_under(folder)
        )
        self.assertEqual(hashlib.sha256(lines.encode("utf-8")).hexdigest(), naming["sha256"])

    def test_index_names_the_bundle_the_articles_were_checked_against(self):
        root = small_tree(self)
        bundle = root / "knowledge.json"
        bundle.write_text(json.dumps({
            "libraryId": "com.creatio.clio", "libraryVersion": "1.2.3", "resources": [{"itemId": "branding"}],
        }), encoding="utf-8")
        result, out = self.build(root, "--knowledge", str(bundle))
        self.assertEqual(0, result.returncode, result.stderr)
        index = json.loads((out / "index.json").read_text(encoding="utf-8"))
        self.assertEqual({"libraryId": "com.creatio.clio", "libraryVersion": "1.2.3"}, index["knowledge"])

    def test_unknown_article_stops_the_build(self):
        root = small_tree(self)
        bundle = root / "knowledge.json"
        bundle.write_text(json.dumps({"resources": [{"itemId": "theming"}]}), encoding="utf-8")
        result, out = self.build(root, "--knowledge", str(bundle))
        self.assertEqual(1, result.returncode)
        self.assertIn("article branding", result.stderr.decode("utf-8"))
        self.assertFalse(out.exists())

    def test_article_the_skill_never_reads_stops_the_build(self):
        root = small_tree(self, **{MOBILE + "/skill.json": manifest(
            "creatio-mobile-page-conversion", "procedure", articles=["theming"])})
        result, _ = self.build(root)
        self.assertEqual(1, result.returncode)
        self.assertIn("article theming is listed, but the skill never reads it", result.stderr.decode("utf-8"))

    def test_bundle_article_the_skill_reads_must_be_listed(self):
        root = small_tree(self, **{
            MOBILE + "/SKILL.md": "---\nname: creatio-mobile-page-conversion\ndescription: x\n---\n"
                                  "Call `get-guidance` with name `mobile-page-modification`; tools: `create-page`.\n",
        })
        bundle = root / "knowledge.json"
        bundle.write_text(json.dumps({"resources": [{"itemId": "branding"}, {"itemId": "mobile-page-modification"}]}),
                          encoding="utf-8")
        result, _ = self.build(root, "--knowledge", str(bundle))
        self.assertEqual(1, result.returncode)
        self.assertEqual(
            "portable/procedures/creatio-mobile-page-conversion/skill.json: "
            "article mobile-page-modification is read by the skill, but not listed",
            result.stderr.decode("utf-8").strip(),
        )

    def test_guidance_call_to_an_article_the_bundle_lacks_stops_the_build(self):
        root = small_tree(self, **{
            MOBILE + "/SKILL.md": "---\nname: creatio-mobile-page-conversion\ndescription: x\n---\n"
                                  "Read `get-guidance name=\"brandnig\"` and `get-guidance name=list`.\n",
        })
        bundle = root / "knowledge.json"
        bundle.write_text(json.dumps({"resources": [{"itemId": "branding"}]}), encoding="utf-8")
        result, _ = self.build(root, "--knowledge", str(bundle))
        self.assertEqual(1, result.returncode)
        self.assertEqual(
            ["portable/procedures/creatio-mobile-page-conversion/skill.json: article brandnig is read by the skill, but not listed",
             "portable/procedures/creatio-mobile-page-conversion/skill.json: article brandnig is not in clio-knowledge"],
            result.stderr.decode("utf-8").strip().splitlines(),
        )

    def test_guidance_call_with_the_name_in_a_code_span_is_checked(self):
        root = small_tree(self, **{
            MOBILE + "/SKILL.md": "---\nname: creatio-mobile-page-conversion\ndescription: x\n---\n"
                                  "Call `get-guidance` with `name` set to `product-telemetyr`.\n",
        })
        bundle = root / "knowledge.json"
        bundle.write_text(json.dumps({"resources": [{"itemId": "branding"}]}), encoding="utf-8")
        result, _ = self.build(root, "--knowledge", str(bundle))
        self.assertEqual(1, result.returncode)
        self.assertIn("article product-telemetyr is read by the skill, but not listed", result.stderr.decode("utf-8"))

    def test_the_script_runs_through_a_symbolic_link(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        link = Path(tmp.name) / "build-release.mjs"
        try:
            os.symlink(SCRIPT, link)
        except (OSError, NotImplementedError) as error:
            self.skipTest("no symbolic links here: {0}".format(error))
        result = node(str(link), "--bogus")
        self.assertEqual(1, result.returncode)
        self.assertIn("--bogus", result.stderr.decode("utf-8"))

    def test_same_name_in_two_layers_stops_the_build(self):
        root = small_tree(self, **{
            "portable/procedures/creatio-schema-naming/SKILL.md": "---\nname: creatio-schema-naming\ndescription: x\n---\n",
            "portable/procedures/creatio-schema-naming/skill.json": manifest("creatio-schema-naming", "procedure"),
        })
        result, out = self.build(root)
        self.assertEqual(1, result.returncode)
        self.assertIn("is also portable/", result.stderr.decode("utf-8"))
        self.assertFalse(out.exists())

    def test_skill_md_name_must_be_the_folder_name(self):
        root = small_tree(self, **{MOBILE + "/SKILL.md": "---\nname: mobile\ndescription: x\n---\n"})
        result, _ = self.build(root)
        self.assertEqual(1, result.returncode)
        self.assertIn("the frontmatter name is not creatio-mobile-page-conversion", result.stderr.decode("utf-8"))

    def test_a_tree_without_portable_skills_builds_nothing(self):
        root = make_tree(self, {".claude-plugin/plugin.json": json.dumps({"version": "1.0.0"})})
        result, out = self.build(root)
        self.assertEqual(1, result.returncode)
        self.assertIn("no portable skill", result.stderr.decode("utf-8"))
        self.assertFalse(out.exists())

    def test_decision_points_reach_the_index(self):
        root = small_tree(self, **{
            MOBILE + "/SKILL.md": MOBILE_WITH_POINT,
            MOBILE + "/skill.json": manifest("creatio-mobile-page-conversion", "procedure", decisionPoints=[POINT]),
        })
        result, out = self.build(root)
        self.assertEqual(0, result.returncode, result.stderr)
        index = json.loads((out / "index.json").read_text(encoding="utf-8"))
        mobile = next(s for s in index["skills"] if s["name"] == "creatio-mobile-page-conversion")
        naming = next(s for s in index["skills"] if s["name"] == "creatio-schema-naming")
        self.assertEqual([POINT], mobile["decisionPoints"])
        self.assertNotIn("decisionPoints", naming)
        check = node(str(SCRIPT), "--check-built", str(out), "--json")
        self.assertEqual([], json.loads(check.stdout.decode("utf-8"))["problems"])

    def test_built_skill_that_stops_naming_a_listed_decision_point_is_reported(self):
        root = small_tree(self, **{
            MOBILE + "/SKILL.md": MOBILE_WITH_POINT,
            MOBILE + "/skill.json": manifest("creatio-mobile-page-conversion", "procedure", decisionPoints=[POINT]),
        })
        result, out = self.build(root)
        self.assertEqual(0, result.returncode, result.stderr)
        built_skill = out / "skills" / "creatio-mobile-page-conversion" / "SKILL.md"
        built_skill.write_text(MOBILE_WITH_POINT.replace("decision point `approve-plan`", "the plan"), encoding="utf-8")
        check = node(str(SCRIPT), "--check-built", str(out), "--json")
        self.assertEqual(1, check.returncode)
        texts = [p["text"] for p in json.loads(check.stdout.decode("utf-8"))["problems"]]
        self.assertIn("decision point approve-plan is listed, but the skill never names it", texts)

    def test_built_index_that_is_not_an_object_fails_the_check(self):
        root = small_tree(self, **{
            MOBILE + "/SKILL.md": MOBILE_WITH_POINT,
            MOBILE + "/skill.json": manifest("creatio-mobile-page-conversion", "procedure", decisionPoints=[POINT]),
        })
        result, out = self.build(root)
        self.assertEqual(0, result.returncode, result.stderr)
        (out / "index.json").write_text("null", encoding="utf-8")
        check = node(str(SCRIPT), "--check-built", str(out), "--json")
        self.assertEqual(1, check.returncode)
        texts = [p["text"] for p in json.loads(check.stdout.decode("utf-8"))["problems"]]
        self.assertIn("index.json is not a JSON object", texts)

    def test_built_manifest_with_a_null_decision_point_or_option_reports_schema_problems(self):
        root = small_tree(self, **{
            MOBILE + "/SKILL.md": MOBILE_WITH_POINT,
            MOBILE + "/skill.json": manifest("creatio-mobile-page-conversion", "procedure", decisionPoints=[POINT]),
        })
        result, out = self.build(root)
        self.assertEqual(0, result.returncode, result.stderr)
        built_manifest = out / "skills" / "creatio-mobile-page-conversion" / "skill.json"
        for broken in ([None], [dict(POINT, options=[None, POINT["options"][0]])]):
            with self.subTest(decisionPoints=broken):
                data = json.loads(built_manifest.read_text(encoding="utf-8"))
                data["decisionPoints"] = broken
                built_manifest.write_text(json.dumps(data), encoding="utf-8")
                check = node(str(SCRIPT), "--check-built", str(out), "--json")
                self.assertEqual(1, check.returncode, check.stderr)
                problems = json.loads(check.stdout.decode("utf-8"))["problems"]
                self.assertTrue(any(p["path"].endswith("skill.json") for p in problems), problems)

    def test_decision_point_the_skill_never_names_stops_the_build(self):
        root = small_tree(self, **{MOBILE + "/skill.json": manifest(
            "creatio-mobile-page-conversion", "procedure", decisionPoints=[POINT])})
        result, out = self.build(root)
        self.assertEqual(1, result.returncode)
        self.assertIn("decision point approve-plan is listed, but the skill never names it",
                      result.stderr.decode("utf-8"))
        self.assertFalse(out.exists())

    def test_decision_point_the_manifest_lacks_stops_the_build(self):
        root = small_tree(self, **{MOBILE + "/SKILL.md": MOBILE_WITH_POINT})
        result, out = self.build(root)
        self.assertEqual(1, result.returncode)
        self.assertIn("decision point approve-plan is named by the skill, but not listed",
                      result.stderr.decode("utf-8"))
        self.assertFalse(out.exists())

    def test_decision_point_named_across_a_line_break_or_capitalised_counts(self):
        text = MOBILE_WITH_POINT.replace("decision point", "decision\npoint") + "Decision point `pick-one`.\n"
        root = small_tree(self, **{MOBILE + "/SKILL.md": text})
        result, _ = self.build(root)
        stderr = result.stderr.decode("utf-8")
        self.assertIn("decision point approve-plan is named by the skill, but not listed", stderr)
        self.assertIn("decision point pick-one is named by the skill, but not listed", stderr)

    def test_decision_point_named_with_a_malformed_id_fails_the_build(self):
        text = MOBILE_WITH_POINT + "Then decision point `Approve_Plan`.\n"
        root = small_tree(self, **{MOBILE + "/SKILL.md": text})
        result, _ = self.build(root)
        self.assertEqual(1, result.returncode)
        self.assertIn("decision point Approve_Plan is named by the skill, but is not a valid id",
                      result.stderr.decode("utf-8"))

    def test_decision_point_needs_two_distinct_options_and_a_unique_id(self):
        single = dict(POINT, options=[POINT["options"][0]])
        twice = dict(POINT, id="pick", kind="choice", options=[POINT["options"][0], POINT["options"][0]])
        root = small_tree(self, **{
            MOBILE + "/SKILL.md": MOBILE_WITH_POINT + "Then decision point `pick`.\n",
            MOBILE + "/skill.json": manifest("creatio-mobile-page-conversion", "procedure",
                                             decisionPoints=[single, twice, twice]),
        })
        result, _ = self.build(root)
        errors = result.stderr.decode("utf-8")
        self.assertEqual(1, result.returncode)
        self.assertIn("decision point approve-plan has fewer than two options", errors)
        self.assertIn("decision point pick repeats an option id", errors)
        self.assertIn("decision point pick is listed more than once", errors)

    def test_decision_point_shape_is_checked_by_the_schema(self):
        wrong = dict(POINT, kind="gate", question="No question mark", before=["mcp__clio__create-page"])
        del wrong["shows"]
        root = small_tree(self, **{
            MOBILE + "/SKILL.md": MOBILE_WITH_POINT,
            MOBILE + "/skill.json": manifest("creatio-mobile-page-conversion", "procedure", decisionPoints=[wrong]),
        })
        result, _ = self.build(root)
        errors = result.stderr.decode("utf-8")
        self.assertEqual(1, result.returncode)
        for text in ("missing shows", '"gate" is not one of', "No question mark", "mcp__clio__create-page"):
            self.assertIn(text, errors)

    def test_invalid_manifest_stops_the_build(self):
        root = small_tree(self, **{NAMING + "/skill.json": manifest("creatio-schema-naming", "toolkit-only")})
        result, out = self.build(root)
        self.assertEqual(1, result.returncode)
        self.assertIn("does not match portable/wrappers", result.stderr.decode("utf-8"))
        self.assertFalse(out.exists())

    def test_skill_version_must_be_the_toolkit_version(self):
        root = small_tree(self, **{MOBILE + "/skill.json": manifest(
            "creatio-mobile-page-conversion", "procedure", version="2.0.0")})
        result, out = self.build(root)
        self.assertEqual(1, result.returncode)
        self.assertIn("version 2.0.0 is not the Toolkit version 1.0.0", result.stderr.decode("utf-8"))
        self.assertFalse(out.exists())

    def test_non_empty_output_is_refused(self):
        root = small_tree(self)
        (root / "out").mkdir()
        (root / "out" / "stale.txt").write_text("stale", encoding="utf-8")
        result, _ = self.build(root)
        self.assertEqual(1, result.returncode)
        self.assertIn("is not empty", result.stderr.decode("utf-8"))

    @unittest.skipIf(os.name == "nt", "creating a symbolic link needs a privilege on Windows")
    def test_symbolic_link_in_a_skill_is_refused(self):
        root = small_tree(self)
        (root / NAMING / "link.md").symlink_to(root / "toolkit" / "skills" / "rca-orchestration" / "SKILL.md")
        result, _ = self.build(root)
        self.assertEqual(1, result.returncode)
        self.assertIn("symbolic link", result.stderr.decode("utf-8"))
        self.assertEqual([], files_under(root / "out"), "a failed build leaves the output empty")
        (root / NAMING / "link.md").unlink()
        result, _ = self.build(root)
        self.assertEqual(0, result.returncode, result.stderr.decode("utf-8"))

    def test_a_tree_without_plugin_json_is_refused_by_name(self):
        root = small_tree(self)
        (root / ".claude-plugin" / "plugin.json").unlink()
        result, _ = self.build(root)
        self.assertEqual(1, result.returncode)
        self.assertIn("no .claude-plugin/plugin.json", result.stderr.decode("utf-8"))

    def test_unknown_argument_is_refused(self):
        result = node(str(SCRIPT), "--outt", "x")
        self.assertEqual(1, result.returncode)
        self.assertIn("unknown argument", result.stderr.decode("utf-8"))


class BuiltSetTests(unittest.TestCase):
    def built(self, test):
        root = small_tree(test)
        out = root / "out"
        result = node(str(SCRIPT), "--root", str(root), "--out", str(out))
        test.assertEqual(0, result.returncode, result.stderr)
        return out

    def check(self, out):
        result = node(str(SCRIPT), "--check-built", str(out), "--json")
        return sorted((p["path"], p["text"]) for p in json.loads(result.stdout.decode("utf-8"))["problems"])

    def test_fresh_build_passes(self):
        self.assertEqual([], self.check(self.built(self)))

    def test_changed_file_breaks_the_folder_hash(self):
        out = self.built(self)
        (out / "skills" / "creatio-schema-naming" / "references" / "standard.md").write_text("Other.", encoding="utf-8")
        self.assertEqual(
            [("index.json", "creatio-schema-naming.sha256 is not the hash of skills/creatio-schema-naming")],
            self.check(out),
        )

    def test_toolkit_kind_extra_file_and_missing_skill_md_are_reported(self):
        out = self.built(self)
        folder = out / "skills" / "creatio-schema-naming"
        (folder / "skill.json").write_text(manifest("creatio-schema-naming", "toolkit-only", engine="x"), encoding="utf-8")
        (folder / "SKILL.md").unlink()
        (out / "run.mjs").write_text("code", encoding="utf-8")
        problems = self.check(out)
        texts = [text for _, text in problems]
        self.assertIn(("run.mjs", "not part of a portable skill set"), problems)
        self.assertIn(("skills/creatio-schema-naming", "no SKILL.md"), problems)
        self.assertIn('kind "toolkit-only" is not portable', texts)
        self.assertIn("creatio-schema-naming.kind differs from its skill.json", texts)

    def test_loose_file_duplicate_entry_and_renamed_skill_are_reported(self):
        out = self.built(self)
        (out / "skills" / "extra.js").write_text("code", encoding="utf-8")
        skill_md = out / "skills" / "creatio-schema-naming" / "SKILL.md"
        skill_md.write_text(skill_md.read_text(encoding="utf-8").replace("name: creatio-schema-naming", "name: naming"),
                            encoding="utf-8")
        index = json.loads((out / "index.json").read_text(encoding="utf-8"))
        index["skills"].append(dict(index["skills"][0]))
        (out / "index.json").write_text(json.dumps(index), encoding="utf-8")
        problems = self.check(out)
        self.assertIn(("skills/extra.js", "not a skill folder"), problems)
        self.assertIn(("index.json", "lists a skill more than once"), problems)
        self.assertIn(("skills/creatio-schema-naming/SKILL.md", "the frontmatter name is not creatio-schema-naming"),
                      problems)

    def test_built_article_missing_from_the_bundle_is_reported(self):
        out = self.built(self)
        bundle = out.parent / "knowledge.json"
        bundle.write_text(json.dumps({"libraryVersion": "1.2.3", "resources": [{"itemId": "theming"}]}),
                          encoding="utf-8")
        result = node(str(SCRIPT), "--check-built", str(out), "--json", "--knowledge", str(bundle))
        problems = [(p["path"], p["text"]) for p in json.loads(result.stdout.decode("utf-8"))["problems"]]
        self.assertEqual(
            [("skills/creatio-schema-naming/skill.json", "article branding is not in clio-knowledge 1.2.3")], problems)

    def test_index_naming_another_bundle_is_reported(self):
        root = small_tree(self)
        built_with, checked_with = root / "built-with.json", root / "checked-with.json"
        built_with.write_text(json.dumps({
            "libraryId": "com.creatio.clio", "libraryVersion": "1.2.3", "resources": [{"itemId": "branding"}],
        }), encoding="utf-8")
        checked_with.write_text(json.dumps({
            "libraryId": "com.creatio.clio", "libraryVersion": "1.2.4", "resources": [{"itemId": "branding"}],
        }), encoding="utf-8")
        out = root / "out"
        build = node(str(SCRIPT), "--root", str(root), "--out", str(out), "--knowledge", str(built_with))
        self.assertEqual(0, build.returncode, build.stderr)
        result = node(str(SCRIPT), "--check-built", str(out), "--json", "--knowledge", str(checked_with))
        problems = [(p["path"], p["text"]) for p in json.loads(result.stdout.decode("utf-8"))["problems"]]
        self.assertEqual([("index.json", 'knowledge.libraryVersion "1.2.3" is not the bundle\'s "1.2.4"')], problems)
        same = node(str(SCRIPT), "--check-built", str(out), "--json", "--knowledge", str(built_with))
        self.assertEqual([], json.loads(same.stdout.decode("utf-8"))["problems"])

    def test_index_entry_without_fields_is_reported(self):
        out = self.built(self)
        index = json.loads((out / "index.json").read_text(encoding="utf-8"))
        index["skills"][0] = {"name": index["skills"][0]["name"]}
        (out / "index.json").write_text(json.dumps(index), encoding="utf-8")
        texts = [text for _, text in self.check(out)]
        self.assertIn("creatio-mobile-page-conversion.version differs from its skill.json", texts)
        self.assertIn("creatio-mobile-page-conversion.sha256 is not the hash of skills/creatio-mobile-page-conversion",
                      texts)


class SchemaTests(unittest.TestCase):
    def validate(self, schema, value):
        program = (
            "import(process.argv[1]).then((m) => process.stdout.write(JSON.stringify("
            "m.validate(JSON.parse(process.argv[2]), JSON.parse(process.argv[3])))))"
            ".catch((e) => { process.stderr.write(e.message); process.exitCode = 1; });"
        )
        result = node("--input-type=module", "-e", program, SCRIPT.as_uri(), json.dumps(schema), json.dumps(value))
        return result

    def test_a_keyword_the_validator_does_not_know_is_refused(self):
        result = self.validate({"type": "object", "minProperties": 1}, {})
        self.assertEqual(1, result.returncode)
        self.assertIn("unsupported schema keyword: minProperties", result.stderr.decode("utf-8"))

    def test_an_unknown_keyword_in_a_branch_not_taken_is_refused(self):
        schema = {"if": {"const": 1}, "then": {"minLength": 1}}
        result = self.validate(schema, 2)
        self.assertEqual(1, result.returncode)
        self.assertIn("unsupported schema keyword: minLength", result.stderr.decode("utf-8"))

    def test_a_list_of_types_is_refused(self):
        result = self.validate({"type": ["string", "null"]}, "x")
        self.assertEqual(1, result.returncode)
        self.assertIn("type supports only a single type name", result.stderr.decode("utf-8"))

    def test_clio_release_numbers_are_accepted(self):
        schema = json.loads((ROOT / "scripts" / "skill-manifest.schema.json").read_text(encoding="utf-8"))
        for version, errors in (("8.1.0.137", 0), ("8.1.0", 0), ("8.1", 1)):
            with self.subTest(version=version):
                value = json.loads(manifest("creatio-schema-naming", "wrapper", minClioVersion=version))
                result = self.validate(schema, value)
                self.assertEqual(errors, len(json.loads(result.stdout.decode("utf-8"))))

    def test_toolkit_only_skill_may_name_its_engine(self):
        schema = json.loads((ROOT / "scripts" / "skill-manifest.schema.json").read_text(encoding="utf-8"))
        value = json.loads(manifest("classic-to-freedom-migration", "toolkit-only", engine="classic-to-freedom"))
        result = self.validate(schema, value)
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual([], json.loads(result.stdout.decode("utf-8")))


class RealTreeTests(unittest.TestCase):
    def test_built_skills_equal_the_plugin_build_byte_for_byte(self):
        with tempfile.TemporaryDirectory() as tmp:
            portable = Path(tmp) / "portable"
            plugin = Path(tmp) / "plugin"
            result = node(str(SCRIPT), "--out", str(portable))
            self.assertEqual(0, result.returncode, result.stderr)
            build_plugin.assemble(ROOT, plugin, runtime_only=True)
            index = json.loads((portable / "index.json").read_text(encoding="utf-8"))
            self.assertEqual(
                ["creatio-branding-orchestrator", "creatio-mobile-page-conversion", "creatio-schema-naming",
                 "creatio-ui-guidelines"],
                [s["name"] for s in index["skills"]],
            )
            for entry in index["skills"]:
                with self.subTest(skill=entry["name"]):
                    built = portable / entry["path"]
                    installed = plugin / entry["path"]
                    self.assertEqual(files_under(installed), files_under(built))
                    for rel in files_under(built):
                        self.assertEqual((installed / rel).read_bytes(), (built / rel).read_bytes(), rel)

    def test_every_portable_skill_version_is_kept_by_the_version_bump(self):
        bump = json.loads((ROOT / ".version-bump.json").read_text(encoding="utf-8"))
        tracked = {entry["path"] for entry in bump["files"] if entry["field"] == "version"}
        for skill_json in sorted((ROOT / "portable").glob("*/*/skill.json")):
            with self.subTest(manifest=skill_json):
                self.assertIn(skill_json.relative_to(ROOT).as_posix(), tracked)


if __name__ == "__main__":
    unittest.main()
