// The runtime check around a write: whether opening the page changes data, and whether the page opened after the write is as
// healthy as it was before. The check itself is `page-smoke` (a no-click open in a browser); this module decides when it may run
// and what its two answers mean.
import { isFnNode, parseJsExpression, staticPropKey, walkAstBounded } from "../../classic-to-freedom-migration/engine/ast.mjs";
import { splitBody } from "./sections.mjs";

const WRITE_CALL = /^(save|create|update|delete|remove|insert|execute|executeRequest|saveAll)$/;
const OPEN_REQUESTS = new Set(["crt.HandleViewModelInitRequest", "crt.LoadDataRequest", "crt.HandleViewModelResumeRequest"]);

// Does opening the page run code that writes? A handler of an open-time request that calls something that saves, creates,
// updates or deletes. `evidence` names each such call with its request; `unknown` is true when a handler could not be read, in
// which case the answer is not no.
export function classifyOpenEffects(body) {
  const section = splitBody(body).sections.handlers;
  if (!section) return { writesOnOpen: false, evidence: [], unknown: false };
  const ast = parseJsExpression(section.text);
  if (!ast || ast.type !== "ArrayExpression") return { writesOnOpen: false, evidence: [], unknown: true };
  const evidence = [];
  let unknown = false;
  for (const entry of ast.elements) {
    if (entry?.type !== "ObjectExpression") { unknown = true; continue; }
    if (entry.properties.some((p) => staticPropKey(p) === null)) unknown = true;
    const valueOf = (name) => entry.properties.find((p) => staticPropKey(p) === name)?.value;
    const request = valueOf("request");
    const handler = valueOf("handler");
    if (!handler) continue;
    if (request?.type !== "Literal") { unknown = true; continue; }
    if (!OPEN_REQUESTS.has(request.value)) continue;
    if (!isFnNode(handler)) { unknown = true; continue; }
    const walk = walkAstBounded(handler, (n) => {
      if (n.type !== "CallExpression") return;
      const callee = n.callee?.type === "MemberExpression" && !n.callee.computed ? n.callee.property?.name : null;
      if (callee && WRITE_CALL.test(callee)) evidence.push({ request: request.value, call: callee });
    });
    if (walk.truncated) unknown = true;
  }
  return { writesOnOpen: evidence.length > 0, evidence, unknown };
}

// May the page be opened for the check? An open that does not write needs nothing; one that writes (or may) needs the developer's
// authorization and a record made for testing.
export function openCheckAllowed(classification, authorization) {
  if (!classification.writesOnOpen && !classification.unknown) return { allowed: true };
  if (authorization?.authorized === true && typeof authorization.testRecordId === "string" && authorization.testRecordId) return { allowed: true, recordId: authorization.testRecordId };
  return { allowed: false, reason: classification.writesOnOpen
    ? "opening the page runs a write (" + classification.evidence.map((e) => `${e.call} in ${e.request}`).join(", ") + "); the developer must authorize it and name a record made for testing"
    : "a handler that runs on open could not be read, so opening the page may write; the developer must authorize it and name a record made for testing" };
}

// Is the page after the write as healthy as it was before: ready, and no console error the baseline did not have?
export function compareRuntime(baseline, after) {
  if (!baseline || baseline.ready !== true) return { ok: false, reason: "there is no healthy baseline captured before the write" };
  if (!after || after.ready !== true) return { ok: false, reason: "the page is not ready after the write" };
  const known = new Set((baseline.consoleErrors || []).map(String));
  const added = (after.consoleErrors || []).map(String).filter((e) => !known.has(e));
  return added.length ? { ok: false, reason: `the page logs ${added.length} console error(s) it did not log before: ${added[0].slice(0, 120)}` } : { ok: true };
}
