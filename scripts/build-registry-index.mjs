#!/usr/bin/env node
// Build the engine's VENDORED COMPONENT INDEX from the CDN component registries, and check it against them.
//
// WHY a vendored index exists at all. The migration engine (`migrate.mjs`) is a plain Node CLI: it has no MCP
// client and no network, so it cannot call clio's `get-component-info`, and CI has no stand to ask — yet the
// mapping table's every `componentType` and every `propMap` key has to be checked against the real component
// contract on every PR. So the check reads a file: this index in the repo (offline, deterministic), which a real
// migration run can OVERRIDE with the target stand's own registry export.
//
// WHY it is an INDEX and not the registries themselves. The full per-version registries are 410-835 KB each
// and roughly 80% of that is prose `description` text this check never reads. The index keeps the parts a check
// can act on — which components exist IN WHICH VERSIONS, their input and output names, each input's
// type/values/default/deprecation — and drops the prose.
//
// WHY THE PER-VERSION RECORD matters more than any single snapshot. The registry carries far fewer components at
// 8.3.0 than at `latest`: validating a mapping row against `latest` alone green-lights a target that does not exist on
// an 8.3 stand and fails to render there. So every component and every input records WHICH versions it appears in,
// and the validator can answer "exists, but not on the version you are migrating to".
//
// SOURCES. One of:
//   --cdn [--base <url>]  the published registries, `<base><version>/ComponentRegistry.json` (default base
//                         `https://academy.creatio.com/api/mcp/`, the one clio's component tools read). The versions
//                         are the ones the current index records plus every newer one the CDN answers for (see
//                         `discoverVersions`), since the CDN publishes no version list. `--retire <v>[,<v>…]` leaves
//                         recorded versions out on purpose; without it, a recorded version the CDN does not serve
//                         aborts the run rather than produce an index missing it.
//   --src <dir>           an offline directory of `<version>/ComponentRegistry.json` files (a static-files checkout).
// Neither is needed to run the engine or the suites: only to REGENERATE the index when the registries move.
//
//   node scripts/build-registry-index.mjs --cdn
//   node scripts/build-registry-index.mjs --src ~/Projects/static-files-mcp
//
// CHECK. `--check [--base <url>]` regenerates nothing: it fetches every recorded version and compares its SHA-256
// with `meta.sources`, and probes for versions the index does not carry. Exit 1 when a recorded registry changed or answers 404, or
// an unindexed version exists; the report names the way out (`--cdn`, or for a 404 a restored registry or `--retire`).
// An unreachable CDN, an error status or a 2xx body that is not a component registry is a NOT CHECKED warning and
// exit 0, so a network outage or a maintenance page never reads as a stale index nor as a confirmed-fresh one.
//
// VERSION ENCODING. A component or input records its versions as a BITMASK over `meta.versions` (every bit set =
// every indexed version), not as an array of strings: with ~1600 inputs the string arrays cost 462 KB against
// 218 KB for the masks, for the same information. `meta.versions` is the only place a version name is spelled out.
//
// The `meta` block records which source files were read and their SHA-256, so a regenerated index states what it
// came from. That is provenance, not tamper-proofing: this file is DATA the engine reads, never code it executes,
// so it does not carry the executable-vendor threat model that `verify-vendor.mjs` addresses for the parser.
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bySemver, isSemver, warnNotChecked } from "./lib/scheduled-check.mjs";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "skills", "classic-to-freedom-migration",
  "engine", "registry", "component-index.json");
export const CDN_BASE = "https://academy.creatio.com/api/mcp/";
// The taxonomy fields, carried verbatim when a component publishes them. Only a small minority of components do, which is
// why a Tier-C ranking cannot rest on them alone — the index records what exists rather than implying coverage.
const TAXONOMY = ["category", "synonyms", "useCases", "whenToUse", "whenNotToUse", "appliesToCustomEntities", "entityCouplingNote"];
// Per-input metadata a check can act on. `description` is deliberately excluded (prose, ~80% of the bytes).
const INPUT_META = ["type", "values", "default", "deprecated", "deprecationReason"];
// Per-output metadata. Outputs are events, not typed props, so there is no `type`/`values`/`default` to carry —
// only deprecation, mirroring the input side.
const OUTPUT_META = ["deprecated", "deprecationReason"];

const parts = (v) => v.split(".").map(Number);
const sha256 = (raw) => createHash("sha256").update(raw).digest("hex");

// Version names oldest first with `latest` last, anything else dropped. The order IS the bitmask's bit order, so it
// must be stable: re-ordering it would silently re-interpret every mask already written.
export function sortVersions(names) {
  const semver = [...new Set(names)].filter(isSemver).sort(bySemver);
  return names.includes("latest") ? [...semver, "latest"] : semver;
}

