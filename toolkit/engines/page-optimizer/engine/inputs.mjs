// Reading what `get-page` and `get-page-hierarchy` left on disk into the input `analyse` takes. A live input is a page folder
// whose `meta.json` carries the editable schema's checksum; a body alone, or a saved bundle, is an offline input: it is analysed
// but nothing derived from it can be written back.
import fs from "node:fs";
import path from "node:path";
import { readJson } from "./runfolder.mjs";
import { sameUid } from "./contracts.mjs";
import { isPageBody } from "./sections.mjs";

const exists = (file) => fs.existsSync(file) && fs.statSync(file).isFile();

// The page's `.clio-pages/<Schema>/` folder, or one `body.js`: `{ body, bundle, meta }` (each null when absent).
export function readPageFolder(target) {
  const stat = fs.statSync(target);
  const dir = stat.isDirectory() ? target : path.dirname(target);
  const bodyFile = stat.isDirectory() ? path.join(dir, "body.js") : target;
  const bundleFile = path.join(dir, "bundle.json");
  const metaFile = path.join(dir, "meta.json");
  return {
    dir, bodyFile,
    body: exists(bodyFile) ? fs.readFileSync(bodyFile, "utf8") : null,
    bundle: exists(bundleFile) ? readJson(bundleFile) : null,
    meta: exists(metaFile) ? readJson(metaFile) : null,
  };
}

// A schema name read from a page body must be a plain identifier; anything else is refused without echoing the text.
const IDENTIFIER = /^[A-Za-z_]\w*$/;
function identifierOrNull(value) {
  if (value == null) return null;
  if (!IDENTIFIER.test(value)) throw new Error('the define("...") name in body.js is not an identifier');
  return value;
}

// The schema name of a page folder: its meta, its bundle, the `define("Name"` of its body, then the folder's name.
export function schemaNameOf({ meta, bundle, body, dir }) {
  const fromBody = identifierOrNull(/define\(\s*["']([^"']+)["']/.exec(body || "")?.[1]);
  return meta?.page?.schemaName || bundle?.name || fromBody || path.basename(dir);
}

// The editable schema's identity from `meta.json`'s baseline, or null when the folder holds none (an offline input).
export function editableOf(meta) {
  const b = meta?.baseline;
  if (!b?.checksum) return null;
  return { checksum: b.checksum, schemaUid: b.editableSchemaUId ?? null, exists: b.editableSchemaExists !== false,
    packageUid: meta.page?.packageUId ?? null, packageName: meta.page?.packageName ?? null, modifiedOn: b.modifiedOn ?? null };
}

// A `.clio-pages`-style folder of client modules: `<Module>.js` files, or `<Module>/body.js`. The body of a page
// is left out, one with no handlers or with a marker that is not paired too.
export function readModuleDir(dir) {
  const out = Object.create(null);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const isDir = entry.isDirectory();
    const name = isDir ? entry.name : entry.name.replace(/\.js$/, "");
    const file = isDir ? path.join(dir, entry.name, "body.js") : path.join(dir, entry.name);
    if (!isDir && !entry.name.endsWith(".js")) continue;
    if (!exists(file)) continue;
    const text = fs.readFileSync(file, "utf8");
    if (!isPageBody(text)) out[name] = text;
  }
  return out;
}

// A layer's body was read, the response left it out (unread), or the layer has none (missing).
function layerState(schema, doc) {
  if (typeof schema.body === "string") return "read";
  if (doc.bodiesOmittedForSize) return "unread";
  return schema.hasBody === false ? "missing" : "unread";
}

// Why a saved `get-page-hierarchy` response does not hold the page's whole chain, or null when it does: the read failed, or the
// response is one page of a longer chain. The chain always holds the page itself, so an empty one is no answer either.
function chainProblem(doc) {
  if (doc?.success !== true) return `the hierarchy was not read: ${doc?.error || "the answer does not say it succeeded"}`;
  const count = Array.isArray(doc.schemas) ? doc.schemas.length : 0;
  if (!count) return "the hierarchy answer holds no layer";
  const total = Number.isInteger(doc.totalCount) ? doc.totalCount : count;
  if (doc.hasMore || doc.offset || total !== count) return `the hierarchy answer holds ${count} layer(s) of a longer chain (offset ${doc.offset || 0}, ${total} in all)`;
  return null;
}

// A saved `get-page-hierarchy` response: `layers`, root first, and `problem`, why they are not the whole chain (null when they
// are). A layer whose body was left out (`bodiesOmittedForSize`, or a metadata-only read) has no `body` and says why in `state`.
export function readLayers(file) {
  const doc = readJson(file);
  const schemas = Array.isArray(doc?.schemas) ? doc.schemas : [];
  const layers = schemas
    .map((s) => ({
      name: s.schemaName, schemaUid: s.schemaUId ?? null, packageUid: s.packageUId ?? null, packageName: s.packageName ?? null,
      hierarchyLevel: Number.isInteger(s.hierarchyLevel) ? s.hierarchyLevel : null,
      body: typeof s.body === "string" ? s.body : undefined,
      state: layerState(s, doc),
    }));
  return { layers, problem: chainProblem(doc) };
}

// Is a layer of the hierarchy the page itself? Its editable layer by its schema UId; an offline input, which has none, by its text.
const isPageLayer = (layer, editable, body) => (editable ? sameUid(layer.schemaUid, editable.schemaUid) : layer.body === body);

// The analysis input of one page folder.
export function pageInput(target, { modules = {}, layersFile = null, environment = null } = {}) {
  const folder = readPageFolder(target);
  const schemaName = schemaNameOf(folder);
  const editable = editableOf(folder.meta);
  const chain = layersFile ? readLayers(layersFile) : { layers: [], problem: null };
  const input = { schemaName, environment: environment ?? folder.meta?.baseline?.environmentName ?? null, modules,
    editable, resources: folder.bundle?.resources ?? null, capturedAt: folder.meta?.baseline?.capturedAt ?? null,
    layers: chain.layers.filter((layer) => !isPageLayer(layer, editable, folder.body)),
    layersRead: Boolean(layersFile) && chain.problem === null, layersProblem: chain.problem };
  if (folder.body != null) input.body = folder.body;
  else if (folder.bundle) input.entry = bundleEntryOf(folder.bundle, schemaName);
  else throw new Error(`no body.js or bundle.json in ${folder.dir}`);
  return { input, folder };
}

// A saved bundle as the entry the shared lint reads: its sections are source strings already.
function bundleEntryOf(bundle, schemaName) {
  const entry = { schemaName };
  for (const key of ["deps", "args", "viewConfig", "viewModelConfig", "modelConfig", "handlers", "validators", "converters", "resources"]) {
    if (bundle[key] != null) entry[key] = typeof bundle[key] === "string" || key === "resources" ? bundle[key] : JSON.stringify(bundle[key]);
  }
  return entry;
}
