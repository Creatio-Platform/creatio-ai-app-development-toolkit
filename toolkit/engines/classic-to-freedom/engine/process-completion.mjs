// WHAT ENDS THE PROCESS STEP, read from the Classic page's own code.
//
// A Classic page a business process opens ends its step through the process API of `CustomProcessPageV2Utilities`
// (`acceptProcessElement`, `cancelProcessElement`, `completeExecution`, `completeProcessElementWithVerification`). The
// button's handler rarely calls it directly: it calls a method of the page that validates, fills process parameters and
// then completes, or it saves the record and the page completes in `onSaved`. This module follows the calls from a
// button in the order the code makes them and reports each completing call with what happened before it:
//
//   - `validated`  — every path to it ran `validate` / `asyncValidate`, so the Freedom button completes with `validate`;
//   - `sent`       — the page parameters go back to the process with it;
//   - `record`     — "written" when every path to it saved the record, "skipped" when the page overrides the record save
//                    to do nothing (Classic never wrote the record, so the Freedom button must not send a save), "mixed"
//                    when only some paths saved it;
//   - `sets`       — what the code fills before it, with the value when it is a literal: a parameter it pushes itself
//                    (`pushed`), or a page attribute, which goes back only when it is a page parameter;
//   - `written`    — the attributes the record save found filled: a column of the object among them was stored.
//
// The reading is static and bounded: nothing is executed. A branch on a value that is a literal on the path that reaches
// it (`completeProcess(true)`) is followed one way; any other branch is followed both ways and a fact holds only when it
// holds on both.
//
// Pure functions: no I/O.

import { calleePath, childNodesOf, isFnNode, schemaNodesOf, staticPropKey } from "./engine.mjs";

// The platform's own card pages. Their methods are described by `PLATFORM` below instead of being followed: they run
// long asynchronous chains, and what matters of them is whether they validate, save the record or close the page.
const PLATFORM_PAGES = new Set(["BasePageV2", "BaseEntityPage", "BaseModulePageV2", "BasePage", "BaseSchemaViewModel", "BaseViewModel"]);
export const isPlatformPage = (name) => PLATFORM_PAGES.has(name);
export const PROCESS_MIXIN = "CustomProcessPageV2Utilities";
export const RECORD = Object.freeze({ WRITTEN: "written", SKIPPED: "skipped", MIXED: "mixed" });
const MAX_CALL_DEPTH = 24;
const MAX_STEPS = 20000;

// One page's code: its schema layers from the base up, each with its method nodes. `platform` marks a layer that is
// described rather than followed.
export function pageCodeOf(layers) {
  const read = (layers || []).filter((l) => typeof l?.src === "string" && !isPlatformPage(l.moduleName))
    .map((l) => ({ nodes: schemaNodesOf(l.src) })).filter((l) => l.nodes);
  // method name → its bodies, the effective one first
  const methods = new Map();
  for (const { nodes } of read) for (const [name, node] of nodes.methods) methods.set(name, [node, ...(methods.get(name) || [])]);
  return { methods, diffs: read.map((l) => l.nodes.diff).reverse() };
}
// Whether a page layer, or a page it extends, mixes in the process API.
export const mixesInProcessApi = (layers) => (layers || []).some((l) => (l?.mixinDefs || [])
  .some((m) => typeof m.module === "string" && m.module.split(".").pop() === PROCESS_MIXIN));

// ---- the state of one path ------------------------------------------------------------------------------------------
// `values` holds what each local variable has on this path, by its cell (`newEnv`), so a variable written on one branch
// only is unknown after the branches meet. `written` — the attributes as the record save found them.
const newState = () => ({ validated: false, sent: false, record: null, attrs: new Map(), written: new Map(), pushed: new Map(), values: new Map(), closes: false, returned: false });
const cloneState = (s) => ({ ...s, attrs: new Map(s.attrs), pushed: new Map(s.pushed), values: new Map(s.values) });
const UNKNOWN_VALUE = Object.freeze({ literal: null, attr: null, method: null });
const sameValue = (a, b) => !!a && !!b && a.literal === b.literal && a.attr === b.attr && a.method === b.method;
// A parameter or a variable filled on one branch only, or with another value on each, has a value only the page knows.
function mergeValues(a, b) {
  const out = new Map();
  for (const key of new Set([...a.keys(), ...b.keys()])) out.set(key, sameValue(a.get(key), b.get(key)) ? a.get(key) : UNKNOWN_VALUE);
  return out;
}
function mergeRecord(a, b) {
  if (a === b) return a;
  const writes = [a, b].some((r) => r === RECORD.WRITTEN || r === RECORD.MIXED);
  return writes ? RECORD.MIXED : RECORD.SKIPPED;
}
const mergeStates = (a, b) => ({ validated: a.validated && b.validated, sent: a.sent || b.sent, record: mergeRecord(a.record, b.record),
  attrs: mergeValues(a.attrs, b.attrs), written: mergeValues(a.written, b.written), pushed: mergeValues(a.pushed, b.pushed), values: mergeValues(a.values, b.values),
  closes: a.closes || b.closes, returned: false });