// The versions that would follow `version`: its next patch, next minor and next major.
export function nextVersions(version) {
  const [major, minor, patch] = parts(version);
  return [`${major}.${minor}.${patch + 1}`, `${major}.${minor + 1}.0`, `${major + 1}.0.0`];
}

// Why `raw` is not a component registry, or null when it is: a JSON object whose `components` is an array of entries
// that each name a `componentType`. A 2xx answer can still be a maintenance or fallback page, and its bytes must
// never be hashed as a registry nor counted as a published version.
export function registryShapeIssue(raw) {
  let reg;
  try { reg = JSON.parse(raw.toString("utf8")); } catch { return "body is not JSON"; }
  if (!Array.isArray(reg?.components)) return "no `components` array";
  if (!reg.components.every((c) => typeof c?.componentType === "string")) return "a component has no `componentType`";
  return null;
}

// One registry from the CDN: `found` with its bytes, `absent` on a 404 (the CDN does not publish that version), or
// `error` with the reason (any other status, a 2xx body that is not a registry, a network failure) — an error is
// never read as absent nor as found.
export async function fetchRegistry(version, fetchFn = fetch, base = CDN_BASE) {
  try {
    const res = await fetchFn(`${base}${version}/ComponentRegistry.json`);
    if (res.status === 404) return { status: "absent", reason: "HTTP 404" };
    if (!res.ok) return { status: "error", reason: `HTTP ${res.status}` };
    const raw = Buffer.from(await res.arrayBuffer());
    const issue = registryShapeIssue(raw);
    if (issue) return { status: "error", reason: `HTTP ${res.status} but not a component registry: ${issue}` };
    return { status: "found", raw };
  } catch (e) {
    return { status: "error", reason: e.cause?.code || e.message };
  }
}

// Every semver version the CDN answers for beyond `known`. With no version list to read, it probes the next
// patch of each major.minor line's newest version, the next minor of each major's newest version and the next
// major of the newest overall, and probes again from each version it finds. Returns the found versions (with their
// bytes) and the probes that failed.
export async function discoverVersions(known, fetchFn = fetch, base = CDN_BASE) {
  // `present` holds the versions that exist (known or found) and alone drives the next probes; `probed` only keeps a
  // version from being fetched twice, so an absent probe such as the next major never counts as the newest version.
  const present = known.filter(isSemver);
  const probed = new Set(present);
  const found = [], errors = [];
  const probe = () => {
    const sorted = [...present].sort(bySemver);
    const newestOf = (key) => [...new Map(sorted.map((v) => [key(parts(v)), v])).values()];
    const out = [
      ...newestOf(([major, minor]) => `${major}.${minor}`).map((v) => nextVersions(v)[0]),
      ...newestOf(([major]) => major).map((v) => nextVersions(v)[1]),
    ];
    if (sorted.length) out.push(nextVersions(sorted.at(-1))[2]);
    return [...new Set(out)].filter((v) => !probed.has(v));
  };
  // The candidates of a round are independent, so they are fetched together; the round's finds drive the next
  // round's candidates, so rounds run one after another until a round has no candidate left.
  const round = async () => {
    const candidates = probe();
    if (!candidates.length) return;
    candidates.forEach((v) => probed.add(v));
    const results = await Promise.all(candidates.map((v) => fetchRegistry(v, fetchFn, base)));
    results.forEach((r, i) => {
      const version = candidates[i];
      if (r.status === "found") { found.push({ version, raw: r.raw }); present.push(version); }
      else if (r.status === "error") errors.push({ version, reason: r.reason });
    });
    await round();
  };
  await round();
  return { found, errors };
}

// Compare a recorded index (`meta`) with the CDN: the recorded versions whose registry changed, those the CDN does
// not publish (it answered, with a 404), the versions the CDN has that the index lacks, and the versions that could
// not be checked (no answer, or an error status).
export async function checkIndex(meta, fetchFn = fetch, base = CDN_BASE) {
  const changed = [], missing = [], unchecked = [];
  const sources = meta.sources || [];
  const [results, discovered] = await Promise.all([
    Promise.all(sources.map(({ version }) => fetchRegistry(version, fetchFn, base))),
    discoverVersions(meta.versions || [], fetchFn, base),
  ]);
  results.forEach((r, i) => {
    const { version, sha256: recorded } = sources[i];
    if (r.status === "found") {
      const current = sha256(r.raw);
      if (current !== recorded) changed.push({ version, recorded, current });
    } else if (r.status === "absent") {
      missing.push(version);
    } else {
      unchecked.push({ version, reason: r.reason });
    }
  });
  unchecked.push(...discovered.errors);
  return { changed, missing, added: discovered.found.map((f) => f.version), unchecked };
}

