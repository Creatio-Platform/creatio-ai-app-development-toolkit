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
//   - `record`     — "written" when the path saved the record, "skipped" when the page overrides the record save to do
//                    nothing (Classic never wrote the record, so the Freedom button must not send a save);
//   - `sets`       — the parameters the code fills before it, with the value when it is a literal.
//
// The reading is static and bounded: nothing is executed. A branch on a parameter whose value the caller passes as a
// literal is followed one way (`completeProcess(true)`); any other branch is followed both ways and a fact holds only
// when it holds on both.
//
// Pure functions: no I/O.

import { calleePath, childNodesOf, isFnNode, schemaNodesOf, staticPropKey } from "./engine.mjs";

// The platform's own card pages. Their methods are described by `PLATFORM` below instead of being followed: they run
// long asynchronous chains, and what matters of them is whether they validate, save the record or close the page.
const PLATFORM_PAGES = new Set(["BasePageV2", "BaseEntityPage", "BaseModulePageV2", "BasePage", "BaseSchemaViewModel", "BaseViewModel"]);
export const PROCESS_MIXIN = "CustomProcessPageV2Utilities";
export const RECORD = Object.freeze({ WRITTEN: "written", SKIPPED: "skipped" });
const MAX_CALL_DEPTH = 24;
const MAX_STEPS = 20000;

