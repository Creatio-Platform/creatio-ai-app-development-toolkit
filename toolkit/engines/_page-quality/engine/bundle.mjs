// Readers of a Freedom UI page bundle (the `bundle.json` get-page writes) and of the client modules it imports.
// Pure functions over plain objects and parsed modules.
import { parseDefineModule, parseJsExpression, staticPropKey, stringSlots, walkAstBounded } from "./ast.mjs";

// The namespace every Creatio page defaulted to before a project said otherwise.
export const DEFAULT_REQUEST_PREFIX = "usr";

// The platform's own namespace: reserved, never a project's.
export const PLATFORM_NAMESPACE = "crt";

// The three kinds of custom name a page declares, each with its own prefix key.
export const NAME_KINDS = Object.freeze(["request", "validator", "converter"]);

export const PREFIX_KEY = Object.freeze({ request: "requestPrefix", validator: "validatorPrefix", converter: "converterPrefix" });

// A whole-string record id. The engine's one copy: assemble.mjs re-exports it.
export const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// An object that is neither null nor an array.
export const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

// `ab`, `ab.`, ` Ab ` and `AB` are one namespace: recorded lower-case, as the reference tells the agent to write it
// (a `SchemaNamePrefix` of `Usr` is the namespace `usr`), so every reader sees the same spelling.
export const normalizePrefix = (v) => trimPrefix(v).toLowerCase();

// A prefix without its spaces and trailing dots, in its own case: the stand's schema name prefix stays as the stand
// spells it (`Usr`), because it names schemas, not a request namespace.
export const trimPrefix = (v) => (typeof v === "string" ? stripTrailingDots(v.trim()) : "");

function stripTrailingDots(s) {
  let end = s.length;
  while (end > 0 && s[end - 1] === ".") end--;
  return s.slice(0, end);
}

// The prefix per kind of name, `{ request, validator, converter }`.
export const prefixesOf = (c) => Object.fromEntries(NAME_KINDS.map((k) => [k, c[PREFIX_KEY[k]]]));

// ---- the GUID index: every id a constants module holds, by its `Module.Path` ----
//
// A constants module returns (directly or through a local variable) a tree of objects whose leaves are record
// ids. The path is the chain of property names from the module's return value: `AbConstants.Status.New`.
// A variable the return value does not reach is still read, under its own name, so an id held only there is not
// lost. Nothing is evaluated; only literals count.
export function guidIndexOf(modules) {
  const index = new Map();
  for (const m of modules) {
    if (m.missing || m.parsed.error) continue;
    for (const { guid, path } of moduleGuids(m.name, m.parsed)) {
      const list = index.get(guid) || [];
      if (!list.includes(path)) list.push(path);
      index.set(guid, list);
    }
  }
  return index;
}

function moduleGuids(name, parsed) {
  const body = parsed.factory?.body?.type === "BlockStatement" ? parsed.factory.body.body : [];
  const vars = factoryVars(body);
  const st = { vars, assigned: factoryAssignments(body, vars), out: [], onPath: new Set(), reached: new Set() };
  walkValue(parsed.returned, [name], st);
  for (const [varName, node] of vars) if (!st.reached.has(node)) walkValue(node, [name, varName], st);
  return st.out;
}

// The factory's top-level `var`/`let`/`const` declarators with an object or array initializer.
function factoryVars(body) {
  const vars = new Map();
  for (const st of body) {
    if (st.type !== "VariableDeclaration") continue;
    for (const d of st.declarations) {
      if (d.id?.type === "Identifier" && (d.init?.type === "ObjectExpression" || d.init?.type === "ArrayExpression")) vars.set(d.id.name, d.init);
    }
  }
  return vars;
}

// A tree filled by assignment rather than written as one literal: `var Ids = {}; Ids.Status = {}; Ids.Status.New =
// "…";`. Each top-level `Var.a.b = value` is kept against the variable's initializer as `[["a", "b"], value]`, so
// the walk reaches it under the same path a literal would give it.
function factoryAssignments(body, vars) {
  const assigned = new Map();
  for (const st of body) {
    const e = st.type === "ExpressionStatement" ? st.expression : null;
    if (e?.type !== "AssignmentExpression" || e.operator !== "=") continue;
    const chain = memberChain(e.left);
    if (!chain || chain.keys.length === 0 || !vars.has(chain.root)) continue;
    const init = vars.get(chain.root);
    assigned.set(init, [...(assigned.get(init) || []), [chain.keys, e.right]]);
  }
  return assigned;
}