function pick(o, keys) {
  const out = {};
  if (!o || typeof o !== "object") return out;
  for (const k of keys) if (o[k] !== undefined) out[k] = o[k];
  return out;
}

// The widest bitmask a JavaScript bitwise operator keeps exact: bit 31 is the sign bit, and `1 << 32` wraps to bit 0.
const MAX_VERSIONS = 31;

// Fold one version's `{ name: meta }` declarations into `into` (a plain object of `{ v, ...meta }`): the version's bit
// joins each name's mask, and the LAST version that declares a name wins on metadata — the newest contract is the one
// a migration targets, and the mask still says where the name was absent.
function mergeDeclarations(into, declared, metaKeys, bit) {
  for (const [name, meta] of Object.entries(declared || {})) {
    const cur = into[name] || { v: 0 };
    Object.assign(cur, pick(meta, metaKeys), { v: cur.v | bit });
    into[name] = cur;
  }
}

function mergeComponent(components, c, bit) {
  const entry = components.get(c.componentType)
    || { mask: 0, compositeOnly: false, inputs: {}, outputs: {}, taxonomy: {} };
  entry.mask |= bit;
  if (c.compositeOnly) entry.compositeOnly = true;
  mergeDeclarations(entry.inputs, c.inputs, INPUT_META, bit);
  // Outputs follow the inputs' last-version-wins rule: the newest contract's deprecation state is the one that
  // matters to a migration targeting the newest platform.
  mergeDeclarations(entry.outputs, c.outputs, OUTPUT_META, bit);
  for (const t of TAXONOMY) if (c[t] !== undefined) entry.taxonomy[t] = c[t];
  components.set(c.componentType, entry);
}

// The index from `[{ version, raw }]` registries, given in bit order (see `sortVersions`).
export function buildIndex(registries) {
  if (registries.length > MAX_VERSIONS) {
    throw new Error(`${registries.length} registry versions exceed the ${MAX_VERSIONS} a version bitmask can hold; drop the oldest versions or widen the encoding`);
  }
  const components = new Map();   // componentType -> { mask, compositeOnly, inputs:{}, outputs:{}, taxonomy }
  // Base inputs carry the SAME per-version bitmask component inputs do, so `validateRow` can test a base input against
  // the target version: a base input introduced in a newer platform must not validate clean at the oldest indexed
  // version, which is the "`latest` is a superset" trap this whole index exists to close.
  const baseInputs = {};
  const sources = [];
  for (const [vi, { version, raw }] of registries.entries()) {
    const bit = 1 << vi;
    sources.push({ version, sha256: sha256(raw), bytes: raw.length });
    const reg = JSON.parse(raw.toString("utf8"));
    mergeDeclarations(baseInputs, reg.references?.baseInputs, INPUT_META, bit);
    for (const c of reg.components || []) mergeComponent(components, c, bit);
  }
  // Sorted keys throughout: the file is committed, so two runs over the same sources must produce byte-identical
  // output or every regeneration lands as an unreviewable diff.
  const sortedObject = (obj) => Object.fromEntries(Object.keys(obj).sort((a, b) => a.localeCompare(b)).map((k) => [k, obj[k]]));
  return {
    meta: {
      versions: registries.map((r) => r.version),
      sources,
      componentCount: components.size,
      taxonomyCount: [...components.values()].filter((c) => Object.keys(c.taxonomy).length > 0).length,
      generator: "scripts/build-registry-index.mjs",
      note: "Generated from the CDN component registries. Do not hand-edit: regenerate with --cdn (or --src <static-files checkout>).",
    },
    baseInputs: sortedObject(baseInputs),
    components: sortedObject(Object.fromEntries([...components.entries()].map(([k, v]) => [k, {
      v: v.mask, compositeOnly: v.compositeOnly, taxonomy: v.taxonomy,
      inputs: sortedObject(v.inputs), outputs: sortedObject(v.outputs),
    }]))),
  };
}

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

const readIndex = () => JSON.parse(readFileSync(OUT, "utf8"));

function registriesFromSrc(src) {
  const names = readdirSync(src).filter((d) => {
    try { return statSync(path.join(src, d, "ComponentRegistry.json")).isFile(); } catch { return false; }
  });
  return sortVersions(names).map((version) => ({ version, raw: readFileSync(path.join(src, version, "ComponentRegistry.json")) }));
}

