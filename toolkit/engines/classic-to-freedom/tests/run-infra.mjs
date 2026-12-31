// Offline unit tests for the hand-rolled infra parsers that otherwise run ONLY inside live-network / real-tree
// CI jobs: the ustar reader + integrity check in verify-vendor-upstream.mjs, and the
// glob→regex matcher in scripts/check-sonar-exclusions.mjs. These give a deterministic, network-free way to
// tell "my parser is wrong" from "npm is unreachable" / "the glob is stale". Zero dependencies (node built-ins).
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, copyFileSync, rmSync, readdirSync, unlinkSync, existsSync, symlinkSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readTarEntry, integrityOk, assertTarballIntegrity, sha256Lf } from "../../_page-quality/engine/verify-vendor-upstream.mjs";
import { checkVendorIntegrity } from "../../_page-quality/engine/verify-vendor.mjs";
import { parseSchema } from "../engine/engine.mjs";
import { LIST_DECISION_KINDS } from "../engine/mapper.mjs";
import { TAB_TYPES, ACTION_CARRIER_TYPES, LAYOUT_WIDGETS } from "../engine/designspec.mjs";
import { MAPPING_ROWS } from "../engine/mapping-table.mjs";
import { vendoredIndex } from "../engine/mapping-registry.mjs";
import { toRegex, baseDir } from "../../../../scripts/check-sonar-exclusions.mjs";
import { stripImports, buildManifest } from "../../../../scripts/build-workflows.mjs";
import { spawnSync, execFile } from "node:child_process";
import http from "node:http";
import * as diag from "../engine/diagnostics.mjs";

// git is spawned by absolute path, never by bare name: a writable directory earlier on PATH
// could otherwise shadow it (Sonar S4036). These are the stock install locations on the CI
// runners and on a developer machine; when none of them exists the check below reports that
// rather than quietly passing.
// Written with forward slashes and normalized rather than spelled with escaped backslashes: the escaped form
// is three `String.raw` findings (S7780), and `path.normalize` turns these into the native separators on the
// only platform that reads them.
const GIT_CANDIDATES = process.platform === "win32"
  ? ["C:/Program Files/Git/cmd/git.exe", "C:/Program Files/Git/bin/git.exe", "C:/Program Files (x86)/Git/cmd/git.exe"].map((c) => path.normalize(c))
  : ["/usr/bin/git", "/usr/local/bin/git", "/opt/homebrew/bin/git"];
const resolveGitExecutable = () => GIT_CANDIDATES.find((c) => existsSync(c)) || null;

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
  let c = cond, threw = null;
  if (typeof cond === "function") { try { c = cond(); } catch (e) { c = false; threw = e; } }
  if (c) { pass++; console.log("  ✅ " + name); return; }
  fail++; console.log("  ❌ " + name + (threw ? "  (threw: " + threw.message + ")" : ""));
  if (detail !== undefined) { let d; try { d = typeof detail === "function" ? detail() : detail; } catch (e) { d = "<detail threw: " + e.message + ">"; } console.log("      ↳ " + (typeof d === "string" ? d : JSON.stringify(d))); }
};

// The rows of orchestrate-build.md 7.3 (what each sub-agent is handed), as [kind, recogniser, briefs, references]
// cells. Empty when the step or its table moved, so every check that reads it also asserts the rows it expects.
const handedRows = () => {
  const orchestrate = readFileSync(fileURLToPath(new URL("../../../skills/classic-to-freedom-migration/references/orchestrate-build.md", import.meta.url)), "utf8");
  const stepStart = orchestrate.indexOf("**7.3 What each sub-agent is handed.**");
  const stepEnd = stepStart < 0 ? -1 : orchestrate.indexOf("**7.4 ", stepStart);
  return (stepStart < 0 || stepEnd < 0 ? "" : orchestrate.slice(stepStart, stepEnd))
    .split("\n")
    .filter((l) => l.trimStart().startsWith("|"))
    .map((l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()))
    .filter((cells) => cells.length === 4);
};

/* ---- a minimal in-memory ustar tar builder (no `tar` CLI, no committed binary fixture) ---- */
const tarBlock = (name, size, prefix = "") => {
  const b = Buffer.alloc(512);
  b.write(name, 0, 100, "utf8");
  b.write((size).toString(8).padStart(11, "0") + "\0", 124, "utf8"); // octal size, 11 digits + NUL
  b.write("0", 156, "utf8");                                          // typeflag: regular file
  b.write("ustar\0", 257, "utf8"); b.write("00", 263, "utf8");        // magic + version (reader ignores, realism)
  if (prefix) b.write(prefix, 345, 155, "utf8");
  return b;
};
const makeTar = (entries) => {
  const parts = [];
  for (const e of entries) {
    const data = Buffer.from(e.content, "utf8");
    parts.push(tarBlock(e.name, data.length, e.prefix));
    const padded = Buffer.alloc(Math.ceil(data.length / 512) * 512); data.copy(padded); parts.push(padded);
  }
  parts.push(Buffer.alloc(1024)); // two zero blocks mark end-of-archive
  return Buffer.concat(parts);
};

console.log("\n===== ustar reader (offline) =====");
const body = "export const x = 1;\nconst y = 2;\n"; // CRLF-free content
const tar = makeTar([
  { name: "package/README.md", content: "readme" },              // a preceding entry the reader must skip past
  { name: "package/dist/acorn.cjs", content: body },
]);
const entry = readTarEntry(tar, "package/dist/acorn.cjs");
check("ustar: extracts the requested entry's exact bytes (skips preceding entries by size)",
  !!entry && entry.toString("utf8") === body, () => (entry ? JSON.stringify(entry.toString("utf8")) : "null"));
check("ustar: sha256Lf of the extracted bytes matches an independent hash of the content",
  !!entry && sha256Lf(entry) === createHash("sha256").update(body, "utf8").digest("hex"));
check("ustar: a non-existent entry name returns null (not a wrong/partial slice)",
  readTarEntry(tar, "package/dist/missing.mjs") === null);
// the ustar `prefix` field (long paths): full path = prefix + "/" + name
const tarPfx = makeTar([{ name: "acorn.cjs", prefix: "package/dist", content: body }]);
check("ustar: honours the `prefix` field when reconstructing the full path",
  readTarEntry(tarPfx, "package/dist/acorn.cjs")?.toString("utf8") === body);

console.log("\n===== integrity (offline) =====");
const blob = Buffer.from("some tarball bytes");
const good = "sha512-" + createHash("sha512").update(blob).digest("base64");
check("integrity: accepts the correct sha512 SRI string", integrityOk(blob, good) === true);
check("integrity: rejects a wrong hash", integrityOk(blob, "sha512-" + createHash("sha512").update(Buffer.from("other")).digest("base64")) === false);
check("integrity: rejects a malformed / empty integrity string", integrityOk(blob, "") === false && integrityOk(blob, "not-an-sri") === false);
check("integrity: supports the sha256 algorithm prefix too", integrityOk(blob, "sha256-" + createHash("sha256").update(blob).digest("base64")) === true);
check("integrity: supports the sha384 algorithm prefix", integrityOk(blob, "sha384-" + createHash("sha384").update(blob).digest("base64")) === true);
// A digest that matches is not enough: md5 and sha1 are collision-broken, so a registry string naming either
// is rejected even when the bytes hash to it. Only sha256 / sha384 / sha512 are accepted.
// The md5 / sha1 digests of `blob` are literals so the suite never calls a weak hash itself.
const blobMd5 = "org/RlCQeA+N8htTVK/wSg==";
const blobSha1 = "/E/s5arNOx4tFwtf3u5DV0m5BBc=";
check("integrity: rejects a correct md5 digest (weak algorithm)", integrityOk(blob, "md5-" + blobMd5) === false);
check("integrity: rejects a correct sha1 digest (weak algorithm)", integrityOk(blob, "sha1-" + blobSha1) === false);
check("integrity: rejects a correct digest under an algorithm outside the allow-list",
  integrityOk(blob, "sha224-" + createHash("sha224").update(blob).digest("base64")) === false);
check("integrity: the SRI algorithm prefix must be lowercase (an uppercase prefix does not parse)",
  integrityOk(blob, "SHA512-" + createHash("sha512").update(blob).digest("base64")) === false);

// The registry record is checked fail-closed: a missing integrity string is an error, not a skipped check.
const throwsWith = (fn, re) => { try { fn(); return false; } catch (e) { return re.test(e.message); } };
check("integrity: a registry record whose integrity matches is accepted",
  !throwsWith(() => assertTarballIntegrity(blob, { tarball: "x", integrity: good }), /./));
check("integrity: a registry record with no dist.integrity throws",
  throwsWith(() => assertTarballIntegrity(blob, { tarball: "x" }), /no dist\.integrity/));
check("integrity: a registry record with an empty dist.integrity throws",
  throwsWith(() => assertTarballIntegrity(blob, { tarball: "x", integrity: "" }), /no dist\.integrity/));
check("integrity: a registry record whose integrity does not match throws",
  throwsWith(() => assertTarballIntegrity(Buffer.from("other"), { tarball: "x", integrity: good }), /failed the registry's own dist\.integrity check/));

console.log("\n===== glob → regex matcher (offline) =====");
check("glob: `*` stays within a path segment (does NOT cross `/`)",
  toRegex("engine/*").test("engine/a.js") === true && toRegex("engine/*").test("engine/a/b.js") === false);
check("glob: `**` spans directories", toRegex("example/**/fixtures/**").test("example/x/y/fixtures/a/b.js") === true);
check("glob: a regex metacharacter in a path segment is treated LITERALLY (the `.` is escaped)",
  toRegex("a.b/*").test("a.b/x.js") === true && toRegex("a.b/*").test("aXb/x.js") === false);
check("glob: bracket/paren metacharacters in a segment are escaped (matched literally, no regex class)",
  toRegex("f[o]o/*").test("f[o]o/z") === true && toRegex("f[o]o/*").test("foo/z") === false);
check("glob: anchored — a prefix match alone does not pass", toRegex("engine/**").test("otherengine/x") === false);
check("baseDir: literal prefix before the first wildcard", baseDir("example/x/engine/vendor/**") === "example/x/engine/vendor");
check("baseDir: a leading-wildcard glob has an empty base (always active)", baseDir("*.js") === "");

console.log("\n===== vendor runtime integrity gate (offline) =====");
// Fix A: parseSchema feeds UNTRUSTED bodies to the vendored acorn parser; it now verifies vendor/ integrity at
// RUNTIME (not only in CI) via the PURE checkVendorIntegrity export. These goldens exercise that pure check
// offline against copied/tampered fixtures under the OS temp dir — never touching the real vendor files.
const VENDOR = fileURLToPath(new URL("../../_page-quality/engine/vendor/", import.meta.url));
check("vendor-gate: importing verify-vendor.mjs did NOT exit the process (CLI run is guarded by import.meta.url) — the pure export is a function",
  typeof checkVendorIntegrity === "function");
check("vendor-gate: the REAL vendor dir passes (positive control — the check is not vacuously failing)",
  checkVendorIntegrity(VENDOR).ok === true);
// OS-temp fixtures cleaned in a finally so a throwing check never strands them (matches run-mapper.mjs's vv-dir pattern).
let tmpBad, tmpMissing;
try {
  // negative 1 — a byte-mutated acorn.cjs beside the genuine provenance pin
  tmpBad = mkdtempSync(path.join(os.tmpdir(), "vendorgate-bad-"));
  copyFileSync(path.join(VENDOR, "provenance.json"), path.join(tmpBad, "provenance.json"));
  writeFileSync(path.join(tmpBad, "acorn.cjs"), Buffer.concat([readFileSync(path.join(VENDOR, "acorn.cjs")), Buffer.from("\n// tampered\n")]));
  const badRes = checkVendorIntegrity(tmpBad);
  check("vendor-gate: a byte-mutated acorn.cjs FAILS integrity (ok:false + SHA-256 MISMATCH)",
    badRes.ok === false && badRes.failures.some((f) => /SHA-256 MISMATCH/.test(f)), () => JSON.stringify(badRes.failures));
  // negative 2 — provenance pins a file that is absent
  tmpMissing = mkdtempSync(path.join(os.tmpdir(), "vendorgate-missing-"));
  copyFileSync(path.join(VENDOR, "provenance.json"), path.join(tmpMissing, "provenance.json"));
  const missRes = checkVendorIntegrity(tmpMissing);
  check("vendor-gate: a MISSING pinned file FAILS (ok:false + 'cannot read')",
    missRes.ok === false && missRes.failures.some((f) => /cannot read/.test(f)));
  // the gate does NOT block normal use on the untampered vendor — parseSchema (which calls ensureVendorIntegrity
  // on the co-located real vendor) parses a benign body cleanly.
  check("vendor-gate: parseSchema still parses normally on the untampered vendor (gate passes, real use not blocked)",
    parseSchema('define("P",[],function(){return{entitySchemaName:"X",diff:[]};});', "P").entitySchemaName === "X");
} finally {
  if (tmpBad) rmSync(tmpBad, { recursive: true, force: true });
  if (tmpMissing) rmSync(tmpMissing, { recursive: true, force: true });
}

console.log("\n===== engine + classic-behaviour-analysis: source pins (offline) =====");
// Each pin below guards a FALSE SUCCESS or a nontermination path: the run reports done, or never stops, while the
// thing it exists to guarantee did not happen. They read the shipped source because the guarantee is a call site or
// a construction, which no behavioural test of the pure helpers can see.
const bhSrc = readFileSync(path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", ".."),
  "toolkit/drivers/generated/classic-behaviour-analysis.workflow.js"), "utf8");
const mgSrc = readFileSync(path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", ".."),
  "toolkit/engines/classic-to-freedom/engine/migrate.mjs"), "utf8");

check("plan version: EVERY file-backed manifest input contributes its CONTENT, not its path — a `section` / `detailSchemas` / `profileSchemas` file could be rewritten with the version unchanged, so an old approval authorised a plan the user never saw",
  /typeof value\.file === "string" \|\| typeof value\.body === "string"/.test(mgSrc)
    && /h\.update\(schemaBodyFor\(value, readBody\)\)/.test(mgSrc)
    && /\(k === "file" \|\| k === "body"\)/.test(mgSrc));
check("--stubs totals carry `members`, and the shortcut needs BOTH counts explicitly zero — `!totals.members` was true for a digest that never had the field, so a surface with message/mixin members skipped its analysis",
  /members: result\.stubIndex\.reduce/.test(mgSrc)
    && /zeroCount\(declaredTotals\.stubs\) && zeroCount\(declaredTotals\.members\)/.test(bhSrc));
// The root-only GUARD itself is asserted behaviourally in run-mapper.mjs (a nested fold given a `section` bundle
// emits no section scope). This pin only keeps the construction in its own function: inlined back into
// `runMigration` it pushed that function past the repo's pinned Sonar cognitive complexity 15.
check("--stubs section scope: the root-only guard and the 0-or-1 shape survive the ChangeSet being SHARED — a nested fold emitting one would inject a mid-array entry into the parent's childStubScopes (`slice(1)`) and break the section-is-LAST contract",
  // The guard sits on the shared ChangeSet, and the digest is 0 or 1 scope off the back of it.
  /function sectionChangeSetOf\(manifest, opts, sectionEff\)/.test(mgSrc)
    && /if \(opts\.scopeSchema \|\| !sectionEff\) return null;/.test(mgSrc)
    && /function sectionStubScopes\(manifest, opts, sectionChangeSet\)/.test(mgSrc)
    && /if \(!sectionChangeSet\) return \[\];/.test(mgSrc)
    && /\.\.\.sectionScopes,/.test(mgSrc));
