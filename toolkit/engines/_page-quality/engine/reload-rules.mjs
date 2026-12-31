// RECORD RELOADS that lose the record: `crt.LoadDataRequest` for the page's primary data source without
// `useLastLoadParameters: true`. The platform then forgets which record the data source was opened with, reads the
// first record of the object, and the next save goes into that record. The rule itself is the clio guide
// `page-schema-handlers`; this file finds the code that breaks it.
//
// The data source name and the config are rarely both written on the request: a run writes one `reloadData(request,
// dataSourceName)` helper in its shared module and calls it from the pages. So both values are followed through
// constants, parameters, loops and the exports of the run's modules (`resolve`). A value that cannot be read is never
// reported. Nothing is evaluated.
import { childNodesOf, isFunction, lineOf, staticPropKey, walkAstBounded } from "./ast.mjs";
import { memberKey } from "./bundle.mjs";

export const RECORD_RELOAD_RULE = "record-reload-loses-parameters";
// The name the page templates give the primary data source.
export const DEFAULT_PRIMARY_SOURCE = "PDS";

export const LOAD_REQUEST = "crt.LoadDataRequest";
const KEEP_PARAMETERS = "useLastLoadParameters";
// Keys that make the request safe: explicit parameters name the record to read, and a refresh keeps the parameters.
const SAFE_KEYS = ["parameters", "refreshDataConfig"];
const REQUEST_KEYS = new Set(["type", "dataSourceName", "config", ...SAFE_KEYS]);
// A path step that stands for every element of a list.
export const EACH = Symbol("each element");
const LIST_CALLBACKS = new Set(["map", "forEach", "flatMap", "filter", "some", "every"]);
// Limits of the search. A value past any of them counts as one that cannot be read.
const MAX_STEPS = 40;
const MAX_PATH = 6;
const MAX_RESOLVED = 2000;
const MAX_STATES = 500;

export const UNKNOWN = Object.freeze({ kind: "unknown" });
const MISSING = Object.freeze({ kind: "missing" });

// ---- scopes: what each name of a source stands for ----

// Reads one source: its scopes, its functions, the load requests it writes, the calls it makes and the objects it copies
// into another one. A body the bounded walk refuses is not read further and has no scope.
function readSource(root, source) {
  const out = { ...source, requests: [], calls: [], changes: [], copies: [], functions: [], scopes: new Map(), listOf: new Map(), scope: null };
  const { truncated } = walkAstBounded(root, () => {});
  if (truncated) return out;
  out.scope = newScope(null, out);
  // The body of a module's factory shares the scope of the names its `return` reads.
  if (root.type === "BlockStatement") for (const st of root.body) visit(st, out.scope, out);
  else visit(root, out.scope, out);
  for (const change of out.changes) markChanged(change);
  out.copies.push(...out.changes.flatMap(completedObject));
  return out;
}

const newScope = (parent, source) => ({ parent, source, names: new Map() });

function visit(node, scope, out) {
  const inner = enterScope(node, scope);
  if (isFunction(node)) out.functions.push(node);
  if (node.type === "ObjectExpression" || node.type === "CallExpression") out.scopes.set(node, inner);
  if (node.type === "VariableDeclaration") declareVariables(node, inner);
  if (node.type === "ObjectExpression") out.requests.push(...loadRequestOf(node, inner));
  out.changes.push(...changesOf(node).map((change) => ({ ...change, scope: inner })));
  out.copies.push(...copiesOf(node).map((copy) => ({ ...copy, scope: inner })));
  if (node.type === "CallExpression") {
    out.calls.push({ node, scope: inner, source: out });
    const [callback] = node.arguments;
    if (isFunction(callback) && LIST_CALLBACKS.has(memberKey(node.callee))) out.listOf.set(callback, node.callee.object);
  }
  for (const child of childNodesOf(node)) visit(child, inner, out);
}

const EQUALITY = new Set(["===", "!==", "==", "!="]);
// The calls that look a value up in a list, a set or a table of names.
const LOOKUP_CALLS = new Set(["includes", "has", "indexOf"]);
const isNothing = (node) => (node.type === "Literal" && node.value === null) || (node.type === "Identifier" && node.name === "undefined");

