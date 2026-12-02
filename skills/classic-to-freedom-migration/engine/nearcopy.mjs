// Near-copies between client modules: code that is the same code once the values it works on are set aside.
//
// An exact copy (the same text with other names) is found by the helper shape in quality.mjs. A near-copy is the
// same function, or the same run of statements, with a different value somewhere: a path made a parameter
// (`selectQuery(body)` and `sendDataServiceQuery(path, body)`), another entity in `Model.create`, another column in an
// `update`. Those belong in one function that takes the value as a parameter, kept in the shared module.
//
// The value shape keeps what the code DOES and drops what it works ON:
// - a parameter list is dropped, and a value read - a literal, a variable, a parameter, `a.b.c`, `x[k]`, `await v` -
//   becomes one token: `dataServiceUrl(SELECT_QUERY_PATH)` and `dataServiceUrl(relativePath)` are one call;
// - a call keeps the method it calls without the variable it is called on (`contractAmount.showMessage` and
//   `showMessage` are one call; `sdk.HandlerChainService.instance.process` keeps `HandlerChainService.instance.process`);
// - an object key that names a column or an attribute (PascalCase: `MbIsActive`, `PDS_MbDate`) is a value too; a
//   camelCase key is the API's (`type`, `schemaName`, `modelInitConfigs`) and is kept, and so is the literal a `type`
//   key holds: a `crt.OpenPageRequest` and a `crt.LoadDataRequest` are different requests whatever their keys;
// - a test of whether a value is set is that value, however it is written: `Boolean(x)`, `!!x`, `x || 0`, `x ?? 0`
//   and `x > 0` are all `x`. `x !== 0` and `x != 0` are not: they are true for an unset value (`undefined`, `null`,
//   `""`), where the others are false, so code using them behaves differently and is not the same code.
// Nothing is evaluated; the walk is bounded by depth like the other AST walks.
import { childNodesOf, staticPropKey, isFunction, lineOf, endLineOf } from "./engine.mjs";

// A run of statements this large is code worth one function. Smaller runs (a guard, one plain call) repeat in any
// two modules by nature.
const MIN_NEAR_COPY_NODES = 18;
// A whole function is compared from a smaller size: one that is all of another function, with other values, is the
// same function even when it is a short one (an open-page request, a button's availability).
const MIN_WHOLE_FUNCTION_NODES = 12;
// The longest run of statements compared, counted in statements.
const MAX_WINDOW_STATEMENTS = 12;
const MAX_DEPTH = 1000;

// A read of a value: nothing in it is called, so swapping it for another value keeps what the code does.
function isValueRead(n, depth = 0) {
  if (!n || depth > MAX_DEPTH) return false;
  switch (n.type) {
    case "Identifier": case "Literal": case "ThisExpression": return true;
    case "TemplateLiteral": return n.expressions.every((e) => isValueRead(e, depth + 1));
    case "MemberExpression": return isValueRead(n.object, depth + 1) && (!n.computed || isValueRead(n.property, depth + 1));
    case "ChainExpression": case "AwaitExpression": return isValueRead(n.expression ?? n.argument, depth + 1);
    default: return false;
  }
}

// `a.b.c` as the names after its root (`b.c`) and the root node; a bare identifier is its own name.
function calleeKey(callee) {
  const names = [];
  let n = callee?.type === "ChainExpression" ? callee.expression : callee;
  while (n?.type === "MemberExpression" && !n.computed && n.property.type === "Identifier") { names.unshift(n.property.name); n = n.object; }
  if (n?.type === "Identifier" || n?.type === "ThisExpression") return { key: names.length ? names.join(".") : (n.name ?? "this"), base: null };
  return { key: names.join("."), base: n };
}

// The token of an object key: a column or attribute name (PascalCase) is a value; an API key is kept, and a `type`
// key keeps the request it names.
function keyToken(p) {
  const name = staticPropKey(p);
  if (name == null) return "";
  if (/^[A-Z]/.test(name)) return "K";
  return name === "type" && p.value?.type === "Literal" ? `type=${p.value.value}` : name;
}

const isZero = (n) => n?.type === "Literal" && n.value === 0;
const isPrimitiveLiteral = (n) => n?.type === "Literal" && n.value !== null && typeof n.value !== "object";