// One page's code: its schema layers from the base up, each with its method nodes. `platform` marks a layer that is
// described rather than followed.
export function pageCodeOf(layers) {
  const read = (layers || []).filter((l) => typeof l?.src === "string" && !PLATFORM_PAGES.has(l.moduleName))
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
const newState = () => ({ validated: false, sent: false, record: null, attrs: new Map(), pushed: new Map(), closes: false, returned: false });
const cloneState = (s) => ({ ...s, attrs: new Map(s.attrs), pushed: new Map(s.pushed) });
const sameValue = (a, b) => a?.literal === b?.literal && !!a === !!b;
// A parameter filled on one branch only, or with another value on each, is filled with a value only the page knows.
function mergeSets(a, b) {
  const out = new Map();
  for (const name of new Set([...a.keys(), ...b.keys()])) out.set(name, sameValue(a.get(name), b.get(name)) ? a.get(name) : { literal: null });
  return out;
}
// Two branches meeting again. A branch that returned does not reach what follows.
function joinInto(target, a, b) {
  if (a.returned || b.returned) return void Object.assign(target, a.returned ? b : a);
  Object.assign(target, { validated: a.validated && b.validated, sent: a.sent || b.sent, record: a.record || b.record,
    attrs: mergeSets(a.attrs, b.attrs), pushed: mergeSets(a.pushed, b.pushed), closes: a.closes || b.closes, returned: false });
}

// ---- the walk -------------------------------------------------------------------------------------------------------
// `env` is what one function body can see: the literal arguments its caller passed (`params`), its local variables,
// the names that stand for `this`, its local functions, and the frame (`name`, `level`, `args`) `callParent` continues
// from.
const newEnv = (frame, params = new Map()) => ({ frame, params, vars: new Map(), self: new Set(), fns: new Map() });
const innerEnv = (env) => ({ ...env, params: new Map(env.params) });

const literalOf = (node) => (node?.type === "Literal" && ["string", "number", "boolean"].includes(typeof node.value) ? node.value : null);
// The page attribute an expression reads: `this.get("X")`, `this.$X`, a local that holds it, or its `.value`.
function attributeRead(node, env) {
  if (node?.type === "Identifier") return env.vars.has(node.name) ? env.vars.get(node.name).attr ?? null : null;
  if (node?.type === "LogicalExpression") return attributeRead(node.left, env);
  if (node?.type === "ConditionalExpression") {
    const [a, b] = [attributeRead(node.consequent, env), attributeRead(node.alternate, env)];
    return a === b ? a : null;
  }
  if (node?.type === "MemberExpression" && !node.computed && node.property.name === "value") return attributeRead(node.object, env);
  if (node?.type === "MemberExpression" && !node.computed && isThis(node.object, env) && node.property.name.startsWith("$")) return node.property.name.slice(1);
  if (node?.type === "CallExpression" && ownCallName(node, env) === "get") return stringArg(node.arguments[0], env);
  return null;
}
const isThis = (node, env) => node?.type === "ThisExpression" || (node?.type === "Identifier" && env.self.has(node.name));
// A string argument: a literal, or a parameter the caller passed as one.
function stringArg(node, env) {
  const value = constantOf(node, env);
  return typeof value === "string" ? value : null;
}
function constantOf(node, env) {
  if (node?.type === "Identifier") return env.params.has(node.name) ? env.params.get(node.name) : env.vars.get(node.name)?.literal ?? null;
  if (node?.type === "UnaryExpression" && node.operator === "!") {
    const inner = constantOf(node.argument, env);
    return typeof inner === "boolean" ? !inner : null;
  }
  if (node?.type === "LogicalExpression" && decidesAlone(node, env)) return node.operator === "||";
  return literalOf(node);
}
// Whether the left side of `&&` / `||` settles the whole expression, so its right side never runs; null when the left
// side is not a constant the caller passed.
function decidesAlone(node, env) {
  const left = constantOf(node.left, env);
  return typeof left === "boolean" && node.operator !== "??" ? left === (node.operator === "||") : null;
}
// The callee as a dotted path whose root is `this` when a local stands for it. `.call` / `.apply` name the same method.
function pathOf(node, env) {
  const path = calleePath(node);
  if (!path) return null;
  const [root, ...rest] = path.split(".");
  if (rest.length > 1 && ["call", "apply"].includes(rest.at(-1))) rest.pop();
  return [env.self.has(root) ? "this" : root, ...rest].join(".");
}
// The page method a call names (`this.<name>(…)`), or null.
function ownCallName(node, env) {
  const m = /^this\.([\w$]+)$/.exec(pathOf(node.callee, env) || "");
  return m ? m[1] : null;
}
// The page method an argument hands over uncalled: `this.onDone`, `this.onDone.bind(this)`.
function handedMethod(node, env) {
  if (node?.type === "CallExpression" && (calleePath(node.callee) || "").endsWith(".bind")) return handedMethod(node.callee.object, env);
  return node?.type === "MemberExpression" && !node.computed && isThis(node.object, env) ? node.property.name : null;
}

class Walk {
  completions = [];
  stack = [];
  reached = new Set(); // the page's methods the walk entered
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
    const key = `${name}@${level}`;
    if (this.stack.includes(key)) return true;
    if (this.stack.length >= MAX_CALL_DEPTH) { this.truncated = true; return true; }
    const fn = bodies[level];
    if (!isFnNode(fn)) return true; // assigned from elsewhere (`Ext.emptyFn`): replaces the method and does nothing here
    const params = new Map();
    fn.params.forEach((p, i) => { if (p.type === "Identifier") params.set(p.name, args[i] ?? null); });
    this.stack.push(key);
    this.body(fn, newEnv({ name, level, args }, params), state);
    this.stack.pop();
    return true;
  }
  // A function's own body: its `return` ends the function, not the caller.
  body(fn, env, state) {
    if (fn.body.type !== "BlockStatement") return this.expr(fn.body, env, state);
    this.block(fn.body.body, env, state);
    state.returned = false;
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
      const settled = decidesAlone(node, env);
      if (settled === null) return this.maybe((s) => this.expr(node.right, env, s), state);
      return settled ? undefined : this.expr(node.right, env, state);
    }
    if (node.type === "ConditionalExpression") return branch(this, node, env, state, (n, s) => this.expr(n, env, s));
    if (node.type === "AssignmentExpression") return this.assign(node, env, state);
    for (const c of childNodesOf(node)) this.expr(c, env, state);
  }
  assign(node, env, state) {
    this.expr(node.right, env, state);
    const target = node.left;
    if (target.type === "Identifier") remember(target.name, node.right, env);
    else if (target.type === "MemberExpression" && isThis(target.object, env) && !target.computed && target.property.name.startsWith("$"))
      this.fill(state.attrs, target.property.name.slice(1), node.right, env);
  }
  // A parameter filled with its own attribute returns what the user sees on the page: nothing to port.
  fill(sets, name, valueNode, env) {
    if (name == null || attributeRead(valueNode, env) === name) return;
    sets.set(name, { literal: constantOf(valueNode, env) });
  }
  call(node, env, state) {
    this.expr(node.callee.type === "MemberExpression" ? node.callee.object : null, env, state);
    for (const a of node.arguments) this.expr(a, env, state);
    this.effect(node, env, state);
    // A method handed to a subscription runs when the message comes, not on this path.
    const later = /\.(?:subscribe|on)$/.test(pathOf(node.callee, env) || "");
    for (const fn of callbacksOf(node.arguments)) if (!later || isFnNode(fn)) this.callback(fn, env, state);
  }
  // A function handed to a call runs after it, with what the call established (`asyncValidate(function () {…})`).
  callback(fn, env, state) {
    if (isFnNode(fn)) return void this.body(fn, innerEnv(env), state);
    const name = handedMethod(fn, env);
    if (name) this.enter(name, [], state);
  }
  effect(node, env, state) {
    const path = pathOf(node.callee, env);
    if (!path) return;
    const local = env.fns.get(path);
    if (local) return void this.body(local, innerEnv(env), state);
    if (/^this\.processParameters\.push$/.test(path)) return this.push(node, env, state);
    if (CLOSES_PAGE(path, node, env)) { state.closes = true; return; }
    const name = ownCallName(node, env);
    if (!name) return;
    if (name === "set") return this.fill(state.attrs, stringArg(node.arguments[0], env), node.arguments[1], env);
    if (name === "callParent") return this.parent(node.arguments[0], env, state);
    if (!this.enter(name, node.arguments.map((a) => constantOf(a, env)), state)) this.platform(name, state);
  }
  push(node, env, state) {
    for (const entry of node.arguments.filter((a) => a.type === "ObjectExpression")) {
      const prop = (key) => entry.properties.find((p) => staticPropKey(p) === key)?.value;
      this.fill(state.pushed, stringArg(prop("key"), env), prop("value"), env);
    }
  }
  // `callParent(arguments)` hands on what this body received, `callParent([a, b])` its own list.
  parent(passed, env, state) {
    const { name, level, args } = env.frame;
    const own = passed?.type === "ArrayExpression" ? passed.elements.map((a) => constantOf(a, env)) : [];
    const handed = passed?.type === "Identifier" && passed.name === "arguments" ? args : own;
    if (!this.enter(name, handed, state, level + 1)) this.platform(name, state);
  }
  // A method the page does not declare itself: the platform's.
  platform(name, state) {
    PLATFORM[name]?.(this, state);
  }
  // `sent` — the page parameters travel with the completion; `completeExecution` alone sends what was pushed.
  complete(api, state, sent) {
    const filled = new Map([...(sent === "attributes" || state.sent ? state.attrs : []), ...(sent === "attributes" ? [] : state.pushed)]);
    this.completions.push({ api, validated: state.validated, sent: sent === "attributes" || state.sent || state.pushed.size > 0, record: state.record,
      sets: [...filled].map(([param, v]) => ({ name: param, value: v.literal })) });
  }
}

