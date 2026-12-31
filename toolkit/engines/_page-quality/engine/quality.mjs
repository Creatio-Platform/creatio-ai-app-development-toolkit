// CODE QUALITY of the built pages — what would otherwise be counted by hand.
//
// clio's page lint (`clio lint-page`, read through `clio-lint.mjs`) holds every rule one page and the modules it
// imports can break on their own: long functions, helpers nested in handlers or declared twice, catch blocks that
// swallow errors, bare numeric comparison types, loads that wait for each other for no reason, hard-coded record ids,
// a handler chain cut short, a read that pages through every row, a write whose failure nobody sees, and the rest of
// `CLIO_RULES`. This file adds what only the whole run can see — code copied between pages and modules, a value two
// modules declare, an export nobody uses, a call written out where a module wraps it, a page without its own module, a
// record reload that loses its parameters through a helper of another module —
// and the plan codes left in comments, the strings nobody shows and the SDK members outside the documented surface.
//
// Two `--verify` rows read it. The `Page code` row (codemap.mjs) holds a page's function length, its duplicated
// helpers and the requests it declares and never sends; the `Code quality` rows (QUALITY_ROW_RULES) hold the rest.
// clio's findings are filed beside this file's on each page, with the toolkit's policy applied (`applyClioPolicy`):
// clio detects, the toolkit decides what blocks. One decision closes a finding.
//
// Everything here is read from get-page's bundle as the read-back filed it (`handlers`, `validators`, `converters` are
// SOURCE strings; `viewConfig`, `viewModelConfig`, `modelConfig`, `resources` are JSON). Nothing is evaluated.
//
// A page's logic lives in the client modules it imports (`<Prefix><Page>Module`, shared ones beside it), so the rules
// that hold outside a page section run over those too: the read-back files each module's source (`built.modules`),
// and a page carries the findings of every module it imports, directly or through another module.
import { parseJsExpression, parseDefineModule, staticPropKey, childNodesOf, isFunction, lineOf, walkAstBounded } from "./ast.mjs";
import { GUID_RE, bundleDeps, importedModulesOf, moduleSection } from "./bundle.mjs";
import { nearCopies, literalConstantsOf, reimplementedExports, bindingNames } from "./nearcopy.mjs";
import { SDK_SURFACE_RULE, undocumentedSdkFindings } from "./runtime-rules.mjs";
import { DEFAULT_PRIMARY_SOURCE, RECORD_RELOAD_RULE, readRun, recordReloads } from "./reload-rules.mjs";
import { LIST_RELOAD_RULE, listReloadsAfterUpdate } from "./list-reload-rules.mjs";
import { CLIO_RULES, UNKNOWN_CLIO_RULE, clioRunOf, applyClioPolicy, unparsedFiles } from "./clio-lint.mjs";

export const QUALITY_RULES = Object.freeze({
  ...CLIO_RULES,
  unknownClioRule: UNKNOWN_CLIO_RULE,
  duplicateAcrossPages: "duplicate-function-across-pages",
  planCodeInComment: "plan-code-in-comment",
  unusedResourceString: "unused-resource-string",
  pageWithoutModule: "page-without-module",
  duplicateHandlerAcrossPages: "duplicate-handler-across-pages",
  duplicateAcrossModules: "duplicate-function-across-modules",
  sharedValueInTwoModules: "shared-value-in-two-modules",
  unusedModuleExport: "unused-module-export",
  wrappedCallInlined: "wrapped-call-inlined",
  sharedExportReimplemented: "shared-export-reimplemented",
  undocumentedSdkMember: SDK_SURFACE_RULE,
  recordReloadLosesParameters: RECORD_RELOAD_RULE,
  listReloadAfterRowUpdate: LIST_RELOAD_RULE,
});

// The rules the `Page code` row holds; no `Code quality` row repeats them.
export const PAGE_CODE_RULES = Object.freeze([QUALITY_RULES.functionTooLong, QUALITY_RULES.duplicateInPage, QUALITY_RULES.requestWithoutSender]);

// What each `Code quality` row says it checks, in the order the rows are shown — every rule except the `Page code`
// row's. A row's label is its decision key, so it names no limit: a decision recorded on it survives a changed limit.
// A finding marked `advisory` is noted, never blocking; every unused-string finding is one. A rule with a
// `manualCheck` lists its findings as a check to make by hand (`when` it applies, `what` was found, `action` to take).
export const QUALITY_ROW_RULES = Object.freeze([
  { rule: QUALITY_RULES.nestedFunctions, label: "no handler declaring more functions in its body than clio's page lint allows" },
  { rule: QUALITY_RULES.duplicateAcrossPages, label: "no helper copied from another page of the run" },
  { rule: QUALITY_RULES.handlerWithoutNext, label: "every handler calls `next?.handle(request)` and returns its result" },
  { rule: QUALITY_RULES.catchLogOnly, label: "no catch block that only logs the error" },
  { rule: QUALITY_RULES.catchDiscardsError, label: "no catch block that drops the error (not rethrown, logged, shown or passed on)" },
  { rule: QUALITY_RULES.rightsReadNotBatched, label: "operation rights read in one batched call, not one call per right" },
  { rule: QUALITY_RULES.designerReadonlyBinding, label: "read-only bindings a Freedom Designer Read-only edit would replace (manual check)",
    manualCheck: { when: "after a Designer edit",
      what: "read-only binding(s) an edit of a Read-only setting in the Freedom Designer would replace with a fixed value",
      action: "after any Designer edit of this page, check these fields are still read-only exactly when they should be" } },
  { rule: QUALITY_RULES.uncheckedWriteResult, label: "no write whose failure result the caller ignores" },
  { rule: QUALITY_RULES.pagedReadLoop, label: "no read that pages through every row (a total is one aggregate query)" },
  { rule: QUALITY_RULES.numericComparisonType, label: "no bare numeric `comparisonType`, also through a local constant or table" },
  { rule: QUALITY_RULES.classicApiInFreedomCode, label: "no raw `DataService` URL and no Classic `Terrasoft` global — send a platform request or use the SDK" },
  { rule: QUALITY_RULES.fixedWaitBeforeRead, label: "no fixed wait before reading data another operation produces — wait for its own result or message" },
  { rule: QUALITY_RULES.recordReloadLosesParameters, label: "no `crt.LoadDataRequest` for the page's primary data source without `useLastLoadParameters: true`, also through a helper — the page would show and save another record" },
  { rule: QUALITY_RULES.listReloadAfterRowUpdate, label: "no reload of a list after `sdk.Model` updates of its rows, also through a helper — the page reads those rows again by itself, and the reload can empty the list" },
  { rule: QUALITY_RULES.fieldChangeSavesRecord, label: "no field change that saves the record (a change handler sending `crt.SaveRecordRequest`, or a plain write that starts one), unless a decision keeps it" },
  { rule: QUALITY_RULES.undocumentedPlatformApi, label: "no `crt.*` request outside the documented platform requests" },
  { rule: QUALITY_RULES.undocumentedSdkMember, label: "no SDK member outside the documented platform surface (`registry/platform-surface.json`; noted)" },
  { rule: QUALITY_RULES.sequentialAwaits, label: "no more independent model loads awaited one after another than clio's page lint allows" },
  { rule: QUALITY_RULES.guidLiteral, label: "no hard-coded record id a project constants module holds (the page's configuration is noted, not blocking)" },
  { rule: QUALITY_RULES.widgetFilterPinnedRecord, label: "no widget filtered to one record of the page's own object — a widget on a record page shows the open record" },
  { rule: QUALITY_RULES.generatedIdNotUnique, label: "every generated element id (`id`, `uId`) is unique on the page (ids typed in sequence are noted)" },
  { rule: QUALITY_RULES.planCodeInComment, label: "no plan code (card, AC, decision id) in a comment" },
  { rule: QUALITY_RULES.unusedResourceString, label: "resource strings in use (advisory)" },
  { rule: QUALITY_RULES.pageWithoutModule, label: "a page with handlers imports its own `<PageSchema>Module`" },
  { rule: QUALITY_RULES.duplicateHandlerAcrossPages, label: "no handler copied from another page of the run" },
  { rule: QUALITY_RULES.duplicateAcrossModules, label: "no function or run of statements in two modules of the run, also with other values, or in a page and a module" },
  { rule: QUALITY_RULES.sharedValueInTwoModules, label: "no record id or constant value declared in two modules, also under another name — a value the pages share lives in one module" },
  { rule: QUALITY_RULES.unusedModuleExport, label: "no export of a module the run built (a page's own module, or one a build task recorded as `Module created`) that no page or module uses" },
  { rule: QUALITY_RULES.wrappedCallInlined, label: "no call written out where a module export already wraps it" },
  { rule: QUALITY_RULES.sharedExportReimplemented, label: "no module function that does what an export of a shared module does, also with other names, values or order — call the export" },
  { rule: QUALITY_RULES.repeatedBlockInModule, label: "no block written out in two or more functions of one module with other values — one helper takes the values" },
  { rule: QUALITY_RULES.unknownClioRule, label: "findings of a clio page-lint rule the toolkit's policy does not know yet (noted)" },
]);

