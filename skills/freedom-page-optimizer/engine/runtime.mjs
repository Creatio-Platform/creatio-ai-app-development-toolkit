// The runtime check around a write: whether opening the page changes data, and whether the page opened after the write is as
// healthy as it was before. The check itself is `page-smoke` (a no-click open in a browser); this module decides when it may run
// and what its two answers mean.
import { childNodesOf, isFnNode, isFunction, parseJsExpression, staticPropKey, walkAstBounded } from "../../_page-quality/engine/ast.mjs";
import { sameUid } from "./contracts.mjs";
import { declaredNames } from "./scopes.mjs";
import { splitBody } from "./sections.mjs";

// The methods that write, by name: those of the platform's SDK (a view model, a model, a transaction, system settings, the process
// engine, HTTP) and the names a wrapper of them usually has.
const WRITE_CALLS = new Set([
  "save", "saveAll", "create", "insert", "update", "updateMany", "delete", "remove",
  "insertInTransaction", "updateInTransaction", "deleteInTransaction", "commit",
  "execute", "executeRequest", "executeProcess", "executeProcessByName", "completeExecuting", "post", "put", "patch",
]);
// Requests that write when a handler sends them on through the handler chain (`HandlerChainService.instance.process(...)`).
const WRITE_REQUESTS = /^crt\.(Save|Delete|RunBusinessProcess|CopyRecord|CreateRecord|UpdateRecord)\w*Request$/;
// Platform requests that only read, open or show something. Any other one that is not in `WRITE_REQUESTS` may write.
const READ_REQUESTS = new Set([
  "crt.CancelRecordChangesRequest", "crt.ClosePageRequest", "crt.CloseSidebarRequest", "crt.CopyClipboardRequest", "crt.CopyInputToClipboardRequest",
  "crt.GetSidebarStateRequest", "crt.HideSidebarNotificationMarkRequest", "crt.LoadDataRequest", "crt.OpenLookupPageRequest", "crt.OpenPageRequest",
  "crt.OpenSelectionWindowRequest", "crt.OpenSidebarRequest", "crt.ShowDialogRequest", "crt.ShowSidebarNotificationMarkRequest",
]);
const OPEN_REQUESTS = new Set([
  "crt.HandleViewModelInitRequest", "crt.LoadDataRequest", "crt.HandleViewModelResumeRequest", "crt.HandleViewModelAttributeChangeRequest",
]);
const PLATFORM_DEP = "@creatio-devkit/";

// The names the page's factory binds to the platform's own module (`@creatio-devkit/*`): a handler may call through them, and
// what it calls is read by its name. Null when the factory's dependencies or arguments cannot be read.
function platformNames(sections) {
  const deps = sections.deps && parseJsExpression(sections.deps.text);
  if (deps?.type !== "ArrayExpression" || !sections.args) return null;
  const names = sections.args.text.replace(/[()]/g, "").split(",").map((n) => n.trim());
  const out = new Set();
  deps.elements.forEach((el, i) => {
    if (el?.type === "Literal" && typeof el.value === "string" && el.value.startsWith(PLATFORM_DEP) && names[i]) out.add(names[i]);
  });
  return out;
}

// The name a call goes by: `x.save()`, `x["save"]()`, or null for a bare function. `undefined` when it cannot be read.
function calledMember(callee) {
  if (callee?.type !== "MemberExpression") return null;
  if (!callee.computed) return callee.property?.name ?? undefined;
  return callee.property?.type === "Literal" && typeof callee.property.value === "string" ? callee.property.value : undefined;
}

// Built-in functions a bare call may name that only convert or build a value, so they cannot write.
const PURE_GLOBALS = new Set([
  "Number", "String", "Boolean", "BigInt", "Symbol", "Date", "parseInt", "parseFloat", "isNaN", "isFinite",
  "encodeURIComponent", "decodeURIComponent", "encodeURI", "decodeURI", "structuredClone",
]);
// The names a handler may use without binding them: the pure built-ins and the built-in objects that read, convert or build values.
const SAFE_GLOBALS = new Set([
  ...PURE_GLOBALS, "undefined", "NaN", "Infinity", "Math", "JSON", "Object", "Array", "Promise", "console",
  "Map", "Set", "WeakMap", "WeakSet", "RegExp", "Error", "TypeError", "RangeError", "Intl",
]);

