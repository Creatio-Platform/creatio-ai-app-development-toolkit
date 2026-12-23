// Checks of the Freedom page optimizer's analysis: the contracts, the body sections and their offsets, the severity profile,
// the dependency graph, the findings of a page and the `page-quality` command. Zero dependencies (node built-ins only).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checker } from "../../classic-to-freedom/tests/_testkit.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..", "..", "..");
const OPT = path.join(HERE, "..", "engine");
const SHARED = path.join(HERE, "..", "..", "_page-quality", "engine");
const { check, counts } = checker();
const load = (dir, file) => import(pathToFileURL(path.join(dir, file)).href);

const contracts = await load(OPT, "contracts.mjs");
const sections = await load(OPT, "sections.mjs");
const severity = await load(OPT, "severity.mjs");
const graph = await load(OPT, "graph.mjs");
const analyseMod = await load(OPT, "analyse.mjs");
const quality = await load(SHARED, "quality.mjs");
const clioLint = await load(SHARED, "clio-lint.mjs");

const fixture = (name) => fs.readFileSync(path.join(HERE, "fixtures", name), "utf8");
const BODY = fixture("UsrDemo_FormPage.body.js");
const HELPERS = fixture("UsrDemoHelpers.js");
const EDITABLE = { checksum: "c0ffee", schemaUid: "11111111-1111-1111-1111-111111111111", exists: true, packageName: "UsrDemo" };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "page-optimizer-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));

// ---- imports ----

{
  const { getAcornParse } = await load(SHARED, "ast.mjs");
  const parse = getAcornParse();
  const files = fs.readdirSync(OPT).filter((f) => f.endsWith(".mjs"));
  const sharedSet = new Set(["quality.mjs", "nearcopy.mjs", "processes.mjs", "runtime-rules.mjs", "clio-lint.mjs", "ast.mjs", "bundle.mjs", "modulewalk.mjs", "sourcetext.mjs", "verify-vendor.mjs"]);
  const bad = [];
  const specifierOf = (arg) => (arg?.type === "Literal" && typeof arg.value === "string" ? arg.value : "<dynamic>");
  for (const file of files) {
    const ast = parse(fs.readFileSync(path.join(OPT, file), "utf8"), { ecmaVersion: "latest", sourceType: "module" });
    const specs = ast.body
      .filter((st) => st.type === "ImportDeclaration" || ((st.type === "ExportNamedDeclaration" || st.type === "ExportAllDeclaration") && st.source))
      .map((st) => st.source.value);
    const visit = (node) => {
      if (!node || typeof node.type !== "string") return;
      if (node.type === "ImportExpression") specs.push(specifierOf(node.source));
      if (node.type === "CallExpression" && node.callee?.type === "Identifier" && node.callee.name === "require") specs.push(specifierOf(node.arguments[0]));
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) value.forEach(visit);
        else if (value && typeof value === "object") visit(value);
      }
    };
    visit(ast);
    for (const spec of specs) {
      if (spec.startsWith("node:")) continue;
      const sibling = spec.startsWith("./") && files.includes(spec.slice(2));
      const shared = spec.startsWith("../../_page-quality/engine/") && sharedSet.has(spec.split("/").pop());
      if (!sibling && !shared) bad.push(`${file}: ${spec}`);
    }
  }
  check("imports: the optimizer's engine reads only its own siblings, the shared page-quality set and node built-ins", () => bad.length === 0, () => bad);
}

// ---- contracts ----