// The rows clio's page lint answers: without its findings (no body filed, no clio with `lint-page`) these rows say so.
export const CLIO_ROW_RULES = Object.freeze(new Set([...Object.values(CLIO_RULES), UNKNOWN_CLIO_RULE]));

// The rules that read the run's module bodies (`built.modules`); without them these rows say nothing was checked.
// The two reload rules read the page's own code too, whatever modules were filed.
export const MODULE_BODY_RULES = Object.freeze([QUALITY_RULES.duplicateAcrossModules, QUALITY_RULES.sharedValueInTwoModules,
  QUALITY_RULES.unusedModuleExport, QUALITY_RULES.wrappedCallInlined, QUALITY_RULES.sharedExportReimplemented,
  QUALITY_RULES.recordReloadLosesParameters, QUALITY_RULES.listReloadAfterRowUpdate]);

// A named helper smaller than this many AST nodes (`v => v`) is not worth moving to a module, so copies of it are
// not reported.
const MIN_DUPLICATE_FUNCTION_NODES = 8;
const SECTIONS = ["handlers", "validators", "converters"];
// A plan code: a decision id (`D8`), an AC number (`AC-16`), a scope-qualified or named card id (`shared/C04`,
// `card C04`), a card path (`card PIS/`), or a bare card id (`C04`,
// the `bare` group). A decision or card id that starts a dotted name (`D3.js`, `Common/C04.js`, `card C04.js`) is a
// file or library name, not a code. A bare card id alone reads like ordinary text (`C99`), so it counts only beside
// another code.
const PLAN_CODE = new RegExp([
  /(?<![.\w])D\d+(?!\.?\w)/.source,
  /\bAC-\d+\b/.source,
  /\b[\w-]+\/C\d{2,}(?!\.?\w)/.source,
  /\bcard C\d{2,}(?!\.?\w)/.source,
  /\bcard [\w-]+\//.source,
  /(?<bare>(?<![./\w])C\d{2,}(?!\.?\w))/.source,
].join("|"), "g");
const RESOURCE_REF = /#ResourceString\(([^)#]+)\)#|\$?Resources\.Strings\.(\w+)/g;

// ---- walking ESTree nodes ----

const childNodes = childNodesOf;
const finding = (rule, section, line, text, extra = {}) => ({ rule, section, line, text, ...extra });

// ---- one page ----

const codeSectionsOf = (entry) => SECTIONS.filter((s) => typeof entry[s] === "string");

// Lint one built page with the rules this file holds. Returns null when the bundle carries none of the code sections;
// otherwise the page's findings, and the helpers and handlers the run-wide checks compare. `planCodes: false` skips
// the plan-code check, for code whose comments were not written against a plan.
export function lintPageQuality(entry, { planCodes = true } = {}) {
  if (!entry || typeof entry !== "object") return null;
  const sources = codeSectionsOf(entry);
  return sources.length ? lintSources(entry, sources, planCodes) : null;
}

// The same lint for a page of any shape: a page whose bundle carries no code section is a page with no code findings,
// not a page without a result, so its unused resource strings are still reported.
export function lintPage(entry, { planCodes = true } = {}) {
  if (!entry || typeof entry !== "object") return null;
  return lintSources(entry, codeSectionsOf(entry), planCodes);
}

function lintSources(entry, sources, planCodes) {
  const page = emptyPageLint();
  for (const section of sources) lintSection(entry[section], section, page, planCodes);
  for (const key of unusedResourceStrings(entry, sources)) {
    page.findings.push(finding(QUALITY_RULES.unusedResourceString, "resources", 0, `\`${key}\``, { advisory: true }));
  }
  return page;
}

function lintSection(src, section, page, planCodes) {
  const comments = [];
  const ast = parseJsExpression(src, { locations: true, onComment: comments });
  if (!ast) { page.unreadable.push(section); return; }
  page.asts.push({ section, ast });
  if (section === "handlers" && ast.type === "ArrayExpression") lintHandlers(ast, page);
  lintTree(ast, comments, section, page, planCodes);
}

// The rules every source gets: the SDK members outside the documented surface and, unless `planCodes` is off, the
// plan codes in comments.
function lintTree(ast, comments, section, page, planCodes) {
  page.findings.push(...undocumentedSdkFindings(ast, section));
  if (planCodes) for (const c of comments) checkComment(c, section, page);
}

function checkComment(comment, section, page) {
  const matches = [...comment.value.matchAll(PLAN_CODE)];
  if (matches.every((m) => m.groups.bare)) return;
  const codes = matches.map((m) => m[0]);
  const named = [...new Set(codes)].map((code) => "`" + code + "`").join(", ");
  page.findings.push(finding(QUALITY_RULES.planCodeInComment, section, comment.loc.start.line,
    `${codes.length} plan code(s) in a comment: ${named}`, { value: codes.length }));
}

// ---- handlers ----

// Each handler's shape, for the copied-handler check, and the helpers it declares, for the copied-helper check.
function lintHandlers(array, page) {
  for (const entry of array.elements) {
    if (entry?.type !== "ObjectExpression") continue;
    const { request, handler } = readHandlerEntry(entry);
    if (!handler) continue;
    page.handlerShapes.push(describeHelper(request || "handler", handler, handler, false));
    collectHelpers(handler, page);
  }
}

// The request a handler entry answers (null when it is not a literal) and its handler function (null when none).
function readHandlerEntry(entry) {
  let request = null, handler = null;
  for (const p of entry.properties) {
    const key = p.type === "Property" ? staticPropKey(p) : null;
    if (key === "request" && p.value.type === "Literal" && typeof p.value.value === "string") request = p.value.value;
    else if (key === "handler" && isFunction(p.value)) handler = p.value;
  }
  return { request, handler };
}

