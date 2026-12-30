// The values a Classic page checks before it starts a business process.
//
// `mbStartApproval` starts the process only when `!this.get("MbApproved")`: the check stands between the button and
// the launch. The Freedom start must check the same values, and read them from the database, because a page that was
// covered by the process page shows the values from before it. This module reads those checks off the parsed schema;
// it follows a condition into the page's own methods and local variables, and a launch back to the methods that call
// the launching one. A read of the syntax tree: nothing is evaluated.

const isFunctionNode = (n) => n?.type === "FunctionExpression" || n?.type === "ArrowFunctionExpression";
const childNodes = (node) => Object.values(node).flat().filter((c) => c && typeof c.type === "string");
const keyOf = (p) => (p.key?.type === "Literal" ? String(p.key.value) : p.key?.name);
const memberName = (n) => (n?.type === "MemberExpression" && !n.computed ? n.property.name : null);

function nodesOf(root) {
  const out = [];
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    out.push(node);
    stack.push(...childNodes(node));
  }
  return out;
}
// The functions of the schema's `methods` block, by name.
function schemaMethods(ast) {
  const block = nodesOf(ast).find((n) => n.type === "Property" && keyOf(n) === "methods" && n.value.type === "ObjectExpression");
  return new Map((block?.value.properties || []).filter((p) => p.type === "Property" && isFunctionNode(p.value)).map((p) => [keyOf(p), p.value]));
}

// ---- the conditions on the way to a node ------------------------------------------------------------------------

// A statement that leaves the function: `return`, `throw`, or a block with one of them.
function leaves(stmt) {
  if (stmt?.type === "BlockStatement") return stmt.body.some(leaves);
  return stmt?.type === "ReturnStatement" || stmt?.type === "ThrowStatement";
}
const isEarlyExit = (s) => s.type === "IfStatement" && (leaves(s.consequent) || leaves(s.alternate));
// Each child of `node` with the conditions that decide whether it runs: the test of the branch it is in, and every
// earlier `if (…) return;` of its block.
function guardedChildren(node, tests) {
  if (node.type === "IfStatement" || node.type === "ConditionalExpression") {
    const inner = [...tests, node.test];
    return [[node.test, tests], [node.consequent, inner], [node.alternate, inner]].filter(([n]) => n);
  }
  if (node.type === "LogicalExpression") return [[node.left, tests], [node.right, [...tests, node.left]]];
  if (node.type !== "BlockStatement") return childNodes(node).map((c) => [c, tests]);
  let before = tests;
  return node.body.map((s) => {
    const entry = [s, before];
    if (isEarlyExit(s)) before = [...before, s.test];
    return entry;
  });
}
// The nodes `isTarget` accepts inside `fn`, each with the conditions on the way to it.
function targetsIn(fn, isTarget) {
  const found = [];
  const stack = [[fn.body, []]];
  while (stack.length) {
    const [node, tests] = stack.pop();
    if (isTarget(node)) found.push({ node, tests });
    stack.push(...guardedChildren(node, tests));
  }
  return found;
}

// ---- the values a condition reads -------------------------------------------------------------------------------

const localsOf = (fn) => new Map(nodesOf(fn).filter((n) => n.type === "VariableDeclarator" && n.id.type === "Identifier" && n.init).map((n) => [n.id.name, n.init]));
// The attribute a node reads: `this.get("X")` or `this.$X`; null for anything else. A dotted name is a resource path.
function attributeRead(node) {
  if (node.type === "CallExpression" && memberName(node.callee) === "get") {
    const name = node.arguments[0]?.value;
    return typeof name === "string" && !name.includes(".") ? name : null;
  }
  const name = memberName(node);
  return name?.startsWith("$") && name.length > 1 ? name.slice(1) : null;
}
// The attributes `tests` read, through the local variables of `fn` and the page methods they call.
function attributesRead(tests, fn, methods) {
  const out = new Set();
  const seen = new Set();
  const stack = tests.map((node) => ({ node, locals: localsOf(fn) }));
  while (stack.length) {
    const { node, locals } = stack.pop();
    if (seen.has(node)) continue;
    seen.add(node);
    const name = attributeRead(node);
    if (name) out.add(name);
    const called = node.type === "CallExpression" ? methods.get(memberName(node.callee)) : null;
    if (called) stack.push({ node: called.body, locals: localsOf(called) });
    const local = node.type === "Identifier" ? locals.get(node.name) : null;
    if (local) stack.push({ node: local, locals });
    stack.push(...childNodes(node).map((c) => ({ node: c, locals })));
  }
  return out;
}

// The conditions that decide whether the method `name` runs: those around each use of it (`this.name`) in the page's
// other methods, and around the methods those are in.
function callerAttributes(name, methods) {
  const out = new Set();
  const seen = new Set([name]);
  for (const target of seen) {
    for (const [caller, fn] of methods) {
      const uses = caller === target ? [] : targetsIn(fn, (n) => memberName(n) === target);
      if (!uses.length) continue;
      seen.add(caller);
      attributesRead(uses.flatMap((u) => u.tests), fn, methods).forEach((a) => out.add(a));
    }
  }
  return out;
}

// The record's identifier says which record the process gets, not whether it may start.
const NOT_A_GUARD = new Set(["Id"]);
// Every launch of the schema's methods with the attributes checked before it: `[{ names, runtime, attributes }]`.
// `launchOf(node)` is the parser's reading of a launch (`{ names, runtime }`), null for any other node.
export function startGuardsOf(ast, launchOf) {
  const methods = schemaMethods(ast);
  return [...methods].flatMap(([name, fn]) => {
    const launches = targetsIn(fn, (n) => launchOf(n) !== null);
    if (!launches.length) return [];
    const before = callerAttributes(name, methods);
    return launches.map(({ node, tests }) => ({ ...launchOf(node),
      attributes: [...new Set([...before, ...attributesRead(tests, fn, methods)])].filter((a) => !NOT_A_GUARD.has(a)).sort((a, b) => a.localeCompare(b, "en")) }));
  }).filter((g) => g.attributes.length);
}
