// AST layer of the classic-to-freedom engine. The vendored acorn parser loads here, and only after the vendor
// integrity check passes. The bounded walkers and the define() and expression readers are built on it.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkVendorIntegrity } from "./verify-vendor.mjs";

// Runtime supply-chain gate. parseSchema feeds UNTRUSTED classic bodies to the vendored acorn parser (the AST route
// is chosen over `vm` precisely to deny RCE from a hostile body). CRITICAL: the parser is NOT statically imported —
// a static top-level `import … from "./vendor/acorn…"` is HOISTED and EVALUATED before any module code, so a
// tampered file's module-level payload would run at import time, BEFORE the check. Instead `getAcornParse()` loads
// acorn LAZILY, via `createRequire`, and ONLY AFTER `ensureVendorIntegrity()` has passed — so a tampered/drifted
// bundle is caught and the throw happens BEFORE its bytes are ever evaluated. The parser is vendored as the
// CommonJS build (`vendor/acorn.cjs`), so a plain `require()` loads it SYNCHRONOUSLY on ANY supported Node (no
// `require(esm)` >= 22.12 floor; a dynamic `import()` would have forced parseSchema — and everything above it —
// to become async). This closes the import-time vector while keeping the whole parse pipeline synchronous.
//
// The check itself: verify vendor/ against the pinned provenance before the FIRST parse. Lazy + memoized at the
// PARSE surface — NOT a top-level throw (that fails closed but every importer — mapper, designspec, all goldens —
// would die at import on any integrity hiccup, e.g. a legitimate re-vendor before the pin is bumped). Memoize the
// CHECK RESULT and throw on EVERY call when it failed — never fail open (a prior version stored `false` and threw
// only on the first call, so a caller that caught parse #1 then parsed #2..N on the tampered parser silently).
let __vendorCheck = null;

function ensureVendorIntegrity() {
  if (__vendorCheck === null) __vendorCheck = checkVendorIntegrity(path.join(path.dirname(fileURLToPath(import.meta.url)), "vendor"));
  if (!__vendorCheck.ok) throw new Error("classic-to-freedom engine: vendored parser integrity check FAILED — refusing to parse untrusted input:\n" + __vendorCheck.failures.join("\n"));
  return true;
}

// Test seam (AC1 fail-closed): force or reset the memoized vendor-integrity result so a golden can prove
// the PARSE surface throws on EVERY call when the check failed — not just the first (the fail-open a prior version
// had). Pass a `{ ok, failures, results }` object to force a state, or `null` to restore the real memoized check on
// the next parse. GATED behind `C2F_TEST_SEAM=1`: on the shipped runtime surface (no flag) it is an inert no-op, so
// this control ships NO usable integrity-gate bypass (defense-in-depth — a security gate must not carry its own
// disable switch). The golden runner sets the flag before using it.
export function __setVendorIntegrityForTest(result) {
  if (process.env.C2F_TEST_SEAM !== "1") return; // inert unless the test seam is explicitly enabled
  __vendorCheck = result;
  __acornParse = null;
}

// Lazily load the vendored acorn's `parse` — AFTER the integrity check, so a tampered module's top-level code never
// runs. The CommonJS build (`vendor/acorn.cjs`) loads via a plain synchronous `require()` on ANY supported Node
// (no `require(esm)` floor), keeping parseSchema sync. Memoized: the check + require run once per process.
let __acornParse = null;

