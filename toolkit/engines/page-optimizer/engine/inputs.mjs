// Reading what `get-page` and `get-page-hierarchy` left on disk into the input `analyse` takes. A live input is a page folder
// whose `meta.json` carries the editable schema's checksum; a body alone, or a saved bundle, is an offline input: it is analysed
// but nothing derived from it can be written back.
import fs from "node:fs";
import path from "node:path";
import { readJson } from "./runfolder.mjs";
import { splitBody } from "./sections.mjs";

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

// A `.clio-pages`-style folder of client modules: `<Module>.js` files, or `<Module>/body.js`. A body with a page's
// handlers section is a page and is left out.
export function readModuleDir(dir) {
  const out = Object.create(null);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const isDir = entry.isDirectory();
    const name = isDir ? entry.name : entry.name.replace(/\.js$/, "");
    const file = isDir ? path.join(dir, entry.name, "body.js") : path.join(dir, entry.name);
    if (!isDir && !entry.name.endsWith(".js")) continue;
    if (!exists(file)) continue;
    const text = fs.readFileSync(file, "utf8");
    if (!splitBody(text).sections.handlers) out[name] = text;
  }
  return out;
}

// A layer's body was read, the response left it out (unread), or the layer has none (missing).
function layerState(schema, doc) {
  if (typeof schema.body === "string") return "read";
  if (doc.bodiesOmittedForSize) return "unread";
  return schema.hasBody === false ? "missing" : "unread";
}

// The layers of a saved `get-page-hierarchy` response, root first. A layer whose body was left out (`bodiesOmittedForSize`, or a
// metadata-only read) has no `body` and says why in `state`.
export function readLayers(file) {
  const doc = readJson(file);
  const schemas = Array.isArray(doc.schemas) ? doc.schemas : [];
  return schemas
    .map((s) => ({
      name: s.schemaName, schemaUid: s.schemaUId ?? null, packageUid: s.packageUId ?? null, packageName: s.packageName ?? null,
      hierarchyLevel: Number.isInteger(s.hierarchyLevel) ? s.hierarchyLevel : null,
      body: typeof s.body === "string" ? s.body : undefined,
      state: layerState(s, doc),
    }));
}

// The analysis input of one page folder.
export function pageInput(target, { modules = {}, layersFile = null, environment = null } = {}) {
  const folder = readPageFolder(target);
  const schemaName = schemaNameOf(folder);
  const input = { schemaName, environment: environment ?? folder.meta?.baseline?.environmentName ?? null, modules,
    editable: editableOf(folder.meta), resources: folder.bundle?.resources ?? null, capturedAt: folder.meta?.baseline?.capturedAt ?? null,
    layers: layersFile ? readLayers(layersFile) : [], layersRead: Boolean(layersFile) };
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
