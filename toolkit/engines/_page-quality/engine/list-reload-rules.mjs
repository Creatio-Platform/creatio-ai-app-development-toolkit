// LIST RELOADS that lose rows: code updates rows with `sdk.Model` and then reloads a list over the same object. The open
// page reads every updated row again by itself. The reload competes with those reads, is aborted, and the list can end
// up with the rows nobody updated. The rule itself is the clio guide `page-schema-code-architecture`; this file finds the
// code that breaks it.
//
// The update and the reload rarely sit in one function, so each function is walked in the order it runs, with the
// functions it calls walked at their call. A branch that leaves the function takes its updates with it. A change made on
// the server (a process, a service call) after the update is a reason to reload, also when only some ways through the
// code make it. What cannot be read is never reported. Nothing is evaluated.
import { childNodesOf, isFunction, lineOf } from "./ast.mjs";
import { memberKey } from "./bundle.mjs";
import { EACH, LOAD_REQUEST, UNKNOWN, argumentOf, literalOf, namesRequest, resolve, unique } from "./reload-rules.mjs";

export const LIST_RELOAD_RULE = "list-reload-after-row-update";

const PROCESS_REQUEST = "crt.RunBusinessProcessRequest";
const SERVER_SERVICES = new Set(["HttpClientService", "ProcessEngineService"]);
// The calls that run the function they get as their first argument before the code goes on.
const IN_PLACE_CALLBACKS = new Set(["map", "forEach", "flatMap", "filter", "find", "some", "every", "reduce", "then", "finally"]);
const LOOPS = new Set(["ForStatement", "ForInStatement", "ForOfStatement", "WhileStatement", "DoWhileStatement"]);
// Limits of the walk from one function. Code past them is not searched.
const MAX_CALL_DEPTH = 8;
const MAX_NODES = 20000;

const DEAD = Object.freeze({ dead: true, updates: Object.freeze([]), cleared: Object.freeze([]) });
const NOTHING = Object.freeze({ ...DEAD, dead: false });

// Every place of the run where a list is reloaded after its rows were updated, as `{ source, line, list, object,
// updatedAt }`: the source and line of the reload, or of the call that leads to it, in the function where the two meet.
// `run` is what `readRun` read. A source's `lists` holds the object of each list data source its pages show.
export function listReloadsAfterUpdate({ read, modules, copied }) {
  if (!read.some((s) => s.calls.some((c) => memberKey(c.node.callee) === "update"))) return [];
  const scopes = new Map(read.flatMap((s) => [...s.scopes]));
  const sourceOf = new Map(read.flatMap((s) => s.functions.map((fn) => [fn, s])));
  const found = new Map();
  const report = (hit) => {
    if (!found.has(hit.node)) found.set(hit.node, new Map());
    if (!found.get(hit.node).has(hit.list)) found.get(hit.node).set(hit.list, hit);
  };
  for (const [fn, source] of sourceOf) {
    if (source.lists.size) new Walk({ scopes, sourceOf, modules, copied, report }).runFunction(NOTHING, { fn, source, parent: null, call: null, inPlace: false, depth: 0 });
  }
  return [...found.values()].flatMap((byList) => [...byList.values()]).map(({ node, ...hit }) => ({ ...hit, line: lineOf(node) }));
}

// The state after code that ran one of several ways: the updates of every way that goes on, without the ones that one
// of them cleared.
function merge(...states) {
  const live = states.filter((s) => !s.dead);
  if (!live.length) return DEAD;
  const cleared = unique(live.flatMap((s) => s.cleared));
  return { dead: false, cleared, updates: unique(live.flatMap((s) => s.updates)).filter((u) => !cleared.includes(u)) };
}

const isModel = (node) => node?.type === "CallExpression" && memberKey(node.callee) === "create" && memberKey(node.callee.object) === "Model";
const isServerService = (node) => node?.type === "NewExpression" && SERVER_SERVICES.has(node.callee.type === "MemberExpression" ? memberKey(node.callee) : node.callee.name);

// One walk from one function. A frame is a function on the way: `{ fn, source, parent, call, inPlace, depth }`, with
// the call that runs it and whether that call only gets the function as a callback. A state is
// `{ dead, updates, cleared }`: whether the code has left the function, the updates made so far, and the ones that a
// change on the server followed.
class Walk {
  constructor(run) {
    Object.assign(this, run);
    this.left = MAX_NODES;
    // The states at each `return` of the function, and at each `break` or `continue` of the loop, being walked.
    this.returns = [];
    this.jumps = [];
    // Every update that a change on the server followed on some way walked so far.
    this.cleared = [];
  }

