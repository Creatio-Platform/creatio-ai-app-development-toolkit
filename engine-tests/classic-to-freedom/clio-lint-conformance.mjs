// clio's page lint against a live clio. The goldens feed the reports recorded under `fixtures/clio-lint/` through
// the toolkit's policy table; this runner checks those recordings still hold for a given clio. No CI job runs it: run it
// by hand, against the clio release the migration skill needs, whenever that release changes, and re-record what moved:
//   - each rule of clio's conformance corpus gives, in a live run, the report recorded for it (rule, file, section,
//     line, column, severity, message, data);
//   - every rule id clio reports is one the policy table knows, and every rule the table lists has a corpus case;
//   - the toolkit's own runner (`runClioLintPage`) reads a live report, and the code-map CLI exits 0 on a body a
//     live clio finds clean.
// A policy-table rule clio skips (its request registry or request guide is not installed on the machine) fails the
// run: a rule never compared with a live clio is no evidence that its recorded report holds.
//
// `--rules csharp` checks clio's C# schema lint instead: each `csharp-*` case of the corpus, linted as `--schema` with
// the prefix of its `expected.json`, gives the report recorded under `fixtures/clio-lint/csharp/corpus/`; every schema
// report the goldens replay (`fixtures/clio-lint/csharp/goldens.json`) is the one this clio gives; and the toolkit's
// schema runner reads a live report. `--record` writes the corpus reports this clio gives instead of comparing them.
// Usage: node clio-lint-conformance.mjs <clio executable> <clio's lint-conformance corpus folder> [--rules page|csharp] [--record]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { CLIO_RULES, CLIO_SCHEMA_RULES, runClioLintPage } from "../../skills/classic-to-freedom-migration/engine/clio-lint.mjs";
import { liveSchemaReport, readRecordings } from "./clio-schema-recordings.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const RECORDED = path.join(here, "fixtures", "clio-lint");
const CODEMAP = path.resolve(here, "../../skills/classic-to-freedom-migration/engine/codemap.mjs");
const args = process.argv.slice(2);
const flagValue = (name) => { const at = args.indexOf(name); return at === -1 ? null : args[at + 1]; };
const [clio, corpus] = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--rules"));
const mode = flagValue("--rules") || "page";
const record = args.includes("--record");
if (!clio || !corpus || !["page", "csharp"].includes(mode)) {
  process.stderr.write("usage: node clio-lint-conformance.mjs <clio executable> <lint-conformance corpus folder> [--rules page|csharp] [--record]\n");
  process.exit(1);
}