function collectHelpers(handler, page) {
  const helpers = [];
  collectNamedFunctions(handler.body, helpers);
  // The handler's own variables: its parameters and what its body declares outside the functions in it. A sibling
  // helper is not one of them — a helper calling another moves to the module with it.
  const helperNames = new Set(helpers.map((h) => h.name));
  const handlerNames = new Set([...handler.params.flatMap((p) => [...bindingNames(p)]), ...declaredNamesIn(handler.body, { intoFunctions: false })]
    .filter((n) => !helperNames.has(n)));
  for (const h of helpers) {
    // A helper nested in another helper is part of that helper: it moves (or is copied) with it.
    if (!h.nested && h.nodeCount >= MIN_DUPLICATE_FUNCTION_NODES && !usesHandlerVariables(h, handlerNames)) page.helpers.push(h);
  }
}


// Named functions only (`function name() {}`, `const name = () => {}`): an inline callback is not a helper.
function collectNamedFunctions(node, out, insideHelper = false, depth = 0) {
  if (!node || depth > 1000) return;
  if (node.type === "FunctionDeclaration" && node.id) out.push(describeHelper(node.id.name, node, node, insideHelper));
  else if (node.type === "VariableDeclarator" && node.id?.type === "Identifier" && isFunction(node.init)) out.push(describeHelper(node.id.name, node, node.init, insideHelper));
  // A function's own children are inside it; the function itself is at the level it was found on.
  const inner = insideHelper || isFunction(node);
  for (const child of childNodes(node)) collectNamedFunctions(child, out, inner, depth + 1);
}

// The part of a node its shape keeps besides its type: an identifier's name, a literal's source text, an operator
// (with prefix/postfix for `++`/`--`), a declaration kind, a template's text. Operators are node properties, not
// children, so without them `===` and `!==` helpers would read as copies.
function shapeToken(n) {
  if (n.type === "Identifier") return " " + n.name;
  if (n.type === "Literal") return " " + n.raw;
  if (n.type === "UpdateExpression") return (n.prefix ? " prefix " : " postfix ") + n.operator;
  if (typeof n.operator === "string") return " " + n.operator;
  if (n.type === "VariableDeclaration") return " " + n.kind;
  if (n.type === "TemplateElement") return " " + n.value.raw;
  return "";
}

function describeHelper(name, anchor, fn, nested) {
  const parts = [];
  let nodeCount = 0;
  const shape = (n, depth = 0) => {
    if (!n || depth > 1000) return;
    nodeCount++;
    parts.push("(" + n.type + shapeToken(n));
    for (const child of childNodes(n)) shape(child, depth + 1);
    parts.push(")");
  };
  for (const p of fn.params) shape(p);
  shape(fn.body);
  const own = new Set([name, ...fn.params.flatMap((p) => [...bindingNames(p)]), ...declaredNamesIn(fn.body, { intoFunctions: true })]);
  const free = [...referencedNames(fn.body)].filter((n) => !own.has(n));
  return { name, line: lineOf(anchor), section: "handlers", shape: parts.join(""), nodeCount, free, nested, fn };
}

// A helper that reads a variable of its own handler (`$context`, `scopes`, a local) is a binding of that handler: it
// cannot be declared once in a module without changing its signature, so its copies are not reported as copies.
const usesHandlerVariables = (helper, handlerNames) => helper.free.some((n) => handlerNames.has(n));

// The names a function body declares: variables, functions and catch parameters, and - with `intoFunctions` - the
// declarations and parameters of the functions inside it too.
function declaredNamesIn(node, { intoFunctions }, out = new Set(), depth = 0) {
  if (!node || depth > 1000) return out;
  if (node.type === "VariableDeclarator") bindingNames(node.id, out);
  else if (node.type === "FunctionDeclaration" && node.id) out.add(node.id.name);
  else if (node.type === "CatchClause") bindingNames(node.param, out);
  for (const child of childNodes(node)) {
    if (isFunction(child)) {
      if (!intoFunctions) continue;
      child.params.forEach((p) => bindingNames(p, out));
    }
    declaredNamesIn(child, { intoFunctions }, out, depth + 1);
  }
  return out;
}

// The variable names an expression reads: identifiers, except a property name (`a.name`, `{ name: v }`).
function referencedNames(node, out = new Set(), depth = 0) {
  if (!node || depth > 1000) return out;
  if (node.type === "Identifier") { out.add(node.name); return out; }
  if (node.type === "MemberExpression") {
    referencedNames(node.object, out, depth + 1);
    if (node.computed) referencedNames(node.property, out, depth + 1);
    return out;
  }
  if (node.type === "Property") {
    if (node.computed) referencedNames(node.key, out, depth + 1);
    referencedNames(node.value, out, depth + 1);
    return out;
  }
  // The target is written, not read: `data = await other.load()` does not depend on the old `data`.
  if (node.type === "AssignmentExpression" && node.left.type === "Identifier") return referencedNames(node.right, out, depth + 1);
  for (const child of childNodes(node)) referencedNames(child, out, depth + 1);
  return out;
}


// ---- client modules ----


// Lint one client module (`define("Name", [deps], function (...) { ... })`) with the rules this file holds: plan codes
// in comments (unless `planCodes` is off) and SDK members outside the documented surface. `deps` are the modules it
// imports in turn.
export function lintModuleQuality(name, src, { planCodes = true } = {}) {
  const section = moduleSection(name);
  const comments = [];
  const mod = parseDefineModule(src, { locations: true, onComment: comments });
  const page = { findings: [], helpers: [], unreadable: [], deps: mod.deps || [] };
  if (mod.error) { page.unreadable.push(section); return page; }
  lintTree(mod.factory.body, comments, section, page, planCodes);
  for (const f of page.findings) f.module = name;
  return page;
}


// The run's modules linted once each, and each page given the findings of the modules it imports.
function addModuleFindings(byPage, pages, modules, external, options) {
  const linted = new Map();
  const lintOf = (name) => {
    if (!linted.has(name)) linted.set(name, lintModuleQuality(name, modules[name], options));
    return linted.get(name);
  };
  for (const [key, page] of byPage) {
    if (!page) continue;
    const { read, unread } = importedModulesOf(bundleDeps(pages[key]), modules, external, (name) => lintOf(name).deps);
    for (const name of read) page.findings.push(...lintOf(name).findings);
    page.modules = read;
    page.unreadModules = unread;
    // A filed module that does not parse was not measured, and the modules it imports are not known.
    page.unparsedModules = read.filter((name) => lintOf(name).unreadable.length);
  }
}

// ---- strings and resources ----

// The page's resource strings, from get-page's `{ strings: {…} }` or a flat map; null when the bundle has none.
function resourceStringsOf(res) {
  if (!res || typeof res !== "object") return null;
  return res.strings && typeof res.strings === "object" ? res.strings : res;
}

// Resource strings no binding, caption or code on the page names. The bundle merges the template's strings with
// the page's own, so a template string the template's code uses is reported too — the row is advisory for that.
function unusedResourceStrings(entry, sources) {
  const strings = resourceStringsOf(entry.resources);
  if (!strings) return [];
  const text = JSON.stringify([entry.viewConfig, entry.viewModelConfig, entry.modelConfig]) + sources.map((s) => entry[s]).join("\n");
  const used = new Set();
  for (const m of text.matchAll(RESOURCE_REF)) used.add(m[1] || m[2]);
  return Object.keys(strings).filter((k) => !used.has(k));
}