// The names of the functions the handler itself defines (`function f() {}`, `const f = () => {}`): their bodies are inside the
// handler, so the walk already reads every call they make.
function localFunctionNames(handler) {
  const names = new Set();
  walkAstBounded(handler, (n) => {
    const declaresFunction = n.type === "FunctionDeclaration" && n.id?.name;
    const bindsFunction = n.type === "VariableDeclarator" && n.id?.type === "Identifier" && isFnNode(n.init);
    if (declaresFunction || bindsFunction) names.add(n.id.name);
  });
  return names;
}

// Can a call that is not a member call be read? A function written in place or one the handler defines is read by the walk, a
// pure built-in cannot write; anything else (a destructured or aliased name, a parameter) may.
function bareCallReadable(callee, localFns) {
  if (isFnNode(callee)) return true;
  return callee?.type === "Identifier" && (localFns.has(callee.name) || PURE_GLOBALS.has(callee.name));
}

// The request type a `process(...)` call sends: the `type` of an object written in place, or `undefined` when it cannot be read.
function sentRequestType(arg) {
  if (arg?.type !== "ObjectExpression") return undefined;
  const type = arg.properties.find((p) => staticPropKey(p) === "type")?.value;
  return type?.type === "Literal" && typeof type.value === "string" ? type.value : undefined;
}

// Calls that run another function under a name of their own (`ctx.save.call(ctx)`): what they run is not read by its name.
const INDIRECT_CALLS = new Set(["call", "apply", "bind"]);

// Is a call the SDK's static `Model.create("Contact")`? It builds the model of an entity and writes nothing.
function buildsModel(callee, platform) {
  const owner = callee.object;
  return calledMember(callee) === "create" && calledMember(owner) === "Model" && owner.object.type === "Identifier" && platform.has(owner.object.name);
}

// What one call does on open: `write` names a call that writes, `unknown` says it cannot be told. A request sent through the
// handler chain is answered by a handler this walk does not follow, so it may write unless it is known to only read.
function callEffect(call, localFns, platform) {
  const member = calledMember(call.callee);
  if (member === undefined) return { unknown: true };
  if (member === null) return { unknown: !bareCallReadable(call.callee, localFns) };
  if (buildsModel(call.callee, platform)) return {};
  if (WRITE_CALLS.has(member)) return { write: member };
  if (INDIRECT_CALLS.has(member)) return { unknown: true };
  if (member !== "process") return {};
  const sent = sentRequestType(call.arguments[0]);
  if (sent === undefined) return { unknown: true };
  if (WRITE_REQUESTS.test(sent)) return { write: `process(${sent})` };
  return { unknown: !READ_REQUESTS.has(sent) };
}

const KEYED_NODES = new Set(["Property", "MethodDefinition", "PropertyDefinition"]);
const LABELLED_NODES = new Set(["LabeledStatement", "BreakStatement", "ContinueStatement"]);

// The identifiers under `n` that name no variable: property and method keys, member names after a dot, labels.
function markNotReferences(n, notReference) {
  if (n.type === "MemberExpression" && !n.computed) notReference.add(n.property);
  else if (KEYED_NODES.has(n.type) && !n.computed) notReference.add(n.key);
  else if (LABELLED_NODES.has(n.type) && n.label) notReference.add(n.label);
  else if (n.type === "MetaProperty") { notReference.add(n.meta); notReference.add(n.property); }
}

