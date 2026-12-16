// CLIO'S PAGE LINT, read by `--verify`. clio owns the rules every Freedom page's code is held to (`clio lint-page`:
// the same linter as `validate-page` and the save-time warnings) and reports what it finds with a stable rule id and
// the facts behind it (`data`). The toolkit decides what a finding does to the run: this file's policy table says, per
// rule id, whether a finding blocks the page, is only noted, or is a check to make by hand. A rule id the table does
// not know is shown as a noted finding, never dropped.
//
// Input: each built page's own body (`body.js`, which the read-back files as `reads/pages/<Schema>.js`) and the source
// of every client module it imports, directly or through another module (`reads/modules/<Module>.js`). One clio
// process per page; the result is kept per `--built` root, so every verify row of a page reads the same run.
//
// A clio that is not on PATH, or one older than `lint-page`, gives no findings at all: the page's clio rows then block
// with the command that updates clio. A page whose body was not filed is not linted: its rows say so, never pass.
//
// The C# source-code schemas the run created go through the same verb (`clio lint-page --schema`): clio reports the
// rules every saved schema is held to (`CLIO_SCHEMA_RULES`), and `csharp.mjs` decides what each finding does to the
// run. A clio whose `lint-page` has no `--schema` holds those rows with the same update command.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { findOnPath, firstErrorLine } from "./diagnostics.mjs";
import { parseDefineModule } from "./engine.mjs";
import { bundleDeps, importedModulesOf, moduleSection } from "./conventions.mjs";

// The rules clio reports, by the id it gives them.
export const CLIO_RULES = Object.freeze({
  functionTooLong: "function-too-long",
  nestedFunctions: "handler-too-many-nested-functions",
  duplicateInPage: "duplicate-function-in-page",
  catchLogOnly: "catch-log-only",
  catchDiscardsError: "catch-discards-error",
  numericComparisonType: "numeric-comparison-type",
  sequentialAwaits: "sequential-independent-awaits",
  guidLiteral: "guid-literal-data-reference",
  requestWithoutSender: "request-without-sender",
  handlerWithoutNext: "handler-without-next",
  pagedReadLoop: "paged-read-loop",
  uncheckedWriteResult: "unchecked-write-result",
  rightsReadNotBatched: "rights-read-not-batched",
  designerReadonlyBinding: "designer-readonly-binding",
  widgetFilterPinnedRecord: "widget-filter-pinned-record",
  generatedIdNotUnique: "generated-id-not-unique",
  classicApiInFreedomCode: "classic-api-in-freedom-code",
  fixedWaitBeforeRead: "fixed-wait-before-read",
  fieldChangeSavesRecord: "field-change-saves-record",
  undocumentedPlatformApi: "undocumented-platform-api",
  repeatedBlockInModule: "repeated-block-in-module",
});
const KNOWN = new Set(Object.values(CLIO_RULES));
// The row a clio rule id the policy table does not know is shown on.
export const UNKNOWN_CLIO_RULE = "clio-rule-not-in-policy";
// A file clio could not parse: the rest of its rules did not run on it.
export const CLIO_SYNTAX_ERROR = "syntax-error";

// The C# source-schema rules clio reports, by the id it gives them.
export const CLIO_SCHEMA_RULES = Object.freeze({
  schemaPrefix: "csharp-schema-prefix",
  netFrameworkApi: "csharp-netframework-api",
  inProcessCounter: "csharp-in-process-counter",
});

// The first clio release with `lint-page`, and the command that brings clio to it or later. An older clio is told
// apart at run time by its answer to the verb, not by its version number. `lint-page --schema` ships in the first
// release after it, and a clio without it is told apart by its answer to the option.
const CLIO_LINT_PAGE_RELEASE = [8, 1, 0, 167].join(".");
const CLIO_UPDATE_COMMAND = "dotnet tool update clio -g";

