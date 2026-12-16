// Shared by the weekly audit scripts (.github/workflows/vendor-audit.yml): the vendored pins they check, the version
// comparison they agree on, and the one way they report a check that could not run.
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const PROVENANCE = path.join(root, "skills/classic-to-freedom-migration/engine/vendor/provenance.json");

// The distinct `package@version` pins of vendor/provenance.json, or `{ skip }` with the reason there is nothing to
// check (no manifest yet, or one that pins no package@version).
export function readVendorPins(file = PROVENANCE) {
  if (!existsSync(file)) return { skip: "no vendor/provenance.json present — nothing pinned yet" };
  const files = JSON.parse(readFileSync(file, "utf8")).files || {};
  const pins = [...new Map(
    Object.values(files).filter((p) => p?.package && p?.version).map((p) => [`${p.package}@${p.version}`, p]),
  ).values()];
  return pins.length ? { pins } : { skip: "provenance.json pins no package@version" };
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
export const isSemver = (v) => SEMVER.test(String(v));

// Sort comparator over plain major.minor.patch versions, compared numerically part by part.
export function bySemver(a, b) {
  const [A, B] = [SEMVER.exec(a).slice(1).map(Number), SEMVER.exec(b).slice(1).map(Number)];
  return A[0] - B[0] || A[1] - B[1] || A[2] - B[2];
}

// True when `candidate` is a strictly higher release than `pinned`; anything not major.minor.patch is never newer.
export const isNewer = (candidate, pinned) => isSemver(candidate) && isSemver(pinned) && bySemver(candidate, pinned) > 0;

// A check that could not run is neither a finding nor a pass: a `::warning::` annotation and a step-summary line make
// it visible on a green run (both are no-ops outside GitHub Actions).
export function warnNotChecked(title, message, log = console) {
  log.warn(`::warning title=${title}::${message}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, `⚠️ ${message}\n`); } catch { /* summary is best-effort */ }
  }
}
