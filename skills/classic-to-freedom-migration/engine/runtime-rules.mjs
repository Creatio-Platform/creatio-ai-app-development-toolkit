// RUNTIME PATTERNS in Freedom page and module code that work on a quiet stand and fail on a real one, and calls into a
// platform surface nobody documented. Three rules, each a finding for a decision (`quality.mjs` files them):
//
// - `fixed-wait-before-read`: a fixed wait (`await delay(1000)`, a `setTimeout` promise, a `setTimeout` callback)
//   with a constant delay, followed by a read of data another operation should have produced. On a slow site the data
//   is not there yet; the safe form waits for the operation's own result or message.
// - `field-change-saves-record`: a `crt.HandleViewModelAttributeChangeRequest` handler that sends
//   `crt.SaveRecordRequest` (itself, or through a function of the page or of a module it imports), and a plain
//   `$context.<Attr> = …` write that starts the change handler of `<Attr>` when that handler saves. One pick of the
//   user then saves the record without a click.
// - `undocumented-platform-api`: a `crt.*Request`, an `sdk.*` member or a method of an SDK object outside the
//   documented surface (`registry/platform-surface.json`, generated from the CDN request registry and the clio-knowledge
//   guides by `scripts/build-platform-surface.mjs`).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseDefineModule, isFunction, lineOf, walkAstBounded, staticPropKey } from "./engine.mjs";
import { memberKey } from "./conventions.mjs";

export const RUNTIME_RULES = Object.freeze({
  fixedWaitBeforeRead: "fixed-wait-before-read",
  fieldChangeSavesRecord: "field-change-saves-record",
  undocumentedPlatformApi: "undocumented-platform-api",
});

const SURFACE_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "registry", "platform-surface.json");
let surfaceCache = null;
// The documented surface: request types, `sdk` members and the methods of each SDK class, as Sets, with the `meta` of
// the generated file (`scripts/build-platform-surface.mjs`).
export function platformSurface() {
  if (!surfaceCache) {
    const raw = JSON.parse(fs.readFileSync(SURFACE_PATH, "utf8"));
    surfaceCache = { meta: raw.meta || null, requests: new Set(raw.requests), sdkMembers: new Set(raw.sdkMembers),
      classMethods: new Map(Object.entries(raw.sdkClassMethods || {}).map(([c, ms]) => [c, new Set(ms)])) };
  }
  return surfaceCache;
}

const finding = (rule, section, line, text, extra = {}) => ({ rule, section, line, text, ...extra });
const unwrapAwait = (n) => (n?.type === "AwaitExpression" ? n.argument : n);
// The function a declaration names: `function f() {}`, `const f = () => {}`.
function namedFunctionsIn(ast) {
  const out = new Map();
  walkAstBounded(ast, (n) => {
    if (n.type === "FunctionDeclaration" && n.id) out.set(n.id.name, n);
    else if (n.type === "VariableDeclarator" && n.id?.type === "Identifier" && isFunction(n.init)) out.set(n.id.name, n.init);
  });
  return out;
}
const containsNode = (root, test) => {
  let found = false;
  walkAstBounded(root, (n) => { found ||= test(n); });
  return found;
};
const callName = (call) => (call.callee?.type === "Identifier" ? call.callee.name : memberKey(call.callee || {}));

// ---- fixed-wait-before-read ----

const isSetTimeoutCall = (n) => n.type === "CallExpression" && callName(n) === "setTimeout";
const READ_CALL = /^(load|read|fetch|select|query|reload|refresh)/i;
const readsData = (node) => containsNode(node, (n) => (n.type === "CallExpression" && READ_CALL.test(callName(n) || ""))
  || (n.type === "Literal" && n.value === "crt.LoadDataRequest"));

// The constant a delay argument holds (a number literal or a name the source binds to one), with how it reads; null
// for no constant, and for a delay of 0 or less: `setTimeout(fn, 0)` defers to the next turn of the event loop, it
// does not wait for another operation.
function constantDelay(arg, numericNames) {
  let delay = null;
  if (arg?.type === "Literal" && typeof arg.value === "number") delay = { ms: arg.value, text: arg.raw };
  const bound = arg?.type === "Identifier" ? numericNames.get(arg.name) : undefined;
  if (typeof bound === "number") delay = { ms: bound, text: arg.name };
  return delay && delay.ms > 0 ? delay : null;
}