// `Ids.Status["New"]` → `{ root: "Ids", keys: ["Status", "New"] }`; null for anything not statically keyed.
// The key one member expression reads: `a.b` and `a["b"]` give `b`; a computed key that is not a literal gives null.
export function memberKey(m) {
  if (!m.computed) return m.property?.type === "Identifier" ? m.property.name : null;
  return m.property?.type === "Literal" ? String(m.property.value) : null;
}

function memberChain(node) {
  const keys = [];
  let n = node;
  while (n?.type === "MemberExpression") {
    const key = memberKey(n);
    if (key == null) return null;
    keys.unshift(key);
    n = n.object;
  }
  return n?.type === "Identifier" ? { root: n.name, keys } : null;
}

// `onPath` holds the nodes on the CURRENT path only, so a self-reference terminates while one object exposed under
// two keys (`{ OrderStatus: s, Status: s }`) is indexed under both paths — every candidate the plan must list.
function walkValue(node, path, st) {
  if (!node || st.onPath.has(node)) return;
  if (node.type === "Identifier") {
    if (st.vars.has(node.name)) walkValue(st.vars.get(node.name), path, st);
  } else if (node.type === "Literal") {
    if (typeof node.value === "string" && GUID_RE.test(node.value)) st.out.push({ guid: node.value.toLowerCase(), path: path.join(".") });
  } else {
    st.onPath.add(node);
    st.reached.add(node);
    for (const [key, child] of childEntries(node)) walkValue(child, [...path, key], st);
    for (const [keys, child] of st.assigned.get(node) || []) walkValue(child, [...path, ...keys], st);
    st.onPath.delete(node);
  }
}

// An object's statically keyed properties or an array's elements, as `[key, node]`; nothing for any other node.
function childEntries(node) {
  if (node.type === "ObjectExpression") {
    return node.properties.map((p) => [p.type === "Property" ? staticPropKey(p) : null, p.value]).filter(([k]) => k != null);
  }
  if (node.type === "ArrayExpression") return node.elements.map((el, i) => [String(i), el]);
  return [];
}

// ---- reading a BUILT page (get-page's merged bundle) ----
//
// A module the platform ships (`@creatio-devkit/common`, `css!...`, a path) is not the project's code.
const isPlatformModule = (name) => /[@!/]/.test(name);

// The section a finding in a client module names.
export const moduleSection = (name) => `module ${name}`;

// The project modules a page imports, directly or through a module it imports, in import order: `read` when the
// payload carries the module's source, `unread` when it does not. Platform modules and `external` ones are not
// followed; `depsOf(name)` gives the modules a filed module imports in turn.
export function importedModulesOf(deps, modules, external, depsOf) {
  const read = [], unread = [], seen = new Set();
  const queue = [...(deps || [])];
  while (queue.length) {
    const name = queue.shift();
    if (seen.has(name) || isPlatformModule(name) || external.has(name)) continue;
    seen.add(name);
    if (typeof modules[name] === "string") { read.push(name); queue.push(...depsOf(name)); }
    else unread.push(name);
  }
  return { read, unread };
}

