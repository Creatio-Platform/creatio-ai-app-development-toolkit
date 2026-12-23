// Merge engine. Pure Node module, no Creatio/stand dependency.
// Parses classic ClientUnitSchema schema bodies and merges N schemas (base->top)
// into one effective page model + provenance.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkVendorIntegrity } from "./verify-vendor.mjs";

// Runtime supply-chain gate. parseSchema feeds UNTRUSTED classic bodies to the vendored acorn parser (the AST route
// is chosen over `vm` precisely to deny RCE from a hostile body). CRITICAL: the parser is NOT statically imported —
// a static top-level `import … from "./vendor/acorn…"` is HOISTED and EVALUATED before any module code, so a
// tampered file's module-level payload would run at import time, BEFORE the check. Instead `getAcornParse()` loads
// acorn LAZILY, via `createRequire`, and ONLY AFTER `ensureVendorIntegrity()` has passed — so a tampered/drifted
// bundle is caught and the throw happens BEFORE its bytes are ever evaluated. The parser is vendored as the
// CommonJS build (`vendor/acorn.cjs`), so a plain `require()` loads it SYNCHRONOUSLY on ANY supported Node (no
// `require(esm)` >= 22.12 floor; a dynamic `import()` would have forced parseSchema — and everything above it —
// to become async). This closes the import-time vector while keeping the whole parse pipeline synchronous.
//
// The check itself: verify vendor/ against the pinned provenance before the FIRST parse. Lazy + memoized at the
// PARSE surface — NOT a top-level throw (that fails closed but every importer — mapper, designspec, all goldens —
// would die at import on any integrity hiccup, e.g. a legitimate re-vendor before the pin is bumped). Memoize the
// CHECK RESULT and throw on EVERY call when it failed — never fail open (a prior version stored `false` and threw
// only on the first call, so a caller that caught parse #1 then parsed #2..N on the tampered parser silently).
let __vendorCheck = null;
function ensureVendorIntegrity() {
  if (__vendorCheck === null) __vendorCheck = checkVendorIntegrity(path.join(path.dirname(fileURLToPath(import.meta.url)), "vendor"));
  if (!__vendorCheck.ok) throw new Error("classic-to-freedom engine: vendored parser integrity check FAILED — refusing to parse untrusted input:\n" + __vendorCheck.failures.join("\n"));
  return true;
}

// Test seam (AC1 fail-closed): force or reset the memoized vendor-integrity result so a golden can prove
// the PARSE surface throws on EVERY call when the check failed — not just the first (the fail-open a prior version
// had). Pass a `{ ok, failures, results }` object to force a state, or `null` to restore the real memoized check on
// the next parse. GATED behind `C2F_TEST_SEAM=1`: on the shipped runtime surface (no flag) it is an inert no-op, so
// this control ships NO usable integrity-gate bypass (defense-in-depth — a security gate must not carry its own
// disable switch). The golden runner sets the flag before using it.
export function __setVendorIntegrityForTest(result) {
  if (process.env.C2F_TEST_SEAM !== "1") return; // inert unless the test seam is explicitly enabled
  __vendorCheck = result;
  __acornParse = null;
}

// Lazily load the vendored acorn's `parse` — AFTER the integrity check, so a tampered module's top-level code never
// runs. The CommonJS build (`vendor/acorn.cjs`) loads via a plain synchronous `require()` on ANY supported Node
// (no `require(esm)` floor), keeping parseSchema sync. Memoized: the check + require run once per process.
let __acornParse = null;
export function getAcornParse() {
  if (__acornParse) return __acornParse;
  ensureVendorIntegrity(); // MUST run before the require below — the whole point of the lazy load
  // Defense-in-depth: the gate above passes when every LISTED pin matches, but never asserts that the file we are
  // ABOUT to load (acorn.cjs) is itself one of the verified pins. A tampered provenance.json that DROPPED the
  // acorn.cjs entry would leave the gate green while an unverified parser loads. Require acorn.cjs to be a verified
  // ok-entry before require().
  if (!(__vendorCheck.results || []).some((r) => r.name === "acorn.cjs" && r.ok))
    throw new Error("classic-to-freedom engine: `acorn.cjs` is not a verified entry in vendor/provenance.json — refusing to load an unpinned parser (provenance may be tampered).");
  const acorn = createRequire(import.meta.url)("./vendor/acorn.cjs");
  if (typeof acorn.parse !== "function") throw new Error("classic-to-freedom engine: vendored acorn has no `parse` export");
  __acornParse = acorn.parse;
  return __acornParse;
}