// ---- the run ----

function groupBy(items, keyOf) {
  const map = new Map();
  for (const item of items) {
    const k = keyOf(item);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(item);
  }
  return map;
}

// Every built page of the run linted once, then the check that needs more than one page: a helper copied from another
// page. `pages` is `{ pageKey: bundle entry }`; `modules` is `{ moduleName: source }`, the client modules the read-back
// filed (null: none were read); `external` names the modules not followed (see `importedModulesOf`): the team's
// declared helper and constants modules. `options.planCodes` reaches every page and module lint of the run.
// `wholeRun` says `pages` are ALL the run's pages (the verify payload): only then is an export nobody uses known to be
// unused — one page alone cannot see what the others import. Even then only a run page's own `<PageSchema>Module` is
// judged, never an external one. `created` names the modules the run's build tasks created (`Module created:`).
export function lintRunQuality(pages, modules = null, external = new Set(), wholeRun = true, created = new Set(), options = {}) {
  const byPage = new Map();
  for (const [key, entry] of Object.entries(pages || {})) byPage.set(key, lintPageQuality(entry, options));
  addModuleFindings(byPage, pages || {}, modules || {}, external, options);
  const helperOwners = new Map();
  for (const [key, page] of byPage) {
    for (const h of page?.helpers || []) if (!helperOwners.has(h.shape)) helperOwners.set(h.shape, { key, helper: h });
  }
  for (const [key, page] of byPage) if (page) reportCopiesFromOtherPages(key, page, helperOwners);
  lintRunModules(byPage, pages || {}, modules, wholeRun, external, created);
  return byPage;
}

function reportCopiesFromOtherPages(key, page, helperOwners) {
  const seen = new Set();
  for (const h of page.helpers) {
    const owner = helperOwners.get(h.shape);
    if (owner.key === key || seen.has(h.shape)) continue;
    seen.add(h.shape);
    page.findings.push(finding(QUALITY_RULES.duplicateAcrossPages, h.section, h.line, `\`${h.name}\` copies \`${owner.helper.name}\` of page \`${owner.key}\``));
  }
}

// The run's findings, built once per `--built` root: the verify rows of every page read the same result. clio's
// findings for each page are filed beside this file's, with the toolkit's policy applied.
const RUN_CACHE = new WeakMap();
// The key of one constants-module + external-module + created-module combination, built once per set of rows (see
// `codeQualityRows`).
const sortedList = (xs) => [...(xs || [])].sort((a, b) => a.localeCompare(b)).join();
export const qualityRunKey = (constantsGuids, externalModules = [], createdModules = []) =>
  sortedList(constantsGuids) + "|" + sortedList(externalModules) + "|" + sortedList(createdModules);
export function runQualityOf(root, constantsGuids, externalModules = [], cacheKey = qualityRunKey(constantsGuids, externalModules), createdModules = []) {
  const wholeRun = Boolean(root?.pages && typeof root.pages === "object");
  const pages = wholeRun ? root.pages : { main: root };
  const modules = root?.modules && typeof root.modules === "object" ? root.modules : null;
  let perRoot = RUN_CACHE.get(root);
  if (!perRoot) { perRoot = new Map(); RUN_CACHE.set(root, perRoot); }
  if (!perRoot.has(cacheKey)) {
    const external = new Set(externalModules);
    const run = lintRunQuality(pages, modules, external, wholeRun, new Set(createdModules || []));
    addClioFindings(run, root, Object.keys(pages), new Set((constantsGuids || []).map((g) => String(g).toLowerCase())), external);
    perRoot.set(cacheKey, run);
  }
  return perRoot.get(cacheKey);
}

// clio's result for each page (`run.clio`, by page key) and its findings, the policy applied. A finding in a module the project
// declared (`external`: existing code the run did not write) is not the run's. A page body clio could not parse makes
// the page unreadable; a module it could not parse holds only the rows a module's code can break (`unparsedModules`).
function addClioFindings(run, root, keys, constantsGuids, external) {
  const clio = clioRunOf(root);
  run.clio = clio;
  for (const key of keys) {
    const result = clio.get(key);
    if (result?.status !== "ok") continue;
    if (!run.get(key)) run.set(key, emptyPageLint());
    const page = run.get(key);
    const own = result.findings.filter((f) => !f.module || !external.has(f.module));
    page.findings.push(...applyClioPolicy(own, { constantsGuids }));
    const unparsed = unparsedFiles(own);
    if (unparsed.body) page.unreadable.push("body");
    if (unparsed.modules.length) page.unparsedModules = [...new Set([...(page.unparsedModules || []), ...unparsed.modules])];
  }
}

// ---- the run's modules ----
//
// The page-code contract puts each page's logic in its own client module and what pages share in one shared module.
// A benchmark run built the modules and still left: two pages with handlers and no module of their own, four
// handlers copied between them, one status id and one helper declared in two modules, a wrapper bypassed five times,
// and exports nobody imports. These checks read the module bodies the read-back files under `built.modules`
// (`{ <ModuleName>: <define() source> }`); without them only the page-side checks run.
//
// Two records, never mixed: what a check finds in a PAGE's code (a missing own module, a copied handler, a page
// helper copying a module function, a wrapped call written out in a handler) goes on the page's lint; what it finds
// in a MODULE goes on the run's module record (`run.modules`, keyed by the page the module belongs to: the page whose
// own module it is, else the first page that imports it, else the run's first page — once, so a shared module's
// defect is not counted per importer). A module finding or an unreadable module never changes a page-side verdict.
// Module bodies are input from the stand, so every walk over them starts with the engine's bounded walker.

// A handler smaller than this is no more than `next` (`return next?.handle(request)`).
const MIN_COPIED_HANDLER_NODES = 15;
// Without the page's `args` its names cannot be resolved to modules, and a thin router (`next` + one module call)
// looks the same on every page whatever module it calls: such handlers are not compared.
const MIN_UNBOUND_COPIED_HANDLER_NODES = 40;

function emptyPageLint() {
  return { findings: [], helpers: [], unreadable: [], handlerShapes: [], asts: [], notChecked: [] };
}

// The module record of one page: the module findings filed there, and the modules that could not be read.
export function runModuleLint(run, pageKey) {
  return run?.modules?.get(pageKey) || { findings: [], unreadable: [] };
}