// What a node does to a name or to a member of it: assigns a value, merges keys into it, or compares it with a value.
function changesOf(node) {
  if (node.type === "AssignmentExpression") return [{ target: node.left, value: node.right }];
  if (node.type === "SwitchStatement") return [{ target: node.discriminant, compared: true }];
  if (node.type === "CallExpression") {
    if (isObjectCall(node, "assign")) return [{ target: node.arguments[0], merged: true }];
    return LOOKUP_CALLS.has(memberKey(node.callee)) ? [{ target: node.arguments[0], compared: true }] : [];
  }
  if (node.type !== "BinaryExpression" || !EQUALITY.has(node.operator) || isNothing(node.left) || isNothing(node.right)) return [];
  return [{ target: node.left, compared: true }, { target: node.right, compared: true }];
}

// The objects a node copies into another one, which is the one that is sent. `completes` says that the other one names
// a key of the request itself or takes keys from somewhere else.
function copiesOf(node) {
  if (node.type === "CallExpression" && isObjectCall(node, "assign")) return node.arguments.map((source) => ({ source, completes: true }));
  if (node.type !== "ObjectExpression") return [];
  const completes = namesRequest(node);
  return spreadsOf(node).map((p) => ({ source: p.argument, completes }));
}

const spreadsOf = (node) => node.properties.filter((p) => p.type === "SpreadElement");

// Whether an object literal says something about the request itself: it has one of its keys, or takes keys from more
// than one object.
export const namesRequest = (node) => spreadsOf(node).length > 1 || node.properties.some((p) => REQUEST_KEYS.has(staticPropKey(p)));

// The binding a member chain starts from and the path it reads: `config.keep` is `keep` of the binding `config`.
function targetOf({ target, scope }) {
  const path = [];
  let node = target;
  for (; node?.type === "MemberExpression"; node = node.object) path.unshift(memberKey(node));
  return { path, root: node, binding: node?.type === "Identifier" ? lookup(node.name, scope) : null };
}

// The binding a compared name gets its value from: a local that is read from a parameter stands for that parameter.
function originOf(change) {
  let { path, binding } = targetOf(change);
  for (let step = 0; step < MAX_STEPS && binding?.kind === "value" && binding.path[0] !== EACH; step++) {
    const from = targetOf({ target: binding.node, scope: binding.scope });
    if (!from.binding) break;
    path = [...from.path, ...binding.path, ...path];
    binding = from.binding;
  }
  return { path, binding };
}

// Marks what cannot be read: a path that is assigned, and a parameter or a loop's name that is compared with a value,
// because the code then treats that value in its own way.
function markChanged(change) {
  const { path, binding } = change.compared ? originOf(change) : targetOf(change);
  if (!binding?.assigned || (change.compared && binding.kind !== "param" && binding.path[0] !== EACH)) return;
  binding.assigned.push(path);
  if (change.value && !path.length) binding.literals.push(change.value);
}

// The object that gets a key of the request after it is written, as a copy that completes it: neither is what is sent.
function completedObject(change) {
  const { path, root } = targetOf(change);
  const completes = change.merged || (change.value && path.length > 0 && (path[0] === null || REQUEST_KEYS.has(path[0])));
  return completes ? [{ source: root, completes, scope: change.scope }] : [];
}

// A path whose value an assignment to `assigned` can change. A computed key (null) can be any key.
const isChanged = (path, assigned) => assigned.every((key, i) => i >= path.length || key === null || key === path[i]) && (path.length >= assigned.length || assigned.includes(null));

// The scope a node's children are read in: a new one for a function, a block and a loop, else the same.
function enterScope(node, scope) {
  if (isFunction(node)) {
    if (node.type === "FunctionDeclaration" && node.id) scope.names.set(node.id.name, { kind: "value", node, path: [], scope });
    const inner = newScope(scope, scope.source);
    node.params.forEach((p, index) => bind(p, [], (path, defaults) => ({ kind: "param", fn: node, index, path, defaults, assigned: [], literals: [] }), inner));
    return inner;
  }
  if (node.type === "ForOfStatement") {
    const inner = newScope(scope, scope.source);
    const target = node.left.type === "VariableDeclaration" ? node.left.declarations[0].id : null;
    if (target) bind(target, [EACH], (path, defaults) => ({ kind: "value", node: node.right, path, scope, defaults, assigned: [], literals: [] }), inner);
    return inner;
  }
  return node.type === "BlockStatement" || node.type === "ForStatement" ? newScope(scope, scope.source) : scope;
}

// Only a `const` keeps the value it is declared with. Any other variable still hides an outer name.
function declareVariables(node, scope) {
  for (const d of node.declarations) {
    if (!d.init && node.kind === "const") continue;
    bind(d.id, [], (path, defaults) => ({ kind: node.kind === "const" ? "value" : "unknown", node: d.init, path, scope, defaults, assigned: [], literals: [] }), scope);
  }
}