{
  const id = (o = {}) => contracts.findingId({ rule: "catch-log-only", artifact: "page:P", snippet: "catch (e) { log(e) }", occurrence: 0, ...o });
  check("finding id: white space in the snippet does not change it", () => id() === id({ snippet: "catch  (e)\n  { log(e) }" }));
  check("finding id: the rule, the artifact, the snippet and the occurrence each change it",
    () => new Set([id(), id({ rule: "x" }), id({ artifact: "page:Q" }), id({ snippet: "other" }), id({ occurrence: 1 })]).size === 5);
  const e1 = { artifact: "page:P", start: 3, end: 9, text: "x" };
  const e2 = { artifact: "page:P", start: 20, end: 24, text: "" };
  check("diff hash: the same edits give the same hash, another order or text another", () =>
    contracts.diffHashOf([e1, e2]) === contracts.diffHashOf([{ ...e1 }, { ...e2 }])
    && contracts.diffHashOf([e1, e2]) !== contracts.diffHashOf([e2, e1]) && contracts.diffHashOf([e1]) !== contracts.diffHashOf([{ ...e1, text: "y" }]));
  check("proposal key: independent of the order of finding ids", () =>
    contracts.proposalKey({ rule: "r", findingIds: ["a", "b"], artifacts: [{ key: "k" }] }) === contracts.proposalKey({ rule: "r", findingIds: ["b", "a"], artifacts: [{ key: "k" }] }));
  const approvals = { contract: 1, kind: "approvals", approvals: [{ proposalId: "p1", key: "k", diffHash: "h", approvedAt: "2026-01-01T00:00:00Z" }] };
  check("schema: a valid approvals document passes", () => contracts.validateDocument("approvals", approvals).ok);
  const bad = contracts.validateDocument("approvals", { contract: 1, kind: "approvals", approvals: [{ proposalId: "p1" }] });
  check("schema: a missing field and a wrong contract version are reported",
    () => !bad.ok && bad.errors.some((e) => e.includes("diffHash")) && !contracts.validateDocument("approvals", { ...approvals, contract: 2 }).ok, () => bad.errors);
  check("schema: an unknown document kind is refused", () => !contracts.validateDocument("nope", {}).ok);
  check("schema: an unknown severity is refused", () => !contracts.validateDocument("findings", {
    contract: 1, kind: "findings", mode: "live", partial: false, page: { schemaName: "P" }, artifacts: [], gaps: [],
    findings: [{ id: "a", rule: "r", severity: "urgent", artifact: "a", layer: "", origin: "toolkit", section: "", line: 0, spans: [], snippet: "", occurrence: 0, message: "", advisory: false }],
    summary: { high: 0, medium: 0, low: 0, info: 0, exit: 0 } }).ok);
}

// ---- sections ----

{
  const split = sections.splitBody(BODY);
  const names = Object.keys(split.sections);
  check("sections: every marked section of the body is found", () => ["deps", "args", "viewConfigDiff", "viewModelConfigDiff", "modelConfigDiff", "handlers", "converters", "validators"].every((n) => names.includes(n)), () => names);
  check("sections: offsets slice the body to exactly the section's text", () => names.every((n) => BODY.slice(split.sections[n].start, split.sections[n].end) === split.sections[n].text));
  check("sections: the handlers section is the array literal between its markers", () => split.sections.handlers.text.trimStart().startsWith("[") && split.sections.handlers.text.trimEnd().endsWith("]"));
  const unpaired = sections.splitBody(BODY.replace("/**SCHEMA_VALIDATORS*/{}", "{}"));
  check("sections: a marker that appears once is a problem and leaves its section out",
    () => unpaired.problems.length === 1 && unpaired.problems[0].marker === "SCHEMA_VALIDATORS" && !unpaired.sections.validators);
  const h = split.sections.handlers;
  const lineOffset = sections.sectionLineOffset(h, 3);
  check("sections: a section line maps to its offset in the body", () => BODY.slice(lineOffset, lineOffset + 15).includes("request:") || BODY.slice(lineOffset).startsWith("\t\t\t\t"), () => JSON.stringify(BODY.slice(lineOffset, lineOffset + 30)));
  const span = sections.lineSpanOf("a\n  b c  \nd", 2);
  check("sections: a line span drops the leading white space", () => span && "a\n  b c  \nd".slice(span[0], span[1]) === "b c  ", () => span);
  check("sections: a line past the end has no span", () => sections.lineSpanOf("a\nb", 9) === null);
}

// ---- severity ----

{
  const rules = [...Object.values(quality.QUALITY_RULES), ...Object.values(clioLint.CLIO_RULES)];
  check("severity: every rule of the shared lint has a severity of its own", () => rules.every((r) => severity.severityRules().includes(r)), () => rules.filter((r) => !severity.severityRules().includes(r)));
  check("severity: a rule the table does not know is info", () => severity.severityOf({ rule: "made-up" }) === "info");
  check("severity: advisory lowers a finding by one level and info stays info",
    () => severity.severityOf({ rule: "handler-without-next" }) === "high" && severity.severityOf({ rule: "handler-without-next", advisory: true }) === "medium"
      && severity.severityOf({ rule: "plan-code-in-comment", advisory: true }) === "info");
  check("severity: a GUID in a configuration section is info, in code it keeps its level",
    () => severity.severityOf({ rule: "guid-literal-data-reference", section: "viewConfigDiff" }) === "info" && severity.severityOf({ rule: "guid-literal-data-reference", section: "handlers" }) === "medium");
  check("severity: plan codes in comments never block a developer", () => severity.severityOf({ rule: "plan-code-in-comment" }) === "info");
}