// A quoted single identifier named like a process schema. The two `[\w.]` runs are bounded so the scan stays linear on
// a hostile body; a dotted match (`Resources.Strings.*Caption`) is a path, not a process name.
const PROCESS_NAME_LITERAL = /["']([A-Za-z][\w.]{0,128}(?:Process|SecurityCheck|Recruiting)[\w.]{0,128})["']/g;
const processNameLiterals = (text) => [...new Set([...text.matchAll(PROCESS_NAME_LITERAL)].map(mt => mt[1]).filter(n => !n.includes(".")))];
// The calls that start a process (`executeProcess(…)`, `runProcess(…)`, …) and the run requests a process is started
// with (`Ext.create("Terrasoft.RunProcessRequest", {…})`, `new Terrasoft.RunProcessRequest({…})`).
const LAUNCH_METHODS = new Set(["executeProcess", "runProcess", "showProcessPage", "openProcessByRecord"]);
const RUN_REQUEST = "RunProcessRequest";
// A text mention of a launch, for a body that does not parse: each one is a launch whose target is unknown.
const PROCESS_LAUNCH_MENTION = /\b(?:executeProcess|runProcess|showProcessPage|openProcessByRecord)\s*\(|RunProcessRequest\b/g;
// The properties a launch call names its process by, in the order they are read.
const LAUNCH_TARGET_PROPS = ["sysProcessName", "processName", "schemaName", "processSchemaName"];
const NAME_VALUE = /^[A-Za-z_$][\w$.]*$/;
const keyName = (key) => {
  if (key?.type === "Identifier") return key.name;
  return key?.type === "Literal" && typeof key.value === "string" ? key.value : null;
};
const calleeName = (callee) => {
  if (callee?.type === "Identifier") return callee.name;
  return callee?.type === "MemberExpression" && !callee.computed ? callee.property.name : null;
};
// The process name a node spells out: a string literal, or a template without substitutions; null otherwise.
function stringValue(node) {
  let text = null;
  if (node.type === "Literal") text = node.value;
  else if (node.type === "TemplateLiteral" && node.expressions.length === 0) text = node.quasis[0].value.cooked;
  return typeof text === "string" && NAME_VALUE.test(text) ? text : null;
}
// The values an expression node can take, each a process name or null (a value known only at runtime): both branches
// of a ternary (`c ? a : b`) and of `||` / `??`, the right-hand value of `&&` (its falsy left side starts no process,
// and inside `||` / `??` it falls through to their right-hand side, which is read too), the last expression of a
// sequence and the value of an assignment. Parentheses and comments are no nodes, so they change nothing.
function nodeValues(node) {
  switch (node.type) {
    case "ConditionalExpression": return [...nodeValues(node.consequent), ...nodeValues(node.alternate)];
    case "LogicalExpression":
      return node.operator === "&&" ? nodeValues(node.right) : [...nodeValues(node.left), ...nodeValues(node.right)];
    case "SequenceExpression": return nodeValues(node.expressions.at(-1));
    case "AssignmentExpression": return node.operator === "=" ? nodeValues(node.right) : [null];
    default: return [stringValue(node)];
  }
}
// The configuration a launch node passes: a launch call's first argument, a run request's configuration object; null
// when the node is no launch, undefined when it is one that passes nothing.
function launchConfig(node) {
  const name = calleeName(node.callee);
  if (node.type === "NewExpression") return name === RUN_REQUEST ? node.arguments[0] : null;
  if (LAUNCH_METHODS.has(name)) return node.arguments[0];
  const kind = node.arguments[0];
  const isRunRequest = kind?.type === "Literal" && typeof kind.value === "string" && kind.value.endsWith(RUN_REQUEST);
  return isRunRequest ? node.arguments[1] : null;
}
// The key a property sets: its name, or a computed key that is a string literal; null when only the runtime knows it.
function propertyKey(p) {
  if (!p.computed) return keyName(p.key);
  return p.key.type === "Literal" ? String(p.key.value) : stringValue(p.key);
}
// The properties an options object sets, in JavaScript's order — a later property, a spread object literal and a
// computed literal key override an earlier one — each with the values it may hold and its position, and the position
// of the last property the engine cannot read (a spread of a value, a computed key only the runtime knows), which may
// override anything before. A spread whose object depends on a condition (`...(c ? {…} : {})`, `...(c && {…})`)
// gives each key it may set every value of its branches, and the earlier value too when a branch leaves the key alone.
function optionProperties(obj) {
  const out = { values: new Map(), unreadAt: -1, seq: 0 };
  readOptions(obj, out);
  return out;
}
function readOptions(obj, out) {
  for (const p of obj.properties) {
    out.seq++;
    if (p.type === "SpreadElement") {
      spreadInto(p.argument, out);
      continue;
    }
    const key = propertyKey(p);
    if (key === null) out.unreadAt = out.seq;
    else out.values.set(key, { nodes: [p.value], at: out.seq, maybeUnset: false });
  }
}
// A spread that adds no property: `null`, `undefined`, `false`, an empty string.
const isEmptySpread = (n) => n === null || (n.type === "Literal" && !n.value) || (n.type === "Identifier" && n.name === "undefined");
// The objects a spread argument may be: both branches of a ternary and of `||` / `??`, the right side of `&&` or
// nothing (its falsy left side spreads no property); null stands for nothing.
function spreadBranches(n) {
  if (n.type === "ConditionalExpression") return [...spreadBranches(n.consequent), ...spreadBranches(n.alternate)];
  if (n.type === "LogicalExpression" && n.operator === "&&") return [...spreadBranches(n.right), null];
  if (n.type === "LogicalExpression") return [...spreadBranches(n.left), ...spreadBranches(n.right)];
  return [n];
}
// The keys one branch of a spread sets, or null when the engine cannot read it.
function branchValues(branch, out) {
  if (isEmptySpread(branch)) return new Map();
  if (branch.type !== "ObjectExpression") return null;
  const sub = { values: new Map(), unreadAt: -1, seq: 0 };
  readOptions(branch, sub);
  if (sub.unreadAt >= 0) out.unreadAt = out.seq;
  return sub.values;
}
function spreadInto(arg, out) {
  const reads = spreadBranches(arg).map((b) => branchValues(b, out));
  if (reads.includes(null)) out.unreadAt = out.seq;
  const known = reads.filter(Boolean);
  for (const key of new Set(known.flatMap((m) => [...m.keys()]))) {
    const before = out.values.get(key);
    const kept = known.some((m) => !m.has(key));
    const nodes = known.flatMap((m) => m.get(key)?.nodes || []);
    out.values.set(key, { nodes: kept && before ? [...before.nodes, ...nodes] : nodes, at: out.seq,
      maybeUnset: kept && (!before || before.maybeUnset) });
  }
}
// The expressions a launch may name its process with — the target property of its configuration object, or the
// argument itself — and whether the target may be unset or overridden by a later property the engine cannot read. No
// nodes when it names none (no argument, or an object without one of those properties).
function launchTargetNode(config) {
  if (!config || config.type === "SpreadElement") return { nodes: [] };
  if (config.type !== "ObjectExpression") return { nodes: [config] };
  const { values, unreadAt } = optionProperties(config);
  const key = LAUNCH_TARGET_PROPS.find((k) => values.has(k));
  if (!key) return { nodes: [] };
  const { nodes, at, maybeUnset } = values.get(key);
  return { nodes, unresolved: unreadAt > at || maybeUnset };
}
// One launch: the processes its target names as literals, and whether any branch of it stays unresolved — a value
// only the runtime knows, a target a branch leaves unset, or a later option that may override it.
function launchOf(config) {
  const target = launchTargetNode(config);
  if (!target.nodes.length) return { names: [], runtime: true };
  const values = target.nodes.flatMap(nodeValues);
  return { names: [...new Set(values.filter(Boolean))], runtime: values.includes(null) || Boolean(target.unresolved) };
}
const isFunctionNode = (n) => n?.type === "FunctionExpression" || n?.type === "ArrowFunctionExpression";
const isCallNode = (n) => n.type === "CallExpression" || n.type === "NewExpression";
const isMethodNode = (n) => (n.type === "Property" || n.type === "MethodDefinition") && isFunctionNode(n.value);
// The AST nodes directly under `node`.
const childNodes = (node) => Object.values(node).flat().filter((c) => c && typeof c.type === "string");
// Every launch of the parsed body in source order, with the method it is in: the nearest enclosing property or method
// whose value is a function (`name: function() {…}`, `name() {…}`).
function astLaunches(ast) {
  const found = [];
  const stack = [{ node: ast, method: null }];
  while (stack.length) {
    const { node, method } = stack.pop();
    const config = isCallNode(node) ? launchConfig(node) : null;
    if (config !== null) found.push({ at: node.start, method, ...launchOf(config) });
    const inner = isMethodNode(node) ? keyName(node.key) ?? method : method;
    for (const c of childNodes(node)) stack.push({ node: c, method: inner });
  }
  return found.sort((a, b) => a.at - b.at);
}
// Every launch of the body: the processes its target names, and its runtime site when a branch of the target stays
// unresolved (a value, a setting, a parameter — `this.get("…Name")` names a value, not a process). The calls and their
// targets are read from the schema's JavaScript AST, so a comment or a string inside the call cannot hide a target.
// The site is named by the method the call is in (`method mbStart`), or by its place among the launches (`call 2`)
// outside any method. So a page that also starts a named process still reports its runtime calls, and two runtime
// calls on one page are two sites. A body that does not parse has each launch it mentions as a runtime site.
function processLaunchCalls(src) {
  let launches;
  try {
    const ast = getAcornParse()(src, { ecmaVersion: "latest", sourceType: "script", allowReturnOutsideFunction: true });
    launches = astLaunches(ast);
  } catch {
    launches = [...src.matchAll(PROCESS_LAUNCH_MENTION)]
      .filter((m) => !/\bfunction\s+$/.test(src.slice(Math.max(0, m.index - 12), m.index)))
      .map(() => ({ method: null, names: [], runtime: true }));
  }
  return launches.map(({ method, names, runtime }, i) => ({ names, runtime, site: method ? `method ${method}` : `call ${i + 1}` }));
}

// Build the parse RESULT from the extracted schema object `s` (+ text-scanned signals from `src`).
// Kept separate from the AST extraction so the "what fields the merge consumes" shape lives in one place.
function buildSchemaResult(pkg, src, parseError, s, amdDeps) {
  const methodKeys = safeKeys(s.methods); // reused for the name list AND the empty-body (stub) subset below
  return {
    pkg,
    error: parseError,
    entitySchemaName: typeof s.entitySchemaName === "string" ? s.entitySchemaName : "?",
    diff: normalizeDiff(s.diff),
    businessRules: plainObj(s.businessRules),
    rules: plainObj(s.rules),
    details: normalizeDetails(s.details),
    methods: methodKeys,
    emptyMethods: methodKeys.filter(k => s.methods[k] === AST_FN_EMPTY), // stub methods `(){}` — the seed gate's structural signal
    attributes: safeKeys(s.attributes),
    // ---- imperative members, captured with their VALUES (not just names) ----
    // `attributeDefs`/`messageDefs`/`mixinDefs`/`moduleDeps` are what makes the member ledger possible: before
    // they existed, `attributes` reached this object as bare keys and then never reached `mergeHierarchy`'s
    // return at all, while `messages`/`mixins` were not read anywhere in the engine. A behaviour declared only
    // in one of these blocks (an imperatively filtered lookup, a sandbox contract, a mixed-in action) therefore
    // had NO member the plan could account for. Values come from the same static evaluation as `diff` — no body
    // is executed, and function-valued sub-keys are recorded as names rather than dropped.
    attributeDefs: attributeFacts(s.attributes),
    messageDefs: messageFacts(s.messages),
    mixinDefs: mixinFacts(s.mixins),
    // the FULL define() dep list (`refModules` below is only the UI-rendering subset) — a constants/utility
    // module is still a member: it is where lookup GUIDs and shared helpers come from.
    moduleDeps: (Array.isArray(amdDeps) ? amdDeps : []).filter(isStr),
    modules: normalizeModules(s.modules),
    // feature toggles referenced in the body (getIsFeatureEnabled('X')) — which element each gates
    // lives in method bodies (imperative → judgment), so we surface the NAMES for a decision.
    features: [...new Set([...src.matchAll(/getIsFeatureEnabled\(\s*["']([\w.]+)["']/g)].map(mt => mt[1]))],
    // custom card-ACTION hints — the ACTIONS menu is built imperatively in getActions, so static parsing
    // can't fully reconstruct it. Scan ONLY the getActions body, not the whole file: `"Tag"` is a common
    // diff-item/button/config property elsewhere, and scanning globally over-captured non-action strings
    // into the decision worklist. Surface (a) navigate/goTo handlers and (b) action `Tag` values (menu-item
    // handler tags, e.g. runEscalation / runSearchForSimilarCases) from that body so real actions aren't lost.
    actionHints: (() => {
      const body = extractFnBody(src, "getActions");
      if (!body) return [];
      return [...new Set([
        ...[...body.matchAll(/\b((?:navigateTo|goTo|GoTo)[A-Z]\w+)/g)].map(mt => mt[1]),
        ...[...body.matchAll(/"Tag"\s*:\s*"([^"]{2,})"/g)].map(mt => mt[1]),
      ])];
    })(),
    // referenced UI modules from the define() dep list (Fix 3): custom modules that RENDER UI outside
    // this page's own diff (e.g. CasesEstimateLabel → the SLA timer + its START/END buttons). Surfaced
    // so the mapper flags them — the page-schema migration unit cannot see their rendered surface.
    refModules: referencedUiModules(amdDeps),
    // #8c — does this schema LAUNCH a business process imperatively (a "Run process" action / handler)?
    // Detected by the classic process-launch APIs. The process NAMES (when quoted) are captured so the
    // mapper can name them; a run-process action maps to a Freedom "Run process" card action / handler.
    processLaunch: (() => {
      if (!/ProcessModuleUtilities|executeProcess|RunProcessRequest|\brunProcess\b|showProcessPage|openProcessByRecord|ProcessSchemaManager/.test(src)) return null;
      // `names`: the processes the launch calls name (the run-process decision, the section line and the
      // started-process list read only these); a body that starts a process through another API names what it quotes.
      // `runtime`: the sites of the calls whose target stays unresolved.
      const calls = processLaunchCalls(src);
      const names = calls.length ? [...new Set(calls.flatMap((c) => c.names))] : processNameLiterals(src);
      return { names, runtime: calls.filter((c) => c.runtime).map((c) => c.site) };
    })(),
    // ---- SECTION-schema signals (meaningful for *Section schemas; empty/null for pages) ----
    // add-record mini page: whether the section adds records via a quick-add MINI PAGE (and which one),
    // vs opening the full edit page. `getAddRecordMiniPage()` returning a quoted schema name = that mini
    // page; returning empty/null = none; a bare `useAddRecordMiniPage: true` = uses one (name unknown).
    addRecordMiniPage: (() => {
      const body = extractFnBody(src, "getAddRecordMiniPage");
      if (body) {
        const m = /return\s+["']([A-Za-z]\w+)["']/.exec(body);
        if (m) return m[1];
        if (/return\s+(?:null|""|'')/.test(body)) return null;
        return true;
      }
      return /useAddRecordMiniPage\s*[:=]\s*true/.test(src) ? true : null;
    })(),
    // section-level actions from getSectionActions — a SEPARATE surface from the record page's getActions. One
    // entry per menu item with its metadata (#8b): a handler name alone cannot build a Freedom command-bar
    // button, and an item ported without its `Enabled` condition ships always-enabled. Filled from the AST on
    // the parse path that reaches a `methods:` object; empty here so every other path yields a list, not
    // `undefined`.
    sectionActions: [],
    // menu helpers resolved in this schema.
    sectionActionHelpers: [],
    // menu helpers called but defined nowhere in this schema: the item set is short by an unknown number.
    sectionActionUnresolved: [],
    // seen and deliberately not read — a helper called by a helper. The items behind these are missing too, but
    // the cause is this parse's one-hop rule, not a method nobody defines.
    sectionActionNotFollowed: [],
    // section grid columns IF the schema hardcodes them (getGridDataColumns / initColumnsConfig). Most
    // sections keep columns in PROFILE DATA, not the schema → this is usually empty and the mapper flags
    // it as data-driven (#2).
    listColumns: (() => {
      const body = extractFnBody(src, "getGridDataColumns") || extractFnBody(src, "initColumnsConfig") || "";
      if (!body) return [];
      return [...new Set([...body.matchAll(/(?:"?(?:path|bindTo)"?)\s*:\s*["']([A-Za-z][\w.]*)["']/g)].map(mt => mt[1]))];
    })(),
    // section QUICK FILTERS — the classic fixed-filter bar (period / owner / …) declared in
    // initFixedFiltersConfig / getFixedFiltersConfig as a `filters: [{ name, columnName, dataValueType }]`
    // list. Each entry = { name, column, type }. In Freedom these are the list-page filter/quick-filter
    // controls, so they MUST reach the plan — they were being dropped entirely (the whole registry filter
    // bar vanished). A dynamic/column-less filter still surfaces by name (column null).
    quickFilters: (() => {
      const body = extractFnBody(src, "initFixedFiltersConfig") || extractFnBody(src, "getFixedFiltersConfig");
      if (!body) return [];
      // Extract each filter object as a UNIT (brace-matched), then read name/columnName/dataValueType
      // INDEPENDENTLY within it. The old single regex demanded `name` THEN `columnName` in order within 400
      // chars, which (a) dropped a column-less filter and stole its `name` into the next entry's gap, and (b)
      // failed on `{ columnName, name }` order. Per-entry parsing makes it order-independent and yields
      // column:null for a column-less filter (the documented contract) instead of borrowing a neighbour's name.
      const out = [];
      for (const obj of fixedFilterObjects(body)) {
        const name = /name\s*:\s*["']([^"']+)["']/.exec(obj);
        if (!name) continue;
        const col = /columnName\s*:\s*["']([^"']+)["']/.exec(obj);
        // accept the dominant `this.Terrasoft.DataValueType.*`, the bare `Terrasoft.*`, and unqualified forms.
        const dvt = /dataValueType\s*:\s*(?:this\.)?(?:Terrasoft\.)?DataValueType\.(\w+)/.exec(obj);
        out.push({ name: name[1], column: col ? col[1] : null, type: dvt ? dvt[1] : null });
      }
      return out;
    })(),
  };
}

// ---- Schema parser: reads the define() return object WITHOUT executing it. ----
// SECURITY: the previous implementation ran the body through vm.runInNewContext. node:vm is NOT a safe
// boundary (a body can escape via define.constructor.constructor("return process")()), an RCE risk once
// SKILL step 4 feeds bodies fetched from a live stand into the engine. This instead parses `src` to an AST
// and statically evaluates the returned object literal — no code runs, so a hostile body cannot reach
// process/fs/env. Anything it cannot resolve statically is left null AND recorded in `astDiagnostics`
// (fail-loud) rather than silently guessed.
// `Terrasoft.ViewItemType`, complete, transcribed from core `Terrasoft.Nui/Resources/Terrasoft/core/enums/
// sysenums.js`. Classic identifies every element with one `switch (itemType)` over all of these
// (`ViewGeneratorV2.generateStandardItem`), so the table stays complete and the values stay exact — a schema may
// write `itemType` as a raw number instead of the enum member.
const AST_VIEW_ITEM_TYPE = {
  GRID_LAYOUT: 0, TAB_PANEL: 1, DETAIL: 2, MODEL_ITEM: 3, MODULE: 4, BUTTON: 5, LABEL: 6, CONTAINER: 7,
  MENU: 8, MENU_ITEM: 9, MENU_SEPARATOR: 10, SECTION_VIEWS: 11, SECTION_VIEW: 12, GRID: 13, SCHEDULE_EDIT: 14,
  CONTROL_GROUP: 15, RADIO_GROUP: 16, DESIGN_VIEW: 17, COLOR_BUTTON: 18, IMAGE_TAB_PANEL: 19, HYPERLINK: 20,
  INFORMATION_BUTTON: 21, TIP: 22, COMPONENT: 23, TIP_LABEL: 24,
  PROGRESS_BAR: 30, GRID_LAYOUT_EDIT: 31, IFRAMECONTROL: 32, EXTERNAL_WIDGET: 33,
};
// The classic Terrasoft.core.enums vocabulary the mapper also switches on — one named source of truth so the
// two files never drift on a raw itemType/contentType literal (an off-by-value waiting to happen).
export const VIEW_ITEM_TYPE = AST_VIEW_ITEM_TYPE;
// `Terrasoft.ContentType`, complete. LOOKUP (5) is the only member that drives a mapping decision (the mapper
// renders it via a picker); the rest are pinned so a member the schema names is identified rather than collapsing
// to null — "could not read it" and "the page set none" must stay distinguishable.
export const CONTENT_TYPE = {
  LONG_TEXT: 0, SHORT_TEXT: 1, DATE_TIME: 2, ENUM: 3, RICH_TEXT: 4, LOOKUP: 5, SEARCHABLE_TEXT: 6,
};
// `Terrasoft.DataValueType`, complete. A diff item may declare its own `dataValueType`; for a VIRTUAL field (no
// entity column behind it) that declaration is the only type evidence there is.
// GROUNDWORK, deliberately unread: the item's own `dataValueType` is projected onto `items[]`/`fields[]` but has NO
// consumer yet — `control()` is still called with the ENTITY column's type only, so a virtual field keeps raising
// the loud `field-control` decision rather than being typed from its own declaration. Wiring that fallback is the
// mapping task's business; the projection lands here so the evidence is already carried when it does.
export const DATA_VALUE_TYPE = {
  GUID: 0, TEXT: 1, INTEGER: 4, FLOAT: 5, MONEY: 6, DATE_TIME: 7, DATE: 8, TIME: 9, LOOKUP: 10, ENUM: 11,
  BOOLEAN: 12, BLOB: 13, IMAGE: 14, CUSTOM_OBJECT: 15, IMAGELOOKUP: 16, COLLECTION: 17, COLOR: 18,
  LOCALIZABLE_STRING: 19, ENTITY: 20, ENTITY_COLLECTION: 21, ENTITY_COLUMN_MAPPING_COLLECTION: 22,
  HASH_TEXT: 23, SECURE_TEXT: 24, FILE: 25, MAPPING: 26, SHORT_TEXT: 27, MEDIUM_TEXT: 28, MAXSIZE_TEXT: 29,
  LONG_TEXT: 30, FLOAT1: 31, FLOAT2: 32, FLOAT3: 33, FLOAT4: 34, LOCALIZABLE_PARAMETER_VALUES_LIST: 35,
  METADATA_TEXT: 36, STAGE_INDICATOR: 37, OBJECT_LIST: 38, COMPOSITE_OBJECT_LIST: 39, FLOAT8: 40,
  FILE_LOCATOR: 41, PHONE_TEXT: 42, RICH_TEXT: 43, WEB_TEXT: 44, EMAIL_TEXT: 45, COMPOSITE_OBJECT: 46,
  FLOAT0: 47, MONEY0: 48, MONEY1: 49, MONEY3: 50,
};
// the friendly label of the page top area, and the fallback region for a card widget whose host
// chain does not resolve. ONE source shared by the mapper (which EMITS it as the fallback) and the design spec
// (which maps it to its friendly label / orders regions by it) so the sentinel can never drift across the module
// boundary — a rename here reaches both sides at once.
export const HEADER_TOP_REGION = "Header / top";
// Canonical Classic resource-key normalization — strip the `$`-binding sigil, the `Resources.Strings.` prefix,
// and any `#<culture>` anchor. ONE source so the mapper (which STORES the key) and the design spec (which
// LOOKS IT UP) agree: they diverged before — the spec kept the `#anchor`, so `Resources.Strings.Foo#bar`
// stored as `Foo` was looked up as `Foo#bar` and the raw key leaked into the plan.
export const resourceKey = (raw) => String(raw ?? "").replace(/^\$?Resources\.Strings\./, "").replace(/#.*/, "");
// ---- ENUM DRIFT GUARD ------------------------------------------------------------------------------------
// The tables above are a snapshot of core, so they can drift from the target platform. `manifest.enumVocabulary`
// is the stand's own echo of these enums (`{ ViewItemType: {…}, ContentType: {…}, DataValueType: {…} }`).
// Severities are deliberately unequal:
//  • MISMATCH on a member both sides carry ⇒ blocking. The engine's number is wrong for this stand, so every
//    element of that kind is mis-read and there is no safe partial reading.
//  • A member only the STAND carries ⇒ advisory. What the engine does know is still correct, and blocking would
//    stop every migration on the day a release adds a member.
//  • A member only the ENGINE carries ⇒ not a finding: an older stand legitimately predates it.
//  • A malformed echo (`shapeErrors`) ⇒ blocking. clio's `get-classic-page-sources` writes exactly these three
//    keys, each an object of numbers, and leaves out a table it could not read. A key outside them, or a value of
//    the wrong type, means the echo is broken, and a broken echo must not read like no echo: that would leave the
//    guard inert with nothing to show for it. Absent (the key left out), or partial (a table left out or empty), stays
//    a legitimate no-op. Whatever is present must be an object: `enumVocabulary: null` and `{ ContentType: null }` block.
const DRIFT_TABLES = { ViewItemType: AST_VIEW_ITEM_TYPE, ContentType: CONTENT_TYPE, DataValueType: DATA_VALUE_TYPE };
const isPlainObject = (v) => plainObj(v) === v;
function typeName(v) {
  if (v === null) return "null";
  if (typeof v === "number" && !Number.isFinite(v)) return String(v); // "Infinity", "NaN": "number" would contradict the message
  return Array.isArray(v) ? "array" : typeof v;
}
function enumShapeErrors(vocabulary) {
  if (vocabulary === undefined) return [];
  if (!isPlainObject(vocabulary)) return [`enumVocabulary is not an object (got ${typeName(vocabulary)})`];
  const expected = Object.keys(DRIFT_TABLES).join(", ");
  return Object.entries(vocabulary).flatMap(([enumName, table]) => {
    // `Object.hasOwn`, never `in`: an own `toString` key must read as unrecognised, not as an inherited table.
    if (!Object.hasOwn(DRIFT_TABLES, enumName)) return [`enumVocabulary.${enumName} is not a recognised enum (expected ${expected})`];
    if (!isPlainObject(table)) return [`enumVocabulary.${enumName} is not an object (got ${typeName(table)})`];
    return Object.entries(table).filter(([, v]) => !Number.isFinite(v))
      .map(([member, v]) => `enumVocabulary.${enumName}.${member} is not a number (got ${typeName(v)})`);
  });
}
export function enumDriftIssues(vocabulary) {
  const live = plainObj(vocabulary);
  const mismatches = [], newMembers = [];
  const shapeErrors = enumShapeErrors(vocabulary).sort(byLocale);
  for (const [enumName, pinned] of Object.entries(DRIFT_TABLES)) {
    const standTable = plainObj(live[enumName]);
    if (!Object.keys(standTable).length) continue;   // not echoed for this enum — nothing to compare, not a finding
    for (const [member, standValue] of Object.entries(standTable)) {
      // `Number.isFinite`, not `isNum`: NaN/Infinity are shape errors above, never a drift finding
      if (!Number.isFinite(standValue)) continue;
      // `Object.hasOwn`, never `in`: the echo is UNTRUSTED input, and `in` walks the prototype chain — an echoed
      // `toString`/`constructor`/`valueOf` key would count as pinned and be compared against a native function,
      // producing a BLOCKING mismatch whose text names `function toString() { [native code] }`.
      if (!Object.hasOwn(pinned, member)) { newMembers.push(`${enumName}.${member} (${standValue})`); continue; }
      if (pinned[member] !== standValue) mismatches.push(`${enumName}.${member}: engine ${pinned[member]}, stand ${standValue}`);
    }
  }
  mismatches.sort(byLocale);
  newMembers.sort(byLocale);
  return { mismatches, newMembers, shapeErrors };
}

// Depth cap for the static evaluator: the body is UNTRUSTED, so a pathologically deep-nested literal must
// not blow the call stack (DoS). `path.length` is the current nesting depth — bail to null + a diagnostic
// well before any real stack limit. Real page schemas nest only a handful of levels; 500 is unreachable by
// legitimate input yet far under Node's stack ceiling.
const MAX_AST_DEPTH = 500;
const AST_RULE_TYPE = { BINDPARAMETER: 0, FILTRATION: 1 };
const AST_PROPERTY = { VISIBLE: 0, ENABLED: 1, REQUIRED: 2, READONLY: 3 };
const AST_FN = Symbol("fn"); // placeholder for a function value with a NON-empty body (methods/attributes) — only its KEY matters downstream
const AST_FN_EMPTY = Symbol("fn-empty"); // a function whose body is an EMPTY block `(){}` — a stub. Distinguished so the
// seed-skeletal gate can tell a real fetched method (has a body) from a broken-fetch/hand stub (empty body), independent of count.

// resolveMemberValue models a small finite automaton over a member-access chain (mirroring the old vm proxy
// graph). TAG_TRANSITIONS[state][key] = the next state; any key absent from a state's map collapses to "proxy"
// (an opaque value → further access is null). TAG_ENUMS[state] marks a TERMINAL state whose next key indexes a
// concrete enum table (→ the resolved number, or null when the key is unknown).
const TAG_TRANSITIONS = {
  // `this.Terrasoft.*` is the DOMINANT enum idiom in real ViewModel bodies (a schema references the framework
  // namespace off `this`, not only the bare `Terrasoft` global) — route it into the `terrasoft` state so it
  // resolves identically to the bare form. Without this, `this.Terrasoft.ViewItemType.CONTROL_GROUP` collapsed
  // to null and a captioned group silently degraded to a plain container (clean-but-wrong page).
  this: { BusinessRuleModule: "brm", Terrasoft: "terrasoft" },
  brm: { enums: "brm.enums" },
  "brm.enums": { RuleType: "t:rule", Property: "t:prop" },
  terrasoft: { ViewItemType: "t:vit", ContentType: "t:ct", DataValueType: "t:dvt",
    controls: "terrasoft.controls", core: "terrasoft.core",
    MessageMode: "t:sym", MessageDirectionType: "t:sym", ViewModelColumnType: "t:sym" },
  "terrasoft.controls": { ViewItemType: "t:vit" },
  "terrasoft.core": { enums: "terrasoft.core.enums" },
  "terrasoft.core.enums": { ViewItemType: "t:vit", ContentType: "t:ct", DataValueType: "t:dvt",
    MessageMode: "t:sym", MessageDirectionType: "t:sym", ViewModelColumnType: "t:sym" },
};
// "t:sym" is a SYMBOLIC terminal: the next key resolves to its own NAME as a string, not to a number. Used for
// the `messages` block's `mode`/`direction` (`Terrasoft.MessageMode.PTP`, `…MessageDirectionType.PUBLISH`) and an
// attribute's `type` (`Terrasoft.ViewModelColumnType.ENTITY_COLUMN`).
// Deliberately not a numeric enum table: the migration needs to know a message is PUBLISH vs SUBSCRIBE, and the
// plan reads better naming it, so there is no reason to pin numeric constants the engine would have to assert.
// An unknown key under this state still yields its name (any member of these two namespaces is a symbol we want).
const TAG_SYMBOLIC = "t:sym";
// The terminal enum tables, each complete against core `sysenums.js`. A member that does NOT resolve against one
// is a vocabulary gap in this engine and is reported BY NAME (`unknown-enum-member`), never as a silent null.
const TAG_ENUMS = { "t:vit": AST_VIEW_ITEM_TYPE, "t:rule": AST_RULE_TYPE, "t:prop": AST_PROPERTY,
  "t:ct": CONTENT_TYPE, "t:dvt": DATA_VALUE_TYPE };
// The enum a terminal state indexes, by NAME — the miss-report cites `ViewItemType.RADIO_GROUP`, not the tag.
const TAG_ENUM_NAME = { "t:vit": "ViewItemType", "t:rule": "RuleType", "t:prop": "Property",
  "t:ct": "ContentType", "t:dvt": "DataValueType" };

// Walk a member chain to the value it lands on, mirroring the vm proxy graph: a known enum member resolves
// to its number; everything else collapses to null (exactly what the proxies did). Never flags — vm→null too.
// Walk a member chain down to its base, collecting the property names (outermost last). Returns null when any
// link is unreadable statically: a computed index (`x[i]`) resolves to a proxy → null under the vm too.
function memberChain(node) {
  const path = [];
  let cur = node;
  while (cur?.type === "MemberExpression") {
    if (cur.computed) return null;                 // dynamic index -> proxy -> null under vm too
    const p = cur.property;
    const litName = p.type === "Literal" ? String(p.value) : null;
    const name = p.type === "Identifier" ? p.name : litName;
    if (name == null) return null;
    path.unshift(name);
    cur = cur.object;
  }
  return { path, base: cur };
}

// Which resolver state the chain's base identifier starts in: `this`, the framework root, or an opaque proxy.
function baseTag(cur, scope) {
  if (cur?.type === "ThisExpression") return "this";
  if (cur?.type !== "Identifier") return null;
  // param shadows global; the AMD `terrasoft` dep param resolves like the global
  if (scope.has(cur.name)) return { brm: "brm", terrasoft: "terrasoft" }[scope.get(cur.name).kind] || "proxy";
  return cur.name === "Terrasoft" ? "terrasoft" : "proxy";
}

// If the chain's base is an Identifier that ALIASES an enum member chain, splice the alias's own chain in front so
// `vt.GridLayout` (where `var vt = Terrasoft.core.enums.ViewItemType`) resolves exactly like the full path.
// Mutates `path` in place; returns the resolved base node, or null when an alias link is unreadable.
function spliceAliasChain(path, base, scope) {
  let cur = base;
  let guard = 0;
  while (cur?.type === "Identifier" && scope.get(cur.name)?.kind === "memberAlias" && guard++ < 20) {
    const aliased = memberChain(scope.get(cur.name).node);
    if (!aliased) return null;
    path.unshift(...aliased.path);
    cur = aliased.base;
  }
  return cur;
}

// Walk the transition table from `tag` along `path` to the value it lands on. Returns `{ value }`, plus
// `unknown: "<Enum>.<MEMBER>"` when the walk REACHED a terminal enum table and the member was not in it: the enum
// and the member are then both identified and only the number is missing, so it is reported by name. A miss on a
// non-terminal state stays a plain null — an opaque proxy has nothing to name.
function walkTagAutomaton(tag, path) {
  for (const k of path) {
    if (tag === TAG_SYMBOLIC) return { value: k };                // symbolic terminal: the key IS the value (PUBLISH/PTP/…)
    const enumTable = TAG_ENUMS[tag];
    if (enumTable) {                                             // terminal: the next key indexes the enum table
      // `Object.hasOwn`, never `in`: the body is UNTRUSTED, and `in` walks the prototype chain — a body naming
      // `Terrasoft.ViewItemType.constructor` would resolve to a native function instead of raising the
      // `unknown-enum-member` advisory, so the member would go unreported rather than fail loud.
      if (Object.hasOwn(enumTable, k)) return { value: enumTable[k] };
      return { value: null, unknown: `${TAG_ENUM_NAME[tag] || tag}.${k}` };
    }
    const next = TAG_TRANSITIONS[tag];
    if (!next) return { value: null };                           // proxy (or already a value) — further access is null
    tag = next[k] || "proxy";                                    // unknown key at this state collapses to proxy
  }
  return { value: null }; // ended on a resolver, not a concrete value
}

// Same `{ value, unknown? }` shape as walkTagAutomaton: the caller needs the reason a null is null.
function resolveMemberValue(node, scope) {
  const chain = memberChain(node);
  if (!chain) return { value: null };
  const { path } = chain;
  const cur = spliceAliasChain(path, chain.base, scope);
  if (cur === null) return { value: null };
  const tag = baseTag(cur, scope);
  if (tag == null) return { value: null };
  return walkTagAutomaton(tag, path);
}

// The root identifier a member chain reads off (`cfg.items[0].x` → "cfg"), or null if the base isn't a plain
// identifier. Tells an unresolved LOCAL-object member access (flag it) from a framework-enum miss (fine).
function memberBase(node) { let cur = node; while (cur?.type === "MemberExpression") { cur = cur.object; } return cur?.type === "Identifier" ? cur.name : null; }

function makeAstEvaluator(scope, diagnostics, src) {
  const snippet = (n) => { try { return src.slice(n.start, Math.min(n.end, n.start + 60)).replace(/\s+/g, " "); } catch { return "?"; } };
  // `detail` (optional) — a machine-readable rider a consumer reads instead of re-parsing `snippet` (today: the
  // enum member name). Omitted when absent, so a diagnostic without one keeps its exact shape.
  const flag = (kind, node, path, detail) => diagnostics.push({ kind, path: path.join("."), snippet: snippet(node),
    ...(detail ? { detail } : {}) });
  function evalNode(node, path) {
    if (!node) return null;
    if (path.length > MAX_AST_DEPTH) { flag("max-nesting-depth", node, path); return null; }
    switch (node.type) {
      case "Literal": return node.value instanceof RegExp ? null : node.value;
      case "TemplateLiteral":
        if (node.expressions.length === 0) return node.quasis.map(q => q.value.cooked).join("");
        flag("dynamic-template", node, path); return null;
      case "ObjectExpression": return evalObject(node, path);
      case "ArrayExpression": return evalArray(node, path);
      case "MemberExpression": return evalMember(node, path);
      case "FunctionExpression":
      case "ArrowFunctionExpression": {
        // methods/attributes: only keys are read downstream — EXCEPT we note an EMPTY body `(){}` so the seed gate can
        // distinguish a real fetched method from a stub. An arrow with an expression body (`() => x`) is never empty.
        const b = node.body;
        return (b?.type === "BlockStatement" && b.body.length === 0) ? AST_FN_EMPTY : AST_FN;
      }
      case "Identifier": return evalIdentifier(node, path);
      case "UnaryExpression": return evalUnary(node, path);
      case "BinaryExpression": return evalBinary(node, path);
      case "ConditionalExpression": return evalConditional(node, path);
      case "CallExpression": flag("dynamic-call", node, path); return null;
      case "NewExpression": flag("dynamic-new", node, path); return null;
      case "ThisExpression": return null;
      default: flag("unhandled:" + node.type, node, path); return null;
    }
  }
  function evalObject(node, path) {
    const out = {};
    for (const p of node.properties) {
      if (p.type === "SpreadElement") { flag("spread-in-object", p, path); continue; }
      if (p.computed) { flag("computed-key", p, path); continue; }
      const key = p.key.type === "Identifier" ? p.key.name : String(p.key.value);
      out[key] = evalNode(p.value, [...path, key]);
    }
    return out;
  }
  function evalArray(node, path) {
    return node.elements.map((el, i) => {
      // A sparse hole (`[ , {…}]`) must not return null with NO diagnostic, which then crashes downstream when
      // normalizeDiff read `.index` off it. Flag it (structural if it sits on `diff`/`details`) so the gate
      // blocks with a real reason instead of a raw TypeError, and the null slot is skipped by consumers.
      if (!el) { flag("sparse-hole", node, [...path, i]); return null; }
      if (el.type === "SpreadElement") { flag("spread-in-array", el, path); return null; }
      return evalNode(el, [...path, i]);
    });
  }
  function evalMember(node, path) {
    const { value, unknown } = resolveMemberValue(node, scope);
    // A member of a known framework enum the pinned table does not carry: a vocabulary gap in THIS engine, so it
    // is reported by name in `detail`. ADVISORY — the kind is identified, only its number is not, which is why the
    // gate treats it differently from a value it genuinely could not read (see migrate.mjs).
    if (unknown) flag("unknown-enum-member", node, path, unknown);
    // E2 fail-loud: a member access whose base is a LOCAL object/array alias (`var cfg={…}; return {diff: cfg.items}`)
    // is not something resolveMemberValue can descend (it only walks the framework-enum automaton), so it collapses
    // to null SILENTLY — an empty structural value that would otherwise pass the gate green. Flag it so it surfaces.
    if (value == null && !unknown) { const b = memberBase(node); if (b && scope.get(b)?.kind === "node") flag("member-on-local-object", node, path); }
    return value;
  }
  function evalIdentifier(node, path) {
    if (node.name === "undefined") return undefined;
    if (!scope.has(node.name)) { flag("unresolved-identifier", node, path); return null; }
    const m = scope.get(node.name);
    if (m.kind === "value") return m.value;
    if (m.kind === "node") return evalNode(m.node, path); // lazy alias: evaluate at the REFERENCE path with the real sink
    return null; // proxy / BusinessRuleModule param — not a static value
  }
  function evalUnary(node, path) {
    const v = evalNode(node.argument, path);
    if (node.operator === "!") return !v;
    if (typeof v !== "number") return null;
    if (node.operator === "-") return -v;
    return node.operator === "+" ? +v : null;
  }
  const STATIC_TYPES = new Set(["string", "number", "boolean"]);
  function evalBinary(node, path) {
    const l = evalNode(node.left, path), r = evalNode(node.right, path);
    if (l != null && r != null && STATIC_TYPES.has(typeof l) && STATIC_TYPES.has(typeof r)) {
      switch (node.operator) { case "+": return l + r; case "-": return l - r; case "*": return l * r; case "/": return l / r; }
    }
    flag("dynamic-binary", node, path); return null;
  }
  function evalConditional(node, path) {
    const t = evalNode(node.test, path);
    if (typeof t === "boolean") return evalNode(t ? node.consequent : node.alternate, path);
    flag("dynamic-conditional", node, path); return null;
  }
  return evalNode;
}

function findDefineCall(ast) {
  for (const st of ast.body)
    if (st.type === "ExpressionStatement" && st.expression.type === "CallExpression"
        && st.expression.callee.type === "Identifier" && st.expression.callee.name === "define")
      return st.expression;
  return null;
}

// Record ONE top-level `var`/`const` declarator into the scope: a literal → its value; an array/object
// initializer → a LAZY node (resolved at its reference site with the real diagnostics sink, so a dynamic
// construct inside is flagged there, not silently dropped); an enum-object member alias
// (`var vt = Terrasoft.core.enums.ViewItemType`) → its chain, so `vt.GridLayout` still resolves. Anything
// else is left unbound (→ proxy/null downstream).
function bindDeclaration(d, scope) {
  if (d.id.type !== "Identifier" || !d.init) return;
  if (d.init.type === "Literal") { if (!(d.init.value instanceof RegExp)) scope.set(d.id.name, { kind: "value", value: d.init.value }); }
  else if (d.init.type === "ArrayExpression" || d.init.type === "ObjectExpression") scope.set(d.id.name, { kind: "node", node: d.init });
  else if (d.init.type === "MemberExpression") scope.set(d.id.name, { kind: "memberAlias", node: d.init });
}

// The platform modules a page receives as define() dependencies. They hold no page behaviour to port.
const PLATFORM_DEP_KIND = Object.freeze({ BusinessRuleModule: "brm", terrasoft: "terrasoft" });
function buildAstScope(factory, amdDeps) {
  const scope = new Map();
  (factory.params || []).forEach((p, i) => {
    // Bind the AMD dependency to a resolver STATE, not just a proxy: the `terrasoft` dep (param usually named
    // `Terrasoft`) must resolve its `.ViewItemType`/`.ContentType` enums exactly like the bare global — the real
    // fixtures ALWAYS receive Terrasoft as a define() param, so treating it as an opaque proxy dropped every
    // enum access (`Terrasoft.ViewItemType.CONTROL_GROUP` → null → group degraded to a plain container).
    if (p.type === "Identifier") {
      const kind = PLATFORM_DEP_KIND[amdDeps[i]] || "proxy";
      scope.set(p.name, { kind });
    }
  });
  // Top-level consts/vars in the factory body so BOTH `var x = "Foo"; return { name: x }` and
  // `var d = [ … ]; return { diff: d }` resolve. The AST parser (which replaced the vm) lost the array/object
  // alias case — a vm that EXECUTED the body would make the alias just work, and an aliased diff would silently
  // became []). Literals go straight in as values. Array/object initializers are stored as LAZY AST NODES,
  // not pre-computed values: pre-computing them with a throwaway diagnostics sink silently DROPPED any dynamic
  // construct inside (e.g. `var d=[{…, values: makeValues()}]`), so the aliased diff resolved to a hole with
  // NO diagnostic and the gate stayed green. Deferring to the reference site means the FINAL evaluator (with
  // the real diagnostics sink) descends the alias at its true path (`diff.0.values`), so an unresolved
  // structural value is flagged and the gate blocks — the alias case is now diagnosed exactly like an inline one.
  const body = factory.body?.type === "BlockStatement" ? factory.body.body : [];
  for (const st of body)
    if (st.type === "VariableDeclaration")
      for (const d of st.declarations) bindDeclaration(d, scope);
  return scope;
}

// The factory's return EXPRESSION — inline `return {…}`, an arrow implicit return, OR `return <expr>` where
// <expr> is an identifier alias / ternary / call. We return the argument NODE (any type) and let the static
// evaluator resolve it over the scope (so `var cfg={…}; return cfg;` resolves), instead of only accepting an
// inline object literal — the old behaviour silently produced an EMPTY page for an aliased/ternary return and
// the gate saw nothing to block. Returns null only when the factory has no return value at all.
function findFactoryReturn(factory) {
  if (factory.body.type !== "BlockStatement") return factory.body;   // arrow implicit return (any expression)
  for (const st of factory.body.body)
    if (st.type === "ReturnStatement" && st.argument) return st.argument;
  return null;
}

// An array literal's elements by position: a string literal's value, null for any other element (or a hole).
export const stringSlots = (arrayNode) => arrayNode.elements.map((el) => (el?.type === "Literal" && typeof el.value === "string" ? el.value : null));

// A `define("Name", [deps], function (…) { … return {…}; })` body as AST nodes — the one reader of the AMD shell,
// shared by `parseSchema` (a page) and the project-conventions GUID index (a constants module). Nothing is
// evaluated. Returns `{ error, deps }` on a body it cannot read (`deps` is what it read before failing), else
// `{ error: null, deps, depSlots, factory, returned }` (`returned` may be null; `depSlots` is the deps array by
// position, a slot that is no string literal null, so it pairs with the factory's parameters). `locations` adds line
// spans to the nodes; `onComment` receives every comment, as acorn reports it.
export function parseDefineModule(src, { locations = false, onComment } = {}) {
  const acornParse = getAcornParse(); // supply-chain gate — checks integrity, THEN loads the parser (never before)
  let ast;
  try { ast = acornParse(String(src ?? ""), { ecmaVersion: "latest", sourceType: "script", allowReturnOutsideFunction: true, locations, onComment }); }
  catch (e) { return { error: "acorn parse failed: " + String(e?.message || e), deps: [] }; }
  const call = findDefineCall(ast);
  if (!call) return { error: "no define() call found", deps: [] };
  const depsNode = call.arguments.find((a) => a.type === "ArrayExpression");
  const depSlots = depsNode ? stringSlots(depsNode) : [];
  const deps = depSlots.filter((d) => d != null);
  const factory = call.arguments.find((a) => a.type === "FunctionExpression" || a.type === "ArrowFunctionExpression");
  const name = call.arguments[0]?.type === "Literal" && typeof call.arguments[0].value === "string" ? call.arguments[0].value : null;
  if (!factory) return { error: "define() has no factory function", deps, name };
  return { error: null, deps, depSlots, name, factory, returned: findFactoryReturn(factory) };
}

// One JavaScript expression as an AST node, or null when the text is not one — a get-page bundle field (`deps`,
// `handlers`, `validators`, `converters`) is the SOURCE of an array or object literal. Nothing is evaluated.
// `locations` adds line spans (the lines of the source as given: the wrapping parenthesis shares its line 1);
// `onComment` receives every comment, as acorn reports it.
export function parseJsExpression(src, { locations = false, onComment } = {}) {
  const acornParse = getAcornParse(); // supply-chain gate — checks integrity, THEN loads the parser (never before)
  try {
    const ast = acornParse("(" + String(src ?? "") + "\n)", { ecmaVersion: "latest", sourceType: "script", locations, onComment });
    return ast.body.length === 1 && ast.body[0].type === "ExpressionStatement" ? ast.body[0].expression : null;
  } catch { return null; }
}

// Parse a Classic schema body into the effective-page inputs, WITHOUT executing it (AST + static eval).
// Same output shape as the previous vm-based parser (via buildSchemaResult), plus `astDiagnostics`: every
// construct the static evaluator could not resolve (fail-loud — surfaced for review, never silently guessed).
// The source rides on the result as a NON-enumerable `src`, so `mergeHierarchy` can ask whether a method's name
// occurs anywhere beyond its definitions, while every serialized or compared copy of the result is unchanged.
export function parseSchema(src, pkg) {
  const out = parseSchemaBody(src, pkg);
  if (typeof src === "string") Object.defineProperty(out, "src", { value: src, enumerable: false });
  return out;
}
function parseSchemaBody(src, pkg) {
  const mod = parseDefineModule(src, { locations: true });
  // the module's define() name (`BasePageProcessTemplate`, the page's own schema name), or null
  return { ...parseSchemaModule(src, pkg, mod), moduleName: mod.name ?? null };
}
function parseSchemaModule(src, pkg, mod) {
  const astDiagnostics = [];
  // `mod` is parsed with `locations: true` so each method node carries its 1-based line span — the plan cites WHERE
  // a behaviour lives in the classic body, which is what lets a reader check the engine's reading against the source.
  const amdDeps = mod.deps;
  if (mod.error) return { ...buildSchemaResult(pkg, src, mod.error, {}, amdDeps), astDiagnostics };
  const factory = mod.factory;
  const retArg = mod.returned;
  // A missing return is a ROOT-level structural hole (path "" → gate blocks): the schema contributes nothing.
  if (!retArg) { astDiagnostics.push({ kind: "no-return", path: "", snippet: "" });
    return { ...buildSchemaResult(pkg, src, null, {}, amdDeps), astDiagnostics }; }
  // The static eval is depth-capped (MAX_AST_DEPTH), but keep a belt: any residual stack blow-up on a
  // hostile body degrades to a clean parseError (→ gate blocks), never an uncaught RangeError crash.
  try {
    const scope = buildAstScope(factory, amdDeps);
    const captured = makeAstEvaluator(scope, astDiagnostics, src)(retArg, []);
    // The return resolved to something that is NOT a plain object (an alias to a dynamic value, a ternary the
    // evaluator could not decide, a call) → the effective page is empty. Flag it at the ROOT (path "") so the
    // gate blocks, instead of a silent clean run on a hollow page.
    if (captured == null || typeof captured !== "object" || Array.isArray(captured)) {
      astDiagnostics.push({ kind: "unresolved-return", path: "", snippet: src.slice(retArg.start, Math.min(retArg.end, retArg.start + 60)).replace(/\s+/g, " ") });
      return { ...buildSchemaResult(pkg, src, null, {}, amdDeps), astDiagnostics };
    }
    // Body facts are read from the AST the parse already produced — a second, independent pass over the SAME
    // nodes, so a failure here degrades the same way the value pass does (below), never half-populated.
    return { ...buildSchemaResult(pkg, src, null, captured, amdDeps),
      ...sectionActionsFromAst(retArg, scope, pkg),
      methodFacts: methodFactsFromAst(retArg, scope, factoryBindings(factory, mod.depSlots ?? amdDeps)), astDiagnostics };
  } catch (e) {
    const why = e instanceof RangeError ? "schema too deeply nested (evaluation aborted)" : String(e?.message || e);
    return { ...buildSchemaResult(pkg, src, "static evaluation failed: " + why, {}, amdDeps), astDiagnostics };
  }
}

// AMD define() dependency list → the CUSTOM modules that likely RENDER UI (ship their own CSS, or have a
// UI-ish name). A page composes such modules OUTSIDE its own diff, so their UI (buttons/labels/timers) is
// invisible to schema analysis. Framework utils (FormatUtils, BusinessRuleModule, ConfigurationEnums…) are
// excluded — only css-backed or UI-named deps qualify, keeping the signal high (E1: never flag noise).
// The UI-name test is ANCHORED to a trailing role suffix so a utility like `LabelHelper` / `GeneratorUtils`
// (contains a token but doesn't END in it) is NOT misflagged — only css-backed deps or true role names pass.
const UI_MODULE_RX = /(?:Label|Widget|Dashboard|Timeline|MiniPage|Generator|Gallery|Chart|Diagram)$/;
// stable, locale-aware string comparator for the deterministic diagnostic lists below (Array#sort's
// default coerces to string and sorts by code unit — explicit here so the ordering is intentional).
const byLocale = (a, b) => String(a).localeCompare(String(b));
function referencedUiModules(deps) {
  const names = (Array.isArray(deps) ? deps : []).filter(isStr);
  const css = new Set(names.filter(d => d.startsWith("css!")).map(d => d.slice(4).replace(/CSS$/, "")));
  return [...new Set(names.filter(d => !d.startsWith("css!"))
    .filter(m => css.has(m) || css.has(m.replace(/CSS$/, "")) || UI_MODULE_RX.test(m)))].sort(byLocale);
}

// ---- Per-method BODY FACTS (read the AST, never execute it) ---------------------------------------------
// The engine deliberately does not run schema bodies (see the SECURITY note on the parser). It does not have to:
// acorn already built the AST for every method, so the facts below come from reading it — which framework calls the
// method makes, which attributes it reads and writes, which sandbox messages it publishes/subscribes. They are what
// `categorize()` classifies a method from, and the only thing it may classify from: the plan states a method's
// behaviour from its body, never from its name.
//
// Bounded on purpose: the body is UNTRUSTED, so the walk carries a node budget and a depth cap, and a method that
// exceeds either is reported `truncated: true` (fail-loud) rather than silently half-analysed.
const MAX_WALK_NODES = 20000;
const MAX_WALK_DEPTH = 400;

// Render a callee as a readable dotted path (`this.callParent`, `this.sandbox.publish`, `Terrasoft.EntitySchemaQuery`).
// Returns null for a callee no static reading can name (a computed index, an immediately-invoked expression).
// how a member chain's ROOT reads in a dotted path: `this`, a plain identifier, or nothing nameable
function chainBaseName(base) {
  if (base?.type === "ThisExpression") return "this";
  return base?.type === "Identifier" ? base.name : null;
}

export function calleePath(node) {
  if (node?.type === "Identifier") return node.name;
  const chain = memberChain(node);
  if (!chain) return null;
  const base = chainBaseName(chain.base);
  if (base == null) return null;
  return [base, ...chain.path].join(".");
}

// The FIRST string-literal argument of a call — the attribute/message/service name in every classic idiom
// (`this.get("X")`, `this.sandbox.publish("Msg", …)`, `this.callService("Svc", …)`).
const firstStringArg = (call) => {
  const a = call.arguments?.[0];
  return a?.type === "Literal" && typeof a.value === "string" ? a.value : null;
};

// Which framework capability a callee path represents. One table so the taxonomy is inspectable and a new
// idiom is a one-line addition rather than a new branch buried in the walker.
const CALL_KIND_RX = [
  ["callParent", /(?:^|\.)callParent$/],
  ["esq", /EntitySchemaQuery|getEntityCollection|createEntitySchemaQuery|EntitySchemaManager/],
  // `sendSaveCardModuleResponse` IS a sandbox publish — its base body (CrtUIPlatform7x) builds the info object and
  // calls `sandbox.publish("CardModuleResponse", …)`. Classified from that definition, not from its name.
  ["publish", /(?:^|\.)sandbox\.publish$|(?:^|\.)sendSaveCardModuleResponse$/],
  ["subscribe", /(?:^|\.)sandbox\.subscribe$/],
  ["sandbox-load", /(?:^|\.)sandbox\.(?:load|unload)$/],
  ["process-launch", /ProcessModuleUtilities|executeProcess|RunProcessRequest|(?:^|\.)runProcess$|showProcessPage|openProcessByRecord/],
  ["service", /(?:^|\.)callService$|AjaxProvider|(?:^|\.)ServiceHelper\.|(?:^|\.)callConfigurationService$/],
  // each ANCHORED alternative carries its own group, so the trailing `$` visibly belongs only to that
  // alternative and never reads as applying to the whole alternation (S5850)
  ["dialog", /showInformationDialog|showConfirmationDialog|showMessageDialog|(?:(?:^|\.)utils\.showMessage$)/],
  ["validator", /addColumnValidator|(?:(?:^|\.)validate$)/],
  ["save", /(?:^|\.)save$|(?:^|\.)saveEntity$/],
  ["lookup", /openLookup|LookupUtilities|(?:^|\.)openCard$|(?:^|\.)getLookupValue$/],
  // Filter CONSTRUCTION is filtering logic even when no ESQ is created in the same method (the filter is often
  // built here and handed to a detail's filter method). Reporting it as "no call recognised" understated exactly
  // the behaviour that has to become a Freedom data-source filter.
  ["filter-build", /createColumnFilterWithParameter|createColumnIsNotNullFilter|createColumnInFilterWithParameters|createFilterGroup|createExistsFilter|(?:^|\.)createFilter$|filterGroup\.add/],
  // a system-setting read gates behaviour by configuration — it must be re-read on the Freedom side, not inlined
  ["sys-setting", /SysSettings/],
  // reloading fields / a detail after a change → a Freedom data-source reload request, not a no-op
  ["refresh", /(?:^|\.)refreshFields$|(?:^|\.)updateDetail(?:s)?$|(?:^|\.)reloadEntity$|(?:^|\.)reloadGridData$|(?:^|\.)loadEntity$/],
  ["feature-toggle", /getIsFeatureEnabled/],
  ["mixin-call", /(?:^|\.)mixins\./],
  // A call that CHANGES stand data by itself, wherever it runs: a system-setting write (the classic counter idiom
  // `postSysSettingsValue("XLastNumber", next)`), an insert / update / delete query, or the platform's number
  // generator. Recorded in `dataWrites` together with every `save`, and read by `writesOnOpen` in mapper.mjs: a page that reaches one of these while it opens
  // consumes data every time a browser check opens it. Not `BatchQuery`: it is a container, the usual way a page batches
  // its READS on open, and a batch that writes is still found through the insert / update / delete query added to it.
  ["data-write", /(?:^|\.)post(?:Personal)?SysSettingsValue$|(?:^|\.)(?:InsertQuery|UpdateQuery|DeleteQuery)$|(?:^|\.)getIncrement(?:Code|Number|Value)\w*$/],
];
const classifyCall = (p) => CALL_KIND_RX.filter(([, rx]) => rx.test(p)).map(([kind]) => kind);

// What a data-writing call writes, from its arguments: the first string argument (the system setting a
// `postSysSettingsValue` writes; `arg`, null for a class factory) or the `rootSchemaName` of a query's config object.
// null when no static reading names it; the call itself is still recorded.
function dataWriteTarget(node, arg) {
  if (arg) return arg;
  for (const a of node.arguments || []) {
    if (a?.type !== "ObjectExpression") continue;
    const p = a.properties.find((x) => staticPropKey(x) === "rootSchemaName");
    if (p?.value?.type === "Literal" && typeof p.value.value === "string") return p.value.value;
  }
  return null;
}

// Where a call's first string argument lands: `this.get("X")` reads an attribute, `this.set("X", …)` writes one,
// `sandbox.publish/subscribe("Msg")` moves a message. A table so a new accessor is one entry, not a new branch.
const ARG_SINKS = [
  [/(?:^|\.)get$/, "reads"],
  [/(?:^|\.)set$/, "writes"],
  [/(?:^|\.)sandbox\.publish$/, "publishes"],
  [/(?:^|\.)sandbox\.subscribe$/, "subscribes"],
  // `this.loadModule("SectionDashboardsModule", …)` / `this.sandbox.loadModule("…")`: a module the page renders INSIDE
  // itself from code, outside its `modules` block. A dashboards module loaded this way is a dashboard shown in the card,
  // which only the source names (plan-detectors.mjs).
  [/(?:^|\.)loadModule$/, "loadsModules"],
];

// A factory names the class it builds in a STRING argument — `Ext.create("Terrasoft.EntitySchemaQuery", …)` is the
// standard classic way to open a query, and classifying only the callee path sees `Ext.create` and nothing else. So
// the constructed class name is classified too: the evidence is in the argument, not in the call.
const CLASS_FACTORY_RX = /(?:^|\.)Ext\.create$|(?:^|\.)Terrasoft\.create$/;

// One data-writing call into `dataWrites`. A save writes the record too, so it joins the data writes with no target
// (the record is the page's own). Add-mode only while EVERY occurrence of the write sits inside an add-mode branch:
// one unguarded copy makes it a write on every open, the label that keeps a check from opening the page at all.
function recordDataWrite(node, dataWrites, { p, arg, factory, save, guarded }) {
  let target = null;
  if (!save) target = dataWriteTarget(node, factory ? null : arg);
  const write = { call: factory ? arg : p, target };
  const key = `${write.call}\u0000${target}`;
  dataWrites.set(key, { ...write, addModeOnly: guarded && (dataWrites.get(key)?.addModeOnly ?? true) });
}

// record ONE call/new expression into the fact sinks
function recordCall(node, sinks, guarded = false) {
  const p = calleePath(node.callee);
  if (!p) return;
  sinks.calls.add(p);
  (guarded ? sinks.addModeCalls : sinks.openCalls).add(p);
  const own = classifyCall(p);
  for (const k of own) sinks.kinds.add(k);
  recordAccessCheck(node, p, own, sinks);
  const arg = firstStringArg(node);
  const factory = !!arg && CLASS_FACTORY_RX.test(p);
  const built = factory ? classifyCall(arg) : [];
  for (const k of built) sinks.kinds.add(k);
  if (own.includes("save") || own.includes("data-write") || built.includes("data-write"))
    recordDataWrite(node, sinks.dataWrites, { p, arg, factory, save: own.includes("save"), guarded });
  if (own.includes("esq") || built.includes("esq")) recordQuery(node, sinks.queries);
  if (!arg) return;
  if (COLUMN_VALIDATOR_RX.test(p)) recordColumnValidator(node, arg, sinks.columnValidators);
  const hit = ARG_SINKS.find(([rx]) => rx.test(p));
  if (hit) sinks[hit[1]].add(arg);
}

// THE CHECKS THAT DECIDE WHO SEES WHAT: an operation right, a system setting, a feature toggle or a service answer.
// A layer that shows an element only to some users runs one of these and hides the element on its answer, so the
// check names the condition the element carries. `{ kind, name }` per check, keyed `kind name`. The kinds are the
// call kinds `classifyCall` already gives (a setting WRITE is a data write, not a check), plus the operation right.
const ACCESS_CHECK_KINDS = ["sys-setting", "feature-toggle", "service"];
const OPERATION_RIGHT_RX = /(?:^|\.)(?:checkCanExecuteOperations?|getCanExecuteOperation)$/;
const literalString = (n) => (n?.type === "Literal" && typeof n.value === "string" ? n.value : null);
const literalStrings = (n) => (n?.type === "ArrayExpression" ? n.elements.map(literalString).filter(Boolean) : [literalString(n)].filter(Boolean));
const propValue = (obj, key) => obj?.properties?.find((x) => x.type === "Property" && staticPropKey(x) === key)?.value;
// The `var config = { … }` declarations of one body, read once per body and only when a check passes a variable
// (the platform's `ServiceHelper.callService(config)` idiom).
function localObjects(sinks) {
  const body = sinks.body;
  if (!body.objects) {
    body.objects = new Map();
    walkAstBounded(body.fnNode.body, (n) => {
      if (n.type === "VariableDeclarator" && n.id?.type === "Identifier" && n.init?.type === "ObjectExpression" && !body.objects.has(n.id.name)) body.objects.set(n.id.name, n.init);
    });
  }
  return body.objects;
}
function configObject(arg, sinks) {
  if (arg?.type === "ObjectExpression") return arg;
  return arg?.type === "Identifier" ? localObjects(sinks).get(arg.name) || null : null;
}
function accessCheckNames(kind, node, sinks) {
  const [first, second] = node.arguments || [];
  if (kind !== "operation-right" && kind !== "service") return literalStrings(first);
  const cfg = configObject(first, sinks);
  if (kind === "operation-right") return cfg ? [...literalStrings(propValue(cfg, "operation")), ...literalStrings(propValue(cfg, "operations"))] : literalStrings(first);
  const service = cfg ? literalString(propValue(cfg, "serviceName")) : literalString(first);
  const method = cfg ? literalString(propValue(cfg, "methodName")) : literalString(second);
  if (!service) return [];
  return [method ? `${service}.${method}` : service];
}
function recordAccessCheck(node, p, own, sinks) {
  if (own.includes("data-write")) return;
  const kinds = ACCESS_CHECK_KINDS.filter((k) => own.includes(k));
  if (OPERATION_RIGHT_RX.test(p)) kinds.push("operation-right");
  for (const kind of kinds) for (const name of accessCheckNames(kind, node, sinks)) sinks.accessChecks.set(`${kind} ${name}`, { kind, name });
}
// The entity a query reads: the `rootSchemaName` of its config object, when a literal names it.
function recordQuery(node, queries) {
  const entity = dataWriteTarget(node, null);
  if (entity) queries.add(entity);
}
// `this.addColumnValidator("Amount", this.amountValidator)`: the column a validator guards, `{ column, method }` by
// `column method`. A validator passed as anything but `this.<method>` (an inline function) names no method: `null`.
const COLUMN_VALIDATOR_RX = /(?:^|\.)addColumnValidator$/;
function recordColumnValidator(node, column, out) {
  const fn = node.arguments?.[1];
  const method = fn?.type === "MemberExpression" && fn.object?.type === "ThisExpression" && !fn.computed ? fn.property?.name ?? null : null;
  out.set(`${column} ${method ?? ""}`, { column, method });
}

// push every child NODE of `node` onto the walk stack. Generic (every own value that is a node or array of
// nodes) so the walker needs no per-node-type child list to stay complete as the AST shape grows.
const WALK_SKIP_KEYS = new Set(["loc", "range", "start", "end", "type"]);
function pushChildren(node, depth, stack) {
  for (const key of Object.keys(node)) {
    if (WALK_SKIP_KEYS.has(key)) continue;
    const v = node[key];
    if (Array.isArray(v)) {
      for (const el of v) if (el?.type) stack.push([el, depth + 1]);
    } else if (v?.type) stack.push([v, depth + 1]);
  }
}
// The same bounded walk for any other untrusted body (a built Freedom page's handlers): `visit` sees every node once,
// in no particular order, and the result says whether the node budget or the depth cap cut the walk short.
export function walkAstBounded(root, visit) {
  let nodes = 0;
  const stack = [[root, 0]];
  while (stack.length) {
    const [node, depth] = stack.pop();
    if (!node || typeof node !== "object") continue;
    if (++nodes > MAX_WALK_NODES || depth > MAX_WALK_DEPTH) return { truncated: true };
    visit(node);
    pushChildren(node, depth, stack);
  }
  return { truncated: false };
}

// Walk one method body, collecting the facts above, on the bounded walker (iterative, so a deeply nested body cannot
// blow the call stack — the same reason the value evaluator carries MAX_AST_DEPTH).
// THE ADD-MODE BRANCH of a body: every call that runs only when the card is new — inside the consequent of
// `if (this.isAddMode())` (or `isNewMode` / `isCopyMode`, alone or as one operand of `&&`), the `? :` consequent, or
// the right side of `this.isAddMode() && …`. A negated test is not one, nor an `||` with any other operand: a call
// reads as add-mode only when the code proves it, so a doubtful case is a write on every open, the safe label. An `||`
// of mode tests alone (`this.isAddMode() || this.isCopyMode()`) is one: every operand is true only for a new card.
const ADD_MODE_TEST_RX = /^this\.(?:isAddMode|isNewMode|isCopyMode)$/;
function isAddModeTest(t) {
  if (t?.type === "CallExpression") return ADD_MODE_TEST_RX.test(calleePath(t.callee) || "");
  if (t?.type !== "LogicalExpression") return false;
  if (t.operator === "||") return isAddModeTest(t.left) && isAddModeTest(t.right);
  return t.operator === "&&" && (isAddModeTest(t.left) || isAddModeTest(t.right));
}
function addModeBranch(node) {
  if ((node.type === "IfStatement" || node.type === "ConditionalExpression") && isAddModeTest(node.test)) return node.consequent;
  return node.type === "LogicalExpression" && node.operator === "&&" && isAddModeTest(node.left) ? node.right : null;
}
function addModeCallNodes(body) {
  const guarded = new Set();
  walkAstBounded(body, (node) => {
    const branch = addModeBranch(node);
    if (branch) walkAstBounded(branch, (n) => { if (n.type === "CallExpression" || n.type === "NewExpression") guarded.add(n); });
  });
  return guarded;
}

function walkMethodBody(fnNode) {
  const calls = new Set(), kinds = new Set(), reads = new Set(), writes = new Set();
  const publishes = new Set(), subscribes = new Set(), dataWrites = new Map(), loadsModules = new Set();
  const addModeCalls = new Set(), openCalls = new Set(), queries = new Set(), columnValidators = new Map();
  const accessChecks = new Map(), body = { fnNode, objects: null };
  const guarded = addModeCallNodes(fnNode.body);
  // `new Terrasoft.EntitySchemaQuery({…})` is a NewExpression, NOT a CallExpression — handling only the latter
  // missed the single most common classic data-access idiom, so an ESQ-querying method reported no calls at all
  // and fell back to the name heuristic. Both node types carry `callee` + `arguments`, so one branch covers them.
  const { truncated } = walkAstBounded(fnNode.body, (node) => {
    if (node.type === "CallExpression" || node.type === "NewExpression")
      recordCall(node, { calls, kinds, reads, writes, publishes, subscribes, dataWrites, loadsModules, addModeCalls, openCalls, queries, columnValidators, accessChecks, body }, guarded.has(node));
  });
  const sorted = (s) => [...s].sort(byLocale);
  // `this.get("Resources.Strings.X")` is a RESOURCE read, not an attribute read — the classic API uses the same
  // accessor for both. Splitting them keeps `readsAttrs` a true list of view-model attributes (what a Freedom
  // handler binds to) and gives the localization step its own list.
  const isRes = (n) => n.startsWith("Resources.Strings.");
  return { calls: sorted(calls), kinds: sorted(kinds),
    readsAttrs: sorted(reads).filter((n) => !isRes(n)), readsResources: sorted(reads).filter(isRes),
    writesAttrs: sorted(writes),
    publishes: sorted(publishes), subscribes: sorted(subscribes),
    // only when the body loads a module by name: most bodies load none, and the key then stays out of the facts
    ...(loadsModules.size ? { loadsModules: sorted(loadsModules) } : {}),
    // the entities the body's queries read, and `{ column, method }` per `addColumnValidator` call: only when there
    // are some, like `loadsModules`
    ...(queries.size ? { queries: sorted(queries) } : {}),
    ...(columnValidators.size ? { columnValidators: sorted(columnValidators.keys()).map((k) => columnValidators.get(k)) } : {}),
    // the operation rights, system settings, feature toggles and services the body checks: only when there are some
    ...(accessChecks.size ? { accessChecks: sorted(accessChecks.keys()).map((k) => accessChecks.get(k)) } : {}),
    // `{ call, target, addModeOnly }` per distinct data-writing call (CALL_KIND_RX `data-write`, and saves), so a
    // plan can name WHAT it writes and whether only a new card runs it
    dataWrites: [...dataWrites.keys()].sort(byLocale).map((k) => dataWrites.get(k)),
    // the callee paths this body makes ONLY inside an add-mode branch (see `addModeCallNodes`)
    addModeOnlyCalls: sorted(addModeCalls).filter((c) => !openCalls.has(c)), truncated };
}

// A pure passthrough override (`f: function(){ this.callParent(arguments); }`) declares NO behaviour of its own.
// Recognising it is what keeps the worklist honest: a real base-template chain contributes hundreds of such
// overrides, and listing each as "imperative logic — review" would bury the methods that actually do something.
// the single statement's expression, whether it is `this.callParent(…)` or `return this.callParent(…)`
function loneExpression(st) {
  if (st.type === "ExpressionStatement") return st.expression;
  if (st.type === "ReturnStatement") return st.argument;
  return null;
}
function isCallParentOnly(fnNode, facts) {
  const body = fnNode.body?.type === "BlockStatement" ? fnNode.body.body : null;
  if (body?.length !== 1) return false;
  const expr = loneExpression(body[0]);
  if (expr?.type !== "CallExpression") return false;
  return /(?:^|\.)callParent$/.test(calleePath(expr.callee) || "") && facts.calls.length === 1;
}

// Resolve a node to an inline ObjectExpression, following a single-level scope alias (`var cfg = {…}; … cfg`)
// exactly as the value evaluator does. Returns null when it is not statically an object literal — for the
// factory return that is the same case which already produces an `unresolved-return` diagnostic.
// Used for BOTH the factory return and the `methods:` value: `methods: M` (an aliased object) is a real classic
// shape, and the value evaluator resolves it, so reading facts only from an inline literal made the two disagree
// about which methods the layer declares (see mergeMethods).
function objectNodeOf(node, scope) {
  if (node?.type === "ObjectExpression") return node;
  if (node?.type === "Identifier") {
    const m = scope.get(node.name);
    if (m?.kind === "node" && m.node.type === "ObjectExpression") return m.node;
  }
  return null;
}

// `methods: { … }` facts for one schema body. Empty array when the block is absent or not statically readable —
// the method NAMES still come from the evaluated object, so an unreadable body loses evidence, never members.
// an object-literal property's static key, or null when it is a spread / computed / unreadable key
export function staticPropKey(p) {
  if (p.type === "SpreadElement" || p.computed) return null;
  if (p.key?.type === "Identifier") return p.key.name;
  return p.key == null ? null : String(p.key.value);
}

export const isFnNode = (n) => n?.type === "FunctionExpression" || n?.type === "ArrowFunctionExpression";
// Any function node, a declaration included; and the first and last line of a node parsed with `locations`.
export const isFunction = (n) => isFnNode(n) || n?.type === "FunctionDeclaration";
export const lineOf = (n) => n?.loc?.start?.line ?? 0;
export const endLineOf = (n) => n?.loc?.end?.line ?? lineOf(n);

// `sendToVisa: VisaHelper.SendToVisaMethod` — the method is ASSIGNED FROM another module, so its body is not in
// this schema at all. That is not "no evidence": it says exactly where the behaviour lives, and the module is a
// define() dependency the ledger already tracks. Recording the reference is the difference between a blank cell
// the reader skips and "port this from VisaHelper".
// The `externalRef` of a method assigned from an expression the static reader cannot name (a call, a conditional):
// no module to read a body from. Exported so the wiring-only gate can tell it from a resolved reference.
export const UNRESOLVED_EXTERNAL_REF = "(not statically resolvable)";
// `externalModule` is the define() dependency the body is read from, or null when the reference has none: its root
// is `this` (a member of this same page), a platform module (`Terrasoft.emptyFn`), a local or a global. Only a
// reference with a module says where a body lives, so only it can be asked for that body's card.
function externalMethodFact(name, fn, ownership) {
  const ref = calleePath(fn) || (fn?.type === "Identifier" ? fn.name : null);
  return { name, lines: null, sloc: null, params: [], calls: [], kinds: [], readsAttrs: [], readsResources: [],
    writesAttrs: [], publishes: [], subscribes: [], dataWrites: [], addModeOnlyCalls: [], truncated: false,
    externalRef: ref || UNRESOLVED_EXTERNAL_REF, externalModule: dependencyOf(ref, ownership),
    callParentOnly: false, isEmpty: false };
}
// What each name the factory binds stands for, for `dependencyOf`: `{ dep }` for a parameter paired with a custom
// dependency, `{ alias }` for a top-level `var`/`let`/`const` initialised from a name or a dotted path (the node to
// follow), `{ local: true }` for anything else the factory owns (a platform parameter, a function declaration, any
// other initialiser). Parameters pair with the deps array BY POSITION (`depSlots`), so a non-literal slot pairs with
// nothing instead of shifting every later parameter. `reassigned` holds every name the factory may rebind after its
// declaration: what such a name holds when the schema reads it is not known statically, so it resolves to no dependency.
function factoryBindings(factory, depSlots) {
  const bindings = new Map();
  (factory?.params || []).forEach((p, i) => {
    if (p.type === "Identifier") bindings.set(p.name, paramBinding(depSlots[i]));
  });
  const block = factory?.body?.type === "BlockStatement" ? factory.body : null;
  for (const st of block?.body || []) for (const [name, binding] of statementBindings(st)) bindings.set(name, binding);
  return { bindings, deps: depSlots.filter((d) => typeof d === "string"), reassigned: reassignedNames(block) };
}
// Every name written anywhere in the factory after it is bound: an assignment (`=`, `+=`, a destructuring target), an
// update (`++`), a `for…in`/`for…of` target, or a second `var`/`let`/`const` of the same name (a redeclaration, or an
// inner scope's own — over-counting only makes a reference advisory). A walk the node budget cut short cannot prove a
// name is never written, so then every name counts as written.
const EVERY_NAME = Object.freeze({ has: () => true });
function reassignedNames(block) {
  const written = new Set(), declared = new Set();
  const { truncated } = walkAstBounded(block, (n) => {
    if (n.type === "AssignmentExpression") patternNames(n.left, written);
    else if (n.type === "UpdateExpression") patternNames(n.argument, written);
    else if ((n.type === "ForInStatement" || n.type === "ForOfStatement") && n.left.type !== "VariableDeclaration") patternNames(n.left, written);
    else if (n.type === "VariableDeclarator" && n.id.type === "Identifier") {
      if (declared.has(n.id.name)) written.add(n.id.name);
      declared.add(n.id.name);
    }
  });
  return truncated ? EVERY_NAME : written;
}
// The plain names a write target binds: `a`, `[a, b]`, `{ k: a, ...rest }`, `a = 1` in a pattern. A member target
// (`obj.x = …`) rebinds no name.
function patternNames(p, out) {
  if (p?.type === "Identifier") out.add(p.name);
  else if (p?.type === "ArrayPattern") p.elements.forEach((el) => patternNames(el, out));
  else if (p?.type === "ObjectPattern") p.properties.forEach((pr) => patternNames(pr.type === "RestElement" ? pr.argument : pr.value, out));
  else if (p?.type === "AssignmentPattern") patternNames(p.left, out);
  else if (p?.type === "RestElement") patternNames(p.argument, out);
}
function paramBinding(dep) {
  return typeof dep === "string" && !Object.hasOwn(PLATFORM_DEP_KIND, dep) ? { dep } : { local: true };
}
// The `[name, binding]` pairs one top-level statement of the factory introduces, in source order.
function statementBindings(st) {
  if (st.type === "FunctionDeclaration") return st.id ? [[st.id.name, { local: true }]] : [];
  if (st.type !== "VariableDeclaration") return [];
  return st.declarations.filter((d) => d.id.type === "Identifier")
    .map((d) => [d.id.name, d.init && calleePath(d.init) != null ? { alias: d.init } : { local: true }]);
}
// The custom define() dependency a reference is read from, resolved through the factory's own bindings first: a
// parameter paired with a dependency names it, an alias is followed to what it was initialised from, and any other
// name the factory binds (a local function, a platform parameter) is never a dependency, even when a dependency of
// the same name is declared. Only a name the factory does not bind falls back to the dependency's own name used as a
// global. A name the factory may rebind (`ownership.reassigned`) resolves to none, wherever it sits in an alias chain.
// `seen` stops an alias cycle (`var a = b, b = a`).
function dependencyOf(ref, ownership, seen = new Set()) {
  const root = ref?.split(".")[0];
  if (!root || root === "this" || seen.has(root) || ownership.reassigned.has(root)) return null;
  const bound = ownership.bindings.get(root);
  if (bound?.dep) return bound.dep;
  if (bound?.alias) return dependencyOf(calleePath(bound.alias), ownership, seen.add(root));
  if (bound) return null;
  return ownership.deps.includes(root) && !Object.hasOwn(PLATFORM_DEP_KIND, root) ? root : null;
}

// A body that is ONE `return { Key: <string> }` statement — the shape of a Classic hook that hands a lookup table to
// the platform (`onGetPageTips` returns a tip per connection column). Each value is a page string
// (`this.get("Resources.Strings.X")` → `{ resource: "X" }`) or a literal (`{ literal }`). Null when the body has any
// other shape or a value is neither: a partial map would read as the whole one.
function returnedStringMap(fn) {
  const body = fn.body?.type === "BlockStatement" ? fn.body.body : null;
  const ret = body?.length === 1 && body[0].type === "ReturnStatement" ? body[0].argument : null;
  if (ret?.type !== "ObjectExpression") return null;
  const out = {};
  for (const p of ret.properties) {
    const key = staticPropKey(p);
    const value = key == null ? null : stringValueOf(p.value);
    if (!value) return null;
    out[key] = value;
  }
  return out;
}
function stringValueOf(node) {
  if (node?.type === "Literal" && typeof node.value === "string") return { literal: node.value };
  if (node?.type !== "CallExpression" || !/^this\.get$/.test(calleePath(node.callee) || "")) return null;
  const arg = firstStringArg(node);
  return arg?.startsWith("Resources.Strings.") ? { resource: arg.slice("Resources.Strings.".length) } : null;
}

function ownMethodFact(name, fn) {
  const facts = walkMethodBody(fn);
  const returnsStrings = returnedStringMap(fn);
  const startLine = fn.loc?.start?.line ?? null;
  const endLine = fn.loc?.end?.line ?? null;
  return {
    name,
    lines: startLine == null ? null : { start: startLine, end: endLine },
    sloc: startLine == null ? null : endLine - startLine + 1,
    params: (fn.params || []).filter((x) => x.type === "Identifier").map((x) => x.name),
    ...facts,
    callParentOnly: isCallParentOnly(fn, facts),
    isEmpty: fn.body?.type === "BlockStatement" && fn.body.body.length === 0,
    ...(returnsStrings ? { returnsStrings } : {}),
  };
}

function methodFactsFromAst(retArg, scope, ownership) {
  const obj = objectNodeOf(retArg, scope);
  if (!obj) return [];
  const mo = objectNodeOf(obj.properties.find((p) => staticPropKey(p) === "methods")?.value, scope);
  if (!mo) return [];
  const out = [];
  for (const p of mo.properties) {
    const name = staticPropKey(p);
    if (!name) continue;
    out.push(isFnNode(p.value) ? ownMethodFact(name, p.value) : externalMethodFact(name, p.value, ownership));
  }
  return out;
}

// Extract a named function/method BODY by brace-matching (a regex can't balance braces) — scopes
// the getActions scan to that method only. Returns "" when the function isn't found (→ no hints, no noise).
function extractFnBody(src, name) {
  const openers = [
    new RegExp(name + String.raw`\s*[:=]\s*function\s*\([^)]*\)\s*\{`), // name: function(){  |  name = function(){
    new RegExp(name + String.raw`\s*\([^)]*\)\s*\{`),                    // name(){  (ES6 method shorthand)
  ];
  for (const re of openers) {
    const m = re.exec(src);
    if (!m) continue;
    return sliceBracedBody(src, m.index + m[0].length - 1); // from the index of the opening {
  }
  return "";
}

// The `{ … }` block starting at `open`, brace-counted but SKIPPING string literals and line/block comments so
// a `{`/`}` inside them is not counted (fixes mis-scoped getActions / section-action / column scans). Regex
// literals with braces stay a rare unhandled edge — acceptable for these hint-only text scans. A hand-advanced
// index (a while loop, not a for-counter) because comment/string spans jump `j` past whole regions in one step.
// An unbalanced source returns the remainder defensively rather than "".
function sliceBracedBody(src, open) {
  let depth = 0, j = open;
  while (j < src.length) {
    const c = src[j], c2 = src[j + 1];
    if (c === "/" && (c2 === "/" || c2 === "*")) {
      const skipped = skipComment(src, j);
      if (skipped == null) return src.slice(open + 1);   // unterminated line comment — nothing left to scan
      j = skipped; continue;
    }
    if (c === '"' || c === "'" || c === "`") { j = skipStringLiteral(src, j); continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return src.slice(open + 1, j);
    j++;
  }
  return src.slice(open + 1); // unbalanced source — return the remainder defensively
}

// Index just past the comment starting at `j`. null when a line comment runs to EOF with no newline.
function skipComment(src, j) {
  if (src[j + 1] === "/") {                              // line comment → skip to the newline
    const nl = src.indexOf("\n", j);
    return nl < 0 ? null : nl + 1;
  }
  const e = src.indexOf("*/", j + 2);                    // block comment → skip past the closing */
  return e < 0 ? src.length : e + 2;
}

// The source text of each top-level entry object inside the first `filters: [ … ]` array of `body` (a
// fixed-filters method body). Entry boundaries are tracked by BRACE depth (so a nested `caption:{…}` /
// `startDate:{}` doesn't split an entry) and the array end by BRACKET depth; strings are skipped so a brace
// inside a literal is never counted. Lets quickFilters read each filter's fields independently (order-safe).
function fixedFilterObjects(body) {
  const m = /filters\s*:\s*\[/.exec(body);
  if (!m) return [];
  const objs = [];
  const depth = { bracket: 1, brace: 0, start: -1 };
  let i = m.index + m[0].length;
  while (i < body.length && depth.bracket > 0) {
    const c = body[i];
    if (c === '"' || c === "'" || c === "`") { i = skipStringLiteral(body, i); continue; }
    trackFilterDepth(c, i, depth, body, objs);
    i++;
  }
  return objs;
}

// ---- getSectionActions items, read from the AST -----------------------------------------------------------------
// Read from the nodes `parseSchema` already built, never from the source text: nesting, a helper's parameters and
// a call's statement-vs-value position are structural facts here.
const NON_MENU_METHODS = new Set(["getButtonMenuItem", "callParent", "get", "set"]);
// The one heuristic. An action registered through neither a menu-item object nor a helper leaves no structural
// trace, so a statement-position call reading as a navigate/run name yields a NAME-ONLY item; a real declaration
// carries metadata and wins.
const MENU_HINT_RX = /^(?:navigateTo|goTo|run|open|process)[A-Z]\w+$/;

// `this.foo(…)` / `foo(…)` → "foo"; a longer path (`Terrasoft.utils.x`) → null, because only a method the schema
// itself could define is a candidate carrier.
function ownCallName(call) {
  const path = calleePath(call?.callee);
  if (!path) return null;
  const parts = path.split(".");
  if (parts.length === 1) return parts[0];
  return parts.length === 2 && parts[0] === "this" ? parts[1] : null;
}
// A menu property's static string, in the three forms classic uses: `X: "v"`, `X: { bindTo: "v" }`, and
// `X: $Resources.Images.V` (a member path, whose last segment is the name).
function menuPropValue(node) {
  if (node == null) return null;
  if (node.type === "Literal") return typeof node.value === "string" ? node.value : null;
  if (node.type === "ObjectExpression") {
    const bind = node.properties.find((p) => staticPropKey(p) === "bindTo");
    return bind ? menuPropValue(bind.value) : null;
  }
  const path = calleePath(node);
  return path ? path.split(".").pop() : null;
}
const menuProp = (obj, key) => obj.properties.find((p) => staticPropKey(p) === key)?.value ?? null;
const isSeparatorType = (v) => !!v && v.endsWith("MenuSeparator");
// A menu node: item, separator, or handler-less submenu container. Keyed on the properties classic gives them,
// not on the calling method, so every add shape is recognised without a callee list.
function isMenuNode(node) {
  if (node?.type !== "ObjectExpression") return false;
  if (menuProp(node, "Click") || menuProp(node, "Tag")) return true;
  if (isSeparatorType(menuPropValue(menuProp(node, "Type")))) return true;
  return !!(menuProp(node, "Caption") && menuProp(node, "Items"));
}
// One menu node's fields, read from its OWN properties.
function readMenuNode(obj) {
  const caption = menuPropValue(menuProp(obj, "Caption"));
  return {
    name: menuPropValue(menuProp(obj, "Click")) ?? menuPropValue(menuProp(obj, "Tag")) ?? null,
    caption: caption ? resourceKey(caption) : null,   // stored as the lookup key, not a qualified path
    condition: menuPropValue(menuProp(obj, "Enabled")),
    icon: menuPropValue(menuProp(obj, "ImageConfig")),
    separator: isSeparatorType(menuPropValue(menuProp(obj, "Type"))),
  };
}
// Ordered child nodes. Generic (every own value that is a node or array of nodes) so the walk stays complete as
// the AST shape grows.
export function childNodesOf(node) {
  const out = [];
  for (const key of Object.keys(node)) {
    if (WALK_SKIP_KEYS.has(key)) continue;
    const v = node[key];
    if (Array.isArray(v)) { for (const el of v) if (el?.type) out.push(el); }
    else if (v?.type) out.push(v);
  }
  return out;
}
// Menu nodes under `node`, in source order, tagged with nesting depth. A menu node's children are its submenu, so
// depth increments only there. Bounded by the member-facts walk limits.
function collectMenuNodes(node, depth, out, state) {
  if (!node || typeof node !== "object") return;
  if (++state.nodes > MAX_WALK_NODES || depth > MAX_WALK_DEPTH) { state.truncated = true; return; }
  const isMenu = isMenuNode(node);
  if (isMenu) out.push({ obj: node, depth });
  for (const child of childNodesOf(node)) collectMenuNodes(child, isMenu ? depth + 1 : depth, out, state);
}
// Calls in STATEMENT or RETURN position, braceless `if`/`else`/loop forms included. A carrier is called; a data
// read sits in value position and never appears here.
function statementCalls(fnNode) {
  const out = [];
  const visit = (st) => {
    if (!st || typeof st !== "object") return;
    const expr = loneExpression(st);
    if (expr?.type === "CallExpression") out.push(expr);
    for (const key of ["body", "consequent", "alternate", "block", "handler", "finalizer", "cases"]) {
      const v = st[key];
      if (Array.isArray(v)) v.forEach(visit);
      else if (v?.type) visit(v);
    }
  };
  (fnNode.body?.body || []).forEach(visit);
  return out;
}
// Every CallExpression in the body.
function allCalls(fnNode, state) {
  const out = [];
  const visit = (n) => {
    if (!n || typeof n !== "object" || ++state.nodes > MAX_WALK_NODES) return;
    if (n.type === "CallExpression") out.push(n);
    childNodesOf(n).forEach(visit);
  };
  visit(fnNode.body);
  return out;
}
// The locals this method builds its menu in: assigned from `this.callParent(…)`, used with `<id>.addItem(`, or
// handed back by `return`. Several are possible, and helper matching runs over all of them.
// A local assigned from `this.callParent(…)`, or handed back by `return`.
function collectionsFromStatements(fnNode) {
  const out = [];
  for (const st of fnNode.body?.body || []) {
    if (st.type === "ReturnStatement" && st.argument?.type === "Identifier") out.push(st.argument.name);
    if (st.type !== "VariableDeclaration") continue;
    for (const d of st.declarations) {
      const fromParent = d.init?.type === "CallExpression" && /(?:^|\.)callParent$/.test(calleePath(d.init.callee) || "");
      if (d.id?.type === "Identifier" && fromParent) out.push(d.id.name);
    }
  }
  return out;
}
// A local used as `<id>.addItem(…)`.
function collectionsFromAddItem(calls) {
  const out = [];
  for (const call of calls) {
    const c = call.callee;
    if (c?.type === "MemberExpression" && c.property?.name === "addItem" && c.object?.type === "Identifier") out.push(c.object.name);
  }
  return out;
}
function menuCollections(fnNode, calls) {
  const names = new Set([...collectionsFromStatements(fnNode), ...collectionsFromAddItem(calls)]);
  if (!names.size) names.add("actionMenuItems");
  return names;
}
// A helper HANDED the collection: `this.foo(actionMenuItems)`.
function helpersHandedCollection(calls, colls) {
  const out = [];
  for (const call of calls) {
    const name = ownCallName(call);
    const handed = (call.arguments || []).some((a) => a.type === "Identifier" && colls.has(a.name));
    if (name && handed && !NON_MENU_METHODS.has(name)) out.push(name);
  }
  return out;
}
// A helper whose returned item is ADDED: `actionMenuItems.addItem(this.foo())`.
function helpersReturningItem(calls, colls) {
  const out = [];
  for (const call of calls) {
    const c = call.callee;
    if (c?.type !== "MemberExpression" || c.property?.name !== "addItem") continue;
    if (c.object?.type !== "Identifier" || !colls.has(c.object.name)) continue;
    for (const a of call.arguments || []) {
      const n = a.type === "CallExpression" ? ownCallName(a) : null;
      if (n && !NON_MENU_METHODS.has(n)) out.push(n);
    }
  }
  return out;
}
const menuHelpers = (calls, colls) =>
  [...new Set([...helpersHandedCollection(calls, colls), ...helpersReturningItem(calls, colls)])];
// Identity, order and separator-delimited group. A separator is a group boundary, not an action. A node with no
// handler is a submenu CONTAINER: not published, because a checklist row for it could never be built, but its
// caption becomes the `parent` label its children carry.
function shapeMenuNodes(nodes, pkg) {
  const out = [];
  const parents = [];
  let group = 0;
  for (const { obj, depth } of nodes) {
    if (depth === 0) parents.length = 0;
    const { separator, ...item } = readMenuNode(obj);
    if (separator) { group++; continue; }
    parents[depth] = item.name || item.caption || null;
    if (!item.name || item.name === "callParent") continue;
    out.push({ ...item, parent: depth > 0 ? (parents[depth - 1] ?? null) : null,
      order: out.length, group, package: pkg });
  }
  return out;
}
// Resolve each menu helper against the schema's own methods and take the items it adds. ONE hop: a method a
// helper delegates to is RECORDED, never followed — `notFollowed` when this schema defines it, `unresolved` when
// nothing does.
function scanHelperNodes(names, methodNodes, nodes, state) {
  const helpers = [];
  const unresolved = [];
  const notFollowed = [];
  for (const name of names) {
    const fn = methodNodes.get(name);
    if (!fn) { unresolved.push(name); continue; }
    helpers.push(name);
    collectMenuNodes(fn.body, 0, nodes, state);
    const param = (fn.params || []).find((x) => x.type === "Identifier")?.name;
    const calls = allCalls(fn, state);
    const own = param ? menuHelpers(calls, new Set([param])) : statementCalls(fn).map(ownCallName)
      .filter((n) => n && !NON_MENU_METHODS.has(n));
    for (const callee of new Set(own)) (methodNodes.has(callee) ? notFollowed : unresolved).push(callee);
  }
  return { helpers, unresolved, notFollowed };
}
// Name-only hint items appended in place. Every value the parsed items already consumed is excluded, so a
// condition or caption matching the pattern is not republished as an action.
function appendHintItems(items, entry, pkg) {
  const seen = new Set();
  for (const i of items) for (const v of [i.name, i.condition, i.caption, i.icon]) if (v) seen.add(v);
  for (const call of statementCalls(entry)) {
    const name = ownCallName(call);
    if (!name || seen.has(name) || !MENU_HINT_RX.test(name)) continue;
    seen.add(name);
    items.push({ name, caption: null, condition: null, icon: null, parent: null,
      order: items.length, group: 0, package: pkg });
  }
}
// `{ items, helpers, unresolved, notFollowed }` for one schema. Empty on any path that did not reach a `methods:`
// object; the layer carries the parse error that explains it.
function sectionActionsFromAst(retArg, scope, pkg) {
  const empty = { sectionActions: [], sectionActionHelpers: [], sectionActionUnresolved: [], sectionActionNotFollowed: [] };
  const obj = objectNodeOf(retArg, scope);
  const mo = obj && objectNodeOf(obj.properties.find((p) => staticPropKey(p) === "methods")?.value, scope);
  if (!mo) return empty;
  const methodNodes = new Map(mo.properties
    .filter((p) => staticPropKey(p) && isFnNode(p.value)).map((p) => [staticPropKey(p), p.value]));
  const entry = methodNodes.get("getSectionActions");
  if (!entry) return empty;
  const state = { nodes: 0, truncated: false };
  const nodes = [];
  collectMenuNodes(entry.body, 0, nodes, state);
  const calls = allCalls(entry, state);
  const colls = menuCollections(entry, calls);
  const { helpers, unresolved, notFollowed } = scanHelperNodes(menuHelpers(calls, colls), methodNodes, nodes, state);
  const items = shapeMenuNodes(nodes, pkg);
  if (state.truncated) notFollowed.push("a body too large or too deeply nested to walk fully");
  appendHintItems(items, entry, pkg);
  return {
    sectionActions: items,
    sectionActionHelpers: helpers,
    sectionActionUnresolved: [...new Set(unresolved)],
    sectionActionNotFollowed: [...new Set(notFollowed)].filter((n) => !helpers.includes(n)),
  };
}

// One character of the depth walk: brackets bound the `filters` array, braces bound each entry object, and a
// brace returning to depth 0 closes an entry — its source text is pushed to `objs`.
function trackFilterDepth(c, i, depth, body, objs) {
  if (c === "[") depth.bracket++;
  else if (c === "]") depth.bracket--;
  else if (c === "{") { if (depth.brace === 0) { depth.start = i; } depth.brace++; }
  else if (c === "}" && --depth.brace === 0 && depth.start >= 0) {
    objs.push(body.slice(depth.start, i + 1));
    depth.start = -1;
  }
}

// Index just past the string literal opening at `body[i]`, so a brace/bracket inside a literal is never
// counted by the depth walk above. Escapes consume two characters.
function skipStringLiteral(body, i) {
  const quote = body[i];
  let j = i + 1;
  while (j < body.length && body[j] !== quote) { j += body[j] === "\\" ? 2 : 1; }
  return j + 1;
}

const isNum = (v) => typeof v === "number";
const isStr = (v) => typeof v === "string";
// `x` when it is a string / number, else null — the normalizers below apply this to nearly every field, and
// as a named helper each application costs no cognitive complexity in the caller.
const strOrNull = (v) => (isStr(v) ? v : null);
const numOrNull = (v) => (isNum(v) ? v : null);
function safeKeys(o) { return o && typeof o === "object" ? Object.keys(o).filter(k => typeof k === "string") : []; }
function plainObj(o) { return o && typeof o === "object" && !Array.isArray(o) ? o : {}; }

// ---- Imperative-member capture: `attributes` / `messages` / `mixins` ------------------------------------
// These three blocks are read in full: reading `attributes` for their KEYS at most, and `messages` / `mixins` not at all,
// so the behaviour they declare could not be reported, let alone accounted for. The values are ordinary object
// literals, so the SAME static evaluator that already resolved `diff`/`businessRules` has them in hand — no
// function body is executed or read here. Only the sub-keys whose value is a FUNCTION collapse to the AST_FN
// placeholder, and those are recorded as names (`fnKeys`) rather than dropped.

// Is this evaluated value the function placeholder? (`AST_FN` is a Symbol, so it would vanish from JSON —
// every sink below converts it to a name instead of letting it disappear.)
const isFnPlaceholder = (v) => v === AST_FN;

// One `attributes` entry → the facts that decide its Freedom target. `lookupListConfig.filters` and
// `dependencies` are the two imperative shapes with an exact Freedom analog (filter handler / on-change
// handler), so they are surfaced explicitly instead of being folded into an opaque "attribute exists".
function attributeFact(name, def) {
  const d = plainObj(def);
  const llc = plainObj(d.lookupListConfig);
  const filters = Array.isArray(llc.filters) ? llc.filters : [];
  const columns = Array.isArray(llc.columns) ? llc.columns.filter(isStr) : [];
  // `dependencies: [{ columns: [...], methodName: "x" }]` — the classic "recompute Y when X changes" wiring.
  const deps = (Array.isArray(d.dependencies) ? d.dependencies : []).map((raw) => {
    const e = plainObj(raw);
    return { columns: (Array.isArray(e.columns) ? e.columns : []).filter(isStr), methodName: strOrNull(e.methodName) };
  }).filter((e) => e.columns.length || e.methodName);
  return {
    name,
    // a function-valued sub-key (`value: function(){…}`, a `dependencies[].methodName` body elsewhere) is
    // imperative logic on the attribute itself — name it so the ledger can account for it.
    fnKeys: Object.keys(d).filter((k) => isFnPlaceholder(d[k])),
    lookupFilters: filters.length,
    // each filter object's own keys — enough for the plan to say WHAT is filtered without reading a function
    lookupFilterKeys: [...new Set(filters.flatMap((f) => safeKeys(f)))].sort(byLocale),
    lookupColumns: columns,
    dependencies: deps,
    dataValueType: numOrNull(d.dataValueType),
    // `value` may be a static default, a function, or unresolved — keep the three cases distinct
    value: ["number", "string", "boolean"].includes(typeof d.value) ? d.value : null,
    valueIsFn: isFnPlaceholder(d.value),
    isRequired: typeof d.isRequired === "boolean" ? d.isRequired : null,
    isCollection: d.isCollection === true,
    caption: strOrNull(d.caption),
    // `isVirtual`-style marker used by some schemas; the mapper also infers virtuality from the entity columns
    isLookup: d.isLookup === true || !!llc.entitySchemaName,
    referenceSchema: strOrNull(llc.entitySchemaName),
    // what the attribute stands for: `columnPath` maps a column of a related source, and `type` is its
    // ViewModelColumnType (the symbolic name, `ENTITY_COLUMN` / `VIRTUAL_COLUMN` / ..., or a numeric literal)
    columnPath: strOrNull(d.columnPath),
    columnType: isStr(d.type) || isNum(d.type) ? d.type : null,
  };
}

function attributeFacts(attrs) {
  const o = plainObj(attrs);
  return safeKeys(o).map((k) => attributeFact(k, o[k]));
}

// `messages: { "Name": { mode, direction } }` — the sandbox contract. `mode`/`direction` resolve to their
// SYMBOLIC name (PTP / BROADCAST / PUBLISH / SUBSCRIBE / …) via the TAG_SYMBOLIC terminal; a numeric literal
// in the body is kept as the number, and anything unresolved stays null (never guessed).
function messageFacts(messages) {
  const o = plainObj(messages);
  return safeKeys(o).map((k) => {
    const m = plainObj(o[k]);
    // a symbolic name (PUBLISH / PTP) or a numeric literal is kept AS WRITTEN; anything unresolved stays null
    const pick = (v) => (isStr(v) || isNum(v) ? v : null);
    return { name: k, mode: pick(m.mode), direction: pick(m.direction) };
  });
}

// `mixins: { LocalName: "Terrasoft.SomeMixin" }` — behaviour mixed in from ANOTHER schema. The mixin's own
// members are outside this page body entirely, so the act of mixing in is the member we can account for.
function mixinFacts(mixins) {
  const o = plainObj(mixins);
  return safeKeys(o).map((k) => ({ name: k, module: strOrNull(o[k]) }));
}

function normalizeDiff(diff) {
  if (!Array.isArray(diff)) return [];
  // pass the index explicitly rather than handing `normalizeDiffOp` straight to `.map` — the second parameter
  // it reads IS the AST index (carried as `astIndex`), and `.map` would also feed it a third `array` argument.
  return diff.map((op, i) => normalizeDiffOp(op, i)).filter(op => op && op.name !== "?");
}

// A LITERAL option value (`value: true` / `0` / `"high"`), or null when the key carries something else (an
// object — e.g. a `{bindTo}` binding — or an array). `false`/`0`/`""` are legal values and must survive.
const primitiveOrNull = (x) => (typeof x === "boolean" || typeof x === "number" || typeof x === "string" ? x : null);

// caption resource key: `caption.bindTo`, else a bare string, else null.
const captionKey = (v) => (v.caption && isStr(v.caption.bindTo) ? v.caption.bindTo : strOrNull(v.caption));

// The CONTROL LABEL's own caption (`labelConfig: { caption: … }`), modelled as its OWN field and never folded into
// `caption`. Folding them would make `remove properties: ["labelConfig"]` unrepresentable: there would be
// no `labelConfig` slot left to clear, the op would pass the membership test and change nothing, and the lower
// layer's custom label would survive a removal the runtime honours — a silent wrong answer in place of today's
// warning. Precedence is resolved at PROJECTION time, mirroring the platform's own `getLabelCaption`
// (`ViewGeneratorV2` L1675-1689, already documented at `mapping-table.mjs` TIP_LABEL): `config.caption`, then
// `labelConfig.caption`, then the column's own title.
const labelCaptionKey = (v) => {
  const lc = plainObj(v.labelConfig);
  return isStr(lc.caption?.bindTo) ? lc.caption.bindTo : strOrNull(lc.caption);
};

// field help/tooltip — accept `hint.bindTo`, `hint.content.bindTo`, or a bare string.
function hintKey(v) {
  if (isStr(v.hint?.bindTo)) return v.hint.bindTo;
  if (isStr(v.hint?.content?.bindTo)) return v.hint.content.bindTo;
  return strOrNull(v.hint);
}

// visibility: static false / a dynamic expression (bind/rule) / true; null = this op didn't set it.
function visibility(v) {
  if (typeof v.visible === "boolean") return v.visible;
  return v.visible && typeof v.visible === "object" ? "dynamic" : null;
}

// enablement: the STATIC literal only. A dynamic `enabled: {bindTo: "canX"}` is already a handler binding and is
// read there; what had no home at all was `enabled: false` — `handlerBindings` skips a literal and
// `unmodelledValueKeys` excludes the key, so a button Classic disables by default reached the plan looking
// always-enabled. `null` means this op did not state it.
function enablement(v) {
  return typeof v.enabled === "boolean" ? v.enabled : null;
}

// The two other static field-state literals a field reads: `readonly: true` (the same story as `enabled: false` —
// a literal `handlerBindings` skips) and `controlConfig: { protect: true }`, the masked (password-style) text edit.
// A masked field becomes a masked (password-style) input, so the flag has to reach the field projection.
// `null` means this op did not state it.
function readOnlyLiteral(v) {
  return typeof v.readonly === "boolean" ? v.readonly : null;
}
function protection(v) {
  const p = plainObj(v.controlConfig).protect;
  return typeof p === "boolean" ? p : null;
}

// A null/non-object slot (a sparse hole `[ , {…}]` or the residue of an unresolved spread) must not fall
// straight through to `op.index`/`op.name` below and threw a raw TypeError. Return null here and let the
// null-safe filter in normalizeDiff drop it. `astIndex: i` (the ORIGINAL position in the AST diff) is carried
// on every surviving op so the dynamic-property reporter (migrate.mjs) can match a `diff.<i>.values.*`
// diagnostic to its element by that index instead of by array position — which drifts once any op is
// dropped here (null slot or nameless "?"), the label-desync the reporter otherwise hit.
function normalizeDiffOp(op, i) {
  if (op == null || typeof op !== "object") return null;
  const v = plainObj(op.values);
  const labelCaption = labelCaptionKey(v);   // computed once: both `hasCaption` and the field below read it
  const opIndex = numOrNull(op.index); // diff-op index fallback (RV5, used for `order` below)
  return {
    operation: isStr(op.operation) ? op.operation : "?",
    name: isStr(op.name) ? op.name : "?",
    parentName: strOrNull(op.parentName),
    propertyName: strOrNull(op.propertyName),
    index: opIndex,
    bindTo: strOrNull(v.bindTo),
    itemType: numOrNull(v.itemType),      // the element KIND — the whole ViewItemType vocabulary (see AST_VIEW_ITEM_TYPE)
    contentType: numOrNull(v.contentType),
    // The item's OWN declared data type. PRECEDENCE, verified against the runtime and the reverse of what this
    // comment said before: `ViewGeneratorV2.getItemDataValueType` (CrtNUI 7.8.0 L1796-1810) returns
    // `config.dataValueType` FIRST and only consults the view-model column when the item declares none — so the
    // item's own value OVERRIDES the column, it is not a fallback to it. The guard there is `Ext.isEmpty`, and
    // `Ext.isEmpty(0)` is false, so `dataValueType: 0` (GUID) is a legal declared value: test with `!= null` /
    // `Object.hasOwn`, never with truthiness. Reading it is still the mapping task's business; what
    // changes here is only that the recorded precedence is now the right way round.
    dataValueType: numOrNull(v.dataValueType),
    isTab: op.propertyName === "tabs",
    // `labelConfig.caption` counts here too: once it can supply the rendered label, reading only `v.caption` reports
    // "this op states no caption" about an op that states one.
    hasCaption: !!(v.caption || labelCaption),
    // caption resource key (tab/group/detail label) — carried so the real caption is shown for
    // cross-check instead of only a synthesized placeholder.
    caption: captionKey(v),
    // the control label's own caption — a SEPARATE key from `caption`, see `labelCaptionKey`
    labelCaption,
    // RV5 — real fixtures often set the diff-op `index` (position in the parent) WITHOUT `values.order`;
    // fall back to `index` so such items keep their intended position instead of collapsing to order:null.
    order: isNum(v.order) ? v.order : opIndex,
    // classic grid coordinates — preserved so the mapper reproduces the real multi-column layout
    // (e.g. a wide 3-column header) instead of inventing a single narrow column.
    layout: normalizeLayout(v.layout),
    // tooltip resource key (classic `tip.content.bindTo = "Resources.Strings.XTip"`) — carried to the
    // Freedom field so hints aren't lost; and the component `generator` (image/photo etc.) for
    // recognising non-field components the mapper otherwise drops.
    tip: v.tip?.content && isStr(v.tip.content.bindTo) ? v.tip.content.bindTo : null,
    hint: hintKey(v),
    generator: strOrNull(v.generator),
    // a button's `tag`: the process-page template routes its click handler by it (`SaveData`, `ClosePage`, a custom one)
    tag: strOrNull(v.tag),
    visible: visibility(v),
    enabled: enablement(v),
    readonly: readOnlyLiteral(v),
    protect: protection(v),
    // Handler bindings on the item (`click: {bindTo:"onSaveClick"}`, `change: "onXChange"`, `changeMethod`, …).
    // These are the CONTROL end of a method's trigger: without them a button's click handler could only be
    // guessed at from its name, which `04-units.md` explicitly rules out as evidence.
    handlers: handlerBindings(v),
    handlerConverters: handlerConverters(v),
    // item 3 — PER-KIND CONFIG CAPTURE. A RADIO_GROUP binds its selection through a NESTED
    // `value: { bindTo: "<col>" }`, not through the top-level `bindTo` a field uses, and each of its options is a
    // CHILD item carrying a literal `value` plus its own caption. Both are captured here together with the mapping
    // row that consumes them: capturing the binding alone builds a plain input and silently drops the option
    // captions, which is the exact failure the ticket names. `optionValue` keeps `false` and `0` — they are legal
    // option values, so the test is key presence + primitiveness, never truthiness.
    valueBindTo: strOrNull(plainObj(v.value).bindTo),
    optionValue: Object.hasOwn(v, "value") ? primitiveOrNull(v.value) : null,
    astIndex: i, // original AST diff position — for diagnostic→element matching after filtering (E3)
    // Which keys this op's `values` actually CARRIES. Required because `numOrNull` collapses "key absent" and
    // "key present but not statically a number" into the same `null`, and the runtime treats those two as
    // opposites (see `replayMerge`). Without this the merge rule cannot be implemented at all.
    valuesKeys: new Set(safeKeys(v)),
    // `remove` with a `properties` array is a DIFFERENT operation from a plain remove: it deletes the named keys
    // and KEEPS the element (core `json-applier.js` L726-730). Carried here because dropping it made the engine
    // tombstone an element the runtime still renders — the one divergence in this family that HIDES real UI.
    properties: Array.isArray(op.properties) ? op.properties.filter(isStr) : null,
    // An `insert` may register an ALIAS (a top-level op property, not inside `values`): core `json-applier.js` calls
    // `saveAlias` from `insert` (L629). A later op may then target the element by the alias name, and the alias can
    // also EXCLUDE whole operations or individual merge properties from ever applying (L583-591, L601-608).
    alias: op.alias && isStr(op.alias.name) ? {
      name: op.alias.name,
      excludeProperties: Array.isArray(op.alias.excludeProperties) ? op.alias.excludeProperties.filter(isStr) : [],
      excludeOperations: Array.isArray(op.alias.excludeOperations) ? op.alias.excludeOperations.filter(isStr) : [],
    } : null,
    // The body STATED a kind and this engine could not resolve it to a number (a member `AST_VIEW_ITEM_TYPE`
    // lacks, or a non-static expression). Distinct from "stated no kind": the remedy is to extend the engine's
    // pinned table, not to go read the page.
    itemTypeUnresolved: Object.hasOwn(v, "itemType") && numOrNull(v.itemType) === null,
  };
}

// Every `values` property that names a view-model METHOD, as `{ <property>: <methodName> }`. Accepts both the
// `{bindTo:"m"}` wrapper and the bare-string form, on the classic event/handler property vocabulary.
const HANDLER_PROPS = new Set(["click", "change", "changeMethod", "handler", "onChange", "onClick",
  "enabled", "visible", "readonly", "required", "getSrc", "onPhotoChange", "selectionChanged", "onKeyDown"]);
function handlerBindings(v) {
  const out = {};
  for (const [k, raw] of Object.entries(plainObj(v))) {
    if (!HANDLER_PROPS.has(k)) continue;
    const bound = plainObj(raw).bindTo;
    let name = null;
    if (isStr(raw)) name = raw;
    else if (isStr(bound)) name = bound;
    // a bound METHOD name, not a bound attribute: attribute bindings are resolved elsewhere (visibility/rules),
    // and a name that matches no method simply yields no trigger — the caller cross-references the method map.
    if (name) out[k] = name;
  }
  return out;
}

// The classic `bindConfig.converter` of each bound handler property, as `{ <property>: <converter> }`
// (`enabled: { bindTo: "X", bindConfig: { converter: "invertBooleanValue" } }`). Classic applied the converter to X,
// so a consumer that binds the property straight to X must not do it without the converter. An inline function has
// no name to carry; it is recorded as such.
function handlerConverters(v) {
  const out = {};
  for (const [k, raw] of Object.entries(plainObj(v))) {
    if (!HANDLER_PROPS.has(k)) continue;
    const converter = plainObj(plainObj(raw).bindConfig).converter;
    if (converter != null) out[k] = isStr(converter) ? converter : "(inline function)";
  }
  return out;
}

function normalizeLayout(l) {
  if (!l || typeof l !== "object") return null;
  const n = (x) => (isNum(x) ? x : null);
  const out = { column: n(l.column), colSpan: n(l.colSpan), row: n(l.row), rowSpan: n(l.rowSpan) };
  return Object.values(out).some(v => v !== null) ? out : null;
}

function normalizeDetails(d) {
  const out = {};
  for (const k of safeKeys(d)) {
    const e = plainObj(d[k]);
    const f = plainObj(e.filter);
    out[k] = { schemaName: strOrNull(e.schemaName),
               entitySchemaName: strOrNull(e.entitySchemaName),
               detailColumn: strOrNull(f.detailColumn),
               masterColumn: strOrNull(f.masterColumn),
               // the page resource that titles this detail (`details.<X>.captionName`), first in Classic's title order
               captionName: strOrNull(e.captionName) };
  }
  return out;
}

// `modules` = the sub-modules a classic page composes INSIDE itself (widgets, dashboards, and the embedded
// profile CARD of a linked record). The identity lives in `config`, not in `moduleName`: real OOTB bodies
// (ContactPageV2/AccountPageV2, verified on-stand) carry NO `moduleName` at all and name the embedded schema
// in `config.schemaName`, with the wiring in `config.parameters.viewModelConfig`. Dropping `config` (as this
// did) is what left an embedded profile card unrecognisable — the mapper saw a nameless module and the page
// lost the card. Keep the whole wiring so mapProfileCards can recognise the pattern STRUCTURALLY.
function normalizeModules(m) {
  const out = [];
  if (m && typeof m === "object") for (const k of Object.keys(m)) {
    const e = m[k] || {};
    const cfg = plainObj(e.config);
    const vmc = plainObj(plainObj(cfg.parameters).viewModelConfig);
    out.push({
      key: k,
      moduleName: isStr(e.moduleName) ? e.moduleName : null,
      // the embedded schema this module renders (e.g. AccountProfileSchema, SectionActionsDashboard)
      schemaName: strOrNull(cfg.schemaName),
      // profile-card wiring: `masterColumnName` = the lookup ON THE MASTER page whose value IS the profiled
      // record's Id (BaseProfileSchema loads the profile entity from it); `profileColumnName` = the column on
      // the PROFILED entity pointing back at the master, used only to pre-fill a newly ADDED linked record
      // (BaseProfileSchema.getDefaultProfileColumnValues). Verified against the platform schema, not inferred.
      masterColumnName: strOrNull(vmc.masterColumnName),
      profileColumnName: strOrNull(vmc.profileColumnName),
      // the actions/DCM dashboard module carries `masterColumnName` TOO — but nested per entity under
      // `dashboardConfig`, never on `viewModelConfig` itself. Recording the key lets the mapper exclude that
      // shape instead of mistaking every dashboard for a profile card.
      hasDashboardConfig: vmc.dashboardConfig != null && typeof vmc.dashboardConfig === "object",
      // a record-scoped CARD WIDGET (a small indicator/chart stored in SysWidgetDashboard, e.g. the
      // KPI charts on a Campaign page) carries the two coordinates the migrator needs to convert it: `recordId`
      // (the SysWidgetDashboard record) and `widgetKey` (which widget in it). normalizeModules dropped both as
      // non-boolean values, leaving the widget an unconvertible generic `component`. Keep them so mapWidgets can
      // recognise the widget and emit a concrete card-widget decision; a module missing EITHER stays generic.
      widgetKey: strOrNull(vmc.widgetKey),
      recordId: strOrNull(vmc.recordId),
      // display flags the classic card toggled (IsPhoneVisible, …) — booleans on viewModelConfig. They say
      // WHICH extra values the card showed, which the Freedom native card may not cover.
      displayFlags: Object.fromEntries(Object.entries(vmc).filter(([, v]) => typeof v === "boolean")),
    });
  }
  return out;
}

// ruleType 0=BINDPARAMETER,1=FILTRATION ; property 0=Visible,1=Enabled,2=Required,3=Readonly
const RULE_TYPE = { 0: "BINDPARAMETER", 1: "FILTRATION" };
const PROP = { 0: "Visible", 1: "Enabled", 2: "Required", 3: "Readonly" };

// Extract a rule's condition tree (leftExpression attribute/path, comparison, rightExpression value)
// so the mapper can emit COMPLETE business rules (not just an action + prose note).
function sanitizeConditions(conds) {
  if (!Array.isArray(conds)) return [];
  // Drop null/non-object entries (a sparse hole or unresolved spread inside a rule's `conditions`). Without this,
  // `c.comparisonType` below threw an UNCAUGHT TypeError here in mergeHierarchy — breaking the documented
  // `runMigration ... does NOT throw` contract (a hostile/malformed body would crash the CLI with a raw stack).
  return conds.filter((c) => c && typeof c === "object").map(c => {
    const l = c.leftExpression || {}, r = c.rightExpression || {};
    return {
      comparison: typeof c.comparisonType === "number" ? c.comparisonType : null,
      left: { attribute: isStr(l.attribute) ? l.attribute : null, path: isStr(l.attributePath) ? l.attributePath : null },
      right: { value: ["number", "string", "boolean"].includes(typeof r.value) ? r.value : null,
               dataValueType: typeof r.dataValueType === "number" ? r.dataValueType : null },
    };
  });
}

// mergeHierarchy(schemas, opts)
//   schemas    — the schema's own schemas, base->top in true dependency order (F1).
//   opts.seedTemplate — parsed parent-TEMPLATE schemas (e.g. the BaseModulePageV2→…→BaseEntityPage
//     chain) merged FIRST, so base containers (Header/ProfileContainer/Tabs) and base tabs (ESNTab…)
//     exist before the schema's own schemas patch them (F2). Seed packages define only LAYOUT context:
//     every produced element is tagged `fromTemplate` (F9) so the mapper migrates only the page's own
//     content (fields/rules/details/methods/components touched by a schema schema) and treats
//     template-only elements — e.g. the 300+ framework methods on BaseEntityPage — as context, not
//     payload. Without this, seeding the full chain floods the ChangeSet with base noise.
//   opts.noParentTemplate — the manifest's declaration that the page has no parent template; only rewords the
//     no-seed caveat on a never-defined remove.
// Single source of truth for a freshly-DEFINED diff item's record shape. BOTH the `insert` branch and
// the `merge`-onto-absent stub produce this exact shape; keeping one factory means a new field is added
// in ONE place — the asymmetric-drift risk RV4 hit (a field added to one branch, missed in the other).
// The `values` keys an op DECLARED that this engine models on NO item field. `replayRemoveProperties`
// already had to answer exactly this question for a `remove … properties` op, and answers it against
// `REMOVABLE_ITEM_PROPS` — so the SAME set decides it here, rather than a second hand-kept list that could drift
// from the first. (Referencing it from a function defined above its `const` is fine: this only runs during a fold,
// long after module init.)
//
// Recorded because a section's `merge DataGrid` carries `controlColumnName` / `applyControlConfig` /
// `controlCellClass` — real configuration with no Freedom analog, which must not vanish at PARSE time: the fixed
// field set in `normalizeDiffOp` keeps what it models and drops the rest, so nothing downstream could even name
// what was lost. The list mapper raises each one as a named open item instead.
// Op-level keys (`parentName`, `propertyName`, `index`) are not in `values` and so never reach this set.
//
// SEED OPS CONTRIBUTE NOTHING HERE, and that is the difference between a usable signal and an unusable one.
// Measured on the real `LeadSectionV2` bundle (14 layers + 20 seed, read from a stand): counting every layer put
// THIRTY keys on `DataGrid` — `collection`, `primaryColumnName`, `sortColumn`, `linkClick`, `enterkeypressed` and
// the rest of `BaseDataView`'s own grid wiring — and only three of them (`controlColumnName`,
// `applyControlConfig`, `controlCellClass`) came from the section. Base-template wiring is not an unanswered
// question: it is what every Classic list has, and the Freedom list page provides its own. Raising thirty open
// items to reach the three that matter would bury them, so the set records only what a CLIENT layer declared.
function unmodelledValueKeys(op, seed) {
  const out = new Set();
  if (seed) return out;
  for (const k of op.valuesKeys || []) if (!REMOVABLE_ITEM_PROPS.has(k)) out.add(k);
  return out;
}
// `seed` = the defining op came from a parent-template schema (templateOwned); `pkg` = the defining schema; `layer` =
// the defining op's position in the fold, recorded as the layer that placed the item under `parent`.
function makeItem(op, seed, pkg, layer) {
  return {
    name: op.name, parent: op.parentName, propertyName: op.propertyName,
    parentSetLayer: layer, parentSetBySeed: seed, // read by `cascadeRemove`; a move carrying `parentName` overwrites both
    bindTo: op.bindTo, itemType: op.itemType, contentType: op.contentType, dataValueType: op.dataValueType,
    isTab: op.isTab, removed: false, provenance: [pkg], order: op.order, layout: op.layout,
    tip: op.tip, hint: op.hint, generator: op.generator, visible: op.visible, enabled: op.enabled, caption: op.caption, tag: op.tag,
    readonly: op.readonly, protect: op.protect,
    labelCaption: op.labelCaption, // `labelConfig.caption` — the label's own text, ranked below `caption`
    // COPY, not the parsed op's own object: `replayRemoveProperties` deletes entries from this map, and sharing
    // the reference wrote that deletion back into the parsed schema — a second merge of the SAME parsed input
    // then saw a handler that the first run had removed. Harmless while nothing read the map, load-bearing now
    // that an absent entry is what distinguishes a modelled handler from an unmodelled static literal.
    handlers: { ...op.handlers }, // control→method bindings; the CONTROL end of a method's trigger
    handlerConverters: { ...op.handlerConverters }, // the `bindConfig.converter` riding on a bound handler property
    valueBindTo: op.valueBindTo, optionValue: op.optionValue, // nested `value.bindTo` / a literal option value
    itemTypeUnresolved: !!op.itemTypeUnresolved, // the body named a kind this engine's table could not resolve
    templateOwned: seed, // the DEFINING insert's origin — never overwritten by a later merge/move
    // The FIRST CLIENT layer that defined or touched this element — set once, never overwritten. Not the tail of
    // `provenance`: a later layer that only HIDES an element (`merge visible:false`) is not the one that declares it
    // and owns its handler, and on a base element the head of `provenance` is the seed, which the client never
    // changed. Null while only seed layers have touched it.
    declaringPackage: seed ? null : pkg,
    // Declared-but-unmodelled `values` keys, accumulated across every op that touches this item (see
    // `unmodelledValueKeys`). A Set inside the fold; the projection emits a SORTED array so output stays
    // deterministic (the plan hash is over content, and a Set's iteration order is insertion order).
    unmodelledProps: unmodelledValueKeys(op, seed),
  };
}

// ⚠ SEVERITY — the axis `eff.warnings` lacked. Two values, and the sentence that decides each is
// written here so a NEW producer cannot be added without answering it:
//   "correctness" — the op targeted something that DOES NOT EXIST (an item no lower schema defined), or the seed is
//                   not a real fetched body. The engine's reading of the page is wrong or unsafe, and the remedy is
//                   an act the operator CAN perform (fix schema order F1 / fetch the base seed F2) ⇒ the gate blocks.
//   "fidelity"    — the mapping the engine produced is RIGHT; some EFFECT of the op is not represented in the item
//                   model. There is nothing to fix in the body or the seed — only in this engine — so the gate's
//                   remedy would be an instruction nobody can act on ⇒ advisory, never a block. Same reasoning the
//                   `unknown-enum-member` exemption already uses (migrate.mjs `isStructuralDiag`).
// The two producers whose severity is decided AFTER the fold, not at the op: a plain `remove` and a `merge` of a name
// nothing below defined. At replay time each is indistinguishable from F1/F2, so it is recorded as `correctness`; once
// the whole fold has run, `settleUndefinedOps` asks the question the severity sentence above turns on. If NO applicable
// op anywhere in the SUPPLIED fold (seed or layer) DEFINES that name — inserts, moves, sets, parents under or aliases
// it — the op targeted something that exists on no reading of the SUPPLIED chain, and the Classic runtime ignores it:
// `JsonApplier.remove` finds nothing and changes nothing, `JsonApplier.merge` finds nothing and returns `false`, which
// `applyOperations` discards. A `merge` of the name is not a definition: it patches an element and places none, so a
// name only merges mention is as undefined as a name nothing mentions. Schema order cannot be wrong for a name no
// supplied schema defines, so F1 is ruled out and the operator has nothing to reorder.
// COMPLETENESS ASSUMPTION — F2 is NOT ruled out, only made unlikely. Absence from the supplied fold proves absence
// in Classic only when the supplied chain is the whole chain, and nothing here can prove that: `looksSkeletal`
// (< 5 methods / all stubs) blocks, but `possiblyPartial` (5..149 methods) is advisory only, `noParentTemplate: true`
// disables the no-seed gate reason (migrate.mjs `computeGate`), and even a 150+-method seed can be missing a parent
// layer. So the demotion to `fidelity` keeps the gate open, but the hint never claims "not a seed problem": it says
// "no effect in Classic unless the chain is incomplete", and when the seed is partial or absent it says outright that
// the seed may lack the name.
// A name some applicable op DOES define keeps `correctness` — that is the genuine ordering / seed signal — with ONE
// exception, the restate idiom: the op's OWN layer also inserts the name and no LOWER layer references it. A layer's
// merges and removes run before its inserts, so the op hits nothing and the insert defines the element; references
// from HIGHER layers land on that inserted element, so they are no ordering signal either. See `settleUndefinedOps`.
// `migrate.mjs` blocks on `correctness` only, and quotes each warning's OWN hint rather than pasting one summary
// sentence ("op hit a missing item / skeletal seed") onto every producer — that string sent a 12-hour investigation
// to the wrong file.
const SEVERITY = { CORRECTNESS: "correctness", FIDELITY: "fidelity" };

// diff replay — one op against the accumulated item map. `warnings` collects the non-fatal diagnostics.
// ALIASES. `saveAlias` (core `json-applier.js` L554-566) keys the table by the ALIAS's declared name and stores the
// REAL item name on it — an inversion worth stating, because it is what lets a later op refer to the element by the
// alias. Two further effects: `excludeOperations` makes a whole operation on that name a no-op (L601-608, with the
// carve-out that a `remove` carrying `properties` is never excluded), and `excludeProperties` drops individual keys
// from a merge (L583-591). The table is singleton state that survives every layer — `applyDiff` resets it only when
// the source object is empty (L793-795), i.e. once — so an alias registered in layer 1 keeps acting in layer 9.
// No `alias` appears in the harvested corpus (130 schema bodies, 5 real pages), so this path is synthetic.
function saveAlias(aliases, op) {
  if (op.alias) aliases.set(op.alias.name, { ...op.alias, realName: op.name });
}
function aliasFor(aliases, name) { return aliases.get(name) || null; }
// The item an op targets, resolving the alias when the literal name is not in the map.
// A record the RUNTIME does not have counts as NOT in the map, so the op falls through to the alias as
// Classic does (literal name absent → alias). Three such records:
//   * a `neverDefined` tombstone — the diagnostic record `replayRemove` leaves for a remove that hit nothing
//     (`Early: remove "Old"` → `Later: insert "Real", alias {name:"Old"}` → `Top: remove "Old"`);
//   * a real tombstone (`removed`) — Classic deleted the element (`Early: insert "Old"` → `Mid: remove "Old"` →
//     `Later: insert "Real", alias {name:"Old"}` → `Top: remove "Old"`);
//   * an `engineOnlyStub` — a merge onto nothing, which Classic ignored (`Early: merge "Old"` → `Later: insert
//     "Real", alias {name:"Old"}` → `Top: remove "Old"`).
// In all three Top's op must not land on the literal record and leave `Real` alive: Classic removes it through
// the alias. The fallback needs a LIVE alias target: with no alias (or a dead target) the literal record is kept, so
// the move-resurrect idiom (`remove X` → `move X`) lands on its tombstone and resurrects it only when no LIVE alias
// target exists; with one, the move lands on the alias target and X stays removed (Classic's lookup across layers).
// With NO literal record at all there is nothing to keep, so the op lands on the alias target's record, live or dead.
// A dead one makes the op a repeated remove of an element already gone: the runtime's `findItemInfo` matches
// neither name in the live tree and does nothing; the engine only re-marks that tombstone — no new record, no warning.
function isRuntimeAbsent(item) {
  return !!(item.neverDefined || item.removed || item.engineOnlyStub);
}
function resolveTarget(items, aliases, name) {
  const own = items.get(name);
  if (own && !isRuntimeAbsent(own)) return name;
  const a = aliasFor(aliases, name);
  const real = a && items.get(a.realName);
  if (real && (!own || !isRuntimeAbsent(real))) return a.realName;
  return name;
}
function isExcludedByAlias(aliases, op) {
  if (op.operation === "remove" && op.properties?.length) return false; // never excluded — runtime carve-out
  const a = aliasFor(aliases, op.name);
  return !!a && a.excludeOperations.includes(op.operation);
}

// `layer` = the op's position in the fold. Two records are stamped with it, because `cascadeRemove` compares them:
// `parentSetLayer` — the layer that last placed the item under its current parent (the op that created the record, or
// a move carrying a `parentName`) — and `removedLayer` — the layer that removed it.
function replayDiffOp(op, items, { seed, pkg, aliases, undefinedOps, layer }, warnings) {
  const target = aliases ? resolveTarget(items, aliases, op.name) : op.name;
  const cur = items.get(target);
  if (op.operation === "insert") {
    if (aliases) saveAlias(aliases, op);
    items.set(op.name, makeItem(op, seed, pkg, layer));
    return;
  }
  // An aliased op works on the REAL item, so every branch below must see the resolved name, not the written one.
  // The excluded-property set is captured HERE, while the written name is still available: the table is keyed by the
  // ALIAS name, so looking it up after the rewrite would find nothing.
  const aliasExcluded = aliases ? (aliasFor(aliases, op.name)?.excludeProperties || []) : [];
  if (target !== op.name || aliasExcluded.length) op = { ...op, name: target, aliasExcluded };
  if (op.operation === "set") return replaySet(op, cur, items, { seed, pkg, layer }, warnings);
  if (op.operation === "merge") return replayMerge(op, cur, items, { seed, pkg, undefinedOps, layer }, warnings);
  if (op.operation === "move") return replayMove(op, cur, { seed, pkg, layer }, warnings);
  if (op.operation === "remove") {
    // the `properties` form is a different operation wearing the same name: it patches an element, like a merge
    if (op.properties?.length) {
      return cur ? replayRemoveProperties(op, cur, { seed, pkg }, warnings) : replayRemovePropertiesOfMissing(op, pkg, warnings);
    }
    return replayRemove(op, cur, items, { seed, pkg, undefinedOps, layer }, warnings);
  }
}

// The three IDENTITY properties, merged by the RUNTIME's rule — which is key PRESENCE, never the value.
// `JsonApplier.merge` takes `Object.keys(config.values)` (core `utils/common/json-applier.js` L583-585) and assigns
// unconditionally (L702-705). So a later layer carrying an `itemType` key AT ALL overwrites the base — including with
// `null`/`undefined`/a member this engine cannot resolve. Keeping the lower layer's kind is the one provably wrong
// answer: it reports a RADIO_GROUP the runtime has ALREADY turned into a plain bound field, because
// `ViewGeneratorV2.generateStandardItem` routes every unrecognised itemType to `default -> generateModelItem`
// (CrtNUI 7.8.0 L626-628) with no throw and no log. The engine's old value-based guard hid that behaviour change.
// Its own function so `replayMerge` keeps its guard chain at nesting level 0 (S3776 ceiling), same reason as
// `isStructuralDiag` / `methodLedgerDetail`.
function mergeIdentityProps(op, cur, pkg, warnings, opName = "merge") {
  for (const k of ["contentType", "itemType", "dataValueType"]) {
    if (!op.valuesKeys?.has(k)) continue;
    if (op.aliasExcluded?.includes(k)) continue;   // the alias forbids this key (json-applier.js L583-591)
    if (k === "itemType" && cur.itemType != null && op.itemType == null) {
      warnings.push({ op: opName, name: op.name, schema: pkg, severity: SEVERITY.FIDELITY,
        hint: `this layer restates \`itemType\` with a value the engine cannot resolve, so the base kind (${cur.itemType}) is CLEARED — the runtime renders such an element as a plain bound field (generateModelItem). If this platform version carries a member the engine lacks, add it to AST_VIEW_ITEM_TYPE.` });
    }
    cur[k] = op[k];
  }
  if (op.valuesKeys?.has("itemType")) cur.itemTypeUnresolved = !!op.itemTypeUnresolved;
}

// own fns so `replayMerge` stays under the Sonar CC 15 ceiling (S3776), same reason as `mergeIdentityProps`.
function applyMergeOrderVisible(op, cur) {
  for (const k of ["order", "visible", "enabled", "readonly", "protect"]) { if (op[k] != null) cur[k] = op[k]; }
  // A layer that states `enabled` / `readonly` as a binding (`enabled: { bindTo: "IsEditable" }`) replaces a lower
  // layer's literal: the runtime writes the key whole, so the field is not statically disabled or read-only.
  // `valuesKeys` records that the key was stated; a null literal means it was stated as something other than a boolean.
  for (const k of ["enabled", "readonly"]) {
    if (op[k] == null && op.valuesKeys?.has(k) && !op.aliasExcluded?.includes(k)) cur[k] = null;
  }
}
// Key PRESENCE for these too, not truthiness — see the comment on the call site in `replayMerge`.
function applyMergeContentFields(op, cur) {
  for (const k of ["bindTo", "layout", "tip", "hint", "caption", "generator", "tag"]) {
    if (op.valuesKeys?.has(k) && !op.aliasExcluded?.includes(k)) cur[k] = op[k];
  }
}

// A CLIENT layer reconfigured an existing element. `schemaTouched` and `declaringPackage` move together: the section
// mapper reads a section-declared element's package off `declaringPackage`, so an arm that set one without the other
// would publish `package: null` for an element a client layer changed.
function markClientTouch(cur, seed, pkg) {
  if (seed) return;
  cur.schemaTouched = true;
  cur.declaringPackage ??= pkg;
}

// A layer that restates a handler property restates its binding whole: its converter (or the lack of one) replaces
// the earlier layer's, while the converters of the properties it leaves alone are kept.
function restateConverters(prev, op) {
  const out = { ...prev };
  for (const k of Object.keys(op.handlers)) {
    const converter = op.handlerConverters?.[k];
    if (converter == null) delete out[k]; else out[k] = converter;
  }
  return out;
}

// A layer that restates a handler property as anything but a binding (`enabled: false` over a lower layer's
// `enabled: {bindTo:"X"}`) replaces the binding: the runtime writes the key whole (core `json-applier.js` L702-705),
// so the lower layer's handler and its converter are gone. Keeping them let a stale binding override the literal.
function dropRestatedHandlers(op, cur) {
  for (const k of op.valuesKeys || []) {
    if (!HANDLER_PROPS.has(k) || Object.hasOwn(op.handlers || {}, k) || op.aliasExcluded?.includes(k)) continue;
    if (cur.handlers) delete cur.handlers[k];
    if (cur.handlerConverters) delete cur.handlerConverters[k];
  }
}

// patch in place; carry contentType/itemType too — a later schema can introduce a control hint
// (e.g. mark a text field as lookup, contentType 5); dropping it made control selection wrong.
function replayMerge(op, cur, items, { seed, pkg, undefinedOps, layer }, warnings) {
  if (!cur) {
    // merge onto an item no lower schema defined: record a stub with the SAME shape as an insert
    // (RV4 — carry layout/tip/hint/generator/visible/caption too, so a `visible:false`/tip/caption on
    // this first merge-definition isn't silently dropped). templateOwned marks the first def's origin.
    // ENGINE-ONLY, and marked as such. The runtime does NOT do this: `JsonApplier.merge` finds no item, returns
    // `false` (core `json-applier.js` L688) and `applyOperations` discards that return value (L301) — a silent no-op.
    // The stub is a diagnostic (a merge onto nothing can mean a missing base seed or schemas out of order), and
    // without the flag a consumer reads it as an element that is actually on the rendered page. The warning is
    // provisional: `settleUndefinedOps` demotes it, and drops the stub, when nothing in the fold defines the name.
    const stub = { ...makeItem(op, seed, pkg, layer), engineOnlyStub: true };
    items.set(op.name, stub);
    const warning = { op: "merge", name: op.name, schema: pkg, severity: SEVERITY.CORRECTNESS, hint: "merge onto an item no lower schema defined — base-template element not seeded (F2) or schemas out of order (F1). Recorded as an ENGINE-ONLY stub (`engineOnlyStub`): the runtime silently does nothing here, so this element is NOT on the rendered page." };
    warnings.push(warning);
    undefinedOps.push({ record: stub, warning, layer, seed });
    return;
  }
  mergeIdentityProps(op, cur, pkg, warnings);
  // a MERGE is the op that most often carries configuration this engine models nowhere (a section's
  // `merge DataGrid` sets `controlColumnName` / `applyControlConfig` / `controlCellClass`). ACCUMULATE rather than
  // replace: two layers may each add their own unmodelled key to the same element, and the last one to run is not
  // the only one that took effect.
  for (const k of unmodelledValueKeys(op, seed)) cur.unmodelledProps.add(k);
  applyMergeOrderVisible(op, cur);
  // Key PRESENCE for these too, not truthiness. The runtime writes whatever `values` carries, including `""` and
  // `false` (core `json-applier.js` L702-705). A truthiness guard here dropped a layer that deliberately BLANKS a
  // caption or UNBINDS a control — the engine would then report a caption the page does not show. Same rule as
  // `mergeIdentityProps`, so content and identity properties stop behaving differently for no reason.
  applyMergeContentFields(op, cur);
  // `labelConfig` is ONE diff key modelled as the `labelCaption` field, so the presence test is on the DIFF key —
  // a layer that restates `labelConfig` (the WorkInternalRequest custom-label idiom) must be able to overwrite a
  // lower layer's label, and `caption` never appears in its `values` at all.
  if (op.valuesKeys?.has("labelConfig") && !op.aliasExcluded?.includes("labelConfig")) cur.labelCaption = op.labelCaption;
  // Both `valueBindTo` and `optionValue` are derived from ONE diff key (`value`), so the presence test is on that
  // key and both fields move together: a layer that restates `value` as a binding must also clear a literal an
  // earlier layer set, and the reverse. Testing the derived fields separately would leave the loser behind.
  if (op.valuesKeys?.has("value") && !op.aliasExcluded?.includes("value")) {
    cur.valueBindTo = op.valueBindTo;
    cur.optionValue = op.optionValue;
  }
  dropRestatedHandlers(op, cur);
  // handler bindings ACCUMULATE across layers (a later schema can add a click handler to a base control without
  // restating the ones already bound) — overwriting the map wholesale would drop the lower layer's trigger.
  if (op.handlers && Object.keys(op.handlers).length) {
    cur.handlers = { ...cur.handlers, ...op.handlers };
    cur.handlerConverters = restateConverters(cur.handlerConverters, op);
  }
  cur.provenance.push(pkg);
  markClientTouch(cur, seed, pkg); // a CLIENT schema reconfigured this (possibly base-owned) element
}

// classic idiom: `remove` then `move` = reposition — the element ends up PRESENT at the new
// spot. So a move onto a tombstoned item RESURRECTS it (else a displayed field silently vanishes,
// e.g. Product's IsArchive/"Inactive" checkbox).
function replayMove(op, cur, { seed, pkg, layer }, warnings) {
  if (!cur) {
    warnings.push({ op: "move", name: op.name, schema: pkg, severity: SEVERITY.CORRECTNESS, hint: `move to '${op.parentName}' but the item was never defined — move dropped; check base seed (F2) / schema order (F1)` });
    return;
  }
  if (op.parentName) { cur.parent = op.parentName; cur.parentSetLayer = layer; cur.parentSetBySeed = seed; }
  // a reposition also carries the NEW order/index — apply it so tab/field ordering survives the move
  // (updating only the parent would let a pure reorder silently keep the old position).
  if (op.order != null) { cur.order = op.order; }
  // A `move` also carries its OWN `values`, and the runtime applies them: `convertMoveOperationToRemove` turns the
  // move into a remove + an insert and then does `Ext.apply(insertOperationItem, operationItem)` (core
  // `json-applier.js` L283-289), so every key the move op states lands on the reinserted item. Applying only
  // parent/order dropped an `itemType` restated by a move — a real occurrence: ContactPageV2's `SiteEventDetail` is
  // moved by `EventTracking` with `values: { itemType: Terrasoft.ViewItemType.DETAIL }`. There the value merely
  // repeats what `SiteEvent`'s insert already set, so nothing was visibly wrong; a move that states a DIFFERENT
  // kind was silently ignored. Same key-presence rule as `merge`, same helper, so the two cannot drift apart.
  mergeIdentityProps(op, cur, pkg, warnings, "move");
  // A resurrected tombstone is a LIVE element again, so it drops the never-defined marks too: a stale
  // `neverDefined` would make `resolveTarget` treat the alive item as absent and send a later op on its name to an
  // alias target instead (`remove Old` → `move Old` → `insert Real alias Old` → `merge Old` would patch `Real`).
  if (cur.removed) {
    cur.removed = false; cur.removedBy = null; cur.removedBySeed = false;
    delete cur.neverDefined; delete cur.noOpRemove; delete cur.removedLayer;
  }
  cur.provenance.push(pkg);
  markClientTouch(cur, seed, pkg); // a CLIENT schema repositioned this (possibly base-owned) element
}

// removedBySeed: a template-internal remove (base template dropping a base element) is context,
// not a client B6 decision — the mapper filters it out like every other template-only element.
function replayRemove(op, cur, items, { seed, pkg, undefinedOps, layer }, warnings) {
  if (cur) {
    // A CLIENT layer re-removing a stray name only a SEED layer removed before. The seed's own no-op is
    // pre-closed as template-owned (`settleUndefinedOps`), so without a record of its own the client's remove —
    // a client decision — would be hidden behind the template's closed note. It gets its own provisional warning.
    const reRemovesSeedStray = cur.neverDefined && cur.removed && cur.removedBySeed && !seed;
    cur.removed = true; cur.removedBy = pkg; cur.removedBySeed = seed; cur.removedLayer = layer;
    if (reRemovesSeedStray) recordUndefinedRemove(cur, { seed, pkg, undefinedOps, layer }, warnings);
    return;
  }
  // `unmodelledProps` is carried even on a TOMBSTONE, and it is not decoration: a `remove` of an item nothing
  // defined records this stub, and a LATER layer may legitimately `merge` onto that same name (classic's
  // remove-then-restate idiom) — which reaches `cur.unmodelledProps.add(...)` and would throw on a stub without
  // the field. Every item record in this fold carries the same shape, exactly as `makeItem`'s own comment requires.
  // `neverDefined` marks it as a DIAGNOSTIC record the runtime does not have — `resolveTarget` must not
  // let it shadow a real alias target registered later.
  const tomb = { name: op.name, removed: true, removedBy: pkg, removedBySeed: seed, removedLayer: layer, provenance: [pkg],
    declaringPackage: seed ? null : pkg, unmodelledProps: new Set(), neverDefined: true };
  items.set(op.name, tomb);
  recordUndefinedRemove(tomb, { seed, pkg, undefinedOps, layer }, warnings);
}
// A `remove` carrying `properties` on a name no lower schema defined. It patches an element rather than dropping one,
// and it stays `correctness`: the op expects the element to exist, which points at the seed (F2) or schema order (F1).
// It never enters `undefinedOps`, so `settleUndefinedOps` cannot demote it, and it leaves no item record: nothing is
// removed, and no property removal is recorded.
function replayRemovePropertiesOfMissing(op, pkg, warnings) {
  warnings.push({ op: "remove", name: op.name, schema: pkg, severity: SEVERITY.CORRECTNESS, hint: `remove of properties (${op.properties.join(", ")}) on an item no lower schema defined — base-template element not seeded (F2) or schemas out of order (F1). The runtime silently does nothing here, exactly as for a merge onto nothing.` });
}
// Provisional: `settleUndefinedOps` re-decides the severity once the whole fold is known. `seed` is
// captured HERE, at replay time: the tombstone's own `removedBySeed` is overwritten by any later remove of the name,
// so reading it at settle time judged a seed layer's fact by a client layer's op.
function recordUndefinedRemove(tomb, { seed, pkg, undefinedOps, layer }, warnings) {
  const warning = { op: "remove", name: tomb.name, schema: pkg, severity: SEVERITY.CORRECTNESS, hint: "remove of an item no lower schema defined — recorded as tombstone; check base seed / schema order" };
  warnings.push(warning);
  undefinedOps.push({ record: tomb, warning, layer, seed });
}

// The names each APPLICABLE op of one layer references, recorded into `refs` (name → [{pkg, operation,
// layer}]). Called on the layer's BUCKETS, i.e. after `splitDiffOps`, so the set is exactly what the runtime runs:
// an unknown `operation` lands in no bucket and an alias-excluded op is dropped there, so neither can manufacture a
// reference. What counts:
//   * the `name` of an insert / merge / move / set — the op defines or patches that element;
//   * the `parentName` of an insert / move — a child placed under the name, so something expects it to exist
//     (a `merge` / `set` carrying `parentName` places nothing, and a `remove` carrying one removes nothing);
//   * `alias.name` on an insert — the alias registration. A remove of that name is resolved THROUGH the alias once it
//     is registered, so a remove that ran before the registration is the F1 ordering signal, not a no-op. NOT when
//     the alias lists `remove` in `excludeOperations`: a plain remove of the name is then dropped after the
//     registration and hits nothing before it, so no schema order lets it reach the target (`isExcludedByAlias`).
// A `remove` (plain or with `properties`) is never a reference: two layers removing the same stray name are still
// two no-ops.
const REFERENCE_BUCKETS = ["insert", "merge", "move", "set"];
const aliasExcludesRemove = (alias) => Array.isArray(alias.excludeOperations) && alias.excludeOperations.includes("remove");
function recordReferences(buckets, pkg, layer, refs) {
  const add = (name, operation) => {
    if (!isStr(name)) return;
    if (!refs.has(name)) refs.set(name, []);
    refs.get(name).push({ pkg, operation, layer });
  };
  for (const bucket of REFERENCE_BUCKETS) {
    for (const op of buckets[bucket]) {
      add(op.name, op.operation);
      if (bucket === "insert" || bucket === "move") add(op.parentName, "parentName");
      if (bucket === "insert" && op.alias && !aliasExcludesRemove(op.alias)) add(op.alias.name, "alias");
    }
  }
}
// The reference that best explains an undefined op recorded in layer `layer`. A LATER layer is preferred — it is the
// one the runtime ran after the op, i.e. the genuine F1 ordering signal. A LOWER hit did NOT give the op an item to hit
// (a `move` onto nothing, a child `parentName` under a base element the seed lacks, …), so it points at the seed (F2)
// rather than at order; a SAME-layer hit is either the restate idiom (see settle) or a child under a name the layer
// itself never defines. When the op's OWN layer inserts the name, only a LOWER reference can have broken the idiom
// (`isRestateIdiom`), so that one is named — the same-layer insert and any later reference act on the inserted element
// and explain nothing.
function pickReference(list, layer) {
  if (list.some((r) => r.layer === layer && r.operation === "insert")) return list.find((r) => r.layer < layer) || list[0];
  return list.find((r) => r.layer > layer) || list.find((r) => r.layer === layer) || list[0];
}
// How the seed limits what a "nothing defines it" verdict proves — the seed-completeness assumption.
function seedCaveat(seedState, name) {
  if (seedState === "declaredNone") return ` noParentTemplate is declared, so the parent chain was not checked — a base element named '${name}' may exist there (F2).`;
  if (seedState === "absent") return ` No base seed was supplied, so the parent-template chain was not checked and may define '${name}' (F2): supply the seed, or confirm the page really has no parent template.`;
  if (seedState === "skeletal") return ` The supplied base seed looks SKELETAL (seedQuality.looksSkeletal), so it may lack '${name}' (F2): re-fetch the real parent-template bodies.`;
  if (seedState === "partial") return ` The supplied base seed looks PARTIAL (seedQuality.possiblyPartial), so it may lack '${name}' (F2): confirm the full parent-template chain was captured before accepting this as a no-op.`;
  return "";
}
// The correctness hint's tail for a defined name: WHICH layer defined it and whether it is lower, the same or later —
// the cause differs. Own fn so `settleUndefinedOps` stays under the Sonar CC 15 ceiling (S3776).
function referencedHint(opName, name, list, layer) {
  const ref = pickReference(list, layer);
  if (ref.layer > layer) {
    return ` — '${name}' IS referenced by ${ref.pkg} (${ref.operation}, a later layer), so something expects this item: the ${opName} most likely ran before the layer that defines it — schema order (F1) — or the base element is missing from the seed (F2)`;
  }
  const where = ref.layer < layer ? "a lower layer" : "the same layer";
  return ` — '${name}' IS referenced by ${ref.pkg} (${ref.operation}, ${where}), so something expects this item, yet that op does not give the ${opName} an item to hit: the base element is most likely missing from the seed (F2) — or the schemas are out of order (F1)`;
}
// Settle each provisional remove-of-undefined and merge-of-undefined warning (see the SEVERITY note above for the
// reasoning). Only DEFINING references count (`definingRefs`): a merge of the name patches an element and places none.
// Three outcomes:
//   * no defining reference → a no-op in Classic unless the supplied chain is incomplete: `fidelity`. A remove's
//     tombstone is marked `noOpRemove`, so `removed[]` does not report an element the page never had as one the client
//     removed; a merge's stub is marked `noOpMerge`, so it leaves the folded page — its parent is no unresolved parent
//     and no consumer builds it;
//   * the op's OWN layer inserts the name and no LOWER layer references it → the restate idiom. `DIFF_OP_BUCKETS` runs
//     a layer's merges and removes before its inserts, so the op hits nothing and the insert defines the element;
//     reordering schemas cannot change that, so blaming schema order would be an instruction nobody can act on:
//     `fidelity`, with its own hint (the insert replaced the stub or tombstone in the item map already). References
//     from HIGHER layers do not break the idiom — they land on the inserted element (the common shape: one package
//     restates a base element, a later one customises it);
//   * anything else → stays `correctness`, and the hint names the defining layer and whether it is lower, the same or
//     later, so the reader goes straight to the ordering (F1) or seed (F2) question.
// A no-op that a SEED layer itself performs (the base template removing or patching a name its own chain never
// defined) is not a client decision (same rule as `removed[].fromTemplate`), so with a trustworthy seed it is recorded
// as CLOSED by the engine (`fromTemplate`, `accepted`, disposition `n/a`) rather than left for the operator to
// disposition. Whether the op came from a seed layer is the `seed` flag captured at replay time, never the record's
// `removedBySeed`.
const definingRefs = (list) => list.filter((r) => r.operation !== "merge");
function isRestateIdiom(list, layer) {
  return list.some((r) => r.layer === layer && r.operation === "insert") && list.every((r) => r.layer >= layer);
}
// A seed layer's own no-op over a trustworthy seed (no caveat) is closed by the engine — used by both no-op outcomes.
function closeIfTemplateOwned(warning, seed, caveat) {
  if (!seed || caveat) return;
  warning.fromTemplate = true;
  warning.accepted = true;
  warning.disposition = "n/a";
  warning.note = `the base template's own no-op ${warning.op} — not a client decision`;
}
// What the no-op did NOT do, per operation — the only part of the settled hints that differs between the two.
const NO_OP = {
  remove: { flag: "noOpRemove", verb: "removes", lead: "re-inserted", restated: "inserts it again", element: "re-inserted element", ignored: "the runtime ignores a remove of a name it does not have", effect: "the remove hits nothing" },
  merge: { flag: "noOpMerge", verb: "merges", lead: "defined", restated: "inserts it", element: "inserted element", ignored: "the runtime ignores a merge onto a name it does not have (`JsonApplier.merge` finds no item and returns `false`), so the engine drops its stub", effect: "the merge changes nothing and its values never reach the element" },
};
function restateHint(w, name, all, layer, caveat) {
  const t = NO_OP[w.op];
  const later = all.find((r) => r.layer > layer);
  const laterNote = later ? ` A later layer (${later.pkg}, ${later.operation}) references '${name}' too; it acts on the ${t.element}.` : "";
  return `${t.lead} by the same layer (${w.schema}): it ${t.verb} '${name}' and ${t.restated}, and the runtime runs a layer's ${w.op}s before its inserts, so ${t.effect} and the insert defines the element — no effect on the folded page.${laterNote} The idiom normally restates a BASE element, so the base seed may lack '${name}' (F2) — confirm it if the seed is partial.${caveat}`;
}
function noOpHint(w, name, mergedOnly, caveat) {
  const mergeNote = mergedOnly ? ` Merges name it, but a merge places nothing, and a merge onto a missing name is a no-op too.` : "";
  return `no effect in Classic unless the chain is incomplete: '${name}' is not defined anywhere in the supplied chain (no layer and no seed inserts, moves, sets, parents under or aliases it), and ${NO_OP[w.op].ignored}.${mergeNote} Confirm the base seed if it is partial (F2); otherwise this is most likely a stray, mistyped or copied name, with nothing to migrate for it.${caveat}`;
}
// A merge is how a layer customises an element the base chain inserts, so a merge onto nothing over a seed that was
// never supplied, or is a skeleton, is most likely that missing base element — the fold's only report of the gap when
// the chain is a section's, whose gate has no no-seed reason of its own. It is not settled: it stays `correctness`
// and its stub stays. A remove is settled over any seed; a declared `noParentTemplate` settles both.
const MERGE_UNSETTLED_SEEDS = new Set(["absent", "skeletal"]);
function settleUndefinedOps(undefinedOps, refs, seedState) {
  for (const { record, warning, layer, seed } of undefinedOps) {
    const all = refs.get(record.name) || [];
    const list = definingRefs(all);
    const caveat = seedCaveat(seedState, record.name);
    const unsettled = warning.op === "merge" && MERGE_UNSETTLED_SEEDS.has(seedState);
    if (!unsettled && isRestateIdiom(list, layer)) {
      record[NO_OP[warning.op].flag] = true;
      warning.severity = SEVERITY.FIDELITY;
      warning.hint = restateHint(warning, record.name, all, layer, caveat);
      closeIfTemplateOwned(warning, seed, caveat);
      continue;
    }
    if (list.length) { warning.hint += referencedHint(warning.op, record.name, list, layer); continue; }
    if (unsettled) { warning.hint += caveat; continue; }
    record[NO_OP[warning.op].flag] = true;
    warning.severity = SEVERITY.FIDELITY;
    // every entry left in `all` is a merge; a merge's own entry is one of them, so it does not count as "merged by others"
    warning.hint = noOpHint(warning, record.name, all.length > (warning.op === "merge" ? 1 : 0), caveat);
    closeIfTemplateOwned(warning, seed, caveat);
  }
}

// `remove` carrying a `properties` array: delete ONLY those keys, keep the element (core `json-applier.js`
// L719-732, and it runs in a LATER group than plain removes at L304). The engine models a subset of a view item's
// keys under the same names the diff uses, so a named key it does not model is WARNED rather than ignored — the
// alternative is telling the reader a property was cleared when nothing happened.
// `labelConfig` and the HANDLER vocabulary are in the set: an audit of what a real `remove … properties`
// may name, against what the engine models on an item, found exactly those two families modelled-but-unclearable —
// the worst of the three states, because the plan then reports a property the page does not have. (The audit and how
// to re-run it: `engine-internals.md` → "remove … properties key audit".)
// `TOP_LEVEL_ITEM_PROPS` = the keys held as a FIELD on the item record (cleared with `cur[k] = null`), as opposed to
// the two families modelled elsewhere: `value`/`labelConfig` (own named fields) and the handlers map.
const TOP_LEVEL_ITEM_PROPS = new Set(["bindTo", "itemType", "contentType", "dataValueType", "order",
  "layout", "tip", "hint", "generator", "visible", "caption"]);
const REMOVABLE_ITEM_PROPS = new Set([...TOP_LEVEL_ITEM_PROPS, "value", "labelConfig", ...HANDLER_PROPS]);
// The static field-state literals the fold copies onto the item (`applyMergeOrderVisible`) under a diff key that has
// no field of its own in TOP_LEVEL_ITEM_PROPS: `enabled` / `readonly` are handler-vocabulary keys, and `protect` is
// read out of `controlConfig`. A layer that removes the key removes the literal too, or the field stays statically
// disabled, read-only or masked although the runtime renders it plain.
const STATE_LITERAL_FIELDS = new Map([["enabled", "enabled"], ["readonly", "readonly"], ["controlConfig", "protect"]]);
function clearStateLiteral(k, cur) {
  const field = STATE_LITERAL_FIELDS.get(k);
  if (!field || cur[field] == null) return false;
  cur[field] = null;
  return true;
}
// ONE removed property key, applied to the item. Returns `true` when the removal is NOT represented in the model —
// the caller collects those keys into a single fidelity warning. Own fn so `replayRemoveProperties` stays under
// Sonar's cognitive-complexity budget; the decision order below is unchanged.
function replayRemoveOneProperty(k, cur) {
  const literalCleared = clearStateLiteral(k, cur);
  if (!REMOVABLE_ITEM_PROPS.has(k)) {
    // …and the key is not DECLARED on the element either. Without this, the list mapper would raise an open
    // item about configuration a later layer already cleared — the mirror of the silent drop `unmodelledProps`
    // exists to prevent. The fidelity warning below is unaffected: the removal's EFFECT is still
    // unrepresented, which is a different statement from "the key is still set".
    cur.unmodelledProps.delete(k);
    return true;
  }
  // `value` is one diff key modelled as TWO fields (a nested binding and a literal option value); clearing the
  // key must clear both, or a removed binding leaves the literal behind as the element's apparent value.
  // (provenance / schemaTouched are recorded ONCE by the caller, for every removed key alike — recording them
  // here as well listed the same package twice on an element whose `value` a layer cleared.)
  if (k === "value") { cur.valueBindTo = null; cur.optionValue = null; return false; }
  // one diff key, one modelled field under a different name — same shape as `value` above. Clearing it drops the
  // custom label so the projection falls back to `caption` and then to the column's own title, which is exactly
  // what the runtime renders (`getLabelCaption`).
  if (k === "labelConfig") { cur.labelCaption = null; return false; }
  // a handler property (`click`, `change`, …) lives in the `handlers` map, not as a top-level field. `visible` is
  // in BOTH vocabularies, so it clears the map entry AND falls through to the field clear below — a removal that
  // silenced the trigger but left the static value would be half-applied.
  if (HANDLER_PROPS.has(k)) {
    // Four of this vocabulary — `enabled`, `visible`, `readonly`, `required` — are AMBIGUOUS in a classic body:
    // `enabled: {bindTo:"m"}` is a handler and IS modelled, `enabled: false` is a static literal that
    // `handlerBindings` skips. `enabled` and `readonly` keep that literal on the item (`clearStateLiteral` cleared it
    // above); `required` has no slot for it, so removing its static form changes nothing here, and saying nothing
    // about it is the silent drop this function exists to prevent. So the map entry or the cleared literal decides:
    // either ⇒ the effect is represented, neither ⇒ the removal is an unrepresented effect, exactly like an unknown key.
    const wasModelled = !!(cur.handlers && Object.hasOwn(cur.handlers, k));
    if (wasModelled) { delete cur.handlers[k]; if (cur.handlerConverters) delete cur.handlerConverters[k]; }
    // handler-only key: the map entry and the static literal cleared above were the whole effect it could have
    if (!TOP_LEVEL_ITEM_PROPS.has(k)) return !wasModelled && !literalCleared;
  }
  if (!TOP_LEVEL_ITEM_PROPS.has(k)) return false;   // not a handler and not a field: nothing modelled to clear
  // null, not `delete`: the projections read these with `?? null`, and an `undefined` here is exactly the
  // "absent vs unreadable" ambiguity this ticket removed elsewhere.
  cur[k] = null;
  if (k === "itemType") cur.itemTypeUnresolved = false;
  return false;
}
function replayRemoveProperties(op, cur, { seed, pkg }, warnings) {
  const unmodelled = op.properties.filter((k) => replayRemoveOneProperty(k, cur));
  cur.provenance.push(pkg);
  markClientTouch(cur, seed, pkg);
  if (unmodelled.length) {
    warnings.push({ op: "remove", name: op.name, schema: pkg, severity: SEVERITY.FIDELITY,
      hint: `this remove deletes propert(ies) the engine does not model on an item: ${unmodelled.join(", ")}. The element is KEPT (correct), but the effect of clearing those keys is not represented — read the classic body if the plan depends on them.` });
  }
}

// `set` = remove-then-reinsert-from-`values` (core `json-applier.js` L660-677): the element keeps its POSITION but
// loses every property the op does not restate AND every child, because the runtime rebuilds it from `values` alone
// and recovers only `index`/`parentName`/`propertyName` from the item it removed (L670-673).
// Bucket ordering IS mirrored now (`splitDiffOps`): the whole `set` group runs after every other group, exactly as
// `applyOperations` does (L299-306) — the earlier note here saying the engine replayed in diff-array order is no
// longer true. What is still NOT reproduced is insert ordering WITHIN a bucket (parent-chain depth, then `index`).
// No real occurrence of `set` was found in a corpus of 130 schema bodies across 5 real Classic pages, so this path
// is exercised only by goldens.
function replaySet(op, cur, items, { seed, pkg, layer }, warnings) {
  if (!cur) {
    items.set(op.name, makeItem(op, seed, pkg, layer));
    warnings.push({ op: "set", name: op.name, schema: pkg, severity: SEVERITY.CORRECTNESS, hint: "set onto an item no lower schema defined — recorded as a plain definition; check base seed (F2) / schema order (F1)" });
    return;
  }
  // Direct children are tombstoned here; `cascadeRemove` sweeps the deeper levels on its fixpoint pass, and marks
  // them `cascadeRemoved` so they read as structural cleanup rather than as a client decision to drop them.
  let dropped = 0;
  for (const it of items.values()) {
    if (it.parent === op.name && !it.removed) {
      it.removed = true; it.removedBy = pkg; it.removedBySeed = seed; it.removedLayer = layer;
      // `cascadeRemoved` ONLY for template-owned children, the same rule `cascadeRemove` applies: `removed[]` filters
      // out anything carrying the flag, so setting it on a CLIENT-authored child of a replaced container would hide it
      // from the decision rows entirely. The op's own warning counts them but does not name them, which is not the
      // same thing: this engine's rule is that an element is never hidden, and a count is not an element.
      if (it.templateOwned) it.cascadeRemoved = true;
      dropped++;
    }
  }
  const fresh = makeItem(op, seed, pkg, layer);
  items.set(op.name, { ...fresh,
    // position is recovered from the item being replaced, not from the op
    parent: cur.parent, propertyName: cur.propertyName, order: cur.order,
    parentSetLayer: cur.parentSetLayer, parentSetBySeed: cur.parentSetBySeed,
    templateOwned: cur.templateOwned, provenance: [...cur.provenance, pkg],
    declaringPackage: cur.declaringPackage ?? fresh.declaringPackage,
    schemaTouched: seed ? cur.schemaTouched : true });
  // The child clause is named rather than nested inside the hint: one template per string, so the sentence stays
  // readable and the optional half is not a second template inside the first.
  const droppedNote = dropped ? `, and ${dropped} direct child(ren) were dropped with it` : "";
  warnings.push({ op: "set", name: op.name, schema: pkg, severity: SEVERITY.FIDELITY,
    hint: `set REPLACES this element wholesale: every property its \`values\` does not restate is gone${droppedNote}. If the classic page still shows content here, it must be restated in this op.` });
}

// businessRules + legacy rules (merge by attribute::ruleKey)
function mergeRuleBlocks(L, seed, rules) {
  for (const [sys, block] of [["businessRules", L.businessRules], ["rules", L.rules]]) {
    for (const attr of Object.keys(block || {})) {
      const ar = block[attr]; if (!ar || typeof ar !== "object") continue;
      for (const key of Object.keys(ar)) {
        const id = `${attr}::${key}`;
        const rec = normalizeRule(ar[key] || {}, { attr, key, sys, seed, pkg: L.pkg });
        if (rules.has(id)) { const p = rules.get(id); rec.provenance = [...p.provenance, L.pkg]; rec.schemaTouched = p.schemaTouched || !seed; }
        rules.set(id, rec);
      }
    }
  }
}

function normalizeRule(r, { attr, key, sys, seed, pkg }) {
  return {
    attr, key, system: sys,
    // guard: only decode when numeric (after enum seeding legacy rules are numbers too);
    // a still-non-numeric value is genuinely symbolic/unknown -> flagged, never silently "0".
    ruleType: isNum(r.ruleType) ? (RULE_TYPE[r.ruleType] ?? String(r.ruleType)) : "symbolic",
    property: isNum(r.property) ? (PROP[r.property] ?? String(r.property)) : null,
    conditions: sanitizeConditions(r.conditions),
    filterColumn: strOrNull(r.baseAttributePatch),
    comparison: numOrNull(r.comparisonType),
    value: ["number", "string", "boolean"].includes(typeof r.value) ? r.value : null,
    dataValueType: numOrNull(r.dataValueType),
    enabled: r.enabled !== false, removed: r.removed === true,
    provenance: [pkg], schemaTouched: !seed,
  };
}

function mergeDetails(L, seed, details) {
  for (const k of Object.keys(L.details)) {
    const prev = details.get(k);
    const rec = { key: k, ...L.details[k], provenance: [L.pkg], schemaTouched: !seed };
    if (prev) {
      rec.provenance = [...prev.provenance, L.pkg]; rec.schemaTouched = prev.schemaTouched || !seed;
      // Classic merges `details` across layers: a layer that restates a detail without `captionName` keeps the lower one.
      rec.captionName = rec.captionName ?? prev.captionName ?? null;
    }
    details.set(k, rec);
  }
}

const ESCAPED_DOLLAR = String.raw`\$`;
// Does `name` occur in the fold's sources more often than its `definitions` (one per layer that declares it)? Code,
// strings and comments alike: a reference that cannot be told from a mention keeps the method a normal row. `null`
// when some layer's source is not at hand.
function nameReferenced(name, definitions, tagged) {
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) return null;
  const word = new RegExp(String.raw`(?<![\w$])${name.replaceAll("$", ESCAPED_DOLLAR)}(?![\w$])`, "g");
  let total = 0;
  for (const { L } of tagged) {
    if (typeof L.src !== "string") return null;
    total += [...L.src.matchAll(word)].length;
    if (total > definitions) return true;
  }
  return false;
}
// Only a method a client layer alone declares, with a readable body, can be dormant (see `isDormant` in mapper.mjs),
// so only such a method is looked up in the sources; every other one reads `null`, "may be referenced".
const dormantCandidate = (m) => m.schemaTouched && m.pkgs.length === 1 && !!m.facts;

// methods (override stack) — track whether any schema schema contributed, and carry the TOP layer's body facts.
// The facts follow last-write-wins (the effective implementation is the topmost override's), while `pkgs`
// accumulates the whole stack — so the plan can say both "what it does" and "who overrode it".
function mergeMethods(L, seed, methods) {
  const factsByName = new Map((L.methodFacts || []).map((f) => [f.name, f]));
  for (const m of L.methods) {
    const prev = methods.get(m);
    // The facts belong to THIS layer's body, and this layer's body is the effective one — so a layer that
    // declares the method but whose body was not statically readable yields NULL, never the lower layer's facts.
    // Inheriting them would report the base implementation's line span, calls and category as the effective
    // method's evidence: a plan stating "body does: service-call" about a body that makes no service call.
    const facts = factsByName.get(m) ?? null;
    // Every layer's facts are kept beside the effective ones, top layer first: a body that calls `this.callParent`
    // runs the layer below too, so a reader that follows what a method DOES (the open-hook walk) reads them there.
    methods.set(m, { pkgs: [...(prev?.pkgs || []), L.pkg], schemaTouched: (prev?.schemaTouched || false) || !seed, facts,
      layers: [{ pkg: L.pkg, seed, facts }, ...(prev?.layers || [])] });
  }
}

// Imperative members (attributes / messages / mixins / module deps) — one override stack each, keyed by name,
// EXACTLY like mergeMethods: `schemaTouched` records that at least one non-seed schema contributed, which is
// what separates a client customization from inherited base-template context. The ledger keys on this rather
// than on `fromTemplate` alone, so a client OVERRIDE of a base member is payload, not context — the same
// distinction `base-field-override` already makes for template-owned fields a client reconfigured.
// The later layer's facts win (last write) while provenance accumulates, mirroring mergeDetails.
function mergeNamedFacts(defs, seed, pkg, sink) {
  for (const def of defs || []) {
    if (!def || !isStr(def.name)) continue;
    const prev = sink.get(def.name);
    sink.set(def.name, {
      ...def,
      provenance: [...(prev?.provenance || []), pkg],
      schemaTouched: (prev?.schemaTouched || false) || !seed,
    });
  }
}

// module deps are bare strings, not named objects — same stack, keyed by the module id itself
function mergeModuleDeps(L, seed, sink) {
  for (const dep of L.moduleDeps || []) {
    const prev = sink.get(dep);
    sink.set(dep, { name: dep, provenance: [...(prev?.provenance || []), L.pkg], schemaTouched: (prev?.schemaTouched || false) || !seed });
  }
}

// Where a method is called FROM, resolved against the merged attribute + layout maps rather than guessed from
// the method's name. `04-units.md` makes this the difference between a described behaviour and an open thread:
// "the trigger must be traced to its concrete origin — the actual control, the actual hook, the actual message —
// and never inferred from schema or method names".
function methodTriggers(name, attributes, items) {
  const out = [];
  for (const a of attributes.values()) {
    for (const d of a.dependencies || [])
      if (d.methodName === name)
        out.push({ kind: "attribute-dependency", attribute: a.name, columns: d.columns });
  }
  // a diff item binding a handler: `values: { click: { bindTo: "onX" } }` / `changeMethod` / a bound property.
  for (const i of items.values()) {
    if (i.removed) continue;
    for (const [prop, handler] of Object.entries(i.handlers || {}))
      if (handler === name) out.push({ kind: "control", element: i.name, property: prop });
  }
  return out;
}

// modules (widgets/charts) — merge by key
function mergeModules(L, seed, components) {
  for (const c of L.modules || []) {
    const prev = components.get(c.key);
    const rec = { ...c, provenance: [L.pkg], schemaTouched: (prev?.schemaTouched || false) || !seed };
    if (prev) rec.provenance = [...prev.provenance, L.pkg];
    components.set(c.key, rec);
  }
}

// Replay each tagged schema (seed-template first, then the page's own schemas) into the merge stores: diff ops
// into `items`, and the keyed rule/detail/method/module blocks into their maps. Extracted for Sonar CC 15.
// A layer's `diff` is NOT applied in array order by the runtime. `applyOperations` (core `json-applier.js`
// L299-306) splits it into buckets and runs them in a fixed sequence: all `merge`, then the position group
// (removes — move sources included — then the inserts, `applyChangePositionOperationGroup` L329-364), then
// `remove`-with-`properties`, then `set`. The headline consequence: a layer that does `insert X` then `merge X`
// has its merge applied to NOTHING at runtime, because the merge bucket runs before X exists. Replaying in array
// order applied it, so the engine reported properties the page does not have.
//
// TWO runtime behaviours deliberately NOT copied here, both recorded in engine-internals.md:
//   * `filterMoveOperation` (L313-320) drops a `move` whose name also appears in the SAME layer's removes, leaving
//     the element removed. This engine keeps the classic reposition idiom instead (a move onto a tombstone
//     RESURRECTS it) because a real page motivated it — Product's IsArchive/"Inactive" checkbox — and dropping the
//     move there made a displayed field vanish. Neither reading can be settled without a fixture for that page, so
//     the safer of the two is kept. No layer in the harvested corpus contains such a pair, so nothing observed
//     depends on the choice.
//   * insert ordering WITHIN the bucket (by parent-chain depth, then `index`, L359/L513-545) is not reproduced;
//     sibling order is carried by the item's own `order`, and the projections do not promise array position.
// An unrecognized operation name lands in no bucket and is dropped — which is what the runtime's empty `default:`
// (L244) does too, so that arm needed no special case.
const DIFF_OP_BUCKETS = ["merge", "remove", "insert", "move", "removeProperties", "set"];
function splitDiffOps(diff, aliases) {
  const b = { merge: [], remove: [], insert: [], move: [], removeProperties: [], set: [] };
  for (const op of diff || []) {
    if (!op) continue; // null slot (sparse hole / unresolved spread) — already flagged at parse time
    // Checked at SPLIT time, as the runtime does (`getSplittedOperations` L220-222), so the table an op is tested
    // against holds only aliases registered by EARLIER layers — an alias cannot exclude an op in its own layer.
    if (aliases && isExcludedByAlias(aliases, op)) continue;
    if (op.operation === "remove") { (op.properties?.length ? b.removeProperties : b.remove).push(op); continue; }
    if (b[op.operation]) b[op.operation].push(op);
  }
  return b;
}

function replayTagged(tagged, stores, warnings) {
  const { items, rules, details, methods, components, attributes, messages, mixins, moduleDeps, undefinedOps, refs } = stores;
  // Singleton across the whole fold, matching the runtime's one-reset lifetime.
  const aliases = new Map();
  // `layer` = the position in the fold (seed layers first). A package NAME cannot stand in for it: one package can be
  // both a template schema and a page schema, so "same layer" is decided by position.
  for (const [layer, { L, seed }] of tagged.entries()) {
    const buckets = splitDiffOps(L.diff, aliases);
    recordReferences(buckets, L.pkg, layer, refs);
    for (const bucket of DIFF_OP_BUCKETS) {
      for (const op of buckets[bucket]) replayDiffOp(op, items, { seed, pkg: L.pkg, aliases, undefinedOps, layer }, warnings);
    }
    mergeRuleBlocks(L, seed, rules);
    mergeDetails(L, seed, details);
    mergeMethods(L, seed, methods);
    // the imperative members (attributes / messages / mixins / define() deps) — each an override stack keyed by
    // name, exactly like mergeMethods, so a client override of a base member is payload rather than context.
    mergeNamedFacts(L.attributeDefs, seed, L.pkg, attributes);
    mergeNamedFacts(L.messageDefs, seed, L.pkg, messages);
    mergeNamedFacts(L.mixinDefs, seed, L.pkg, mixins);
    mergeModuleDeps(L, seed, moduleDeps);
    mergeModules(L, seed, components);
  }
}

// CASCADE REMOVE (runtime parity): in Classic, removing a container removes its WHOLE SUBTREE — `JsonApplier.remove`
// drops the node together with its `items`, whichever layer authored them. Propagate the removal DOWN through a parent
// that EXISTED and is removed (`!neverDefined`, `!engineOnlyStub`): a genuinely-absent parent (seed gap F2) sweeps
// nothing, so its children surface as unresolvedParents. Which children go:
//   * a `templateOwned` (base) child a SEED layer placed there — always; the seed layers run before every client
//     layer. A base child a CLIENT layer moved there follows the rule below instead, like any client placement;
//   * any other child placed under the container in a layer BELOW the one that removed it (`parentSetLayer <
//     removedLayer`). A child inserted or moved there in the SAME or a LATER layer was placed after the container was
//     gone (a layer's removes run before its inserts and moves), so Classic had no parent for it: it stays alive and
//     surfaces as an unresolved parent.
// A swept base child is marked `cascadeRemoved` — structural cleanup, kept out of `removed[]`. A swept client child is
// not: it was content on the page, so it stays in `removed[]` under the container's remover, the rule `replaySet`
// follows too. Fixpoint over the item set (a swept child can in turn be the removed parent of ITS children, and it
// carries the container's `removedLayer`). Extracted from mergeHierarchy for Sonar CC 15.
function sweepsWithParent(it, p) {
  if (!p?.removed || p.neverDefined || p.engineOnlyStub) return false;
  return (!!it.templateOwned && !!it.parentSetBySeed) || (it.parentSetLayer ?? Infinity) < p.removedLayer;
}
function cascadeRemove(items) {
  for (let changed = true; changed; ) {
    changed = false;
    for (const it of items.values()) {
      if (it.removed || !it.parent) continue;
      const p = items.get(it.parent);
      if (!sweepsWithParent(it, p)) continue;
      it.removed = true; it.removedBy = it.removedBy || p.removedBy; it.removedBySeed = p.removedBySeed;
      it.removedLayer = p.removedLayer;
      if (it.templateOwned) it.cascadeRemoved = true;
      changed = true;
    }
  }
}

export function mergeHierarchy(schemas /* base->top */, opts = {}) {
  const items = new Map();     // name -> item record
  const rules = new Map();     // "attr::ruleKey" -> record
  const details = new Map();   // key -> record
  const methods = new Map();   // name -> [pkgs] (override stack)
  const attributes = new Map(); // name -> attribute facts + override stack (lookup filters / dependencies / …)
  const messages = new Map();   // name -> { mode, direction } + override stack (the sandbox contract)
  const mixins = new Map();     // local name -> { module } + override stack (behaviour from another schema)
  const moduleDeps = new Map(); // define() dep id -> override stack (constants / utility / mixin modules)
  const components = new Map(); // module key -> {moduleName, provenance} (widgets/charts → B9/B10)
  // Non-fatal diagnostics. A merge/move/remove that targets an item NO lower schema defined means
  // either the schemas were passed out of dependency order (F1) or the base-template element it
  // patches was never seeded (F2). We surface these instead of silently dropping/orphaning them.
  const warnings = [];
  const seedTemplate = Array.isArray(opts.seedTemplate) ? opts.seedTemplate : [];
  // F9 origin: tag each schema by WHERE it came from — parent-template seed vs the page's own schema
  // schemas. This is the authoritative signal, known HERE from which list the schema is in; we do NOT
  // reconstruct it from package names later (names collide when one package is both a template schema
  // and a schema schema). Diff-items carry `templateOwned` = their DEFINING insert came from a seed
  // schema — used for STRUCTURAL identity: a base tab a client merely re-captions is still template-
  // owned, so we never re-synthesize it (the Freedom template still provides it). Keyed elements
  // (rules/methods/details/components) carry `schemaTouched` = ≥1 schema schema contributed — a client
  // override IS payload. Payload = items a schema schema authored; template-only = layout context.
  const tagged = [
    ...seedTemplate.map(L => ({ L, seed: true })),   // parent-template skeleton first
    ...schemas.map(L => ({ L, seed: false })),      // then the schema's own schemas
  ];
  const entity = schemas.find(l => l.entitySchemaName !== "?")?.entitySchemaName || "?";

  // #19 — seed QUALITY validation. A real fetched base-template body (BaseModulePageV2 → BasePageV2 →
  // BaseEntityPage) always defines methods — hundreds of them, incl. `getActions` (which surfaces the
  // base ProcessButton / Run process). A hand-authored SKELETON seed (the recurring failure: the agent
  // types a few `{itemType:15}` container stubs to clear the parent gate) contributes ZERO methods. So
  // "seed present but no seed method" reliably means the seed is a skeleton, not the real template — and
  // building on it silently drops base actions + the true nesting. Surface it as a WARNING so the SKILL's
  // hard gate (warnings must be empty) blocks the build until the real base schemas are fetched.
  const seedMethodNames = new Set(seedTemplate.flatMap(l => l.methods || []));
  // INFORMATIONAL ONLY — surfaced in seedQuality for diagnostics; it does NOT gate `looksSkeletal` (that is
  // kind-agnostic method-COUNT test below). Kept because a record-page seed defining `getActions` is useful context
  // when reading a seedQuality dump; do NOT reintroduce it as a gate (keying on it false-blocked section/mini seeds).
  const hasGetActions = seedMethodNames.has("getActions");
  // #19 — the seed must be the REAL fetched base-template chain, not a broken/empty bundle fetch. Since the seed
  // ALWAYS comes from `get-classic-page-sources` (real schema bodies read off the stand) — never hand-authored
  // in the normal flow — the thing worth catching is a broken/near-empty FETCH, not a "hand skeleton". So the test
  // is KIND-AGNOSTIC: a real fetched base chain of ANY kind defines MANY methods (verified on-stand: record ≈347,
  // section `BaseSectionV2` = 428, mini `BaseMiniPage` = 152), while a broken/empty fetch has ≈0. Keying on the
  // method COUNT (not a specific method) avoids a false block: keying on `getActions`, which
  // ONLY record pages define — sections define `getSectionActions`, mini pages none — so real section/mini seeds
  // were wrongly flagged, which pushed the agent into a workaround (bundling the section as `schemas` + a thin
  // seed) that produced hollow folds. Count-based: 150–430 (real) all clear; ≈0 (broken fetch) blocks; a token
  // 1-method stub still blocks (< 5).
  const SEED_MIN_METHODS = 5;
  // Structural stub signal: the seed method names that have a REAL (non-empty) body in SOME layer.
  // The PARSER sets `emptyMethods` from real body strings; L()-built test seeds carry none → treated as real-bodied.
  const seedNonEmptyMethods = new Set(seedTemplate.flatMap(l => (l.methods || []).filter(m => !(l.emptyMethods || []).includes(m))));
  // Skeletal if near-empty by COUNT (< 5) OR every seed method is an empty stub `(){}` (seedNonEmptyMethods empty) — the
  // latter catches a >=5-method skeleton the count test alone would clear. A seed with >=5 REAL-bodied methods but < 150
  // is NOT skeletal; it is the possiblyPartial advisory below (no false-block on a legitimately small real template).
  const looksSkeletal = seedTemplate.length > 0 && (seedMethodNames.size < SEED_MIN_METHODS || seedNonEmptyMethods.size === 0);
  // The mid-range partial-fetch blind spot the < 5 hard gate misses: a real base-template chain of ANY kind defines
  // 150+ methods (mini 152, record ≈347, section 428), so a seed with 5..149 methods is likely a TRUNCATED fetch that
  // silently folds onto an incomplete base. This is surfaced as an ADVISORY (`possiblyPartial`) — NOT a hard warning:
  // a numeric floor as a hard block would false-block, and the seed layers are named by PACKAGE (CrtNUI / …), not by a
  // recognizable "Base*" schema, so a name assertion is unreliable. The plan renders it so the agent confirms the full
  // parent-template chain was captured instead of building on a partial one silently.
  const SEED_PARTIAL_METHODS = 150;
  const possiblyPartial = seedTemplate.length > 0 && !looksSkeletal && seedMethodNames.size < SEED_PARTIAL_METHODS;
  const seedQuality = {
    seeded: seedTemplate.length > 0, seedTemplate: seedTemplate.length,
    seedMethods: seedMethodNames.size, seedRealMethods: seedNonEmptyMethods.size, hasGetActions,
    looksSkeletal, possiblyPartial,
  };
  // Removes and merges that hit no item, re-judged once the whole fold is known against every applicable reference
  // (`refs`) and the seed's completeness (computed above, before the fold, so the verdict can say when the seed may
  // lack the name). The skeletal-seed WARNING itself is still pushed after the fold, keeping `warnings` in op order.
  const undefinedOps = [];
  const refs = new Map();
  replayTagged(tagged, { items, rules, details, methods, components, attributes, messages, mixins, moduleDeps, undefinedOps, refs }, warnings);
  let seedState = "complete";
  if (!seedTemplate.length) seedState = opts.noParentTemplate === true ? "declaredNone" : "absent";
  else if (looksSkeletal) seedState = "skeletal";
  else if (possiblyPartial) seedState = "partial";
  settleUndefinedOps(undefinedOps, refs, seedState);
  // Propagate container removals down the subtree (runtime parity) — see cascadeRemove. A child the removed container
  // held when it was removed is gone with it, so it is no unresolved parent.
  cascadeRemove(items);

  // A settled no-op merge stub (`noOpMerge`) is not on the page: the runtime never created the element.
  const alive = [...items.values()].filter(i => !i.removed && !i.noOpMerge);
  // cascade-removed BASE items are structural cleanup (a removed container's template subtree), NOT a client B6
  // decision — keep them out of `removed` so they don't flood the removals worklist; a swept client child stays in it.
  // Nor a no-op remove of a name nothing ever defined: the page never had that element, so listing it
  // as removed tells the reader the client dropped something that was there. Its fidelity warning still names it.
  const removed = [...items.values()].filter(i => i.removed && !i.cascadeRemoved && !i.noOpRemove && !i.noOpMerge);
  const activeRules = [...rules.values()].filter(r => r.enabled && !r.removed);

  // Parent containers referenced by an ALIVE item but never defined by an ALIVE item == base-template
  // elements the client's schemas sit inside (e.g. Header, GeneralInfoTab from BaseModulePageV2).
  // This is the precise seed list F2 must supply so layout targets resolve and base tabs survive.
  // Computed over the ALIVE set only (NOT items.keys(), which includes remove-tombstones): the mapper's
  // routing index is alive-only, so a parent that survives only as a tombstone must still count as
  // unresolved here — otherwise the diagnostic gives a false all-clear the mapper contradicts.
  const aliveNames = new Set(alive.map(i => i.name));
  const unresolvedParents = [...new Set(
    alive.map(i => i.parent).filter(p => p && !aliveNames.has(p))
  )].sort(byLocale);
  // feature toggles referenced by the SCHEMA schemas (not the base template) — they gate element
  // visibility at runtime; the rendered page shows one feature-state while this is the full union.
  const features = [...new Set(schemas.flatMap(l => l.features || []))].sort(byLocale);
  const cardActionHints = [...new Set(schemas.flatMap(l => l.actionHints || []))].sort(byLocale);
  // #8c — process launch detected in the SCHEMA's OWN schemas (not the seed: the base template's "Run
  // process by record" is template-provided; here we surface the CLIENT page's own process launch).
  const processLaunch = schemas.some(l => l.processLaunch);
  const processNames = [...new Set(schemas.flatMap(l => l.processLaunch?.names || []))].sort(byLocale);
  const processRuntimeLaunches = schemas.flatMap(l => l.processLaunch?.runtime || []);
  // referenced UI modules the SCHEMA's own schemas pull in via define() (not the base template) — their
  // rendered UI is outside the page-schema migration unit; the mapper flags them (referenced-module).
  const referencedModules = [...new Set(schemas.flatMap(l => l.refModules || []))].sort(byLocale);

  if (looksSkeletal) {
    const allStub = seedMethodNames.size >= SEED_MIN_METHODS && seedNonEmptyMethods.size === 0;
    const detail = allStub ? "but ALL of them are EMPTY stubs (no bodies)" : `(below the ${SEED_MIN_METHODS}-method floor)`;
    warnings.push({
      op: "seed", name: "skeletal-seed", schema: "(seed)", severity: SEVERITY.CORRECTNESS,
      // `hint` (not only `message`) because every consumer quotes `hint`: the gate's new per-warning quote, and the
      // plan's advisory. A producer that names its text differently is a producer the reader renders as `undefined`.
      hint: `SEED LOOKS SKELETAL (#19): the ${seedTemplate.length} seed schema(s) define ${seedMethodNames.size} method(s) ${detail} — a REAL fetched base-template chain of any kind defines many methods WITH bodies (record ≈347, section 428, mini 152). This is almost certainly a broken/empty or hand-authored seed, not the real fetched template body. Re-assemble the manifest via get-classic-page-sources so it reads the real parent-template bodies into \`seed\` — do NOT build on a skeleton.`,
    });
  }

  return {
    entity,
    // Full alive layout tree (containers, groups, tabs, fields) with parent links — the input F3's
    // mapper walks to route each field to its owning tab/group. Diff-items carry `templateOwned`
    // (defining insert came from a seed schema): payload = client-authored items, structural identity =
    // template ownership. Keyed projections below carry `fromTemplate` (= no schema schema contributed).
    items: alive.map(i => ({ name: i.name, parent: i.parent, propertyName: i.propertyName,
      // `?? null` because an item built from an op whose `itemType` key was absent projects as `undefined`,
      // which no consumer could tell from "the key was there and we could not read it".
      itemType: i.itemType ?? null, itemTypeUnresolved: !!i.itemTypeUnresolved,
      // `engineOnlyStub` marks an item the RUNTIME does not have (see `replayMerge`). It must reach consumers, or
      // the flag exists only inside the fold and every reader still treats the stub as a rendered element.
      engineOnlyStub: !!i.engineOnlyStub,
      contentType: i.contentType, dataValueType: i.dataValueType ?? null, bindTo: i.bindTo || null,
      isTab: i.isTab, order: i.order, layout: i.layout || null, tip: i.tip || null, hint: i.hint || null, generator: i.generator || null,
      tag: i.tag || null,
      // EFFECTIVE caption, in the platform's own order: `config.caption`, then `labelConfig.caption`
      // (`getLabelCaption`, ViewGeneratorV2 L1675-1689). `labelCaption` rides along so a reader can tell WHICH of
      // the two supplied the text — a label a later layer may remove on its own (`remove properties:
      // ["labelConfig"]`) is not the same fact as a caption stated on the control itself.
      visible: i.visible ?? null, enabled: i.enabled ?? null,
      caption: i.caption || i.labelCaption || null, labelCaption: i.labelCaption || null,
      provenance: i.provenance, templateOwned: !!i.templateOwned, schemaTouched: !!i.schemaTouched,
      declaringPackage: i.declaringPackage || null,
      // The CONTROL end of a method's trigger, and the per-kind value capture. All three were read inside the fold
      // and then dropped here, so the mapper could not build a tier-B element's handler wiring or a radio group's
      // control/options at all — `item.handlers` is what the table's tier B is defined in terms of.
      handlers: i.handlers || {}, handlerConverters: i.handlerConverters || {}, valueBindTo: i.valueBindTo || null, optionValue: i.optionValue ?? null,
      // the `values` keys the body declared on this element that the engine models on no field, SORTED
      // so two folds of the same input produce byte-identical output. Empty on almost every element; non-empty is
      // the signal that real classic configuration exists here which no mapping can represent yet, and which the
      // consumer must NAME rather than drop (a section's `merge DataGrid` controlColumnName is the founding case).
      unmodelledProps: [...(i.unmodelledProps || [])].sort(byLocale) })),
    fields: alive.filter(i => i.bindTo).map(i => ({ name: i.name, bindTo: i.bindTo, parent: i.parent, contentType: i.contentType, dataValueType: i.dataValueType ?? null, order: i.order ?? null, layout: i.layout || null, tip: i.tip || null, hint: i.hint || null, visible: i.visible ?? null,
      // the static field-state literals: `enabled: false` / `readonly: true` keep a page-attribute field read-only,
      // `controlConfig.protect` makes a masked field a password-style input
      enabled: i.enabled ?? null, readonly: i.readonly ?? null, protect: i.protect ?? null,
      provenance: i.provenance, templateOwned: !!i.templateOwned, schemaTouched: !!i.schemaTouched })),
    tabs: alive.filter(i => i.isTab).map(i => ({ name: i.name, order: i.order, caption: i.caption || null, provenance: i.provenance, templateOwned: !!i.templateOwned })),
    // each detail carries its PLACEMENT (parent container + order) from the matching diff-item, so the
    // mapper can put the Expanded list in the right tab, in order (Gap: detail→tab/order was dropped).
    details: [...details.values()].map(d => {
      const it = items.get(d.key);
      return { ...d, fromTemplate: !d.schemaTouched, parent: it?.parent ?? null, order: it?.order ?? null, caption: it?.caption ?? null };
    }),
    rules: activeRules.map(r => ({ ...r, fromTemplate: !r.schemaTouched })),
    removed: removed.map(i => ({ name: i.name, removedBy: i.removedBy, fromTemplate: !!i.removedBySeed })),
    methods: [...methods.entries()].map(([n, m]) => ({
      name: n, stack: m.pkgs, fromTemplate: !m.schemaTouched,
      // Whether the name occurs anywhere in this fold's Classic sources (the page's base chain and its own layers) beyond the method's own definitions — a member
      // reference (`callback: this.onX`, `Ext.bind(this.onX)`), a string, a call. `null` when a layer's source is
      // not at hand, which a reader must take as "may be referenced".
      referenced: dormantCandidate(m) ? nameReferenced(n, m.pkgs.length, tagged) : null,
      // body evidence (calls / attribute reads-writes / message traffic / line span), null when the layer's body
      // was not statically readable — the NAME still survives, so a member is never lost for lack of evidence
      facts: m.facts || null,
      // the override stack's bodies, top layer first (`{ pkg, facts }`): what `this.callParent` runs, layer by layer
      layers: m.layers,
      // Where the method is INVOKED FROM, sourced from data rather than inferred from its name:
      //  • `attributes.<Col>.dependencies[].methodName` → the classic "recompute when these columns change" wiring
      //  • a diff item's click/change binding → a control on the page
      //  • `messages` + a subscribe call in the body → a sandbox message
      // A method with a resolved trigger needs no guess in the plan; one with none is honestly "trigger unresolved".
      triggers: methodTriggers(n, attributes, items),
    })),
    // Imperative members, reaching the effective model. `attributes` in particular must not be parsed and
    // then dropped here, which is why an imperatively filtered lookup (`lookupListConfig.filters`) had no member
    // in the plan at all while the declarative FILTRATION equivalent was fully mapped.
    attributes: [...attributes.values()].map(a => ({ ...a, fromTemplate: !a.schemaTouched })),
    messages: [...messages.values()].map(m => ({ ...m, fromTemplate: !m.schemaTouched })),
    mixins: [...mixins.values()].map(m => ({ ...m, fromTemplate: !m.schemaTouched })),
    moduleDeps: [...moduleDeps.values()].map(m => ({ ...m, fromTemplate: !m.schemaTouched })),
    components: [...components.values()].map(c => ({ ...c, fromTemplate: !c.schemaTouched })),
    warnings,
    unresolvedParents,
    seedQuality, // #19 — whether the seed is a real fetched template body vs a hand-authored skeleton
    // the manifest's verified declaration that the page has no parent template: its chain is complete as fetched
    noParentTemplate: opts.noParentTemplate === true,
    features, // feature toggles gating runtime visibility (the rendered page shows one feature-state)
    cardActionHints, // custom card actions found in getActions bodies (imperative — surfaced for review)
    processLaunch, processNames, processRuntimeLaunches, // #8c — the page launches a business process (a "Run process" action)
    referencedModules, // custom UI-rendering modules pulled via define() deps — outside the migration unit
  };
}
