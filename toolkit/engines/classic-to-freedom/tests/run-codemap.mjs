// Offline unit tests for `engine/codemap.mjs` — the page code map a page writer reads before it writes, and the
// blocking `Page code` row of `--verify`. The handler bodies are built inline in the shape clio `get-page` returns in
// `bundle.handlers`; the findings are clio's page lint's (`clio lint-page`), fed in as the reports it gives, so the
// map, the row and the CLI are tested without a clio. Zero dependencies (node built-ins only).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { analyzePageCode, pageCodeFindings, renderCodeMap, findingCount, findingPhrases, codeMapRoot, runModuleFindings, readModuleDir, pageSentRequests }
  from "../engine/codemap.mjs";
import { QUALITY_RULES } from "../../_page-quality/engine/quality.mjs";
import { setClioLintRunner } from "../../_page-quality/engine/clio-lint.mjs";

const ofRule = (a, rule) => a.findings.filter((f) => f.rule === rule);
import { renderVerify, esc, requestsSentElsewhere as requestsSentElsewhereOf } from "../engine/designspec.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(here, "../engine/codemap.mjs");

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
  let c = cond, threw = null;
  if (typeof cond === "function") { try { c = cond(); } catch (e) { c = false; threw = e; } }
  if (c) { pass++; console.log("  ✅ " + name); return; }
  fail++; console.log("  ❌ " + name + (threw ? "  (threw: " + threw.message + ")" : ""));
  if (detail !== undefined) {
    let d; try { d = typeof detail === "function" ? detail() : detail; } catch (e) { d = "<detail threw: " + e.message + ">"; }
    console.log("      ↳ " + (typeof d === "string" ? d : JSON.stringify(d)));
  }
};

// One handler entry. `extraLines` pads the body so the map has a length to show.
const handler = (request, body, extraLines = 0) => `{
    request: "${request}",
    handler: async (request, next) => {
${body}
${Array.from({ length: extraLines }, (_, i) => `      const step${i} = ${i};`).join("\n")}
      return next?.handle(request);
    }
  }`;
const idOf = `      const idOf = (v) => (v && typeof v === "object" ? v.value : v);`;
const RELAY = `[
  ${handler("crt.HandleViewModelInitRequest", `${idOf}\n      await request.$context.executeRequest({ type: "usr.LoadSubscriptionState", $context: request.$context });`, 200)},
  ${handler("crt.SaveRecordRequest", idOf)},
  ${handler("usr.LoadSubscriptionState", `${idOf}\n      function readLookup(x) { return x; }`)},
  ${handler("usr.RefreshTotals", "      const total = 0;")}
]`;
const CLEAN = `[
  ${handler("crt.HandleViewModelInitRequest", `      await request.$context.executeRequest({ type: "usr.LoadSubscriptionState", $context: request.$context });`)},
  ${handler("usr.LoadSubscriptionState", idOf)},
  ${handler("usr.OpenHistory", "      const x = 1;")}
]`;
const VIEW_SENDS_OPEN_HISTORY = [{ type: "crt.Button", name: "HistoryButton", clicked: { request: "usr.OpenHistory" } }];

// clio's report on the relay page's body: the long handler, two copies of `idOf`, the request nothing sends and a
// finding no Page code rule holds.
const clioFinding = (rule, line, message, data = null, file = "page.js") => ({ file, rule, severity: "warning", section: file === "page.js" ? "handlers" : "module", line, column: 1, message, data });
const RELAY_REPORT = { skipped: [], findings: [
  clioFinding("function-too-long", 9, "Function is 205 lines long (limit 60); split it into named requests or module functions, one behavior each."),
  clioFinding("duplicate-function-in-page", 214, "`idOf` repeats `idOf` (line 10) — declared 3 times on the page; declare it once."),
  clioFinding("duplicate-function-in-page", 222, "`idOf` repeats `idOf` (line 10) — declared 3 times on the page; declare it once."),
  clioFinding("request-without-sender", 230, "`usr.RefreshTotals` is declared but nothing sends it.", { request: "usr.RefreshTotals" }),
  clioFinding("catch-log-only", 40, "This catch block only logs the error.")] };
// The run's lint of one page, the way `runQualityOf` holds it: clio's findings with their section and module.
const lintOf = (findings) => ({ findings: findings.map((f) => ({ ...f.data, rule: f.rule, section: f.file === "page.js" ? f.section : `module ${f.file.replace(/\.js$/, "")}`,
  line: f.line, text: f.message, ...(f.file !== "page.js" && { module: f.file.replace(/\.js$/, "") }) })) });

