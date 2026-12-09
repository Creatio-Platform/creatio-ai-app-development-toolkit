// SDK MEMBERS outside the documented platform surface: an `sdk.*` member or a method of an SDK object that
// `registry/platform-surface.json` (generated from the CDN request registry and the clio-knowledge guides by
// `scripts/build-platform-surface.mjs`) does not list. Noted, never blocking: the SDK list cannot be proven complete.
// A `crt.*` request outside the documented requests is clio's page lint's (`undocumented-platform-api`).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isFunction, lineOf, walkAstBounded } from "./engine.mjs";
import { memberKey } from "./conventions.mjs";

export const SDK_SURFACE_RULE = "undocumented-sdk-member";

const SURFACE_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "registry", "platform-surface.json");
let surfaceCache = null;
// The documented surface: request types, `sdk` members and the methods of each SDK class, as Sets, with the `meta` of
// the generated file (`scripts/build-platform-surface.mjs`).
export function platformSurface() {
  if (!surfaceCache) {
    const raw = JSON.parse(fs.readFileSync(SURFACE_PATH, "utf8"));
    surfaceCache = { meta: raw.meta || null, requests: new Set(raw.requests), sdkMembers: new Set(raw.sdkMembers),
      classMethods: new Map(Object.entries(raw.sdkClassMethods || {}).map(([c, ms]) => [c, new Set(ms)])) };
  }
  return surfaceCache;
}

const finding = (rule, section, line, text, extra = {}) => ({ rule, section, line, text, ...extra });
const unwrapAwait = (n) => (n?.type === "AwaitExpression" ? n.argument : n);
// The function a declaration names: `function f() {}`, `const f = () => {}`.
function namedFunctionsIn(ast) {
  const out = new Map();
  walkAstBounded(ast, (n) => {
    if (n.type === "FunctionDeclaration" && n.id) out.set(n.id.name, n);
    else if (n.type === "VariableDeclarator" && n.id?.type === "Identifier" && isFunction(n.init)) out.set(n.id.name, n.init);
  });
  return out;
}

// Each undocumented `sdk` member and SDK-object method of one source, once per name, noted.
export function undocumentedSdkFindings(ast, section, surface = platformSurface()) {
  const out = new Map();
  const note = (key, line, text) => {
    if (!out.has(key)) out.set(key, finding(SDK_SURFACE_RULE, section, line, text, { advisory: true }));
  };
  const types = sdkObjectTypes(ast);
  walkAstBounded(ast, (n) => {
    if (n.type !== "MemberExpression" || n.object?.type !== "Identifier") return;
    const key = memberKey(n);
    if (n.object.name === "sdk" && key && !surface.sdkMembers.has(key)) {
      note(`sdk ${key}`, lineOf(n), `\`sdk.${key}\` is not a documented SDK member`);
    }
    const cls = types.get(n.object.name);
    const methods = cls && surface.classMethods.get(cls);
    if (methods && key && !methods.has(key)) {
      note(`${cls} ${key}`, lineOf(n), `\`${n.object.name}.${key}\` is not a documented \`sdk.${cls}\` member`);
    }
  });
  return [...out.values()];
}

// The SDK class each name of the source holds: `x = new sdk.C()`, or `x = await f()` where `f` returns one. Two
// rounds carry a type through one helper that builds the object and one that hands it back.
function sdkObjectTypes(ast) {
  const types = new Map();
  const returns = new Map();
  const typeOf = (init) => {
    const e = unwrapAwait(init);
    if (e?.type === "NewExpression" && e.callee?.type === "MemberExpression" && e.callee.object?.name === "sdk") return memberKey(e.callee);
    if (e?.type === "CallExpression" && e.callee?.type === "Identifier") return returns.get(e.callee.name) || null;
    return e?.type === "Identifier" ? types.get(e.name) || null : null;
  };
  const functions = namedFunctionsIn(ast);
  for (let round = 0; round < 2; round += 1) {
    walkAstBounded(ast, (n) => {
      if (n.type === "VariableDeclarator" && n.id?.type === "Identifier" && typeOf(n.init)) types.set(n.id.name, typeOf(n.init));
    });
    for (const [name, fn] of functions) {
      walkAstBounded(fn.body, (n) => { if (n.type === "ReturnStatement" && typeOf(n.argument)) returns.set(name, typeOf(n.argument)); });
    }
  }
  return types;
}
