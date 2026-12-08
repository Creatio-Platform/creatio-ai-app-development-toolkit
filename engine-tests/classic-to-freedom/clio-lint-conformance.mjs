// clio's page lint against a live clio. The goldens feed the reports recorded under `fixtures/clio-lint/` through
// the toolkit's policy table; this runner checks those recordings still hold for the clio release the CI job installs:
//   - each rule of clio's conformance corpus gives, in a live run, the report recorded for it (rule, file, section,
//     line, column, severity, message, data);
//   - every rule id clio reports is one the policy table knows, and every rule the table lists has a corpus case;
//   - the toolkit's own runner (`runClioLintPage`) reads a live report, and the code-map CLI exits 0 on a body a
//     live clio finds clean.
// A policy-table rule clio skips (its request registry or request guide is not installed on the machine) fails the
// run: a rule never compared with a live clio is no evidence that its recorded report holds.
// Usage: node clio-lint-conformance.mjs <clio executable> <clio's lint-conformance corpus folder>
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { CLIO_RULES, runClioLintPage } from "../../skills/classic-to-freedom-migration/engine/clio-lint.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const RECORDED = path.join(here, "fixtures", "clio-lint");
const CODEMAP = path.resolve(here, "../../skills/classic-to-freedom-migration/engine/codemap.mjs");
const [clio, corpus] = process.argv.slice(2);
if (!clio || !corpus) {
  process.stderr.write("usage: node clio-lint-conformance.mjs <clio executable> <lint-conformance corpus folder>\n");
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

console.log("— the corpus against the recorded reports");
const known = new Set(Object.values(CLIO_RULES));
const cases = fs.readdirSync(corpus, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort((a, b) => a.localeCompare(b));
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

console.log(`\n=================\nCLIO-LINT CONFORMANCE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