// The names a handler uses that it does not bind itself, each looked up through the functions around it: a value or helper of the
// factory, a module the page imports, a global. `this` counts as one: it is not the handler's.
function outsideNames(handler) {
  const scopeOf = new Map([[handler, []]]);
  const notReference = new WeakSet();
  const outside = new Set();
  const walk = walkAstBounded(handler, (n) => {
    let scope = scopeOf.get(n) || [];
    if (isFunction(n)) scope = [...scope, new Set(declaredNames(n))];
    markNotReferences(n, notReference);
    if (n.type === "ThisExpression") outside.add("this");
    else if (n.type === "Identifier" && !notReference.has(n) && !scope.some((names) => names.has(n.name))) outside.add(n.name);
    for (const child of childNodesOf(n)) scopeOf.set(child, scope);
  });
  return { outside, truncated: walk.truncated === true };
}

// The writes one open-time handler makes, and whether it does something that cannot be read: a call it cannot follow, or a name
// bound outside it other than the platform's module and a safe built-in (a factory-level helper, an alias of one, an import).
function handlerEffects(handler, request, platform) {
  const evidence = [];
  const localFns = localFunctionNames(handler);
  let unknown = false;
  const walk = walkAstBounded(handler, (n) => {
    if (n.type !== "CallExpression") return;
    const effect = callEffect(n, localFns, platform);
    if (effect.write) evidence.push({ request, call: effect.write });
    if (effect.unknown) unknown = true;
  });
  const names = outsideNames(handler);
  const foreign = [...names.outside].some((name) => !platform.has(name) && !SAFE_GLOBALS.has(name));
  return { evidence, unknown: unknown || foreign || walk.truncated === true || names.truncated };
}

// One entry of the handlers array: the writes its handler makes when it handles an open-time request.
function entryEffects(entry, platform) {
  const none = (unknown) => ({ evidence: [], unknown });
  if (entry?.type !== "ObjectExpression") return none(true);
  const unreadableKey = entry.properties.some((p) => staticPropKey(p) === null);
  const valueOf = (name) => entry.properties.find((p) => staticPropKey(p) === name)?.value;
  const request = valueOf("request");
  const handler = valueOf("handler");
  if (!handler) return none(unreadableKey);
  if (request?.type !== "Literal") return none(true);
  if (!OPEN_REQUESTS.has(request.value)) return none(unreadableKey);
  if (!isFnNode(handler)) return none(true);
  const effects = handlerEffects(handler, request.value, platform);
  return { evidence: effects.evidence, unknown: unreadableKey || effects.unknown };
}

// Does opening the page run code that writes? A handler of an open-time request that calls something that saves, creates,
// updates or deletes. `evidence` names each such call with its request; `unknown` is true when a handler could not be read, calls
// a function by a bare name it does not define itself, sends a request that is not known to only read through the handler chain,
// or uses a name it does not bind (other than the platform's module and safe built-ins), in which case the answer is not no.
export function classifyOpenEffects(body) {
  const { sections } = splitBody(body);
  const section = sections.handlers;
  if (!section) return { writesOnOpen: false, evidence: [], unknown: false };
  const ast = parseJsExpression(section.text);
  if (ast?.type !== "ArrayExpression") return { writesOnOpen: false, evidence: [], unknown: true };
  const platform = platformNames(sections);
  const evidence = [];
  let unknown = platform === null;
  for (const entry of ast.elements) {
    const effects = entryEffects(entry, platform ?? new Set());
    evidence.push(...effects.evidence);
    if (effects.unknown) unknown = true;
  }
  return { writesOnOpen: evidence.length > 0, evidence, unknown };
}

