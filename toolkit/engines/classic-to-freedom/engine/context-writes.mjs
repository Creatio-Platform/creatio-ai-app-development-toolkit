// THE ATTRIBUTES A PAGE'S CODE WRITES, and on what: `$context.set("X", …)`, `$context["X"] = …`, `$context.X = …`.
//
// Code rarely keeps the page's context under its own name: it puts it in a variable, destructures it from the request or
// hands it to a function of its own. So a write is judged by where its receiver comes from, in the scope the write is in:
// the page's context, something else (a Map, the handler, the request), or a value the code does not show the origin of,
// such as a parameter of a function nobody calls here.
//
// Parsed with the engine's integrity-checked acorn; never executed. Pure: no I/O.

import { childNodesOf, getAcornParse, isFunction, staticPropKey } from "./engine.mjs";

export const RECEIVER = Object.freeze({ CONTEXT: "context", UNKNOWN: "unknown", OTHER: "other" });
const CONTEXT = "$context";
// The function the platform calls with the request, never with the context.
const HANDLER = "handler";
// The names followed for one page; past it the origin of a value counts as not shown.
const MAX_NAMES = 20000;
const ASSIGNS = new Set(["=", "??=", "||=", "&&="]);
const OWN_SCOPE = new Set(["BlockStatement", "ForStatement", "ForInStatement", "ForOfStatement", "SwitchStatement", "CatchClause"]);
const strongest = (kinds) => [RECEIVER.CONTEXT, RECEIVER.UNKNOWN].find((kind) => kinds.includes(kind)) || RECEIVER.OTHER;

function memberName(node) {
  if (!node.computed) return node.property.name;
  return node.property.type === "Literal" ? String(node.property.value) : null;
}
function textOf(node) {
  if (typeof node === "string") return node;
  if (node?.type === "TemplateLiteral" && !node.expressions.length) return node.quasis[0].value.cooked;
  return typeof node?.value === "string" ? node.value : null;
}
const newScope = (parent, ofFunction) => ({ names: new Map(), parent, ofFunction });
function scopeOf(name, scope) {
  for (let s = scope; s; s = s.parent) if (s.names.has(name)) return s;
  return null;
}
function functionScope(scope) {
  let s = scope;
  while (s.parent && !s.ofFunction) s = s.parent;
  return s;
}
function put(name, source, scope) {
  scope.names.set(name, [...(scope.names.get(name) || []), source]);
}
// The names a pattern binds, each with its source: the value itself, the context taken out of an object, or another part of
// one, whose origin is not shown.
function bound(pattern, source) {
  if (pattern?.type === "Identifier") return [[pattern.name, source]];
  if (pattern?.type === "AssignmentPattern") return bound(pattern.left, source);
  if (pattern?.type === "ObjectPattern") return pattern.properties.flatMap((p) => bound(p.value || p.argument, { kind: p.type === "Property" && staticPropKey(p) === CONTEXT ? RECEIVER.CONTEXT : RECEIVER.UNKNOWN }));
  if (pattern?.type === "ArrayPattern") return pattern.elements.flatMap((p) => bound(p, { kind: RECEIVER.UNKNOWN }));
  return [];
}

// What the code declares, calls and writes, each with the scope it stands in.
class Reading {
  root = newScope(null, true);
  assignments = [];
  writes = [];
  calls = new Map(); // function name → its calls
  followed = 0;