function lintRunModules(byPage, pages, modules, wholeRun, external = new Set(), created = new Set()) {
  const keys = Object.keys(pages);
  const bindings = new Map(keys.map((k) => [k, pageBindings(pages[k])]));
  reportPagesWithoutModule(byPage, pages);
  reportCopiedHandlers(byPage, bindings);
  byPage.modules = new Map();
  if (!modules || !keys.length) { reportReloads(byPage, pages, bindings, []); return; }
  const recordOf = (moduleName) => {
    const key = moduleOwner(moduleName, pages, keys);
    if (!byPage.modules.has(key)) byPage.modules.set(key, { findings: [], unreadable: [] });
    return byPage.modules.get(key);
  };
  const report = (moduleName, rule, line, text) => recordOf(moduleName).findings.push(finding(rule, `module ${moduleName}`, line, text));
  // By name, so which of two copies is the original does not depend on the order the caller listed the modules in.
  const parsed = Object.entries(modules).filter(([, src]) => typeof src === "string")
    .sort(([a], [b]) => a.localeCompare(b)).map(([name, src]) => moduleFacts(name, src));
  for (const m of parsed.filter((x) => x.error)) recordOf(m.name).unreadable.push(`module \`${m.name}\``);
  const read = parsed.filter((m) => !m.error);
  // A function on either side of a reported copy is not reported again as doing what an export does: which side the
  // copy check calls the copy follows the modules' names, not which one is shared.
  const copied = new Set([...reportModuleCopies(read, byPage, report), ...reportNearCopies(read, report)]);
  const pageModules = new Set(keys.map((k) => pageSchemaOf(pages[k])).filter(Boolean).map((s) => s + "Module"));
  reportReimplementedExports(read, pageModules, wholeRun, (fn) => copied.has(fn), report);
  reportSharedValues(read, report);
  reportReloads(byPage, pages, bindings, read, report);
  const importers = importerFacts(pages, byPage, bindings, read);
  // Judged only where every user is a run page or a run module: a run page's own `<PageSchema>Module`, and a module a
  // build task of this run created (`created`). A module an earlier run created (a shared module a section migrated
  // before this one also imports), a project module or another app's can serve pages outside the run, whose imports
  // nothing here sees: its exports are never judged.
  if (wholeRun) {
    reportUnusedExports(read.filter((m) => (pageModules.has(m.name) || created.has(m.name)) && !external.has(m.name)), importers, report);
  }
  reportInlinedWrappers(read, importers, report, ownModulesOf(pages, keys, read, wholeRun), byPage);
}

// The page a module's findings belong to: the page whose own module it is, else the first page importing it.
function moduleOwner(name, pages, keys) {
  const own = keys.find((k) => pageSchemaOf(pages[k]) && pageSchemaOf(pages[k]) + "Module" === name);
  return own ?? keys.find((k) => (bundleDeps(pages[k]) || []).includes(name)) ?? keys[0];
}

const pageSchemaOf = (entry) => (typeof entry?.schemaName === "string" && entry.schemaName ? entry.schemaName : null);

// A page's local names for its imports: get-page's `args` (`(sdk, formPage)`), in the order of its `deps`. Null when
// the bundle has no `args`, or they do not parse: then nothing on the page can be told apart by module.
function pageBindings(entry) {
  const deps = bundleDeps(entry) || [];
  const names = argNamesOf(entry?.args);
  return names ? new Map(names.map((n, i) => [n, deps[i]]).filter(([n, d]) => n && d)) : null;
}

function argNamesOf(args) {
  if (typeof args !== "string") return null;
  const names = args.replace(/^\s*\(|\)\s*$/g, "").split(",").map((s) => s.trim()).filter(Boolean);
  return names.every((n) => /^[A-Za-z_$][\w$]*$/.test(n)) ? names : null;
}

// A page's own modules: `<PageSchema>Module` of every page known, and on the whole run every module exactly one page
// imports. With one page in hand the importers are unknown, so the contract's naming (`…PageModule`) stands in.
function ownModulesOf(pages, keys, read, wholeRun) {
  const own = new Set(keys.map((k) => pageSchemaOf(pages[k])).filter(Boolean).map((s) => s + "Module"));
  for (const m of read) {
    const importers = keys.filter((k) => (bundleDeps(pages[k]) || []).includes(m.name)).length;
    if (wholeRun ? importers === 1 : /Page\w*Module$/.test(m.name)) own.add(m.name);
  }
  return own;
}

// A page with at least one handler must import `<PageSchema>Module`. Unknown deps or schema name: not checked.
function reportPagesWithoutModule(byPage, pages) {
  for (const [key, entry] of Object.entries(pages)) {
    const page = byPage.get(key);
    const deps = bundleDeps(entry);
    const schema = pageSchemaOf(entry);
    if (!page?.handlerShapes.length) continue;
    if (!deps || !schema) { page.notChecked.push(QUALITY_RULES.pageWithoutModule); continue; }
    if (deps.includes(schema + "Module")) continue;
    page.findings.push(finding(QUALITY_RULES.pageWithoutModule, "handlers", 0,
      `${page.handlerShapes.length} handler(s) and no \`${schema}Module\` among the page's imports (${deps.length ? deps.map((d) => "`" + d + "`").join(", ") : "none"})`));
  }
}

// A handler's shape with each import name replaced by the module it names, so two pages calling their own module
// under the same local name differ, and two pages calling the same module under different names match.
function resolvedShape(shape, binding) {
  if (!binding) return shape;
  let out = shape;
  for (const [name, dep] of binding) out = out.split(`(Identifier ${name})`).join(`(Identifier @${dep})`);
  return out;
}

// A handler whose request and body match a handler of an earlier page, reported on the later page.
function reportCopiedHandlers(byPage, bindings) {
  const first = new Map();
  for (const [key, page] of byPage) {
    const binding = bindings.get(key);
    const min = binding ? MIN_COPIED_HANDLER_NODES : MIN_UNBOUND_COPIED_HANDLER_NODES;
    for (const h of page?.handlerShapes || []) {
      if (h.nodeCount < min) continue;
      const shape = resolvedShape(h.shape, binding);
      const owner = first.get(shape);
      if (!owner) first.set(shape, { key, h });
      else if (owner.key !== key) {
        page.findings.push(finding(QUALITY_RULES.duplicateHandlerAcrossPages, "handlers", h.line,
          `the \`${h.name}\` handler copies the one on page \`${owner.key}\` (line ${owner.h.line}) — move it into a module both pages import`));
      }
    }
  }
}

// What one module body declares: its imports (by factory argument), its named functions, its record ids, its
// exports, and the member reads and calls the other checks need.
function moduleFacts(name, src) {
  const mod = parseDefineModule(src, { locations: true });
  if (mod.error) return { name, error: mod.error };
  // The bounded walk first: a body it refuses is never handed to the recursive helper walk.
  const facts = treeFacts(mod.factory.body);
  if (facts.truncated) return { name, error: "the body is too large or too deeply nested to read" };
  const functions = [];
  collectNamedFunctions(mod.factory.body, functions);
  return { name, factory: mod.factory, returned: mod.returned, deps: mod.deps, argOf: argBindings(mod.factory.params, mod.deps), functions, ...facts,
    exports: exportedNames(mod.returned, functions) };
}

const argBindings = (params, deps) => new Map(params.map((p, i) => [p.type === "Identifier" ? p.name : null, deps[i]]).filter(([n, d]) => n && d));

// Where a name is handed on whole — an argument, a returned or assigned value, an alias, an array element or property
// value: a module object handed on may have any of its exports used where it lands.
const HANDED_ON = {
  CallExpression: (n) => n.arguments, NewExpression: (n) => n.arguments, ReturnStatement: (n) => [n.argument],
  AssignmentExpression: (n) => [n.right], ArrayExpression: (n) => n.elements, SpreadElement: (n) => [n.argument],
  Property: (n) => [n.value], VariableDeclarator: (n) => (n.id.type === "Identifier" ? [n.init] : []),
};

