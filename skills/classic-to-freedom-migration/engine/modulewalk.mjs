// Reachability over the client modules a page calls: which module functions a handler's calls lead to, through the
// module's own functions and through the modules it imports. A read of the source text, never an evaluation.
import { IDENT, NOT_A_MEMBER, NOT_IN_WORD, calledIn, codeOnly, reEsc } from "./sourcetext.mjs";
import { MODULE_SCHEMA_NAME, moduleShape } from "./bundle.mjs";

// The members of `name` that `code` calls (`name.fn(…)`), `name` not itself a member of something else.
const calledMembers = (code, name) => [...code.matchAll(new RegExp(String.raw`${NOT_IN_WORD}${NOT_A_MEMBER}${reEsc(name)}\s*\.\s*(${IDENT})\s*\(`, "g"))].map((m) => m[1]);

// The module functions `code` calls through `imports` (dependency -> local name: a page's `ctx.aliases`, or a
// module's own `imports`), as `{ module, fn, via }`, `via` the spelling used (the local name or the schema name). Only
// a dependency a `reads/modules/<schema>.js` file can exist for is followed (never `@creatio-devkit/common`).
export function moduleCallsIn(code, imports) {
  return [...(imports || [])].filter(([module]) => MODULE_SCHEMA_NAME.test(module)).flatMap(([module, alias]) =>
    [alias, module].filter(Boolean).flatMap((via) => calledMembers(code, via).map((fn) => ({ module, fn, via }))));
}

// What each filed module defines and imports, parsed once per payload; null for a module that does not parse.
const MODULE_SHAPES = new WeakMap();

function moduleShapeOf(ctx, module) {
  if (!MODULE_SHAPES.has(ctx.modules)) MODULE_SHAPES.set(ctx.modules, new Map());
  const cache = MODULE_SHAPES.get(ctx.modules);
  if (!cache.has(module)) cache.set(module, moduleShape(ctx.modules.get(module)));
  return cache.get(module);
}

// THE MODULE FUNCTIONS A PAGE'S CALLS REACH, page -> module -> module. From the `starts` (calls a handler makes), each
// function's bodies lead on to the module's own functions it calls and to the functions of the modules the module
// imports that it calls through their local names. Each `Module.fn` is walked once, so an import cycle (A imports B,
// B imports A) ends. `visit(module, fn, bodies)` is asked of every function reached (`bodies` undefined when the
// module's source is not filed, empty when the module does not define `fn`); the first truthy answer ends the walk.
// Returns `{ hit, path, missing }`: `path` the calls from a start to the hit, `missing` the modules reached whose
// source the payload does not carry.
export function walkModuleCalls(ctx, starts, visit) {
  const from = new Map();
  const missing = new Set();
  const queue = [];
  const enqueue = (call, prev) => {
    const key = `${call.module}.${call.fn}`;
    if (from.has(key)) return;
    from.set(key, { call, prev });
    queue.push(key);
  };
  for (const call of starts) enqueue(call, null);
  for (const key of queue) {
    const { call } = from.get(key);
    if (!ctx.modules.has(call.module)) missing.add(call.module);
    const { shape, bodies } = functionBodiesOf(ctx, call);
    if (visit(call.module, call.fn, bodies)) return { hit: true, path: callPath(from, key), missing: [...missing] };
    for (const next of calleesOf(shape, call.module, bodies)) enqueue(next, key);
  }
  return { hit: false, path: [], missing: [...missing] };
}

// The module's shape and the bodies of `call.fn` in it: `bodies` undefined when the module's source is not filed,
// empty when the module does not parse or does not define the function.
function functionBodiesOf(ctx, call) {
  if (!ctx.modules.has(call.module)) return { shape: null, bodies: undefined };
  const shape = moduleShapeOf(ctx, call.module);
  return { shape, bodies: shape?.functions.get(call.fn) || [] };
}

// The calls `bodies` make: to the functions of their own `module` (bare, or as `this.fn(…)` from a method of the
// module's returned object; `other.fn(…)` is another object's method), and through the module's imports to others.
const calledOwn = (code, fn) => calledIn(code, fn, true) || calledIn(code, `this.${fn}`, true);

function calleesOf(shape, module, bodies) {
  if (!shape) return [];
  return (bodies || []).map(codeOnly).flatMap((code) => [
    ...[...shape.functions.keys()].filter((fn) => calledOwn(code, fn)).map((fn) => ({ module, fn, via: null })),
    ...moduleCallsIn(code, shape.imports),
  ]);
}

function callPath(from, key) {
  const path = [];
  for (let k = key; k; k = from.get(k).prev) path.unshift(from.get(k).call);
  return path;
}
