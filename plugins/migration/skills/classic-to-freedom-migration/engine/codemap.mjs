// THE PAGE CODE MAP: what a built Freedom page's handler code looks like, measured instead of re-read.
//
// A page is built by one task after another, each in a fresh context. Without a map, the next writer either
// re-reads the whole page body or adds its code beside code it never saw: a measured relay-built page had 11–15
// writers, handlers of up to 390 lines and eight copies of the same helper, one per writer. The map gives the next
// writer the facts it needs to own the page — which handlers exist, how long they are, which helpers are already
// defined and where — in a few hundred tokens, and the same findings feed the blocking `Page code` row of
// `--verify` (designspec.mjs `resolvePageCodeVk`), so the writer and the gate measure the same thing.
//
// Input: the page's handler SOURCE as clio `get-page` returns it in `bundle.handlers` (a JS array literal of
// `{ request, handler }` entries), and optionally `bundle.viewConfig`, which is where a button sends a request.
// Parsed with the engine's integrity-checked acorn and walked with its bounded walker; never executed. A function too
// long, a helper declared twice and a request nobody sends are clio's page lint's findings (`clio lint-page`, run on
// the page's `body.js`), so the map, this row and the save-time warning agree.
//
// CLI: `node engine/codemap.mjs <file> [--page <key>]` prints the map. `<file>` is a saved `get-page` response, a
// `built.json` (the page is `--page`, default `main`), or the raw handler source. A get-page response read from
// `.clio-pages/<Schema>/` takes the `body.js` beside it for clio's lint. The page is read the way `--verify` reads it.
// Exit 0 = no findings, 2 = findings or clio's page lint did not run, 1 = the input could not be read or parsed.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { getAcornParse, walkAstBounded, staticPropKey, isFnNode, parseDefineModule } from "./engine.mjs";
import { bundleDeps } from "./conventions.mjs";
import { lintRunQuality, runModuleLint, runQualityOf, QUALITY_RULES, MODULE_BODY_RULES, PAGE_CODE_RULES } from "../../_page-quality/engine/quality.mjs";
import { CLIO_SYNTAX_ERROR, clioGapOf } from "../../_page-quality/engine/clio-lint.mjs";
import { firstErrorLine } from "./diagnostics.mjs";
import path from "node:path";
import { moduleNameOf } from "./reads.mjs";
// designspec.mjs imports this module for the verify row; neither module uses the other's exports while it loads,
// so the cycle is safe, and the CLI below reads the page exactly the way `--verify` does.
import { verifyCtx, esc, requestsSentElsewhere } from "./designspec.mjs";

const linesOf = (n) => (n?.loc ? n.loc.end.line - n.loc.start.line + 1 : 0);

// A named function inside a handler: `function idOf() {}`, `const idOf = () => …`, `let idOf = function () {}`.
function namedFunctionOf(n) {
  if (n.type === "FunctionDeclaration" && n.id?.name) return { name: n.id.name, fn: n };
  if (n.type === "VariableDeclarator" && n.id?.type === "Identifier" && isFnNode(n.init)) return { name: n.id.name, fn: n.init };
  return null;
}

// One `{ request, handler }` entry of the handlers array; `declared` is false when the request is not a literal.
function handlerEntryOf(el, i) {
  if (el?.type !== "ObjectExpression") return null;
  let request = null, fn = null;
  for (const p of el.properties || []) {
    const key = p.type === "Property" ? staticPropKey(p) : null;
    if (key === "request" && p.value?.type === "Literal" && typeof p.value.value === "string") request = p.value.value;
    if (key === "handler" && isFnNode(p.value)) fn = p.value;
  }
  return { request: request ?? `#${i + 1}`, declared: request !== null, fn };
}

// The text of a string literal or of a template literal with no substitutions; null for anything else.
function staticString(n) {
  if (n?.type === "Literal" && typeof n.value === "string") return n.value;
  if (n?.type === "TemplateLiteral" && !n.expressions.length) return n.quasis[0]?.value.cooked ?? null;
  return null;
}