// Every path of the list meeting in one place; the list is not empty.
const joinAll = ([first, ...rest]) => rest.reduce((joined, s) => mergeStates(joined, s), first);
// Two branches meeting again. A branch that returned does not reach what follows in its function; `Walk.body` keeps its
// state for the caller.
function joinInto(target, a, b) {
  if (a.returned || b.returned) return void Object.assign(target, a.returned ? b : a);
  Object.assign(target, mergeStates(a, b));
}

// ---- the walk -------------------------------------------------------------------------------------------------------
// `env` is what one function body can see: a cell per parameter and local variable (`cells`), the names that stand for
// `this`, its local functions, and the frame (`name`, `level`, `args`) `callParent` continues from.
const newEnv = (frame) => ({ frame, cells: new Map(), self: new Set(), fns: new Map() });
const innerEnv = (env) => ({ frame: env.frame, cells: new Map(env.cells), self: new Set(env.self), fns: new Map(env.fns) });
// A new variable of this body, hiding whatever the name stood for outside it.
function declare(name, env) {
  env.self.delete(name);
  env.fns.delete(name);
  env.cells.set(name, {});
}
const valueOf = (name, env, state) => state.values.get(env.cells.get(name)) || UNKNOWN_VALUE;
function forget(names, env, state) {
  for (const name of names) if (env.cells.has(name)) state.values.set(env.cells.get(name), UNKNOWN_VALUE);
}
// The names a piece of code writes, inside its functions too.
function writtenNames(node, out = new Set()) {
  if (node?.type === "AssignmentExpression" && node.left.type === "Identifier") out.add(node.left.name);
  if (node?.type === "UpdateExpression" && node.argument.type === "Identifier") out.add(node.argument.name);
  if (node) childNodesOf(node).forEach((c) => writtenNames(c, out));
  return out;
}