// The constant delay an awaited expression sleeps for, or null: `await delay(1000)` through a local helper whose body
// builds a timer-only promise, or `await new Promise((r) => setTimeout(r, 1000))` written in place.
function sleepDelay(expr, sleepHelpers, numericNames) {
  const call = unwrapAwait(expr);
  const helper = call?.type === "CallExpression" && call.callee?.type === "Identifier" ? sleepHelpers.get(call.callee.name) : null;
  if (helper) return constantDelay(helperDelayArg(helper, call), numericNames);
  const timer = timerOnlyPromise(call);
  return timer ? constantDelay(timer.arguments[1], numericNames) : null;
}

// The sleep helpers of a source by name, each with the delay its timer uses: the parameter it passes on (by index, with
// its default) or the expression written in the helper (`setTimeout(resolve, 1000)` in `waitForProcess()`).
function sleepHelpersIn(ast) {
  const out = new Map();
  for (const [name, fn] of namedFunctionsIn(ast)) {
    let timer = null;
    walkAstBounded(fn.body, (n) => { timer ||= timerOnlyPromise(n); });
    if (!timer) continue;
    const delay = timer.arguments[1];
    const index = delay?.type === "Identifier" ? fn.params.findIndex((p) => paramName(p) === delay.name) : -1;
    out.set(name, index === -1 ? { delay } : { index, fallback: fn.params[index].type === "AssignmentPattern" ? fn.params[index].right : null });
  }
  return out;
}
const paramName = (p) => (p.type === "AssignmentPattern" ? p.left : p)?.name;
// The expression a helper call sleeps for: the call's argument for a passed-on parameter (else that parameter's
// default), or the helper's own delay expression.
const helperDelayArg = (helper, call) => ("index" in helper ? call.arguments[helper.index] || helper.fallback : helper.delay);

// The `setTimeout` call of `new Promise((resolve) => …)` when the timer is the promise's only way to resolve: the
// executor hands `resolve` to nothing but `setTimeout`. A promise that also resolves on a message
// (`channel.subscribe(resolve)`) is waiting for the operation, with a timeout as a guard, so it is no fixed sleep.
function timerOnlyPromise(node) {
  if (node?.type !== "NewExpression" || node.callee?.name !== "Promise" || !isFunction(node.arguments[0])) return null;
  const executor = node.arguments[0];
  const resolve = executor.params[0]?.type === "Identifier" ? executor.params[0].name : null;
  let timer = null;
  let otherUse = false;
  walkAstBounded(executor.body, (n) => {
    if (isSetTimeoutCall(n)) { timer ||= n; return; }
    if (n.type === "CallExpression" && n.arguments.some((a) => a?.type === "Identifier" && a.name === resolve)) otherUse = true;
    if (n.type === "CallExpression" && n.callee?.type === "Identifier" && n.callee.name === resolve && !insideTimer(executor.body, n)) otherUse = true;
  });
  return timer && resolve && !otherUse ? timer : null;
}
// True when `node` sits inside a `setTimeout(…)` call of `body`.
function insideTimer(body, node) {
  let inside = false;
  walkAstBounded(body, (n) => { if (!inside && isSetTimeoutCall(n) && n !== node) inside = containsNode(n, (x) => x === node); });
  return inside;
}

// A wait the code makes before it reads: an awaited fixed sleep followed, in the same block, by a read; or a
// `setTimeout` whose callback reads, with a constant delay.
export function fixedWaitFindings(ast, section, numericNames = new Map()) {
  const sleepHelpers = sleepHelpersIn(ast);
  const out = [];
  walkAstBounded(ast, (n) => {
    if (n.type === "BlockStatement" || n.type === "Program") out.push(...waitsInBlock(n.body, section, sleepHelpers, numericNames));
    if (isSetTimeoutCall(n) && isFunction(n.arguments[0]) && readsData(n.arguments[0])) {
      const delay = constantDelay(n.arguments[1], numericNames);
      if (delay) out.push(waitFinding(section, lineOf(n), `\`setTimeout(…, ${delay.text})\``, delay));
    }
  });
  return out;
}