// ---- dependency graph ----

{
  const entry = { schemaName: "UsrP_FormPage", deps: `["@creatio-devkit/common", "UsrA", dynamicName, "UsrMissing"]` };
  const modules = {
    UsrA: `define("UsrA", ["UsrB"], function (b) { return {}; });`,
    UsrB: `define("UsrB", ["UsrA"], function (a) { return {}; });`,
    UsrP_FormPageModule: `define("UsrP_FormPageModule", [], function () { return {}; });`,
  };
  const g = graph.dependencyGraph(entry, analyseMod.readerOfMap(modules), { schemaName: "UsrP_FormPage" });
  const node = (n) => g.nodes.find((x) => x.name === n);
  const edge = (from, to, kind) => g.edges.some((e) => e.from === from && e.to === to && e.kind === kind);
  check("graph: a literal slot is a static edge, a package of the platform a platform edge", () => edge("UsrP_FormPage", "UsrA", "static") && edge("UsrP_FormPage", "@creatio-devkit/common", "platform") && node("@creatio-devkit/common").kind === "platform", () => g);
  check("graph: a slot that is no literal is a dynamic edge with no target", () => g.edges.some((e) => e.kind === "dynamic" && e.to === null));
  check("graph: a module the stand lacks is missing, one that is read is read", () => node("UsrMissing").state === "missing" && node("UsrA").state === "read");
  check("graph: the page's own conventional module is an edge when it exists though it is not imported", () => edge("UsrP_FormPage", "UsrP_FormPageModule", "convention"));
  check("graph: a cycle between modules ends and each module is visited once", () => g.nodes.filter((n) => n.name === "UsrA").length === 1 && edge("UsrB", "UsrA", "static"));
  const text = graph.dependencyGraph({ schemaName: "P", deps: "not an array [\"UsrA\"]" }, analyseMod.readerOfMap(modules), { schemaName: "P" });
  check("graph: a dependency list that is not an array literal is read from its text and said so", () => text.edges.some((e) => e.kind === "text" && e.to === "UsrA"));
  const failing = graph.dependencyGraph({ deps: `["UsrA"]` }, (name) => ({ state: "unreadable", reason: "timeout" }), { schemaName: "P" });
  check("graph: an unreadable module is recorded with its reason", () => failing.nodes.find((n) => n.name === "UsrA").state === "unreadable" && failing.nodes.find((n) => n.name === "UsrA").reason === "timeout");
  const broken = graph.dependencyGraph({ deps: `["UsrA"]` }, () => ({ state: "read", text: "not a module (" }), { schemaName: "P" });
  check("graph: a module that does not parse is unreadable", () => broken.nodes.find((n) => n.name === "UsrA").state === "unreadable");
}

// ---- analysis ----

const reportFor = (rule, file, line, message, data = null) => ({ findings: [{ file, rule, severity: "warning", section: "handlers", line, column: 1, message, data }], skipped: [] });
const withRunner = (runner, fn) => {
  const previous = clioLint.setClioLintRunner(runner);
  try { return fn(); } finally { clioLint.setClioLintRunner(previous); }
};
const base = { schemaName: "UsrDemo_FormPage", body: BODY, editable: EDITABLE, modules: { UsrDemoHelpers: HELPERS } };
const NO_CLIO = { clio: false };