// The value a test of whether it is set reads (`Boolean(x)`, `!!x`, `x || 0`, `x ?? 0`, `x > 0`), else null.
function truthTestOf(n) {
  switch (n.type) {
    case "CallExpression":
      return n.callee.type === "Identifier" && n.callee.name === "Boolean" && n.arguments.length === 1 ? n.arguments[0] : null;
    case "UnaryExpression": return n.operator === "!" && n.argument.type === "UnaryExpression" && n.argument.operator === "!" ? n.argument.argument : null;
    case "LogicalExpression": return n.operator !== "&&" && isZero(n.right) ? n.left : null;
    case "BinaryExpression": return n.operator === ">" && isZero(n.right) ? n.left : null;
    default: return null;
  }
}

// The tag of a node that is not a value read, and the children its shape goes on with.
function tagOf(n) {
  switch (n.type) {
    case "CallExpression": case "NewExpression": {
      const { key, base } = calleeKey(n.callee);
      return [`${n.type === "NewExpression" ? "new" : "call"} ${key}`, base ? [base, ...n.arguments] : n.arguments];
    }
    case "Property": {
      const value = n.shorthand ? { type: "Identifier" } : n.value;
      return ["key " + keyToken(n), n.computed ? [n.key, value] : [value]];
    }
    case "VariableDeclarator": return ["decl B", [n.init]];
    case "FunctionDeclaration": case "FunctionExpression": case "ArrowFunctionExpression": return [n.async ? "fn async" : "fn", [n.body]];
    case "CatchClause": return ["catch", [n.body]];
    default:
      return [n.type + (typeof n.operator === "string" ? " " + n.operator : "") + (n.type === "VariableDeclaration" ? " " + n.kind : ""),
        childNodesOf(n)];
  }
}

// The value shape of one node, as tokens pushed on `out`; returns the number of nodes it counted.
function valueShape(n, out, depth = 0) {
  if (!n) { out.push("_"); return 0; }
  if (depth > MAX_DEPTH) { out.push("?"); return 1; }
  const tested = truthTestOf(n);
  if (tested) return valueShape(tested, out, depth + 1);
  if (isValueRead(n)) { out.push("V"); return 1; }
  const [tag, children] = tagOf(n);
  out.push("(" + tag);
  let count = 1;
  for (const c of children) count += valueShape(c, out, depth + 1);
  out.push(")");
  return count;
}

// The statement lists of one module worth comparing: the body of each function (an expression body is one
// statement) and every block inside it, each with the function it belongs to (`owner`, its node; `fnName`, its
// name). The module's own top level is a list of declarations, not code that runs, so it is not one of them; the
// functions declared there are.
function statementLists(factoryBody) {
  const lists = [];
  const visit = (node, fnName, owner, depth) => {
    if (!node || depth > MAX_DEPTH) return;
    if (isFunction(node)) {
      const name = node.id?.name ?? fnName;
      const statements = node.body.type === "BlockStatement" ? node.body.body : [node.body];
      lists.push({ fn: node, owner: node, fnName: name, statements });
      for (const child of statements) visit(child, name, node, depth + 1);
      return;
    }
    if (node.type === "BlockStatement") lists.push({ fn: null, owner, fnName, statements: node.body });
    for (const child of childNodesOf(node)) visit(child, nameOfFunctionAt(node) ?? fnName, owner, depth + 1);
  };
  for (const st of factoryBody.body) visit(st, null, null, 1);
  return lists;
}

// The name a declaration gives the function it holds: `function f`, `const f = () => {}`, `{ f() {} }`.
function nameOfFunctionAt(node) {
  if (node?.type === "FunctionDeclaration") return node.id?.name ?? null;
  if (node?.type === "VariableDeclaration") {
    const d = node.declarations.find((x) => x.id?.type === "Identifier" && isFunction(x.init));
    return d ? d.id.name : null;
  }
  if (node?.type === "VariableDeclarator" && node.id?.type === "Identifier" && isFunction(node.init)) return node.id.name;
  if (node?.type === "Property" && isFunction(node.value)) return staticPropKey(node);
  return null;
}