// What opening the page may do across its whole handler chain: the editable body and every parent layer, whose handlers run on
// open too. A parent layer counts as read only when the analysis read its body and `currentLayers` (the hierarchy read again
// before the page is opened: `[{ schemaUid, sourceHash }]`) still has it with the same hash; a chain that was not read, a layer
// that was not read, changed or is missing now, or a layer in `currentLayers` the analysis did not have, makes the answer not no.
// The hierarchy also holds the page's own editable layer: `body` is what that layer is now, so it is no parent.
export function chainOpenEffects(body, findings, currentLayers) {
  const own = classifyOpenEffects(body);
  const evidence = [...own.evidence];
  const reasons = own.unknown ? ["a handler of the editable layer that runs on open could not be read"] : [];
  const layers = (findings?.artifacts || []).filter((a) => a.kind === "layer");
  const reread = Array.isArray(currentLayers);
  const ownUid = findings?.artifacts?.find((a) => a.kind === "page")?.schemaUid;
  const parentsNow = reread ? currentLayers.filter((x) => !sameUid(x.schemaUid, ownUid)) : null;
  if (findings?.page?.layersRead !== true) reasons.push("the parent layers of the page were not read, so their open-time handlers cannot be told");
  else if (!reread) reasons.push("the parent layers were not read again before the page is opened, so they may have changed");
  for (const layer of layers) collectLayerEffects(layer, parentsNow, evidence, reasons);
  if (reread) {
    const known = new Set(layers.map((l) => l.schemaUid));
    for (const extra of parentsNow.filter((x) => !known.has(x.schemaUid))) reasons.push(`parent layer ${extra.name || extra.schemaUid} joined the chain after the analysis, so its open-time handlers were not read`);
  }
  return { writesOnOpen: evidence.length > 0, evidence, unknown: reasons.length > 0, reasons };
}

function collectLayerEffects(layer, currentLayers, evidence, reasons) {
  const current = currentLayers ? currentLayers.find((x) => x.schemaUid === layer.schemaUid) : null;
  if (layer.readState !== "read" || !layer.openEffects) reasons.push(`the body of parent layer ${layer.name} was not read`);
  else if (currentLayers && current?.sourceHash !== layer.sourceHash) reasons.push(`parent layer ${layer.name} changed since the analysis, or is no longer in the chain`);
  if (!layer.openEffects) return;
  evidence.push(...layer.openEffects.evidence.map((e) => ({ ...e, layer: layer.name })));
  if (layer.openEffects.unknown) reasons.push(`a handler of parent layer ${layer.name} that runs on open could not be read`);
}

// May the page be opened for the check? Every check opens a record the developer designated for testing, whatever
// the classifier says; an open that writes (or may) needs the developer's authorization as well.
export function openCheckAllowed(classification, authorization) {
  const recordId = typeof authorization?.testRecordId === "string" && authorization.testRecordId ? authorization.testRecordId : null;
  const mayWrite = classification.writesOnOpen || classification.unknown;
  if (recordId && (!mayWrite || authorization.authorized === true)) return { allowed: true, recordId };
  if (!mayWrite) return { allowed: false, reason: "every runtime check opens a designated test record, and the developer has not named one (runtimeAuthorization.testRecordId)" };
  return { allowed: false, reason: classification.writesOnOpen
    ? "opening the page runs a write (" + classification.evidence.map((e) => `${e.call} in ${e.request}`).join(", ") + "); the developer must authorize it and name a record made for testing"
    : `${classification.reasons?.[0] || "a handler that runs on open could not be read"}, so opening the page may write; the developer must authorize it and name a record made for testing` };
}

// One console error as the comparison sees it: `page-smoke` reports `{ kind, text, url }` (and a count), so two errors are the
// same when they say the same thing at the same address, however many times it was logged.
export function errorKey(error) {
  if (error === null || typeof error !== "object") return String(error);
  const text = error.text ?? error.message ?? "";
  return JSON.stringify([error.kind ?? null, String(text), error.url ?? null]);
}

const errorText = (error) => (error !== null && typeof error === "object" ? String(error.text ?? error.message ?? errorKey(error)) : String(error));

// Is the page after the write as healthy as it was before: ready, and no console error the baseline did not have?
export function compareRuntime(baseline, after) {
  if (baseline?.ready !== true) return { ok: false, reason: "there is no healthy baseline captured before the write" };
  if (after?.ready !== true) return { ok: false, reason: after?.error ? String(after.error) : "the page is not ready after the write" };
  const known = new Set((baseline.consoleErrors || []).map(errorKey));
  const added = (after.consoleErrors || []).filter((e) => !known.has(errorKey(e)));
  return added.length ? { ok: false, reason: `the page logs ${added.length} console error(s) it did not log before: ${errorText(added[0]).slice(0, 120)}` } : { ok: true };
}
