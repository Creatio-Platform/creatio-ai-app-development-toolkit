// What the built page runs before it sends a request: one path per way a handler reaches the request, through the
// page's own functions and the client modules it calls.
//
// Only code that runs on every such path before the request counts: an earlier statement does; the body of an `if`, of a
// loop or of a `catch`, an operand a short circuit may skip and a function nobody calls do not. A path the walk cannot
// follow has no facts, so what it should prove stays open. A read of the syntax tree: nothing is evaluated.

import { childNodesOf, isFnNode, isFunction, parseDefineModule, parseJsExpression, staticPropKey } from "../../_page-quality/engine/ast.mjs";
import { moduleShape } from "../../_page-quality/engine/bundle.mjs";

const MAX_STEPS = 50000;
const MAX_PATHS = 200;
const MAX_DEPTH = 24;

const unchained = (n) => (n?.type === "ChainExpression" ? n.expression : n);
const isCall = (n) => n.type === "CallExpression" || n.type === "NewExpression";
// The name a member expression reads (`a.b`, `a["b"]`); null for a name only the runtime knows.
function memberKey(node) {
  if (node?.type !== "MemberExpression") return null;
  if (!node.computed) return node.property.name;
  return typeof node.property.value === "string" ? node.property.value : null;
}
const lastName = (n) => { const node = unchained(n); return node?.type === "Identifier" ? node.name : memberKey(node); };
function stringOf(node) {
  if (node.type === "Literal") return typeof node.value === "string" ? node.value : null;
  return node.type === "TemplateLiteral" && !node.expressions.length ? node.quasis[0].value.cooked : null;
}
const addTo = (map, key, value) => map.set(key, [...(map.get(key) || []), value]);

// ---- scopes: what a name means in the page's handlers or in one client module -----------------------------------
// `{ imports: local name → module, constants: name → { node, key? }, functions: name → sources, exported }`

const PAGE_SCOPE_EMPTY = { constants: new Map(), functions: new Map(), exported: null };
function pageScopeOf(ctx) {
  const imports = new Map([...(ctx.aliases || [])].flatMap(([module, alias]) => [alias, module].filter(Boolean).map((name) => [name, module])));
  return { ...PAGE_SCOPE_EMPTY, imports };
}
// `const X = …` and `const { a, b: c } = Y` outside the functions of a module.
function constantsOf(statements) {
  const out = new Map();
  for (const { id, init } of statements.filter((s) => s.type === "VariableDeclaration").flatMap((s) => s.declarations)) {
    if (id.type === "Identifier" && init) out.set(id.name, { node: init });
    if (id.type === "ObjectPattern") for (const { key, name } of pickedNames(id)) out.set(name, { node: init, key });
  }
  return out;
}
const pickedNames = (pattern) => pattern.properties.filter((p) => p.type === "Property" && p.value.type === "Identifier")
  .map((p) => ({ key: staticPropKey(p), name: p.value.name }));
function moduleScopeOf(ctx, module) {
  ctx._moduleScopes ??= new Map();
  if (!ctx._moduleScopes.has(module)) ctx._moduleScopes.set(module, readModule(ctx.modules.get(module)));
  return ctx._moduleScopes.get(module);
}
function readModule(source) {
  const shape = source === undefined ? null : moduleShape(source);
  if (!shape) return null;
  const { factory, returned } = parseDefineModule(source);
  const imports = new Map([...shape.imports].flatMap(([module, alias]) => [alias, module].filter(Boolean).map((name) => [name, module])));
  return { imports, constants: constantsOf(factory.body.body || []), functions: shape.functions, exported: returned };
}

// ---- constants --------------------------------------------------------------------------------------------------