// What a finding of each rule does to the run. A rule not listed blocks. `advisory(f, ctx)` says when a finding is
// only noted; `ctx` carries the record ids the project's constants modules hold (`constantsGuids`, lower case). A
// request clio finds unsent that another built page sends is settled by the Page code row (`pageCodeFindings`).
const CONFIG_SECTION = /^(viewConfig|viewModelConfig|modelConfig)/;
const POLICY = Object.freeze({
  // The Designer replaces a binding when its Read-only setting is edited: a check by hand, never a defect as built.
  [CLIO_RULES.designerReadonlyBinding]: { advisory: () => true },
  // A record id blocks only where page or module logic uses one a constants module holds; the configuration's ids
  // (lookup values the Designer wrote) and any other id are noted.
  [CLIO_RULES.guidLiteral]: {
    advisory: (f, ctx) => CONFIG_SECTION.test(f.section || "") || !ctx.constantsGuids.has(String(f.recordId || "").toLowerCase()),
  },
  // Ids typed in sequence are unique; only a repeated id breaks the page.
  [CLIO_RULES.generatedIdNotUnique]: { advisory: (f) => f.typedInSequence === true },
});

// ---- running clio ----

// One `clio lint-page` over files written to a temporary folder: each of `files` (`{ flag, name, text }`) is written
// as `name` and passed after its flag, then `extra`. Returns `{ status: "ok", report }`, or
// `{ status: "missing" | "no-lint-page" | "no-schema-lint" | "failed", detail }`.
function runClioOn(files, extra) {
  const exe = findOnPath("clio");
  if (!exe) return { status: "missing", detail: "clio is not on PATH" };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clio-lint-"));
  try {
    const args = ["lint-page"];
    for (const f of files) {
      const file = path.join(dir, f.name);
      fs.writeFileSync(file, f.text, "utf8");
      args.push(f.flag, file);
    }
    const r = spawnSync(exe, [...args, ...extra], { encoding: "utf8", timeout: 120000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    return readRunOutput(r);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// The default page runner. `job` is `{ page: { name, text }, modules: [{ name, text }], listPage, entity }`.
export function runClioLintPage(job) {
  const files = [{ flag: "--page", name: fileNameOf(job.page.name), text: job.page.text },
    ...job.modules.map((m) => ({ flag: "--module", name: fileNameOf(m.name), text: m.text }))];
  return runClioOn(files, [...(job.listPage ? ["--list-page"] : []), ...(job.entity ? ["--entity", job.entity] : [])]);
}

// The default schema runner. `job` is `{ schemas: [{ name, text }], prefix }`; clio names a schema after its file, so
// each is written as `<name>.cs`. No prefix: clio skips its prefix rule.
export function runClioLintSchemas(job) {
  const files = job.schemas.map((s) => ({ flag: "--schema", name: schemaFileNameOf(s.name), text: s.text }));
  return runClioOn(files, job.prefix ? ["--prefix", job.prefix] : []);
}

const fileNameOf = (name) => `${String(name).replaceAll(/[^\w.-]/g, "_")}.js`;
const schemaFileNameOf = (name) => `${String(name).replaceAll(/[^\w]/g, "_")}.cs`;

// What one clio process answered: its report, or why there is none. A clio older than `lint-page` names the verb as
// unknown, and one older than `lint-page --schema` the option.
export function readRunOutput(r) {
  if (r.error) return { status: "failed", noAnswer: true, detail: r.error.code === "ETIMEDOUT" ? "clio gave no answer in 120 s" : r.error.message };
  const out = `${r.stdout || ""}`;
  const all = `${out}${r.stderr || ""}`;
  if (/Verb 'lint-page' is not recognized/i.test(all)) return { status: "no-lint-page", detail: "this clio has no `lint-page`" };
  if (/Option 'schema' is unknown/i.test(all)) return { status: "no-schema-lint", detail: "this clio's `lint-page` has no `--schema`" };
  if (r.status !== 0) return { status: "failed", detail: `clio exited with ${r.status}: ${firstErrorLine(all)}` };
  const start = out.indexOf("{");
  try {
    const report = JSON.parse(out.slice(start));
    if (!Array.isArray(report?.findings)) throw new Error("no `findings` list");
    return { status: "ok", report };
  } catch (e) {
    return { status: "failed", detail: `clio's output is not a lint-page report (${e.message})` };
  }
}

let runner = runClioLintPage;
// Swaps the runner (the goldens feed recorded `lint-page` reports through one). Returns the previous runner.
export function setClioLintRunner(fn) {
  const previous = runner;
  runner = fn || runClioLintPage;
  return previous;
}

let schemaRunner = runClioLintSchemas;
// Swaps the schema runner, as `setClioLintRunner` does the page runner. Returns the previous one.
export function setClioSchemaLintRunner(fn) {
  const previous = schemaRunner;
  schemaRunner = fn || runClioLintSchemas;
  return previous;
}

// ---- C# schemas ----

// The C# schemas `schemas` (`{ name: source }`) linted by one clio, as `{ status: "ok", bySchema: Map<name, findings> }`
// or the runner's failure. A finding is `{ rule, schema, section, line, text, clio: true }` with the facts of its
// `data` beside them (`advisory` for a counter clio is not sure of).
export function lintSchemasWithClio(schemas, prefix) {
  const names = Object.keys(schemas);
  const res = schemaRunner({ schemas: names.map((name) => ({ name, text: schemas[name] })), prefix: prefix || null });
  if (res.status !== "ok") return res;
  const byFile = new Map(names.map((name) => [schemaFileNameOf(name), name]));
  const bySchema = new Map(names.map((name) => [name, []]));
  for (const f of res.report.findings) {
    const name = byFile.get(path.basename(String(f.file || "").replaceAll("\\", "/")));
    if (!name) continue;
    const data = f.data && typeof f.data === "object" ? f.data : {};
    bySchema.get(name).push({ ...data, rule: String(f.rule || UNKNOWN_CLIO_RULE), schema: name, section: `schema ${name}`,
      line: Number.isInteger(f.line) ? f.line : 0, text: String(f.message || ""), clio: true });
  }
  return { status: "ok", bySchema };
}

// What the C# rules' rows say when clio gave no findings to read.
export function clioSchemaGapOf(result) {
  if (["missing", "no-lint-page", "no-schema-lint"].includes(result.status)) {
    return { kind: "update", text: `${result.detail}: clio's C# schema lint (\`clio lint-page --schema\`) did not run — update clio to a release newer than ${CLIO_LINT_PAGE_RELEASE} (\`${CLIO_UPDATE_COMMAND}\`) and re-run` };
  }
  return { kind: "failed", text: `clio's C# schema lint did not run: ${result.detail}` };
}

// ---- one run ----

const RUN_CACHE = new WeakMap();
const LIST_PAGE = "list";
const NOTHING_EXTERNAL = new Set();

// Every built page of a `--built` root linted once, as `Map<pageKey, result>`. A result is
// `{ status: "ok", findings, skipped }`, `{ status: "unread" }` when the page's body was not filed, or the runner's
// failure (`missing`, `no-lint-page`, `failed`, with its `detail`). A page with no code at all is not in the map.
export function clioRunOf(root) {
  if (!root || typeof root !== "object") return new Map();
  if (!RUN_CACHE.has(root)) RUN_CACHE.set(root, lintRoot(root));
  return RUN_CACHE.get(root);
}

function lintRoot(root) {
  const pages = root.pages && typeof root.pages === "object" ? root.pages : { main: root };
  const modules = root.modules && typeof root.modules === "object" ? root.modules : {};
  const depsOf = moduleDepsReader(modules);
  const out = new Map();
  let failure = null;
  for (const [key, entry] of Object.entries(pages)) {
    if (!entry || typeof entry !== "object") continue;
    if (typeof entry.body !== "string") { out.set(key, { status: "unread" }); continue; }
    // One clio for the whole run: when it is missing, too old or gives no answer, every page says so without
    // starting it again.
    const res = failure || lintPage(key, entry, modules, depsOf);
    if (res.status !== "ok" && (res.status !== "failed" || res.noAnswer)) failure = res;
    out.set(key, res);
  }
  return out;
}

function lintPage(key, entry, modules, depsOf) {
  const pageName = entry.schemaName || key;
  const imported = importedModulesOf(bundleDeps(entry), modules, NOTHING_EXTERNAL, depsOf).read;
  const res = runner({
    page: { name: pageName, text: entry.body },
    modules: imported.map((name) => ({ name, text: modules[name] })),
    listPage: key === LIST_PAGE,
    entity: typeof entry.entitySchemaName === "string" ? entry.entitySchemaName : null,
  });
  if (res.status !== "ok") return res;
  return { status: "ok", findings: res.report.findings.map((f) => toFinding(f, fileNameOf(pageName), imported)),
    skipped: Array.isArray(res.report.skipped) ? res.report.skipped : [] };
}

function moduleDepsReader(modules) {
  const memo = new Map();
  return (name) => {
    if (!memo.has(name)) memo.set(name, parseDefineModule(modules[name]).deps || []);
    return memo.get(name);
  };
}

// One clio finding in the shape the verify rows read: `{ rule, section, line, text }`, the facts of its `data` beside
// them, and `module` for a finding in a client module (its section reads `module <Name>`).
function toFinding(f, pageFile, moduleNames) {
  const file = path.basename(String(f.file || ""));
  const module = file === pageFile ? null : moduleNames.find((m) => fileNameOf(m) === file) || null;
  const data = f.data && typeof f.data === "object" ? f.data : {};
  const out = { ...data, rule: String(f.rule || UNKNOWN_CLIO_RULE), section: module ? moduleSection(module) : (f.section || "page"),
    line: Number.isInteger(f.line) ? f.line : 0, text: String(f.message || ""), clio: true };
  if (module) out.module = module;
  if (out.rule === CLIO_RULES.handlerWithoutNext && typeof data.request !== "string") out.request = chainRequestOf(out.text);
  return out;
}

// The request a handler-without-next finding is about, from its message (`the chain for `crt.X``); null for a
// handler whose request is not a literal.
function chainRequestOf(message) {
  const m = /the chain for `([^`]+)`/.exec(message);
  return m ? m[1] : null;
}

// ---- the policy ----

// The findings of one page with the run's policy applied: each marked `advisory` where the policy notes it, and a rule
// id the table does not know shown under its own row, noted.
export function applyClioPolicy(findings, { constantsGuids = new Set() } = {}) {
  const ctx = { constantsGuids };
  const out = [];
  for (const f of findings) {
    if (f.rule === CLIO_SYNTAX_ERROR) continue;
    if (!KNOWN.has(f.rule)) { out.push({ ...f, clioRule: f.rule, rule: UNKNOWN_CLIO_RULE, text: "`" + f.rule + "`: " + f.text, advisory: true }); continue; }
    out.push(POLICY[f.rule]?.advisory?.(f, ctx) ? { ...f, advisory: true } : f);
  }
  return out;
}

// The files clio could not parse: whether the page's own body is one, and the client modules that are.
export function unparsedFiles(findings) {
  const syntax = findings.filter((f) => f.rule === CLIO_SYNTAX_ERROR);
  return { body: syntax.some((f) => !f.module), modules: [...new Set(syntax.filter((f) => f.module).map((f) => f.module))] };
}

// What a page's clio rows say when there are no findings to read, or null when there are. A page with no result (not
// in the run) was not linted: it is unread.
export function clioGapOf(result) {
  const status = result?.status || "unread";
  if (status === "ok") return null;
  if (status === "unread") {
    return { kind: "unread", text: "the page's own body was not filed — copy `.clio-pages/<Schema>/body.js` whole to `reads/pages/<Schema>.js` and re-run, so clio's page lint can check it" };
  }
  if (status === "missing" || status === "no-lint-page") {
    return { kind: "update", text: `${result.detail}: clio's page lint (\`clio lint-page\`) did not run — update clio to ${CLIO_LINT_PAGE_RELEASE} or later (\`${CLIO_UPDATE_COMMAND}\`) and re-run` };
  }
  return { kind: "failed", text: `clio's page lint did not run: ${result.detail}` };
}

// The reason clio gave for a rule it did not run on the page, or null.
export function skippedReason(result, rule) {
  const s = (result?.skipped || []).find((x) => x?.rule === rule);
  return s ? String(s.reason || "no reason given") : null;
}