console.log("— the handler map");
const relay = analyzePageCode(RELAY);
check("lists every handler with its line count and helpers", () => relay.handlers.length === 4
  && relay.handlers[2].helpers.join(",") === "idOf,readLookup" && relay.handlers[0].lines > 200, () => relay.handlers);
check("the map holds no findings of its own: they are clio's", () => findingCount(relay) === 0);
check("an empty body has no handlers and no findings", () => { const a = analyzePageCode(""); return a.handlers.length === 0 && findingCount(a) === 0; });

console.log("— clio's Page code findings");
relay.findings = pageCodeFindings(lintOf(RELAY_REPORT.findings));
check("the Page code findings are clio's function-too-long, duplicate-function-in-page and request-without-sender — nothing else",
  () => findingCount(relay) === 4 && ofRule(relay, QUALITY_RULES.functionTooLong).length === 1 && ofRule(relay, QUALITY_RULES.duplicateInPage).length === 2
    && ofRule(relay, QUALITY_RULES.requestWithoutSender).length === 1 && !relay.findings.some((f) => f.rule === QUALITY_RULES.catchLogOnly),
  () => relay.findings);
check("each finding is named where it is: a section of the page's body by line, a module by name",
  () => relay.findings[0].where === "handlers line 9"
    && pageCodeFindings(lintOf([clioFinding("function-too-long", 12, "Function is 70 lines long (limit 60).", null, "UsrOrderModule.js")]))[0].where === "UsrOrderModule › line 12",
  () => relay.findings.map((f) => f.where));
check("a phrase names the place and the rule, and keeps clio's first sentence",
  () => findingPhrases(relay)[0] === "`handlers line 9` (function-too-long): Function is 205 lines long (limit 60)", () => findingPhrases(relay));
check("a request another built page sends is no finding",
  () => pageCodeFindings(lintOf(RELAY_REPORT.findings), new Set(["usr.RefreshTotals"])).every((f) => f.rule !== QUALITY_RULES.requestWithoutSender));
check("no lint of the page gives no findings", () => pageCodeFindings(undefined).length === 0);

console.log("— requests sent from another page");
{
  const declares = (request) => `[{ request: "${request}", handler: async (request, next) => { await save(); return next?.handle(request); } }]`;
  const sends = (request) => `[{ request: "usr.Open", handler: async (request, next) => { await request.$context.executeRequest({ type: "${request}" }); return next?.handle(request); } }]`;
  const payload = { pages: { a: { handlers: declares("usr.A"), viewConfig: [] }, b: { handlers: declares("usr.B"), viewConfig: [] },
    c: { handlers: `[${declares("usr.Both").slice(1, -1)}]`, viewConfig: [] }, d: { handlers: `[${declares("usr.Both").slice(1, -1)}]`, viewConfig: [] } } };
  const sentTo = (root, key, request) => requestsSentElsewhereOf(root, key).has(request);
  check("two pages that each DECLARE a request nobody sends do not send it to each other: a page's own declaration is not a send",
    () => !sentTo(payload, "c", "usr.Both") && !sentTo(payload, "d", "usr.Both") && !sentTo(payload, "a", "usr.A"));
  const withSender = { pages: { ...payload.pages, mini: { handlers: sends("usr.A"), viewConfig: [] } } };
  check("a request another page's handler sends is credited", () => sentTo(withSender, "a", "usr.A"));
  const sendsTemplate = sends("usr.A").replace('type: "usr.A"', "type: `usr.A`");
  const withTemplateSender = { pages: { ...payload.pages, mini: { handlers: sendsTemplate, viewConfig: [] } } };
  check("a request another page sends as a template literal with no substitutions (`` type: `usr.A` ``) is credited too",
    () => sendsTemplate.includes("`usr.A`") && pageSentRequests(sendsTemplate, []).has("usr.A") && sentTo(withTemplateSender, "a", "usr.A"),
    () => [...pageSentRequests(sendsTemplate, [])]);
  const sendsComputed = sends("usr.A").replace('type: "usr.A"', "type: `usr.${name}`");
  check("a template literal with a substitution names no request: it is not counted as a send",
    () => !pageSentRequests(sendsComputed, []).has("usr.A") && !pageSentRequests(sendsComputed, []).has("usr."), () => [...pageSentRequests(sendsComputed, [])]);
  // A relay: page `mini` handles `usr.A` itself and forwards the same request to another page's context.
  const relayBody = `[{ request: "usr.A", handler: async (request, next) => { if (request.type === "usr.A") { await request.$context.executeRequest({ type: "usr.A", $context: request.$context.parent }); } return next?.handle(request); } }]`;
  const withRelay = { pages: { ...payload.pages, mini: { handlers: relayBody, viewConfig: [] } } };
  check("a handler that forwards its OWN request name (`executeRequest({ type: \"usr.A\" })` inside the `usr.A` handler) sends it to the receiving page",
    () => pageSentRequests(relayBody, []).has("usr.A") && sentTo(withRelay, "a", "usr.A"), () => [...pageSentRequests(relayBody, [])]);
  const chainRelay = relayBody.replace("request.$context.executeRequest(", "sdk.HandlerChainService.instance.process(");
  check("a same-name relay through `HandlerChainService.instance.process({ type: \"usr.A\" })` is a send too",
    () => chainRelay !== relayBody && pageSentRequests(chainRelay, []).has("usr.A"), () => [...pageSentRequests(chainRelay, [])]);
  // A plain object with the same `type` dispatches nothing: only the argument of a request-dispatch call is a send.
  const plainObject = declares("usr.A").replace("await save();", "const logMetadata = { type: \"usr.A\" }; console.info(logMetadata); await save();");
  const withPlainObject = { pages: { ...payload.pages, a: { handlers: plainObject, viewConfig: [] }, e: { handlers: declares("usr.A"), viewConfig: [] } } };
  check("a plain object `{ type: \"usr.A\" }` inside the `usr.A` handler is not a send to the other page that declares `usr.A`",
    () => plainObject.includes("logMetadata") && !pageSentRequests(plainObject, []).has("usr.A") && !sentTo(withPlainObject, "e", "usr.A"),
    () => [...pageSentRequests(plainObject, [])]);
  check("the same handler's type check alone (`request.type === \"usr.A\"`) is still not a send",
    () => !pageSentRequests(relayBody.replace(/await request\.\$context\.executeRequest\([^)]*\); /, ""), []).has("usr.A"));
  check("a request another page's view sends is still credited",
    () => pageSentRequests("", [{ clicked: { request: "usr.B" } }]).has("usr.B") && !pageSentRequests(declares("usr.B"), []).has("usr.B"));
}

