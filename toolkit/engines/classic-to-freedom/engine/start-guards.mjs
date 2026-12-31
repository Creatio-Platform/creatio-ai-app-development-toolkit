// The values a Classic page checks before it starts a business process.
//
// `mbStartApproval` starts the process only when `!this.get("MbApproved")`: the check stands between the button and
// the launch. The Freedom start must check the same values, and read them from the database, because a page that was
// covered by the process page shows the values from before it. This module reads those checks off the page's methods;
// it follows a condition into the methods and local variables it uses, and a launch back to the methods that call the
// launching one, across the page's schema layers. A read of the syntax tree: nothing is evaluated.

import { childNodesOf, isFnNode, staticPropKey } from "../../_page-quality/engine/ast.mjs";
import { processLaunchAt } from "./engine.mjs";

const memberName = (n) => (n?.type === "MemberExpression" && !n.computed ? n.property.name : null);
const calledMember = (n) => (n.type === "CallExpression" ? memberName(n.callee) : null);

function nodesOf(root) {
  const out = [];
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    out.push(node);
    stack.push(...childNodesOf(node));
  }
  return out;
}

// ---- the conditions on the way to a node ------------------------------------------------------------------------

const LOOPS = new Set(["ForStatement", "ForInStatement", "ForOfStatement", "WhileStatement", "DoWhileStatement", "LabeledStatement"]);
const isBranch = (n) => n.type === "IfStatement" || n.type === "SwitchStatement";
// The statements directly under one: the branches of an `if`, the bodies of a `switch`, a block, a `try` and a loop.
function innerStatements(stmt) {
  if (stmt.type === "IfStatement") return [stmt.consequent, stmt.alternate].filter(Boolean);
  if (stmt.type === "SwitchStatement") return stmt.cases.flatMap((c) => c.consequent);
  if (stmt.type === "TryStatement") return [stmt.block, stmt.handler?.body, stmt.finalizer].filter(Boolean);
  if (stmt.type === "BlockStatement") return stmt.body;
  return LOOPS.has(stmt.type) ? [stmt.body] : [];
}
// Whether a statement can leave the function (`return`, `throw`), itself or in one of its branches.
const leaves = (stmt) => stmt.type === "ReturnStatement" || stmt.type === "ThrowStatement" || innerStatements(stmt).some(leaves);
const testsOf = (stmt) => (stmt.type === "IfStatement" ? [stmt.test] : [stmt.discriminant, ...stmt.cases.map((c) => c.test).filter(Boolean)]);
// The conditions that decide whether the code after `stmt` runs: those of each branch that can leave the function.
function exitTests(stmt) {
  if (!leaves(stmt)) return [];
  return [...(isBranch(stmt) ? testsOf(stmt) : []), ...innerStatements(stmt).flatMap(exitTests)];
}
// The statements of one list, each with the conditions of the earlier exits.
function guardedStatements(statements, tests) {
  let before = tests;
  return statements.map((s) => {
    const entry = [s, before];
    before = [...before, ...exitTests(s)];
    return entry;
  });
}
// The steps of `Terrasoft.chain(step, step, …, scope)`, each with the conditions on which the earlier ones went on to it:
// those on the way to each use of a step's own `next`. A step the page names (`this.mbCheck`) counts as a call of it.
function chainSteps(steps, tests) {
  let before = tests;
  return steps.map((step) => {
    const entry = [step, before];
    before = [...before, ...(isFnNode(step) ? continueTests(step) : [{ type: "CallExpression", callee: step, arguments: [] }])];
    return entry;
  });
}
function continueTests(step) {
  const next = step.params[0]?.name;
  return next ? guardedNodes(step.body).filter(([n]) => n.type === "Identifier" && n.name === next).flatMap(([, tests]) => tests) : [];
}
// Every node under `root` with the conditions that decide whether it runs.
function guardedNodes(root) {
  const out = [];
  const stack = [[root, []]];
  while (stack.length) {
    const entry = stack.pop();
    out.push(entry);
    stack.push(...guardedChildren(...entry));
  }
  return out;
}
// Each child of `node` with the conditions that decide whether it runs: the test of the branch it is in, and those of
// every earlier exit of its block.
function guardedChildren(node, tests) {
  if (node.type === "IfStatement" || node.type === "ConditionalExpression") {
    const inner = [...tests, node.test];
    return [[node.test, tests], [node.consequent, inner], [node.alternate, inner]].filter(([n]) => n);
  }
  if (node.type === "LogicalExpression") return [[node.left, tests], [node.right, [...tests, node.left]]];
  if (node.type === "SwitchStatement") {
    const inner = [...tests, ...testsOf(node)];
    return [...testsOf(node).map((t) => [t, tests]), ...node.cases.flatMap((c) => guardedStatements(c.consequent, inner))];
  }
  if (node.type === "BlockStatement") return guardedStatements(node.body, tests);
  if (calledMember(node) === "chain") return [[node.callee, tests], ...chainSteps(node.arguments, tests)];
  return childNodesOf(node).map((c) => [c, tests]);
}
// The method a launch is reported under (engine.mjs `processLaunchCalls`): the nearest property that holds a function.
function siteName(at, functions, method) {
  const around = functions.filter((p) => p.value.start <= at && at < p.value.end).sort((a, b) => b.start - a.start);
  return staticPropKey(around[0] || {}) ?? method;
}
// What one body of `method` does that matters here: the processes it launches and the page methods it uses
// (`this.name`, and its own method in the layer below through `callParent`), each with the conditions on the way to it.
function readBody(method, fn, methods) {
  const launches = [];
  const uses = [];
  for (const [node, tests] of guardedNodes(fn.body)) {
    const launch = processLaunchAt(node);
    if (launch) launches.push({ launch, tests, at: node.start });
    const used = calledMember(node) === "callParent" ? method : memberName(node);
    if (methods.has(used)) uses.push({ used, tests });
  }
  const functions = nodesOf(fn).filter((n) => n.type === "Property" && isFnNode(n.value));
  return { method, fn, uses, launches: launches.map((l) => ({ ...l, site: `method ${siteName(l.at, functions, method)}` })) };
}

