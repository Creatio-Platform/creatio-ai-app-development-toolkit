#!/usr/bin/env node
// Build the engine's PLATFORM SURFACE (`engine/registry/platform-surface.json`) — the documented Freedom UI requests,
// `@creatio-devkit/common` (`sdk`) members and SDK-object methods the `undocumented-platform-api` rule allows — from
// the sources that document them, so the list follows them instead of being kept by hand.
//
// WHY a vendored file. The engine is a plain Node CLI with no network and no MCP client, and CI has no stand: the rule
// reads this file (offline, deterministic). Regenerate it when a source moves; nothing else needs the sources.
//
// SOURCES, each read for one part:
// - `--registry <dir>`: a directory of `<version>/RequestRegistry.json` — the request catalog the CDN publishes per
//   version (`https://academy.creatio.com/api/mcp/<version>/RequestRegistry.json`, what clio's `get-request-info`
//   serves). Every `requestType` of any version is allowed.
// - `--knowledge <dir>`: a clio-knowledge checkout. Requests come from `page-schema/handlers-requests.md`, the guide
//   that owns the built-in request catalog — only that guide, because other guides also name requests to forbid them
//   (`never a handler/crt.InitRequest`) or for mobile only. `sdk` members and SDK-object methods come from the
//   `@creatio-devkit/common` guides (`page-schema/creatio-devkit-common*.md`).
// - The toolkit's own references (`TOOLKIT_REQUESTS`): a request the migration skill instructs that neither source
//   catalogs yet. Each must still be named by its reference, or the build fails.
// - `PACKAGE_SDK`: `sdk` exports and FilterGroup methods confirmed against the published package and not yet in the
//   guides. An SDK name outside the file is only noted by the rule, so this part may lag the package.
//
//   node scripts/build-platform-surface.mjs --registry <dir> --knowledge <clio-knowledge checkout> [--knowledge-ref <commit>] [--out <file>]
//
// The `meta` block records each source file read and its SHA-256: provenance of a regenerated list, not tamper-proofing
// (the file is data the engine reads, never code it runs).
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKILL = path.join(ROOT, "toolkit/skills/classic-to-freedom-migration");
const DEFAULT_OUT = path.join(ROOT, "toolkit/engines/classic-to-freedom/engine/registry/platform-surface.json");
const GUIDES = path.join("guidance", "mcp", "guides", "page-schema");
const REQUEST_GUIDE = path.join(GUIDES, "handlers-requests.md");
const SDK_GUIDE = /^creatio-devkit-common.*\.md$/;

export const TOOLKIT_REQUESTS = Object.freeze({
  "crt.CompleteProcessElementRequest": "references/process-page.md",
  "crt.EntityStageProgressBarLoadDataRequest": "references/classic-to-freedom-mapping.md",
});
export const PACKAGE_SDK = Object.freeze({
  source: "@creatio-devkit/common 0.834.0 exports",
  members: ["AggregationEvalType", "AggregationType", "FilterType", "LicenseService", "LogicalOperatorType", "SchemaModalService", "SysValuesService"],
  classMethods: { FilterGroup: ["addSchemaColumnBetweenFilterWithParameters", "addSchemaColumnInFilterWithParameters", "addSchemaColumnIsNotNullFilter", "addSchemaColumnIsNullFilter"] },
});