// get-page's `bundle.json` carries `deps`, `handlers`, `validators` and `converters` as SOURCE strings (a hand-built
// payload may carry them parsed). Each reader accepts both and returns null when the bundle did not say, so a row
// can tell "not provided" from "provided and empty".
export function bundleDeps(entry) {
  const v = entry?.deps;
  if (v == null) return null;
  if (Array.isArray(v)) return v.filter((x) => typeof x === "string");
  // The source of an array literal: its string elements. Anything else is read as text, from its first `[…]` only,
  // so a name quoted elsewhere in the payload cannot pass for an import.
  const node = parseJsExpression(v);
  if (node?.type === "ArrayExpression") return node.elements.filter(isStringLiteral).map((el) => el.value);
  const text = String(v);
  const open = text.indexOf("[");
  const close = open < 0 ? -1 : text.indexOf("]", open);
  if (close < 0) return [];
  return [...text.slice(open + 1, close).matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
}

const isStringLiteral = (n) => n?.type === "Literal" && typeof n.value === "string";

// get-page's `bundle.args`: the page's `define()` factory parameters in deps order, as source (`(contractPage)`,
// `(sdk, mbDocumentTotals)`) or an array. Source is PARSED as a parameter list, so a destructured or defaulted
// parameter (`({ sdk, http }, xPage)`, `(sdk = { a: 1, b: 2 }, xPage)`) is still one slot. A slot that names no
// plain identifier stays null, so the positions still line up with the deps. null when the bundle did not carry them
// or the source is not a parameter list.
const IDENT_RE = /^[A-Za-z_$][\w$]*$/;

const paramName = (p) => {
  if (p?.type === "Identifier") return p.name;
  return p?.type === "AssignmentPattern" && p.left?.type === "Identifier" ? p.left.name : null;
};

export function bundleArgs(entry) {
  const v = entry?.args;
  if (v == null) return null;
  if (Array.isArray(v)) return v.map((a) => (IDENT_RE.test(String(a).trim()) ? String(a).trim() : null));
  const text = String(v).trim();
  const params = text.startsWith("(") ? text : "(" + text + ")";
  const fn = parseJsExpression(`function ${params} {}`);
  return fn?.type === "FunctionExpression" ? fn.params.map(paramName) : null;
}

// A dependency a `reads/modules/<schema>.js` file can exist for: a schema name. An npm-scoped package
// (`@creatio-devkit/common`) is the platform's, never a module the build wrote.
export const MODULE_SCHEMA_NAME = /^[A-Za-z_]\w*$/;

// The local name each `define()` dependency goes by on the page: `deps[i]` -> `args[i]`, null where the page gave it
// none (or the bundle carried no `args`). Paired by POSITION: a deps slot that is no string literal keeps its place
// and is left out of the map, so it cannot shift a later dependency onto the parameter before it. null when the
// bundle carried no `deps`.
export function moduleAliases(entry) {
  const slots = depSlots(entry?.deps);
  return slots && pairSlots(slots, bundleArgs(entry) || []);
}

// `slots[i]` -> `names[i]` (null where there is no name), a null slot left out without shifting the rest.
const pairSlots = (slots, names) => new Map(slots.map((d, i) => [d, names[i] ?? null]).filter(([d]) => d != null));

// The `deps` slots in order, a slot that is no string null; null when the bundle carried no `deps` or its source is
// not an array literal (then no position can be trusted).
function depSlots(v) {
  if (v == null) return null;
  if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? x : null));
  const node = parseJsExpression(v);
  return node?.type === "ArrayExpression" ? stringSlots(node) : null;
}

// WHAT A CLIENT MODULE DEFINES AND IMPORTS. `functions`: by name, each `function name(…)`, `const name = function /
// arrow`, and `name: function / arrow` property, with its source. A name that only REFERS to a function is kept as a
// call of what it refers to, so an export reaches the function behind it: a property whose value is another name
// (`startApproval: start`, or the shorthand `{ startApproval }`), and a re-export of an import's member
// (`applyNewNoteDate: shared.applyNewNoteDate`, `const name = shared.name`, `const { name } = shared`). A re-export
// is read only where the module hands a name on (its top-level declarations, the properties of an object literal it
// declares or returns there) and never under a name the module defines a function of, so a config key or a local
// inside a function never turns a call of a real function into a call of the shared one. `imports`: each `define()`
// dependency -> the local name the module's factory gives it (null where it gives none), paired by position like a
// page's. null when the source is not a `define()` module.
const isFunctionNode = (n) => n?.type === "FunctionExpression" || n?.type === "ArrowFunctionExpression";

// `name` -> `name()`, `obj.name` -> `obj.name()`: the call a reference stands for; null for any other expression.
// Only a member of one of the module's imports (`importNames`, the factory's parameters) is a re-export: a member of
// a config object or a constant is not a function the walk should follow.
function referenceCall(n, importNames) {
  if (n?.type === "Identifier") return `${n.name}()`;
  const chain = memberChain(n);
  return chain?.keys.length === 1 && importNames.has(chain.root) ? `${chain.root}.${chain.keys[0]}()` : null;
}

// `const { a, b: c } = shared` -> [["a", "shared.a()"], ["c", "shared.b()"]]: each name the pattern takes off an import.
function destructuredReferences(decl, importNames) {
  if (decl.id?.type !== "ObjectPattern" || !importNames.has(decl.init?.name)) return [];
  return decl.id.properties.filter((p) => p.type === "Property" && !p.computed && p.value?.type === "Identifier")
    .map((p) => [p.value.name, `${decl.init.name}.${staticPropKey(p)}()`]);
}