{
  const { doc } = analyseMod.analyse(base, NO_CLIO);
  check("analyse: the plan code in a comment is not reported for a developer's page", () => !doc.findings.some((f) => f.rule === "plan-code-in-comment"));
  const withCodes = analyseMod.analyse(base, { ...NO_CLIO, includeAgentCodes: true }).doc;
  const plan = withCodes.findings.filter((f) => f.rule === "plan-code-in-comment" && f.artifact.startsWith("page:"));
  check("analyse: with agent codes on, the comment's span slices exactly the comment out of the body",
    () => plan.length === 1 && BODY.slice(...plan[0].spans[0]) === "// D12 keep the owner in sync", () => plan.map((f) => [f.spans, BODY.slice(...(f.spans[0] || [0, 0]))]));
  const inModule = withCodes.findings.filter((f) => f.rule === "plan-code-in-comment" && f.artifact === "module:UsrDemoHelpers");
  check("analyse: a finding in an imported module is filed under that module with offsets into its own source",
    () => inModule.length === 1 && HELPERS.slice(...inModule[0].spans[0]) === "// AC-3 helpers shared by the demo pages", () => inModule);
  check("analyse: the document matches the contract", () => contracts.validateDocument("findings", withCodes).ok, () => contracts.validateDocument("findings", withCodes).errors);
  const again = analyseMod.analyse(base, { ...NO_CLIO, includeAgentCodes: true }).doc;
  check("analyse: two runs over the same body give the same finding ids", () => JSON.stringify(again.findings.map((f) => f.id)) === JSON.stringify(withCodes.findings.map((f) => f.id)));
  const reformatted = analyseMod.analyse({ ...base, body: BODY.replace("// D12 keep the owner in sync", "//   D12 keep the owner in sync") }, { ...NO_CLIO, includeAgentCodes: true }).doc;
  const idOf = (d) => d.findings.find((f) => f.rule === "plan-code-in-comment" && f.artifact.startsWith("page:")).id;
  check("analyse: an id survives a change of white space inside the finding", () => idOf(reformatted) === idOf(withCodes));
  check("analyse: a body that carries the editable checksum is a live input, with its baseline", () => withCodes.mode === "live" && withCodes.baseline.checksum === "c0ffee" && withCodes.artifacts[0].editable === true);
  const offline = analyseMod.analyse({ ...base, editable: null }, NO_CLIO).doc;
  check("analyse: a body with no checksum is an offline input and none of its artifacts is editable", () => offline.mode === "offline" && offline.baseline === null && offline.artifacts.every((a) => a.editable === false));
  check("analyse: the page artifact carries the hash of the body it was read from", () => withCodes.artifacts[0].sourceHash === contracts.sha256(BODY));
  check("analyse: skipping clio is recorded as a gap and makes the result partial", () => withCodes.partial === true && withCodes.gaps.some((g) => g.kind === "clio-skipped"));
}

{
  const lines = BODY.split("\n");
  const catchLine = lines.findIndex((l) => l.includes("console.log(e)")) + 1;
  const job = [];
  const result = withRunner((j) => { job.push(j); return { status: "ok", report: reportFor("catch-log-only", "UsrDemo_FormPage.js", catchLine, "This catch block only logs the error.") }; },
    () => analyseMod.analyse(base, {}));
  const f = result.doc.findings.find((x) => x.rule === "catch-log-only");
  check("analyse: a clio finding is filed with its line in the body and a span over that line", () => f?.origin === "clio" && f.line === catchLine && BODY.slice(...f.spans[0]) === "console.log(e);", () => f);
  check("analyse: clio is given the page's own body and the modules it imports", () => job.length === 1 && job[0].page.text === BODY && job[0].modules.map((m) => m.name).join() === "UsrDemoHelpers", () => job.map((j) => j.modules.map((m) => m.name)));
  check("analyse: clio's catch-log-only is medium, and a document with it exits 2", () => f.severity === "medium" && result.doc.summary.exit === 2 && result.doc.summary.medium === 1);
  const high = withRunner(() => ({ status: "ok", report: reportFor("handler-without-next", "UsrDemo_FormPage.js", catchLine, "The handler does not call next.", { request: "usr.Go" }) }), () => analyseMod.analyse(base, {}));
  check("analyse: the facts clio gives a finding are kept in its data", () => high.doc.findings.some((x) => x.rule === "handler-without-next" && x.data.request === "usr.Go" && x.severity === "high"));
  const absent = withRunner(() => ({ status: "missing", detail: "clio is not on PATH" }), () => analyseMod.analyse(base, {}));
  check("analyse: a clio that is not installed is a gap, not a failure", () => absent.doc.gaps.some((g) => g.kind === "clio-update") && absent.doc.summary.exit === 0, () => absent.doc.gaps);
  const noModule = withRunner(() => ({ status: "ok", report: { findings: [], skipped: [] } }), () => analyseMod.analyse({ ...base, modules: {} }, {}));
  check("analyse: an import the stand does not have is a gap and makes the result partial", () => noModule.doc.partial && noModule.doc.gaps.some((g) => g.kind === "module-not-read" && g.artifact === "module:UsrDemoHelpers"), () => noModule.doc.gaps);
}