// Every run of statements of at least MIN_NEAR_COPY_NODES (a whole function: MIN_WHOLE_FUNCTION_NODES), keyed by
// the ids of its statements' value shapes (one id per distinct shape, shared by all modules through `ids`).
function windowsOf(m, ids) {
  const idOf = (shape) => {
    if (!ids.has(shape)) ids.set(shape, ids.size);
    return ids.get(shape);
  };
  const out = [];
  for (const list of statementLists(m.factory.body)) {
    const shaped = list.statements.map((st) => {
      const tokens = [];
      const count = valueShape(st, tokens);
      return { st, count, id: idOf(tokens.join(" ")) };
    });
    for (let i = 0; i < shaped.length; i++) out.push(...windowsFrom(m, list, shaped, i));
  }
  return out;
}

// The runs of one statement list that start at statement `i` and are large enough to compare.
function windowsFrom(m, list, shaped, i) {
  const out = [];
  let count = 0;
  const key = [];
  for (let j = i; j < shaped.length && j - i < MAX_WINDOW_STATEMENTS; j++) {
    count += shaped[j].count;
    key.push(shaped[j].id);
    const whole = !!list.fn && i === 0 && j === shaped.length - 1;
    if (count < (whole ? MIN_WHOLE_FUNCTION_NODES : MIN_NEAR_COPY_NODES)) continue;
    out.push({ module: m.name, fnName: list.fnName, fn: list.fn, owner: list.owner, whole,
      from: lineOf(shaped[i].st), to: endLineOf(shaped[j].st), count, key: key.join() });
  }
  return out;
}

// Every pair of runs with one value shape in two different modules, largest first: `{ copy, original }`, the
// original being the first run of that shape.
function matchesOf(modules) {
  const ids = new Map();
  const byKey = new Map();
  for (const m of modules) {
    for (const w of windowsOf(m, ids)) {
      if (!byKey.has(w.key)) byKey.set(w.key, []);
      byKey.get(w.key).push(w);
    }
  }
  const matches = [];
  for (const [original, ...rest] of byKey.values()) {
    for (const w of rest) if (w.module !== original.module) matches.push({ copy: w, original });
  }
  return matches.sort((a, b) => b.copy.count - a.copy.count || a.copy.from - b.copy.from);
}

const within = (inner, outer) => inner.from >= outer.from && inner.to <= outer.to;
const coveredBy = (match, r) => r.copy.module === match.copy.module && r.original.module === match.original.module
  && within(match.copy, r.copy) && within(match.original, r.original);

// The near-copies between modules, largest first: `{ copy, original }`, each a run of statements with its module,
// function and lines. A smaller run inside a reported one is not reported again, and a function whose exact copy
// `isExactCopy(fnA, fnB)` already reports is left to that check.
export function nearCopies(modules, isExactCopy) {
  const reported = [];
  for (const match of matchesOf(modules)) {
    const { copy, original } = match;
    if (copy.whole && original.whole && isExactCopy(copy.fn, original.fn)) continue;
    if (!reported.some((r) => coveredBy(match, r))) reported.push(match);
  }
  return reported;
}

// The literal values of a list: `["A", "B"]` or `new Set(["A", "B"])`, two literals or more; else null.
function literalListOf(init) {
  const array = init?.type === "NewExpression" && init.callee.type === "Identifier" && init.callee.name === "Set" ? init.arguments[0] : init;
  if (array?.type !== "ArrayExpression" || array.elements.length < 2) return null;
  if (!array.elements.every(isPrimitiveLiteral)) return null;
  const raw = "[" + array.elements.map((e) => e.raw).join(", ") + "]";
  return { values: array.elements.map((e) => e.value), raw: array === init ? raw : `new Set(${raw})` };
}

// One module-level constant per name: `const NAME = <literal>` at the top of the module factory, or a list of
// literals (`list`: its values).
export function literalConstantsOf(factoryBody) {
  const out = [];
  for (const st of factoryBody.body) {
    if (st.type !== "VariableDeclaration" || st.kind !== "const") continue;
    for (const d of st.declarations) {
      if (d.id?.type !== "Identifier") continue;
      const list = literalListOf(d.init);
      if (list) out.push({ name: d.id.name, raw: list.raw, list: list.values, line: lineOf(d) });
      else if (isPrimitiveLiteral(d.init)) {
        out.push({ name: d.id.name, raw: d.init.raw, value: d.init.value, line: lineOf(d) });
      }
    }
  }
  return out;
}