function waitsInBlock(statements, section, sleepHelpers, numericNames) {
  const out = [];
  statements.forEach((st, i) => {
    const expr = st.type === "ExpressionStatement" ? st.expression : null;
    if (expr?.type !== "AwaitExpression") return;
    const delay = sleepDelay(expr, sleepHelpers, numericNames);
    if (delay && statements.slice(i + 1).some(readsData)) out.push(waitFinding(section, lineOf(st), "the wait", delay));
  });
  return out;
}

const waitFinding = (section, line, what, delay) => finding(RUNTIME_RULES.fixedWaitBeforeRead, section, line,
  `${what} sleeps a fixed ${delay.ms} ms (\`${delay.text}\`) and then reads data another operation should have produced — on a slow site it is not there yet; wait for the operation's own result or message`,
  { value: delay.ms });

// ---- undocumented-platform-api ----

const CRT_REQUEST = /^crt\.\w+Request$/;
// Each undocumented request, `sdk` member and SDK-object method of one source, once per name. A request outside the
// list blocks: the list is the platform's documented request catalog. An `sdk` member or an SDK-object method outside
// it is noted, not blocking: the SDK list is hand-kept from the package and cannot be proven complete.
export function undocumentedApiFindings(ast, section, surface = platformSurface()) {
  const out = new Map();
  const note = (key, line, text) => {
    if (!out.has(key)) out.set(key, finding(RUNTIME_RULES.undocumentedPlatformApi, section, line, text, key.startsWith("request ") ? {} : { advisory: true }));
  };
  const types = sdkObjectTypes(ast);
  walkAstBounded(ast, (n) => {
    if (n.type === "Literal" && typeof n.value === "string" && CRT_REQUEST.test(n.value) && !surface.requests.has(n.value)) {
      note(`request ${n.value}`, lineOf(n), `request \`${n.value}\` is not a documented platform request — confirm it with the platform owner, or use a documented request`);
    }
    if (n.type !== "MemberExpression" || n.object?.type !== "Identifier") return;
    const key = memberKey(n);
    if (n.object.name === "sdk" && key && !surface.sdkMembers.has(key)) {
      note(`sdk ${key}`, lineOf(n), `\`sdk.${key}\` is not a documented SDK member`);
    }
    const cls = types.get(n.object.name);
    const methods = cls && surface.classMethods.get(cls);
    if (methods && key && !methods.has(key)) {
      note(`${cls} ${key}`, lineOf(n), `\`${n.object.name}.${key}\` is not a documented \`sdk.${cls}\` member`);
    }
  });
  return [...out.values()];
}

// The SDK class each name of the source holds: `x = new sdk.C()`, or `x = await f()` where `f` returns one. Two
// rounds carry a type through one helper that builds the object and one that hands it back.
function sdkObjectTypes(ast) {
  const types = new Map();
  const returns = new Map();
  const typeOf = (init) => {
    const e = unwrapAwait(init);
    if (e?.type === "NewExpression" && e.callee?.type === "MemberExpression" && e.callee.object?.name === "sdk") return memberKey(e.callee);
    if (e?.type === "CallExpression" && e.callee?.type === "Identifier") return returns.get(e.callee.name) || null;
    return e?.type === "Identifier" ? types.get(e.name) || null : null;
  };
  const functions = namedFunctionsIn(ast);
  for (let round = 0; round < 2; round += 1) {
    walkAstBounded(ast, (n) => {
      if (n.type === "VariableDeclarator" && n.id?.type === "Identifier" && typeOf(n.init)) types.set(n.id.name, typeOf(n.init));
    });
    for (const [name, fn] of functions) {
      walkAstBounded(fn.body, (n) => { if (n.type === "ReturnStatement" && typeOf(n.argument)) returns.set(name, typeOf(n.argument)); });
    }
  }
  return types;
}

// ---- field-change-saves-record ----

const CHANGE_REQUEST = "crt.HandleViewModelAttributeChangeRequest";
const SAVE_REQUEST = "crt.SaveRecordRequest";
const isContextRef = (n) => (n?.type === "Identifier" && n.name === "$context") || (n?.type === "MemberExpression" && memberKey(n) === "$context");