const literalOf = (node) => (node?.type === "Literal" && ["string", "number", "boolean"].includes(typeof node.value) ? node.value : null);
// The page attribute an expression reads: `this.get("X")`, `this.$X`, a local that holds it, or its `.value`.
function attributeRead(node, env, state) {
  if (node?.type === "Identifier") return valueOf(node.name, env, state).attr;
  if (node?.type === "LogicalExpression") return attributeRead(node.left, env, state);
  if (node?.type === "ConditionalExpression") {
    const [a, b] = [attributeRead(node.consequent, env, state), attributeRead(node.alternate, env, state)];
    return a === b ? a : null;
  }
  if (node?.type === "MemberExpression" && !node.computed && node.property.name === "value") return attributeRead(node.object, env, state);
  if (node?.type === "MemberExpression" && !node.computed && isThis(node.object, env) && node.property.name.startsWith("$")) return node.property.name.slice(1);
  if (node?.type === "CallExpression" && ownCallName(node, env) === "get") return stringArg(node.arguments[0], env, state);
  return null;
}
const isThis = (node, env) => node?.type === "ThisExpression" || (node?.type === "Identifier" && env.self.has(node.name));
// A string argument: a literal, or a variable that holds one.
function stringArg(node, env, state) {
  const value = constantOf(node, env, state);
  return typeof value === "string" ? value : null;
}
function constantOf(node, env, state) {
  if (node?.type === "Identifier") return valueOf(node.name, env, state).literal;
  if (node?.type === "UnaryExpression" && node.operator === "!") {
    const inner = constantOf(node.argument, env, state);
    return typeof inner === "boolean" ? !inner : null;
  }
  if (node?.type === "LogicalExpression" && decidesAlone(node, env, state)) return node.operator === "||";
  return literalOf(node);
}
// Whether the left side of `&&` / `||` settles the whole expression, so its right side never runs; null when the left
// side is no constant on this path.
function decidesAlone(node, env, state) {
  const left = constantOf(node.left, env, state);
  return typeof left === "boolean" && node.operator !== "??" ? left === (node.operator === "||") : null;
}
// `.call` / `.apply` name the same method as the plain call: the callee's dotted path, and which of the two was used.
function calleeOf(node) {
  const path = calleePath(node);
  if (!path) return null;
  const names = path.split(".");
  const via = names.length > 1 && ["call", "apply"].includes(names.at(-1)) ? names.pop() : null;
  return { names, via };
}
// The callee as a dotted path whose root is `this` when a local stands for it.
function pathOf(node, env) {
  const callee = calleeOf(node);
  if (!callee) return null;
  const [root, ...rest] = callee.names;
  return [env.self.has(root) ? "this" : root, ...rest].join(".");
}
// What a call hands over: the argument nodes, and the literal value of each (null for any other). `.call(scope, a)` and
// `.apply(scope, [a])` hand over `a`; `arguments` stands for what this body received itself.
function handedOver(node, env, state) {
  const via = calleeOf(node.callee)?.via;
  if (via !== "apply") return literalsOf(via === "call" ? node.arguments.slice(1) : node.arguments, env, state);
  return listOf(node.arguments[1], env, state);
}
const literalsOf = (nodes, env, state) => ({ nodes, values: nodes.map((a) => constantOf(a, env, state)) });
function listOf(node, env, state) {
  if (node?.type === "ArrayExpression") return literalsOf(node.elements, env, state);
  return { nodes: [], values: node?.type === "Identifier" && node.name === "arguments" ? env.frame.args : [] };
}
// The page method a call names (`this.<name>(…)`), or null.
function ownCallName(node, env) {
  const m = /^this\.([\w$]+)$/.exec(pathOf(node.callee, env) || "");
  return m ? m[1] : null;
}
// `f.bind(scope)` stands for `f`: the function an expression names, without the calls that only bind it.
function unbound(node) {
  const callee = node?.type === "CallExpression" ? node.callee : null;
  return callee?.type === "MemberExpression" && !callee.computed && callee.property.name === "bind" ? unbound(callee.object) : node;
}
// The page method an expression stands for uncalled: `this.onDone`, `this.onDone.bind(this)`, a local that holds one.
function handedMethod(expression, env, state) {
  const node = unbound(expression);
  if (node?.type === "Identifier") return valueOf(node.name, env, state).method;
  return node?.type === "MemberExpression" && !node.computed && isThis(node.object, env) ? node.property.name : null;
}
// The function an argument hands over uncalled: written in place, or a local one.
function handedFn(expression, env) {
  const node = unbound(expression);
  if (isFnNode(node)) return node;
  return node?.type === "Identifier" ? env.fns.get(node.name) || null : null;
}
// Whether the call only binds a function to the page. `this.grid.bind("click")` is an event call, not that.
const onlyBinds = (node, env) => unbound(node) !== node && (!!handedFn(node, env) || isThis(node.arguments[0], env));

// Calls that are no work of the handler: they read, or show that the page is busy.
const NO_WORK = new Set(["Ext.callback", "Ext.isEmpty", "Ext.isDefined", "Ext.isFunction", "Terrasoft.isEmptyObject",
  "this.get", "this.callParent", "this.showBodyMask", "this.hideBodyMask", "this.log"]);
const BUILT_IN = /^(?:Object|Array|JSON|Math|Number|String|Date|console)\./;
// The calls that take a function to run when an event comes, and those that take one to stop running it.
const SUBSCRIBES = new Set(["subscribe", "on", "addListener"]);
const UNSUBSCRIBES = new Set(["unsubscribe", "un", "removeListener"]);
// The method a call names on whatever object, also through `.call` / `.apply` and on the result of another call.
function methodNameOf(callee) {
  if (callee?.type !== "MemberExpression" || callee.computed) return null;
  const { name } = callee.property;
  return name === "call" || name === "apply" ? methodNameOf(callee.object) : name;
}
const isWork = (path) => !NO_WORK.has(path) && !BUILT_IN.test(path) && !UNSUBSCRIBES.has(path.split(".").pop());