export function getAcornParse() {
  if (__acornParse) return __acornParse;
  ensureVendorIntegrity(); // MUST run before the require below — the whole point of the lazy load
  // Defense-in-depth: the gate above passes when every LISTED pin matches, but never asserts that the file we are
  // ABOUT to load (acorn.cjs) is itself one of the verified pins. A tampered provenance.json that DROPPED the
  // acorn.cjs entry would leave the gate green while an unverified parser loads. Require acorn.cjs to be a verified
  // ok-entry before require().
  if (!(__vendorCheck.results || []).some((r) => r.name === "acorn.cjs" && r.ok))
    throw new Error("classic-to-freedom engine: `acorn.cjs` is not a verified entry in vendor/provenance.json — refusing to load an unpinned parser (provenance may be tampered).");
  const acorn = createRequire(import.meta.url)("./vendor/acorn.cjs");
  if (typeof acorn.parse !== "function") throw new Error("classic-to-freedom engine: vendored acorn has no `parse` export");
  __acornParse = acorn.parse;
  return __acornParse;
}

function findDefineCall(ast) {
  for (const st of ast.body)
    if (st.type === "ExpressionStatement" && st.expression.type === "CallExpression"
        && st.expression.callee.type === "Identifier" && st.expression.callee.name === "define")
      return st.expression;
  return null;
}

// The factory's return EXPRESSION — inline `return {…}`, an arrow implicit return, OR `return <expr>` where
// <expr> is an identifier alias / ternary / call. We return the argument NODE (any type) and let the static
// evaluator resolve it over the scope (so `var cfg={…}; return cfg;` resolves), instead of only accepting an
// inline object literal — the old behaviour silently produced an EMPTY page for an aliased/ternary return and
// the gate saw nothing to block. Returns null only when the factory has no return value at all.
function findFactoryReturn(factory) {
  if (factory.body.type !== "BlockStatement") return factory.body;   // arrow implicit return (any expression)
  for (const st of factory.body.body)
    if (st.type === "ReturnStatement" && st.argument) return st.argument;
  return null;
}

// An array literal's elements by position: a string literal's value, null for any other element (or a hole).
export const stringSlots = (arrayNode) => arrayNode.elements.map((el) => (el?.type === "Literal" && typeof el.value === "string" ? el.value : null));

// A `define("Name", [deps], function (…) { … return {…}; })` body as AST nodes — the one reader of the AMD shell,
// shared by `parseSchema` (a page) and the project-conventions GUID index (a constants module). Nothing is
// evaluated. Returns `{ error, deps }` on a body it cannot read (`deps` is what it read before failing), else
// `{ error: null, deps, depSlots, factory, returned }` (`returned` may be null; `depSlots` is the deps array by
// position, a slot that is no string literal null, so it pairs with the factory's parameters). `locations` adds line
// spans to the nodes; `onComment` receives every comment, as acorn reports it.
export function parseDefineModule(src, { locations = false, onComment } = {}) {
  const acornParse = getAcornParse(); // supply-chain gate — checks integrity, THEN loads the parser (never before)
  let ast;
  try { ast = acornParse(String(src ?? ""), { ecmaVersion: "latest", sourceType: "script", allowReturnOutsideFunction: true, locations, onComment }); }
  catch (e) { return { error: "acorn parse failed: " + String(e?.message || e), deps: [] }; }
  const call = findDefineCall(ast);
  if (!call) return { error: "no define() call found", deps: [] };
  const depsNode = call.arguments.find((a) => a.type === "ArrayExpression");
  const depSlots = depsNode ? stringSlots(depsNode) : [];
  const deps = depSlots.filter((d) => d != null);
  const factory = call.arguments.find((a) => a.type === "FunctionExpression" || a.type === "ArrowFunctionExpression");
  const name = call.arguments[0]?.type === "Literal" && typeof call.arguments[0].value === "string" ? call.arguments[0].value : null;
  if (!factory) return { error: "define() has no factory function", deps, name };
  return { error: null, deps, depSlots, name, factory, returned: findFactoryReturn(factory) };
}