// What one function body does itself: sends the save request, calls local functions (by name) and module functions
// (`alias.fn`), and writes page attributes with a plain assignment (`$context.Attr = …`, which starts that attribute's
// change handler; `setValue(…, { preventAttributeChangeRequest: true })` does not).
function bodyFacts(fn) {
  const facts = { saves: false, calls: new Set(), moduleCalls: [], writes: new Set() };
  walkAstBounded(fn, (n) => {
    if (n.type === "Literal" && n.value === SAVE_REQUEST) facts.saves = true;
    if (n.type === "CallExpression" && n.callee?.type === "Identifier") facts.calls.add(n.callee.name);
    if (n.type === "CallExpression" && n.callee?.type === "MemberExpression" && n.callee.object?.type === "Identifier" && memberKey(n.callee)) {
      facts.moduleCalls.push({ alias: n.callee.object.name, name: memberKey(n.callee) });
    }
    if (n.type === "AssignmentExpression" && n.left?.type === "MemberExpression" && !n.left.computed && isContextRef(n.left.object)) {
      facts.writes.add(memberKey(n.left));
    }
  });
  return facts;
}

// One module read for the rule: its functions by name, its exports (export name -> function name), and the module
// each `define` parameter names. An export is a local function the returned object names (`return { save }`), or a
// function written as its value (`return { save(request) { … } }`, `save: function () { … }`); when the module returns
// a local object, that object's properties and the functions assigned to it (`api.save = function () { … }`) count
// too. A function written in place is filed under its export name (`<name>#export` when a local function has it).
function moduleUnit(name, src) {
  const mod = parseDefineModule(src, { locations: true });
  if (mod.error || !mod.factory) return null;
  const functions = namedFunctionsIn(mod.factory.body);
  const exports = new Map();
  const addExport = (key, value) => {
    if (!key) return;
    if (value?.type === "Identifier" && functions.has(value.name)) exports.set(key, value.name);
    else if (isFunction(value)) {
      const local = functions.has(key) ? `${key}#export` : key;
      functions.set(local, value);
      exports.set(key, local);
    }
  };
  for (const [key, value] of exportedProperties(mod.returned, mod.factory.body)) addExport(key, value);
  const aliases = new Map(mod.factory.params.map((p, i) => [p.type === "Identifier" ? p.name : null, mod.deps[i]]).filter(([a, d]) => a && d));
  return { name, functions, exports, aliases, facts: new Map([...functions].map(([fn, node]) => [fn, bodyFacts(node)])) };
}

// The `[key, value]` pairs a module's returned value exports: an object literal's properties, or, for a returned local
// name, the properties of the object it was declared with and the members assigned to it in the factory.
function exportedProperties(returned, body) {
  const props = (obj) => (obj?.type === "ObjectExpression"
    ? obj.properties.filter((p) => p.type === "Property").map((p) => [staticPropKey(p), p.value]) : []);
  if (returned?.type !== "Identifier") return props(returned);
  const out = [];
  walkAstBounded(body, (n) => {
    if (n.type === "VariableDeclarator" && n.id?.type === "Identifier" && n.id.name === returned.name) out.push(...props(n.init));
    if (n.type === "AssignmentExpression" && n.operator === "=" && n.left?.type === "MemberExpression" && !n.left.computed
      && n.left.object?.type === "Identifier" && n.left.object.name === returned.name) out.push([memberKey(n.left), n.right]);
  });
  return out;
}

// The closure of a start node over the call graph: does it reach a save (and through which function), and which
// attributes does it write plainly (each with the function that writes it).
function reach(start, graph) {
  const seen = new Set();
  const stack = [start];
  let savesVia = null;
  const writes = new Map();
  while (stack.length) {
    const node = stack.pop();
    if (!node || seen.has(node.key)) continue;
    seen.add(node.key);
    if (node.facts.saves && !savesVia) savesVia = node.label;
    for (const attr of node.facts.writes) if (!writes.has(attr)) writes.set(attr, node.label);
    stack.push(...graph.next(node));
  }
  return { savesVia, writes };
}

