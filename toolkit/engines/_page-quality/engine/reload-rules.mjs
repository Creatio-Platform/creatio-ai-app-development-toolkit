// RECORD RELOADS that lose the record: `crt.LoadDataRequest` for the page's primary data source without
// `useLastLoadParameters: true`. The platform then forgets which record the data source was opened with, reads the
// first record of the object, and the next save goes into that record. The rule itself is the clio guide
// `page-schema-handlers`; this file finds the code that breaks it.
//
// The data source name and the config are rarely both written on the request: a run writes one `reloadData(request,
// dataSourceName)` helper in its shared module and calls it from the pages. So both values are followed through
// constants, parameters, loops and the exports of the run's modules (`resolve`). A value that cannot be read is never
// reported. Nothing is evaluated.
import { childNodesOf, isFunction, lineOf, staticPropKey, walkAstBounded, MAX_WALK_DEPTH } from "./ast.mjs";
import { memberKey } from "./bundle.mjs";

export const RECORD_RELOAD_RULE = "record-reload-loses-parameters";
export const DEFAULT_PRIMARY_SOURCE = "PDS";

const LOAD_REQUEST = "crt.LoadDataRequest";
const KEEP_PARAMETERS = "useLastLoadParameters";
// Keys that make the request safe: explicit parameters name the record to read, and a refresh keeps the parameters.
const SAFE_KEYS = ["parameters", "refreshDataConfig"];
// A path step that stands for every element of a list.
const EACH = Symbol("each element");
const LIST_CALLBACKS = new Set(["map", "forEach", "flatMap", "filter", "some", "every"]);
const MAX_STEPS = 40;
const MAX_PATH = 6;
const MAX_STATES = 500;

const UNKNOWN = Object.freeze({ kind: "unknown" });
const MISSING = Object.freeze({ kind: "missing" });

// ---- scopes: what each name of a source stands for ----

// Reads one source: its scopes, the load requests it writes and the calls it makes. `source` is `{ place(line), deps }`:
// how a line of it is named in a finding, and the module each of its import names is bound to.
function readSource(root, source) {
  const out = { ...source, requests: [], calls: [], listOf: new Map(), scope: null };
  const { truncated } = walkAstBounded(root, () => {});
  if (truncated) return out;
  out.scope = newScope(null, out);
  // The body of a module's factory shares the scope of the names its `return` reads.
  if (root.type === "BlockStatement") for (const st of root.body) visit(st, out.scope, out, 0);
  else visit(root, out.scope, out, 0);
  return out;
}

const newScope = (parent, source) => ({ parent, source, names: new Map() });

function visit(node, scope, out, depth) {
  if (depth > MAX_WALK_DEPTH) return;
  const inner = enterScope(node, scope);
  if (node.type === "VariableDeclaration") declareVariables(node, inner);
  if (node.type === "ObjectExpression") out.requests.push(...loadRequestOf(node, inner));
  if (node.type === "CallExpression") {
    out.calls.push({ node, scope: inner, source: out });
    const [callback] = node.arguments;
    if (isFunction(callback) && LIST_CALLBACKS.has(memberKey(node.callee))) out.listOf.set(callback, node.callee.object);
  }
  for (const child of childNodesOf(node)) visit(child, inner, out, depth + 1);
}

// The scope a node's children are read in: a new one for a function, a block and a loop, else the same.
function enterScope(node, scope) {
  if (isFunction(node)) {
    if (node.type === "FunctionDeclaration" && node.id) scope.names.set(node.id.name, { kind: "value", node, path: [], scope });
    const inner = newScope(scope, scope.source);
    node.params.forEach((p, index) => bind(p, [], (path, fallback) => ({ kind: "param", fn: node, index, path, fallback }), inner));
    return inner;
  }
  if (node.type === "ForOfStatement") {
    const inner = newScope(scope, scope.source);
    const target = node.left.type === "VariableDeclaration" ? node.left.declarations[0].id : null;
    if (target) bind(target, [EACH], (path) => ({ kind: "value", node: node.right, path, scope }), inner);
    return inner;
  }
  return node.type === "BlockStatement" || node.type === "ForStatement" ? newScope(scope, scope.source) : scope;
}