check("behaviour analysis: an unusable Context result is a failed run, not a surface with nothing to describe — and the guard is a SHAPE check, not a truthiness test",
  // The block moved into `contextFailedReturn` — `run()` sat at the pinned Sonar cognitive complexity 15, the same
  // reason `sectionStubScopes` above is its own function.
  //
  // the guard is `isCensusShape`, not `!ctx`. A truthy value that is not a census (`{}`, `[]`, a
  // `scopes` of the wrong type) was coerced to an empty scope list by `normalizeScopes` and took the "nothing to
  // describe" exit, reporting `complete: true` over a digest that may be full. What this line still pins cheaply
  // is that the guard tests the SHAPE; the outcome for eight different unusable results, and for a dead Context,
  // is driven end to end in `run-workflow-core.mjs`, which is where the guarantee actually lives.
  /stopped: 'context-failed'/.test(bhSrc) && /if \(!isCensusShape\(ctx\)\) return contextFailedReturn\(/.test(bhSrc));
check("behaviour analysis: completion requires a Merge that actually produced the report and the index — coverage alone left the run claiming done with fallback paths that may not exist",
  // Optional chaining now (the null-guard was spelled out longhand); the GUARANTEE is unchanged — the verdict
  // requires a Merge that produced BOTH deliverables, not merely a coverage count.
  /const mergeOk = !!\(merged\?\.reportPath && merged\?\.indexPath\)/.test(bhSrc)
    && /const complete = mergeOk && isComplete\(/.test(bhSrc));
check("behaviour analysis: a BLANK card is not coverage — the schema sets no minLength and the engine reads an empty card as absent",
  /const hasCard = \(e\) =>/.test(bhSrc) && /entriesOf\(rs\)\.filter\(hasCard\)/.test(bhSrc));

/* --- THE REFERENCE DOC'S ⚠ Confirm LIST, pinned to the engine's closed kind set. The doc states the set is closed —
   "a kind absent from a run's plan means the run had nothing to ask, never that the question went unasked" — which a
   reader ACTS on: a kind the engine raises while the doc names a smaller set reads as spurious rather than as a
   question they must answer. That makes the list load-bearing prose, so it is pinned here. --- */
const specDoc = readFileSync(fileURLToPath(new URL("../../../skills/classic-to-freedom-migration/references/page-design-spec.md", import.meta.url)), "utf8");
const docKinds = [...new Set([...specDoc.matchAll(/\*\*\[(list-[a-z-]+)\]\*\*/g)].map((m) => m[1]))].sort((a, b) => a.localeCompare(b));
const engineKinds = [...LIST_DECISION_KINDS].sort((a, b) => a.localeCompare(b));
check("page-design-spec.md: documents EVERY `list-*` decision kind the engine can raise, and no kind it cannot — the doc calls the set closed, so a reader treats an undocumented item as spurious instead of answering it",
  docKinds.join(",") === engineKinds.join(","),
  () => ({ missingFromDoc: engineKinds.filter((k) => !docKinds.includes(k)),
    notEmittedByEngine: docKinds.filter((k) => !engineKinds.includes(k)) }));
// …and the registry has to BE the source. A push site that inlines the string would grow the emitted set without
// growing `LIST_DECISION_KINDS`, so the check above would pass on a stale doc — the exact drift it exists to catch.
const mapperSrc = readFileSync(fileURLToPath(new URL("../engine/mapper.mjs", import.meta.url)), "utf8");
check("mapper.mjs: every list decision reads its kind from `LIST_DECISION_KIND` — no push site inlines the string, so the exported set cannot fall behind what the engine emits",
  // The count ALONE is not self-sufficient: swapping one kind for another keeps it at 10 and the check stays
  // green. Naming the kinds is what makes the assertion say which set it pins, so
  // `list-grid-config` and `list-section-element` are both named here.
  !new RegExp("kind: " + '"' + "list-").test(mapperSrc) && LIST_DECISION_KINDS.length === 11
    && LIST_DECISION_KINDS.includes("list-grid-config") && LIST_DECISION_KINDS.includes("list-section-element")
    && LIST_DECISION_KINDS.includes("list-inherited-action"),
  () => ({ inlined: mapperSrc.split("\n").filter((l) => /kind: "list-/.test(l)).map((l) => l.trim().slice(0, 90)),
    registrySize: LIST_DECISION_KINDS.length,
    missingNamed: ["list-grid-config", "list-section-element", "list-inherited-action"].filter((k) => !LIST_DECISION_KINDS.includes(k)) }));
// …and the same rule for the ⚠ Confirm worklist. It is RENDERED from `needsDecision`, and a row appended to the
// rendered list reaches plan.md and no other channel: `confirmWorklistRows`, the one feed for `--checklist`,
// `--verify` and the build tasks, maps the record alone.
const designspecSrc = readFileSync(fileURLToPath(new URL("../engine/designspec.mjs", import.meta.url)), "utf8");
// BOTH producers of a Confirm line, not the renderer alone: a row pushed inside `foldedConfirmRows` reaches
// plan.md by the same path and would leave a renderer-only pin green.
const NL = "\n";
const CONFIRM_PRODUCERS = ["renderConfirmWorklist", "foldedConfirmRows"];
const bodyOfFn = (name) => {
  const at = designspecSrc.indexOf("function " + name + "(");
  return at < 0 ? "" : designspecSrc.slice(at, designspecSrc.indexOf(NL + "}", at));
};
const confirmBodies = CONFIRM_PRODUCERS.map(bodyOfFn);
const confirmBody = confirmBodies.join(NL);
check("designspec.mjs: the ⚠ Confirm worklist is rendered from `needsDecision` alone — neither producer appends to it, so a row cannot reach plan.md while reaching no build task",
  confirmBodies.every((b) => b.length > 0)
    && !/\b(?:confirm|rows|out)\.push\(\s*[`"']/.test(confirmBody)
    && /foldedConfirmRows\(kept\)/.test(designspecSrc),
  () => ({ producersFound: CONFIRM_PRODUCERS.map((n, k) => [n, confirmBodies[k].length]),
    appended: confirmBody.split(NL).filter((l) => /\.push\(/.test(l)).map((l) => l.trim().slice(0, 90)) }));
// …and the same rule one level up, for a whole ChangeSet FIELD: one the plan renders and no checklist builder
// reads sends none of its content to a task. A field read by ONE side only is exempt only with a stated reason.
const CHECKLIST_BUILDERS = ["plannedGroups", "buildPageRows", "buildLayoutGroupRows", "buildCoverageRows",
  "buildCardActionRows", "buildListItems", "buildDashboardRows", "confirmWorklistRows", "qualityGateRows",
  "tableElementRows", "standardFeatureRows", "handlerStubRows", "memberWorklistRows", "sectionLogicGroups"];
// `headerLayout` decides the header TEMPLATE RECOMMENDATION banner and gates nothing; the `layout-type` decision
// carries the question into the worklist. `profileCards` publishes a `profile-card` decision per card, so each one
// already has a row — through the record, not through this field.
// `withheldFeatures` is the same: each one publishes its `feature-component-unavailable` decision, and a `build` answer
// maps it into `standardFeatures`, so it never needs a row of its own.
const PLAN_ONLY_CHANGESET_FIELDS = new Set(["headerLayout", "profileCards", "withheldFeatures",
  // Triggers the quick-filter BUILD NOTE — advice on building rows that are themselves gated (`Quick filter — …`).
  "quickFilterConfigCompletedByBuilder",
  // Each inherited detail is also a `detail-inherited` decision, which the ⚠ Confirm worklist carries as its row.
  "inheritedDetails",
  // Likewise each unchecked template detail is a `detail-inheritance-unchecked` decision with its own ⚠ Confirm row.
  "inheritanceUnchecked",
  // Each replacing layer that changes a section action is a `list-inherited-action` decision with its own ⚠ Confirm row.
  "inheritedActions",
  // Pages that write data when opened: not a build row but a rule for HOW a page is checked. It reaches every build
  // task through the task set's run header (`dataWritingBlock` in tasks.mjs), not through a checklist row.
  "writesOnOpen"]);
const fieldsOfReturn = (startsAt) => {
  const at = mapperSrc.indexOf(startsAt);
  const m = at < 0 ? null : /\n {2}return \{([\s\S]*?)\n {2}\};/.exec(mapperSrc.slice(at));
  return m ? [...m[1].matchAll(/[\s{,]([a-zA-Z][a-zA-Z0-9]*)\s*[,:}]/g)].map((x) => x[1]) : [];
};
// BOTH ChangeSets the plan renders: the record page's, and the list page's (read as `lcs.` there).
// Each anchor is asserted to RESOLVE below: a rename or a reflow that empties one leg would otherwise shrink the
// universe silently and report a parity that was never measured.
const recordPageFields = fieldsOfReturn("const baseFieldOverrides");
const listFields = fieldsOfReturn("export function buildListChangeSet(");
const changeSetFields = [...new Set([...recordPageFields, ...listFields])];
const checklistSrc = CHECKLIST_BUILDERS.map((n) => {
  const at = designspecSrc.indexOf("function " + n + "(");
  return at < 0 ? "" : designspecSrc.slice(at, designspecSrc.indexOf(NL + "}", at));
}).join(NL);
// `?.` counts as a read: the list ChangeSet is optional at most call sites, so every read of it is chained.
const readsField = (src, f) => new RegExp(String.raw`\b(?:cs|lcs|changeSet|listChangeSet)\??\.${f}\b`).test(src);
const planOnlyFields = changeSetFields.filter((f) =>
  readsField(designspecSrc, f) && !readsField(checklistSrc, f) && !PLAN_ONLY_CHANGESET_FIELDS.has(f));
check("designspec.mjs: every ChangeSet field the PLAN renders is also read by a checklist builder — a field only the plan reads reaches no build task",
  recordPageFields.length > 0 && listFields.length > 0 && planOnlyFields.length === 0,
  () => ({ planOnlyFields, exempt: [...PLAN_ONLY_CHANGESET_FIELDS],
    recordPage: recordPageFields.length, list: listFields.length }));
// Base-field overrides are APPLIED ONTO the template's existing fields, so they build after the fields are laid
// out and before coverage counts them. Pinned on the phase table itself: the ordering is the whole reason the
// group has a phase of its own, and nothing else fails if it drifts.
const tasksSrc = readFileSync(fileURLToPath(new URL("../engine/tasks.mjs", import.meta.url)), "utf8");
const phaseOfGroup = (title) => {
  const line = tasksSrc.split(NL).find((l) => l.includes(title) && l.includes("],"));
  // Sliced, not matched: a `\\d+` followed by a literal that can fail backtracks at every start offset.
  const at = line ? line.indexOf("],") : -1;
  if (at < 0) return null;
  const head = line.slice(0, at);
  const n = Number(head.slice(head.lastIndexOf(",") + 1).trim());
  return Number.isInteger(n) ? n : null;
};
const PHASES = ["Form — Layout (by tab/region)", "Form — Base-field overrides", "Form — Coverage (verified)",
  "List — Custom methods", "List — Other declared logic worklist", "Quality gates"].map(phaseOfGroup);
const [lay, ovr, cov, listM, listL, gates] = PHASES;
// Integers before comparison: a title that vanishes returns `null`, and `null < 35` compares as `0 < 35`.
check("tasks.mjs: base-field overrides build between the layout that creates the fields and the coverage that counts them, and the list page's logic builds before its review",
  PHASES.every(Number.isInteger) && lay < ovr && ovr < cov && listM < listL && listL < gates,
  () => ({ layout: lay, overrides: ovr, coverage: cov, listMethods: listM, listLogic: listL, gates }));

/* ================================================================================================
   Workflow scripts must PARSE. The host evaluates a `*.workflow.js` as an ASYNC FUNCTION BODY — top-level
   `await` and top-level `return` are legal there, so `node --check` on the file itself rejects a valid script
   and `import()` would EXECUTE it. Wrapping it the way the host does is the only honest syntax check.
   Why this exists: these scripts are edited as text and their prompts are template literals full of backticks,
   so a stray backtick terminates the literal and breaks the file. That is easy to do and easy to miss:
   only a human reading the text would catch it, and nothing else in the suite would fail. A broken workflow is not a subtle
   defect: the skill cannot run at all.
   ================================================================================================== */
{
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
  // Generated scripts live in `toolkit/drivers/generated/`; the build places each one into its skill folder.
  const generatedDir = path.join(repoRoot, "toolkit/drivers/generated");
  const wfFiles = existsSync(generatedDir)
    ? readdirSync(generatedDir).filter((f) => f.endsWith(".workflow.js")).map((f) => path.join(generatedDir, f))
    : [];
  check("workflow scripts: at least one generated `*.workflow.js` exists under toolkit/drivers/generated/ (else the checks below are vacuous)",
    wfFiles.length >= 1, () => ({ found: wfFiles.map((f) => path.basename(f)) }));

  /* LINE ENDINGS. A CR in one of these files does not break the script — it stops the host from ever running it.
     The `Workflow` permission handler inlines a `scriptPath` file into the `script` field so the approval dialog
     can show it, and that field rejects control characters: `\n` and `\t` pass, `\r` does not. So a Windows
     checkout with `core.autocrlf=true` (the Git for Windows default) turned the shipped LF blob into CRLF and the
     workflow failed schema validation before a single agent ran — reported from a real run, and mystifying at the
     point of failure because nothing in the script is wrong. `*.workflow.js text eol=lf` pins the blob.
     The ON-DISK check is the one that matters and it needs no git: run this suite on a checkout that converted
     the file and it goes red here, naming the file, instead of failing later inside the host. */
  for (const file of wfFiles) {
    const raw = readFileSync(file, "utf8");
    const crs = (raw.match(/\r/g) || []).length;
    check(`workflow script ${path.basename(file)} is LF on disk — a CR makes the host reject it at the approval dialog, before the script runs`,
      crs === 0, () => `${crs} CR byte(s) present; expected 0 (is \`core.autocrlf\` rewriting it? \`.gitattributes\` pins \`*.workflow.js text eol=lf\`)`);
  }
  // …and the pin that keeps it that way on a fresh clone. Asserted through git's OWN resolution, not by reading
  // the file, so a later `*.js` entry that overrode it would be caught too. When git cannot be consulted (this
  // suite also runs from a plugin install that may not be a checkout) the detail says so rather than the check
  // quietly passing on nothing.
  {
    const rels = wfFiles.map((f) => path.relative(repoRoot, f));
    const gitExecutable = resolveGitExecutable();
    const r = gitExecutable
      ? spawnSync(gitExecutable, ["check-attr", "eol", "--", ...rels], { cwd: repoRoot, encoding: "utf8" })
      : { error: { message: `no git executable at any of ${GIT_CANDIDATES.join(", ")}` }, status: null, stdout: "" };
    const usable = !r.error && r.status === 0 && typeof r.stdout === "string" && r.stdout.trim();
    const resolved = usable ? r.stdout.trim().split("\n").map((l) => l.split(": ").pop()) : [];
    const resolvedDetail = rels.map((rel, i) => `${path.basename(rel)}=${resolved[i]}`).join(", ");
    const unusableReason = r.error?.message || `status ${r.status}`;
    check("workflow scripts: `.gitattributes` pins EVERY shipped `*.workflow.js` to `eol=lf` — the fix for the Windows CRLF failure, and it must keep covering scripts added later",
      usable ? resolved.length === rels.length && resolved.every((v) => v === "lf") : false,
      () => (usable ? `git resolved: ${resolvedDetail}` : `git check-attr could not be consulted here (${unusableReason}) — the on-disk CR checks above still gate the property`));
  }

  // The symmetric guard for the OTHER side of `.gitattributes`: the `fixtures/** -text` carve-out. That one
  // rule is all that stands between the CR CR LF fixtures and a renormalisation that halves 2401 lines — and
  // because the engine normalizes line endings before parsing, such a rewrite leaves every golden GREEN, so
  // the corpus would quietly stop being the bytes the stand produced with no failing test to notice. A later
  // `*.js` or `*` rule, a reordering of the file, or a `git add --renormalize` defeats it, and until now
  // nothing observed that. Asserted through git's own resolution, exactly like the `eol=lf` pin above.
  {
    const crFixtures = [
      "ContractInInvoice", "ContractInOrder", "CoreContracts", "DocumentInContract",
      "SalesContracts", "WorkCompliance", "WorkOverride",
    ].map((stem) => path.join("toolkit/engines/classic-to-freedom/tests", "fixtures", "contract", `${stem}.js`));

    const gitExecutable = resolveGitExecutable();
    const r = gitExecutable
      ? spawnSync(gitExecutable, ["check-attr", "text", "--", ...crFixtures], { cwd: repoRoot, encoding: "utf8" })
      : { error: { message: `no git executable at any of ${GIT_CANDIDATES.join(", ")}` }, status: null, stdout: "" };
    const usable = !r.error && r.status === 0 && typeof r.stdout === "string" && r.stdout.trim();
    const resolved = usable ? r.stdout.trim().split("\n").map((l) => l.split(": ").pop()) : [];
    const detail = crFixtures.map((rel, i) => `${path.basename(rel)}=${resolved[i]}`).join(", ");
    const unusableReason = r.error?.message || `status ${r.status}`;
    // `-text` resolves as "unset"; anything else (`set`, `auto`, `unspecified`) means an EOL conversion can reach them.
    check("fixtures: `.gitattributes` still resolves `text` to UNSET for every CR CR LF fixture — the `-text` carve-out is the only thing keeping the corpus byte-identical to what the stand emitted, and a renormalisation would leave the goldens green",
      usable ? resolved.length === crFixtures.length && resolved.every((v) => v === "unset") : false,
      () => (usable ? `git resolved: ${detail}` : `git check-attr could not be consulted here (${unusableReason}) — the on-disk CR canary below still gates the property`));

    // The positive byte canary. `check-attr` proves the RULE; this proves the FILES, so the pair also catches a
    // rewrite that already happened before the rule was weakened. A count, not "it parses" — parsing survives
    // the corruption, which is the whole problem.
    for (const rel of crFixtures) {
      const abs = path.join(repoRoot, rel);
      const buf = readFileSync(abs);
      let doubleCr = 0;
      for (let i = 0; i + 2 < buf.length; i++) {
        if (buf[i] === 0x0d && buf[i + 1] === 0x0d && buf[i + 2] === 0x0a) doubleCr++;
      }
      check(`fixtures: ${path.basename(rel)} still holds CR CR LF sequences on disk — a halved fixture parses exactly as well and would ship silently`,
        doubleCr > 0, () => `${doubleCr} CR CR LF sequence(s) found; expected at least one`);
    }
  }

  for (const file of wfFiles) {
    const name = path.basename(file);
    const src = readFileSync(file, "utf8");
    const wrapped = `async function __hostBody(args, log, phase, agent, parallel) {\n${src.replace("export const meta =", "const meta =")}\n}\n`;
    const tmp = path.join(os.tmpdir(), `c2f_wf_syntax_${process.pid}_${name}.mjs`);
    let status = 1, stderr = "";
    try {
      writeFileSync(tmp, wrapped);
      const r = spawnSync(process.execPath, ["--check", tmp], { encoding: "utf8" });
      status = r.status; stderr = r.stderr || "";
    } finally { try { unlinkSync(tmp); } catch { /* best effort */ } }
    check(`workflow syntax: ${name} parses as an async function body (a stray backtick in a prompt breaks the whole skill)`,
      status === 0, () => stderr.split("\n").slice(0, 6).join("\n"));

    check(`workflow shape: ${name} declares \`export const meta\` with a name and phases`,
      /export const meta\s*=\s*\{/.test(src) && /name:\s*['"]/.test(src) && /phases:\s*\[/.test(src),
      () => src.slice(0, 200));

    check(`workflow sandbox: ${name} imports nothing — the host supplies args/log/phase/agent/parallel and no module loader`,
      !/^[ \t]*import\s+/m.test(src) && !/\brequire\s*\(/.test(src),
      () => src.split("\n").find((l) => /^[ \t]*import\s+/.test(l) || /\brequire\s*\(/.test(l)) || "?");
  }
}

// ---------------------------------------------------------------------------
// classic-behaviour-analysis.workflow.js — the step-5.1 run's own pure block. The workflow script is NOT an
// importable module: the host evaluates it as a function body (top-level `await` and top-level `return`, with
// `args`/`agent`/`phase`/`log`/`parallel` injected as globals), so `import`ing it here would be a SyntaxError and
// adding `export` to it would break the host contract. Instead the file marks its pure block with sentinels and this
// test SLICES that block out of the shipped source and imports it as a real ES module under the OS temp dir — no
// `new Function`, no eval — so what runs here is the code that ships, not a copy of it. This script decides
// COVERAGE, and coverage that an agent asserts instead of the script computing it is the failure the whole workflow
// exists to prevent.
// ---------------------------------------------------------------------------
const BEGIN = "// ---8<--- PURE DECISION HELPERS ---8<---";
const END = "// ---8<--- END PURE DECISION HELPERS ---8<---";
const CBA = fileURLToPath(new URL("../../../drivers/generated/classic-behaviour-analysis.workflow.js", import.meta.url));
const cbaSrc = readFileSync(CBA, "utf8");
const cbaFrom = cbaSrc.indexOf(BEGIN), cbaTo = cbaSrc.indexOf(END);
check("cba workflow: the pure-helper block is present and delimited in the shipped file",
  cbaFrom >= 0 && cbaTo > cbaFrom, () => `BEGIN at ${cbaFrom}, END at ${cbaTo}`);
// The generated workflow inlines the whole host-neutral core between the sentinels, so the slice still
// carries every decision helper — that is what keeps this offline suite reading the artifact that SHIPS.
const CBA_HELPERS = ["packBatches", "wiringOnlyMixinKeys", "repairKeys", "isComplete", "digestKeyOf", "retryOnDeath", "critiqueDeathLine", "isCritiqueShape"];
let cba = {};
let tmpCba;
try {
  tmpCba = mkdtempSync(path.join(os.tmpdir(), "cba-helpers-"));
  const modPath = path.join(tmpCba, "helpers.mjs");
  writeFileSync(modPath, `${cbaSrc.slice(cbaFrom + BEGIN.length, cbaTo)}\nexport { ${CBA_HELPERS.join(", ")} };\n`);
  cba = await import(pathToFileURL(modPath).href);
} catch (e) {
  check("cba workflow: the pure-helper block loads as a standalone module (it closes over nothing)", false, e.message);
} finally {
  if (tmpCba) rmSync(tmpCba, { recursive: true, force: true });
}
check("cba workflow: every helper this suite covers is inside the markers (a move-out cannot silently empty it)",
  CBA_HELPERS.every((h) => typeof cba[h] === "function"),
  () => CBA_HELPERS.filter((h) => typeof cba[h] !== "function").join(", "));

// --- engine: the member digest the coverage arithmetic reads. Two child pages of one surface can declare the same
// member, so a key without its scope counted two rows as one and let ONE card close both; and a disposition string
// nobody validated cleared a member row on a typo.
check("engine: `memberDispositions` accepts only the four dispositions the gate's own remediation text names — any string counted as resolved, so a typo cleared a member",
  /const MEMBER_DISPOSITIONS = new Set\(\["ported", "dropped", "blocked", "n\/a"\]\)/.test(mgSrc)
    && /MEMBER_DISPOSITIONS\.has\(dec\.disposition\)/.test(mgSrc));
check("engine: a MEMBER key carries its scope — two child pages declaring the same member produced one key, so the coverage Set counted two rows as one and ONE card closed both",
  /function memberDigestOf\(changeSet, scopeSchema\)/.test(mgSrc)
    && /key: scopeSchema \? `\$\{scopeSchema\}::\$\{n\.kind\}:\$\{n\.item\}`/.test(mgSrc)
    && /memberDigestOf\(changeSet, schema\)/.test(mgSrc));
// The scoped-first / bare-second lookup lives in ONE helper now (`behaviourEntry`), shared by the method leg and
// the member leg, so this pins the helper AND the member call site handing it the `<kind>:<item>` key — pinning
// only the helper would pass while the member leg quietly stopped using it.
check("engine: the member lookup accepts the scoped form FIRST and the bare one after, so a `behaviour-index.json` written before scoping still resolves",
  /const entry = \(scopeSchema \? map\[`\$\{scopeSchema\}::\$\{key\}`\] : undefined\) \?\? map\[key\]/.test(mgSrc)
    && /const key = `\$\{n\.kind\}:\$\{n\.item\}`/.test(mgSrc)
    && /behaviourEntry\(map, scopeSchema, key\)/.test(mgSrc));
check("engine: the ADVISORY wiring-only leg resolves member keys the same way — reading the scoped key alone made its banner go quiet on an index using bare keys",
  /const memberKey = \(s, m\) => \(map\[m\.key\] \? m\.key : scopedKey\(s, `\$\{m\.kind\}:\$\{m\.item\}`\)\)/.test(mgSrc)
    && /return name && map\[`\$\{name\}::\$\{bare\}`\] \? `\$\{name\}::\$\{bare\}` : bare;/.test(mgSrc));

// --- digestKeyOf: one normalizer for both legs. Digest MEMBER keys carry their scope now, because two child pages
// of one surface can declare the same member (`attribute-virtual:IsEditable`) — the unscoped key made the coverage
// Set count two distinct rows as one and let ONE card close both. An analysis agent may answer with either form.
{
  const keys = new Set(["DealMini::mixin:M", "main::mixin:M", "child:A::mixin:Only"]);
  check("digestKeyOf: an EXACT key wins",
    () => (cba.digestKeyOf("DealMini::mixin:M", keys) === "DealMini::mixin:M"));
  check("digestKeyOf: a BARE answer resolves to the one scoped key that owns it — an index written before member keys carried a scope still matches",
    () => (cba.digestKeyOf("mixin:Only", keys) === "child:A::mixin:Only"));
  check("digestKeyOf: an AMBIGUOUS bare answer resolves to NOTHING — two pages declare `mixin:M`, so the answer cannot be attributed and is coverage of neither",
    () => (cba.digestKeyOf("mixin:M", keys) === null));
  check("digestKeyOf: a key nothing owns is null, and an empty key set is not a throw",
    () => (cba.digestKeyOf("mixin:Nope", keys) === null && cba.digestKeyOf("x", new Set()) === null));
  check("wiringOnlyMixinKeys: reads the kind off the RESOLVED key, so a scoped digest key is still recognised as a mixin row (the old `startsWith('mixin:')` matched none of them and this blocking leg went quiet)",
    () => (cba.wiringOnlyMixinKeys([{ key: "mixin:M2", card: "main/C1" }], new Set(["child:B::mixin:M2"]))
      .join(",") === "child:B::mixin:M2"));
}

// --- wiringOnlyMixinKeys: the two-card rule's computed floor. A `mixin:` row described by a wiring card alone is
// measurably incomplete — its body is another schema and the Context phase cards every mixin body. The wiring card
// says how the surface USES the behaviour; the conditions that gate it live in the body's own card, so a row citing
// only the wiring card reads as fully described while its guards are named nowhere the plan points.
const allMixinKeys = new Set(["mixin:LeadMixin", "mixin:Other", "message:Refresh", "someMethod"]);
check("wiringOnlyMixinKeys: a mixin row with a wiring card and NO bodyCard is flagged",
  () => (cba.wiringOnlyMixinKeys([{ key: "mixin:LeadMixin", card: "main/C28", ac: ["AC-200"] }], allMixinKeys)
    .join(",") === "mixin:LeadMixin"));
check("wiringOnlyMixinKeys: a bodyCard clears it — that IS the two-card shape the rule asks for",
  () => (cba.wiringOnlyMixinKeys([{ key: "mixin:LeadMixin", card: "main/C28", bodyCard: "shared/C09" }], allMixinKeys).length === 0));
check("wiringOnlyMixinKeys: a bodyCard on ANY entry for the key clears it, so two describe agents splitting one row do not flag each other",
  () => (cba.wiringOnlyMixinKeys([{ key: "mixin:LeadMixin", card: "main/C28" }, { key: "mixin:LeadMixin", bodyCard: "shared/C09" }], allMixinKeys).length === 0));
check("wiringOnlyMixinKeys: non-mixin kinds are NOT flagged — a message counterpart may be in-surface, one module-dep key hides many bodies, externalRef is the engine's leg",
  () => (cba.wiringOnlyMixinKeys([{ key: "message:Refresh", card: "c" }, { key: "someMethod", card: "c" }], allMixinKeys).length === 0));
check("wiringOnlyMixinKeys: a key this run does not own is ignored (that is the unmatched-key report, not a missing body card)",
  () => (cba.wiringOnlyMixinKeys([{ key: "mixin:NotOurs", card: "c" }], allMixinKeys).length === 0));
check("wiringOnlyMixinKeys: an entry with NEITHER card is not flagged — it is an UNCOVERED row, counted by the coverage arithmetic instead",
  () => (cba.wiringOnlyMixinKeys([{ key: "mixin:Other" }], allMixinKeys).length === 0));
check("wiringOnlyMixinKeys: the same key flagged twice collapses to one, and malformed/empty input is an empty result rather than a throw",
  () => (cba.wiringOnlyMixinKeys([{ key: "mixin:Other", card: "a" }, { key: "mixin:Other", card: "b" }], allMixinKeys).length === 1
    && cba.wiringOnlyMixinKeys([], allMixinKeys).length === 0
    && cba.wiringOnlyMixinKeys(undefined, allMixinKeys).length === 0
    && cba.wiringOnlyMixinKeys([{}, null], allMixinKeys).length === 0));
// `INDEX_ENTRY` sets no `minLength`, so `bodyCard: ""` is schema-valid and reachable. Pinned on BOTH legs (the
// engine's `cardRef` in run-mapper) — one row read differently by each is how blocking and advisory disagree.
check("wiringOnlyMixinKeys: a BLANK bodyCard does not clear the flag — an empty placeholder is not a body card",
  () => (cba.wiringOnlyMixinKeys([{ key: "mixin:LeadMixin", card: "main/C28", bodyCard: "" }], allMixinKeys)
    .join(",") === "mixin:LeadMixin"));
check("wiringOnlyMixinKeys: a WHITESPACE-ONLY bodyCard does not clear it either — this is the leg that read `\"\"` as present",
  () => (cba.wiringOnlyMixinKeys([{ key: "mixin:LeadMixin", card: "main/C28", bodyCard: "   " }], allMixinKeys)
    .join(",") === "mixin:LeadMixin"));
check("wiringOnlyMixinKeys: a blank `card` is not a wiring card — that row is UNCOVERED, and saying 'add a bodyCard' would be the wrong instruction",
  () => (cba.wiringOnlyMixinKeys([{ key: "mixin:LeadMixin", card: "  " }], allMixinKeys).length === 0));

// --- repairKeys / isComplete: the run's own arithmetic, extracted so the verdict is TESTED and not merely
// pattern-matched in the source. The call-site pins below then only have to say WHERE they are called.
check("repairKeys: all three lists are dispatched — a row the critique alone names, and a row only the filter names, both come back",
  () => (cba.repairKeys(["a"], ["b"], ["c"]).sort().join(",") === "a,b,c"));
check("repairKeys: a row named by two of the three is dispatched ONCE — a scope is not asked to describe it twice",
  () => (cba.repairKeys(["a", "b"], ["b"], ["a"]).sort().join(",") === "a,b"));
check("repairKeys: nothing to repair is an empty set, and missing lists are empty rather than a throw",
  () => (cba.repairKeys([], [], []).length === 0 && cba.repairKeys(undefined, undefined, undefined).length === 0));
check("isComplete: every row covered and no wiring-only row left ⇒ complete",
  () => (cba.isComplete(3, [], []) === true));
check("isComplete: an uncovered row blocks it",
  () => (cba.isComplete(3, ["a"], []) === false));
check("isComplete: a wiring-only row blocks it too — that is the whole point of counting them",
  () => (cba.isComplete(3, [], ["mixin:LeadMixin"]) === false));
check("isComplete: ZERO keys is NOT complete — an empty digest returns through the skip path, so reaching the verdict with no keys means the count never ran",
  () => (cba.isComplete(0, [], []) === false));
check("isComplete: missing lists do not throw and do not silently pass",
  () => (cba.isComplete(2, undefined, undefined) === true && cba.isComplete(0, undefined, undefined) === false));

// The helper being right is not the run USING it (the lesson pinned for `preflightToRun` above). These are
// source-level on purpose: the call sites close over run state, so deleting the filter — or dropping it out of the
// completeness verdict — leaves every unit test above passing while the run goes back to asserted coverage.
check("cba workflow: the run FEEDS the filter and RE-COMPUTES it after the repair round",
  (cbaSrc.match(/wiringOnly\s*=\s*wiringOnlyMixinKeys\(entriesOf\(described\), allKeys\)/g) || []).length === 2,
  () => cbaSrc.split("\n").filter((l) => /wiringOnlyMixinKeys/.test(l)).join("\n"));
check("cba workflow: the verdict is `isComplete` over the run's counts — not a hand-inlined boolean that can drift from the tested one — AND it also requires a Merge that produced the deliverables",
  /const complete = mergeOk && isComplete\(allKeys\.size, uncoveredKeys, wiringOnly\)/.test(cbaSrc));
check("cba workflow: the repair set is built by `repairKeys` off all three lists, so the flagged rows are re-described rather than only reported",
  /const toRepair = repairKeys\(uncoveredKeys, critiqueUncovered, wiringOnly\)/.test(cbaSrc));
// The retry BEHAVIOUR is asserted executably against `retryOnDeath` further down — this pin only keeps the call
// site WIRED to that helper. Source-matching alone was the whole defect: it proved the loop's shape was in the
// file and nothing about whether a second attempt ever fires.
check("cba workflow: the Critique call site DELEGATES to the executable `retryOnDeath` helper, handing it the work STEP per attempt AND a notifier that logs `critiqueDeathLine` — without the notifier clause here the whole cause-reporting deliverable could be deleted with a green suite, because a missing notifier is legitimately tolerated",
  /const \{ result: critique, ran: critiqueReturned \} = yield\* retryOnDeath\(/.test(cbaSrc)
    && /critiqueStep,/.test(cbaSrc)
    && /log\(critiqueDeathLine\(attempt, error, willRetry\)\)/.test(cbaSrc));
// Both legs must read the helper's `ran`, never `critique`'s truthiness: a falsy-but-present Critique result would
// otherwise be reported as a phase that never ran, marking a real answer UNCHECKED.
check("cba workflow: a Critique that never ran is LOUD and machine-readable — the log says coverage.complete is arithmetic-only, and the result carries `critiqueRan` so the caller sees it without reading logs",
  /if \(!ran\) log\('⚠ Critique never ran[^']*arithmetic-only/.test(cbaSrc)
    // `[ \t]*`, never `\s*`: `\s` matches the line terminator too, so under `/m` the quantifier overlaps the `^`
    // it follows and the match backtracks super-linearly across a source file this size. Indentation is also what
    // this actually means — a leading newline was never part of the shape being pinned.
    && /^[ \t]*critiqueRan,$/m.test(cbaSrc));
check("cba workflow: NEITHER leg re-derives 'did it run' from the result's truthiness — that inference is the defect, and it reads identically to the correct code unless the shape is pinned",
  !/critiqueRan: !!critique/.test(cbaSrc) && !/if \(!critique\) log/.test(cbaSrc));
// The RETRY question and the REPORTED question are not the same one, and conflating them fails in the UNSAFE
// direction: a non-nullish non-critique stops the retry loop legitimately, but reporting it as a pass that ran
// claims `conflicts`/`settledElsewhere` are verified-empty for a pass that checked nothing.
check("cba workflow: the REPORTED `critiqueRan` narrows the helper's `ran` through `isCritiqueShape` — `ran` alone would sell a non-critique return as an adversarial pass with no conflicts found",
  // The narrowing lives in `reportCritique` now (one home for the boolean AND its two log lines); the call site
  // reads the answer instead of re-deriving it. Both halves are pinned: the narrowing itself, and that the caller
  // takes it from there.
  /const ran = critiqueReturned && isCritiqueShape\(critique\)/.test(cbaSrc)
    && /const critiqueRan = reportCritique\(critique, critiqueReturned, log\)/.test(cbaSrc));
check("cba workflow: a return that is present but NOT a critique gets its own log line — 'returned something unusable' and 'the host never answered' need different repairs, and one line for both made the first read as a clean pass",
  /if \(critiqueReturned && !ran\) \{/.test(cbaSrc)
    && /treating the pass as dead/.test(cbaSrc));
/* ---- the Critique retry, EXECUTED — in run-workflow-core.mjs -------------------------------------------
   `retryOnDeath`, `critiqueDeathLine` and `isCritiqueShape` live in the host-neutral core
   (toolkit/drivers/workflow-core/behaviour-analysis/helpers.mjs), and the retry is a DELEGATING GENERATOR: it asks the
   driver for one more attempt instead of calling `agent()` itself. Their executable goldens are in
   `toolkit/engines/classic-to-freedom/tests/run-workflow-core.mjs` — driven there against the real generator, plus the
   same checks through the real core (a rejecting Critique retried once, `critiqueRan:false`, the CAUSE in the
   log) and through the SHIPPED generated file. Both runners run in CI.
   What this file checks is the call-site pin above: the source-level guarantee that the shipped workflow still routes
   the Critique through that helper with its notifier, which is the half a unit test cannot see. */

check("cba workflow: the flagged rows are carried to the CRITIQUE and MERGE prompts and into the returned coverage, so a caller sees them too",
  /MIXIN ROWS NAMING ONLY A WIRING CARD/.test(cbaSrc) && /MIXIN ROWS STILL NAMING ONLY A WIRING CARD/.test(cbaSrc)
    && /uncovered: uncoveredKeys, wiringOnly/.test(cbaSrc));
// ORDER, not just presence. Every pin above matches anywhere in the file, so hoisting the verdict above the repair
// block — a pure move, no text changed — would leave all of them green while `complete` ruled on the ROUND-1
// counts and reported a run finished that the repair round had not finished. That is the one mutation source-level
// pinning cannot see unless position is asserted outright.
const cbaRepairAt = cbaSrc.indexOf("if (toRepair.length) {");
const cbaVerdictAt = cbaSrc.indexOf("const complete = mergeOk && isComplete(");
check("cba workflow: the verdict is computed AFTER the repair round — hoisting it above would read the stale round-1 counts and pass every pin above",
  cbaRepairAt > 0 && cbaVerdictAt > cbaRepairAt,
  () => `repair block at ${cbaRepairAt}, verdict at ${cbaVerdictAt}`);


/* ---- the reference doc is LINT-CHECKED against the shared mapping table -------------------------
 * The ticket asks for the doc's classification rows to be generated from, or lint-checked against, the table.
 * Lint-checked, not generated: the rows carry build recipes, on-stand checks and a "Do NOT" column that no table
 * holds, and generating the file would delete exactly the part a human wrote. What the lint covers is the part
 * that CAN silently drift — a `crt.*` type that does not exist, and a table row nobody documented.
 */
{
  // Suffix classes the COMPONENT index cannot judge: requests and Angular services live in the CDN's
  // separate RequestRegistry, and a `*Handler` is platform-registered against a request, never placed on a page.
  const NON_COMPONENT_SUFFIX = /(?:Request|Service|Handler)$/;
  // Pipe converters (`$Attr | crt.InvertBooleanValue`) are not components either: the component index does not carry
  // them, so the ones the engine emits are listed here by name and checked the other way round below.
  const PIPE_CONVERTERS = new Set(["crt.InvertBooleanValue"]);
// The browser-check reference exists to stop ONE measured loop: eight minutes of re-probing a page whose main
// thread was blocked, where no script could ever have answered. The rule and the order are what the file is for,
// so the doc lint holds it to both, and SKILL.md must actually send a builder there.
{
  const p = "toolkit/skills/classic-to-freedom-migration/references/freedom-ui-browser-check.md";
  const doc = readFileSync(fileURLToPath(new URL("../../../../" + p, import.meta.url)), "utf8");
  const skill = readFileSync(fileURLToPath(new URL("../../../skills/classic-to-freedom-migration/SKILL.md", import.meta.url)), "utf8");
  check("browser-check doc: it states the ORDER — console, then the error boundary, then structure — because a component census tells you the page is absent while the console tells you why, which is the only actionable half",
    () => /READ THE CONSOLE FIRST/.test(doc) && /error boundary/i.test(doc) && /STRUCTURE, LAST/.test(doc),
    () => doc.slice(0, 400));
  check("browser-check doc: it states that a TIMEOUT is the diagnosis, not a reason to retry — `execute_javascript` runs on the page's main thread, so a blocked page cannot answer even `document.title`",
    () => /A TIMEOUT IS THE ANSWER, NOT A REASON TO RETRY/.test(doc) && /main thread/.test(doc),
    () => doc.split("\n").filter((l) => /timeout/i.test(l)).slice(0, 4));
  check("browser-check doc: it names the three runtime failures that shipped past `validate-page`, each with the place to look — a symptom table nobody can act on is a story, not a reference",
    () => /primaryDataSourceName/.test(doc) && /_setPredefinedColumnDefinitions/.test(doc)
      && /items attribute binding value/.test(doc) && /get-page/.test(doc),
    () => doc.split("\n").filter((l) => /\|/.test(l)).slice(0, 6));
  check("SKILL.md points a builder at it, in the step that opens a page — a reference nothing links to is a file nobody reads",
    () => skill.includes("references/freedom-ui-browser-check.md"),
    () => skill.split("\n").filter((l) => /browser/i.test(l)).slice(0, 4));
  // A builder is handed exactly the files its 7.3 row names, so a SKILL.md mention alone never reaches it: the
  // page-build row itself must hand the reference, in the look-up column and not as a brief to read whole.
  const pageBuildRows = handedRows().filter((cells) => cells[0].startsWith("Page build"));
  check("orchestrate-build.md 7.3: the page-build row hands `freedom-ui-browser-check.md` as a reference to look up, not as a brief — the row is what a builder is given, so a reference it does not name is never opened",
    () => pageBuildRows.length === 1
      && pageBuildRows[0][3].includes("`./references/freedom-ui-browser-check.md`")
      && !pageBuildRows[0][2].includes("freedom-ui-browser-check.md"),
    () => pageBuildRows);
}

// The page-code architecture contract exists because builders had no rule for the shape of page code: a 391-line
// handler, a helper copied 8 times, a second page built as a copy of the first. A contract no builder is handed is
// never read, so every task kind that writes page code must get it as a BRIEF (read whole), and the rules that
// answer the measured facts must stay in it: several handlers per request run as a chain (stand check on 10.1/10.2),
// so `next` is the rule, and a helper in the page factory body is deleted by a Designer save.
{
  const ref = "toolkit/skills/classic-to-freedom-migration/references/";
  const read = (p) => readFileSync(fileURLToPath(new URL("../../../../" + ref + p, import.meta.url)), "utf8");
  const contract = read("page-code-architecture.md");
  // Child page wiring is deliberately NOT a writer: it writes the RelatedPage add-on (`wiring:<…>`), never a page body.
  const writers = handedRows().filter((c) => /^(Page build|Repair round|Whole migration|Section dashboards)/.test(c[0]));
  check("orchestrate-build.md 7.3: every task kind that writes page code (page build, repair, whole migration, section dashboards) hands `page-code-architecture.md` as a brief to read whole",
    () => writers.length === 4 && writers.every((c) => c[2].includes("`./references/page-code-architecture.md`")),
    () => writers.map((c) => [c[0], c[2]]));
  const wiring = handedRows().filter((c) => c[0].startsWith("Child page wiring"));
  check("orchestrate-build.md 7.3: Child page wiring is NOT handed the contract — it writes the RelatedPage add-on, never page code",
    () => wiring.length === 1 && !wiring[0][2].includes("page-code-architecture.md"),
    () => wiring);
  check("build-page.md points a builder at the contract — the brief a builder opens first names the one that shapes its code",
    () => read("build-page.md").includes("`./references/page-code-architecture.md`"));
  check("build-task-execution.md's `writesTo:` rule says a page artifact includes the page's own logic module — the only place the brief defines what a task may write",
    () => /`writesTo:` names the one artifact[\s\S]{0,400}includes the page's own logic module, `<PageSchema>Module`/.test(read("build-task-execution.md")));
  // The benchmark run's three gaps, each a rule the builder is told before the Code quality rows hold it to it.
  check("page-code-architecture.md: every page with handlers has its own `<PageSchema>Module`, what pages share lives in one module, and only what is called is exported",
    () => /Every page that has handlers has its own module/.test(contract) && contract.includes("`<PageSchema>Module`")
      && /What the run's pages share lives in one module/.test(contract) && /Export only what a page or another module calls/.test(contract)
      && /--modules \.clio-pages/.test(contract));
  check("page-code-architecture.md: a helper or a constant two modules use lives in the shared module, and a copy with other values is the same code",
    () => /A helper or a constant two modules use lives in the shared module/.test(contract)
      && /with another value[\s\S]{0,120}is the same code: make that value a\s+parameter/.test(contract)
      && /including a copy that differs only in its values/.test(contract));
  check("page-code-architecture.md: a shared export is called, never written again, and a block repeated in one module is one helper — the threshold stated",
    () => /A shared export is called, never written again/.test(contract) && contract.includes("`shared-export-reimplemented`")
      && contract.includes("`repeated-block-in-module`") && /from nine\s+distinct steps/.test(contract));
  check("page-code-architecture.md: a constant is one value under any name, and a repeat finding is fixed by sharing, never by rewording",
    () => /under\s+the same name or another one/.test(contract) && /A repeat finding is fixed by sharing, never by rewording/.test(contract)
      && /the\s+judge rejects a record that relies on it/.test(contract)
      && /`Module created: <ModuleSchemaName>`/.test(contract) && /never of one an earlier run created/.test(contract));
  const judgeBrief = read("judge-brief.md");
  check("judge-brief.md: a repeat across modules cleared by rewriting the copy is not fixed — the record is not convincing",
    () => /is fixed\s+only by sharing/.test(judgeBrief) && /check that it now calls the shared function or imports the shared value/.test(judgeBrief.replace(/\s+/g, " "))
      && /it is `convincing: false`/.test(judgeBrief));
  const headings = contract.split("\n").filter((l) => l.startsWith("#"));
  check("page-code-architecture.md keeps the migration rules: every handler calls `next` and returns its result unless a decision ends the chain, the module is part of the page artifact, and a sibling page is never a copy",
    () => /every handler takes\s+`next`, calls `next\?\.handle\(request\)` and returns its result/.test(contract)
      && /ends the chain only when the plan says so/.test(contract) && /part of the page artifact/.test(contract)
      && /sibling-page/.test(contract) && /Copying the earlier page/.test(contract),
    () => headings);
  check("page-code-architecture.md has the heading the siblingOf section points to",
    () => headings.includes("## A page that matches an earlier one")
      && read("manifest-conditional-inputs.md").includes("`./references/page-code-architecture.md` → *A page that matches an earlier one*"),
    () => headings);
  check("page-code-architecture.md points at clio's `page-schema-code-architecture` guide for the generic rules instead of restating them, and keeps no example of its own",
    () => contract.includes("`page-schema-code-architecture`") && ["page-schema-handlers", "shared-client-logic"].every((g) => contract.includes(g))
      && !/\/\/ (Incorrect|Correct)/.test(contract) && !/ESQ aggregation/.test(contract) && !/A bulk action counts its failures/.test(contract));
}

  const docPath = "toolkit/skills/classic-to-freedom-migration/references/classic-to-freedom-mapping.md";
  const doc = readFileSync(fileURLToPath(new URL("../../../../" + docPath, import.meta.url)), "utf8");
  const index = vendoredIndex();
  // Every `crt.X` the doc names must be a real component. This is the fabricated-type defect in its
  // DOC form: `crt.ContactCommunication` was written in prose long before anyone checked it against a stand, and
  // prose is what an agent reads when Node is unavailable.
  const allDocTypes = [...new Set((doc.match(/crt\.[A-Za-z][A-Za-z0-9]*/g) || []))];
  // A `crt.*Request` / `crt.*Service` / `crt.*Handler` is NOT a component: requests live in the CDN's separate
  // RequestRegistry (published for `latest` only, and it does not carry all of them — `crt.HandlerChainService` is
  // an Angular service), and a `*Handler`
  // is platform-registered against a request rather than placed on a page (`crt.ValidateDuplicatesOnSaveHandler`
  // on `crt.SaveDataRequest`). The component index cannot judge any of the three, so they are excluded here and
  // remain UNCHECKED — stated rather than silently folded in. The exclusion is kept honest below: a suffix-excluded
  // type that DOES appear in the index would mean the suffix is hiding a real component.
  const isComponentName = (t) => !NON_COMPONENT_SUFFIX.test(t) && !PIPE_CONVERTERS.has(t);
  // A type the doc names as a COUNTER-EXAMPLE ("NOT `crt.ContactCommunication`") is not a claim that it exists —
  // it is the warning that it does not. Those are checked the other way round below.
  const counterExamples = new Set([...doc.matchAll(/NOT\s+`(crt\.[A-Za-z][A-Za-z0-9]*)`/g)].map((m) => m[1]));
  // A row marked `requiresRegistry` names a component newer than every indexed platform version on purpose: the mapper
  // builds it only when the run's own registry carries it, so its absence from the vendored index is the expected
  // state, not a typo. The doc and the code may both name it.
  const REGISTRY_GATED = new Set(MAPPING_ROWS.filter((r) => r.meta?.requiresRegistry).map((r) => r.verify?.componentType).filter(Boolean));
  const docTypes = allDocTypes.filter((t) => isComponentName(t) && !counterExamples.has(t) && !REGISTRY_GATED.has(t));
  const unknownDocTypes = docTypes.filter((t) => !index.components[t]);
  check(`doc lint: every crt.* component type named in ${docPath} exists in the vendored component registry index (the registry-gated rows' types excepted)`,
    docTypes.length >= 5 && unknownDocTypes.length === 0,
    () => ({ checked: docTypes.length, unknown: unknownDocTypes, excludedAsRequests: allDocTypes.filter((t) => !isComponentName(t)) }));
  // And the counter-examples must STAY counter-examples: a doc that warns "NOT crt.X" about a component the
  // registry really carries is telling the reader to avoid something valid.
  const wrongCounterExamples = [...counterExamples].filter((t) => index.components[t]);
  check("doc lint: a type the doc names as a counter-example (\"NOT `crt.X`\") really is absent from the registry — otherwise the doc warns against a real component",
    counterExamples.size >= 1 && wrongCounterExamples.length === 0,
    () => ({ counterExamples: [...counterExamples], alsoRealComponents: wrongCounterExamples }));
  // Every feature / widget the TABLE carries must be NAMED in the doc's standard-features section. Direction
  // matters: table → doc catches a row added without documenting it, while doc → table would flag the many rows
  // that are deliberately doc-only (Print, Run process, section actions — no table row emits those).
  const section = doc.slice(doc.indexOf("## Standard features, widgets & actions"));
  // A widget's label may carry a parenthetical qualifier the prose does not repeat (`Feed (ESN)` is documented as
  // "Feed"), so the comparison is on the label without it. The NAME still has to appear — this trims a suffix, it
  // does not accept a near-match.
  // No regex: `\s*\(...\)\s*$` backtracks super-linearly (S8786), and the rule is simple enough to state
  // directly — drop a TRAILING parenthetical and trim.
  const bare = (n) => { const t = n.trim(); const i = t.lastIndexOf("("); return (i > 0 && t.endsWith(")") ? t.slice(0, i) : t).trim(); };
  const tableNames = [...new Set(MAPPING_ROWS.flatMap((r) => [r.meta?.feature, ...(r.meta?.widgets || []).map((w) => w.widget)]).filter(Boolean))];
  const undocumented = tableNames.filter((n) => !section.includes(n) && !section.includes(bare(n)));
  check("doc lint: every standard feature / widget the table carries is named in the doc's standard-features section (a row added without documenting it fails here)",
    tableNames.length >= 8 && undocumented.length === 0,
    () => ({ names: tableNames, undocumented }));
  // A CODE-level audit, the counterpart of the doc lint: every `crt.*` COMPONENT type the engine's own modules
  // name must exist in the index. This is what catches a new control-table entry or a new row naming a type that
  // does not exist — the run-time check would only find it once some real page emitted it.
  //
  // The exclusions, all stated: `crt.*Request` / `crt.*Service` and the pipe converters are not components (see
  // above). No type is excused for being an accepted spelling: every set the engine matches built pages against
  // holds registry types only.
  const engineSrc = ["mapper.mjs", "designspec.mjs", "migrate.mjs", "mapping-table.mjs", "mapping-registry.mjs"]
    .map((f) => readFileSync(fileURLToPath(new URL("../engine/" + f, import.meta.url)), "utf8")).join("\n");
  // The same counter-example rule the doc lint applies: a note saying "NOT `crt.X`" is a WARNING that the type does
  // not exist, and the engine's own notes carry one (`crt.ContactCommunication` — the `ContactCommunication` ENTITY
  // with a `crt.` prefix, which resolves to nothing on a stand). Exempt here, checked the other way round below.
  const codeCounterExamples = new Set([...engineSrc.matchAll(/NOT\s+`(crt\.[A-Za-z][A-Za-z0-9]*)`/g)].map((m) => m[1]));
  const engineTypes = [...new Set(engineSrc.match(/crt\.[A-Za-z][A-Za-z0-9]*/g) || [])]
    .filter((t) => isComponentName(t) && !codeCounterExamples.has(t) && !REGISTRY_GATED.has(t));
  const unknownEngineTypes = engineTypes.filter((t) => !index.components[t]);
  check("code lint: every crt.* component type the engine's modules name exists in the vendored registry index (excluding requests/services/handlers, pipe converters and the registry-gated rows' types)",
    engineTypes.length >= 15 && unknownEngineTypes.length === 0,
    () => ({ checked: engineTypes.length, unknown: unknownEngineTypes }));
  check("code lint: a type the engine's notes name as a counter-example is really absent from the registry — the exemption cannot hide a valid component",
    codeCounterExamples.size >= 1 && [...codeCounterExamples].every((t) => !index.components[t]),
    () => [...codeCounterExamples].filter((t) => index.components[t]));
  check("code lint: the pipe-converter exclusion is justified — every listed converter is named by the engine and is absent from the component index",
    [...PIPE_CONVERTERS].every((t) => engineSrc.includes(t) && !index.components[t]),
    () => [...PIPE_CONVERTERS].map((t) => ({ t, named: engineSrc.includes(t), component: !!index.components[t] })));
  check("code lint: every tab type `isTabOp` accepts is a registry component (no spelling the platform does not have)",
    TAB_TYPES.length >= 1 && TAB_TYPES.every((t) => index.components[t]),
    () => TAB_TYPES.filter((t) => !index.components[t]));
  // The type sets the engine writes out are the roles the index has no category for. Once the index gives every
  // member of a set one category, that category is the set: read it from the index instead of the literal.
  const typeSets = { TAB_TYPES: [...TAB_TYPES], ACTION_CARRIER_TYPES: [...ACTION_CARRIER_TYPES], LAYOUT_WIDGETS: [...LAYOUT_WIDGETS] };
  const categoryOf = (t) => index.components[t]?.taxonomy?.category || null;
  const sharedCategory = (types) => { const cats = new Set(types.map(categoryOf)); return cats.size === 1 && !cats.has(null) ? [...cats][0] : null; };
  check("code lint: each component type set the engine writes out is a role the component index has no category for, and every member is a registry component",
    Object.values(typeSets).every((types) => types.every((t) => index.components[t]) && sharedCategory(types) === null),
    () => Object.fromEntries(Object.entries(typeSets).map(([k, types]) => [k, { categories: types.map((t) => [t, categoryOf(t)]),
      missing: types.filter((t) => !index.components[t]) }])));

  // The sync note must point at the file that actually HOLDS the data. It pointed at mapper.mjs and its four
  // catalogs after they moved — a stale pointer sends the next reader to the wrong file to make the paired edit,
  // which is how the "change both in the same commit" rule quietly stops being followed.
check("doc lint: the sync note names the shared mapping table, not the catalogs that do not live in mapper.mjs",
    /mapping-table\.mjs/.test(section) && !/mapper\.mjs` \(`FEATURE_CATALOG`/.test(section),
    () => section.split("\n").filter((l) => l.startsWith(">")).join(" | ").slice(0, 400));
}

// ---------------------------------------------------------------------------
// The generated workflow is Sonar-excluded and never line-reviewed, so a silently
// LOSSY inline transform is the worst failure this build tool can have. Pin the
// property directly: every top-level name each core module declares has to survive
// into the artifact. This holds regardless of what shape `endsImport` grows into,
// which the earlier quote-style-specific regex did not - an unrecognised `import`
// left `skipping` armed and deleted an arbitrary span with no error, and `--check`
// could not see it because it compares two outputs of the same broken transform.
{
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
  const coreDir = path.join(repoRoot, "toolkit/drivers/workflow-core");
  const generated = readFileSync(
    path.join(repoRoot, "toolkit/drivers/generated/classic-behaviour-analysis.workflow.js"), "utf8");
  const declRe = /^export\s+(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm;
  // The module list is read out of the build script itself, so this check follows the target's
  // declared dependency order rather than every file in the workflow core (the CLI-only adapters
  // are deliberately not inlined into the Claude artifact).
  const buildSrc = readFileSync(path.join(repoRoot, "scripts/build-workflows.mjs"), "utf8");
  // One `modules:` array only. The artifact path above is hardcoded to the single target, so a second
  // TARGETS entry would be checked against the wrong file — or, with `exec` taking the first match,
  // not checked at all. Fail loudly instead of silently covering one target of two.
  const moduleBlocks = [...buildSrc.matchAll(/modules:\s*\[([^\]]*)\]/g)];
  const inlined = moduleBlocks.length === 1
    ? [...moduleBlocks[0][1].matchAll(/'([^']+\.mjs)'/g)].map((m) => m[1])
    : [];
  // The names DECLARED by the artifact, not the names MENTIONED in it. `inlineOne` copies every
  // comment of every inlined module verbatim, and those comments name the exports — so a substring
  // probe passes even when the declaration itself was deleted, which is exactly the silent span
  // deletion this block exists to catch. `declRe` is run over the artifact without its `export`
  // prefix, which the transform strips.
  const declaredRe = /^(?:export\s+)?(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm;
  const declared = new Set([...generated.matchAll(declaredRe)].map((m) => m[1]));
  const missing = [];
  const modulesRead = inlined.length;
  for (const rel of inlined) {
    const src = readFileSync(path.join(coreDir, rel), "utf8");
    for (const m of src.matchAll(declRe)) {
      if (!declared.has(m[1])) missing.push(`${rel}:${m[1]}`);
    }
  }
  check("build-workflows: exactly one `modules:` array in the build script — the artifact path this block reads is hardcoded to that single target, so a second one would go unchecked",
    moduleBlocks.length === 1, () => ({ moduleBlocks: moduleBlocks.length }));
  check("build-workflows: every top-level export declared by a core module is DECLARED in the generated workflow — the inline transform is lossless, not merely self-consistent",
    modulesRead > 0 && missing.length === 0, () => ({ modulesRead, missing: missing.slice(0, 20) }));
}

// The fail-CLOSED paths in the inline transform are its entire safety net, and nothing reached them:
// `--check` compares two outputs of the same transform, and the block above only reads the artifact the
// working `endsImport` produced. `stripImports` is the transform over text, so the three cases can be
// stated directly.
{
  const throwsWith = (src, needle) => {
    try { stripImports(src, "synthetic.mjs"); return false; } catch (e) { return e.message.includes(needle); }
  };
  check("build-workflows: a multi-line import whose specifier form `endsImport` does not recognise throws, naming the import's start line, instead of swallowing the rest of the module",
    () => throwsWith(["import {", "  a,", "} from <not a specifier>", "export function f() {}"].join("\n"), "line 1"),
    () => { try { stripImports(["import {", "  a,", "} from <not a specifier>", "export function f() {}"].join("\n"), "synthetic.mjs"); return "did not throw"; } catch (e) { return e.message; } });
  check("build-workflows: a file that ends mid-import throws rather than returning a truncated module",
    () => throwsWith(["import {", "  a,"].join("\n"), "end of file"),
    "expected an 'end of file' error");
check("build-workflows: a single-line DOUBLE-quoted import is dropped without arming the skip — the quote style that would otherwise delete an arbitrary span",
    () => {
      const out = stripImports(['import { x } from "./y.mjs"', "export const kept = 1", "const alsoKept = 2"].join("\n"), "synthetic.mjs");
      return !out.includes("import {") && out.includes("const kept = 1") && out.includes("const alsoKept = 2");
    },
    () => stripImports(['import { x } from "./y.mjs"', "export const kept = 1", "const alsoKept = 2"].join("\n"), "synthetic.mjs"));
  check("build-workflows: a `//` inside the specifier itself is not mistaken for a trailing comment — the URL form stays a recognised single-line import",
    () => {
      const out = stripImports(['import x from "https://example.com/m.js"', "export const kept = 1"].join("\n"), "synthetic.mjs");
      return !out.includes("import x") && out.includes("const kept = 1");
    },
    () => stripImports(['import x from "https://example.com/m.js"', "export const kept = 1"].join("\n"), "synthetic.mjs"));
}
// Every replay path in the CLI must carry the workflow's run-level requirements. `next` did and
// `advanceOrExplain` (used by `submit`) did not, so negotiateRun ran there against the default
// `requires = []` and always answered ok - a run-level guarantee that no step happens to repeat
// (`persistentState`, `humanApproval`) was refused on one path and silently accepted on the others.
// The BEHAVIOUR is now covered end to end in `run-workflow-core.mjs`: the stop-run block proves `next`
// and `submit` exit 3 with the remedy and `status` reports the same stop as a parsable document, and the
// run-gate block proves all three commands meet the run-level gate. What that cannot isolate is the
// `requires` ARGUMENT itself - it needs a workflow whose WORKFLOW_REQUIRES names a capability no step
// repeats, which `behaviour-analysis` does not - so this stays as the cheap wiring guard for exactly that,
// and not as the only thing standing behind the gate.
{
  const cliSrc = readFileSync(path.join(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", ".."),
    "toolkit/drivers/workflow-core/cli.mjs"), "utf8");
  const advanceCalls = [...cliSrc.matchAll(/await advance\(\{[\s\S]{0,400}?\}\)/g)].map((m) => m[0]);
  const withoutRequires = advanceCalls.filter((c) => !/requires:/.test(c));
  check("cli.mjs: every `advance(...)` replay carries the workflow's WORKFLOW_REQUIRES — a run-level gate enforced on one command and not the others is a guarantee in name only",
    advanceCalls.length >= 2 && withoutRequires.length === 0,
    () => ({ calls: advanceCalls.length, withoutRequires: withoutRequires.map((c) => c.slice(0, 120)) }));
}

/* REVIEW (architecture) — THE WORKFLOW IDENTITY MANIFEST IS THE PRODUCER'S PUBLISHED CONTRACT.
   `installer/install.py` must not recover each workflow's name by lexing the generated JavaScript with a
   hand-written JS sub-lexer in Python - that is the consumer parsing the producer's output language, while
   `TARGETS` holds `{name, script, phases}` in structured form at emit time. `scripts/build-workflows.mjs`
   emits `toolkit/drivers/workflow-core/workflows.json` from that same table and `--check` fails on drift.
   Asserted here as well as in the drift gate, because the consequence of a stale row is not a red test:
   `provision_named_workflows` refuses a script the manifest does not carry, so it is a failed INSTALL. */
{
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
  const manifestPath = path.join(repoRoot, "toolkit/drivers/workflow-core/workflows.json");
  const shipped = existsSync(manifestPath) ? readFileSync(manifestPath, "utf8") : null;
  check("build-workflows: the shipped workflow manifest is exactly what TARGETS generates — a stale mapping fails an install, not a test, so it is pinned on both sides",
    shipped === buildManifest(), () => {
      const shippedSize = shipped === null ? "MISSING" : `${shipped.length} bytes`;
      return `shipped ${shippedSize} vs generated ${buildManifest().length} bytes`;
    });
  const manifest = shipped ? JSON.parse(shipped) : { workflows: [] };
  check("build-workflows: installed paths in the manifest correspond one-to-one with the generated source scripts",
    () => {
      // `.release-manifest.json` `sources` maps each installed script path to the generated file it is built from.
      const sources = JSON.parse(readFileSync(path.join(repoRoot, ".release-manifest.json"), "utf8")).sources || {};
      const rows = manifest.workflows.map((w) => w.script);
      const generatedDir = path.join(repoRoot, "toolkit/drivers/generated");
      const onDisk = existsSync(generatedDir)
        ? readdirSync(generatedDir).filter((f) => f.endsWith(".workflow.js")).map((f) => `toolkit/drivers/generated/${f}`)
        : [];
      const built = rows.map((r) => sources[r]);
      return built.every((f) => onDisk.includes(f))
        && onDisk.every((f) => built.includes(f)) && rows.length === onDisk.length;
    },
    () => JSON.stringify({ rows: manifest.workflows.map((w) => w.script) }));
  check("build-workflows: every manifest name is usable as a filename under ~/.claude/workflows/ — the installer writes `<name>.js` there, and the name arrives with a marketplace tree",
    manifest.workflows.every((w) => /^creatio-[A-Za-z0-9._-]+$/.test(w.name) && !w.name.includes("/")),
    () => manifest.workflows.map((w) => w.name).join(", "));
}

/* The checkout command and the CI job run the same checks in the same order.
   CI uses separate steps with `if: always()` to report each result. */
{
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
  const packageJson = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"));
  // CRLF folded to LF: a Windows checkout (autocrlf) carries CRLF, and the job-boundary and step scans below are line-based.
  const prYml = readFileSync(path.join(repoRoot, ".github/workflows/pr.yml"), "utf8").replaceAll("\r\n", "\n");
  // The engine-goldens job only — the file carries other jobs whose `run:` lines are none of this contract's
  // business (the upstream-drift job runs `verify-vendor-upstream.mjs`, which is not part of the module's gate).
  // Sliced from the job's `name:` to the next line at job indentation, so a step added to a LATER job cannot
  // silently join this list.
  // Two Sonar rules constrain this helper: no nested ternary (S3358) and no super-linear regex
  // (S8786 — a `\n {2}…:\n` alternation backtracks across a long file). Both are avoided: the slice is a plain
  // early return, and the job boundary is found by scanning LINES for one at job indentation — linear in the file,
  // with no backtracking possible, and easier to read than a pattern-based match.
  const jobBoundarySlice = (yml, header) => {
    const at = yml.indexOf(header);
    if (at < 0) return "";
    const rest = yml.slice(at);
    const lines = rest.split("\n");
    let consumed = lines[0].length + 1;   // the header line itself is always part of the job
    for (const line of lines.slice(1)) {
      // A job key sits at exactly two spaces of indentation and ends in a colon; a STEP is deeper than that.
      if (/^ {2}[A-Za-z0-9_-]+:$/.test(line)) return rest.slice(0, consumed);
      consumed += line.length + 1;
    }
    return rest;
  };
  const jobSrc = jobBoundarySlice(prYml, "name: Classic\u2192Freedom engine goldens");
  // Both sides reduced to the same vocabulary: the REPO-RELATIVE file each command executes, plus `--check`.
  // A CI step resolves from its working directory. npm resolves the test script from the repository root.
  // Tokenised rather than matched with one unanchored regex (super-linear on a long file, S8786): every test
  // below looks at one short whitespace-free token.
  const SAFE_PATH = /^[\w./-]+$/;
  const runnersOfCommand = (command, cwd) => {
    const tokens = command.trim().split(/\s+/);
    const runners = [], unresolved = [];
    tokens.forEach((token, i) => {
      if (!token.includes(".mjs")) return;
      const resolved = path.posix.normalize(path.posix.join(cwd, token));
      // Fail closed: an expression, a quoted or escaping path is a runner this check cannot place, and skipping
      // it would report a parity that was never measured.
      if (!token.endsWith(".mjs") || !SAFE_PATH.test(token) || resolved.startsWith("../")) { unresolved.push(token); return; }
      if (/_testkit|strip-comments/.test(resolved)) return;
      runners.push(tokens[i + 1] === "--check" ? `${resolved} --check` : resolved);
    });
    return { runners, unresolved };
  };
  // Drops a trailing YAML comment: a `#` at the start or after whitespace. A loop, not a regex, for the same S8786 reason.
  const stripComment = (line) => {
    for (let i = 0; i < line.length; i++) {
      if (line[i] === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
    }
    return line;
  };
  // The runners the job's steps execute, in step order. Only the flat single-line `working-directory:` / `run:`
  // pair is understood; anything else that mentions a runner or a working directory — a `run: |` block, a
  // `defaults:` at job or workflow level — lands in `unresolved`, and the check fails on it rather than skipping the step.
  const mentionsRunner = (l) => l.includes(".mjs") || l.includes("working-directory");
  // Every YAML block-scalar header (`|` or `>`, with or without a chomping or indentation indicator) opens a multi-line value.
  const isBlockScalar = (value) => value.startsWith("|") || value.startsWith(">");
  const indentOf = (line) => line.length - line.trimStart().length;
  // Groups the lines after `steps:` into one entry list per step item; a runner mention before the first item is unresolved.
  // The list ends at the first line indented no deeper than the `steps:` key: that line and the rest belong to the
  // job, so a job-level key after the list is reported, never read as part of the last step.
  const groupSteps = (stepLines, stepsIndent) => {
    const steps = [], unresolved = [];
    let itemIndent = null;
    for (const [i, line] of stepLines.entries()) {
      if (indentOf(line) <= stepsIndent) {
        unresolved.push(...stepLines.slice(i).filter(mentionsRunner).map((l) => l.trim()));
        break;
      }
      const item = /^( *)- /.exec(line);
      if (item && (itemIndent === null || item[1].length === itemIndent)) {
        itemIndent = item[1].length;
        steps.push([line.slice(itemIndent + 2).trim()]);
      } else if (steps.length) steps.at(-1).push(line.trim());
      else if (mentionsRunner(line)) unresolved.push(line.trim());
    }
    return { steps, unresolved };
  };
  // A step's single-line `working-directory:` (repo root when absent) and `run:`; any other runner mention is unresolved.
  const stepCommand = (entries) => {
    let cwd = ".", run = null;
    const unresolved = [];
    for (const entry of entries) {
      const kv = /^([A-Za-z-]+):\s*(\S.*)?$/.exec(entry);
      const value = kv?.[2]?.trim();
      if (kv?.[1] === "working-directory" && value) cwd = value;
      else if (kv?.[1] === "run" && value && !isBlockScalar(value)) run = value;
      else if (mentionsRunner(entry)) unresolved.push(entry);
    }
    return { cwd, run, unresolved };
  };
  const ciStepRunners = (job) => {
    const lines = job.split("\n").map(stripComment).filter((l) => l.trim());
    const stepsAt = lines.findIndex((l) => l.trim() === "steps:");
    if (stepsAt < 0) return { runners: [], unresolved: ["no `steps:` block in the job"] };
    const grouped = groupSteps(lines.slice(stepsAt + 1), indentOf(lines[stepsAt]));
    const runners = [];
    const unresolved = [...lines.slice(0, stepsAt).filter(mentionsRunner).map((l) => l.trim()), ...grouped.unresolved];
    for (const entries of grouped.steps) {
      const step = stepCommand(entries);
      unresolved.push(...step.unresolved);
      if (step.run === null) continue;
      const r = runnersOfCommand(step.run, step.cwd);
      runners.push(...r.runners);
      unresolved.push(...r.unresolved);
    }
    return { runners, unresolved };
  };
  const scriptRunners = (scriptsTest) => {
    const parts = scriptsTest.split("&&").map((c) => runnersOfCommand(c, "."));
    return { runners: parts.flatMap((p) => p.runners), unresolved: parts.flatMap((p) => p.unresolved) };
  };
  // Every position where the two sequences disagree, named by the runner on each side.
  const sequenceMismatches = (pkg, ci) => Array.from({ length: Math.max(pkg.length, ci.length) }, (_, i) => i)
    .filter((i) => pkg[i] !== ci[i])
    .map((i) => `#${i + 1}: test:engine runs ${pkg[i] ?? "(nothing)"}, the CI job runs ${ci[i] ?? "(nothing)"}`);
  // The workflow's `working-directory` lines outside its `jobs:` map — where a workflow-level `defaults:` sits, which
  // would move every step that does not set its own directory. Top-level keys are the lines with no indentation.
  const workflowLevelDirs = (yml) => {
    const found = [];
    let inJobs = false;
    for (const line of yml.split("\n").map(stripComment)) {
      if (/^\S/.test(line)) inJobs = line.startsWith("jobs:");
      if (!inJobs && line.includes("working-directory")) found.push(line.trim());
    }
    return found;
  };
  const parityOf = (job, scriptsTest, workflowDirs = []) => {
    const pkg = scriptRunners(scriptsTest), ci = ciStepRunners(job);
    return { scriptsTest: pkg.runners, ciSteps: ci.runners, unresolved: [...pkg.unresolved, ...ci.unresolved, ...workflowDirs],
      mismatches: sequenceMismatches(pkg.runners, ci.runners) };
  };
  // The one predicate the real check and every negative golden share.
  const parityHolds = (p) => p.ciSteps.length > 0 && p.unresolved.length === 0 && p.mismatches.length === 0;
  const missingRunners = (runners) => runners.filter((r) => !existsSync(path.join(repoRoot, r.replace(/ --check$/, ""))));

  const scriptsTest = packageJson.scripts?.["test:engine"] || "";
  const real = parityOf(jobSrc, scriptsTest, workflowLevelDirs(prYml));
  check("the CI job and `npm run test:engine` run the SAME runner files in the SAME order, resolved from where each actually runs — one declaration of what verifying this module means, so a contributor running the documented command runs the whole gate",
    parityHolds(real),
    () => real);
  check("every runner both sides resolve to exists in the repo — two declarations that agree on a path nothing is at would still pass the parity check",
    missingRunners(real.scriptsTest).length === 0,
    () => missingRunners(real.scriptsTest));
  check("the sequence is the full gate, not a subset — the integrity check, EVERY golden runner (this list is the enumeration) and the drift check are all in it",
    ["toolkit/engines/_page-quality/engine/verify-vendor.mjs", "toolkit/engines/classic-to-freedom/tests/run.mjs", "toolkit/engines/classic-to-freedom/tests/run-mapper.mjs",
      "toolkit/engines/classic-to-freedom/tests/run-infra.mjs", "scripts/build-workflows.mjs --check", "toolkit/engines/classic-to-freedom/tests/run-workflow-core.mjs",
      "toolkit/engines/classic-to-freedom/tests/run-workflow-parity.mjs", "toolkit/engines/classic-to-freedom/tests/run-tasks.mjs",
      "toolkit/engines/classic-to-freedom/tests/run-bookkeeping.mjs", "toolkit/engines/classic-to-freedom/tests/run-codemap.mjs", "toolkit/engines/_page-quality/tests/run.mjs",
      "toolkit/engines/page-optimizer/tests/run.mjs", "toolkit/engines/page-optimizer/tests/run-proposals.mjs", "toolkit/engines/page-optimizer/tests/run-apply.mjs",
      "toolkit/engines/classic-to-freedom/tests/run-benchmark-package.mjs"]
      .every((r) => real.scriptsTest.includes(r)),
    () => real.scriptsTest);

  // Negative goldens: the guard must FAIL on the drift it exists to catch, not only pass on today's files.
  const jobLines = jobSrc.split("\n");
  const mapperStep = jobLines.findIndex((l) => l.includes("name: Run mapper goldens"));
  const wdLine = jobLines.findIndex((l, i) => i > mapperStep && l.includes("working-directory:"));
  const swapped = jobLines.map((l, i) => (i === wdLine ? l.replace(/working-directory:.*/, "working-directory: toolkit/engines/build-workflows") : l)).join("\n");
  const swappedParity = parityOf(swapped, scriptsTest);
  check("(negative) a CI step with its working-directory swapped fails the parity check, and the mismatch NAMES the runner that moved",
    mapperStep >= 0 && wdLine > mapperStep && swapped !== jobSrc && !parityHolds(swappedParity)
      && swappedParity.mismatches.length === 1 && swappedParity.mismatches[0].includes("run-mapper.mjs")
      && swappedParity.mismatches[0].includes("toolkit/engines/build-workflows/run-mapper.mjs"),
    () => ({ mapperStep, wdLine, mismatches: swappedParity.mismatches }));
  const pkgSwapped = scriptsTest.replace("toolkit/engines/classic-to-freedom/tests/run-mapper.mjs", "toolkit/engines/tests/run-mapper.mjs");
  const pkgSwappedParity = parityOf(jobSrc, pkgSwapped);
  check("(negative) an incorrect `test:engine` runner path fails the parity check, and the mismatch names the file it resolves to",
    pkgSwapped !== scriptsTest && !parityHolds(pkgSwappedParity) && pkgSwappedParity.mismatches.length === 1
      && pkgSwappedParity.mismatches[0].includes("toolkit/engines/tests/run-mapper.mjs"),
    () => pkgSwappedParity.mismatches);
  check("(negative) a runner path that points at no file is reported missing, and only that one",
    JSON.stringify(missingRunners(["toolkit/engines/classic-to-freedom/tests/no-such-runner.mjs", "scripts/build-workflows.mjs --check"]))
      === JSON.stringify(["toolkit/engines/classic-to-freedom/tests/no-such-runner.mjs"]),
    () => missingRunners(["toolkit/engines/classic-to-freedom/tests/no-such-runner.mjs", "scripts/build-workflows.mjs --check"]));
  // Each synthetic job below is paired with a `test:engine` that runs the same file, so the only thing that can
  // break parity is the construct under test.
  const J = (lines) => lines.join("\n");
  const RUN_IN_C2F = "node toolkit/engines/classic-to-freedom/tests/run.mjs";
  for (const header of ["|", "|-", ">+", ">2"]) {
    const blockParity = parityOf(J(["    steps:", "      - name: Block-scalar step", "        working-directory: toolkit/engines/classic-to-freedom/tests",
      `        run: ${header}`, "          node run.mjs"]), RUN_IN_C2F);
    check(`(negative) a runner inside a \`run: ${header}\` block is reported unresolved, so the parity check fails closed instead of silently dropping the step`,
      !parityHolds(blockParity) && blockParity.ciSteps.length === 0 && blockParity.unresolved.some((u) => u.includes("run.mjs")),
      () => blockParity);
  }
  const jobDefaultsFirst = parityOf(J(["    defaults:", "      run:", "        working-directory: toolkit/engines", "    steps:", "      - run: node run.mjs"]), "node run.mjs");
  check("(negative) a job-level working-directory before `steps:` is reported unresolved and fails the parity check",
    !parityHolds(jobDefaultsFirst) && jobDefaultsFirst.unresolved.some((u) => u.includes("working-directory")),
    () => jobDefaultsFirst);
  const jobDefaultsAfter = parityOf(J(["    steps:", "      - working-directory: toolkit/engines/classic-to-freedom/tests", "        run: node run.mjs",
    "    defaults:", "      run:", "        working-directory: elsewhere"]), RUN_IN_C2F);
  check("(negative) a job-level working-directory AFTER `steps:` is reported unresolved and never rewrites the last step's directory",
    !parityHolds(jobDefaultsAfter) && JSON.stringify(jobDefaultsAfter.ciSteps) === JSON.stringify(["toolkit/engines/classic-to-freedom/tests/run.mjs"])
      && jobDefaultsAfter.unresolved.some((u) => u.includes("working-directory: elsewhere")),
    () => jobDefaultsAfter);
  const workflowDefaults = J(["name: PR checks", "defaults:", "  run:", "    working-directory: elsewhere", "jobs:", "  goldens:", "    steps:", "      - run: node run.mjs"]);
  const workflowDefaultsParity = parityOf(jobBoundarySlice(workflowDefaults, "goldens:"), "node run.mjs", workflowLevelDirs(workflowDefaults));
  check("(negative) a workflow-level `defaults:` working-directory outside the job slice is reported unresolved and fails the parity check",
    !parityHolds(workflowDefaultsParity) && workflowDefaultsParity.unresolved.some((u) => u.includes("working-directory: elsewhere"))
      && ciStepRunners(jobBoundarySlice(workflowDefaults, "goldens:")).unresolved.length === 0 && workflowLevelDirs(prYml).length === 0,
    () => ({ unresolved: workflowDefaultsParity.unresolved, real: workflowLevelDirs(prYml) }));
  // And the README states no claim nothing enforces.
  const readme = readFileSync(fileURLToPath(new URL("./README.md", import.meta.url)), "utf8");
  check("the README does not prescribe its own two-runner subset, nor claim it is 'exactly what the CI job runs' — it points at the one declaration instead",
    !/This is exactly what the CI job/.test(readme) && /npm run test:engine/.test(readme),
    () => readme.split("\n").filter((l) => /CI job|test:engine/.test(l)).slice(0, 5).join("\n"));
}

// The parity check above proves both declarations run the same FILES; it cannot prove a runner works from any
// directory, because the two declarations run from different ones by design. That half is held here: a manifest
// piped on stdin (`-`) makes migrate.mjs take its base directory from the process cwd, so every runner call that
// spawns it that way must pin `cwd`. A manifest passed as a file path sets its own base and needs nothing.
{
  const runnersDir = path.dirname(fileURLToPath(import.meta.url));
  // The source of every `spawnSync(` call, sliced to its balanced closing parenthesis. A scan, not a regex (S8786).
  const spawnCalls = (src) => {
    const calls = [];
    for (let at = src.indexOf("spawnSync("); at >= 0; at = src.indexOf("spawnSync(", at + 1)) {
      let depth = 0, end = at + "spawnSync".length;
      for (; end < src.length; end++) {
        if (src[end] === "(") depth++;
        else if (src[end] === ")" && --depth === 0) break;
      }
      calls.push(src.slice(at, end + 1));
    }
    return calls;
  };
  // migrate.mjs followed by `"-"` or a spread (a wrapper forwarding its caller's arguments, which may be `-`).
  const spawnsStdinMigrate = (call) => /(?:migrate\.mjs"\)|MIGRATE), *(?:"-"|\.\.\.)/.test(call);
  const unpinned = (call) => spawnsStdinMigrate(call) && !/\bcwd:/.test(call);
  // run-infra.mjs is left out: the synthetic calls below are string literals in it.
  const runnerFiles = readdirSync(runnersDir).filter((f) => f.endsWith(".mjs") && f !== "run-infra.mjs");
  const calls = runnerFiles.flatMap((f) => spawnCalls(readFileSync(path.join(runnersDir, f), "utf8")).map((call) => ({ f, call })));
  const offenders = calls.filter(({ call }) => unpinned(call)).map(({ f, call }) => `${f}: ${call.slice(0, 140)}`);
  check("every golden runner that spawns migrate.mjs with a manifest on stdin pins the child's `cwd`, so the goldens pass from any directory (`npm run test:engine` runs them from the repository root, CI from the test directory)",
    offenders.length === 0, () => offenders);
  check("the stdin-spawn scan sees the real call sites (run-mapper's runMigrate and run-tasks' stdin helpers), so a green result is not an empty scan",
    // Both runners that pipe a manifest are seen, through at least the three stdin spawns they hold.
    (() => {
      const seen = calls.filter(({ call }) => spawnsStdinMigrate(call));
      return seen.length >= 3 && ["run-mapper.mjs", "run-tasks.mjs"].every((f) => seen.some((c) => c.f === f));
    })(),
    () => calls.filter(({ call }) => spawnsStdinMigrate(call)).map(({ f }) => f));
  check("(negative) an unpinned stdin spawn is flagged, while a pinned one and a file-path spawn are not",
    unpinned('spawnSync(process.execPath, [MIGRATE, "-", ...args], { input: m, encoding: "utf8" })')
      && unpinned('spawnSync(process.execPath, [path.join(ENGINE_DIR, "migrate.mjs"), "-"], { input: m })')
      && !unpinned('spawnSync(process.execPath, [MIGRATE, "-"], { cwd: DIR, input: m })')
      && !unpinned('spawnSync(process.execPath, [MIGRATE, manifestPath, "--next"], { encoding: "utf8" })'),
    () => "scan predicate");
  check("(negative) the call slicer follows nested parentheses to the call's own closing one",
    spawnCalls('x = spawnSync(a, [b(c)], { input: JSON.stringify(m) }); y = 1;')[0] === 'spawnSync(a, [b(c)], { input: JSON.stringify(m) })',
    () => spawnCalls('x = spawnSync(a, [b(c)], { input: JSON.stringify(m) }); y = 1;'));
}


// The orchestrator contract says ASK the engine which task to start. That instruction is the whole
// point of the `--next` mode: without it the mode exists and nobody calls it, and the run goes back to scheduling
// off `index.md` — a DERIVED report whose columns have already moved under a caller parsing them. A doc lint,
// because the thing that can silently regress is a sentence, and the failure is invisible (every gate still
// passes; the orchestrator simply re-derives a decision the engine already makes, and the two then disagree).
{
  // Step 7 is split by reader: SKILL.md keeps the six rules in short form with the `--next` invocation, and sends the
  // driver to `references/orchestrate-build.md` ONCE, at approval, for the contract in full. So each sentence is
  // linted in the file that carries it, and each slice has its own anti-vacuity guard. Both are whitespace-flattened:
  // these docs hard-wrap, and a phrase straddling a line break is still the same sentence.
  const flatten = (t) => t.replace(/\s+/g, " ");
  const read = (rel) => readFileSync(fileURLToPath(new URL("../../../skills/classic-to-freedom-migration/" + rel, import.meta.url)), "utf8");
  const skill = read("SKILL.md");
  const orchestrate = read("references/orchestrate-build.md");
  const engineReadme = readFileSync(new URL("../engine/README.md", import.meta.url), "utf8");
  const step7 = flatten(skill.slice(skill.indexOf("### 7. Implement The Approved Plan"), skill.indexOf("### 8.")));
  const orchStep7 = flatten(orchestrate.slice(orchestrate.indexOf("## Step 7"), orchestrate.indexOf("## Step 8")));
  const orchStep8 = orchestrate.slice(orchestrate.indexOf("## Step 8"));
  check("doc lint (anti-vacuity): SKILL.md step 7 was located and is a real section — a slice that came back empty would make every check below pass while reading nothing",
    () => step7.length > 2000 && /7\.2 The orchestrator contract/.test(step7),
    () => ({ len: step7.length, head: step7.slice(0, 120) }));
  check("doc lint (anti-vacuity): the orchestration reference's step 7 was located and holds the contract in full",
    () => orchStep7.length > 20000 && /7\.2 The orchestrator contract/.test(orchStep7) && /7\.5 Repair/.test(orchStep7),
    () => ({ len: orchStep7.length, head: orchStep7.slice(0, 120) }));
  check("doc lint: SKILL.md step 7 sends the driver to the orchestration reference ONCE, when the plan is approved — a reference nothing sends the driver to is a contract nobody reads",
    () => /read `\.\/references\/orchestrate-build\.md` ONCE/.test(step7),
    () => step7.slice(0, 600));
  check("doc lint (AC4): step 7 carries the INVOCATION — the orchestrator is given the command that answers which task to start, not left to infer that one exists",
    () => /--tasks <migration-folder>\/build-tasks --next/.test(step7) && /--tasks <migration-folder>\/build-tasks --next/.test(orchStep7),
    () => step7.split("`").filter((l) => /--next/.test(l)).slice(0, 4));
  check("doc lint (AC4): step 7 says DO NOT pick the next task off `index.md` — the instruction that stops the contract regressing to scheduling off a derived report",
    () => /do not pick one from `index\.md`/i.test(step7) && /do not pick one from `index\.md`/i.test(orchStep7)
      && /where you pick the next task from/i.test(orchStep7),
    () => orchStep7.split(". ").filter((l) => /index\.md/.test(l)).slice(0, 6));
  check("doc lint (AC4): step 7 does not instruct the caller to hand tasks out in the `Step` order the index lists — that sentence and `--next` are two answers to one question, and a reader is free to follow either",
    () => ![step7, orchStep7].some((t) => /One task at a time, in the `Step` order the index lists/.test(t)),
    () => orchStep7.split(". ").filter((l) => /`Step` order/.test(l)).slice(0, 4));
  check("doc lint (AC4): step 7 states what each empty answer asks of the reader — in particular that `waiting` is not a failure and a halted run exits 2, because an orchestrator acts on the exit code",
    () => /is not a failure/.test(orchStep7) && /exits? \*\*2\*\*|exit \*\*2\*\*/.test(orchStep7),
    () => orchStep7.split(". ").filter((l) => /exit|failure/i.test(l)).slice(0, 6));
  check("doc lint: the engine README documents the mode, its verdicts and the clock-is-not-in-flight rule — the reference a reader reaches for when the skill's summary is not enough",
    () => /--tasks <dir> --next/.test(engineReadme) && /KEEPS its clock/.test(engineReadme)
      && /startBlocker/.test(engineReadme),
    () => engineReadme.split("\n").filter((l) => /--next/.test(l)).slice(0, 4));

  // Step 8's exit-code dictionary is where an orchestrator looks up "what does exit 2 mean?". Every check above is
  // sliced to step 7, so a verdict added to the engine and documented only there leaves the dictionary answering the
  // same question a second, shorter way, and nothing sees it. Assert the count the dictionary states matches the
  // verdicts it enumerates, and that every verdict the engine can print has an entry. The dictionary is one
  // paragraph, hard-wrapped, so it is read as a paragraph and flattened.
  const dictLine = flatten(orchStep8.split(/\n\s*\n/).find((p) => /^\*\*Exit 2 is [A-Z]+ different verdicts/.test(p.trimStart())) || "").trim();
  const statedCounts = { THREE: 3, FOUR: 4, FIVE: 5, SIX: 6, SEVEN: 7 };
  const verdictMarks = (dictLine.match(/⛔/g) || []).length;
  // A REFUSAL is one of them: a mode that declines to touch the folder prints its banner and exits 2 like any
  // other verdict, so a dictionary that left it out would send a reader looking up that banner to nothing.
  const exit2Verdicts = ["VERIFY INCOMPLETE", "GATE BLOCKED", "DISPATCH GATE", "NOT BUILT", "RUN HALTED", "NOTHING WRITTEN", "EVIDENCE MIS-FILED"];
  check("doc lint: step 8's exit-2 dictionary states as many verdicts as it enumerates — the count and the list are two answers to one question, and a reader is free to believe either",
    () => {
      const stated = statedCounts[(/^\*\*Exit 2 is ([A-Z]+) /.exec(dictLine) || [])[1]];
      return Boolean(stated) && stated === verdictMarks;
    },
    () => ({ dictLine: dictLine.slice(0, 160), verdictMarks }));
  check("doc lint: every exit-2 verdict the engine can print has an entry in step 8's dictionary — including the halted run, whose remedy is a decision rather than a command",
    () => exit2Verdicts.every((v) => dictLine.includes(v)),
    () => ({ missing: exit2Verdicts.filter((v) => !dictLine.includes(v)) }));
}

console.log("\n===== run diagnostics (offline, injected runner) =====");
{
  // A stubbed runner stands in for clio and git, so every branch is exercised without a network or a clio install.
  const tmp = mkdtempSync(path.join(os.tmpdir(), "diag-"));
  const settings = path.join(tmp, "appsettings.json");
  writeFileSync(settings, JSON.stringify({ Environments: { Demo: { Uri: "https://demo.example", Password: "secret" } } }));
  const clioInfo = `[INF] - clio:   8.1.0.134\n[INF] - gate:   2.0.0.53\n[INF] - settings file path: ${settings}\n`;
  const stand = "[WAR] - cliogate is not installed\n" + JSON.stringify({ coreVersion: "10.0.0.858", dbEngineType: "PostgreSql",
    frameworkDescription: ".NET Framework 4.8", user: { displayValue: "Supervisor" }, userAccount: { displayValue: "Our company" } });
  const runner = (over = {}) => (cmd, args) => {
    const key = `${cmd} ${args.filter((a) => !a.startsWith("/") && !/^[A-Z]:/.test(a)).join(" ")}`;
    if (key in over) return over[key];
    if (key === "clio info") return { ok: true, out: clioInfo };
    if (key.startsWith("clio get-info")) return { ok: true, out: stand };
    if (key === "git -C rev-parse --abbrev-ref HEAD") return { ok: true, out: "feature/x\n" };
    if (key === "git -C rev-parse --short HEAD") return { ok: true, out: "abc1234\n" };
    return { ok: false, out: "" };
  };
  const root = path.join(tmp, "plugin");
  const mk = (rel, content) => { const f = path.join(root, rel); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, content); };
  mk(".codex-plugin/plugin.json", JSON.stringify({ version: "1.12.0" }));
  const out = diag.render(diag.collect({ environment: "demo", root, run: runner() }));
  check("diagnostics: the skill version is read from the first plugin.json present, and a non-git install prints no branch/commit (it is not an error)",
    () => out.includes("**Migration plugin:** `1.12.0`\n") && !/branch|commit/.test(out.split("\n")[2]), () => out);
  check("diagnostics: clio and bundled cliogate versions come from `clio info`", () => out.includes("`8.1.0.134` (CLI on PATH) · bundled cliogate `2.0.0.53`"), () => out);
  check("diagnostics: the stand URL is looked up case-insensitively in the clio settings file, and nothing else from that entry is printed",
    () => out.includes("`demo` · `https://demo.example`") && !out.includes("secret"), () => out);
  check("diagnostics: the stand line carries version, DB and framework, a missing product reads `unknown (cliogate not installed)`, and the session's user/account never appear",
    () => out.includes("Creatio `10.0.0.858` · product unknown (cliogate not installed) · DB `PostgreSql` · `.NET Framework 4.8`")
      && !/Supervisor|Our company/.test(out), () => out);
  mkdirSync(path.join(root, ".git"), { recursive: true });
  const withGit = diag.render(diag.collect({ environment: "demo", root, run: runner() }));
  check("diagnostics: a git checkout adds its branch and short commit", () => withGit.includes("`1.12.0` · branch `feature/x` · commit `abc1234`"), () => withGit);
  const detached = diag.render(diag.collect({ environment: "demo", root, run: runner({ "git -C rev-parse --abbrev-ref HEAD": { ok: true, out: "HEAD\n" } }) }));
  check("diagnostics: a detached checkout says so instead of printing the literal `HEAD` as a branch", () => detached.includes("branch detached · commit `abc1234`"), () => detached);
  const down = diag.render(diag.collect({ environment: "demo", root, run: runner({ "clio get-info -e demo": { ok: false, out: "[ERR] - Could not connect to the Creatio application at 'https://demo.example'." } }) }));
  check("diagnostics: an unreachable stand is `unknown (<clio's reason>)`, and the other lines are still filled",
    () => down.includes("- **Stand:** unknown (Could not connect to the Creatio application at 'https://demo.example'.)") && down.includes("`8.1.0.134`"), () => down);
  const noClio = diag.render(diag.collect({ environment: "demo", root, run: () => ({ ok: false, error: "clio not found on PATH" }) }));
  check("diagnostics: with no clio every clio-derived value names that reason instead of failing",
    () => noClio.includes("**clio:** unknown (clio not found on PATH)") && noClio.includes("**Stand:** unknown (clio not found on PATH)"), () => noClio);
  const bare = diag.render(diag.collect({ root: tmp, run: runner() }));
  check("diagnostics: no plugin.json and no --environment still render a block, each gap with its reason",
    () => bare.includes("unknown (no plugin.json beside the skill)") && bare.includes("unknown (no --environment given)") && !bare.includes("**Stand:**"), () => bare);
  // The Claude Code plugin cache is not a git checkout; its build comes from the registry beside the cache.
  const plugins = path.join(tmp, "plugins");
  const cached = path.join(plugins, "cache", "creatio", "toolkit", "1.12.0");
  mkdirSync(path.join(cached, ".claude-plugin"), { recursive: true });
  writeFileSync(path.join(cached, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "1.12.0" }));
  const listing = path.join(tmp, "listing");
  mkdirSync(path.join(listing, ".claude-plugin"), { recursive: true });
  writeFileSync(path.join(plugins, "installed_plugins.json"), JSON.stringify({ version: 2, plugins: {
    "toolkit@other": [{ installPath: path.join(plugins, "cache", "other", "toolkit", "1.12.0"), gitCommitSha: "ffffffffffffffffffffffffffffffffffffffff" }],
    "toolkit@creatio": [{ installPath: cached, gitCommitSha: "a5d7e1fd9c62aaaabbbbccccddddeeeeffff0000" }] } }));
  writeFileSync(path.join(plugins, "known_marketplaces.json"), JSON.stringify({ creatio: { installLocation: listing } }));
  const listPlugins = (source) => writeFileSync(path.join(listing, ".claude-plugin", "marketplace.json"), JSON.stringify({ plugins: [{ name: "toolkit", source }] }));
  listPlugins({ source: "url", url: "https://example/toolkit.git", ref: "feature/ENG-1-x" });
  const fromRegistry = diag.render(diag.collect({ root: cached, run: runner() }));
  check("diagnostics: a plugin cache without `.git` reads the installed commit from `installed_plugins.json` (the record whose installPath is this dir) and the branch from the marketplace ref",
    () => fromRegistry.includes("`1.12.0` · branch `feature/ENG-1-x` (marketplace ref) · commit `a5d7e1f`"), () => fromRegistry);
  const registryD = diag.collect({ environment: "demo", root: cached, run: runner({ "clio get-info -e demo": { ok: false, out: "[ERR] - timeout" } }) });
  const registryJson = JSON.stringify(registryD);
  check("diagnostics: the `--json` object renders through `normalize` exactly as the CLI block — registry branch, commit and a stand error survive the round trip into the plan",
    () => diag.render(diag.normalize(JSON.parse(registryJson), (s) => s)) === diag.render(registryD), () => diag.render(registryD));
  listPlugins({ source: "github", repo: "o/toolkit" });
  writeFileSync(path.join(plugins, "known_marketplaces.json"), JSON.stringify({ creatio: { installLocation: listing, source: { source: "github", repo: "o/m", ref: "release" } } }));
  const marketRef = diag.render(diag.collect({ root: cached, run: runner() }));
  check("diagnostics: a plugin entry with no ref takes the branch from the marketplace source ref",
    () => marketRef.includes("branch `release` (marketplace ref) · commit `a5d7e1f`"), () => marketRef);
  writeFileSync(path.join(plugins, "known_marketplaces.json"), JSON.stringify({ creatio: { installLocation: listing } }));
  const commitOnly = diag.render(diag.collect({ root: cached, run: runner() }));
  check("diagnostics: a registry record whose marketplace names no branch prints the commit alone, never `detached`",
    () => commitOnly.includes("`1.12.0` · commit `a5d7e1f`\n") && !commitOnly.includes("detached"), () => commitOnly);
  // The registry names the cache by the path Claude Code wrote; a symlinked config dir reaches the same directory.
  const linked = path.join(tmp, "linked-plugins");
  let symlinked = true;
  try { symlinkSync(plugins, linked, "dir"); } catch { symlinked = false; }
  if (symlinked) {
    writeFileSync(path.join(plugins, "installed_plugins.json"), JSON.stringify({ version: 2, plugins: {
      "toolkit@creatio": [{ installPath: path.join(linked, "cache", "creatio", "toolkit", "1.12.0"), gitCommitSha: "a5d7e1fd9c62aaaabbbbccccddddeeeeffff0000" }] } }));
    const viaLink = diag.render(diag.collect({ root: cached, run: runner() }));
    check("diagnostics: a registry installPath that reaches the cache through a symlink still matches it",
      () => viaLink.includes("commit `a5d7e1f`"), () => viaLink);
  }
  writeFileSync(path.join(plugins, "installed_plugins.json"), JSON.stringify({ version: 2, plugins: { "toolkit@creatio": [{ installPath: cached, gitCommitSha: "" }] } }));
  const noSha = diag.render(diag.collect({ root: cached, run: runner() }));
  check("diagnostics: a registry record with an empty commit prints the version alone and does not throw",
    () => noSha.includes("**Migration plugin:** `1.12.0`\n"), () => noSha);
  mkdirSync(path.join(cached, ".git"));
  const checkoutWins = diag.render(diag.collect({ root: cached, run: runner() }));
  check("diagnostics: a git checkout is read from git even when a registry record exists — git names the commit that is on disk",
    () => checkoutWins.includes("branch `feature/x` · commit `abc1234`"), () => checkoutWins);
  const json = spawnSync(process.execPath, [path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../engine/diagnostics.mjs"), "--json"],
    { encoding: "utf8", env: { PATH: "" } });
  check("diagnostics: `--json` prints the same values as one object, the shape `manifest.runDiagnostics` takes",
    () => { const d = JSON.parse(json.stdout); return json.status === 0 && typeof d.skillVersion === "string" && d.clioVersion === "unknown (clio not found on PATH)"; },
    () => json.stdout);
  check("diagnostics: the CLI entry point exits 0 and prints the block even when nothing can be read",
    () => {
      const r = spawnSync(process.execPath, [path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../engine/diagnostics.mjs")],
        { encoding: "utf8", env: { PATH: "" } });
      return r.status === 0 && r.stdout.startsWith("### Run diagnostics") && r.stdout.includes("unknown (clio not found on PATH)");
    });

  // The checks above inject a runner or empty PATH, so they reach only the not-found branch of the PATH lookup.
  // These give the lookup a real directory tree, with env and platform injected, so a hit is exercised on every OS.
  const bin = (rel) => { const d = path.join(tmp, "bin", rel); mkdirSync(d, { recursive: true }); return d; };
  const posixDir = bin("posix");
  writeFileSync(path.join(posixDir, "clio"), "");
  check("diagnostics: findOnPath returns the tool's absolute path from a POSIX PATH hit",
    () => diag.findOnPath("clio", { PATH: [bin("empty"), posixDir].join(path.delimiter) }, "linux") === path.join(posixDir, "clio"));
  const shadowDir = bin("shadow");
  mkdirSync(path.join(shadowDir, "clio"));
  check("diagnostics: findOnPath skips a directory named like the tool and keeps searching PATH",
    () => diag.findOnPath("clio", { PATH: [shadowDir, posixDir].join(path.delimiter) }, "linux") === path.join(posixDir, "clio"));
  const winDir = bin("win");
  writeFileSync(path.join(winDir, "clio.exe"), "");
  check("diagnostics: on win32 findOnPath reads `Path` when `PATH` is absent and tries PATHEXT extensions lowercased",
    () => diag.findOnPath("clio", { Path: winDir, PATHEXT: ".EXE;.CMD" }, "win32") === path.join(winDir, "clio.exe"));
  check("diagnostics: on win32 findOnPath does not take an extensionless file for the tool",
    () => diag.findOnPath("clio", { Path: posixDir, PATHEXT: ".EXE;.CMD" }, "win32") === null);
  // defaultRun reads the real process PATH; node itself is the child, so no extra tool has to be installed.
  const nodeName = path.basename(process.execPath, path.extname(process.execPath));
  const savedPath = process.env.PATH;
  process.env.PATH = [path.dirname(process.execPath), savedPath].filter(Boolean).join(path.delimiter);
  try {
    const answered = diag.defaultRun(nodeName, ["-e", "process.stdout.write('hi')"]);
    check("diagnostics: defaultRun spawns a tool found on PATH and returns its output",
      () => answered.ok === true && answered.out === "hi" && answered.status === 0, () => answered);
    const silent = diag.defaultRun(nodeName, ["-e", "setTimeout(() => {}, 10000)"], 300);
    check("diagnostics: defaultRun maps a timed-out child to `no answer in N s`",
      () => silent.ok === false && silent.error === "no answer in 0.3 s", () => silent);
    // A tool that is a batch file, in a folder whose name holds the characters cmd.exe reads as its own.
    if (process.platform === "win32") {
      const cmdDir = bin("batch & co");
      writeFileSync(path.join(cmdDir, "batchtool.cmd"), `@echo off\r\n"${process.execPath}" %*\r\n`);
      process.env.PATH = [cmdDir, process.env.PATH].join(path.delimiter);
      const viaBatch = diag.defaultRun("batchtool", ["-p", "process.argv[1]", "My stand & co"]);
      check("diagnostics: defaultRun starts a tool that is a batch file and hands its arguments on unchanged",
        () => viaBatch.ok === true && viaBatch.out.trim() === "My stand & co", () => viaBatch);
      const failing = diag.defaultRun("batchtool", ["-e", "process.exit(3)"]);
      check("diagnostics: defaultRun reads the exit code of the tool a batch file runs", () => failing.ok === false && failing.status === 3, () => failing);
      const startedAt = Date.now();
      const silentBatch = diag.defaultRun("batchtool", ["-e", "setTimeout(() => {}, 15000)"], 1000);
      check("diagnostics: defaultRun stops waiting for a batch file at the timeout",
        () => silentBatch.ok === false && silentBatch.error === "no answer in 1 s" && Date.now() - startedAt < 10000, () => ({ ...silentBatch, waited: Date.now() - startedAt }));
    } else {
      console.log("  – skipped off Windows: a tool that is a batch file");
    }
  } finally {
    process.env.PATH = savedPath;
  }
  rmSync(tmp, { recursive: true, force: true });
}

/* ---- freshness of the pinned external inputs: Node baseline, vendored parser, component index ---- */
// A logger that drops everything, for the report functions whose output is not under test.
const quiet = { log() {}, warn() {}, error() {} };
// Runs `fn` with GITHUB_STEP_SUMMARY pointed at a fresh temp file and returns what `fn` appended to it, so a check that
// reports through the step summary never writes into the summary of the CI job running these goldens.
const withStepSummary = (fn) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "step-summary-"));
  const file = path.join(dir, "summary.md");
  writeFileSync(file, "");
  const saved = process.env.GITHUB_STEP_SUMMARY;
  process.env.GITHUB_STEP_SUMMARY = file;
  try {
    const result = fn();
    return { result, summary: readFileSync(file, "utf8") };
  } finally {
    if (saved === undefined) delete process.env.GITHUB_STEP_SUMMARY; else process.env.GITHUB_STEP_SUMMARY = saved;
    rmSync(dir, { recursive: true, force: true });
  }
};
{
  console.log("\n--- Node baseline: one version, in .nvmrc, for every workflow and the engine's declared floor ---");
  const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
  const nvmrc = readFileSync(path.join(repoRoot, ".nvmrc"), "utf8").trim();
  const enginePkg = JSON.parse(readFileSync(path.join(repoRoot, "toolkit/engines/classic-to-freedom/engine/package.json"), "utf8"));
  // Every setup-node step must read `.nvmrc`; a step that names its own Node (`node-version:`) or none is reported,
  // as `file: N setup-node step(s), M reading .nvmrc, K literal node-version`.
  const offBaseline = (files) => files.flatMap(([file, text]) => {
    const lines = text.split("\n").map((l) => l.trim());
    const steps = lines.filter((l) => l.includes("actions/setup-node@")).length;
    const fromFile = lines.filter((l) => ["node-version-file: .nvmrc", "node-version-file: '.nvmrc'", 'node-version-file: ".nvmrc"'].includes(l)).length;
    const literal = lines.filter((l) => l.startsWith("node-version:")).length;
    return steps === fromFile && literal === 0 ? [] : [`${file}: ${steps} setup-node step(s), ${fromFile} reading .nvmrc, ${literal} literal node-version`];
  });
  const workflowDir = path.join(repoRoot, ".github/workflows");
  const workflows = readdirSync(workflowDir).filter((f) => /\.ya?ml$/.test(f)).map((f) => [f, readFileSync(path.join(workflowDir, f), "utf8")]);
  check("node baseline: .nvmrc holds a bare major version and the engine package.json declares `engines.node` as `>=` that major",
    () => /^\d+$/.test(nvmrc) && enginePkg.engines?.node === `>=${nvmrc}`, () => ({ nvmrc, engines: enginePkg.engines }));
  check("node baseline: the workflows set Node up at all (the .nvmrc check below is not vacuous)",
    () => workflows.some(([, text]) => /actions\/setup-node@/.test(text)), () => workflows.map(([f]) => f));
  check("node baseline: every workflow setup-node step reads .nvmrc and none names its own Node version",
    () => offBaseline(workflows).length === 0, () => offBaseline(workflows));
  check("node baseline: a step with its own `node-version`, or with none, is reported; one reading .nvmrc is not",
    () => offBaseline([
      ["a.yml", "- uses: actions/setup-node@x\n  with:\n    node-version: '20'"],
      ["b.yml", "- uses: actions/setup-node@x"],
      ["c.yml", "- uses: actions/setup-node@x\n  with:\n    node-version-file: .nvmrc"],
    ]).map((l) => l.split(":")[0]).join() === "a.yml,b.yml");
}

{
  console.log("\n--- vendored parser freshness (check-vendor-freshness.mjs) ---");
  const fresh = await import("../../../../scripts/check-vendor-freshness.mjs");
  const shared = await import("../../../../scripts/lib/scheduled-check.mjs");
  check("scheduled checks: versions compare numerically per part, not as strings, and a non-release string is never newer",
    () => shared.isNewer("8.19.0", "8.17.0") && !shared.isNewer("8.9.0", "8.17.0") && shared.isNewer("9.0.0", "8.99.99")
      && !shared.isNewer("8.17.0", "8.17.0") && !shared.isNewer("not-a-version", "8.17.0") && !shared.isNewer("8.20.0-rc.1", "8.19.0"));
  const provDir = mkdtempSync(path.join(os.tmpdir(), "vendor-pins-"));
  const provFile = path.join(provDir, "provenance.json");
  writeFileSync(provFile, JSON.stringify({ files: {
    "a.cjs": { package: "acorn", version: "8.17.0" },
    "b.cjs": { package: "acorn", version: "8.17.0" },
    "c.cjs": { package: "other", version: "1.2.3" },
    "d.txt": { license: "MIT" },
  } }));
  const { pins } = shared.readVendorPins(provFile);
  check("scheduled checks: readVendorPins returns each package@version once and leaves out entries that pin no package",
    () => pins.map((p) => `${p.package}@${p.version}`).join() === "acorn@8.17.0,other@1.2.3", () => pins);
  check("scheduled checks: readVendorPins skips with a reason when the manifest is absent",
    () => /nothing pinned/.test(shared.readVendorPins(path.join(provDir, "missing.json")).skip || ""));
  rmSync(provDir, { recursive: true, force: true });
  const latest = { acorn: "8.19.0", other: "1.2.3" };
  const stale = await fresh.vendorFreshness(pins, async (pkg) => latest[pkg]);
  check("vendor freshness: a pin older than npm latest is stale and names both versions; an equal pin is current",
    () => stale.length === 2
      && stale[0].status === "stale" && stale[0].pinned === "8.17.0" && stale[0].latest === "8.19.0"
      && stale[1].status === "current", () => stale);
  check("vendor freshness: a stale pin exits 1", () => fresh.reportFreshness(stale, quiet) === 1);
  const current = await fresh.vendorFreshness([{ package: "acorn", version: "8.19.0" }], async () => "8.19.0");
  check("vendor freshness: every pin current exits 0", () => current[0].status === "current" && fresh.reportFreshness(current, quiet) === 0, () => current);
  const down = await fresh.vendorFreshness(pins, async () => { throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } }); });
  const warned = [];
  const { result: downExit, summary: downSummary } = withStepSummary(() => fresh.reportFreshness(down, { ...quiet, warn: (m) => warned.push(m) }));
  check("vendor freshness: an unreachable registry is NOT CHECKED with its reason, raises a ::warning:: annotation and a step-summary line, and exits 0, never stale",
    () => down.every((r) => r.status === "unchecked" && r.reason === "ENOTFOUND") && downExit === 0
      && warned.some((m) => m.startsWith("::warning title=Vendored code freshness NOT checked::"))
      && downSummary.startsWith("⚠️ 2 of 2 vendored pin(s) NOT CHECKED"), () => ({ down, warned, downSummary }));
  const { summary: staleSummary } = withStepSummary(() => fresh.reportFreshness(stale, quiet));
  check("vendor freshness: a confirmed stale pin writes no NOT CHECKED line to the step summary", () => staleSummary === "", () => staleSummary);
  // The CLI end to end, offline: a proxy that refuses every connection makes the registry unreachable, so the run must
  // reach main(), report NOT CHECKED and exit 0.
  const cliSummaryDir = mkdtempSync(path.join(os.tmpdir(), "freshness-cli-"));
  const cliSummary = path.join(cliSummaryDir, "summary.md");
  writeFileSync(cliSummary, "");
  const cli = spawnSync(process.execPath, [fileURLToPath(new URL("../../../../scripts/check-vendor-freshness.mjs", import.meta.url))], {
    encoding: "utf8", timeout: 60000,
    env: { ...process.env, NODE_OPTIONS: "", NODE_USE_ENV_PROXY: "1", HTTPS_PROXY: "http://127.0.0.1:9", https_proxy: "http://127.0.0.1:9", NO_PROXY: "", no_proxy: "", GITHUB_STEP_SUMMARY: cliSummary },
  });
  const cliSummaryText = readFileSync(cliSummary, "utf8");
  rmSync(cliSummaryDir, { recursive: true, force: true });
  check("vendor freshness: run as a script it reads the real provenance pins, reports an unreachable registry as NOT CHECKED in the step summary and exits 0",
    () => cli.status === 0 && /acorn@\d+\.\d+\.\d+: NOT CHECKED/.test(cli.stdout + cli.stderr) && /NOT CHECKED/.test(cliSummaryText),
    () => ({ status: cli.status, out: (cli.stdout + cli.stderr).slice(0, 400), cliSummaryText }));
  const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  check("vendor freshness: npmLatest reads the `latest` record's version and asks for exactly that record",
    await (async () => {
      let url;
      const v = await fresh.npmLatest("acorn", async (u) => { url = u; return res(200, { version: "8.19.0" }); });
      return v === "8.19.0" && url === "https://registry.npmjs.org/acorn/latest";
    })());
  check("vendor freshness: npmLatest throws on a registry error status rather than returning a version",
    await fresh.npmLatest("acorn", async () => res(503, {})).then(() => false, (e) => /HTTP 503/.test(e.message)));
}

{
  console.log("\n--- component index freshness (build-registry-index.mjs) ---");
  const bri = await import("../../../../scripts/build-registry-index.mjs");
  const registry = (types) => Buffer.from(JSON.stringify({ components: types.map((t) => ({ componentType: t, inputs: { caption: { type: "string" } } })) }));
  const shaOf = (raw) => createHash("sha256").update(raw).digest("hex");
  // An in-memory CDN: `published` maps a version to its bytes, `down` lists the versions whose request fails.
  const fakeCdn = (published, down = new Set()) => {
    const calls = [];
    const fetchFn = async (url) => {
      const version = /\/([^/]+)\/ComponentRegistry\.json$/.exec(url)[1];
      calls.push(version);
      if (down.has(version)) throw new TypeError("fetch failed", { cause: { code: "ECONNRESET" } });
      const raw = published[version];
      return raw
        ? { ok: true, status: 200, arrayBuffer: async () => raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length) }
        : { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    };
    return { fetchFn, calls };
  };

  check("component index: versions sort numerically with `latest` last and anything else dropped",
    () => bri.sortVersions(["latest", "10.0.0", "8.3.10", "8.3.4", "junk"]).join() === "8.3.4,8.3.10,10.0.0,latest");
  check("component index: the versions after X.Y.Z are its next patch, next minor and next major",
    () => bri.nextVersions("10.1.0").join() === "10.1.1,10.2.0,11.0.0");

  const built = bri.buildIndex([{ version: "8.3.4", raw: registry(["crt.A"]) }, { version: "latest", raw: registry(["crt.A", "crt.B"]) }]);
  check("component index: buildIndex records each component's versions as a bitmask over meta.versions and each source's SHA-256",
    () => built.meta.versions.join() === "8.3.4,latest" && built.components["crt.A"].v === 3 && built.components["crt.B"].v === 2
      && built.meta.sources[1].sha256 === shaOf(registry(["crt.A", "crt.B"])), () => built.meta);

  const published = {
    "8.3.4": registry(["crt.A"]), "8.3.5": registry(["crt.A"]),
    "10.0.0": registry(["crt.A"]), "10.1.0": registry(["crt.A"]), "10.2.0": registry(["crt.A", "crt.B"]),
    latest: registry(["crt.A", "crt.B"]),
  };
  const found = await bri.discoverVersions(["8.3.4", "10.0.0", "latest"], fakeCdn(published).fetchFn, "https://cdn.test/");
  check("component index: discovery follows each version it finds (10.1.0, then 10.2.0) and the next patch of an older line (8.3.5)",
    () => found.found.map((f) => f.version).toSorted((a, b) => a.localeCompare(b)).join() === "10.1.0,10.2.0,8.3.5" && found.errors.length === 0, () => found);
  const noNew = fakeCdn({ "10.0.0": registry(["crt.A"]) });
  const none = await bri.discoverVersions(["10.0.0"], noNew.fetchFn, "https://cdn.test/");
  check("component index: an absent probe (404) is never taken for a version, and discovery stops when nothing new answers",
    () => none.found.length === 0 && none.errors.length === 0 && noNew.calls.join() === "10.0.1,10.1.0,11.0.0", () => noNew.calls);

  const meta = (versions) => ({ versions, sources: versions.map((v) => ({ version: v, sha256: shaOf(published[v]) })) });
  const allMatch = await bri.checkIndex(meta(["8.3.4", "8.3.5", "10.0.0", "10.1.0", "10.2.0", "latest"]), fakeCdn(published).fetchFn, "https://cdn.test/");
  check("component index: every recorded registry unchanged and nothing newer published exits 0",
    () => allMatch.changed.length + allMatch.added.length + allMatch.unchecked.length === 0 && bri.reportCheck(allMatch, quiet) === 0, () => allMatch);
  const moved = { ...published, latest: registry(["crt.A", "crt.B", "crt.C"]) };
  const stale = await bri.checkIndex(meta(["8.3.4", "10.0.0", "latest"]), fakeCdn(moved).fetchFn, "https://cdn.test/");
  check("component index: a changed recorded registry and an unindexed version are both reported, naming the versions, and exit 1",
    () => stale.changed.map((c) => c.version).join() === "latest" && stale.added.toSorted((a, b) => a.localeCompare(b)).join() === "10.1.0,10.2.0,8.3.5"
      && bri.reportCheck(stale, quiet) === 1, () => stale);
  const outage = await bri.checkIndex(meta(["8.3.4", "latest"]), fakeCdn(published, new Set(["latest", "8.3.5"])).fetchFn, "https://cdn.test/");
  const { result: outageExit, summary: outageSummary } = withStepSummary(() => bri.reportCheck(outage, quiet));
  check("component index: an unreachable CDN is NOT CHECKED with its reason, writes a step-summary line and exits 0, never read as changed or absent",
    () => outage.changed.length === 0 && outage.missing.length === 0
      && outage.unchecked.some((u) => u.version === "latest" && u.reason === "ECONNRESET")
      && outage.unchecked.some((u) => u.version === "8.3.5") && outageExit === 0
      && /^⚠️ \d+ version\(s\) NOT CHECKED \(.*latest.*\)/.test(outageSummary), () => ({ outage, outageSummary }));
  const recordedGone = await bri.checkIndex(meta(["8.3.4", "latest"]), fakeCdn({ latest: published.latest }).fetchFn, "https://cdn.test/");
  check("component index: a recorded version the CDN answers 404 for is a confirmed divergence that names the version and exits 1",
    () => recordedGone.missing.join() === "8.3.4" && recordedGone.unchecked.length === 0 && bri.reportCheck(recordedGone, quiet) === 1, () => recordedGone);

  // A CDN that answers HTTP 200 with an HTML page (maintenance, or an SPA fallback) for every version `published`
  // does not hold — the 2xx-but-not-a-registry case.
  const html = Buffer.from("<!doctype html><title>Down for maintenance</title>");
  const fallbackCdn = (held) => fakeCdn(new Proxy(held, { get: (t, v) => t[v] ?? html }));
  check("component index: registryShapeIssue accepts a registry and names why an HTML page, a JSON body without components or a component without a type is not one",
    () => bri.registryShapeIssue(registry(["crt.A"])) === null && bri.registryShapeIssue(html) === "body is not JSON"
      && bri.registryShapeIssue(Buffer.from("{}")) === "no `components` array"
      && bri.registryShapeIssue(Buffer.from('{"components":[{}]}')) === "a component has no `componentType`");
  const maintenance = await bri.checkIndex(meta(["8.3.4", "latest"]), fallbackCdn({ "8.3.4": published["8.3.4"] }).fetchFn, "https://cdn.test/");
  const { result: maintenanceExit, summary: maintenanceSummary } = withStepSummary(() => bri.reportCheck(maintenance, quiet));
  check("component index: a 2xx page that is not a registry, for a recorded version, is NOT CHECKED with exit 0 — never a changed registry",
    () => maintenance.changed.length === 0 && maintenance.missing.length === 0 && maintenance.added.length === 0
      && maintenance.unchecked.some((u) => u.version === "latest" && /HTTP 200 but not a component registry: body is not JSON/.test(u.reason))
      && maintenanceExit === 0 && /NOT CHECKED/.test(maintenanceSummary), () => ({ maintenance, maintenanceSummary }));
  const fallback = fallbackCdn({ "10.0.0": published["10.0.0"] });
  const fallbackFound = await bri.discoverVersions(["10.0.0"], fallback.fetchFn, "https://cdn.test/");
  check("component index: discovery never advances from a 2xx fallback page — the probe is an error, not a found version, and nothing past it is probed",
    () => fallbackFound.found.length === 0 && fallbackFound.errors.map((e) => e.version).join() === "10.0.1,10.1.0,11.0.0"
      && fallback.calls.join() === "10.0.1,10.1.0,11.0.0", () => ({ fallbackFound, calls: fallback.calls }));
  const regenOnPage = await bri.registriesFromCdn(["10.0.0", "latest"], fallbackCdn({ "10.0.0": published["10.0.0"] }).fetchFn, "https://cdn.test/")
    .then(() => "resolved", (e) => e.message);
  check("component index: --cdn regeneration aborts when a recorded version answers a page that is not a registry",
    () => /not a component registry/.test(regenOnPage), () => regenOnPage);

  // The stale report names the way out that works: a recorded 404 cannot be regenerated around, so it is offered the
  // restore-or-retire paths instead of a `--cdn` that would abort on it.
  const capture = () => { const lines = []; const put = (...a) => lines.push(a.join(" ")); return { log: { log: put, warn: put, error: put }, text: () => lines.join("\n") }; };
  const goneLog = capture();
  bri.reportCheck({ changed: [], missing: ["8.3.4"], added: ["10.1.0"], unchecked: [] }, goneLog.log);
  const movedLog = capture();
  bri.reportCheck({ changed: [{ version: "latest", recorded: "a".repeat(64), current: "b".repeat(64) }], missing: [], added: [], unchecked: [] }, movedLog.log);
  check("component index: a recorded 404 is reported with its restore-or-retire recovery (`--cdn --retire <v>`), and a plain change with `--cdn`",
    () => /--cdn --retire 8\.3\.4/.test(goneLog.text()) && /restored at https:\/\/academy\.creatio\.com\/api\/mcp\//.test(goneLog.text())
      && !/regenerate with `/.test(goneLog.text()) && /regenerate with `node scripts\/build-registry-index\.mjs --cdn`\./.test(movedLog.text()),
    () => ({ gone: goneLog.text(), moved: movedLog.text() }));
  check("component index: --retire drops only the named recorded versions and refuses a version the index does not record",
    () => bri.retireVersions(["8.3.4", "10.0.0", "latest"], ["8.3.4"]).join() === "10.0.0,latest"
      && bri.retireVersions(["8.3.4"], []).join() === "8.3.4"
      && (() => { try { bri.retireVersions(["8.3.4"], ["9.9.9"]); return false; } catch (e) { return /does not record: 9\.9\.9/.test(e.message); } })());
  const retired = await bri.registriesFromCdn(bri.retireVersions(["8.3.4", "10.0.0", "latest"], ["10.0.0"]),
    fakeCdn({ ...published, "10.0.0": undefined }).fetchFn, "https://cdn.test/").then((r) => r.map((x) => x.version).join(), (e) => e.message);
  check("component index: with the 404 version retired, --cdn regenerates the rest instead of aborting",
    () => retired === "8.3.4,8.3.5,latest", () => retired);

  const olderMajor = { ...published, "8.4.0": registry(["crt.A"]) };
  const minorOfOlder = await bri.discoverVersions(["8.3.4", "10.0.0", "latest"], fakeCdn(olderMajor).fetchFn, "https://cdn.test/");
  check("component index: discovery probes the next minor of an older major too (8.4.0 while 10.x is the newest)",
    () => minorOfOlder.found.some((f) => f.version === "8.4.0"), () => minorOfOlder.found.map((f) => f.version));

  check("component index: buildIndex refuses more versions than its bitmask holds instead of wrapping a version onto bit 0",
    () => { try { bri.buildIndex(Array.from({ length: 32 }, (_, i) => ({ version: `1.0.${i}`, raw: registry(["crt.A"]) }))); return false; } catch (e) { return /exceed the 31/.test(e.message); } });

  const regenerated = await bri.registriesFromCdn(["8.3.4", "10.0.0", "latest"], fakeCdn(published).fetchFn, "https://cdn.test/");
  check("component index: --cdn regeneration reads the recorded versions plus every discovered one, in bit order with `latest` last",
    () => regenerated.map((r) => r.version).join() === "8.3.4,8.3.5,10.0.0,10.1.0,10.2.0,latest"
      && regenerated.every((r) => Buffer.compare(r.raw, published[r.version]) === 0), () => regenerated.map((r) => r.version));
  const regenFails = async (cdn) => bri.registriesFromCdn(["8.3.4", "10.0.0", "latest"], cdn.fetchFn, "https://cdn.test/").then(() => "resolved", (e) => e.message);
  const probeDown = await regenFails(fakeCdn(published, new Set(["10.1.0"])));
  const recordedMissing = await regenFails(fakeCdn({ ...published, "10.0.0": undefined }));
  check("component index: --cdn regeneration aborts on a failed probe and on a recorded version the CDN does not serve, never writing a partial index",
    () => /could not probe 10\.1\.0 \(ECONNRESET\)/.test(probeDown) && /could not read 10\.0\.0: HTTP 404/.test(recordedMissing), () => ({ probeDown, recordedMissing }));

  const usage = spawnSync(process.execPath, [fileURLToPath(new URL("../../../../scripts/build-registry-index.mjs", import.meta.url))], { encoding: "utf8", timeout: 30000 });
  check("component index: run as a script with no mode it prints the usage and exits 1, so the CLI entry point is live",
    () => usage.status === 1 && /usage: build-registry-index\.mjs --cdn/.test(usage.stderr), () => ({ status: usage.status, stderr: usage.stderr }));
  // `--check --base` end to end, offline: a base no server listens on makes every recorded version unreachable.
  const checkCli = spawnSync(process.execPath, [fileURLToPath(new URL("../../../../scripts/build-registry-index.mjs", import.meta.url)), "--check", "--base", "http://127.0.0.1:9/"],
    { encoding: "utf8", timeout: 60000, env: { ...process.env, GITHUB_STEP_SUMMARY: "" } });
  check("component index: `--check --base <url>` reads the committed index, asks that base for every recorded version and, unreachable, exits 0 with NOT CHECKED",
    () => checkCli.status === 0 && /latest: NOT CHECKED/.test(checkCli.stderr + checkCli.stdout) && /::warning title=Component index NOT checked::/.test(checkCli.stderr + checkCli.stdout),
    () => ({ status: checkCli.status, out: (checkCli.stdout + checkCli.stderr).slice(0, 400) }));
  // `--check --base` end to end against a local CDN: the script's exit code splits as `checkIndex` + `reportCheck` say.
  // A 404 for every version and a registry whose bytes differ from the recorded ones are stale (exit 1); a 200 page that
  // is not a registry is NOT CHECKED (exit 0). The child runs asynchronously so this process can answer its requests.
  const cliAgainst = async (answer) => {
    const server = http.createServer((req, res) => { const [status, body] = answer(req.url); res.writeHead(status); res.end(body); });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const child = execFile(process.execPath, [fileURLToPath(new URL("../../../../scripts/build-registry-index.mjs", import.meta.url)), "--check", "--base", base],
      { encoding: "utf8", timeout: 60000, env: { ...process.env, GITHUB_STEP_SUMMARY: "", NODE_USE_ENV_PROXY: "", HTTP_PROXY: "", http_proxy: "" } });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    const status = await new Promise((resolve) => child.on("close", resolve));
    await new Promise((resolve) => server.close(resolve));
    return { status, out };
  };
  const indexed = JSON.parse(readFileSync(new URL("../engine/registry/component-index.json", import.meta.url), "utf8")).meta;
  const recordedOnly = (url) => indexed.versions.some((v) => url === `/${v}/ComponentRegistry.json`);
  const allGone = await cliAgainst(() => [404, ""]);
  check("component index: `--check` run as a script exits 1 when the CDN answers 404 for the recorded versions, naming them",
    () => allGone.status === 1 && /latest: in the index but the CDN answers 404/.test(allGone.out), () => allGone);
  const otherBytes = await cliAgainst((url) => (recordedOnly(url) ? [200, registry(["crt.Changed"])] : [404, ""]));
  check("component index: `--check` run as a script exits 1 when a recorded registry's bytes differ from its recorded SHA-256",
    () => otherBytes.status === 1 && /latest: registry changed/.test(otherBytes.out) && /component index is stale/.test(otherBytes.out), () => otherBytes);
  const pageNotRegistry = await cliAgainst(() => [200, "<!doctype html><title>Down for maintenance</title>"]);
  check("component index: `--check` run as a script exits 0 with NOT CHECKED when the CDN answers a 200 page that is not a registry",
    () => pageNotRegistry.status === 0 && /latest: NOT CHECKED \(HTTP 200 but not a component registry/.test(pageNotRegistry.out)
      && !/component index is stale/.test(pageNotRegistry.out), () => pageNotRegistry);
}

console.log(`\n=================\nINFRA GOLDEN: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