function thawed(n) {
  const node = unchained(n);
  return node?.type === "CallExpression" && memberKey(node.callee) === "freeze" && node.arguments.length === 1 ? node.arguments[0] : node;
}
const VALUES = new Set(["Literal", "TemplateLiteral", "ArrayExpression", "ObjectExpression"]);
// The declared value an expression stands for, with the scope it was declared in: `{ node, scope }`, `{ module }` for an
// import, null for a value only the runtime knows.
function declaredValue(expression, scope, ctx, depth = 0) {
  const node = thawed(expression);
  if (!node || !scope || depth > MAX_DEPTH) return null;
  if (VALUES.has(node.type)) return { node, scope };
  if (node.type === "MemberExpression") return memberValue(declaredValue(node.object, scope, ctx, depth + 1), memberKey(node), ctx, depth);
  if (node.type !== "Identifier") return null;
  if (scope.imports.has(node.name)) return { module: scope.imports.get(node.name) };
  const constant = scope.constants.get(node.name);
  if (!constant) return null;
  const value = declaredValue(constant.node, scope, ctx, depth + 1);
  return constant.key === undefined ? value : memberValue(value, constant.key, ctx, depth);
}
function memberValue(owner, key, ctx, depth) {
  if (!owner || key === null) return null;
  if (owner.module) {
    const scope = moduleScopeOf(ctx, owner.module);
    const exported = scope && declaredValue(scope.exported, scope, ctx, depth + 1);
    return exported?.node ? memberValue(exported, key, ctx, depth + 1) : null;
  }
  if (owner.node.type !== "ObjectExpression") return null;
  const property = owner.node.properties.findLast((p) => p.type === "Property" && staticPropKey(p) === key);
  return property ? declaredValue(property.value, owner.scope, ctx, depth + 1) : null;
}
// Every string a declared value holds.
function stringsIn(value, ctx, depth = 0) {
  if (!value?.node || depth > MAX_DEPTH) return [];
  const { node, scope } = value;
  const text = stringOf(node);
  if (text !== null) return [text];
  const parts = node.type === "ArrayExpression" ? node.elements : (node.properties || []).map((p) => p.value);
  return parts.filter(Boolean).flatMap((part) => stringsIn(declaredValue(part, scope, ctx), ctx, depth + 1));
}

// ---- functions --------------------------------------------------------------------------------------------------
// A unit is code to walk: `{ node, scope, locals }`, `locals` the functions the code declares for itself.

function localFunctions(root) {
  const out = new Map();
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (node.type === "FunctionDeclaration" && node.id) addTo(out, node.id.name, node);
    if (node.type === "VariableDeclarator" && isFnNode(node.init)) addTo(out, node.id.name, node.init);
    stack.push(...childNodesOf(node));
  }
  return out;
}
// The source of a function as a tree; a method written `name(…) {…}` has only its parameters and body there.
const parsedFunction = (source) => parseJsExpression(source) ?? parseJsExpression(`async function ${source}`);
function unitOf(source, scope) {
  const node = parsedFunction(source);
  return node && { node, scope, locals: localFunctions(node) };
}
function functionsNamed(name, scope) {
  if (!scope || name === null) return [];
  scope._units ??= new Map();
  if (!scope._units.has(name)) {
    const units = (scope.functions.get(name) || []).map((source) => unitOf(source, scope)).filter(Boolean);
    // `return { start }` is kept as the call `start()`; the function itself says all of it.
    const defined = units.filter((u) => isFunction(u.node));
    scope._units.set(name, defined.length ? defined : units);
  }
  return scope._units.get(name);
}
// The functions an expression names: `fn`, `this.fn`, or `module.fn` of an imported client module.
function functionsAt(expression, unit, ctx) {
  const node = unchained(expression);
  if (node?.type === "Identifier") {
    const own = unit.locals.get(node.name);
    return own ? own.map((fn) => ({ ...unit, node: fn })) : functionsNamed(node.name, unit.scope);
  }
  if (node?.type !== "MemberExpression") return [];
  if (node.object.type === "ThisExpression") return functionsNamed(memberKey(node), unit.scope);
  const module = node.object.type === "Identifier" ? unit.scope.imports.get(node.object.name) : null;
  return module ? functionsNamed(memberKey(node), moduleScopeOf(ctx, module)) : [];
}

// ---- the facts of code that runs ---------------------------------------------------------------------------------

// The parts of a condition that ran when its value is `outcome`: all operands of an `&&` that is true or an `||` that is
// false, else the condition, whose right operand may have been skipped.
function ranWhen(node, outcome) {
  if (node.type === "UnaryExpression" && node.operator === "!") return ranWhen(node.argument, !outcome);
  const all = node.type === "LogicalExpression" && node.operator === (outcome ? "&&" : "||");
  return all ? [node.left, node.right].flatMap((n) => ranWhen(n, outcome)) : [node];
}
const leaves = (n) => n.type === "ReturnStatement" || n.type === "ThrowStatement" || (n.type === "BlockStatement" && n.body.some(leaves));
// The code after `if (test) return;` runs only when the test is false.
const ranOfIf = ({ test, consequent }) => (leaves(consequent) ? ranWhen(test, false) : [test]);
const SHORT_CIRCUIT_ASSIGNMENTS = new Set(["&&=", "||=", "??="]);
// The children that run whenever the statement does; every other statement runs all of them.
const ALWAYS_RUN = {
  LogicalExpression: (n) => [n.left],
  IfStatement: ranOfIf, ConditionalExpression: (n) => [n.test], SwitchStatement: (n) => [n.discriminant],
  TryStatement: (n) => [n.block, n.finalizer], ForStatement: (n) => [n.init, n.test], WhileStatement: (n) => [n.test],
  ForInStatement: (n) => [n.right], ForOfStatement: (n) => [n.right],
  // A key names what is written, not what is asked for.
  Property: (n) => [n.value], AssignmentExpression: (n) => (SHORT_CIRCUIT_ASSIGNMENTS.has(n.operator) ? [] : [n.right]),
};
const VALUE_ACCESS = new Set(["get", "set"]);