// One bounded walk: record ids, `obj.prop` reads and `const { prop } = obj` destructuring (as prop -> object names),
// names handed on whole, and calls (as callee path -> root name -> count).
function treeFacts(root) {
  const guids = [], members = new Map(), handedOn = new Set(), calls = new Map();
  const read = (prop, obj) => {
    if (!members.has(prop)) members.set(prop, new Set());
    members.get(prop).add(obj);
  };
  const { truncated } = walkAstBounded(root, (node) => {
    if (node.type === "Literal" && typeof node.value === "string" && GUID_RE.test(node.value)) guids.push({ value: node.value.toLowerCase(), line: lineOf(node) });
    for (const [prop, obj] of memberReadsOf(node)) read(prop, obj);
    for (const v of HANDED_ON[node.type]?.(node) || []) if (v?.type === "Identifier") handedOn.add(v.name);
    if (node.type === "CallExpression") countCall(calls, node.callee);
  });
  return { guids, members, handedOn, calls, truncated };
}

// The [prop, object] pairs one node reads: `obj.prop`, or each key of `const { a, b } = obj`.
function memberReadsOf(node) {
  if (node.type === "MemberExpression" && !node.computed && node.object.type === "Identifier" && node.property.type === "Identifier") {
    return [[node.property.name, node.object.name]];
  }
  if (node.type === "VariableDeclarator" && node.id.type === "ObjectPattern" && node.init?.type === "Identifier") {
    return node.id.properties.filter((p) => p.type === "Property" && staticPropKey(p)).map((p) => [staticPropKey(p), node.init.name]);
  }
  return [];
}

function countCall(calls, callee) {
  const c = calleeOf(callee);
  if (!c) return;
  if (!calls.has(c.path)) calls.set(c.path, new Map());
  calls.get(c.path).set(c.root, (calls.get(c.path).get(c.root) || 0) + 1);
}

// `a.b.c(...)` as its root name `a` and its path `.b.c`.
function calleeOf(callee) {
  const parts = [];
  let n = callee;
  while (n?.type === "MemberExpression" && !n.computed && n.property.type === "Identifier") { parts.unshift(n.property.name); n = n.object; }
  return n?.type === "Identifier" && parts.length >= 2 ? { root: n.name, path: "." + parts.join(".") } : null;
}

// `return { a, b: fn, c() {} }`: each exported name with the function it exports, when it is one.
function exportedNames(returned, functions) {
  if (returned?.type !== "ObjectExpression") return [];
  const byName = new Map(functions.map((f) => [f.name, f]));
  return returned.properties.filter((p) => p.type === "Property").map((p) => {
    const name = staticPropKey(p);
    return name ? { name, line: lineOf(p), fn: exportedFunction(p.value, byName) } : null;
  }).filter(Boolean);
}

// The function an export names: a function declared in the module (`{ init }`), or one written in place.
function exportedFunction(value, byName) {
  if (value.type === "Identifier") return byName.get(value.name)?.fn || null;
  return isFunction(value) ? value : null;
}

// A function in one module whose body is a copy of one declared earlier — in another module, or on a page. Returns
// the function nodes of every pair it reported, both sides: a node, never a name, so two functions of one name in
// a module stay apart.
function reportModuleCopies(read, byPage, report) {
  const first = new Map();
  const reported = [];
  for (const m of read) {
    for (const f of m.functions.filter((x) => !x.nested && x.nodeCount >= MIN_DUPLICATE_FUNCTION_NODES)) {
      const owner = first.get(f.shape);
      if (!owner) first.set(f.shape, { m, f });
      else if (owner.m !== m) {
        reported.push(f.fn, owner.f.fn);
        report(m.name, QUALITY_RULES.duplicateAcrossModules, f.line,
          `\`${f.name}\` of \`${m.name}\` copies \`${owner.f.name}\` of \`${owner.m.name}\` (line ${owner.f.line}) — keep one and import it`);
      }
    }
  }
  for (const page of byPage.values()) {
    for (const h of page?.helpers || []) {
      const owner = first.get(h.shape);
      if (owner) page.findings.push(finding(QUALITY_RULES.duplicateAcrossModules, h.section, h.line,
        `\`${h.name}\` copies \`${owner.f.name}\` of \`${owner.m.name}\` — call the module's function`));
    }
  }
  return reported;
}

// Code in one module that is code of another module with other values (nearcopy.mjs): a function, or a run of its
// statements. An exact copy is left to `reportModuleCopies`. Returns the nodes of the functions that hold either side
// of every pair it reported.
function reportNearCopies(read, report) {
  const reported = [];
  const shapeOf = new Map(read.flatMap((m) => m.functions.map((f) => [f.fn, f.shape])));
  const exact = (a, b) => shapeOf.has(a) && shapeOf.get(a) === shapeOf.get(b);
  for (const { copy, original } of nearCopies(read, exact)) {
    const what = copy.whole && original.whole
      ? wholeFunctionAt(copy) + " is " + wholeFunctionAt(original)
      : linesOfFunctionAt(copy) + " repeat " + linesOfFunctionAt(original);
    reported.push(copy.owner, original.owner);
    report(copy.module, QUALITY_RULES.duplicateAcrossModules, copy.from,
      `${what} with other values — keep one function in the shared module that takes those values as parameters, and call it from both`);
  }
  return reported;
}

// A module function that does what an export of a shared module does (nearcopy.mjs). A module is shared unless it is
// a page's own module: a run page's `<PageSchema>Module`, or - with one page in hand, whose siblings are unknown - a
// module named like one (`…Page…Module`). A module another module imports is shared whatever its name. How many
// pages import a module says nothing here: a shared module only one page imports so far is still shared.
// `skip(fn)` says whether a copy check already reported that function node.
function reportReimplementedExports(read, pageModules, wholeRun, skip, report) {
  const importedByModule = new Set(read.flatMap((m) => m.deps));
  const ownModule = (name) => pageModules.has(name) || (!wholeRun && /Page\w*Module$/.test(name));
  const isShared = (name) => importedByModule.has(name) || !ownModule(name);
  // Only a module's own dependencies are bindings of its factory: a module it reaches through another one exposes no
  // more than that one returns, so the module is told to import the shared module itself.
  const depsOf = new Map(read.map((m) => [m.name, m.deps]));
  for (const { copy, original } of reimplementedExports(read, isShared, skip)) {
    const how = (depsOf.get(copy.module) || []).includes(original.module) ? "call it" : `import ${codeName(original.module)} and call it`;
    report(copy.module, QUALITY_RULES.sharedExportReimplemented, copy.line,
      `${codeName(copy.fnName)} of ${codeName(copy.module)} (line ${copy.line}) does what ${codeName(original.module + "." + original.name)}`
      + ` (line ${original.line}) does — ${how} instead of writing it again`);
  }
}

// One block written out in two or more functions of one module with other values (nearcopy.mjs): one finding per
// group, on its first function.

const codeName = (s) => "`" + s + "`";
const fnLabel = (w) => codeName(w.fnName || "(anonymous)");
const wholeFunctionAt = (w) => `${fnLabel(w)} of ${codeName(w.module)} (lines ${w.from}-${w.to})`;
const linesOfFunctionAt = (w) => `lines ${w.from}-${w.to} of ${fnLabel(w)} in ${codeName(w.module)}`;