// Binds every name of a declaration pattern. `make(path, defaults)` builds the binding of the value found at `path`;
// `defaults` are the pattern's default values on the way to it, the outer one first: `{ at, node, scope }` is used
// when nothing is passed at the first `at` keys of the path.
function bind(pattern, path, make, scope, defaults = []) {
  if (pattern?.type === "Identifier") scope.names.set(pattern.name, make(path, defaults));
  else if (pattern?.type === "AssignmentPattern") bind(pattern.left, path, make, scope, [...defaults, { at: path.length, node: pattern.right, scope }]);
  else if (pattern?.type === "ObjectPattern") {
    for (const p of pattern.properties) {
      const key = p.type === "Property" ? staticPropKey(p) : null;
      if (key) bind(p.value, [...path, key], make, scope, defaults);
      else bind(p.argument || p.value, path, () => UNKNOWN, scope);
    }
  } else if (pattern?.type === "ArrayPattern") pattern.elements.forEach((e) => bind(e, path, () => UNKNOWN, scope));
  else if (pattern?.type === "RestElement") bind(pattern.argument, path, () => UNKNOWN, scope);
}

function lookup(name, scope) {
  for (let s = scope; s; s = s.parent) if (s.names.has(name)) return s.names.get(name);
  return null;
}

// A request literal that names a data source and none of the safe keys. One with a spread may hold any key.
function loadRequestOf(node, scope) {
  const byKey = new Map(node.properties.map((p) => [staticPropKey(p), p.value]));
  if (byKey.has(null) || !byKey.has("type") || !byKey.has("dataSourceName") || SAFE_KEYS.some((k) => byKey.has(k))) return [];
  return [{ node, scope, type: byKey.get("type"), name: byKey.get("dataSourceName"), config: byKey.get("config") }];
}

// ---- values ----

// What the value at `path` inside an expression can be, as a list of terms: `{ kind: "node" }` (a literal, a function,
// an object), `{ kind: "made" }` (what a call or a `new` returns), `{ kind: "param" }` (whatever the callers of a
// function pass), missing, or unknown. A param term carries the `fallbacks` that apply when its caller leaves the value
// out.
export function resolve(node, path, scope, modules) {
  return resolveStep(node, path, scope, { modules, left: MAX_RESOLVED }, 0);
}

// The terms of a value that has fallbacks, `{ at, node, path, scope, before? }` each, in the order they apply. A fallback
// replaces a value that is missing at the first `at` keys of `path`: an object passed without the key keeps it missing.
// `valueAt(path)` reads the value itself, `read(fallback)` the fallback.
function withFallbacks(path, fallbacks, valueAt, read) {
  let terms = valueAt(path);
  for (const f of fallbacks) {
    const absent = terms.includes(MISSING) && valueAt(path.slice(0, f.at)).includes(MISSING);
    terms = terms.filter((t) => !absent || t !== MISSING)
      .map((t) => (t.kind === "param" ? { ...t, fallbacks: [...t.fallbacks, { ...f, at: t.path.length - path.length + f.at }] } : t));
    if (absent) terms.push(...read(f));
  }
  return terms;
}

// Reads a fallback with `go(node, path, scope)`: a default value, or what an object holds before its spread at `before`.
function fallbackReader(go) {
  const read = (f) => (f.before === undefined ? go(f.node, f.path, f.scope) : resolveProperty(f.node, f.path, f.scope, go, read, f.before));
  return read;
}

const defaultsAt = (defaults, path) => defaults.map((d) => ({ ...d, path: path.slice(d.at) }));

function resolveStep(node, path, scope, search, steps) {
  if (!node) return [MISSING];
  search.left -= 1;
  if (search.left < 0 || steps > MAX_STEPS || path.length > MAX_PATH) return [UNKNOWN];
  const go = (n, p = path, s = scope) => resolveStep(n, p, s, search, steps + 1);
  const readFallback = fallbackReader(go);
  switch (node.type) {
    case "Identifier": return resolveName(node.name, path, scope, search.modules, go, readFallback);
    case "MemberExpression": {
      const key = memberKey(node);
      return key ? go(node.object, [key, ...path]) : [UNKNOWN];
    }
    case "ObjectExpression": return path.length ? resolveProperty(node, path, scope, go, readFallback) : [{ kind: "node", node }];
    case "ArrayExpression": return path[0] === EACH ? node.elements.flatMap((e) => go(e, path.slice(1))) : [UNKNOWN];
    case "ConditionalExpression": return [...go(node.consequent), ...go(node.alternate)];
    case "LogicalExpression": return resolveLogical(node, path, scope, go, readFallback);
    case "AwaitExpression": return go(node.argument);
    case "CallExpression": return isObjectCall(node, "freeze") ? go(node.arguments[0]) : madeBy(node, path);
    case "NewExpression": return madeBy(node, path);
    default: return path.length || !(node.type === "Literal" || isFunction(node)) ? [UNKNOWN] : [{ kind: "node", node }];
  }
}