  // The state after a call of the frame's function: its end and its returns.
  runFunction(state, frame) {
    return this.collect("returns", () => this.collect("jumps", () => this.run(frame.fn.body, state, frame)));
  }

  // The state after code that can also be left through the exits it adds to `this[field]`.
  collect(field, code) {
    const outer = this[field];
    this[field] = [];
    const end = code();
    const after = merge(end, ...this[field]);
    this[field] = outer;
    return after;
  }

  run(node, state, frame) {
    if (!node || state.dead || isFunction(node)) return state;
    this.left -= 1;
    if (this.left < 0) return DEAD;
    if (LOOPS.has(node.type)) return this.runLoop(node, state, frame);
    switch (node.type) {
      case "IfStatement":
      case "ConditionalExpression": {
        const tested = this.run(node.test, state, frame);
        return merge(this.run(node.consequent, tested, frame), this.run(node.alternate, tested, frame));
      }
      case "LogicalExpression": {
        const first = this.run(node.left, state, frame);
        return merge(first, this.run(node.right, first, frame));
      }
      case "TryStatement": return this.runTry(node, state, frame);
      case "SwitchStatement": return this.runSwitch(node, state, frame);
      case "ReturnStatement": return this.leave(this.returns, this.run(node.argument, state, frame));
      case "ThrowStatement": return DEAD;
      case "BreakStatement":
      case "ContinueStatement": return this.leave(this.jumps, state);
      case "CallExpression": return this.runCall(node, state, frame);
      case "ObjectExpression": return this.runObject(node, state, frame);
      default: return this.runAll(childNodesOf(node), state, frame);
    }
  }

  runAll(nodes, state, frame) {
    return nodes.reduce((s, node) => this.run(node, s, frame), state);
  }

  leave(exits, state) {
    exits.push(state);
    return DEAD;
  }

  // One pass over the loop: what a later pass meets from an earlier one is not searched.
  runLoop(node, state, frame) {
    return merge(state, this.collect("jumps", () => this.runAll(childNodesOf(node), state, frame)));
  }

  // The `catch` runs when a call of the `try` failed, so it starts with what was updated before the `try`. A change on
  // the server that the `try` asked for may have been made.
  runTry(node, state, frame) {
    const returned = this.returns.length, clearedBefore = this.cleared.length;
    const tried = this.run(node.block, state, frame);
    const failed = merge(state, { ...NOTHING, cleared: this.cleared.slice(clearedBefore) });
    const after = merge(tried, node.handler ? this.run(node.handler.body, failed, frame) : DEAD);
    if (!node.finalizer) return after;
    // The `finally` also runs on the way out of a `return`, and the code after it does not.
    this.run(node.finalizer, merge(...this.returns.slice(returned)), frame);
    return this.run(node.finalizer, after, frame);
  }

  runSwitch(node, state, frame) {
    const start = this.run(node.discriminant, state, frame);
    const after = this.collect("jumps", () => node.cases.reduce((previous, c) => this.runAll(c.consequent, merge(start, previous), frame), DEAD));
    return node.cases.some((c) => !c.test) ? after : merge(start, after);
  }

  runCall(node, state, frame) {
    const before = this.runAll([node.callee, ...node.arguments], state, frame);
    if (before.dead) return before;
    const method = node.callee.type === "MemberExpression" ? memberKey(node.callee) : null;
    if (method === "update") {
      const updated = this.updatedObject(node, frame);
      if (updated) return { ...before, updates: [...before.updates, { node, frame, ...updated }] };
    }
    if (method && before.updates.length && this.valuesOf(node.callee.object, node, frame).some((v) => isServerService(v.node))) return this.changeOnServer(before);
    const inPlace = IN_PLACE_CALLBACKS.has(method);
    const called = this.valuesOf(inPlace ? node.arguments[0] : node.callee, node, frame).filter((v) => isFunction(v.node));
    const after = called.map((v) => this.runCalled(v.node, inPlace, node, before, frame));
    return after.length ? merge(...after) : before;
  }