// The calls that dispatch a request: `request.$context.executeRequest({ type })` and
// `sdk.HandlerChainService.instance.process({ type })`.
const DISPATCH_CALLS = new Set(["executeRequest", "process"]);
// The static `type` of the request a dispatch call sends, or null when `n` is no such call.
function dispatchedType(n) {
  if (n.type !== "CallExpression") return null;
  const callee = n.callee?.type === "MemberExpression" ? n.callee.property : n.callee;
  const name = callee?.type === "Identifier" ? callee.name : null;
  const arg = n.arguments?.[0];
  if (!DISPATCH_CALLS.has(name) || arg?.type !== "ObjectExpression") return null;
  const typeProp = arg.properties.find((p) => p.type === "Property" && staticPropKey(p) === "type");
  return typeProp ? staticString(typeProp.value) : null;
}

// One walk per handler: the helpers it defines and every string it mentions — a request is SENT when its name appears
// in a handler (`executeRequest({ type: "usr.X" })`, or a template literal with no substitutions, `` `usr.X` ``) or in
// the view.
function handlerFacts(entry) {
  const helpers = new Set(), literals = new Set(), sends = new Set();
  const walk = entry.fn ? walkAstBounded(entry.fn.body, (n) => {
    const text = staticString(n);
    if (text != null) literals.add(text);
    const dispatched = dispatchedType(n);
    if (dispatched != null) sends.add(dispatched);
    const named = namedFunctionOf(n);
    if (named) helpers.add(named.name);
  }) : { truncated: false };
  // A handler naming its OWN request (`request.type === "usr.X"`, a log line, a plain `{ type: "usr.X" }` object) does
  // not send it; a dispatch call with that type in its body does (a relay to another page's context).
  if (entry.declared && !sends.has(entry.request)) literals.delete(entry.request);
  return { request: entry.request, lines: linesOf(entry.fn), helpers: [...helpers].sort((x, y) => x.localeCompare(y)),
    literals, truncated: walk.truncated };
}

// The request names the view sends: `clicked: { request: "usr.X" }` and every other `request` value in the tree.
export function viewRequests(viewConfig) {
  const out = new Set();
  const visit = (v) => {
    if (Array.isArray(v)) { v.forEach(visit); return; }
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      if ((k === "request" || k === "type") && typeof x === "string") out.add(x);
      else visit(x);
    }
  };
  visit(viewConfig);
  return out;
}

// The `{ request, handler }` entries of a non-empty handlers source as `{ entries }`, or `{ error }` when it does not
// parse as a handlers array.
function handlerEntries(text) {
  let expr;
  try { expr = getAcornParse()(`(${text}\n)`, { ecmaVersion: "latest", sourceType: "script", locations: true }).body[0]?.expression; }
  catch (e) { return { error: `the handler source does not parse: ${String(e?.message || e)}` }; }
  if (expr?.type !== "ArrayExpression") return { error: "the handler source is not an array of `{ request, handler }` entries" };
  return { entries: expr.elements.map(handlerEntryOf).filter(Boolean) };
}
// THE REQUESTS A PAGE SENDS: every string its handlers mention, bar each handler's own `request:` name
// (`handlerFacts`), and every request its view sends. A page's own declaration is not a send, so two pages that each
// declare a request nobody sends do not credit each other.
const sentBy = (handlers, viewConfig) => new Set([...handlers.flatMap((h) => [...h.literals]), ...viewRequests(viewConfig)]);
// The same set for another page of the payload. A handler source that does not parse sends nothing here; its own
// `Page code` row reports the parse failure.
export function pageSentRequests(handlersSrc, viewConfig = null) {
  const text = String(handlersSrc ?? "").trim();
  const { entries = [] } = text ? handlerEntries(text) : {};
  return sentBy(entries.map(handlerFacts).filter((h) => !h.truncated), viewConfig);
}

// The handler map. `{ error }` when the source cannot be read as a handlers array; otherwise each handler's request,
// length and the helpers it defines. Pure: no file system, no stand. The findings are clio's (`pageCodeFindings`).
export function analyzePageCode(handlersSrc) {
  const text = String(handlersSrc ?? "").trim();
  if (!text) return { handlers: [], findings: [] };
  const { entries, error } = handlerEntries(text);
  if (error) return { error };
  const handlers = entries.map(handlerFacts);
  if (handlers.some((h) => h.truncated)) return { error: "a handler is too large or too deeply nested to analyse — split it" };
  return { handlers: handlers.map(({ request, lines, helpers }) => ({ request, lines, helpers })), findings: [] };
}