class Walk {
  completions = [];
  stack = []; // the bodies being walked, by method and level or by function node
  exits = []; // the states of the paths that returned from the innermost body
  breaks = null; // the states of the paths that left the innermost `switch`; null when a loop is closer, or neither is
  rounds = null; // the states of the paths that left the round of the innermost loop early; null outside a loop
  subscribers = new Map(); // the page's methods that subscribe a function of their own which ends the step → how it does
  reached = new Set(); // the page's methods the walk entered
  other = new Set(); // the calls the reading gives no meaning to
  steps = 0;
  truncated = false;

  constructor(code) {
    this.code = code;
  }

  // Follow the page's method `name` with the literal values of its arguments, from its body at `level` down the
  // override chain. False when the page has none.
  enter(name, args, state, level = 0) {
    const bodies = this.code.methods.get(name) || [];
    if (level >= bodies.length) return false;
    this.reached.add(name);
    const fn = bodies[level];
    // assigned from elsewhere (`Ext.emptyFn`): replaces the method and does nothing here
    if (isFnNode(fn)) this.run(`${name}@${level}`, fn, newEnv({ name, level, args }), args, state);
    return true;
  }
  // One function body with the literal values of its arguments. A body that is being walked already is not entered again.
  run(key, fn, env, args, state) {
    if (this.stack.includes(key)) return;
    if (this.stack.length >= MAX_CALL_DEPTH) { this.truncated = true; return; }
    fn.params.forEach((p, i) => {
      if (p.type !== "Identifier") return;
      declare(p.name, env);
      state.values.set(env.cells.get(p.name), { ...UNKNOWN_VALUE, literal: args[i] ?? null });
    });
    this.stack.push(key);
    this.body(fn, env, state);
    this.stack.pop();
  }
  inner(fn, args, env, state) {
    this.run(fn, fn, innerEnv(env), args, state);
  }
  // A `return` ends the function, not its caller: the caller goes on from every path that left the body.
  body(fn, env, state) {
    if (fn.body.type !== "BlockStatement") return this.expr(fn.body, env, state);
    const outer = this.exits;
    this.exits = [];
    for (const st of fn.body.body) if (st.type === "FunctionDeclaration") env.fns.set(st.id.name, st);
    this.block(fn.body.body, env, state);
    const left = state.returned ? this.exits : [...this.exits, cloneState(state)];
    this.exits = outer;
    // Every path threw: the caller does not go on either.
    if (left.length) Object.assign(state, joinAll(left), { returned: false });
  }
  block(statements, env, state) {
    for (const st of statements) {
      if (state.returned) return;
      this.statement(st, env, state);
    }
  }
  statement(st, env, state) {
    if (++this.steps > MAX_STEPS) { this.truncated = true; state.returned = true; return; }
    const handler = STATEMENTS[st.type];
    if (handler) handler(this, st, env, state);
    else for (const c of childNodesOf(st)) this.expr(c, env, state);
  }
  // Two ways on from here; `run` is the part that may not happen.
  maybe(run, state) {
    const taken = cloneState(state);
    run(taken);
    joinInto(state, taken, cloneState(state));
  }
  expr(node, env, state) {
    if (!node || isFnNode(node)) return;
    if (++this.steps > MAX_STEPS) { this.truncated = true; return; }
    if (node.type === "CallExpression" || node.type === "NewExpression") return this.call(node, env, state);
    if (node.type === "LogicalExpression") {
      this.expr(node.left, env, state);
      const settled = decidesAlone(node, env, state);
      if (settled === null) return this.maybe((s) => this.expr(node.right, env, s), state);
      return settled ? undefined : this.expr(node.right, env, state);
    }
    if (node.type === "ConditionalExpression") return branch(this, node, env, state, (n, s) => this.expr(n, env, s));
    if (node.type === "AssignmentExpression") return this.assign(node, env, state);
    if (node.type === "UpdateExpression") forget(writtenNames(node), env, state);
    for (const c of childNodesOf(node)) this.expr(c, env, state);
  }
  assign(node, env, state) {
    this.expr(node.right, env, state);
    const target = node.left;
    if (target.type === "Identifier") return this.remember(target.name, node.operator === "=" ? node.right : null, env, state);
    if (target.type === "MemberExpression" && isThis(target.object, env) && !target.computed && target.property.name.startsWith("$"))
      this.fill(state.attrs, target.property.name.slice(1), node.right, env, state);
  }
  // What a local variable holds from here on; a null `node` is a value the walk cannot tell.
  remember(name, node, env, state) {
    if (node?.type === "ThisExpression") return void env.self.add(name);
    if (isFnNode(unbound(node))) return void env.fns.set(name, unbound(node));
    if (!env.cells.has(name)) env.cells.set(name, {});
    const value = node ? { literal: constantOf(node, env, state), attr: attributeRead(node, env, state), method: handedMethod(node, env, state) } : UNKNOWN_VALUE;
    state.values.set(env.cells.get(name), value);
  }
  // A parameter filled with its own attribute returns what the user sees on the page: nothing to port.
  fill(sets, name, valueNode, env, state) {
    if (name == null || attributeRead(valueNode, env, state) === name) return;
    sets.set(name, { ...UNKNOWN_VALUE, literal: constantOf(valueNode, env, state) });
  }
  call(node, env, state) {
    this.expr(node.callee.type === "MemberExpression" ? node.callee.object : null, env, state);
    for (const a of node.arguments) this.expr(a, env, state);
    if (isFnNode(node.callee)) this.inner(node.callee, literalsOf(node.arguments, env, state).values, env, state);
    else this.effect(node, env, state);
    const event = methodNameOf(node.callee);
    // Handed over only to name the subscription that ends: nothing runs.
    if (UNSUBSCRIBES.has(event)) return;
    for (const fn of callbacksOf(node.arguments, env)) {
      if (SUBSCRIBES.has(event)) this.subscribed(fn, env, state);
      else this.callback(fn, env, state);
    }
  }
  // What a subscription receives runs when the message comes, not on this path, so nothing it does is a fact of the press.
  // The page's method that subscribes is remembered when the function ends the step; a page method handed over by name is
  // found by its own name (`looseCompletions`). A variable may hold another value by then.
  subscribed(node, env, state) {
    const fn = handedFn(node, env);
    if (!fn) return;
    const { completions, other } = this;
    Object.assign(this, { completions: [], other: new Set() });
    const values = [...state.values].map(([cell, v]) => [cell, { ...UNKNOWN_VALUE, method: v.method }]);
    this.inner(fn, [], env, { ...newState(), values: new Map(values) });
    if (this.completions.length) this.subscribers.set(env.frame.name, [...(this.subscribers.get(env.frame.name) || []), ...this.completions]);
    Object.assign(this, { completions, other });
    forget(writtenNames(fn), env, state);
  }
  // A function handed to a call runs after it, with what the call established (`asyncValidate(function () {…})`). It may
  // run several times or not at all, so a variable it writes is unknown inside it and after it, and one that only throws
  // does not end the path of its caller.
  callback(node, env, state) {
    const ran = cloneState(state);
    this.runCallback(node, env, ran);
    if (!ran.returned) Object.assign(state, ran);
  }
  runCallback(node, env, state) {
    const fn = handedFn(node, env);
    if (fn) {
      const written = writtenNames(fn);
      forget(written, env, state);
      this.inner(fn, [], env, state);
      forget(written, env, state);
      return;
    }
    const name = handedMethod(node, env, state);
    if (name && !this.enter(name, [], state)) PLATFORM[name]?.(this, state);
  }
  effect(node, env, state) {
    const path = pathOf(node.callee, env);
    if (!path || node.type === "NewExpression" || onlyBinds(node, env)) return;
    const { nodes, values } = handedOver(node, env, state);
    const local = env.fns.get(path);
    if (local) return this.inner(local, values, env, state);
    if (path === "this.processParameters.push") return this.push(nodes, env, state);
    if (closesPage(path, values)) { state.closes = true; return; }
    const name = ownCallName(node, env) || valueOf(path, env, state).method;
    if (name) this.own(name, nodes, values, env, state);
    else if (isWork(path) && !env.cells.has(path)) this.other.add(path);
  }
  // A call of the page's own method, or of one it inherits from the platform.
  own(name, nodes, values, env, state) {
    if (name === "set") return this.fill(state.attrs, values[0], nodes[1], env, state);
    if (name === "callParent") return this.parent(nodes[0], env, state);
    if (!this.enter(name, values, state)) this.platform(name, state);
  }
  push(nodes, env, state) {
    for (const entry of nodes.filter((a) => a?.type === "ObjectExpression")) {
      const prop = (key) => entry.properties.find((p) => staticPropKey(p) === key)?.value;
      this.fill(state.pushed, stringArg(prop("key"), env, state), prop("value"), env, state);
    }
  }
  // `callParent(arguments)` hands on what this body received, `callParent([a, b])` its own list.
  parent(passed, env, state) {
    const { name, level } = env.frame;
    if (!this.enter(name, listOf(passed, env, state).values, state, level + 1)) this.platform(name, state);
  }
  // A method the page does not declare itself: the platform's.
  platform(name, state) {
    if (PLATFORM[name]) PLATFORM[name](this, state);
    else if (isWork(`this.${name}`)) this.other.add(`this.${name}`);
  }
  // `sent` — the page parameters travel with the completion; `completeExecution` alone sends what was pushed.
  complete(api, state, sent) {
    const literals = (values) => [...values].map(([name, v]) => ({ name, value: v.literal }));
    const attrs = sent === "attributes" || state.sent ? literals(state.attrs) : [];
    const pushed = sent === "attributes" ? [] : [...state.pushed].map(([name, v]) => ({ name, value: v.literal, pushed: true }));
    this.completions.push({ api, validated: state.validated, sent: sent === "attributes" || state.sent || state.pushed.size > 0, record: state.record,
      sets: [...attrs.filter((a) => !pushed.some((p) => p.name === a.name)), ...pushed], written: literals(state.written) });
  }
}