// Collects what the code names and calls: `strings` it holds, spelled out or through a constant; `names` it uses;
// `calls` whose result it waits for. The name of a value the code already has (`$context.get("X")`, `row["X"]`) is no string
// it asks for.
class Facts {
  constructor(ctx) { Object.assign(this, { ctx, strings: new Set(), names: new Set(), calls: new Set(), seen: new Map() }); }

  hold(value) { stringsIn(value, this.ctx).forEach((s) => this.strings.add(s)); }

  run(node, unit, awaited = true) {
    if (!node || isFunction(node)) return;
    const text = stringOf(node);
    if (text !== null) this.strings.add(text);
    const read = { Identifier: this.identifier, MemberExpression: this.member, VariableDeclarator: this.declarator,
      CallExpression: this.call, NewExpression: this.call, ExpressionStatement: this.statement }[node.type];
    if (read) read.call(this, node, unit, awaited);
    else (ALWAYS_RUN[node.type]?.(node) || childNodesOf(node)).forEach((c) => this.run(c, unit, awaited));
  }

  identifier(node, unit) {
    this.names.add(node.name);
    this.hold(declaredValue(node, unit.scope, this.ctx));
  }

  member(node, unit, awaited) {
    this.names.add(memberKey(node));
    const value = declaredValue(node, unit.scope, this.ctx);
    if (value) return this.hold(value);
    // A member the object does not declare says nothing about its other members.
    const owner = declaredValue(node.object, unit.scope, this.ctx);
    if (owner?.node?.type !== "ObjectExpression") this.run(node.object, unit, awaited);
  }

  declarator({ id, init }, unit, awaited) {
    const value = id.type === "ObjectPattern" ? declaredValue(init, unit.scope, this.ctx) : null;
    if (!value) return this.run(init, unit, awaited);
    pickedNames(id).forEach(({ key }) => this.hold(memberValue(value, key, this.ctx, 0)));
  }

  // A call on its own line whose result nobody awaits may still be running when the next line does.
  statement({ expression }, unit, awaited) {
    const node = unchained(expression);
    this.run(node, unit, awaited && node.type !== "CallExpression");
  }

  noteCall(node) {
    const callee = unchained(node.callee);
    const owner = callee.type === "MemberExpression" ? lastName(callee.object) : null;
    const name = memberKey(callee);
    if (name !== null && owner !== "$context") this.calls.add(name).add(`${owner}.${name}`);
  }

  call(node, unit, awaited) {
    if (awaited) this.noteCall(node);
    const callee = unchained(node.callee);
    if (isFnNode(callee)) this.run(callee.body, unit, awaited);
    this.run(callee, unit, awaited);
    const args = VALUE_ACCESS.has(memberKey(callee)) ? node.arguments.slice(1) : node.arguments;
    args.forEach((a) => this.run(isFnNode(a) ? a.body : a, unit, awaited));
    for (const target of functionsAt(callee, unit, this.ctx)) this.enter(target, awaited);
  }

  enter({ node, scope, locals }, awaited) {
    if (this.seen.get(node) || this.seen.get(node) === awaited) return;
    this.seen.set(node, awaited);
    this.run(isFunction(node) ? node.body : node, { scope, locals }, awaited);
  }
}

// ---- the paths to a request --------------------------------------------------------------------------------------
// `before` is a linked list of the code that ran, newest first: `{ node, unit, called?, before }`.

const after = (before, node, unit, called = false) => (node ? { node, unit, called, before } : before);
const afterAll = (before, nodes, unit) => nodes.reduce((ran, node) => after(ran, node, unit), before);

class PathWalk {
  constructor(ctx, isSite) { Object.assign(this, { ctx, isSite, steps: 0, paths: [], over: false, reaching: new Map() }); }

  // `within` holds the functions being walked, so a function that calls itself ends.
  walk(node, unit, before, within) {
    if (!node || this.over) return;
    if (++this.steps > MAX_STEPS || this.paths.length >= MAX_PATHS) { this.over = true; return; }
    if (this.isSite(node)) { this.paths.push({ site: node, unit, before }); return; }
    if (node.type === "FunctionDeclaration" || (node.type === "VariableDeclarator" && isFnNode(node.init))) return;
    const step = { IfStatement: this.branch, ConditionalExpression: this.branch, SwitchStatement: this.cases, TryStatement: this.attempt,
      LogicalExpression: this.operands, CallExpression: this.call, NewExpression: this.call, Identifier: this.reference, MemberExpression: this.reference }[node.type];
    if (step) step.call(this, node, unit, before, within);
    else this.sequence(node.type === "Property" ? [node.value] : childNodesOf(node), unit, before, within);
  }

