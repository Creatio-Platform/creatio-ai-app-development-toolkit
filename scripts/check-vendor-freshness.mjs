#!/usr/bin/env node
// Freshness check for vendored third-party code: does npm publish a newer release than the version pinned in
// vendor/provenance.json? The other vendor checks answer different questions — verify-vendor.mjs (the bytes match
// the pin), verify-vendor-upstream.mjs (the pin is what npm published), audit-vendored-acorn.mjs (no known CVE
// against the pin) — and none of them notices a pin that has fallen behind. Vendored code sits outside
// package.json, so no Dependabot npm updater sees it either; this scheduled check is the signal.
//
// Exit 1 when a pin is older than npm's `latest` (re-vendor it: download the release, update provenance.json).
// An unreachable registry is a NOT CHECKED warning and exit 0: a network outage must not turn the weekly run red,
// and must not read as a confirmed-current pin either.
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROVENANCE = path.join(root, "skills/classic-to-freedom-migration/engine/vendor/provenance.json");

const SEMVER = /^(\d+)\.(\d+)\.(\d+)/;

// True when `candidate` is a strictly higher release than `pinned` (major.minor.patch; pre-release tags ignored).
export function isNewer(candidate, pinned) {
  const [c, p] = [SEMVER.exec(String(candidate)), SEMVER.exec(String(pinned))];
  if (!c || !p) return false;
  for (let i = 1; i <= 3; i++) {
    const diff = Number(c[i]) - Number(p[i]);
    if (diff) return diff > 0;
  }
  return false;
}

// npm's `latest` dist-tag of a package, or a thrown error naming why it could not be read.
export async function npmLatest(pkg, fetchFn = fetch) {
  const res = await fetchFn(`https://registry.npmjs.org/${encodeURIComponent(pkg)}/latest`, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`registry HTTP ${res.status}`);
  const version = (await res.json())?.version;
  if (!version) throw new Error("registry record has no version");
  return version;
}

// One result per pinned package@version: `current`, `stale` (with npm's latest) or `unchecked` (with the reason).
export async function vendorFreshness(files, latestOf = npmLatest) {
  const pins = [...new Map(
    Object.values(files || {}).filter((p) => p?.package && p?.version).map((p) => [`${p.package}@${p.version}`, p]),
  ).values()];
  const results = [];
  for (const { package: pkg, version } of pins) {
    try {
      const latest = await latestOf(pkg);
      results.push({ package: pkg, pinned: version, latest, status: isNewer(latest, version) ? "stale" : "current" });
    } catch (e) {
      results.push({ package: pkg, pinned: version, status: "unchecked", reason: e.cause?.code || e.message });
    }
  }
  return results;
}

function warnUnchecked(message) {
  console.warn(`::warning title=Vendored code freshness NOT checked::${message}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, `⚠️ ${message}\n`); } catch { /* summary is best-effort */ }
  }
}

// Exit 1 when any pin is stale, else 0 — unchecked pins included, which get a warning instead.
export function reportFreshness(results, log = console) {
  for (const r of results) {
    if (r.status === "stale") log.error(`  ✗ ${r.package}: pinned ${r.pinned}, npm latest is ${r.latest}`);
    else if (r.status === "current") log.log(`  ✓ ${r.package}@${r.pinned} is npm latest (${r.latest})`);
    else log.warn(`  ⚠ ${r.package}@${r.pinned}: NOT CHECKED (${r.reason})`);
  }
  const stale = results.filter((r) => r.status === "stale");
  if (stale.length) {
    log.error(`\ncheck-vendor-freshness: ${stale.length} vendored pin(s) behind npm — re-vendor and update vendor/provenance.json.`);
    return 1;
  }
  const unchecked = results.filter((r) => r.status === "unchecked");
  if (unchecked.length) {
    warnUnchecked(`${unchecked.length} of ${results.length} vendored pin(s) NOT CHECKED (registry unreachable) — this run did not confirm they are current; re-run.`);
    return 0;
  }
  log.log(`check-vendor-freshness: OK — all ${results.length} vendored pin(s) are npm latest.`);
  return 0;
}

async function main() {
  if (!existsSync(PROVENANCE)) {
    console.log("check-vendor-freshness: no vendor/provenance.json — nothing pinned; skip.");
    return 0;
  }
  const results = await vendorFreshness(JSON.parse(readFileSync(PROVENANCE, "utf8")).files);
  if (!results.length) {
    console.log("check-vendor-freshness: provenance.json pins no package@version; skip.");
    return 0;
  }
  return reportFreshness(results);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) process.exit(await main());