// The `Page code` findings of one page: clio's function-too-long, duplicate-function-in-page and
// request-without-sender, in the page's body and in the modules it imports. A request another built page sends (its
// mini page, a child page) is sent, so it is no finding here. `page` is the run's lint of the page (`runQualityOf`).
export function pageCodeFindings(page, sentElsewhere = new Set()) {
  return (page?.findings || []).filter((f) => PAGE_CODE_RULES.includes(f.rule))
    .filter((f) => f.rule !== QUALITY_RULES.requestWithoutSender || !sentElsewhere.has(f.request))
    .map((f) => ({ ...f, where: f.module ? `${f.module} › line ${f.line}` : `${f.section || "body"} line ${f.line}` }));
}

export const findingCount = (a) => a.findings.length;

// Why clio's page lint does not vouch for the page's code, or null when it read the body whole: no result to read
// (`clioGapOf`), or a body clio could not parse. clio exits 0 on a body it cannot parse and reports `syntax-error`; the
// rest of its rules did not run on that body, so its silence is no pass. `page` is the run's lint of the page
// (`runQualityOf`), `result` clio's result for it (`run.clio`).
export function pageCodeGapOf(page, result) {
  const gap = clioGapOf(result);
  if (gap || !page?.unreadable?.includes("body")) return gap;
  const error = (result.findings || []).find((f) => f.rule === CLIO_SYNTAX_ERROR && !f.module);
  // clio's message names the error, then repeats the advice this text gives: its first sentence is kept.
  const reason = error ? firstErrorLine(error.text).replace(/\.(?:\s.*)?$/, "") : "";
  const where = error ? ` (line ${error.line}: ${reason})` : "";
  return { kind: "unparsed", text: `clio's page lint could not parse the page's \`body.js\`${where}, so it did not check the page's code — fix the body, save it, and read the page again with get-page` };
}

// What a page's imported modules leave unmeasured, or null: a module whose source was not supplied, or one that does
// not parse. The `Page code` row and the code map both hold on it, each naming where its modules come from: `how` is
// `{ missing, fileOf(name), reparse }`. `page` is the run's lint of the page (`runQualityOf`).
export function moduleGapText(page, how, escape = String) {
  const parts = [];
  if (page?.unreadModules?.length) {
    parts.push(`imports ${page.unreadModules.map((n) => "`" + escape(String(n)) + "`").join(", ")}, whose source ${how.missing}`);
  }
  if (page?.unparsedModules?.length) {
    parts.push(`${page.unparsedModules.map(how.fileOf).join(", ")} does not parse, so that module and the modules it imports were not measured — ${how.reparse}`);
  }
  return parts.length ? parts.join("; ") : null;
}

// The findings as short phrases — the verify row's text and the map's summary say the same thing. `escape` is the
// caller's Markdown escaping for names taken from the page body (designspec.mjs `esc`).
export function findingPhrases(a, escape = String) {
  return a.findings.map((f) => `\`${escape(f.where)}\` (${f.rule}): ${escape(firstSentence(f.text))}`);
}
const firstSentence = (text) => {
  const m = /^.*?[.;](?=\s|$)/.exec(String(text || ""));
  return (m ? m[0].slice(0, -1) : String(text || "")).trim();
};

// THE RUN'S MODULES, as the map shows them: the checks that look across pages and modules (a page with no module of
// its own, a handler copied between pages, a function or record id in two modules, an unused export, a call a module
// already wraps). `null` when the input has no module bodies, so the map says it did not look rather than "none".
export const RUN_MODULE_RULES = Object.freeze([QUALITY_RULES.pageWithoutModule, QUALITY_RULES.duplicateHandlerAcrossPages, ...MODULE_BODY_RULES]);
export function runModuleFindings(root, pageKey, modules) {
  if (!modules || typeof modules !== "object") return null;
  const wholeRun = !!(root?.pages && typeof root.pages === "object");
  const pages = wholeRun ? root.pages : { [pageKey]: root };
  // One page in hand: a finding is the builder's only when it touches a module the page owns or imports, directly
  // or through those modules. Two unrelated modules elsewhere in the folder are not this page's to fix.
  const reach = wholeRun ? null : importClosure(root, modules);
  const out = [];
  const run = lintRunQuality(pages, modules, new Set(), wholeRun);
  for (const key of new Set([...run.keys(), ...run.modules.keys()])) out.push(...pageModuleFindings(key, run.get(key), runModuleLint(run, key), reach));
  return { modules: Object.keys(modules).length, findings: out, wholeRun };
}