// The page's handler functions with their request, and the attributes a change handler reacts to (string literals
// compared with `request.attributeName`; null when it compares none, so it reacts to every attribute).
function handlerEntries(asts) {
  const out = [];
  for (const ast of asts) {
    if (ast?.type !== "ArrayExpression") continue;
    for (const entry of ast.elements) {
      if (entry?.type !== "ObjectExpression") continue;
      const prop = (k) => entry.properties.find((p) => p.type === "Property" && staticPropKey(p) === k)?.value;
      const request = prop("request")?.value;
      const handler = prop("handler");
      if (isFunction(handler)) out.push({ request, handler, attrs: attributesTested(handler) });
    }
  }
  return out;
}

function attributesTested(handler) {
  const attrs = new Set();
  walkAstBounded(handler, (n) => {
    if (n.type !== "BinaryExpression" || !["===", "=="].includes(n.operator)) return;
    for (const [a, b] of [[n.left, n.right], [n.right, n.left]]) {
      if (a?.type === "MemberExpression" && memberKey(a) === "attributeName" && b?.type === "Literal" && typeof b.value === "string") attrs.add(b.value);
    }
  });
  return attrs.size ? attrs : null;
}

// The findings of one page over its handlers and the modules it imports. `bindings` maps a page `define` parameter to
// its module; `modules` holds module sources by name.
export function fieldChangeFindings(asts, bindings, modules = {}) {
  const units = new Map();
  const unitOf = (name) => {
    if (!units.has(name)) units.set(name, typeof modules[name] === "string" ? moduleUnit(name, modules[name]) : null);
    return units.get(name);
  };
  const graph = callGraph(bindings || new Map(), unitOf);
  const handlers = handlerEntries(asts).map((h, i) => ({ ...h, ...reach(graph.handlerNode(h, i), graph) }));
  const savers = handlers.filter((h) => h.request === CHANGE_REQUEST && h.savesVia);
  const out = savers.map((h) => finding(RUNTIME_RULES.fieldChangeSavesRecord, "handlers", lineOf(h.handler),
    `the \`${CHANGE_REQUEST}\` handler${attrText(h.attrs)} sends \`${SAVE_REQUEST}\`${throughText(h.savesVia)} — a field change saves the record the user did not save; record a decision, or save on the user's own action`));
  const reported = new Set();
  for (const h of handlers) {
    for (const [attr, via] of h.writes) {
      // A saving handler that tests no attribute (`attrs` null) reacts to every attribute, so every plain write starts it.
      if (!savers.some((s) => !s.attrs || s.attrs.has(attr)) || reported.has(attr)) continue;
      reported.add(attr);
      out.push(finding(RUNTIME_RULES.fieldChangeSavesRecord, "handlers", lineOf(h.handler),
        `the plain write \`$context.${attr} = …\` in \`${via}\` starts the change handler of \`${attr}\`, which saves the record — write it with \`setValue(…, { preventAttributeChangeRequest: true })\`, or record a decision`));
    }
  }
  return out;
}

// ` through `Module.fn`` when the save is in a function the handler calls, nothing when the handler sends it itself.
const throughText = (via) => (via === "handler" ? "" : " through `" + via + "`");
const attrText = (attrs) => (attrs ? ` for ${[...attrs].map((a) => "`" + a + "`").join(", ")}` : "");

// Nodes are a page handler or `Module.fn`; edges follow local calls and calls through a module parameter.
function callGraph(bindings, unitOf) {
  const nodeOf = (unit, fn) => (unit?.functions.has(fn) ? { key: `${unit.name}.${fn}`, label: `${unit.name}.${fn}`, unit, facts: unit.facts.get(fn) } : null);
  const viaAlias = (aliases, call) => {
    const unit = aliases.has(call.alias) ? unitOf(aliases.get(call.alias)) : null;
    return unit ? nodeOf(unit, unit.exports.get(call.name)) : null;
  };
  return {
    handlerNode: (h, i) => ({ key: `handler#${i}`, label: "handler", facts: bodyFacts(h.handler), unit: null }),
    next: (node) => [
      ...(node.unit ? [...node.facts.calls].map((fn) => nodeOf(node.unit, fn)) : []),
      ...node.facts.moduleCalls.map((c) => viaAlias(node.unit ? node.unit.aliases : bindings, c)),
    ],
  };
}