const REQUEST = /\bcrt\.[A-Za-z0-9]+Request\b/g;
const SDK_MEMBER = /\bsdk\.([A-Z][A-Za-z0-9]*)/g;
// A FilterGroup method the guides call on a filter object (`filters.addSchemaColumnFilterWithParameter(`).
const FILTER_METHOD = /\.(addSchemaColumn[A-Za-z]*)\s*\(/g;
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const sorted = (set) => [...set].sort((a, b) => a.localeCompare(b));

function registryRequests(dir, sources) {
  const out = new Set();
  const versions = readdirSync(dir).filter((v) => statSync(path.join(dir, v)).isDirectory() && existsSync(path.join(dir, v, "RequestRegistry.json")));
  if (!versions.length) throw new Error(`no <version>/RequestRegistry.json under ${dir}`);
  for (const version of versions.sort()) {
    const raw = readFileSync(path.join(dir, version, "RequestRegistry.json"));
    const requests = JSON.parse(raw.toString("utf8")).requests;
    if (!Array.isArray(requests)) throw new Error(`${version}/RequestRegistry.json has no requests[]`);
    for (const r of requests) if (typeof r.requestType === "string") out.add(r.requestType);
    sources.push({ source: "RequestRegistry", version, sha256: sha256(raw), requests: requests.length });
  }
  return out;
}

function readKnowledge(dir, file, sources) {
  const full = path.join(dir, file);
  if (!existsSync(full)) throw new Error(`clio-knowledge file missing: ${file}`);
  const raw = readFileSync(full);
  sources.push({ source: "clio-knowledge", file: file.split(path.sep).join("/"), sha256: sha256(raw) });
  return raw.toString("utf8");
}

export function buildPlatformSurface({ registry, knowledge, knowledgeRef = null, skillDir = SKILL }) {
  const sources = [];
  const requests = registryRequests(registry, sources);
  for (const m of readKnowledge(knowledge, REQUEST_GUIDE, sources).matchAll(REQUEST)) requests.add(m[0]);
  for (const [request, reference] of Object.entries(TOOLKIT_REQUESTS)) {
    if (!readFileSync(path.join(skillDir, reference), "utf8").includes(request)) throw new Error(`${reference} does not name ${request}: drop it from TOOLKIT_REQUESTS`);
    requests.add(request);
    sources.push({ source: "toolkit", file: reference, request });
  }
  const sdkMembers = new Set(PACKAGE_SDK.members);
  const filterMethods = new Set(PACKAGE_SDK.classMethods.FilterGroup);
  const sdkGuides = readdirSync(path.join(knowledge, GUIDES)).filter((f) => SDK_GUIDE.test(f)).sort();
  if (!sdkGuides.length) throw new Error("no creatio-devkit-common guide in clio-knowledge");
  for (const f of sdkGuides) {
    const text = readKnowledge(knowledge, path.join(GUIDES, f), sources);
    for (const m of text.matchAll(SDK_MEMBER)) sdkMembers.add(m[1]);
    for (const m of text.matchAll(FILTER_METHOD)) filterMethods.add(m[1]);
  }
  sources.push({ source: "package", note: PACKAGE_SDK.source });
  return {
    description: "The documented Freedom UI platform surface the `undocumented-platform-api` rule allows. Generated — do not hand-edit: change a source and rerun scripts/build-platform-surface.mjs. A request missing here is a finding for a decision; an `sdk` member or SDK-object method missing here is noted, since the SDK part may lag the package.",
    meta: { generator: "scripts/build-platform-surface.mjs", ...(knowledgeRef ? { knowledgeRef } : {}), sources },
    requests: sorted(requests),
    sdkMembers: sorted(sdkMembers),
    sdkClassMethods: { FilterGroup: sorted(filterMethods) },
  };
}

function argOf(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const registry = argOf("--registry");
  const knowledge = argOf("--knowledge");
  if (!registry || !knowledge) {
    console.error("usage: node scripts/build-platform-surface.mjs --registry <dir> --knowledge <clio-knowledge checkout> [--out <file>]");
    process.exit(2);
  }
  const out = argOf("--out") || DEFAULT_OUT;
  const surface = buildPlatformSurface({ registry, knowledge, knowledgeRef: argOf("--knowledge-ref") });
  writeFileSync(out, JSON.stringify(surface, null, 2) + "\n");
  console.log(`wrote ${out}: ${surface.requests.length} requests, ${surface.sdkMembers.length} sdk members`);
}