// One page's run-module findings and unreadable modules. With `reach` (one page in hand), a module finding counts
// only when it names a module the page reaches.
function pageModuleFindings(key, lint, moduleLint, reach) {
  const touches = (f) => !reach || !f.section?.startsWith("module ")
    || [...reach].some((n) => f.section === `module ${n}` || f.text.includes(`\`${n}\``));
  return [
    ...[...(lint?.findings || []), ...moduleLint.findings].filter((f) => RUN_MODULE_RULES.includes(f.rule) && touches(f)).map((f) => ({ page: key, ...f })),
    ...moduleLint.unreadable.map((u) => ({ page: key, rule: "unreadable", text: `${u} could not be parsed` })),
  ];
}

// The modules one page reaches: its own `<PageSchema>Module`, its imports, and theirs.
// A Set visits what is added to it during the loop, so one pass follows the imports to the end.
function importClosure(entry, modules) {
  const reach = new Set(bundleDeps(entry) || []);
  if (typeof entry?.schemaName === "string") reach.add(entry.schemaName + "Module");
  for (const name of reach) {
    const parsed = typeof modules[name] === "string" ? parseDefineModule(modules[name]) : null;
    // An unreadable module adds no imports; lintRunQuality reports it.
    if (parsed && !parsed.error) for (const dep of parsed.deps || []) reach.add(dep);
  }
  return reach;
}

// The map's first line: a gap (the code was not read whole) comes before any count, so a map with a gap never says
// "No findings".
function codeMapHeadline(gap, n) {
  if (gap) {
    const tail = n ? `; ${n} finding(s) in the code read so far:` : ".";
    return `**Not checked: ${gap}** — the \`Page code\` row of \`--verify\` holds until it is${tail}`;
  }
  if (n) return `**${n} finding(s) to clear before this task closes** — the \`Page code\` row of \`--verify\` checks the same:`;
  return "**No findings** — the `Page code` row of `--verify` will pass on this body.";
}

export function renderCodeMap(a, pageKey = "page", escape = String, run = null) {
  const code = (s) => `\`${escape(s)}\``;
  const L = [`# ${escape(pageKey)} — code map (derived from the page body; do not edit)`, "", codeMapHeadline(a.gap, findingCount(a)),
    ...findingPhrases(a, escape).map((p) => `- ${p}`),
    "", "## Handlers", "", "| # | Request | Lines | Helpers it defines |", "|---|---|---|---|"];
  a.handlers.forEach((h, i) => L.push(`| ${i + 1} | ${code(h.request)} | ${h.lines} | ${h.helpers.map(code).join(", ") || "—"} |`));
  L.push("", "## The run's modules", "");
  if (!run) L.push("Not checked: the input carries no module bodies. Pass `--modules <dir>` (a folder of `<Module>.js` files, or `.clio-pages` with each module's `body.js`) or a `built.json` with `modules`.");
  else if (!run.findings.length) L.push(`**No findings** across ${run.modules} module(s): every page with handlers has its own module and nothing is declared twice${run.wholeRun ? ", every export is used" : ""}.`);
  else {
    L.push(`**${run.findings.length} finding(s)** across ${run.modules} module(s) — the \`Code quality\` rows of \`--verify\` hold the same:`);
    for (const f of run.findings) L.push(`- ${code(f.page)} · ${f.rule}: ${f.text}`);
  }
  if (run && !run.wholeRun) L.push("", "Unused exports are checked on the whole run only (`--verify`, or a `built.json` with every page): one page cannot see what the others import.");
  return L.join("\n") + "\n";
}

// What the CLI was handed, as the `--built` root `verifyCtx` reads: a saved `get-page` response is one page's
// bundle, a `built.json` is read as it is, and a file that is not JSON is the handler source itself.
export function codeMapRoot(raw) {
  let json;
  try { json = JSON.parse(raw); } catch { return { handlers: raw }; }
  if (!(json?.bundle && typeof json.bundle === "object")) return json;
  // The page's schema name lives beside the bundle; the module checks need it to find the page's own module.
  const schemaName = json.page?.schemaName;
  return typeof schemaName === "string" ? { ...json.bundle, schemaName } : json.bundle;
}