  constructor(ast) {
    this.visit(ast, this.root, null);
    // An assignment may come before the declaration it means, so it is bound once every scope is known.
    for (const { pattern, source, scope } of this.assignments)
      for (const [name, from] of bound(pattern, source)) put(name, from, scopeOf(name, scope) || this.root);
  }
  // `name` — what the code calls a function by, when the node is one: its variable or its key.
  visit(node, scope, name) {
    if (isFunction(node)) { this.enter(node, scope, node.id?.name || name); return; }
    const inner = OWN_SCOPE.has(node.type) ? newScope(scope, false) : scope;
    if (node.type === "VariableDeclaration") this.declare(node, inner);
    if (node.type === "AssignmentExpression") this.assign(node, inner);
    if (node.type === "CallExpression") this.call(node, inner);
    const named = node.type === "Property" ? staticPropKey(node) : node.id?.name;
    for (const child of childNodesOf(node)) this.visit(child, inner, named ?? null);
  }
  enter(fn, scope, name) {
    const inner = newScope(scope, true);
    fn.params.forEach((p, index) => { for (const [param, source] of bound(p, { name, index })) put(param, source, inner); });
    for (const child of childNodesOf(fn)) this.visit(child, inner, null);
  }
  declare(node, scope) {
    const target = node.kind === "var" ? functionScope(scope) : scope;
    for (const d of node.declarations) for (const [name, source] of bound(d.id, { value: d.init, scope })) put(name, source, target);
  }
  assign(node, scope) {
    if (!ASSIGNS.has(node.operator)) return;
    if (node.left.type === "MemberExpression") this.writes.push({ receiver: node.left.object, attribute: node.left.computed ? node.left.property : node.left.property.name, scope });
    else this.assignments.push({ pattern: node.left, source: { value: node.right, scope }, scope });
  }
  call(node, scope) {
    const { callee } = node;
    const name = callee.type === "MemberExpression" ? memberName(callee) : callee.name;
    if (!name) return;
    this.calls.set(name, [...(this.calls.get(name) || []), { args: node.arguments, scope }]);
    if (name === "set" && callee.type === "MemberExpression") this.writes.push({ receiver: callee.object, attribute: node.arguments[0], scope });
  }
  // The attribute a write names: a string, or a variable that holds one and nothing else.
  attributeOf({ attribute, scope }) {
    if (attribute?.type !== "Identifier") return textOf(attribute);
    const sources = scopeOf(attribute.name, scope)?.names.get(attribute.name) || [];
    return sources.length === 1 ? textOf(sources[0].value) : null;
  }

  // Where a value comes from. `seen` holds the variables on the way, so one that is set from itself ends the search.
  kindOf(node, scope, seen = new Set()) {
    switch (node?.type) {
      case "Identifier": return this.kindOfName(node.name, scope, seen);
      case "MemberExpression": return memberName(node) === CONTEXT ? RECEIVER.CONTEXT : RECEIVER.OTHER;
      case "AwaitExpression": return this.kindOf(node.argument, scope, seen);
      case "ChainExpression": return this.kindOf(node.expression, scope, seen);
      case "AssignmentExpression": return this.kindOf(node.right, scope, seen);
      case "LogicalExpression": return strongest([node.left, node.right].map((n) => this.kindOf(n, scope, seen)));
      case "ConditionalExpression": return strongest([node.consequent, node.alternate].map((n) => this.kindOf(n, scope, seen)));
      default: return RECEIVER.OTHER;
    }
  }
  kindOfName(name, scope, seen) {
    if (name === CONTEXT) return RECEIVER.CONTEXT;
    const sources = scopeOf(name, scope)?.names.get(name);
    if (!sources || seen.has(sources)) return RECEIVER.OTHER;
    this.followed += 1;
    if (this.followed > MAX_NAMES) return RECEIVER.UNKNOWN;
    const next = new Set([...seen, sources]);
    return strongest(sources.map((source) => {
      if (source.kind) return source.kind;
      return "index" in source ? this.kindOfParameter(source, next) : this.kindOf(source.value, source.scope, next);
    }));
  }
  kindOfParameter({ name, index }, seen) {
    if (name === HANDLER) return RECEIVER.OTHER;
    const calls = (this.calls.get(name) || []).filter(({ args }) => args.length > index);
    return calls.length ? strongest(calls.map(({ args, scope }) => this.kindOf(args[index], scope, seen))) : RECEIVER.UNKNOWN;
  }
}

// Each attribute the code writes with the origin of what it is written on (`RECEIVER`), or null when the code cannot be read.
export function attributeWrites(source) {
  const parse = getAcornParse(); // outside the `try`: a parser that fails its integrity check is no unreadable page
  try {
    const reading = new Reading(parse(source, { ecmaVersion: "latest", sourceType: "script", allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true }));
    return reading.writes.map((write) => ({ attribute: reading.attributeOf(write), receiver: reading.kindOf(write.receiver, write.scope) }))
      .filter((write) => write.attribute !== null);
  } catch { return null; } // no JavaScript, or nested too deep to walk
}