// What one module declares that another may declare again, keyed so that a copy under another name still matches:
// a record id by the id; a list of literals by its values, as a set (`["A", "B"]` and `new Set(["B", "A"])` are one
// value); a string by its value and the kind of thing its name says it is, the last word of the name
// (`HISTORY_DATA_SOURCE` and `NOTE_HISTORY_DATA_SOURCE` are one data source, while `CONTRACT_ENTITY` and
// `CHILD_CONTRACT_COLUMN` are an entity and a column that happen to share a name); a number or a boolean by its name
// and value, because a small number means nothing without its name (`AGGREGATION_COUNT = 1` and
// `COMPARISON_IS_NULL = 1` are two values).
function declaredValuesOf(m) {
  const constants = literalConstantsOf(m.factory.body)
    .filter((c) => c.value !== "" && ![c.value, ...(c.list || [])].some(isGuidString));
  return [...m.guids.map((g) => ({ key: g.value, text: g.value, line: g.line })),
    ...constants.map((c) => ({ key: constantValueKey(c), name: c.name, text: `${c.name} = ${c.raw}`, line: c.line }))];
}

const isGuidString = (v) => typeof v === "string" && GUID_RE.test(v);

// A list of strings is one value as a set; a list that holds a number or a boolean, like a single number, keeps its
// name. Each element keeps its type: `[1, 2]` and `["1", "2"]` are two values.
function constantValueKey(c) {
  if (c.list?.every((v) => typeof v === "string")) return "list:" + JSON.stringify(c.list.map((v) => JSON.stringify(v)).sort());
  return typeof c.value === "string" ? `string:${kindOf(c.name)}:${JSON.stringify(c.value)}` : `${c.name} = ${c.raw}`;
}

// The kind of value a constant's name says it holds, upper case: its last word (`NOTE_HISTORY_DATA_SOURCE` and
// `historyDataSource` are `SOURCE`), or its last two words when the last one says nothing about the kind
// (`ENTITY_NAME` is `ENTITY_NAME` and `PARENT_COLUMN_NAME` is `COLUMN_NAME`: an entity and a column, two values).
const GENERIC_NAME_WORDS = new Set(["NAME", "KEY", "CODE", "VALUE", "ID", "TEXT"]);
function kindOf(name) {
  const words = name.split(/_|(?=[A-Z][a-z])/).filter(Boolean).map((w) => w.toUpperCase());
  if (!words.length) return name.toUpperCase();
  const last = words.length - 1;
  return GENERIC_NAME_WORDS.has(words[last]) && last > 0 ? words[last - 1] + "_" + words[last] : words[last];
}

// A record id or a constant's value declared in two or more modules, also under another name: one finding, on the
// record of the second module, naming the first declaration and every other one with the name it has there.
function reportSharedValues(read, report) {
  const where = new Map();
  for (const m of read) {
    for (const d of declaredValuesOf(m)) {
      if (!where.has(d.key)) where.set(d.key, new Map());
      if (!where.get(d.key).has(m.name)) where.get(d.key).set(m.name, d);
    }
  }
  for (const mods of where.values()) {
    if (mods.size < 2) continue;
    const [first, second] = [...mods.values()];
    const [, secondModule] = [...mods.keys()];
    const renamed = (d) => (d.name && d.name !== first.name ? ", as " + codeName(d.name) : "");
    const list = [...mods].map(([n, d]) => `${codeName(n)} (line ${d.line}${renamed(d)})`).join(", ");
    report(secondModule, QUALITY_RULES.sharedValueInTwoModules, second.line,
      `${codeName(first.text)} is declared in ${list} — keep it in the shared module and import it`);
  }
}

// The callers a finding names; more are counted.
const LISTED_CALLERS = 3;

// The primary data source a page model declares, as a list. The page optimizer hands the model as source text.
function primaryNamesOf(modelConfig) {
  const names = [];
  if (typeof modelConfig !== "string") names.push(modelConfig?.primaryDataSourceName);
  else {
    const root = parseJsExpression(modelConfig);
    if (root) walkAstBounded(root, (n) => { if (n.type === "Property" && staticPropKey(n) === "primaryDataSourceName") names.push(n.value.value); });
  }
  return names.filter((n) => typeof n === "string" && n);
}

const markUnreadable = (page, section) => { if (!page.unreadable.includes(section)) page.unreadable.push(section); };

// A value of a page model: the object itself, or what its source text writes as plain literals.
function modelValue(model) {
  return typeof model === "string" ? plainValue(parseJsExpression(model)) : model;
}

function plainValue(node, depth = 0) {
  if (!node || depth > MAX_MODEL_DEPTH) return undefined;
  if (node.type === "Literal") return node.value;
  if (node.type === "ArrayExpression") return node.elements.map((e) => plainValue(e, depth + 1));
  if (node.type !== "ObjectExpression") return undefined;
  return Object.fromEntries(node.properties.filter((p) => staticPropKey(p) !== null).map((p) => [staticPropKey(p), plainValue(p.value, depth + 1)]));
}
const MAX_MODEL_DEPTH = 40;

// The data sources a page model declares, each with its object, null for one no list of the page shows.
function dataSourcesOf(page) {
  const attributes = Object.values(modelValue(page?.viewModelConfig)?.attributes || {});
  const shown = new Set(attributes.filter((a) => a?.isCollection).map((a) => a.modelConfig?.path));
  return Object.entries(modelValue(page?.modelConfig)?.dataSources || {}).map(([name, ds]) => [name, (shown.has(name) && ds?.config?.entitySchemaName) || null]);
}

// The object of each list data source of the pages a source serves. A name that is no list on one of them, or a list of
// another object, says nothing about the code they share. Neither does a name in `except`.
function listsOf(sourcesOfPages, except) {
  const objects = new Map();
  for (const [name, object] of sourcesOfPages.flat()) objects.set(name, new Set([...(objects.get(name) || []), object]));
  return new Map([...objects].filter(([name, all]) => all.size === 1 && !all.has(null) && !except.includes(name)).map(([name, [object]]) => [name, object]));
}

// The reloads that lose the record of a page or the rows of a list, on the page or the module that writes them.
function reportReloads(byPage, pages, bindings, read, report) {
  const keys = Object.keys(pages);
  const models = new Map(keys.map((key) => [key, { primaryNames: primaryNamesOf(pages[key]?.modelConfig), dataSources: dataSourcesOf(pages[key]) }]));
  // Every page has a primary data source, mostly under one name: in a module that is no page's own, that name can be
  // the one of any page.
  const ownModules = new Set(keys.map((key) => pageSchemaOf(pages[key]) + "Module"));
  const servedBy = (pageKeys, shared = false) => {
    const primaryNames = pageKeys.flatMap((key) => models.get(key).primaryNames);
    return { primaryNames, lists: listsOf(pageKeys.map((key) => models.get(key).dataSources), shared ? [DEFAULT_PRIMARY_SOURCE, ...primaryNames] : []) };
  };
  const sections = keys.flatMap((key) => (byPage.get(key)?.asts || []).map(({ section, ast }) => ({ root: ast, deps: bindings.get(key) || new Map(),
    ...servedBy([key]), unread: () => markUnreadable(byPage.get(key), section), place: (line) => `page ${codeName(key)} ${section} line ${line}`,
    file: (rule, line, text) => byPage.get(key).findings.push(finding(rule, section, line, text)) })));
  const modules = read.map((m) => ({ moduleName: m.name, root: m.factory.body, returned: m.returned, deps: m.argOf,
    ...servedBy(keys.filter((key) => byPage.get(key)?.modules?.includes(m.name)), !ownModules.has(m.name)), place: (line) => `${codeName(m.name)} line ${line}`, file: (rule, line, text) => report(m.name, rule, line, text) }));
  const run = readRun([...sections, ...modules]);
  reportRecordReloads(run);
  reportListReloads(run);
}