const CLOSING_MESSAGES = new Set(["BackHistoryState", "CloseCard"]);
const closesPage = (path, values) => (path.endsWith("sandbox.publish") && CLOSING_MESSAGES.has(values[0])) || path.endsWith("Router.back");

// What the platform's own methods do to the path. The save runs the page's overrides of its parts, as the platform does.
const PLATFORM = {
  validate: (w, s) => { s.validated = true; },
  asyncValidate: (w, s) => { s.validated = true; },
  saveProcessParameters: (w, s) => { s.sent = true; s.pushed.clear(); },
  acceptProcessElement: (w, s) => w.complete("acceptProcessElement", s, "attributes"),
  completeProcessElement: (w, s) => w.complete("completeProcessElement", s, "attributes"),
  completeProcessElementWithVerification: (w, s) => { s.validated = true; w.complete("completeProcessElementWithVerification", s, "attributes"); },
  cancelProcessElement: (w, s) => w.complete("cancelProcessElement", s, "pushed"),
  completeExecution: (w, s) => w.complete("completeExecution", s, "pushed"),
  save: (w, s) => {
    s.validated = true;
    s.record ??= RECORD.SKIPPED;
    runOrPlatform(w, "saveEntityInChain", s);
    runOrPlatform(w, "onSaved", s);
  },
  saveEntityInChain: (w, s) => runOrPlatform(w, "saveEntity", s),
  saveEntity: (w, s) => { s.record = RECORD.WRITTEN; s.written = new Map(s.attrs); },
  onSaved: () => {},
  onCloseClick: (w, s) => runOrPlatform(w, "onCloseCardButtonClick", s),
  onCloseCardButtonClick: (w, s) => { s.closes = true; },
};
const COMPLETING_API = new Set(["acceptProcessElement", "completeProcessElement", "completeProcessElementWithVerification", "cancelProcessElement", "completeExecution"]);
function runOrPlatform(walk, name, state) {
  if (!walk.enter(name, [], state)) walk.platform(name, state);
}