  runCalled(fn, inPlace, call, state, frame) {
    if (frame.depth >= MAX_CALL_DEPTH || framesOf(frame).some((f) => f.fn === fn)) return state;
    const after = this.runFunction(state, { fn, source: this.sourceOf.get(fn), parent: frame, call, inPlace, depth: frame.depth + 1 });
    // A callback may run for no element, and a function that always throws goes on only in a `catch`.
    return inPlace ? merge(state, after) : after;
  }

  // A request is judged where the object that is sent is written, not at a literal that is copied into it.
  runObject(node, state, frame) {
    const after = this.runAll(childNodesOf(node), state, frame);
    if (!after.updates.length || !namesRequest(node)) return after;
    const types = this.valuesOf(node, node, frame, ["type"]).map(literalOf);
    if (types.includes(PROCESS_REQUEST)) return this.changeOnServer(after);
    if (types.length === 1 && types[0] === LOAD_REQUEST && !this.copied.has(node)) this.meet(node, after.updates, frame);
    return after;
  }

  changeOnServer(state) {
    this.cleared.push(...state.updates);
    return { dead: false, updates: [], cleared: [...state.cleared, ...state.updates] };
  }

  // ---- what the update and the reload name ----

  // What a node stands for when the frame's calls led to it: resolved terms, each with the frame its value was found in.
  valuesOf(node, owner, frame, path = []) {
    const scope = this.scopes.get(owner);
    return node && scope ? this.settle(resolve(node, path, scope, this.modules), frame) : [];
  }

  // Replaces a parameter by what the call of its function passes.
  settle(terms, frame) {
    return terms.flatMap((term) => {
      if (term.kind !== "param") return [{ ...term, frame }];
      const callee = framesOf(frame).find((f) => f.fn === term.fn);
      if (!callee?.call || callee.inPlace) return [{ ...UNKNOWN, frame }];
      return this.settle(argumentOf(term, { node: callee.call, scope: this.scopes.get(callee.call) }, this.modules), callee.parent);
    });
  }

  // The object whose rows a call of `update` changes and the frames its name was found in, or null when it is
  // not one `sdk.Model` of a known object.
  updatedObject(call, frame) {
    const models = this.valuesOf(call.callee.object, call, frame);
    if (!models.length || !models.every((m) => isModel(m.node))) return null;
    const objects = models.flatMap((m) => this.valuesOf(m.node.arguments[0], m.node, m.frame));
    const names = unique(objects.map(literalOf));
    return names.length === 1 && typeof names[0] === "string" ? { object: names[0], nameFrames: objects.map((o) => o.frame) } : null;
  }

  // The data sources a load request reloads from their first row, each with the frames that decided it. A request that
  // can have `parameters` chooses its rows itself.
  reloadedLists(request, frame) {
    const read = (...path) => this.valuesOf(request, request, frame, path);
    const isMissing = (key) => read(key).every((t) => t.kind === "missing");
    if (!isMissing("parameters")) return [];
    const named = (terms, frames) => terms.map((t) => ({ list: literalOf(t), nameFrames: [t.frame, ...frames] }));
    if (!isMissing("refreshDataConfig")) return named(read("refreshDataConfig", "targetDataSourceNames", EACH), []);
    const loads = read("config", "loadType");
    return loads.every((t) => literalOf(t) === "reload") ? named(read("dataSourceName"), loads.map((t) => t.frame)) : [];
  }

  // Reports a reload of a list whose rows were updated before it, in the innermost function that leads to both, that the
  // names of the list and its object come from, and whose pages show the list over that object.
  meet(request, updates, frame) {
    if (!updates.length) return;
    for (const { list, nameFrames } of this.reloadedLists(request, frame)) {
      for (const update of updates.slice().reverse()) {
        const place = framesOf(frame).find((f) => f.source.lists.get(list) === update.object && framesOf(update.frame).includes(f)
          && [...nameFrames, ...update.nameFrames].every((n) => n.depth >= f.depth));
        if (!place) continue;
        this.report({ source: place.source, node: nodeIn(place, frame, request), list, object: update.object,
          updatedAt: update.frame.source.place(lineOf(update.node)) });
        break;
      }
    }
  }
}

// A frame and the ones that lead to it, the innermost first.
function framesOf(frame) {
  const out = [];
  for (let f = frame; f; f = f.parent) out.push(f);
  return out;
}

// Where `place` leads to a node of `frame`: the node itself, or the call `place` makes on the way to it.
function nodeIn(place, frame, node) {
  return framesOf(frame).find((f) => f.parent === place)?.call ?? node;
}