// ---- the values a condition reads -------------------------------------------------------------------------------

// The local variables of a function: name → each value it is given, with the conditions it is given on and its place.
function localsOf(fn) {
  const out = new Map();
  for (const [node, tests] of guardedNodes(fn.body)) {
    const [target, value] = node.type === "VariableDeclarator" ? [node.id, node.init] : [node.left, node.right];
    if ((node.type !== "VariableDeclarator" && node.type !== "AssignmentExpression") || target.type !== "Identifier" || !value) continue;
    out.set(target.name, [...(out.get(target.name) || []), { nodes: [value, ...tests], at: node.start }]);
  }
  return out;
}
const ATTRIBUTE_READERS = new Set(["get", "getLookupValue", "getLookupDisplayValue"]);
// The attribute a node reads: `this.get("X")`, `this.getLookupValue("X")` or `this.$X`; null for anything else. A dotted
// name is a resource path.
function attributeRead(node) {
  if (ATTRIBUTE_READERS.has(calledMember(node))) {
    const name = node.arguments[0]?.value;
    return typeof name === "string" && !name.includes(".") ? name : null;
  }
  const name = memberName(node);
  return name?.startsWith("$") && name.length > 1 ? name.slice(1) : null;
}
// The page methods that say whether the record is new, copied or saved: page state that no database read can answer.
const MODE_TESTS = new Set(["isNewMode", "isAddMode", "isCopyMode", "isEditMode"]);
const isModeTest = (read) => MODE_TESTS.has(read);
// The attributes `tests` read and the mode tests they call, through the local variables of `fn` and the page methods they call.
function attributesRead(tests, fn, methods) {
  const out = new Set();
  const seen = new Set();
  const own = localsOf(fn);
  const stack = tests.map((node) => ({ node, locals: own }));
  while (stack.length) {
    const { node, locals } = stack.pop();
    if (seen.has(node)) continue;
    seen.add(node);
    const name = attributeRead(node);
    if (name) out.add(name);
    if (isModeTest(calledMember(node))) { out.add(calledMember(node)); continue; }
    const called = (methods.get(calledMember(node)) || []).filter((f) => !seen.has(f.body));
    const given = (node.type === "Identifier" ? locals.get(node.name) || [] : []).filter((g) => g.at < node.start);
    stack.push(...called.map((f) => ({ node: f.body, locals: localsOf(f) })),
      ...[...given.flatMap((g) => g.nodes), ...childNodesOf(node)].map((n) => ({ node: n, locals })));
  }
  return out;
}

// The bodies of a method that run: the effective one, and the one below it while the body calls `callParent`.
function runningBodies(bodies) {
  const end = bodies.findIndex((fn) => !nodesOf(fn).some((n) => calledMember(n) === "callParent"));
  return end < 0 ? bodies : bodies.slice(0, end + 1);
}
// The conditions that decide whether `launching`, one body of a method, runs: those around each use of the method in the
// page's other bodies, and around the methods those are in.
function callerAttributes(launching, read, methods) {
  const out = new Set();
  const seen = new Set([launching.method]);
  for (const target of seen) {
    for (const { method, fn, uses } of read) {
      const at = fn === launching.fn ? [] : uses.filter((u) => u.used === target);
      if (!at.length) continue;
      seen.add(method);
      attributesRead(at.flatMap((u) => u.tests), fn, methods).forEach((a) => out.add(a));
    }
  }
  return out;
}

// The record's identifier says which record the process gets, not whether it may start.
const isGuard = (attribute) => attribute !== "Id";
// Every launch of a page with the attributes and the mode tests checked before it: `[{ names, runtime, site, attributes, modes }]`,
// in the order of the source, a lower schema layer first; `site` is the method the launch is reported under. `methods` is the
// page's code (process-completion.mjs `pageCodeOf`): each method's bodies, the effective one first.
export function startGuardsOf(pageMethods) {
  const methods = new Map([...pageMethods].map(([name, bodies]) => [name, runningBodies(bodies.filter(isFnNode))]));
  const read = [...methods].flatMap(([method, bodies]) => bodies.map((fn) => readBody(method, fn, methods)));
  const layerOf = ({ method, fn }) => methods.get(method).indexOf(fn);
  return read.filter((r) => r.launches.length).flatMap((body) => {
    const before = callerAttributes(body, read, methods);
    return body.launches.map(({ launch, tests, site, at }) => {
      const checked = [...new Set([...before, ...attributesRead(tests, body.fn, methods)])].filter(isGuard).sort((a, b) => a.localeCompare(b, "en"));
      return { order: [-layerOf(body), at], guard: { ...launch, site, attributes: checked.filter((c) => !isModeTest(c)), modes: checked.filter(isModeTest) } };
    });
  }).sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1]).map((g) => g.guard);
}
// The guards reduced to columns of the record: any other attribute is page state, which the database does not hold.
// `columns` lists them; when it is empty nothing tells the two apart, and `whenUnknown` is the answer.
export function columnGuards(guards, columns, whenUnknown = guards) {
  if (!columns.length) return whenUnknown;
  return guards.map((g) => ({ ...g, attributes: g.attributes.filter((a) => columns.includes(a)) }));
}