// `{ a: shared.a, b: start }` -> [["a", "shared.a()"]]: each property that hands an import's member on.
function objectReexports(obj, importNames) {
  if (obj?.type !== "ObjectExpression") return [];
  return obj.properties.filter((p) => p.type === "Property" && !p.computed && p.value?.type === "MemberExpression")
    .map((p) => [staticPropKey(p), referenceCall(p.value, importNames)]);
}

// Every re-export the factory's own statements make: a top-level `const` (a member, a destructure, or an object
// literal's properties) and the object literal it returns. Nothing nested inside a function is read.
function topLevelReexports(factory, importNames) {
  const body = factory.body;
  if (body?.type === "ObjectExpression") return objectReexports(body, importNames);
  return (body?.body || []).flatMap((st) => {
    if (st.type === "ReturnStatement") return objectReexports(st.argument, importNames);
    if (st.type !== "VariableDeclaration") return [];
    return st.declarations.flatMap((d) => [...destructuredReferences(d, importNames), ...objectReexports(d.init, importNames),
      ...(d.id?.type === "Identifier" && d.init?.type === "MemberExpression" ? [[d.id.name, referenceCall(d.init, importNames)]] : [])]);
  });
}

export function moduleShape(src) {
  const text = String(src ?? "");
  const mod = parseDefineModule(text);
  if (mod.error) return null;
  const params = mod.factory.params.map(paramName);
  const imports = pairSlots(mod.depSlots, params);
  const importNames = new Set(params.filter(Boolean));
  const fns = new Map();
  const defined = new Set();
  const add = (name, body) => { if (name && body) fns.set(name, [...(fns.get(name) || []), body]); };
  const addFunction = (name, node) => {
    if (!name) return;
    defined.add(name);
    add(name, text.slice(node.start, node.end));
  };
  walkAstBounded(mod.factory, (n) => {
    if (n.type === "FunctionDeclaration") addFunction(n.id?.name, n);
    else if (n.type === "VariableDeclarator" && n.id?.type === "Identifier" && isFunctionNode(n.init)) addFunction(n.id.name, n.init);
    else if (n.type === "Property" && !n.computed && isFunctionNode(n.value)) addFunction(staticPropKey(n), n.value);
    else if (n.type === "Property" && !n.computed && n.value?.type === "Identifier") add(staticPropKey(n), `${n.value.name}()`);
  });
  for (const [name, call] of topLevelReexports(mod.factory, importNames)) if (!defined.has(name)) add(name, call);
  return { functions: fns, imports };
}

// The request a parsed handler entry answers (`{ request: "<name>", handler: … }`), or null.
function entryRequest(el) {
  if (el?.type !== "ObjectExpression") return null;
  const req = el.properties.find((p) => p.type === "Property" && staticPropKey(p) === "request")?.value;
  return isStringLiteral(req) ? req.value : null;
}

// Each request the page's handlers answer -> the source of every top-level entry that answers it, in order. null
// when the handlers are not source that parses as an array: a text over-read here would credit a request some other
// handler sends.
export function handlerEntriesByRequest(src) {
  if (typeof src !== "string") return null;
  const node = parseJsExpression(src);
  if (node?.type !== "ArrayExpression") return null;
  const out = new Map();
  for (const el of node.elements) {
    const request = entryRequest(el);
    // `parseJsExpression` reads the text wrapped in `(`, so every node offset is one past the source's own.
    if (request != null) out.set(request, [...(out.get(request) || []), src.slice(el.start - 1, el.end - 1)]);
  }
  return out;
}

// The custom names a built page DECLARES, per kind: the request of each handler entry, validator and converter
// registrations. A request a handler body only dispatches (`next?.handle({ request: "pkg.X" })`) or a button only
// fires belongs to whoever declares its handler, so it is not read. The whole result is null when the bundle carries
// none of the three ("not provided"). When it carries at least one, a missing one is EMPTY: get-page leaves an empty
// `validators` / `converters` out, and a page that has none must still be able to close its namespace row.
// `handlersSrc` is verifyCtx's own normalization of `entry.handlers` (source text either way).
export function bundleCustomNames(entry, handlersSrc) {
  if (!entry || (handlersSrc == null && entry.validators == null && entry.converters == null)) return null;
  const handlers = Array.isArray(entry.handlers) ? entry.handlers : handlersSrc;
  return {
    request: new Set(handlers == null ? [] : handlerRequests(handlers)),
    validator: new Set(registeredNames(entry.validators)),
    converter: new Set(registeredNames(entry.converters)),
  };
}