// ---- a function that does what a shared export does, and one block written out several times in one module ----
//
// A near-copy keeps the shape of the code it copies. Code written again from the idea of a helper does not: the
// fail-closed read of a right is a try/catch that logs, flags the failure, sets the flags and tells the user, whether
// it calls the shared `applyFlagsFailClosed` pattern with the read as a parameter or writes the read out in place.
// Such code is compared by its STEPS: what it does in order — each call by its method name, each `new`, each API
// object key and each branch, return or loop — with values, variable names and the variables a call is made on left
// out, and a step that repeats the one before it (a second filter condition) counted once.

// A shared export's steps are worth calling instead of re-writing from this many on (calls of its own parameters
// included), of which this many are its own: a call of a parameter stands for any one step of the copy.
const MIN_EXPORT_STEPS = 8;
const MIN_EXPORT_OWN_STEPS = 6;
// An export says what it does through its domain steps, the calls and `new`s that are not common vocabulary
// (GENERIC_STEPS). It is compared from this many on; a copy makes this share of them in their order and dispatches
// the same request types. A wrapper that sends another request, or the same control flow around other calls, does
// other work.
const MIN_EXPORT_DOMAIN_STEPS = 2;
const MIN_EXPORT_DOMAIN_MATCH = 0.5;
// A function re-implements an export when its steps hold this share of the export's steps, in their order.
const MIN_EXPORT_COVERAGE = 0.85;
// A function more than this many times the export's size does more than the export; it is not compared.
const MAX_EXPORT_SIZE_RATIO = 1.5;
// A block is worth one helper from this many distinct steps on, of which this many say what the block does: a call,
// a `new` or an API key that is not common vocabulary (GENERIC_STEPS). Two functions that share only a try/catch,
// a log line, array helpers and a return share no block.
const MIN_BLOCK_STEPS = 9;
const MIN_BLOCK_OWN_STEPS = 5;
// Every member makes the block's calls and branches (its steps without object keys: the order of an object's keys
// changes nothing) in this share in the block's order: the same calls in another order are other code.
const MIN_BLOCK_ORDER = 0.8;
// A function more than this many times the size of the other does more than the same block; it is not compared.
const MAX_SIZE_RATIO = 2.5;
const WILDCARD = "*";
const STEP_NODES = new Set(["TryStatement", "CatchClause", "IfStatement", "ReturnStatement", "ThrowStatement",
  "ForStatement", "ForOfStatement", "ForInStatement", "WhileStatement", "DoWhileStatement", "ConditionalExpression"]);
// Steps any function may hold whatever it does: control flow, logging, language and array helpers, the request's
// own `$context` and `scopes`, passing it on with `next?.handle`.
const GENERIC_STEPS = new Set([...STEP_NODES,
  ...["error", "log", "warn", "info", "debug", "push", "pop", "shift", "unshift", "includes", "indexOf", "map", "filter",
    "forEach", "find", "findIndex", "some", "every", "reduce", "join", "split", "slice", "concat", "keys", "values",
    "entries", "assign", "isArray", "Number", "String", "Boolean", "parseInt", "parseFloat", "toString", "trim",
    "stringify", "parse", "then", "resolve", "all", "handle"].map((n) => "call " + n),
  ...["Date", "Map", "Set", "Error", "Promise"].map((n) => "new " + n), "key $context", "key scopes"]);

// The steps of a function, in order. `wildcard(callee)` marks a call that stands for any one step.
export function stepsOf(fn, { wildcard = () => false } = {}) {
  const out = [];
  const push = (t) => { if (out.at(-1) !== t) out.push(t); };
  const visit = (n, depth) => {
    if (!n || depth > MAX_DEPTH) return;
    if (n.type === "CallExpression" && wildcard(n.callee)) push(WILDCARD);
    else if (n.type === "CallExpression" || n.type === "NewExpression") {
      const name = calleeKey(n.callee).key.split(".").pop() || "?";
      push((n.type === "NewExpression" ? "new " : "call ") + name);
    } else if (n.type === "Property") {
      const k = keyToken(n);
      if (k && k !== "K") push("key " + k);
    } else if (STEP_NODES.has(n.type)) push(n.type);
    for (const c of childNodesOf(n)) visit(c, depth + 1);
  };
  visit(fn.body, 0);
  return out;
}