// Only a `const` keeps the value it is declared with. Any other variable still hides an outer name.
function declareVariables(node, scope) {
  for (const d of node.declarations) {
    if (!d.init && node.kind === "const") continue;
    bind(d.id, [], (path) => (node.kind === "const" ? { kind: "value", node: d.init, path, scope } : UNKNOWN), scope);
  }
}

// Binds every name of a declaration pattern. `make(path, fallback)` builds the binding of the value found at `path`.
function bind(pattern, path, make, scope, fallback = null) {
  if (pattern?.type === "Identifier") scope.names.set(pattern.name, make(path, fallback));
  else if (pattern?.type === "AssignmentPattern") bind(pattern.left, path, make, scope, { node: pattern.right, scope });
  else if (pattern?.type === "ObjectPattern") {
    for (const p of pattern.properties) {
      const key = p.type === "Property" ? staticPropKey(p) : null;
      if (key) bind(p.value, [...path, key], make, scope);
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
// an object), `{ kind: "param" }` (whatever the callers of a function pass), missing, or unknown.
function resolve(node, path, scope, modules, steps = 0) {
  if (!node) return [MISSING];
  if (steps > MAX_STEPS || path.length > MAX_PATH) return [UNKNOWN];
  const go = (n, p = path, s = scope) => resolve(n, p, s, modules, steps + 1);
  switch (node.type) {
    case "Identifier": return resolveName(node.name, path, scope, modules, go);
    case "MemberExpression": {
      const key = memberKey(node);
      return key ? go(node.object, [key, ...path]) : [UNKNOWN];
    }
    case "ObjectExpression": return path.length ? resolveProperty(node, path, go) : [{ kind: "node", node }];
    case "ArrayExpression": return path[0] === EACH ? node.elements.flatMap((e) => go(e, path.slice(1))) : [UNKNOWN];
    case "ConditionalExpression": return [...go(node.consequent), ...go(node.alternate)];
    case "LogicalExpression": return [...go(node.left), ...go(node.right)];
    case "AwaitExpression": return go(node.argument);
    case "CallExpression": return isFreeze(node) ? go(node.arguments[0]) : [UNKNOWN];
    default: return path.length || !(node.type === "Literal" || isFunction(node)) ? [UNKNOWN] : [{ kind: "node", node }];
  }
}

const isFreeze = (call) => memberKey(call.callee) === "freeze" && call.callee.object.name === "Object";

function resolveName(name, path, scope, modules, go) {
  const b = lookup(name, scope);
  if (!b) {
    if (name === "undefined") return [MISSING];
    const module = modules.get(scope.source.deps.get(name));
    return module?.returned && module.scope ? go(module.returned, path, module.scope) : [UNKNOWN];
  }
  if (b.kind === "value") return go(b.node, [...b.path, ...path], b.scope);
  if (b.kind !== "param") return [b];
  const list = b.index === 0 ? scope.source.listOf.get(b.fn) : null;
  if (list) return go(list, [EACH, ...b.path, ...path]);
  return [{ kind: "param", fn: b.fn, index: b.index, path: [...b.path, ...path], fallback: b.fallback && { ...b.fallback, path } }];
}

// The last property or spread that gives the key wins.
function resolveProperty(node, [key, ...rest], go) {
  for (const p of [...node.properties].reverse()) {
    if (p.type === "SpreadElement") {
      const found = go(p.argument, [key, ...rest]);
      if (found.some((t) => t !== MISSING)) return found;
    } else if (staticPropKey(p) === null) return [UNKNOWN];
    else if (staticPropKey(p) === key) return go(p.value, rest);
  }
  return [MISSING];
}

const literalOf = (term) => (term.kind === "node" && term.node.type === "Literal" ? term.node.value : undefined);

// ---- the rule ----

// Every load request of the run that can reload a primary data source and lose its parameters, as `{ source, line,
// names, callers }`: the source it is written in, the primary names it can get and the places that pass them.
// `sources` are the run's page handlers and modules, `{ root, deps, place(line), moduleName?, returned? }`; `primary`
// is the set of the pages' primary data source names.
export function recordReloads(sources, primary) {
  const read = sources.map((s) => readSource(s.root, s));
  const modules = new Map(read.filter((s) => s.moduleName).map((s) => [s.moduleName, s]));
  const callsOf = callIndex(read, modules);
  const out = [];
  for (const source of read) {
    for (const request of source.requests) {
      const types = resolve(request.type, [], request.scope, modules);
      if (!types.some((t) => literalOf(t) === LOAD_REQUEST)) continue;
      const hits = unsafeUses(request, primary, modules, callsOf);
      if (hits.length) out.push({ source, line: lineOf(request.node), names: unique(hits.map((h) => h.name)), callers: unique(hits.map((h) => h.caller).filter(Boolean)) });
    }
  }
  return out;
}

const unique = (xs) => [...new Set(xs)];

// The calls of each function of the run, read once and only when a request depends on a parameter.
function callIndex(read, modules) {
  let index = null;
  return (fn) => {
    if (!index) {
      index = new Map();
      for (const call of read.flatMap((s) => s.calls)) {
        for (const t of resolve(call.node.callee, [], call.scope, modules)) {
          if (t.kind === "node" && isFunction(t.node)) index.set(t.node, [...(index.get(t.node) || []), call]);
        }
      }
    }
    return index.get(fn) || [];
  };
}

// The ways one request gets a primary name together with a config that drops the parameters. Name and config are
// followed as a pair, so a helper called safely for the record and briefly for a list is not reported.
function unsafeUses(request, primary, modules, callsOf) {
  const hits = [];
  const ids = new Map();
  const idOf = (fn) => ids.get(fn) ?? ids.set(fn, ids.size).get(fn);
  const keyOf = (t) => (t.kind === "param" ? [idOf(t.fn), t.index, ...t.path.map(String)].join(".") : String(literalOf(t) ?? t.kind));
  const seen = new Set();
  const pairs = (names, keeps, caller) => names.flatMap((name) => keeps.map((keep) => ({ name, keep, caller })));
  const queue = pairs(resolve(request.name, [], request.scope, modules), resolve(request.config, [KEEP_PARAMETERS], request.scope, modules), null);
  while (queue.length && seen.size < MAX_STATES) {
    const { name, keep, caller } = queue.pop();
    if (!mayBePrimary(name, primary) || !mayDropParameters(keep)) continue;
    const fn = [name, keep].find((t) => t.kind === "param")?.fn;
    if (!fn) { hits.push({ name: literalOf(name), caller }); continue; }
    const state = keyOf(name) + "|" + keyOf(keep);
    if (seen.has(state)) continue;
    seen.add(state);
    for (const call of callsOf(fn)) {
      const passed = (t) => (t.kind === "param" && t.fn === fn ? argumentOf(t, call, modules) : [t]);
      queue.push(...pairs(passed(name), passed(keep), call.source.place(lineOf(call.node))));
    }
  }
  return hits.reverse();
}

const mayBePrimary = (t, primary) => t.kind === "param" || primary.has(literalOf(t));
const mayDropParameters = (t) => t.kind === "param" || t === MISSING || literalOf(t) === false;

// What one call passes for a parameter: the argument, or the parameter's default when the call leaves it out.
function argumentOf(term, call, modules) {
  const args = call.node.arguments;
  if (args.slice(0, term.index + 1).some((a) => a.type === "SpreadElement")) return [UNKNOWN];
  const passed = resolve(args[term.index], term.path, call.scope, modules);
  if (!term.fallback) return passed;
  const { node, path, scope } = term.fallback;
  return passed.flatMap((t) => (t === MISSING ? resolve(node, path, scope, modules) : [t]));
}
