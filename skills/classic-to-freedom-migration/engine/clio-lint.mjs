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
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { findOnPath } from "./diagnostics.mjs";
import { parseDefineModule } from "./engine.mjs";
import { bundleDeps } from "./conventions.mjs";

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

// The command that brings clio to a version with `lint-page`.
export const CLIO_UPDATE_COMMAND = "dotnet tool update clio -g";

// What a finding of each rule does to the run. A rule not listed blocks. `advisory(f, ctx)` says when a finding is
// only noted; `drop(f, ctx)` when the run already settles it. `ctx` carries the record ids the project's constants
// modules hold (`constantsGuids`, lower case) and the requests another built page sends (`sentElsewhere`).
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
  // A request another page of the run sends (its mini page, a child page) is sent.
  [CLIO_RULES.requestWithoutSender]: { drop: (f, ctx) => ctx.sentElsewhere.has(f.request) },
});

// ---- running clio ----

// The default runner: one `clio lint-page` over files written to a temporary folder. `job` is
// `{ page: { name, text }, modules: [{ name, text }], listPage, entity }`. Returns `{ status: "ok", report }`, or
// `{ status: "missing" | "no-lint-page" | "failed", detail }`.
export function runClioLintPage(job) {
  const exe = findOnPath("clio");
  if (!exe) return { status: "missing", detail: "clio is not on PATH" };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clio-lint-"));
  try {
    const args = ["lint-page"];
    const pageFile = path.join(dir, fileNameOf(job.page.name));
    fs.writeFileSync(pageFile, job.page.text, "utf8");
    args.push("--page", pageFile);
    for (const m of job.modules) {
      const file = path.join(dir, fileNameOf(m.name));
      fs.writeFileSync(file, m.text, "utf8");
      args.push("--module", file);
    }
    if (job.listPage) args.push("--list-page");
    if (job.entity) args.push("--entity", job.entity);
    const r = spawnSync(exe, args, { encoding: "utf8", timeout: 120000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    return readRunOutput(r);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const fileNameOf = (name) => `${String(name).replaceAll(/[^\w.-]/g, "_")}.js`;

// What one clio process answered: its report, or why there is none. A clio older than `lint-page` names the verb as
// unknown.
export function readRunOutput(r) {
  if (r.error) return { status: "failed", detail: r.error.code === "ETIMEDOUT" ? "clio gave no answer in 120 s" : r.error.message };
  const out = `${r.stdout || ""}`;
  const all = `${out}${r.stderr || ""}`;
  if (/Verb 'lint-page' is not recognized/i.test(all)) return { status: "no-lint-page", detail: "this clio has no `lint-page`" };
  if (r.status !== 0) return { status: "failed", detail: firstLine(all) || `clio exited with ${r.status}` };
  const start = out.indexOf("{");
  try {
    const report = JSON.parse(out.slice(start));
    if (!Array.isArray(report?.findings)) throw new Error("no `findings` list");
    return { status: "ok", report };
  } catch (e) {
    return { status: "failed", detail: `clio's output is not a lint-page report (${e.message})` };
  }
}
const firstLine = (s) => String(s).split(/\r?\n/).map((l) => l.trim()).find(Boolean) || "";

let runner = runClioLintPage;
// Swaps the runner (the goldens feed recorded `lint-page` reports through one). Returns the previous runner.
export function setClioLintRunner(fn) {
  const previous = runner;
  runner = fn || runClioLintPage;
  return previous;
}

// ---- one run ----

const RUN_CACHE = new WeakMap();
const LIST_PAGE = "list";
// A module the platform ships (`@creatio-devkit/common`, `css!...`, a path) is not the project's code.
const isPlatformModule = (name) => /[@!/]/.test(name);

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
    // One clio for the whole run: when it is missing or too old, every page says so without starting it again.
    if (failure) { out.set(key, failure); continue; }
    const imported = importedModules(bundleDeps(entry) || [], modules, depsOf);
    const res = runner({
      page: { name: entry.schemaName || key, text: entry.body },
      modules: imported.map((name) => ({ name, text: modules[name] })),
      listPage: key === LIST_PAGE,
      entity: typeof entry.entitySchemaName === "string" ? entry.entitySchemaName : null,
    });
    if (res.status !== "ok") {
      if (res.status !== "failed") failure = res;
      out.set(key, res);
      continue;
    }
    out.set(key, { status: "ok", findings: res.report.findings.map((f) => toFinding(f, entry.schemaName || key, imported)),
      skipped: Array.isArray(res.report.skipped) ? res.report.skipped : [] });
  }
  return out;
}

function moduleDepsReader(modules) {
  const memo = new Map();
  return (name) => {
    if (!memo.has(name)) memo.set(name, parseDefineModule(modules[name]).deps || []);
    return memo.get(name);
  };
}

// The project modules a page imports, directly or through another one, whose source the read-back filed.
function importedModules(deps, modules, depsOf) {
  const seen = new Set();
  const out = [];
  const queue = [...deps];
  while (queue.length) {
    const name = queue.shift();
    if (seen.has(name) || isPlatformModule(name)) continue;
    seen.add(name);
    if (typeof modules[name] !== "string") continue;
    out.push(name);
    queue.push(...depsOf(name));
  }
  return out;
}

// One clio finding in the shape the verify rows read: `{ rule, section, line, text }`, the facts of its `data` beside
// them, and `module` for a finding in a client module (its section reads `module <Name>`).
function toFinding(f, pageName, moduleNames) {
  const base = path.basename(String(f.file || "")).replace(/\.js$/i, "");
  const module = moduleNames.find((m) => fileNameOf(m) === `${base}.js` && fileNameOf(m) !== fileNameOf(pageName)) || null;
  const data = f.data && typeof f.data === "object" ? f.data : {};
  const out = { ...data, rule: String(f.rule || UNKNOWN_CLIO_RULE), section: module ? `module ${module}` : (f.section || "page"),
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

// The findings of one page with the run's policy applied: each marked `advisory` where the policy notes it, the ones
// the run settles dropped, and a rule id the table does not know shown under its own row, noted.
export function applyClioPolicy(findings, { constantsGuids = new Set(), sentElsewhere = new Set() } = {}) {
  const ctx = { constantsGuids, sentElsewhere };
  const out = [];
  for (const f of findings) {
    if (f.rule === CLIO_SYNTAX_ERROR) continue;
    if (!KNOWN.has(f.rule)) { out.push({ ...f, clioRule: f.rule, rule: UNKNOWN_CLIO_RULE, text: "`" + f.rule + "`: " + f.text, advisory: true }); continue; }
    const p = POLICY[f.rule] || {};
    if (p.drop?.(f, ctx)) continue;
    out.push(p.advisory?.(f, ctx) ? { ...f, advisory: true } : f);
  }
  return out;
}

// The files clio could not parse, as the sections a row names (`module <Name>` or the page's own body).
export function unparsedFiles(findings) {
  return findings.filter((f) => f.rule === CLIO_SYNTAX_ERROR).map((f) => (f.module ? `module ${f.module}` : "body"));
}

// What a page's clio rows say when there are no findings to read, or null when there are.
export function clioGapOf(result) {
  if (!result || result.status === "ok") return null;
  if (result.status === "unread") {
    return { kind: "unread", text: "the page's own body was not filed — copy `.clio-pages/<Schema>/body.js` whole to `reads/pages/<Schema>.js` and re-run, so clio's page lint can check it" };
  }
  if (result.status === "missing" || result.status === "no-lint-page") {
    return { kind: "update", text: `${result.detail}: clio's page lint (\`clio lint-page\`) did not run — update clio (\`${CLIO_UPDATE_COMMAND}\`) and re-run` };
  }
  return { kind: "failed", text: `clio's page lint did not run: ${result.detail}` };
}

// The reason clio gave for a rule it did not run on the page, or null.
export function skippedReason(result, rule) {
  const s = (result?.skipped || []).find((x) => x?.rule === rule);
  return s ? String(s.reason || "no reason given") : null;
}

export const isClioRule = (rule) => KNOWN.has(rule) || rule === UNKNOWN_CLIO_RULE;