// Steps without object keys (an export and its copy written again pass their options differently), a step that now
// repeats the one before it counted once.
function withoutKeys(steps) {
  const out = [];
  for (const t of steps) if (!t.startsWith("key ") && out.at(-1) !== t) out.push(t);
  return out;
}

// One walk per function: its steps, its steps without keys, the set of each, and its domain steps in order.
const STEPS_CACHE = new WeakMap();
function stepFacts(fn) {
  if (!STEPS_CACHE.has(fn)) {
    const steps = stepsOf(fn);
    const plain = withoutKeys(steps);
    const domain = plain.filter((t) => !GENERIC_STEPS.has(t));
    STEPS_CACHE.set(fn, { steps, set: new Set(steps), plain, plainSet: new Set(plain), domain });
  }
  return STEPS_CACHE.get(fn);
}

// How many steps of `pattern` appear in `steps` in the same order; a wildcard in the pattern matches any one step.
export function stepsInOrder(pattern, steps) {
  let prev = new Array(steps.length + 1).fill(0);
  let cur = new Array(steps.length + 1).fill(0);
  for (let i = 1; i <= pattern.length; i++) {
    for (let j = 1; j <= steps.length; j++) {
      cur[j] = pattern[i - 1] === WILDCARD || pattern[i - 1] === steps[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[steps.length];
}

// The names a binding pattern binds: `a`, `{ a, b: c }`, `[a, ...b]`, `a = 1`.
export function bindingNames(pattern, out = new Set()) {
  if (!pattern) return out;
  if (pattern.type === "Identifier") out.add(pattern.name);
  else if (pattern.type === "ObjectPattern") pattern.properties.forEach((p) => bindingNames(p.type === "RestElement" ? p.argument : p.value, out));
  else if (pattern.type === "ArrayPattern") pattern.elements.forEach((e) => bindingNames(e, out));
  else if (pattern.type === "RestElement") bindingNames(pattern.argument, out);
  else if (pattern.type === "AssignmentPattern") bindingNames(pattern.left, out);
  return out;
}

// The pattern of an export: its steps without object keys, each call of one of its own parameters a wildcard; its
// domain steps (the own steps that are not common vocabulary, in order); and the request types it dispatches. Null
// when it is too small to be worth reusing, or says too little of its own to tell it from other code of its shape.
function exportPattern(fn) {
  const params = new Set(fn.params.flatMap((p) => [...bindingNames(p)]));
  const steps = stepsOf(fn, { wildcard: (callee) => callee.type === "Identifier" && params.has(callee.name) });
  const pattern = withoutKeys(steps);
  const own = pattern.filter((t) => t !== WILDCARD);
  const domain = own.filter((t) => !GENERIC_STEPS.has(t));
  const big = pattern.length >= MIN_EXPORT_STEPS && own.length >= MIN_EXPORT_OWN_STEPS && domain.length >= MIN_EXPORT_DOMAIN_STEPS;
  return big ? { pattern, own, domain, types: requestTypes(steps) } : null;
}

// The request types a function's steps dispatch, as one sorted text: `type=crt.SaveRecordRequest|...`.
const requestTypes = (steps) => [...new Set(steps.filter((t) => t.startsWith("key type=")))].sort((a, b) => a.localeCompare(b)).join("|");

// Whether a function's steps can cover the share of the export's pattern a copy needs: its size, and how many of the
// export's own steps it has at all, bound how many the ordered match can find.
function mayCover(f, ex) {
  const { plain, plainSet } = f;
  if (requestTypes(f.steps) !== ex.types) return false;
  const size = ex.pattern.length;
  if (plain.length > MAX_EXPORT_SIZE_RATIO * size || plain.length < MIN_EXPORT_COVERAGE * size) return false;
  const missing = ex.own.filter((t) => !plainSet.has(t)).length;
  return missing <= (1 - MIN_EXPORT_COVERAGE) * size;
}

// Functions of a module that is not shared that do what an export of a shared module does: `{ copy, original,
// coverage }`, the copy `{ module, fnName, line }` and the original `{ module, name, line }`, one per copy (the export
// it covers most). `modules` are `{ name, functions: [{ name, fn, line, nested }], exports: [{ name, fn, line }] }`;
// `isShared(name)` says which modules hold the exports to compare against, `skip(fn)` which function nodes a
// copy check already reported. A function that calls the export uses it, so it is no copy. A function nested in another is
// compared as part of the function it is in, never on its own, so one copy is one finding. Two shared modules are
// not compared with each other: neither is the one to call.
export function reimplementedExports(modules, isShared, skip = () => false) {
  const patterns = modules.filter((m) => isShared(m.name)).flatMap((m) => m.exports.filter((ex) => ex.fn)
    .map((ex) => ({ module: m.name, name: ex.name, line: lineOf(ex.fn), ...exportPattern(ex.fn) }))
    .filter((ex) => ex.pattern));
  const out = [];
  for (const m of modules.filter((x) => !isShared(x.name))) {
    for (const f of m.functions.filter((x) => !x.nested && !skip(x.fn))) {
      const best = bestExportFor(stepFacts(f.fn), patterns);
      if (best) {
        out.push({ copy: { module: m.name, fnName: f.name, line: f.line },
          original: { module: best.ex.module, name: best.ex.name, line: best.ex.line }, coverage: best.coverage });
      }
    }
  }
  return out;
}

// The export pattern a function's steps cover most, at MIN_EXPORT_COVERAGE or more: `{ ex, coverage }`, else null.
function bestExportFor(facts, patterns) {
  let best = null;
  for (const ex of patterns) {
    if (facts.plainSet.has("call " + ex.name) || !mayCover(facts, ex)) continue;
    if (stepsInOrder(ex.domain, facts.domain) < MIN_EXPORT_DOMAIN_MATCH * ex.domain.length) continue;
    const coverage = stepsInOrder(ex.pattern, facts.plain) / ex.pattern.length;
    if (coverage >= MIN_EXPORT_COVERAGE && (!best || coverage > best.coverage)) best = { ex, coverage };
  }
  return best;
}

const inside = (inner, outer) => inner.start >= outer.start && inner.end <= outer.end;

// Groups of two or more functions of one module that each hold the same block. A group is built around its smallest
// function, the block: every other member holds every distinct step of it (at least MIN_BLOCK_STEPS, MIN_BLOCK_OWN_STEPS
// of them its own) and its steps in their order at MIN_BLOCK_ORDER (a filter built before or after the model is
// created is still one block), so all members share that one block, never only a chain of pairs. A function that
// repeats two blocks is a member of both groups. A function nested in another, or one that calls the other, is not a
// repeat of it. Each group is its members `{ fnName, line }` in line order; the groups in the order of their first
// member.
export function repeatedBlocks(functions) {
  const ownSteps = (set) => [...set].filter((t) => !GENERIC_STEPS.has(t)).length;
  const items = functions.map((f) => ({ f, ...stepFacts(f.fn) }))
    .filter((x) => x.set.size >= MIN_BLOCK_STEPS && ownSteps(x.set) >= MIN_BLOCK_OWN_STEPS)
    .sort((a, b) => a.set.size - b.set.size || a.f.line - b.f.line);
  const groups = [];
  for (const item of items) {
    const joined = groups.filter((g) => sameBlock(g[0], item));
    for (const g of joined) g.push(item);
    if (!joined.length) groups.push([item]);
  }
  return groups.filter((g) => g.length > 1)
    .map((g) => g.map((x) => ({ fnName: x.f.name, line: x.f.line })).sort((a, b) => a.line - b.line))
    .sort((a, b) => a[0].line - b[0].line);
}

function sameBlock(a, b) {
  const [small, large] = a.set.size <= b.set.size ? [a, b] : [b, a];
  if (large.set.size > MAX_SIZE_RATIO * small.set.size) return false;
  if (![...small.set].every((t) => large.set.has(t))) return false;
  if (stepsInOrder(small.plain, large.plain) < MIN_BLOCK_ORDER * small.plain.length) return false;
  if (inside(small.f.fn, large.f.fn) || inside(large.f.fn, small.f.fn)) return false;
  return !large.set.has("call " + small.f.name) && !small.set.has("call " + large.f.name);
}