const madeBy = (node, path) => [path.length ? UNKNOWN : { kind: "made", node }];

// `a && b` gives `b` or nothing useful. `a || b` and `a ?? b` give `b` when `a` is missing.
function resolveLogical(node, path, scope, go, readFallback) {
  if (node.operator === "&&") return go(node.right);
  return withFallbacks(path, [{ at: 0, node: node.right, path, scope }], (p) => go(node.left, p), readFallback);
}

const isObjectCall = (call, method) => memberKey(call.callee) === method && call.callee.object.name === "Object";

function resolveName(name, path, scope, modules, go, readFallback) {
  const b = lookup(name, scope);
  if (!b) {
    if (name === "undefined") return [MISSING];
    const module = modules.get(scope.source.deps.get(name));
    return module?.returned && module.scope ? go(module.returned, path, module.scope) : [UNKNOWN];
  }
  if (b.kind === "unknown" || b.assigned?.some((assigned) => isChanged(path, assigned))) return [UNKNOWN];
  const full = [...b.path, ...path];
  if (b.kind === "value") return withFallbacks(full, defaultsAt(b.defaults || [], full), (p) => go(b.node, p, b.scope), readFallback);
  const list = b.index === 0 ? scope.source.listOf.get(b.fn) : null;
  if (list) return go(list, [EACH, ...full]);
  return [{ kind: "param", fn: b.fn, index: b.index, path: full, fallbacks: defaultsAt(b.defaults, full) }];
}

// The last property or spread before `end` that gives the key wins. What a spread leaves out comes from the properties
// before it.
function resolveProperty(node, path, scope, go, readFallback, end = node.properties.length) {
  const [key, ...rest] = path;
  for (let i = end - 1; i >= 0; i--) {
    const p = node.properties[i];
    if (p.type === "SpreadElement") return withFallbacks(path, [{ at: 1, node, path, scope, before: i }], (at) => go(p.argument, at, scope), readFallback);
    const names = p.computed ? go(p.key, [], scope).map(literalOf) : [staticPropKey(p)];
    if (names.length !== 1 || names[0] == null) return [UNKNOWN];
    if (String(names[0]) === key) return go(p.value, rest, scope);
  }
  return [MISSING];
}

export const literalOf = (term) => (term.kind === "node" && term.node.type === "Literal" ? term.node.value : undefined);

// ---- the rule ----

// Reads the sources of a run once, for every rule that follows values through them: `{ read, modules, callsOf, copied }`,
// with the calls of a function and the object literals that are not sent as they are written.
// `sources` are the run's page sections and modules, `{ root, deps, primaryNames, lists, place(line), moduleName?,
// returned? }`: the module each import name is bound to, the primary data source names its pages declare, the object of
// each list data source they show, and how a finding names a line of it.
export function readRun(sources) {
  const read = sources.map((s) => readSource(s.root, { ...s, primary: new Set([DEFAULT_PRIMARY_SOURCE, ...s.primaryNames]) }));
  const modules = new Map(read.filter((s) => s.moduleName).map((s) => [s.moduleName, s]));
  let index = null;
  const callsOf = (fn) => {
    index ??= callIndex(read, modules);
    return index.get(fn) || [];
  };
  return { read, modules, callsOf, copied: copiedLiterals(read, modules, callsOf) };
}

// `reloads`: every load request of the run that can reload a primary data source and lose its parameters, as `{ source,
// line, names, callers }`: the source it is written in, the primary names it can get and the calls that lead to it.
// `unread`: the sources too long to search.
export function recordReloads({ read, modules, callsOf, copied }) {
  const reloads = [];
  for (const source of read) {
    for (const request of source.requests.filter((x) => !copied.has(x.node))) {
      const types = resolve(request.type, [], request.scope, modules);
      if (!types.some((t) => literalOf(t) === LOAD_REQUEST)) continue;
      const hits = unsafeUses(request, modules, callsOf);
      if (hits.length) reloads.push({ source, line: lineOf(request.node), names: unique(hits.map((h) => h.name)), callers: unique(hits.filter((h) => h.call).map((h) => h.call.source.place(lineOf(h.call.node)))) });
    }
  }
  return { reloads, unread: read.filter((s) => !s.scope) };
}