  sequence(nodes, unit, before, within) {
    let ran = before;
    for (const node of nodes) {
      this.walk(node, unit, ran, within);
      ran = after(ran, node, unit);
    }
  }

  branch({ test, consequent, alternate }, unit, before, within) {
    this.walk(test, unit, before, within);
    this.walk(consequent, unit, afterAll(before, ranWhen(test, true), unit), within);
    this.walk(alternate, unit, afterAll(before, ranWhen(test, false), unit), within);
  }

  operands({ operator, left, right }, unit, before, within) {
    this.walk(left, unit, before, within);
    this.walk(right, unit, afterAll(before, operator === "??" ? [left] : ranWhen(left, operator === "&&"), unit), within);
  }

  cases({ discriminant, cases }, unit, before, within) {
    this.walk(discriminant, unit, before, within);
    for (const { consequent } of cases) this.sequence(consequent, unit, after(before, discriminant, unit), within);
  }

  attempt({ block, handler, finalizer }, unit, before, within) {
    for (const node of [block, handler?.body, finalizer]) this.walk(node, unit, before, within);
  }

  call(node, unit, before, within) {
    const callee = unchained(node.callee);
    const target = callee.type === "MemberExpression" ? callee.object : callee;
    if (target.type !== "Identifier") this.walk(target, unit, before, within);
    const called = after(before, callee, unit);
    // A function handed to a call runs once the call has done its work.
    let ran = called;
    for (const argument of node.arguments) {
      this.walk(argument, unit, isFnNode(argument) ? after(ran, node, unit, true) : ran, within);
      ran = after(ran, argument, unit);
    }
    this.enter(functionsAt(callee, unit, this.ctx), ran, within);
  }

  // A function named without a call is handed over to be called.
  reference(node, unit, before, within) {
    if (node.type === "MemberExpression") this.walk(node.object, unit, before, within);
    this.enter(functionsAt(node, unit, this.ctx), before, within);
  }

  // Whether the code of a function, with everything it can call, holds the request at all.
  reaches(target) {
    if (!this.reaching.has(target.node)) this.reaching.set(target.node, this.holdsSite(target));
    return this.reaching.get(target.node);
  }

  holdsSite(target) {
    const seen = new Set([target.node]);
    const stack = [target];
    while (stack.length) {
      const unit = stack.pop();
      if (this.isSite(unit.node)) return true;
      const called = functionsAt(unit.node, unit, this.ctx).filter((f) => !seen.has(f.node));
      called.forEach((f) => seen.add(f.node));
      stack.push(...called, ...childNodesOf(unit.node).map((node) => ({ ...unit, node })));
    }
    return false;
  }

  enter(targets, before, within) {
    for (const { node, scope, locals } of targets.filter((t) => !within.has(t.node) && this.reaches(t))) {
      this.walk(isFunction(node) ? node.body : node, { scope, locals }, before, new Set([...within, node]));
    }
  }
}

function factsBefore(path, ctx) {
  const facts = new Facts(ctx);
  for (let at = path.before; at; at = at.before) {
    if (at.called) facts.noteCall(at.node);
    else facts.run(at.node, at.unit);
  }
  return facts;
}
function factsOfSite(path, ctx) {
  const facts = new Facts(ctx);
  facts.run(path.site, path.unit);
  return facts;
}
// The facts of a path nothing is known about.
export const unknownPath = (ctx) => ({ before: new Facts(ctx), site: new Facts(ctx) });
// Every way the handler source `body` reaches a node `isSite` accepts, as `{ before, site }`: the facts of the code that ran before
// it and of the node itself. A walk that ran out of steps answers with one unknown path.
export function pathsTo(body, isSite, ctx) {
  ctx._pageScope ??= pageScopeOf(ctx);
  const unit = unitOf(body, ctx._pageScope);
  if (!unit) return [unknownPath(ctx)];
  const walk = new PathWalk(ctx, isSite);
  walk.walk(unit.node, unit, null, new Set());
  return walk.over ? [unknownPath(ctx)] : walk.paths.map((p) => ({ before: factsBefore(p, ctx), site: factsOfSite(p, ctx) }));
}
// The payload of a request sent from code: an object whose `type` is `request`.
export const sendsType = (request) => (node) => node.type === "ObjectExpression"
  && node.properties.some((p) => p.type === "Property" && staticPropKey(p) === "type" && stringOf(p.value) === request);
// The call that hands a request to the next handler: `next?.handle(request)`.
export const handsOn = (node) => isCall(node) && memberKey(unchained(node.callee)) === "handle";