console.log("— input that cannot be read");
check("a body that does not parse gives an error, not a throw", () => /does not parse/.test(analyzePageCode("[ { request: ").error || ""));
check("a body that is not an array gives an error", () => /not an array/.test(analyzePageCode("{ a: 1 }").error || ""));
check("a handler body past the engine's walk budget is an error, never a half-analysed map",
  () => /too large or too deeply nested/.test(analyzePageCode(`[{ request: "usr.Deep", handler: () => { const deep = ${"[".repeat(500)}1${"]".repeat(500)}; } }]`).error || ""));
check("a computed `[request]` key is not read as the request", () => analyzePageCode(`[{ ["request"]: "usr.X", handler: () => {} }]`).handlers.every((h) => h.request !== "usr.X"));

console.log("— the map");
const map = renderCodeMap(relay, "PIS_FormPage");
check("the map names the page and the finding count", () => map.startsWith("# PIS_FormPage — code map") && map.includes("4 finding(s)"));
check("the map lists each finding by its place and rule", () => (map.match(/- `handlers line \d+` \(duplicate-function-in-page\): `idOf` repeats `idOf`/g) || []).length === 2
  && map.includes("`handlers line 9` (function-too-long)"), () => map);
check("the map lists every handler with its lines", () => /\| 1 \| `crt\.HandleViewModelInitRequest` \| \d+ \| `idOf` \|/.test(map), () => map);
const clean = analyzePageCode(CLEAN);
check("a clean map says the verify row will pass", () => renderCodeMap(clean, "P").includes("No findings"));
check("a map whose page clio did not lint says so in its headline, never 'No findings'", () => {
  const m = renderCodeMap({ ...clean, gap: "clio's page lint did not run" }, "P");
  return m.includes("**Not checked: clio's page lint did not run**") && !m.includes("No findings");
});
check("names from the page body are escaped in the map — a backtick or a pipe cannot break the table", () => {
  const odd = renderCodeMap({ handlers: [{ request: "usr.A|B`C", lines: 3, helpers: [] }], findings: [] }, "P", esc);
  return odd.includes(String.raw`usr.A\|BˋC`) && !odd.includes("A|B");
}, () => renderCodeMap({ handlers: [{ request: "usr.A|B`C", lines: 3, helpers: [] }], findings: [] }, "P", esc));

console.log("— input shapes");
check("a saved get-page response is its bundle", () => codeMapRoot(JSON.stringify({ bundle: { handlers: CLEAN } })).handlers === CLEAN);
check("a built.json is read as it is, pages and all", () => codeMapRoot(JSON.stringify({ pages: { a: { handlers: CLEAN } } })).pages.a.handlers === CLEAN);
check("a file that is not JSON is the handler source itself", () => codeMapRoot(CLEAN).handlers === CLEAN);