// One JavaScript expression as an AST node, or null when the text is not one — a get-page bundle field (`deps`,
// `handlers`, `validators`, `converters`) is the SOURCE of an array or object literal. Nothing is evaluated.
// `locations` adds line spans (the lines of the source as given: the wrapping parenthesis shares its line 1);
// `onComment` receives every comment, as acorn reports it.
export function parseJsExpression(src, { locations = false, onComment } = {}) {
  const acornParse = getAcornParse(); // supply-chain gate — checks integrity, THEN loads the parser (never before)
  try {
    const ast = acornParse("(" + String(src ?? "") + "\n)", { ecmaVersion: "latest", sourceType: "script", locations, onComment });
    return ast.body.length === 1 && ast.body[0].type === "ExpressionStatement" ? ast.body[0].expression : null;
  } catch { return null; }
}

// ---- Per-method BODY FACTS (read the AST, never execute it) ---------------------------------------------
// The engine deliberately does not run schema bodies (see the SECURITY note on the parser). It does not have to:
// acorn already built the AST for every method, so the facts below come from reading it — which framework calls the
// method makes, which attributes it reads and writes, which sandbox messages it publishes/subscribes. They are what
// `categorize()` classifies a method from, and the only thing it may classify from: the plan states a method's
// behaviour from its body, never from its name.
//
// Bounded on purpose: the body is UNTRUSTED, so the walk carries a node budget and a depth cap, and a method that
// exceeds either is reported `truncated: true` (fail-loud) rather than silently half-analysed.
export const MAX_WALK_NODES = 20000;

export const MAX_WALK_DEPTH = 400;

// push every child NODE of `node` onto the walk stack. Generic (every own value that is a node or array of
// nodes) so the walker needs no per-node-type child list to stay complete as the AST shape grows.
const WALK_SKIP_KEYS = new Set(["loc", "range", "start", "end", "type"]);

function pushChildren(node, depth, stack) {
  for (const key of Object.keys(node)) {
    if (WALK_SKIP_KEYS.has(key)) continue;
    const v = node[key];
    if (Array.isArray(v)) {
      for (const el of v) if (el?.type) stack.push([el, depth + 1]);
    } else if (v?.type) stack.push([v, depth + 1]);
  }
}

// The same bounded walk for any other untrusted body (a built Freedom page's handlers): `visit` sees every node once,
// in no particular order, and the result says whether the node budget or the depth cap cut the walk short.
export function walkAstBounded(root, visit) {
  let nodes = 0;
  const stack = [[root, 0]];
  while (stack.length) {
    const [node, depth] = stack.pop();
    if (!node || typeof node !== "object") continue;
    if (++nodes > MAX_WALK_NODES || depth > MAX_WALK_DEPTH) return { truncated: true };
    visit(node);
    pushChildren(node, depth, stack);
  }
  return { truncated: false };
}

// `methods: { … }` facts for one schema body. Empty array when the block is absent or not statically readable —
// the method NAMES still come from the evaluated object, so an unreadable body loses evidence, never members.
// an object-literal property's static key, or null when it is a spread / computed / unreadable key
export function staticPropKey(p) {
  if (p.type === "SpreadElement" || p.computed) return null;
  if (p.key?.type === "Identifier") return p.key.name;
  return p.key == null ? null : String(p.key.value);
}

export const isFnNode = (n) => n?.type === "FunctionExpression" || n?.type === "ArrowFunctionExpression";

// Any function node, a declaration included; and the first and last line of a node parsed with `locations`.
export const isFunction = (n) => isFnNode(n) || n?.type === "FunctionDeclaration";

export const lineOf = (n) => n?.loc?.start?.line ?? 0;

export const endLineOf = (n) => n?.loc?.end?.line ?? lineOf(n);

// Ordered child nodes. Generic (every own value that is a node or array of nodes) so the walk stays complete as
// the AST shape grows.
export function childNodesOf(node) {
  const out = [];
  for (const key of Object.keys(node)) {
    if (WALK_SKIP_KEYS.has(key)) continue;
    const v = node[key];
    if (Array.isArray(v)) { for (const el of v) if (el?.type) out.push(el); }
    else if (v?.type) out.push(v);
  }
  return out;
}