// Every registry the CDN has for the `recorded` versions and the newer ones it answers for, in bit order. Any failure
// throws: a regenerated index must be complete, never a silent subset of what the CDN publishes.
export async function registriesFromCdn(recorded, fetchFn = fetch, base = CDN_BASE) {
  const [discovered, results] = await Promise.all([
    discoverVersions(recorded, fetchFn, base),
    Promise.all(recorded.map((version) => fetchRegistry(version, fetchFn, base))),
  ]);
  if (discovered.errors.length) {
    const failed = discovered.errors.map((e) => e.version + " (" + e.reason + ")").join(", ");
    throw new Error(`could not probe ${failed}`);
  }
  const raws = new Map(discovered.found.map((f) => [f.version, f.raw]));
  results.forEach((r, i) => {
    if (r.status !== "found") throw new Error(`could not read ${recorded[i]}: ${r.reason}`);
    raws.set(recorded[i], r.raw);
  });
  return sortVersions([...raws.keys()]).map((version) => ({ version, raw: raws.get(version) }));
}

// The recorded versions a `--cdn` regeneration reads: all of them except the ones `--retire` names. Retiring is the
// deliberate way to drop a snapshot the CDN does not serve, so a name the index does not record is an error, not a
// silent no-op.
export function retireVersions(recorded, retire) {
  const unknown = retire.filter((v) => !recorded.includes(v));
  if (unknown.length) throw new Error(`--retire names version(s) the index does not record: ${unknown.join(", ")}`);
  return recorded.filter((v) => !retire.includes(v));
}

// The way out of a stale index. A recorded version answering 404 blocks a plain `--cdn`, which never writes a partial
// index, so it gets its own two paths: the registry restored on the CDN, or its snapshot retired on purpose.
function staleAdvice(missing) {
  const cmd = "node scripts/build-registry-index.mjs --cdn";
  if (!missing.length) return `regenerate with \`${cmd}\`.`;
  return `${missing.join(", ")} answer(s) 404, and \`--cdn\` refuses to regenerate without them. Either get the`
    + ` registry restored at ${CDN_BASE}<version>/ComponentRegistry.json and re-run, or drop the snapshot on purpose`
    + ` with \`${cmd} --retire ${missing.join(",")}\` (it regenerates everything else).`;
}

// Exit 1 when the index is stale (a changed or unpublished recorded registry, or an unindexed version), else 0 —
// unreachable versions included.
export function reportCheck({ changed, missing = [], added, unchecked }, log = console) {
  for (const c of changed) log.error(`  ✗ ${c.version}: registry changed (recorded ${c.recorded.slice(0, 16)}…, now ${c.current.slice(0, 16)}…)`);
  for (const v of missing) log.error(`  ✗ ${v}: in the index but the CDN answers 404 for it`);
  for (const v of added) log.error(`  ✗ ${v}: published on the CDN but not in the index`);
  for (const u of unchecked) log.warn(`  ⚠ ${u.version}: NOT CHECKED (${u.reason})`);
  if (changed.length || missing.length || added.length) {
    log.error(`\ncomponent index is stale: ${changed.length} changed, ${missing.length} not published, ${added.length} new version(s) — ${staleAdvice(missing)}`);
    return 1;
  }
  if (unchecked.length) {
    warnNotChecked("Component index NOT checked",
      `${unchecked.length} version(s) NOT CHECKED (${unchecked.map((u) => u.version).join(", ")}) — this run did not confirm the component index is current; re-run.`, log);
    return 0;
  }
  log.log("component index: every recorded registry matches the CDN and no newer version is published.");
  return 0;
}

async function main() {
  const base = argValue("--base") || CDN_BASE;
  if (process.argv.includes("--check")) return reportCheck(await checkIndex(readIndex().meta, fetch, base));
  const src = argValue("--src");
  if (!src && !process.argv.includes("--cdn")) {
    console.error("usage: build-registry-index.mjs --cdn [--base <url>] [--retire <v>[,<v>…]] | --src <dir> | --check [--base <url>]");
    return 1;
  }
  let index;
  try {
    const retire = (argValue("--retire") || "").split(",").filter(Boolean);
    const registries = src ? registriesFromSrc(src)
      : await registriesFromCdn(retireVersions(readIndex().meta.versions, retire), fetch, base);
    if (!registries.length) { console.error(`no <version>/ComponentRegistry.json found under ${src}`); return 1; }
    index = buildIndex(registries);
  } catch (e) { console.error(`build-registry-index: ${e.message}`); return 1; }
  writeFileSync(OUT, JSON.stringify(index, null, 1) + "\n");
  console.log(`wrote ${OUT}`);
  console.log(`  versions: ${index.meta.versions.join(", ")}`);
  console.log(`  components: ${index.meta.componentCount} (with selection taxonomy: ${index.meta.taxonomyCount})`);
  console.log(`  bytes: ${statSync(OUT).size}`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) process.exit(await main());