// The module bodies in a folder: `<Module>.js` files, or `<Module>/body.js` as get-page writes them under
// `.clio-pages`. A body with a `SCHEMA_HANDLERS` section is a page, not a module, and is left out.
export function readModuleDir(dir) {
  const out = Object.create(null);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((x, y) => x.name.localeCompare(y.name))) {
    const folder = entry.isDirectory();
    const name = moduleNameOf(entry.name, { requireJs: !folder });
    const file = folder ? path.join(dir, entry.name, "body.js") : path.join(dir, entry.name);
    if (!name || !fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
    const src = fs.readFileSync(file, "utf8");
    if (!src.includes("/**SCHEMA_HANDLERS*/")) out[name] = src;
  }
  return out;
}

const NO_BODY_BESIDE = "clio's page lint did not run: there is no `body.js` beside the input — read the page with get-page, "
  + "which writes `.clio-pages/<Schema>/body.js`, and pass the response saved there";
// Where the code map takes a page's modules from: the `--modules` folder (or a built.json's `modules`).
const CLI_MODULES = {
  missing: "was not passed — read each one with get-page and pass the folder holding its `.clio-pages/<Module>/body.js` with `--modules`;"
    + " one get-page cannot return (a platform module, a module's resources schema) goes in your `## Notes` as `Unreadable import: <Module> — <why>`,"
    + " never removed from the imports",
  fileOf: (n) => "`" + esc(n) + "`",
  reparse: "fix the module, save it, and read it again with get-page",
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const stop = (msg) => { process.stderr.write(`codemap.mjs: ${msg}\n`); process.exit(1); };
  const argv = process.argv.slice(2);
  const pi = argv.indexOf("--page");
  if (pi >= 0 && (!argv[pi + 1] || argv[pi + 1].startsWith("--"))) stop("`--page` needs a page key, e.g. `--page main`");
  const pageKey = pi >= 0 ? argv[pi + 1] : "main";
  const mi = argv.indexOf("--modules");
  if (mi >= 0 && (!argv[mi + 1] || argv[mi + 1].startsWith("--"))) stop("`--modules` needs a folder, e.g. `--modules .clio-pages`");
  const file = argv.find((a, i) => !a.startsWith("--") && (pi < 0 || i !== pi + 1) && (mi < 0 || i !== mi + 1));
  if (!file) stop("usage: node engine/codemap.mjs <saved get-page response | built.json | handler source> [--page <key>] [--modules <dir>]");
  let raw;
  try { raw = fs.readFileSync(file, "utf8"); } catch (e) { stop(`cannot read '${file}': ${e.message}`); }
  // A built.json names its pages; anything else is ONE page, read the way verify reads a single-page payload.
  const root = codeMapRoot(raw);
  if (!root || typeof root !== "object") stop(`'${file}' holds no page: expected a get-page response, a built.json or handler source`);
  const ctx = verifyCtx(root, root.pages ? pageKey : "main");
  if (ctx.handlersSrc == null) stop(`no handler source for page \`${pageKey}\` in '${file}'`);
  const a = analyzePageCode(ctx.handlersSrc);
  if (a.error) stop(a.error);
  let modules = root.modules && typeof root.modules === "object" ? root.modules : null;
  if (mi >= 0) {
    try { modules = { ...modules, ...readModuleDir(argv[mi + 1]) }; } catch (e) { stop(`cannot read '${argv[mi + 1]}': ${e.message}`); }
  }
  // get-page writes the page's own body beside its response; clio lints that file.
  const beside = path.join(path.dirname(file), "body.js");
  if (!root.pages && typeof root.body !== "string" && fs.existsSync(beside)) root.body = fs.readFileSync(beside, "utf8");
  const lintRoot = modules ? { ...root, modules } : root;
  const key = root.pages ? pageKey : "main";
  const quality = runQualityOf(lintRoot, []);
  a.findings = pageCodeFindings(quality.get(key), root.pages ? requestsSentElsewhere(root, pageKey) : new Set());
  const gap = pageCodeGapOf(quality.get(key), quality.clio.get(key));
  const gaps = [gap?.kind === "unread" ? NO_BODY_BESIDE : gap?.text, moduleGapText(quality.get(key), CLI_MODULES, esc)].filter(Boolean);
  a.gap = gaps.length ? gaps.join("; ") : null;
  const run = runModuleFindings(root, pageKey, modules);
  process.stdout.write(renderCodeMap(a, pageKey, esc, run));
  process.exit(findingCount(a) || a.gap || run?.findings.length ? 2 : 0);
}