// The functions a call receives, also inside an array (`callParent([function () {…}, this])`) or an options object.
function callbacksOf(args, env) {
  return args.flatMap((a) => {
    if (a?.type === "ArrayExpression") return callbacksOf(a.elements, env);
    if (a?.type === "ObjectExpression") return callbacksOf(a.properties.map((p) => p.value), env);
    return isFnNode(a) || ["MemberExpression", "CallExpression", "Identifier"].includes(a?.type) ? [a] : [];
  });
}
// `if` / `?:`: one way when the test is a constant on this path, both ways otherwise.
function branch(walk, node, env, state, run) {
  const known = constantOf(node.test, env, state);
  if (typeof known === "boolean") return run(known ? node.consequent : node.alternate, state);
  walk.expr(node.test, env, state);
  const [yes, no] = [cloneState(state), cloneState(state)];
  run(node.consequent, yes);
  run(node.alternate, no);
  if (yes.returned && no.returned) { state.returned = true; return; }
  joinInto(state, yes, no);
}
// Each case starts from the switch itself and from the case above it, when that one does not leave the switch.
function switchCases(walk, st, env, state) {
  walk.expr(st.discriminant, env, state);
  const outer = walk.breaks;
  walk.breaks = [];
  let above = null;
  for (const c of st.cases) {
    const s = above && !above.returned ? mergeStates(state, above) : cloneState(state);
    walk.block(c.consequent, env, s);
    above = s;
  }
  const ends = [...walk.breaks, ...(above && !above.returned ? [above] : []), ...(st.cases.some((c) => !c.test) ? [] : [cloneState(state)])];
  walk.breaks = outer;
  if (!ends.length) { state.returned = true; return; }
  Object.assign(state, joinAll(ends));
}
// `break` ends the case it is in, or the loop; `continue` ends the round of the loop, from a case too. What follows them in
// the loop runs only on the paths that went on, or in another round. So the walk reads on past them with what the path did,
// but not with what it left out: a path that never comes there takes no validation from it. `loop` takes the path itself.
function leaveSwitch(walk, state) {
  walk.breaks.push(cloneState(state));
  state.returned = true;
}
function leaveRound(walk, state) {
  if (!walk.rounds) return;
  walk.rounds.push(cloneState(state));
  state.validated = true;
  if (walk.breaks) leaveSwitch(walk, state);
}
// A body that runs again starts from what the round before it wrote, so what it writes is unknown from the start.
const loop = (walk, st, env, state) => {
  for (const part of [st.init, st.left]) if (part?.type === "VariableDeclaration") walk.statement(part, env, state); else walk.expr(part, env, state);
  forget(writtenNames(st), env, state);
  for (const part of [st.right, st.test]) walk.expr(part, env, state);
  const round = (s) => {
    walk.statement(st.body, env, s);
    if (walk.rounds.length) Object.assign(s, joinAll(s.returned ? walk.rounds : [s, ...walk.rounds]));
    walk.expr(st.update, env, s);
  };
  const { breaks, rounds } = walk;
  Object.assign(walk, { breaks: null, rounds: [] });
  if (st.type === "DoWhileStatement") round(state); else walk.maybe(round, state);
  Object.assign(walk, { breaks, rounds });
};
function tryStatement(walk, st, env, state) {
  const before = cloneState(state);
  walk.statement(st.block, env, state);
  if (st.handler) {
    // The error may come before the block returned, so the handler starts from what held before it.
    const caught = cloneState(state.returned ? before : state);
    walk.statement(st.handler.body, env, caught);
    if (state.returned && caught.returned) state.returned = true;
    else joinInto(state, cloneState(state), caught);
  }
  if (!st.finalizer) return;
  const { returned } = state;
  state.returned = false;
  walk.statement(st.finalizer, env, state);
  state.returned ||= returned;
}
const STATEMENTS = {
  BlockStatement: (w, st, env, s) => w.block(st.body, env, s),
  VariableDeclaration: (w, st, env, s) => {
    for (const d of st.declarations) {
      w.expr(d.init, env, s);
      if (d.id.type !== "Identifier") continue;
      if (d.init || !env.cells.has(d.id.name)) w.remember(d.id.name, d.init, env, s);
    }
  },
  FunctionDeclaration: (w, st, env) => { env.fns.set(st.id.name, st); },
  IfStatement: (w, st, env, s) => branch(w, st, env, s, (n, at) => { if (n) w.statement(n, env, at); }),
  SwitchStatement: switchCases,
  BreakStatement: (w, st, env, s) => (w.breaks && !st.label ? leaveSwitch(w, s) : leaveRound(w, s)),
  ContinueStatement: (w, st, env, s) => leaveRound(w, s),
  LabeledStatement: (w, st, env, s) => w.statement(st.body, env, s),
  ReturnStatement: (w, st, env, s) => { w.expr(st.argument, env, s); w.exits.push(cloneState(s)); s.returned = true; },
  ThrowStatement: (w, st, env, s) => { w.expr(st.argument, env, s); s.returned = true; },
  TryStatement: tryStatement,
  ForStatement: loop, ForInStatement: loop, ForOfStatement: loop, WhileStatement: loop, DoWhileStatement: loop,
};