// clio owns the page-local rules and the toolkit's lint owns the rest, so a rule id is reported by one of them only. The answer
// clio gave for the demo page and its module (recorded in the fixture with the clio version) reaches the findings unchanged.
{
  const recorded = JSON.parse(fixture("UsrDemo_FormPage.clio-lint.json"));
  const { doc } = withRunner(() => ({ status: "ok", report: recorded.report }), () => analyseMod.analyse(base, {}));
  const key = (f) => `${f.rule}@${f.line}`;
  const fromClio = doc.findings.filter((f) => f.origin === "clio").map(key).sort();
  const expected = recorded.report.findings.map(key).sort();
  check("analyse: each finding of a recorded clio answer is filed once, from clio, with none dropped or added", () => expected.length > 0 && JSON.stringify(fromClio) === JSON.stringify(expected), () => ({ fromClio, expected }));
  const clioRules = new Set(Object.values(clioLint.CLIO_RULES));
  const own = [doc, analyseMod.analyse(base, { ...NO_CLIO, includeAgentCodes: true }).doc].flatMap((d) => d.findings.filter((f) => f.origin !== "clio"));
  check("analyse: no finding of the toolkit's own lint carries a rule id clio reports", () => own.length > 0 && own.every((f) => !clioRules.has(f.rule)), () => own.map((f) => f.rule));
}

{
  const broken = analyseMod.analyse({ schemaName: "UsrBroken_FormPage", body: "define('x', [], function () { return {}; });", editable: EDITABLE, modules: {} }, NO_CLIO).doc;
  check("analyse: a body with no marked section is unreadable and exits 1", () => broken.summary.exit === 1 && broken.gaps.some((g) => g.kind === "unreadable"));
  const clean = analyseMod.analyse({ schemaName: "Test1_FormPage", body: fs.readFileSync(path.join(ROOT, "tests", "fixtures", "test1_form_page_live.js"), "utf8"), editable: EDITABLE, modules: {} }, NO_CLIO).doc;
  check("analyse: a platform-made page with no code is clean and its document matches the contract", () => clean.summary.exit === 0 && clean.findings.length === 0 && contracts.validateDocument("findings", clean).ok);
  const noCodeBody = `define("UsrNoCode_FormPage", /**SCHEMA_DEPS*/[]/**SCHEMA_DEPS*/, function/**SCHEMA_ARGS*/()/**SCHEMA_ARGS*/ { return { viewConfigDiff: /**SCHEMA_VIEW_CONFIG_DIFF*/[{ "operation": "insert", "name": "L", "values": { "caption": "#ResourceString(Used)#" } }]/**SCHEMA_VIEW_CONFIG_DIFF*/ }; });`;
  const noCode = analyseMod.analyse({ schemaName: "UsrNoCode_FormPage", body: noCodeBody, resources: { strings: { Used: "a", Unused: "b" } }, editable: EDITABLE, modules: {} }, NO_CLIO).doc;
  check("analyse: a page without code sections still reports its unused resource strings",
    () => noCode.findings.filter((f) => f.rule === "unused-resource-string").map((f) => f.message).join() === "`Unused`", () => noCode.findings);
  const layered = analyseMod.analyse({ ...base, layers: [
    { name: "UsrBase_FormPage", schemaUid: "a", hierarchyLevel: 0, body: "define('b', [], function () {});" },
    { name: "UsrMid_FormPage", schemaUid: "b", hierarchyLevel: 1, state: "unread" },
  ] }, NO_CLIO).doc;
  check("analyse: a parent layer whose body was not read is a gap, a read one is a read-only artifact",
    () => layered.artifacts.find((a) => a.name === "UsrBase_FormPage").editable === false && layered.artifacts.find((a) => a.name === "UsrBase_FormPage").readState === "read"
      && layered.gaps.some((g) => g.kind === "layer-not-read" && g.artifact === "UsrMid_FormPage"), () => layered.gaps);
  const bundleOnly = analyseMod.analyse({ schemaName: "UsrB_FormPage", editable: null, entry: { schemaName: "UsrB_FormPage", handlers: "[{ request: \"a.B\", handler: async (r, n) => { // D3 text\n } }]" }, modules: {} }, { ...NO_CLIO, includeAgentCodes: true }).doc;
  check("analyse: a saved bundle is analysed, its findings carry no position and it says so", () => bundleOnly.findings.every((f) => f.spans.length === 0) && bundleOnly.gaps.some((g) => g.kind === "no-body"), () => bundleOnly.gaps);
}