// The `request` of each top-level entry of a handlers array — parsed, or its source. Source that does not parse
// is read as text, every `request:` in it: over-reading only asks for a decision, under-reading hides a name.
function handlerRequests(v) {
  if (Array.isArray(v)) return v.map((h) => (isObj(h) && typeof h.request === "string" ? h.request : null)).filter(Boolean);
  const node = parseJsExpression(v);
  if (node?.type !== "ArrayExpression") return [...String(v).matchAll(/"?\brequest"?\s*:\s*["']([^"']+)["']/g)].map((m) => m[1]);
  return node.elements.map(entryRequest).filter((r) => r != null);
}

// The keys of a validators/converters registration object: `{ "ab.Positive": { … } }`, a name of any number of
// segments (`ab.Order.Approve`). Source that does not parse is read as text, every quoted dotted key in it.
function registeredNames(v) {
  if (v == null) return [];
  if (isObj(v)) return Object.keys(v);
  const node = parseJsExpression(v);
  if (node?.type === "ObjectExpression") {
    return node.properties.filter((p) => p.type === "Property").map(staticPropKey).filter((k) => typeof k === "string");
  }
  return [...String(v).matchAll(/["']([A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z_$][\w$]*)+)["']\s*:/g)].map((m) => m[1]);
}

// What a page's model says about its data: the primary data source it names, and every data source as `[name, object]`,
// the object null for one no list of the page shows. `modelConfig` and `viewModelConfig` are merged objects, their
// source, or the operations of a page body's diff; of a diff only what it merges or inserts is read.
export function pageDataOf(entry) {
  const { primaryDataSourceName, dataSources } = modelObject(entry?.modelConfig);
  const lists = new Set(Object.values(modelObject(entry?.viewModelConfig).attributes || {}).filter((a) => a?.isCollection).map((a) => a.modelConfig?.path));
  return { primaryName: typeof primaryDataSourceName === "string" ? primaryDataSourceName : null,
    dataSources: Object.entries(dataSources || {}).map(([name, ds]) => [name, (lists.has(name) && ds?.config?.entitySchemaName) || null]) };
}

function modelObject(model) {
  const value = typeof model === "string" ? plainValue(parseJsExpression(model)) : model;
  if (!Array.isArray(value)) return isObj(value) ? value : {};
  const merged = Object.create(null);
  for (const op of value) if (isObj(op?.values) && op.operation !== "remove") mergeAt(merged, Array.isArray(op.path) ? op.path : [], op.values);
  return merged;
}

// Merges an object into the one at a path of `target`. The objects it makes have no prototype: the keys are the page's.
function mergeAt(target, path, values) {
  const at = path.reduce((node, key) => (node[key] = isObj(node[key]) ? node[key] : Object.create(null)), target);
  for (const [key, value] of Object.entries(values)) {
    if (isObj(value)) mergeAt(at, [key], value);
    else at[key] = value;
  }
}

const MAX_MODEL_DEPTH = 40;

// The plain value a literal writes. What is no literal is undefined.
function plainValue(node, depth = 0) {
  if (!node || depth > MAX_MODEL_DEPTH) return undefined;
  if (node.type === "Literal") return node.value;
  if (node.type === "ArrayExpression") return node.elements.map((e) => plainValue(e, depth + 1));
  if (node.type !== "ObjectExpression") return undefined;
  return Object.fromEntries(node.properties.filter((p) => staticPropKey(p) !== null).map((p) => [staticPropKey(p), plainValue(p.value, depth + 1)]));
}

// The names outside the confirmed namespace, `[{ kind, name }]`. `prefixes` is `prefixesOf(conventions)`. The
// namespace is the text before the FIRST dot (`ab.Order.Approve` is in `ab`), compared without case; a name with no
// namespace at all is outside it. `crt.` is the platform's and always allowed. A kind not provided is skipped.
export function foreignNames(names, prefixes) {
  const out = [];
  for (const kind of NAME_KINDS) {
    for (const name of names[kind] || []) {
      const dot = name.indexOf(".");
      const ns = dot > 0 ? name.slice(0, dot).toLowerCase() : "";
      if (ns === PLATFORM_NAMESPACE || (ns && ns === String(prefixes[kind] ?? "").toLowerCase())) continue;
      out.push({ kind, name });
    }
  }
  return out;
}