const closingMessages = new Set(["BackHistoryState", "CloseCard"]);
const CLOSES_PAGE = (path, node, env) => (path.endsWith("sandbox.publish") && closingMessages.has(stringArg(node.arguments[0], env)))
  || path.endsWith("Router.back");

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
    s.record = RECORD.SKIPPED;
    runOrPlatform(w, "saveEntityInChain", s);
    runOrPlatform(w, "onSaved", s);
  },
  saveEntityInChain: (w, s) => runOrPlatform(w, "saveEntity", s),
  saveEntity: (w, s) => { s.record = RECORD.WRITTEN; },
  onCloseClick: (w, s) => runOrPlatform(w, "onCloseCardButtonClick", s),
  onCloseCardButtonClick: (w, s) => { s.closes = true; },
};
function runOrPlatform(walk, name, state) {
  if (!walk.enter(name, [], state)) walk.platform(name, state);
}

// The functions a call receives, also inside an array (`callParent([function () {…}, this])`) or an options object.
function callbacksOf(args) {
  return args.flatMap((a) => {
    if (a.type === "ArrayExpression") return callbacksOf(a.elements.filter(Boolean));
    if (a.type === "ObjectExpression") return callbacksOf(a.properties.map((p) => p.value).filter(Boolean));
    return isFnNode(a) || a.type === "MemberExpression" || a.type === "CallExpression" ? [a] : [];
  });
}
function remember(name, init, env) {
  if (init?.type === "ThisExpression") env.self.add(name);
  else if (isFnNode(init)) env.fns.set(name, init);
  else env.vars.set(name, { literal: literalOf(init), attr: attributeRead(init, env) });
}
// `if` / `?:`: one way when the test is a constant the caller passed, both ways otherwise.
function branch(walk, node, env, state, run) {
  const known = constantOf(node.test, env);
  if (typeof known === "boolean") return run(known ? node.consequent : node.alternate, state);
  walk.expr(node.test, env, state);
  const [yes, no] = [cloneState(state), cloneState(state)];
  run(node.consequent, yes);
  run(node.alternate, no);
  if (yes.returned && no.returned) { state.returned = true; return; }
  joinInto(state, yes, no);
}
function switchCases(walk, st, env, state) {
  walk.expr(st.discriminant, env, state);
  const ends = st.cases.map((c) => {
    const s = cloneState(state);
    walk.block(c.consequent, env, s);
    return s;
  });
  if (!st.cases.some((c) => !c.test)) ends.push(cloneState(state));
  const reached = ends.filter((s) => !s.returned);
  if (!reached.length) { state.returned = true; return; }
  const joined = reached.reduce((a, b) => { const out = cloneState(a); joinInto(out, a, b); return out; });
  Object.assign(state, joined);
}
const loop = (walk, st, env, state) => {
  for (const part of [st.init, st.test, st.left, st.right]) if (part?.type === "VariableDeclaration") walk.statement(part, env, state); else walk.expr(part, env, state);
  walk.maybe((s) => walk.statement(st.body, env, s), state);
};
const STATEMENTS = {
  BlockStatement: (w, st, env, s) => w.block(st.body, env, s),
  VariableDeclaration: (w, st, env, s) => {
    for (const d of st.declarations) {
      w.expr(d.init, env, s);
      if (d.id.type === "Identifier") remember(d.id.name, d.init, env);
    }
  },
  FunctionDeclaration: (w, st, env) => { env.fns.set(st.id.name, st); },
  IfStatement: (w, st, env, s) => branch(w, st, env, s, (n, at) => { if (n) w.statement(n, env, at); }),
  SwitchStatement: switchCases,
  ReturnStatement: (w, st, env, s) => { w.expr(st.argument, env, s); s.returned = true; },
  ThrowStatement: (w, st, env, s) => { w.expr(st.argument, env, s); s.returned = true; },
  TryStatement: (w, st, env, s) => {
    w.statement(st.block, env, s);
    if (st.handler) w.maybe((at) => w.statement(st.handler.body, env, at), s);
    if (st.finalizer) w.statement(st.finalizer, env, s);
  },
  ForStatement: loop, ForInStatement: loop, ForOfStatement: loop, WhileStatement: loop, DoWhileStatement: loop,
};

// ---- what a caller asks -------------------------------------------------------------------------------------------
// What pressing a control bound to `handler` does: `{ completions, closes, reached, truncated }`.
export function pressOf(code, handler) {
  const walk = new Walk(code);
  const state = newState();
  runOrPlatform(walk, handler, state);
  return { completions: walk.completions, closes: state.closes, reached: walk.reached, truncated: walk.truncated };
}
// The page's own methods that end the step and that no button in `reached` leads to: a list row, a message or a menu
// the page builds in code calls them. A method another such method calls is not listed beside its caller, and one no
// other code names (`isReferenced`) runs for nobody.
export function looseCompletions(code, reached, isReferenced) {
  const ending = [...code.methods.keys()].filter((m) => !reached.has(m)).map((name) => ({ name, press: pressOf(code, name) }))
    .filter((x) => x.press.completions.length);
  const called = new Set(ending.flatMap((x) => [...x.press.reached].filter((m) => m !== x.name)));
  return ending.filter((x) => !called.has(x.name) && isReferenced(x.name));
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