// ---- the command ----

{
  const run = (args) => spawnSync(process.execPath, [path.join(OPT, "page-quality.mjs"), ...args], { encoding: "utf8" });
  const folder = path.join(tmp, "page", "UsrDemo_FormPage");
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "body.js"), BODY);
  fs.writeFileSync(path.join(folder, "meta.json"), JSON.stringify({ fetchedAt: "2026-01-01T00:00:00Z", page: { schemaName: "UsrDemo_FormPage", packageName: "UsrDemo", packageUId: "p1" },
    baseline: { schemaName: "UsrDemo_FormPage", environmentName: "dev", editableSchemaExists: true, editableSchemaUId: EDITABLE.schemaUid, checksum: "c0ffee", capturedAt: "2026-01-01T00:00:00Z" } }));
  const modulesDir = path.join(tmp, "modules");
  fs.mkdirSync(path.join(modulesDir, "UsrDemoHelpers"), { recursive: true });
  fs.writeFileSync(path.join(modulesDir, "UsrDemoHelpers", "body.js"), HELPERS);
  const out = path.join(tmp, "run1");
  const r = run(["--input", folder, "--modules", modulesDir, "--out", out, "--no-clio", "--include-agent-codes"]);
  const doc = fs.existsSync(path.join(out, "findings.json")) ? JSON.parse(fs.readFileSync(path.join(out, "findings.json"), "utf8")) : null;
  check("command: writes findings.json and findings.md and a copy of the input into the run folder",
    () => doc && fs.existsSync(path.join(out, "findings.md")) && fs.readFileSync(path.join(out, "original", "body.js"), "utf8") === BODY && fs.existsSync(path.join(out, "original", "meta.json")), () => ({ stdout: r.stdout, stderr: r.stderr }));
  check("command: a folder with a checksum in meta.json is a live input", () => doc.mode === "live" && doc.baseline.checksum === "c0ffee" && doc.page.environment === "dev");
  check("command: findings.md names the rule and where it is", () => /plan-code-in-comment/.test(fs.readFileSync(path.join(out, "findings.md"), "utf8")));
  check("command: exits 0 when no finding is medium or higher", () => r.status === 0, () => r.stderr);
  const proposed = path.join(tmp, "run-propose");
  const p = run(["--input", folder, "--modules", modulesDir, "--out", proposed, "--no-clio", "--include-agent-codes", "--propose"]);
  const proposals = fs.existsSync(path.join(proposed, "proposals.json")) ? JSON.parse(fs.readFileSync(path.join(proposed, "proposals.json"), "utf8")) : null;
  check("command: --propose writes proposals.json and proposals.md beside the findings", () => proposals?.proposals.some((x) => x.tier === "mechanical" && x.edits) && fs.existsSync(path.join(proposed, "proposals.md")), () => p.stderr);
  const approvedFile = JSON.parse(fs.readFileSync(path.join(proposed, "proposals.json"), "utf8"));
  approvedFile.proposals.find((x) => x.edits).status = "approved";
  fs.writeFileSync(path.join(proposed, "proposals.json"), JSON.stringify(approvedFile));
  run(["--input", folder, "--modules", modulesDir, "--out", proposed, "--no-clio", "--include-agent-codes", "--propose"]);
  const again = JSON.parse(fs.readFileSync(path.join(proposed, "proposals.json"), "utf8"));
  check("command: running --propose again in the same run folder keeps the status of an unchanged proposal", () => again.proposals.find((x) => x.id === approvedFile.proposals.find((y) => y.edits).id).status === "approved");
  const failedChain = path.join(tmp, "failed-hierarchy.json");
  fs.writeFileSync(failedChain, JSON.stringify({ success: false, error: "timeout" }));
  const chainOut = path.join(tmp, "run-failed-hierarchy");
  run(["--input", folder, "--modules", modulesDir, "--layers", failedChain, "--out", chainOut, "--no-clio"]);
  check("command: a hierarchy answer that failed is listed under what was not checked, with clio's reason", () => /## Not checked[\s\S]*layers-not-read[^\n]*timeout/.test(fs.readFileSync(path.join(chainOut, "findings.md"), "utf8")));
  const none = run(["--input", path.join(tmp, "missing-folder"), "--out", path.join(tmp, "x"), "--no-clio"]);
  check("command: an input that cannot be read exits 1 and says why", () => none.status === 1 && /page-quality:/.test(none.stderr), () => none.stderr);
  const work = path.join(tmp, "cwd");
  fs.mkdirSync(work, { recursive: true });
  const inWork = (args) => spawnSync(process.execPath, [path.join(OPT, "page-quality.mjs"), ...args], { encoding: "utf8", cwd: work });
  const escaping = path.join(tmp, "page", "escaping");
  fs.mkdirSync(escaping, { recursive: true });
  fs.writeFileSync(path.join(escaping, "body.js"), BODY.replace('"UsrDemo_FormPage"', '"../../escape-probe"'));
  const escaped = inWork(["--input", escaping, "--no-clio"]);
  check("command: a schema name that is not an identifier names no run folder: exit 1 and nothing written",
    () => escaped.status === 1 && /not an identifier/.test(escaped.stderr) && !fs.existsSync(path.join(tmp, "escape-probe")) && !fs.existsSync(path.join(work, ".freedom-page-optimizer")), () => escaped);
  const badStamp = inWork(["--input", folder, "--no-clio", "--timestamp", "../x"]);
  check("command: a --timestamp not of the form YYYYMMDDTHHMMSSZ is refused", () => badStamp.status === 1 && /timestamp/.test(badStamp.stderr) && !fs.existsSync(path.join(work, ".freedom-page-optimizer")), () => badStamp);
  const stamped = inWork(["--input", folder, "--no-clio", "--timestamp", "20260101T000000Z"]);
  check("command: with no --out the run folder is .freedom-page-optimizer/<Schema>/<timestamp>",
    () => stamped.status !== 1 && fs.existsSync(path.join(work, ".freedom-page-optimizer", "UsrDemo_FormPage", "20260101T000000Z", "findings.json")), () => stamped);
  const both = run(["--input", folder, "--scope", tmp]);
  check("command: --input and --scope together are refused with the usage", () => both.status === 1 && /usage:/.test(both.stderr));
  check("command: an unknown argument is refused", () => run(["--input", folder, "--bogus"]).status === 1);

  const scope = path.join(tmp, "scope");
  const SHARED_HANDLER = "const a = request.$context.Name; const b = await sdk.Model.create('X'); if (a && b) { await request.$context.save(); } "
    + "for (const k of [1, 2, 3]) { await sdk.HandlerChainService.instance.process({ type: 'usr.Go' + k, $context: request.$context }); } await next?.handle(request);";
  for (const name of ["UsrOne_FormPage", "UsrTwo_FormPage"]) {
    fs.mkdirSync(path.join(scope, name), { recursive: true });
    fs.writeFileSync(path.join(scope, name, "body.js"), BODY.replaceAll("UsrDemo_FormPage", name).replace("await next?.handle(request);", SHARED_HANDLER));
  }
  fs.mkdirSync(path.join(scope, "UsrDemoHelpers"), { recursive: true });
  fs.writeFileSync(path.join(scope, "UsrDemoHelpers", "body.js"), HELPERS);
  const s = run(["--scope", scope, "--out", path.join(tmp, "scope-out"), "--no-clio"]);
  const summary = fs.existsSync(path.join(tmp, "scope-out", "scope.json")) ? JSON.parse(fs.readFileSync(path.join(tmp, "scope-out", "scope.json"), "utf8")) : null;
  check("command: --scope analyses each page folder and leaves the module folders out of the pages",
    () => summary?.pages.map((p) => p.schemaName).join() === "UsrOne_FormPage,UsrTwo_FormPage" && fs.existsSync(path.join(tmp, "scope-out", "UsrOne_FormPage", "findings.json")), () => ({ summary, stderr: s.stderr }));
  const mixed = path.join(tmp, "scope-mixed");
  const inMixed = (name, files) => {
    fs.mkdirSync(path.join(mixed, name), { recursive: true });
    for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(mixed, name, file), text);
  };
  const pageText = (name, edit = (t) => t) => edit(BODY.replaceAll("UsrDemo_FormPage", name));
  inMixed("UsrOne_FormPage", { "body.js": pageText("UsrOne_FormPage") });
  inMixed("UsrBroken_FormPage", { "body.js": pageText("UsrBroken_FormPage", (t) => t.replace("]/**SCHEMA_HANDLERS*/", "]")) });
  inMixed("UsrNoHandlers_FormPage", { "body.js": pageText("UsrNoHandlers_FormPage", (t) => t.replace(/\t\thandlers: [\s\S]*\/\*\*SCHEMA_HANDLERS\*\/,\n/, "")) });
  inMixed("UsrSaved_FormPage", { "bundle.json": JSON.stringify({ name: "UsrSaved_FormPage", handlers: "[]" }) });
  inMixed("UsrDemoHelpers", { "body.js": HELPERS });
  inMixed("UsrTemplate", { "body.js": 'define("UsrTemplate", /**SCHEMA_DEPS*/[]/**SCHEMA_DEPS*/, function/**SCHEMA_ARGS*/()/**SCHEMA_ARGS*/ { return {}; });' });
  const mixedRun = run(["--scope", mixed, "--out", path.join(tmp, "scope-mixed-out"), "--no-clio"]);
  const readMixed = (...names) => JSON.parse(fs.readFileSync(path.join(tmp, "scope-mixed-out", ...names), "utf8"));
  check("command: --scope analyses a page with no handlers, a page whose handlers marker is unpaired and a saved bundle, and still leaves the modules out",
    () => readMixed("scope.json").pages.map((x) => x.schemaName).join() === "UsrBroken_FormPage,UsrNoHandlers_FormPage,UsrOne_FormPage,UsrSaved_FormPage" && /4 page\(s\) analysed/.test(mixedRun.stdout), () => mixedRun);
  check("command: the unpaired marker of a page in a scope is a gap of that page, and the page is not read as a module",
    () => readMixed("UsrBroken_FormPage", "findings.json").gaps.some((g) => g.kind === "markers" && /SCHEMA_HANDLERS/.test(g.reason))
      && !readMixed("UsrOne_FormPage", "findings.json").artifacts.some((x) => x.name === "UsrBroken_FormPage"), () => readMixed("UsrBroken_FormPage", "findings.json").gaps);
  const badScope = path.join(tmp, "scope-escaping");
  for (const [dir, name] of [["UsrOne_FormPage", "UsrOne_FormPage"], ["UsrZed_FormPage", "../escape-scope"]]) {
    fs.mkdirSync(path.join(badScope, dir), { recursive: true });
    fs.writeFileSync(path.join(badScope, dir, "body.js"), BODY.replaceAll("UsrDemo_FormPage", name));
  }
  const badScoped = run(["--scope", badScope, "--out", path.join(tmp, "scope-escaping-out"), "--no-clio"]);
  check("command: --scope with a page whose schema name is not an identifier exits 1 and writes no page of the scope",
    () => badScoped.status === 1 && /not an identifier/.test(badScoped.stderr) && !fs.existsSync(path.join(tmp, "scope-escaping-out")) && !fs.existsSync(path.join(tmp, "escape-scope")), () => badScoped);
  const scoped = JSON.parse(fs.readFileSync(path.join(tmp, "scope-out", "UsrTwo_FormPage", "findings.json"), "utf8"));
  const first = JSON.parse(fs.readFileSync(path.join(tmp, "scope-out", "UsrOne_FormPage", "findings.json"), "utf8"));
  check("command: a handler of the second page copied from the first is found on the second page only",
    () => scoped.findings.some((f) => f.rule === "duplicate-handler-across-pages") && !first.findings.some((f) => f.rule === "duplicate-handler-across-pages"), () => [first.findings.map((f) => f.rule), scoped.findings.map((f) => f.rule)]);
}

// ---- golden ----

{
  const golden = path.join(HERE, "fixtures", "UsrDemo_FormPage.findings.json");
  const { doc } = analyseMod.analyse({ ...base }, { ...NO_CLIO, includeAgentCodes: true });
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  if (process.env.UPDATE_GOLDEN === "1") fs.writeFileSync(golden, text);
  check("golden: findings.json of the demo page is what is recorded", () => fs.existsSync(golden) && fs.readFileSync(golden, "utf8") === text, () => "run with UPDATE_GOLDEN=1 to record");
}

console.log(`\n=================\nPAGE-OPTIMIZER GOLDEN: ${counts.pass} passed, ${counts.fail} failed`);
process.exit(counts.fail ? 1 : 0);