// The object literals that are copied into another object or completed after they are written: directly, through a name
// of this or another module, or by a helper that completes the request it gets.
function copiedLiterals(read, modules, callsOf) {
  const out = new Set();
  for (const { source, completes, scope } of read.flatMap((s) => s.copies)) {
    const { path, binding } = targetOf({ target: source, scope });
    const written = [...(path.length ? [] : [binding?.node]), ...(binding?.literals || [])];
    const terms = resolve(source, [], scope, modules);
    const passed = completes ? terms.filter((t) => t.kind === "param").flatMap((t) => callsOf(t.fn).flatMap((call) => argumentOf(t, call, modules))) : [];
    for (const node of [...[...terms, ...passed].map((t) => t.node), ...written]) out.add(node);
  }
  return out;
}

export const unique = (xs) => [...new Set(xs)];

// The calls of each function of the run.
function callIndex(read, modules) {
  const index = new Map();
  for (const call of read.flatMap((s) => s.calls)) {
    for (const t of resolve(call.node.callee, [], call.scope, modules)) {
      if (t.kind !== "node" || !isFunction(t.node)) continue;
      if (!index.has(t.node)) index.set(t.node, []);
      index.get(t.node).push(call);
    }
  }
  return index;
}

// The ways one request gets a primary name together with a config that drops the parameters, as `{ name, call }`: the
// call that passes them, null when the request holds both. A name is followed together with every value the config can
// have, so a helper called safely for the record and briefly for a list is not reported, and neither is a config that
// only some branch of the code leaves short: which branch runs for the record cannot be read. A name is primary or not
// for the page or module that passes it. A request with more ways than MAX_STATES counts as one that cannot be read.
function unsafeUses(request, modules, callsOf) {
  const hits = [], queue = [], seen = new Set(), ids = new Map();
  const idOf = (node) => ids.get(node) ?? ids.set(node, ids.size).get(node);
  const keyOf = (t) => (t.kind === "param" ? [idOf(t.fn), t.index, ...t.path.map(String), ...t.fallbacks.map((f) => `${f.at}:${idOf(f.node)}:${f.before}`)].join(".") : String(literalOf(t) ?? t.kind));
  const distinct = (terms) => [...new Map(terms.map((t) => [keyOf(t), t])).values()];
  const follow = (names, configs, call) => {
    const { primary } = (call || request).scope.source;
    const keeps = distinct(configs);
    if (!keeps.every(mayDropParameters)) return;
    const configKey = keeps.map(keyOf).join("|");
    for (const name of distinct(names.filter((t) => t.kind === "param" || primary.has(literalOf(t))))) {
      const fn = [name, ...keeps].find((t) => t.kind === "param")?.fn;
      const state = `${keyOf(name)}|${configKey}`;
      if (!fn) hits.push({ name: literalOf(name), call });
      else if (!seen.has(state) && seen.size <= MAX_STATES) { seen.add(state); queue.push({ name, keeps, fn }); }
    }
  };
  follow(resolve(request.name, [], request.scope, modules), resolve(request.config, [KEEP_PARAMETERS], request.scope, modules), null);
  while (queue.length && seen.size <= MAX_STATES) {
    const { name, keeps, fn } = queue.shift();
    for (const call of callsOf(fn)) {
      const passed = (t) => (t.kind === "param" && t.fn === fn ? argumentOf(t, call, modules) : [t]);
      follow(passed(name), keeps.flatMap(passed), call);
    }
  }
  return seen.size <= MAX_STATES ? hits : [];
}

const mayDropParameters = (t) => t.kind === "param" || t === MISSING || literalOf(t) === false;

// What one call passes for a parameter: the argument, or a fallback of the parameter when the call leaves it out.
export function argumentOf(term, call, modules) {
  const args = call.node.arguments;
  if (args.slice(0, term.index + 1).some((a) => a.type === "SpreadElement")) return [UNKNOWN];
  const read = (node, path, scope) => resolve(node, path, scope, modules);
  return withFallbacks(term.path, term.fallbacks, (path) => read(args[term.index], path, call.scope), fallbackReader(read));
}