console.log("— the `Page code` row of --verify");
{
  const res = { changeSet: { viewConfigDiff: [{ name: "Notes", values: { control: "$Notes", type: "crt.Input" } }], images: [], standardFeatures: [], details: [], cardActions: [] }, signals: {} };
  const QG = {
    evidence: { "main#quality-gates": { referencePage: "an existing Freedom page reviewed for parity", components: ["crt.Input"] } },
    judge: { "main#quality-gates": { convincing: true, why: "the skill ran on every built page and its findings were fixed" } },
  };
  // The page's body is a tag the runner answers with clio's report for it.
  const reports = new Map([["relay-body", RELAY_REPORT], ["clean-body", { findings: [], skipped: [] }]]);
  const previousRunner = setClioLintRunner((job) => ({ status: "ok", report: reports.get(job.page.text) || { findings: [], skipped: [] } }));
  // The view carries the plan's one field, plus whatever sends a request; the table renders backticks as ˋ.
  const built = (handlers, body, extra = []) => ({ viewConfig: [{ name: "Notes", type: "crt.Input", control: "$Notes" }, ...extra], handlers, ...(body ? { body } : {}), ...QG });
  const line = (v) => (v.markdown.split("\n").find((l) => l.includes("| Page code — ")) || "").replaceAll("ˋ", "`");
  const open = renderVerify(res, {}, built(RELAY, "relay-body"));
  check("clio's findings on the relay body open the row with every finding named, and the run is not complete", () => /⚠ verify/.test(line(open))
    && (line(open).match(/\(duplicate-function-in-page\)/g) || []).length === 2 && line(open).includes("`usr.RefreshTotals` is declared but nothing sends it")
    && line(open).includes("(function-too-long): Function is 205 lines long") && !line(open).includes("catch-log-only") && open.complete === false, () => line(open));
  const fixed = renderVerify(res, {}, built(CLEAN, "clean-body", VIEW_SENDS_OPEN_HISTORY));
  check("a body clio finds clean closes the row and the run completes", () => /✅ Done/.test(line(fixed)) && fixed.complete === true,
    () => ({ row: line(fixed), complete: fixed.complete, unverified: fixed.unverified, missing: fixed.missing }));
  const decided = renderVerify(res, { deliverableStatus: { "main#page-code": { status: "wont-do", decision: "D5" } } }, built(RELAY, "relay-body"));
  const stillOpen = (v) => v.rows.filter((r) => r.outcome === "unverified" || r.outcome === "missing").map((r) => r.deliverable);
  check("a D<N> decision closes the row on the same relay body; only the Code quality row of clio's other finding stays open",
    () => /Won't do — D5/.test(line(decided)) && stillOpen(decided).length === 1 && /\[code-quality\] catch-log-only/.test(stillOpen(decided)[0]),
    () => ({ row: line(decided), open: stillOpen(decided) }));
  const broken = renderVerify(res, {}, built("[ { request: ", "clean-body"));
  check("handlers that do not parse hold the row with the reason", () => /⚠ verify/.test(line(broken)) && /does not parse/.test(line(broken)), () => line(broken));
  const noBody = renderVerify(res, {}, built(CLEAN, null, VIEW_SENDS_OPEN_HISTORY));
  check("handlers without the page's body leave the row a hand check naming the file to copy — never a ✅",
    () => /☐ confirm on-stand/.test(line(noBody)) && /reads\/pages\//.test(line(noBody)), () => line(noBody));
  const mini = `[{ request: "crt.HandleViewModelInitRequest", handler: async (request, next) => { await request.$context.executeRequest({ type: "usr.RefreshTotals" }); return next?.handle(request); } }]`;
  const twoPages = renderVerify(res, {}, { pages: { main: built(RELAY, "relay-body"), mini: { handlers: mini, viewConfig: [], body: "clean-body" } }, ...QG });
  check("a request clio finds unsent here but another built page (its mini page) sends is not reported",
    () => /⚠ verify/.test(line(twoPages)) && !line(twoPages).includes("usr.RefreshTotals") && line(twoPages).includes("`idOf`"), () => line(twoPages));
  const notBuilt = renderVerify(res, {}, { pages: { main: false }, ...QG });
  check("a page reported NOT BUILT leaves the row to confirm — it has no code to check", () => /☐ confirm on-stand/.test(line(notBuilt))
    && /NOT BUILT/.test(line(notBuilt)), () => line(notBuilt));
  const absent = renderVerify(res, {}, { pages: { other: { handlers: CLEAN, viewConfig: [] } }, ...QG });
  check("a payload with no entry for the page says the page was not read, never that its code is clean", () => !/✅ Done/.test(line(absent))
    && /handler code/.test(line(absent)), () => line(absent));
  const none = renderVerify(res, {}, { ops: [{ name: "Notes", type: "crt.Input" }], ...QG });
  check("no handler source and no body in the payload leaves the row to confirm, never a failure", () => /☐ confirm on-stand/.test(line(none)) && none.complete === true,
    () => ({ row: line(none), complete: none.complete }));
  setClioLintRunner(previousRunner);
}

console.log("— CLI");
// The CLI runs in its own process with a PATH that holds no clio, so its answer never depends on the machine's clio.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codemap-"));
const noClio = fs.mkdtempSync(path.join(os.tmpdir(), "codemap-no-clio-"));
const write = (name, body) => { const f = path.join(dir, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); return f; };
const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, PATH: noClio, Path: noClio } });
const r1 = run(write("relay.json", JSON.stringify({ bundle: { handlers: RELAY, viewConfig: [] } })), "--page", "PIS_FormPage");
check("with no body.js beside the response the map is printed, says clio's page lint did not run and why, and exits 2",
  () => r1.status === 2 && r1.stdout.includes("crt.HandleViewModelInitRequest") && /no `body\.js` beside the input/.test(r1.stdout),
  () => ({ status: r1.status, out: r1.stdout, err: r1.stderr }));