// A reload of a page's primary data source that loses its parameters (reload-rules.mjs), once per request, with the
// calls that lead to it.
function reportRecordReloads(run) {
  const { reloads, unread } = recordReloads(run);
  for (const source of unread) source.unread?.();
  for (const { source, line, names, callers } of reloads) {
    const more = callers.length > LISTED_CALLERS ? ` and ${callers.length - LISTED_CALLERS} more` : "";
    const passedBy = callers.length ? `; called from ${callers.slice(0, LISTED_CALLERS).join(", ")}${more}` : "";
    source.file(QUALITY_RULES.recordReloadLosesParameters, line, `${codeName("crt.LoadDataRequest")} reloads ${names.map(codeName).join(", ")} without ${codeName("useLastLoadParameters: true")}, so the page reads the first record`
      + ` of its object and saves into it — add it to the request's ${codeName("config")}, or send ${codeName("refreshDataConfig")} with ${codeName("RefreshSpecific")}${passedBy}`);
  }
}

// A reload of a list after its rows were updated (list-reload-rules.mjs), once per place and list.
function reportListReloads(run) {
  for (const { source, line, list, object, updatedAt } of listReloadsAfterUpdate(run)) {
    source.file(QUALITY_RULES.listReloadAfterRowUpdate, line, `the list ${codeName(list)} is reloaded after ${codeName("sdk.Model")} updated rows of ${codeName(object)} (${updatedAt}), and the page reads those rows again by itself`
      + ` — the reload is aborted and the list can lose its rows; remove the reload, ${codeName("useLastLoadParameters")} does not help`);
  }
}

// Every source that may use a module's exports or make a call: the page code sections (the ASTs the page lint already
// parsed) and the modules, each with its local names for its imports. A page without `args` has no names
// (`bound: null`): then any `x.<export>` counts as a use, which can only hide an unused export, never invent one.
function importerFacts(pages, byPage, bindings, read) {
  const out = [];
  for (const key of Object.keys(pages)) {
    for (const { ast } of byPage.get(key)?.asts || []) out.push({ name: null, page: key, bound: bindings.get(key), ...treeFacts(ast) });
  }
  for (const m of read) out.push({ name: m.name, bound: m.argOf, members: m.members, handedOn: m.handedOn, calls: m.calls });
  return out;
}

// Whether a source uses export `prop` of module `name`: reads it through a name bound to the module (or any name,
// when the source has no names), or hands a name bound to the module on whole.
function usesExport(s, name, prop) {
  if (!s.bound) return s.members.has(prop);
  const boundTo = (obj) => s.bound.get(obj) === name;
  return [...(s.members.get(prop) || [])].some(boundTo) || [...s.handedOn].some(boundTo);
}

function reportUnusedExports(read, importers, report) {
  for (const m of read) {
    for (const ex of m.exports) {
      if (importers.some((s) => s.name !== m.name && usesExport(s, m.name, ex.name))) continue;
      report(m.name, QUALITY_RULES.unusedModuleExport, ex.line, `\`${ex.name}\` of \`${m.name}\` is exported but no page or module uses it — remove it from the exports`);
    }
  }
}

// A module function that only FORWARDS one call: its body is that one call, and every argument is built from its
// own parameters with no literal in it (`(r) => sdk.X.process(r)`, `process(Object.assign(config, { … }))`). A
// one-call function with fixed arguments (`process({ type: "crt.LoadDataRequest" })`) does one specific thing, so it
// wraps nothing. The call's root is the module it names (`@creatio-devkit/common` for `sdk`); a root the function
// takes as a parameter can be any module, so that path must name the API precisely (three segments or more).
function wrappedCallOf(fn, argOf) {
  const call = singleCallOf(fn);
  const c = call && calleeOf(call.callee);
  if (!c) return null;
  const params = new Set(fn.params.flatMap((p) => [...bindingNames(p)]));
  const forwards = call.arguments.length > 0 && call.arguments.every((a) => !hasLiteral(a) && [...referencedNames(a)].some((n) => params.has(n)));
  if (!forwards) return null;
  if (params.has(c.root)) return c.path.split(".").length > 3 ? { path: c.path, root: "*" } : null;
  return { path: c.path, root: argOf.get(c.root) ?? `local:${c.root}` };
}

function singleCallOf(fn) {
  let expr = fn.body;
  if (fn.body.type === "BlockStatement") {
    if (fn.body.body.length !== 1) return null;
    const st = fn.body.body[0];
    if (st.type === "ReturnStatement") expr = st.argument;
    else if (st.type === "ExpressionStatement") expr = st.expression;
    else return null;
  }
  if (expr?.type === "AwaitExpression") expr = expr.argument;
  return expr?.type === "CallExpression" ? expr : null;
}

function hasLiteral(node) {
  let found = false;
  walkAstBounded(node, (n) => { if (n.type === "Literal" && n.value !== null && typeof n.value !== "boolean") found = true; });
  return found;
}

// One wrapper per call, the one to reuse: an exported one first, then one in a shared module.
function chosenWrappers(read, ownModules) {
  const all = read.flatMap((m) => m.functions.filter((f) => !f.nested).map((f) => ({ m, f, wrap: wrappedCallOf(f.fn, m.argOf),
    exported: m.exports.some((ex) => ex.fn === f.fn), shared: !ownModules.has(m.name) }))).filter((w) => w.wrap);
  const rank = (w) => (w.exported ? 0 : 2) + (w.shared ? 0 : 1);
  return [...groupBy(all, (w) => w.wrap.path + "|" + w.wrap.root).values()].map((group) => group.slice().sort((a, b) => rank(a) - rank(b))[0]);
}

// How many times a source makes the wrapped call itself: the same path on a root bound to the same module (any
// root, for a wrapper that takes its root as a parameter). A source without names cannot tell its roots apart, so
// only the any-root wrappers are matched there.
function directCalls(s, w) {
  let n = 0;
  for (const [root, count] of s.calls.get(w.wrap.path) || []) {
    if (w.wrap.root === "*" || s.bound?.get(root) === w.wrap.root) n += count;
  }
  return n - (s.name === w.m.name ? 1 : 0);
}

function reportInlinedWrappers(read, importers, report, ownModules, byPage) {
  for (const w of chosenWrappers(read, ownModules)) {
    for (const s of importers) {
      const n = directCalls(s, w);
      if (n >= 1) fileInlinedCall(w, s, n, report, byPage);
    }
  }
}

// A module's finding goes to the module record; a page's to the page itself.
function fileInlinedCall(w, s, n, report, byPage) {
  const how = w.exported || s.name === w.m.name ? "call it" : "export it and call it";
  const who = s.name ? `\`${s.name}\`` : "the page";
  const text = `${who} calls \`${w.wrap.path.slice(1)}\` ${n} time(s) directly although \`${w.m.name}.${w.f.name}\` wraps it — ${how}`;
  if (s.name) report(s.name, QUALITY_RULES.wrappedCallInlined, 0, text);
  else byPage.get(s.page)?.findings.push(finding(QUALITY_RULES.wrappedCallInlined, "handlers", 0, text));
}

// The manual check a Designer-fragile read-only binding needs, as the `Code quality` row states it.
export const DESIGNER_READONLY_CHECK = QUALITY_ROW_RULES.find((r) => r.rule === QUALITY_RULES.designerReadonlyBinding).manualCheck;
