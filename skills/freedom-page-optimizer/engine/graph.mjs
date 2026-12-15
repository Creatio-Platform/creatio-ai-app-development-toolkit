// The dependency graph of one page: the client modules it imports, the modules those import in turn, and how each edge is
// known. A node is read (its source was available), missing (the stand has no such schema) or unreadable (it exists and
// could not be read); an edge is
//   static      a string literal in the `define()` dependency list,
//   dynamic     a slot of the list that is not a string literal (its target is not known),
//   text        the list is not an array literal, so its names were taken from the text,
//   convention  `<PageSchema>Module`, which exists on the stand though the page does not import it,
//   platform    a package of the platform (`@creatio-devkit/common`), never a schema.
import { MODULE_SCHEMA_NAME } from "../../classic-to-freedom-migration/engine/bundle.mjs";
import { parseDefineModule, parseJsExpression, stringSlots } from "../../classic-to-freedom-migration/engine/ast.mjs";
import { bundleDeps } from "../../classic-to-freedom-migration/engine/bundle.mjs";

export const MAX_GRAPH_NODES = 200;

// The slots of a `deps` source: `{ kind, name }` per slot, `static`, `dynamic` or `text`.
export function slotsOfDeps(source) {
  if (source == null) return [];
  const node = parseJsExpression(String(source));
  if (node?.type === "ArrayExpression") {
    return stringSlots(node).map((name) => (typeof name === "string" ? { kind: "static", name } : { kind: "dynamic", name: null }));
  }
  return (bundleDeps({ deps: source }) ?? []).map((name) => ({ kind: "text", name }));
}

// `readBody(name)` answers `{ state: "read", text }`, `{ state: "missing" }` or `{ state: "unreadable", reason }`.
export function dependencyGraph(entry, readBody, { schemaName = null, maxNodes = MAX_GRAPH_NODES } = {}) {
  const root = schemaName || entry?.schemaName || "page";
  const nodes = new Map([[root, { name: root, kind: "page", state: "read" }]]);
  const edges = [];
  const queue = [];
  const link = (from, slot) => {
    if (slot.name == null) { edges.push({ from, to: null, kind: slot.kind }); return; }
    const kind = MODULE_SCHEMA_NAME.test(slot.name) ? slot.kind : "platform";
    edges.push({ from, to: slot.name, kind });
    if (nodes.has(slot.name)) return;
    if (kind === "platform") { nodes.set(slot.name, { name: slot.name, kind: "platform", state: "read" }); return; }
    if (nodes.size >= maxNodes) { nodes.set(slot.name, { name: slot.name, kind: "module", state: "unread" }); return; }
    nodes.set(slot.name, { name: slot.name, kind: "module", state: "unread" });
    queue.push(slot.name);
  };
  for (const slot of slotsOfDeps(entry?.deps)) link(root, slot);
  const conventional = `${root}Module`;
  if (!nodes.has(conventional) && readBody) {
    const probe = readBody(conventional);
    if (probe?.state === "read") link(root, { kind: "convention", name: conventional });
  }
  while (queue.length) {
    const name = queue.shift();
    const node = nodes.get(name);
    const got = readBody ? readBody(name) : { state: "unreadable", reason: "no reader" };
    node.state = got?.state || "unreadable";
    if (got?.reason) node.reason = got.reason;
    if (node.state !== "read") continue;
    node.text = got.text;
    const mod = parseDefineModule(got.text);
    if (mod.error) { node.state = "unreadable"; node.reason = String(mod.error); delete node.text; continue; }
    const slots = Array.isArray(mod.depSlots) ? mod.depSlots.map((n) => (typeof n === "string" ? { kind: "static", name: n } : { kind: "dynamic", name: null })) : [];
    for (const slot of slots) link(name, slot);
  }
  return { nodes: [...nodes.values()].map((n) => { const node = { ...n }; delete node.text; return node; }), edges, texts: new Map([...nodes.values()].filter((n) => n.text != null).map((n) => [n.name, n.text])) };
}

// The graph as the plain object `findings.json` carries (no module text).
export const graphDocumentOf = ({ nodes, edges }) => ({ nodes, edges });