write(path.join("UsrClean_FormPage", "body.js"), "define(\"UsrClean_FormPage\", [], function() { return {}; });");
const r2 = run(write(path.join("UsrClean_FormPage", "response.json"), JSON.stringify({ page: { schemaName: "UsrClean_FormPage" }, bundle: { handlers: CLEAN, viewConfig: VIEW_SENDS_OPEN_HISTORY } })));
check("with the body.js beside it and no clio on PATH the map says to update clio and exits 2 — never a clean exit",
  () => r2.status === 2 && /dotnet tool update clio -g/.test(r2.stdout), () => ({ status: r2.status, out: r2.stdout, err: r2.stderr }));
// The CLI with a stand-in clio: a copy of node under clio's name, which runs the `lint-page` script in its working
// folder; `findings` is the JS source of the findings that script answers for the page file it is given. A copy, not a
// link: Windows cannot delete a link to the node binary that is running this test.
function runWithFakeClio(findings, ...args) {
  const fakeDir = fs.mkdtempSync(path.join(os.tmpdir(), "codemap-fake-clio-"));
  const fake = path.join(fakeDir, process.platform === "win32" ? "clio.exe" : "clio");
  fs.copyFileSync(process.execPath, fake);
  fs.chmodSync(fake, 0o700);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "codemap-fake-work-"));
  try {
    fs.writeFileSync(path.join(work, "lint-page"), "const a = process.argv; const page = a[a.indexOf('--page') + 1];\n"
      + `process.stdout.write(JSON.stringify({ findings: ${findings}, skipped: [] }));\n`);
    const withFake = `${fakeDir}${path.delimiter}${noClio}`;
    return spawnSync(process.execPath, [CLI, ...args], { cwd: work, encoding: "utf8", env: { ...process.env, PATH: withFake, Path: withFake } });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
    fs.rmSync(fakeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
const headOf = (out) => out.split("## Handlers")[0];

// On Windows the first clio on PATH may be a batch file that hands its arguments on. The folder it lies in and the
// temporary folder the page is written to hold the characters cmd.exe reads as its own.
if (process.platform === "win32") {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "codemap-batch-clio-"));
  const folder = (name) => { const d = path.join(base, name); fs.mkdirSync(d); return d; };
  const cmdDir = folder("clio & co (1)");
  const temp = folder("temp & 100% ^!");
  fs.writeFileSync(path.join(cmdDir, "answer.mjs"), "import fs from 'node:fs';\nconst a = process.argv; const page = a[a.indexOf('--page') + 1];\n"
    + "if (a[2] !== 'lint-page' || !fs.existsSync(page)) { console.error('not called as lint-page over a page file: ' + JSON.stringify(a.slice(2))); process.exit(3); }\n"
    + "process.stdout.write(JSON.stringify({ findings: [{ file: page, rule: 'syntax-error', line: 7, column: 1, message: 'Read by the batch file' }], skipped: [] }));\n");
  fs.writeFileSync(path.join(cmdDir, "clio.cmd"), `@echo off\r\nsetlocal EnableExtensions DisableDelayedExpansion\r\n"${process.execPath}" "%~dp0answer.mjs" %*\r\n`);
  try {
    const response = write(path.join("UsrBatch_FormPage", "response.json"), JSON.stringify({ page: { schemaName: "UsrBatch_FormPage" }, bundle: { handlers: CLEAN, viewConfig: VIEW_SENDS_OPEN_HISTORY } }));
    write(path.join("UsrBatch_FormPage", "body.js"), "define(\"UsrBatch_FormPage\", [], function() { return {}; });");
    const withCmd = `${cmdDir}${path.delimiter}${noClio}`;
    const r = spawnSync(process.execPath, [CLI, response], { encoding: "utf8", env: { ...process.env, PATH: withCmd, Path: withCmd, TEMP: temp, TMP: temp } });
    check("a clio that is a batch file is started and its report is read",
      () => r.status === 2 && /line 7: Read by the batch file/.test(r.stdout), () => ({ status: r.status, out: headOf(r.stdout), err: r.stderr }));
  } finally {
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
} else {
  console.log("  – skipped off Windows: a clio that is a batch file");
}

// A clio that cannot parse the body exits 0 and reports `syntax-error`.
{
  write(path.join("UsrBadBody_FormPage", "body.js"), "define(\"UsrBadBody_FormPage\", [], function() {\n  retur { ;\n});");
  const response = write(path.join("UsrBadBody_FormPage", "response.json"), JSON.stringify({ page: { schemaName: "UsrBadBody_FormPage" }, bundle: { handlers: CLEAN, viewConfig: VIEW_SENDS_OPEN_HISTORY } }));
  const r = runWithFakeClio("[{ file: page, rule: 'syntax-error', severity: 'error', section: null, line: 2, column: 5, message: 'Unexpected token (2:5)', data: null }]", response);
  check("a body clio cannot parse beside a bundle that parses: the headline says the code was not checked, names the line, and the exit is 2",
    () => r.status === 2 && /^\*\*Not checked: clio's page lint could not parse the page's `body\.js` \(line 2: Unexpected token/m.test(r.stdout) && !/No findings/.test(headOf(r.stdout)),
    () => ({ status: r.status, out: r.stdout, err: r.stderr }));
}

// A clean clio report on a page whose imported module was not linted is no pass: the map holds as the `Page code` row
// of `--verify` does, whether the module's source is missing or does not parse.
{
  const body = "define(\"UsrImports_FormPage\", [\"UsrImported\"], function(imported) {\n  return {};\n});";
  write(path.join("UsrImports_FormPage", "body.js"), body);
  const response = write(path.join("UsrImports_FormPage", "response.json"), JSON.stringify({ page: { schemaName: "UsrImports_FormPage" },
    bundle: { handlers: CLEAN, viewConfig: VIEW_SENDS_OPEN_HISTORY, deps: "[\"UsrImported\"]" } }));
  const missing = runWithFakeClio("[]", response);
  check("an imported module whose source was not passed: the headline says the code was not checked, names the module and `--modules`, and the exit is 2",
    () => missing.status === 2 && /^\*\*Not checked: imports `UsrImported`, whose source was not passed/m.test(missing.stdout)
      && /--modules/.test(headOf(missing.stdout)) && !/No findings/.test(headOf(missing.stdout)),
    () => ({ status: missing.status, out: missing.stdout, err: missing.stderr }));
  const mods = path.join(dir, "imports-modules");
  fs.mkdirSync(mods, { recursive: true });
  fs.writeFileSync(path.join(mods, "UsrImported.js"), "define(\"UsrImported\", [], function() { return { ; });");
  const unparsed = runWithFakeClio("[]", response, "--modules", mods);
  check("an imported module that does not parse: the headline says the code was not checked, names the module, and the exit is 2",
    () => unparsed.status === 2 && /^\*\*Not checked: `UsrImported` does not parse/m.test(unparsed.stdout) && !/No findings/.test(headOf(unparsed.stdout)),
    () => ({ status: unparsed.status, out: unparsed.stdout, err: unparsed.stderr }));
  fs.writeFileSync(path.join(mods, "UsrImported.js"), "define(\"UsrImported\", [], function() { return {}; });");
  const whole = runWithFakeClio("[]", response, "--modules", mods);
  check("the same page with its module passed and parsing: no gap, and the page's own headline says No findings",
    () => !/Not checked/.test(whole.stdout) && /^\*\*No findings\*\*/m.test(whole.stdout), () => ({ status: whole.status, out: whole.stdout, err: whole.stderr }));
}
const r3 = run(write("broken.js", "[ { request: "));
check("an unparsable body exits 1 with the reason", () => r3.status === 1 && /does not parse/.test(r3.stderr), () => ({ status: r3.status, err: r3.stderr }));
const r4 = run();
check("no file exits 1 with the usage", () => r4.status === 1 && /usage/.test(r4.stderr));
const built = write("built.json", JSON.stringify({ pages: { main: { handlers: CLEAN, viewConfig: VIEW_SENDS_OPEN_HISTORY }, child: { handlers: RELAY } } }));
const r5 = run(built, "--page", "child");
check("a built.json is read per page, the way --verify reads it", () => r5.status === 2 && /\| 4 \| `usr\.RefreshTotals`/.test(r5.stdout), () => ({ status: r5.status, err: r5.stderr }));
const r6 = run(built, "--page");
check("`--page` without a key exits 1 instead of silently reading another page", () => r6.status === 1 && /needs a page key/.test(r6.stderr));
const r7 = run(built, "--page", "nope");
check("a page the file does not hold exits 1 naming it", () => r7.status === 1 && /`nope`/.test(r7.stderr), () => r7.stderr);

// THE RUN'S MODULES in the map. A benchmark run left two pages with no module of their own and a status id in two
// modules although the page map of every page was clean; the map now shows what the module checks find, and says
// when it could not look.
{
  const mdir = path.join(dir, "modules");
  fs.mkdirSync(path.join(mdir, "UsrShared"), { recursive: true });
  const GUID = "3a8b2f10-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
  fs.writeFileSync(path.join(mdir, "UsrA_FormPageModule.js"), `define("UsrA_FormPageModule", [], function() { const S = "${GUID}"; function init(c) { return S && c; } function spare() { return 1; } return { init, spare }; });`);
  fs.writeFileSync(path.join(mdir, "UsrShared", "body.js"), `define("UsrShared", [], function() { const CLOSED = "${GUID}"; return { CLOSED }; });`);
  fs.writeFileSync(path.join(mdir, "UsrA_ListPage.js"), "define(\"UsrA_ListPage\", [], function() { return { handlers: /**SCHEMA_HANDLERS*/[]/**SCHEMA_HANDLERS*/ }; });");
  const mods = readModuleDir(mdir);
  check("readModuleDir: reads `<Module>.js` and `<Module>/body.js` (the .clio-pages layout) and leaves page bodies out",
    () => Object.keys(mods).sort((a, b) => a.localeCompare(b)).join() === "UsrA_FormPageModule,UsrShared", () => Object.keys(mods));
  const notePage = { schemaName: "UsrA_NotePage", deps: "[\"UsrShared\"]", handlers: "[{ request: \"crt.HandleViewModelInitRequest\", handler: async (request, next) => { await shared.go(request.$context); return next?.handle(request); } }]" };
  check("codeMapRoot: a saved get-page response keeps the page's schema name beside the bundle — the own-module check needs it",
    () => codeMapRoot(JSON.stringify({ page: { schemaName: "UsrA_NotePage" }, bundle: { handlers: "[]" } })).schemaName === "UsrA_NotePage");
  const single = runModuleFindings(notePage, "main", mods);
  check("one page: the map reports the page's missing own module and the id in two modules, and leaves unused exports to the whole run",
    () => single.findings.some((f) => f.rule === QUALITY_RULES.pageWithoutModule) && single.findings.some((f) => f.rule === QUALITY_RULES.sharedValueInTwoModules)
      && !single.findings.some((f) => f.rule === QUALITY_RULES.unusedModuleExport) && single.wholeRun === false,
    () => single);
  const whole = runModuleFindings({ pages: { main: { schemaName: "UsrA_FormPage", deps: "[\"UsrA_FormPageModule\"]", handlers: "[{ request: \"crt.HandleViewModelInitRequest\", handler: async (request, next) => { await formPage.init(request.$context); return next?.handle(request); } }]" } } }, "main", mods);
  check("whole run (built.json): an export nobody uses is reported in a run page's own module, never in a shared module pages outside the run may import",
    () => whole.findings.filter((f) => f.rule === QUALITY_RULES.unusedModuleExport).map((f) => /spare|CLOSED/.exec(f.text)?.[0]).join() === "spare",
    () => whole.findings);
  // One page in hand: two modules the page neither owns nor imports are not the builder's to fix.
  fs.writeFileSync(path.join(mdir, "UsrOtherA.js"), `define("UsrOtherA", [], function() { const X = "7b1c2d3e-4f50-4a61-8b72-9c8d7e6f5a4b"; return { X }; });`);
  fs.writeFileSync(path.join(mdir, "UsrOtherB.js"), `define("UsrOtherB", [], function() { const Y = "7b1c2d3e-4f50-4a61-8b72-9c8d7e6f5a4b"; return { Y }; });`);
  const scoped = runModuleFindings(notePage, "main", readModuleDir(mdir));
  check("one page: a duplicate between two modules the page does not reach is left out of its map",
    () => !scoped.findings.some((f) => /UsrOther/.test(f.text)) && scoped.findings.some((f) => f.rule === QUALITY_RULES.sharedValueInTwoModules),
    () => scoped.findings);
  check("one page with no findings does not claim every export is used — it did not look",
    () => !/every export is used/.test(renderCodeMap(analyzePageCode(notePage.handlers), "main", esc, { modules: 1, findings: [], wholeRun: false }))
      && /every export is used/.test(renderCodeMap(analyzePageCode(notePage.handlers), "main", esc, { modules: 1, findings: [], wholeRun: true })));
  const noMods = renderCodeMap(analyzePageCode(notePage.handlers), "main", esc, null);
  check("without module bodies the map says the modules were NOT checked, never 'no findings'",
    () => /## The run's modules/.test(noMods) && /Not checked/.test(noMods), () => noMods);
  const pageFile = path.join(dir, "note.json");
  fs.writeFileSync(pageFile, JSON.stringify({ page: { schemaName: "UsrA_NotePage" }, bundle: notePage }));
  const rm = run(pageFile, "--modules", mdir);
  check("CLI `--modules <dir>`: the module findings are printed and make the exit 2",
    () => rm.status === 2 && /page-without-module/.test(rm.stdout) && /shared-value-in-two-modules/.test(rm.stdout), () => rm.stdout + rm.stderr);
  check("CLI `--modules` without a folder exits 1 and says what it needs",
    () => { const r = run(pageFile, "--modules"); return r.status === 1 && /--modules/.test(r.stderr); });

  // One page in hand, an imported module that does not parse: the map names it unreadable and exits 2.
  const bdir = path.join(dir, "broken-modules");
  fs.mkdirSync(bdir, { recursive: true });
  fs.writeFileSync(path.join(bdir, "UsrA_NotePageModule.js"), "define(\"UsrA_NotePageModule\", [\"UsrBroken\"], function(broken) { function init(c) { return c; } return { init }; });");
  fs.writeFileSync(path.join(bdir, "UsrBroken.js"), "define(\"UsrBroken\", [], function() { return { ; });");
  const brokenPage = { ...notePage, deps: "[\"UsrA_NotePageModule\"]", handlers: notePage.handlers.replace("shared.go", "notePage.init"), args: "(notePage)" };
  const broken = runModuleFindings(brokenPage, "main", readModuleDir(bdir));
  check("one page: an imported module that does not parse is reported unreadable, not a crash",
    () => broken.findings.some((f) => f.rule === "unreadable" && /UsrBroken/.test(f.text)), () => broken.findings);
  const brokenFile = path.join(dir, "broken.json");
  fs.writeFileSync(brokenFile, JSON.stringify({ page: { schemaName: "UsrA_NotePage" }, bundle: brokenPage }));
  const rb = run(brokenFile, "--modules", bdir);
  check("CLI `--modules`, one page: an unparseable imported module is printed as unreadable and makes the exit 2",
    () => rb.status === 2 && /UsrBroken/.test(rb.stdout) && !/TypeError/.test(rb.stderr), () => ({ status: rb.status, out: rb.stdout, err: rb.stderr }));
}
// NEAR-COPIES IN THE MAP. A page's map flags its module's code that is the shared module's code with a value made a
// parameter, and a constant its module declares again although the shared module declares it.
{
  const v3dir = path.join(here, "fixtures", "module-lint-v3");
  const returnPage = { schemaName: "UsrDemoV3App_DemoReturnNoteFormPage", args: "(sdk, returnNote)",
    deps: "[\"@creatio-devkit/common\", \"UsrDemoV3App_DemoReturnNoteFormPageModule\"]",
    handlers: "[{ request: \"crt.HandleViewModelInitRequest\", handler: async (request, next) => { await returnNote.init(request); return next?.handle(request); } }]" };
  const near = runModuleFindings(returnPage, "main", readModuleDir(v3dir));
  check("one page: the map flags its module's function that is the shared module's with a value made a parameter",
    () => near.findings.some((f) => f.rule === QUALITY_RULES.duplicateAcrossModules && /`sendDataServiceQuery`.*is `selectQuery`/.test(f.text)),
    () => near.findings);
  check("one page: the map flags a constant its module declares again although the shared module declares it",
    () => near.findings.some((f) => f.rule === QUALITY_RULES.sharedValueInTwoModules && /`DATA_VALUE_TYPE_GUID = 0`/.test(f.text)),
    () => near.findings);
  const pageFile = path.join(dir, "return-note.json");
  fs.writeFileSync(pageFile, JSON.stringify({ page: { schemaName: returnPage.schemaName }, bundle: returnPage }));
  const r = run(pageFile, "--modules", v3dir);
  check("CLI `--modules`, one page: a near-copy makes the exit 2",
    () => r.status === 2 && /sendDataServiceQuery/.test(r.stdout), () => ({ status: r.status, err: r.stderr }));
}
fs.rmSync(dir, { recursive: true, force: true });

console.log(`\n=================\nCODE-MAP GOLDEN: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