// ---- what a caller asks -------------------------------------------------------------------------------------------
// The names of the page's members a body mentions.
function mentionsOf(node, out = new Set()) {
  if (node.type === "MemberExpression" && !node.computed) out.add(node.property.name);
  childNodesOf(node).forEach((c) => mentionsOf(c, out));
  return out;
}
// The names the method can lead to at all, by what its code mentions: what a walk that stopped early may have missed.
function namesFrom(code, handler) {
  const seen = new Set();
  const queue = [handler];
  while (queue.length) {
    const name = queue.pop();
    if (seen.has(name)) continue;
    seen.add(name);
    if (name === "save") queue.push("saveEntityInChain", "onSaved");
    for (const body of code.methods.get(name) || []) queue.push(...mentionsOf(body));
  }
  return seen;
}
// What pressing a control bound to `handler` does: `{ completions, closes, onlyCloses, other, subscribers, reached,
// truncated }`. `other` names the calls the reading gives no meaning to; `subscribers` — the page's methods that subscribe
// a function which ends the step; `onlyCloses` — the press closes the page and does nothing else;
// `truncated` — the walk stopped at its limit and may have missed a completing call.
export function pressOf(code, handler) {
  const walk = new Walk(code);
  const state = newState();
  runOrPlatform(walk, handler, state);
  const { closes, record, attrs, pushed } = state;
  const wrote = record === RECORD.WRITTEN || record === RECORD.MIXED;
  const missed = walk.truncated ? namesFrom(code, handler) : new Set();
  return { completions: walk.completions, closes, onlyCloses: closes && !wrote && !walk.other.size && !attrs.size && !pushed.size,
    other: [...walk.other], subscribers: walk.subscribers, reached: new Set([...walk.reached, ...missed]), truncated: [...missed].some((name) => COMPLETING_API.has(name)) };
}
// The page's own methods that end the step, or may, and that no button in `reached` leads to: a list row, a message or a
// menu the page builds in code calls them. A method another such method calls is not listed beside its caller, and one no
// other code names (`isReferenced`) runs for nobody. A method that subscribes a function of its own which ends the step is
// listed with `onMessage`, also when a button leads to it: the press only subscribes, the message ends the step.
export function looseCompletions(code, reached, isReferenced) {
  const ending = [...code.methods.keys()].map((name) => looseEnding(name, pressOf(code, name), reached.has(name))).filter(Boolean);
  const called = new Set(ending.filter((x) => !x.onMessage).flatMap((x) => [...x.press.reached].filter((m) => m !== x.name)));
  return ending.filter((x) => (x.onMessage || !called.has(x.name)) && isReferenced(x.name));
}
function looseEnding(name, press, reached) {
  if (!reached && (press.completions.length || press.truncated)) return { name, press };
  const completions = press.subscribers.get(name);
  return completions ? { name, press: { ...press, completions, truncated: false }, onMessage: true } : null;
}

// The items of a button's menu as its `diff` states them: `[{ caption, click, tag }]`, or `{ builtInCode: "<attribute>" }`
// when the page fills the menu itself. Null when the button has no menu.
export function buttonMenuOf(code, buttonName) {
  for (const diff of code.diffs) {
    for (const op of (diff?.elements || []).filter((n) => n?.type === "ObjectExpression").reverse()) {
      if (literalOf(propOf(op, "name")) !== buttonName) continue;
      const values = propOf(op, "values");
      const items = propOf(propOf(propOf(values, "controlConfig"), "menu") || propOf(values, "menu"), "items");
      if (items?.type === "ArrayExpression") return items.elements.filter((n) => n?.type === "ObjectExpression").map(menuItemOf);
      if (items) return { builtInCode: bindingOf(items) };
    }
  }
  return null;
}
const propOf = (node, key) => (node?.type === "ObjectExpression" ? node.properties.find((p) => staticPropKey(p) === key)?.value ?? null : null);
const bindingOf = (node) => literalOf(node) ?? literalOf(propOf(node, "bindTo"));
const menuItemOf = (node) => ({ caption: bindingOf(propOf(node, "caption")), click: bindingOf(propOf(node, "click")), tag: bindingOf(propOf(node, "tag")) });