let pass = 0, fail = 0;
const check = (name, ok, detail) => {
  if (ok) { pass++; console.log("  ✅ " + name); return; }
  fail++; console.log("  ❌ " + name);
  if (detail !== undefined) console.log("      ↳ " + (typeof detail === "string" ? detail : JSON.stringify(detail)));
};
const lint = (args) => spawnSync(clio, ["lint-page", ...args], { encoding: "utf8", timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
const reportOf = (r) => JSON.parse(r.stdout.slice(r.stdout.indexOf("{")));
// A finding as it is recorded: `file` is the base name of the file clio read.
const comparable = (f) => JSON.stringify({ ...f, file: path.basename(String(f.file).replaceAll("\\", "/")) });

const finish = () => {
  console.log(`\n=================\nCLIO-LINT CONFORMANCE (${mode}): ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
};
const isCSharpCase = (name) => name.startsWith("csharp-");
const allCases = fs.readdirSync(corpus, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort((a, b) => a.localeCompare(b));
if (mode === "csharp") { checkCSharp(); finish(); }

console.log("— the corpus against the recorded reports");
const known = new Set(Object.values(CLIO_RULES));
const cases = allCases.filter((name) => !isCSharpCase(name));
const skipped = [];
for (const rule of cases) {
  const dir = path.join(corpus, rule);
  const args = [];
  if (fs.existsSync(path.join(dir, "page.js"))) args.push("--page", path.join(dir, "page.js"));
  if (fs.existsSync(path.join(dir, "module.js"))) args.push("--module", path.join(dir, "module.js"));
  const r = lint(args);
  let live;
  try { live = reportOf(r); } catch (e) { check(`${rule}: clio prints a report`, false, `${e.message}; exit ${r.status}; ${r.stderr}`); continue; }
  const skip = (live.skipped || []).find((s) => s.rule === rule);
  if (skip) { skipped.push(`${rule}: ${skip.reason}`); continue; }
  const recordedFile = path.join(RECORDED, `${rule}.json`);
  if (!fs.existsSync(recordedFile)) { check(`${rule}: a report is recorded for it`, false, recordedFile); continue; }
  const recorded = JSON.parse(fs.readFileSync(recordedFile, "utf8"));
  const a = live.findings.map(comparable).sort((x, y) => x.localeCompare(y));
  const b = recorded.findings.map(comparable).sort((x, y) => x.localeCompare(y));
  check(`${rule}: the live report is the recorded one`, a.join("\n") === b.join("\n"), { live: a, recorded: b });
  const unknown = live.findings.map((f) => f.rule).filter((id) => id !== "syntax-error" && !known.has(id));
  check(`${rule}: every rule id clio reports is in the policy table`, unknown.length === 0, unknown);
}
check("clio ran every rule of the policy table on its corpus case (none skipped)", skipped.length === 0, skipped);
const missing = [...known].filter((id) => !cases.includes(id));
check("every rule the policy table lists has a case in clio's corpus", missing.length === 0, missing);

console.log("— the toolkit's runner and the code-map CLI with this clio");
const pathWithClio = `${path.dirname(path.resolve(clio))}${path.delimiter}${process.env.PATH || process.env.Path || ""}`;
const savedPath = process.env.PATH;
process.env.PATH = pathWithClio;
const ownCase = path.join(corpus, CLIO_RULES.functionTooLong, "page.js");
const viaRunner = runClioLintPage({ page: { name: "UsrConformance_FormPage", text: fs.readFileSync(ownCase, "utf8") }, modules: [] });
process.env.PATH = savedPath;
check("runClioLintPage reads a live report and finds the corpus case's rule",
  viaRunner.status === "ok" && viaRunner.report.findings.some((f) => f.rule === CLIO_RULES.functionTooLong), viaRunner);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clio-conformance-"));
try {
  const pageDir = path.join(dir, "UsrClean_FormPage");
  fs.mkdirSync(pageDir);
  const handlers = "[{ request: \"usr.Open\", handler: async (request, next) => { return next?.handle(request); } }]";
  fs.writeFileSync(path.join(pageDir, "body.js"), `define("UsrClean_FormPage", [], function() {\n  return {\n    viewConfigDiff: /**SCHEMA_VIEW_CONFIG_DIFF*/[{ "operation": "insert", "name": "OpenButton", "values": { "type": "crt.Button", "clicked": { "request": "usr.Open" } } }]/**SCHEMA_VIEW_CONFIG_DIFF*/,\n    handlers: /**SCHEMA_HANDLERS*/${handlers}/**SCHEMA_HANDLERS*/,\n    converters: /**SCHEMA_CONVERTERS*/{}/**SCHEMA_CONVERTERS*/,\n    validators: /**SCHEMA_VALIDATORS*/{}/**SCHEMA_VALIDATORS*/\n  };\n});\n`);
  const response = path.join(pageDir, "response.json");
  fs.writeFileSync(response, JSON.stringify({ page: { schemaName: "UsrClean_FormPage" },
    bundle: { handlers, viewConfig: [{ type: "crt.Button", name: "OpenButton", clicked: { request: "usr.Open" } }] } }));
  const map = spawnSync(process.execPath, [CODEMAP, response], { encoding: "utf8", env: { ...process.env, PATH: pathWithClio, Path: pathWithClio } });
  check("the code-map CLI exits 0 on a body this clio finds clean", map.status === 0, { status: map.status, out: map.stdout, err: map.stderr });
} finally { fs.rmSync(dir, { recursive: true, force: true }); }

finish();

// clio's C# schema lint: its corpus cases, the reports the goldens replay, and the toolkit's schema runner.
function checkCSharp() {
  const recordedDir = path.join(RECORDED, "csharp", "corpus");
  const known = new Set(Object.values(CLIO_SCHEMA_RULES));
  const cases = allCases.filter(isCSharpCase);
  console.log("— the C# corpus against the recorded reports");
  for (const rule of cases) {
    const dir = path.join(corpus, rule);
    const expected = JSON.parse(fs.readFileSync(path.join(dir, "expected.json"), "utf8"));
    const schemas = fs.readdirSync(dir).filter((f) => f.endsWith(".cs")).sort((a, b) => a.localeCompare(b));
    const r = lint([...schemas.flatMap((f) => ["--schema", path.join(dir, f)]), ...(expected.prefix ? ["--prefix", expected.prefix] : [])]);
    let live;
    try { live = reportOf(r); } catch (e) { check(`${rule}: clio prints a report`, false, `${e.message}; exit ${r.status}; ${r.stderr}`); continue; }
    const recordedFile = path.join(recordedDir, `${rule}.json`);
    if (record) {
      fs.mkdirSync(recordedDir, { recursive: true });
      const findings = live.findings.map((f) => ({ ...f, file: path.basename(String(f.file).replaceAll("\\", "/")) }));
      fs.writeFileSync(recordedFile, JSON.stringify({ prefix: expected.prefix || null, findings, skipped: live.skipped || [] }, null, 2) + "\n");
      console.log(`  recorded ${rule}`);
      continue;
    }
    if (!fs.existsSync(recordedFile)) { check(`${rule}: a report is recorded for it`, false, recordedFile); continue; }
    const a = live.findings.map(comparable).sort((x, y) => x.localeCompare(y));
    const b = JSON.parse(fs.readFileSync(recordedFile, "utf8")).findings.map(comparable).sort((x, y) => x.localeCompare(y));
    check(`${rule}: the live report is the recorded one`, a.join("\n") === b.join("\n"), { live: a, recorded: b });
    const unknown = live.findings.map((f) => f.rule).filter((id) => !known.has(id));
    check(`${rule}: every rule id clio reports is one the toolkit knows`, unknown.length === 0, unknown);
  }
  const missing = [...known].filter((id) => !cases.includes(id));
  check("every C# rule the toolkit reads from clio has a case in clio's corpus", missing.length === 0, missing);
  if (record) return;

  console.log("— the schema reports the goldens replay");
  const { recordings } = readRecordings();
  check("the goldens replay recorded schema reports", recordings.length > 0, recordings.length);
  for (const rec of recordings) {
    const live = liveSchemaReport(clio, rec.name, rec.prefix, rec.source);
    const same = live.status === "ok" && JSON.stringify(live.report.findings) === JSON.stringify(rec.report.findings);
    check(`${rec.key}: the live report is the recorded one`, same, live.status === "ok" ? { live: live.report.findings, recorded: rec.report.findings } : live);
  }
}
