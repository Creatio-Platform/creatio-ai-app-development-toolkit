// Contracts of the Freedom page optimizer: the identities (artifact, finding, proposal) and the three documents a run
// writes (`findings.json`, `proposals.json`, `approvals.json`). `contracts.schema.json` is the written form of the
// documents; `validateDocument` checks a document against it with the small subset of JSON Schema it uses.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CONTRACT_VERSION = 1;
export const SEVERITIES = Object.freeze(["high", "medium", "low", "info"]);
export const TIERS = Object.freeze(["mechanical", "guided", "structural", "report-only"]);
// The tiers whose proposals carry an edit the developer can approve and this skill can write.
export const APPLICABLE_TIERS = Object.freeze(["mechanical", "guided"]);
export const PROPOSAL_STATUSES = Object.freeze(["proposed", "approved", "applied", "applied-check-pending", "skipped", "failed", "stale"]);
// The statuses of a proposal whose edits are in the page: the page is rebuilt from the snapshot with them.
export const APPLIED_STATUSES = Object.freeze(["applied", "applied-check-pending"]);
// Exit codes of the analysis CLI: no finding of severity medium or higher, findings, unreadable input.
export const EXIT = Object.freeze({ clean: 0, unreadable: 1, findings: 2 });

export const sha256 = (text) => createHash("sha256").update(String(text ?? ""), "utf8").digest("hex");
export const shortHash = (...parts) => sha256(parts.join("\u0000")).slice(0, 16);

// The identity of one artifact (a page layer or a client module): its kind, name and schema UId. An artifact whose UId is
// not known (an offline input) is keyed by kind and name alone.
export const artifactKey = ({ kind, name, schemaUid }) => (schemaUid ? `${kind}:${name}:${schemaUid}` : `${kind}:${name}`);

// Are two schema UIds the same one? Their letters may be written in either case; a UId that is not known is no other's.
export const sameUid = (a, b) => Boolean(a) && Boolean(b) && String(a).toLowerCase() === String(b).toLowerCase();

// The text a finding is identified by: its code with runs of white space collapsed, so reformatting does not change an id.
export const normalizeSnippet = (text) => String(text ?? "").replace(/\s+/g, " ").trim();

// `id` = hash(rule, artifact identity, normalized snippet, occurrence index of that snippet in the artifact).
export const findingId = ({ rule, artifact, snippet, occurrence }) => shortHash(rule, artifact, normalizeSnippet(snippet), occurrence);

// The hash of a proposal's concrete change: the edits in order, each as artifact, offsets and replacement text.
export const diffHashOf = (edits) => shortHash(JSON.stringify((edits || []).map((e) => [e.artifact, e.start, e.end, e.text])));

// Strings in code-unit order, the order `Array#sort` gives with no comparator, independent of the locale.
export function byCodeUnit(a, b) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

// The key of a proposal across recomputations: its rule, its findings and the artifacts it touches.
export const proposalKey = ({ rule, findingIds, artifacts }) => shortHash(rule, [...findingIds].sort(byCodeUnit).join(","), (artifacts || []).map((a) => a.key).sort(byCodeUnit).join(","));

const SCHEMA_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "contracts.schema.json");
let schemaCache = null;
export const contractSchema = () => (schemaCache ||= JSON.parse(fs.readFileSync(SCHEMA_PATH, "utf8")));

// ---- validation (the subset of JSON Schema the contracts use) ----

function typeOf(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return Number.isInteger(v) ? "integer" : typeof v;
}
const typeMatches = (want, v) => want === typeOf(v) || (want === "number" && typeof v === "number") || (want === "integer" && Number.isInteger(v));

function checkObject(schema, value, at, root, errors) {
  const properties = schema.properties || {};
  for (const key of schema.required || []) if (!(key in value)) errors.push(`${at}: missing \`${key}\``);
  for (const [key, sub] of Object.entries(properties)) if (key in value) check(sub, value[key], `${at}.${key}`, root, errors);
  if (schema.additionalProperties !== false) return;
  for (const key of Object.keys(value)) if (!(key in properties)) errors.push(`${at}: unknown \`${key}\``);
}

function checkBounds(schema, value, at, errors) {
  if (typeof value === "string" && schema.minLength && value.length < schema.minLength) errors.push(`${at}: shorter than ${schema.minLength}`);
  if (typeof value === "number" && schema.minimum !== undefined && value < schema.minimum) errors.push(`${at}: below ${schema.minimum}`);
}

function check(schema, value, at, root, errors) {
  if (schema.$ref) return check(resolveRef(root, schema.$ref), value, at, root, errors);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${at}: ${JSON.stringify(value)} is not one of ${schema.enum.join(", ")}`);
  if (schema.const !== undefined && value !== schema.const) errors.push(`${at}: must be ${JSON.stringify(schema.const)}`);
  if (schema.type) {
    const types = [schema.type].flat();
    if (!types.some((t) => typeMatches(t, value))) { errors.push(`${at}: expected ${types.join(" or ")}, got ${typeOf(value)}`); return; }
  }
  const type = typeOf(value);
  if (type === "object") checkObject(schema, value, at, root, errors);
  if (type === "array" && schema.items) value.forEach((item, i) => check(schema.items, item, `${at}[${i}]`, root, errors));
  checkBounds(schema, value, at, errors);
}

function resolveRef(root, ref) {
  return ref.replace(/^#\//, "").split("/").reduce((node, key) => node?.[key], root);
}

// `{ ok, errors }` for a document of kind `findings`, `proposals` or `approvals`.
export function validateDocument(kind, doc) {
  const root = contractSchema();
  const schema = root.$defs?.[kind];
  if (!schema) return { ok: false, errors: [`unknown document kind \`${kind}\``] };
  const errors = [];
  check(schema, doc, kind, root, errors);
  return { ok: errors.length === 0, errors };
}
