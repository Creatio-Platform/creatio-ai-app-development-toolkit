// Applying approved proposals to the page's editable body, in steps a run folder records. Each step is a function of the run
// folder and one answer from the stand (`prepare`, `recordDryRun`, `recordWrite`, `recordReadback`, `recordVerification`,
// `recordRollback`), so a resumed run reads where it stopped. `applyChangeSet` drives them with an adapter:
//
//   adapter.clioVersion()                                  -> "8.1.0.165"
//   adapter.readPage({ schemaName, schemaUid })            -> { exists, schemaUid, checksum, body, packageLocked }   (get-page, the editable layer)
//   adapter.validatePage({ schemaName, body })             -> { valid, validation: { errors, warnings } }   (validate-page)
//   adapter.updatePage(args)                               -> { success, conflict, newChecksum, savedSchemaUId, error }   (update-page)
//   adapter.runtimeCheck({ schemaName, recordId, phase })  -> { ready, consoleErrors }   (page-smoke, no click)
//
// A write is made only to an editable layer that exists, with the checksum of the run's snapshot, so a change another author made
// meanwhile is a conflict, never an overwrite. A failure before the write leaves the page as it was; a failed read-back after it is
// a recorded stop with no rollback; a failed check after it rolls the change set back, pinned to the checksum the write produced.
import fs from "node:fs";
import path from "node:path";
import { analyse } from "./analyse.mjs";
import { diffHashOf, sha256 } from "./contracts.mjs";
import { pageInput } from "./inputs.mjs";
import { classifyOpenEffects, compareRuntime, openCheckAllowed } from "./runtime.mjs";
import { changeSetsOf, nextChangeSetId, pathsOf, readJson, worklog, writeJson } from "./runfolder.mjs";
import { rankOfSeverity } from "./severity.mjs";
import { splitBody } from "./sections.mjs";
import { applyEdits, checkedEdits, structuralProblems } from "./transforms.mjs";

export const MIN_CLIO_VERSION = "8.1.0.165";
const FORM_PAGE = /FormPage$/i;
// A change set in one of these states left the page written or in doubt: nothing else is written until the developer settles it.
const UNSETTLED = new Set(["written", "readback-ok", "readback-failed", "rollback-required", "rollback-failed"]);
const nowIso = () => new Date().toISOString();

export function versionAtLeast(version, min = MIN_CLIO_VERSION) {
  const parse = (v) => String(v ?? "").split(".").map((n) => Number.parseInt(n, 10));
  const a = parse(version);
  const b = parse(min);
  if (a.length < 2 || a.some(Number.isNaN)) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

export const validationErrors = (response) => {
  const errors = response?.validation?.errors;
  if (Array.isArray(errors) && errors.length) return errors.map(String);
  return response?.valid === false ? ["validate-page reported the body as not valid"] : [];
};

function loadRun(run) {
  const p = pathsOf(run);
  return {
    p,
    original: fs.readFileSync(p.originalBody, "utf8"),
    findings: readJson(p.findings),
    proposals: readJson(p.proposals),
    approvals: readJson(p.approvals, { contract: 1, kind: "approvals", approvals: [] }),
  };
}

const pageArtifactOf = (findings) => findings.artifacts.find((a) => a.kind === "page");

// ---- approval ----

// Records the developer's approval of each proposal in `ids`, for the diff it carries now. `{ ok, failures }`; nothing is recorded
// unless every proposal can be approved.
export function approve(run, ids, { at = nowIso(), by = null } = {}) {
  const { p, original, findings, proposals, approvals } = loadRun(run);
  const failures = [];
  if (findings.mode !== "live" || !findings.baseline) failures.push("the input is offline: nothing derived from it can be approved for writing");
  const page = pageArtifactOf(findings);
  const chosen = [];
  for (const id of ids) {
    const proposal = proposals.proposals.find((x) => x.id === id);
    if (!proposal) { failures.push(`${id}: there is no such proposal`); continue; }
    if (proposal.status !== "proposed") failures.push(`${id}: its status is ${proposal.status}, not proposed`);
    if (!["mechanical", "guided"].includes(proposal.tier)) failures.push(`${id}: a ${proposal.tier} proposal is not applied by this skill`);
    if (!Array.isArray(proposal.edits) || !proposal.edits.length) failures.push(`${id}: it has no diff yet; materialize it first`);
    else if (proposal.diffHash !== diffHashOf(proposal.edits)) failures.push(`${id}: its diff hash does not match its edits`);
    if (page && proposal.artifacts.some((a) => a.sourceHash !== sha256(original))) failures.push(`${id}: it was made for a body other than the run's snapshot`);
    chosen.push(proposal);
  }
  const edits = chosen.flatMap((x) => x.edits || []);
  try { checkedEdits(original, edits); } catch (e) { failures.push(`the approved changes cannot be applied together: ${e.message}`); }
  if (failures.length) return { ok: false, failures };
  const pin = { checksum: findings.baseline.checksum, schemaUid: findings.baseline.schemaUid, sourceHash: sha256(original) };
  for (const proposal of chosen) {
    approvals.approvals = approvals.approvals.filter((a) => a.proposalId !== proposal.id);
    approvals.approvals.push({ proposalId: proposal.id, key: proposal.key, diffHash: proposal.diffHash, approvedAt: at, ...(by ? { by } : {}), pin });
    proposal.status = "approved";
  }
  writeJson(p.approvals, approvals);
  writeJson(p.proposals, proposals);
  worklog(run, `approved ${ids.join(", ")}${by ? ` (by ${by})` : ""}`, at);
  return { ok: true, failures: [] };
}

// ---- the gate before a write ----

// Why the page may not be written yet; an empty list means it may. `facts` are the answers of the stand and the developer.
export function preconditionFailures({ findings, original, facts }) {
  const fail = [];
  const page = pageArtifactOf(findings);
  if (findings.mode !== "live" || !page?.editable) fail.push("the page has no editable layer in this run's snapshot (offline input, or the editable layer does not exist)");
  if (facts?.exclusive !== true) fail.push("the developer has not declared the target exclusive (nobody else edits this page while the run writes)");
  if (!versionAtLeast(facts?.clioVersion)) fail.push(`clio ${facts?.clioVersion || "(unknown)"} cannot refuse a write without a checksum; ${MIN_CLIO_VERSION} or newer is needed`);
  const baseline = validationErrors(facts?.baselineValidation);
  if (!facts?.baselineValidation) fail.push("validate-page was not run on the unchanged body");
  else if (baseline.length) fail.push(`the unchanged body already has validation errors, so a write could not be told from them: ${baseline[0]}`);
  if (!FORM_PAGE.test(findings.page.schemaName)) fail.push("only a form page can be written: a list page has no runtime check yet, so it is analysis-only");
  const open = openCheckAllowed(classifyOpenEffects(original), facts?.runtimeAuthorization);
  if (!open.allowed) fail.push(open.reason);
  if (!facts?.runtimeBaseline || facts.runtimeBaseline.ready !== true) fail.push("there is no healthy runtime baseline captured before the write");
  if (/\bcrt\.ChartWidget\b/.test(splitBody(original).sections.viewConfigDiff?.text || "")) fail.push("the page holds a crt.ChartWidget, whose configuration a replace write can damage");
  const cur = facts?.current;
  if (!cur || cur.exists !== true) fail.push("the editable layer was not found when the page was read again");
  else {
    if (cur.packageLocked !== false) fail.push("the package of the editable layer is locked, or its lock state was not checked");
    if (cur.schemaUid !== findings.baseline?.schemaUid) fail.push("the editable layer is another schema than the snapshot's");
    if (cur.checksum !== findings.baseline?.checksum) fail.push("the editable layer changed since the snapshot (its checksum is different)");
    const text = cur.body ?? (cur.bodyFile ? fs.readFileSync(cur.bodyFile, "utf8") : null);
    if (text === null || sha256(text) !== sha256(original)) fail.push("the editable body changed since the snapshot");
  }
  if (sha256(original) !== page?.sourceHash) fail.push("original/body.js is not the body the findings were made from");
  return fail;
}

// ---- change sets ----

const changeFile = (run, id) => path.join(pathsOf(run).changesets, id, "change.json");
const readChange = (run, id) => readJson(changeFile(run, id));
function saveChange(run, change, at, step, ok, detail) {
  change.steps.push({ step, ok, at, ...(detail ? { detail } : {}) });
  writeJson(changeFile(run, change.id), change);
  worklog(run, `${change.id} ${step}: ${ok ? "ok" : "failed"}${detail ? ` (${detail})` : ""}`, at);
}
function expectStatus(change, ...allowed) {
  if (!allowed.includes(change.status)) throw new Error(`change set ${change.id} is ${change.status}; this step needs ${allowed.join(" or ")}`);
}

// The arguments of `update-page` for a change set's candidate body (or, for a rollback, the original).
export function updateArgsOf(run, change, { dryRun, rollback = false }) {
  const file = rollback ? pathsOf(run).originalBody : path.join(pathsOf(run).changesets, change.id, "candidate.body.js");
  const pin = rollback ? change.checkpoint : change.pin;
  return {
    "schema-name": change.schemaName, "body-file": path.resolve(file), mode: "replace", "dry-run": dryRun, validate: true,
    "target-schema-uid": pin.schemaUid, checksum: pin.checksum, "require-checksum": true,
  };
}

// The approved proposals as one change set: every gate of the write checked, the candidate body made and kept, nothing written.
// `{ ok: true, change, next }` where `next` is what to ask the stand, or `{ ok: false, failures }`.
export function prepare(run, { facts, at = nowIso() }) {
  const { p, original, findings, proposals, approvals } = loadRun(run);
  const failures = [];
  const selected = proposals.proposals.filter((x) => x.status === "approved");
  if (!selected.length) failures.push("no proposal is approved");
  for (const proposal of selected) {
    const approval = approvals.approvals.find((a) => a.proposalId === proposal.id);
    if (!approval) { failures.push(`${proposal.id}: there is no approval on record`); continue; }
    const recomputed = Array.isArray(proposal.edits) ? diffHashOf(proposal.edits) : null;
    if (!(approval.diffHash === proposal.diffHash && proposal.diffHash === recomputed)) failures.push(`${proposal.id}: its stored diff hash, the approved one and the recomputed one are not the same`);
  }
  for (const { change } of changeSetsOf(run)) {
    if (UNSETTLED.has(change.status)) failures.push(`change set ${change.id} is ${change.status}: the page is not settled, so nothing else is written`);
  }
  failures.push(...preconditionFailures({ findings, original, facts }));
  const edits = selected.flatMap((x) => x.edits || []);
  let candidate = null;
  if (!failures.length) {
    try { candidate = applyEdits(original, edits); } catch (e) { failures.push(e.message); }
  }
  if (candidate !== null) failures.push(...structuralProblems(original, candidate));
  if (failures.length) { worklog(run, `prepare refused: ${failures[0]}`, at); return { ok: false, failures }; }
  const id = nextChangeSetId(run);
  const dir = path.join(p.changesets, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "candidate.body.js"), candidate);
  const change = {
    id, status: "prepared", schemaName: findings.page.schemaName, proposalIds: selected.map((x) => x.id), diffHash: diffHashOf(edits),
    pin: { checksum: findings.baseline.checksum, schemaUid: findings.baseline.schemaUid, packageUid: findings.baseline.packageUid ?? null },
    originalHash: sha256(original), candidateHash: sha256(candidate), checkpoint: null, failures: [],
    facts: { clioVersion: facts.clioVersion, runtimeBaseline: facts.runtimeBaseline, recordId: facts.runtimeAuthorization?.testRecordId ?? null }, steps: [],
  };
  saveChange(run, change, at, "prepare", true);
  return { ok: true, change, next: { action: "update-page", args: updateArgsOf(run, change, { dryRun: true }) } };
}

export function recordDryRun(run, id, response, { at = nowIso() } = {}) {
  const change = readChange(run, id);
  expectStatus(change, "prepared");
  const ok = response?.success === true && !response.conflict;
  change.status = ok ? "dry-run-ok" : "dry-run-failed";
  if (!ok) change.failures = [response?.error || (response?.conflict ? `conflict: ${response.conflictDetails?.reason || "the editable layer changed"}` : "the dry run did not succeed")];
  saveChange(run, change, at, "dry-run", ok, change.failures[0]);
  return ok ? { ok, change, next: { action: "update-page", args: updateArgsOf(run, change, { dryRun: false }) } } : { ok, change };
}

export function recordWrite(run, id, response, { at = nowIso() } = {}) {
  const change = readChange(run, id);
  expectStatus(change, "dry-run-ok");
  const ok = response?.success === true && !response.conflict;
  if (!ok) {
    change.status = "write-failed";
    change.failures = [response?.error || (response?.conflict ? `conflict: ${response.conflictDetails?.reason || "the editable layer changed"}` : "the write did not succeed")];
    saveChange(run, change, at, "write", false, change.failures[0]);
    return { ok, change };
  }
  change.status = "written";
  change.checkpoint = { checksum: response.newChecksum ?? null, schemaUid: response.savedSchemaUId ?? change.pin.schemaUid, packageUid: response.savedPackageUId ?? change.pin.packageUid };
  saveChange(run, change, at, "write", true);
  return { ok, change, next: { action: "read-page", schemaUid: change.checkpoint.schemaUid } };
}

// The page read back after the write must be the candidate byte for byte. A difference is a recorded stop: the write happened, so
// nothing is rolled back on a read that may itself be wrong; the developer decides.
export function recordReadback(run, id, { body, checksum = null }, { at = nowIso() } = {}) {
  const change = readChange(run, id);
  expectStatus(change, "written");
  const candidate = fs.readFileSync(path.join(pathsOf(run).changesets, id, "candidate.body.js"), "utf8");
  const same = body === candidate;
  fs.writeFileSync(path.join(pathsOf(run).changesets, id, "readback.body.js"), String(body ?? ""));
  if (!change.checkpoint.checksum && checksum) change.checkpoint.checksum = checksum;
  const checksumOk = !change.checkpoint.checksum || !checksum || change.checkpoint.checksum === checksum;
  const ok = same && checksumOk;
  change.status = ok ? "readback-ok" : "readback-failed";
  if (!ok) change.failures = [same ? "the checksum read back is not the one the write returned" : `the body read back (${sha256(body)}) is not the candidate (${change.candidateHash})`];
  saveChange(run, change, at, "readback", ok, change.failures[0]);
  return { ok, change };
}

// The toolkit's page findings of severity medium or higher in `body` that `original` does not have.
function addedFindings(run, original, body) {
  const { input } = pageInput(pathsOf(run).original, {});
  const options = { includeAgentCodes: Boolean(readJson(pathsOf(run).findings).options?.includeAgentCodes), clio: false };
  const mine = (text) => analyse({ ...input, body: text }, options).doc.findings.filter((f) => f.origin === "toolkit" && f.artifact.startsWith("page:"));
  const before = new Set(mine(original).map((f) => f.id));
  return mine(body).filter((f) => !before.has(f.id) && rankOfSeverity(f.severity) <= rankOfSeverity("medium"));
}

// The checks after the write: validate-page on the candidate, the toolkit's lint, the runtime. All hold: the proposals are applied.
// Otherwise the change set must be rolled back and `next` says how.
export function recordVerification(run, id, { validate, runtimeAfter }, { at = nowIso() } = {}) {
  const change = readChange(run, id);
  expectStatus(change, "readback-ok");
  const { original, proposals } = loadRun(run);
  const candidate = fs.readFileSync(path.join(pathsOf(run).changesets, id, "candidate.body.js"), "utf8");
  const failures = [];
  failures.push(...validationErrors(validate).map((e) => `validate-page: ${e}`));
  failures.push(...addedFindings(run, original, candidate).map((f) => `new finding ${f.rule}: ${f.message.slice(0, 80)}`));
  const runtime = compareRuntime(change.facts.runtimeBaseline, runtimeAfter);
  if (!runtime.ok) failures.push(`runtime: ${runtime.reason}`);
  if (failures.length) {
    change.status = "rollback-required";
    change.failures = failures;
    saveChange(run, change, at, "verify", false, failures[0]);
    return { ok: false, change, next: change.checkpoint?.checksum ? { action: "update-page", args: updateArgsOf(run, change, { dryRun: false, rollback: true }) } : null };
  }
  const guided = proposals.proposals.some((x) => change.proposalIds.includes(x.id) && x.tier === "guided");
  change.status = guided ? "applied-check-pending" : "applied";
  for (const proposal of proposals.proposals.filter((x) => change.proposalIds.includes(x.id))) proposal.status = proposal.tier === "guided" ? "applied-check-pending" : "applied";
  writeJson(pathsOf(run).proposals, proposals);
  saveChange(run, change, at, "verify", true);
  return { ok: true, change };
}

// The answer to the rollback write, and the page read back after it: it must be the original byte for byte.
export function recordRollback(run, id, { response, body }, { at = nowIso() } = {}) {
  const change = readChange(run, id);
  expectStatus(change, "rollback-required");
  const { original, proposals } = loadRun(run);
  const written = response?.success === true && !response.conflict;
  const ok = written && body === original;
  change.status = ok ? "rolled-back" : "rollback-failed";
  change.failures = ok ? change.failures : [...change.failures, written ? "the page read back after the rollback is not the original" : (response?.error || "the rollback write did not succeed")];
  for (const proposal of proposals.proposals.filter((x) => change.proposalIds.includes(x.id))) proposal.status = "failed";
  writeJson(pathsOf(run).proposals, proposals);
  saveChange(run, change, at, "rollback", ok, ok ? null : change.failures.at(-1));
  return { ok, change };
}

// The manual checks of guided proposals done by the developer: their status goes from applied-check-pending to applied.
export function confirmChecks(run, ids, { at = nowIso() } = {}) {
  const p = pathsOf(run);
  const proposals = readJson(p.proposals);
  const failures = [];
  for (const id of ids) {
    const proposal = proposals.proposals.find((x) => x.id === id);
    if (proposal?.status !== "applied-check-pending") failures.push(`${id}: it is not waiting for its check`);
    else proposal.status = "applied";
  }
  if (failures.length) return { ok: false, failures };
  writeJson(p.proposals, proposals);
  worklog(run, `checks confirmed for ${ids.join(", ")}`, at);
  return { ok: true, failures: [] };
}

// ---- the driver ----

const failedWith = (status, change, failures) => ({ ok: false, status, change, failures: failures || change.failures });

// Applies the approved proposals of a run folder through `adapter`: every gate, the dry run, the write, the read-back and the checks,
// recording each step. `options`: `exclusive`, `runtimeAuthorization`.
export async function applyChangeSet({ run, adapter, options = {}, now = nowIso }) {
  const { original, findings } = loadRun(run);
  const schemaName = findings.page.schemaName;
  const read = await adapter.readPage({ schemaName, schemaUid: findings.baseline?.schemaUid ?? null });
  const classification = classifyOpenEffects(original);
  const allowed = openCheckAllowed(classification, options.runtimeAuthorization);
  const facts = {
    exclusive: options.exclusive === true, clioVersion: await adapter.clioVersion(), runtimeAuthorization: options.runtimeAuthorization || null, current: read,
    baselineValidation: await adapter.validatePage({ schemaName, body: original }),
    runtimeBaseline: allowed.allowed ? await adapter.runtimeCheck({ schemaName, recordId: allowed.recordId ?? null, phase: "baseline" }) : null,
  };
  const prepared = prepare(run, { facts, at: now() });
  if (!prepared.ok) return { ok: false, status: "refused", failures: prepared.failures };
  const id = prepared.change.id;
  const candidate = fs.readFileSync(path.join(pathsOf(run).changesets, id, "candidate.body.js"), "utf8");
  const candidateValidation = await adapter.validatePage({ schemaName, body: candidate });
  if (validationErrors(candidateValidation).length) {
    const change = readChange(run, id);
    change.status = "candidate-invalid";
    change.failures = validationErrors(candidateValidation);
    saveChange(run, change, now(), "validate-candidate", false, change.failures[0]);
    return failedWith("candidate-invalid", change);
  }
  const dry = recordDryRun(run, id, await adapter.updatePage(prepared.next.args), { at: now() });
  if (!dry.ok) return failedWith("dry-run-failed", dry.change);
  const wrote = recordWrite(run, id, await adapter.updatePage(dry.next.args), { at: now() });
  if (!wrote.ok) return failedWith("write-failed", wrote.change);
  const back = await adapter.readPage({ schemaName, schemaUid: wrote.change.checkpoint.schemaUid });
  const readback = recordReadback(run, id, { body: back.body, checksum: back.checksum }, { at: now() });
  if (!readback.ok) return failedWith("readback-failed", readback.change);
  const validate = await adapter.validatePage({ schemaName, body: back.body });
  const runtimeAfter = await adapter.runtimeCheck({ schemaName, recordId: allowed.recordId ?? null, phase: "after" });
  const verified = recordVerification(run, id, { validate, runtimeAfter }, { at: now() });
  if (verified.ok) return { ok: true, status: verified.change.status, change: verified.change, failures: [] };
  if (!verified.next) return failedWith("rollback-failed", recordRollback(run, id, { response: null, body: null }, { at: now() }).change, verified.change.failures);
  const rollbackResponse = await adapter.updatePage(verified.next.args);
  const afterRollback = await adapter.readPage({ schemaName, schemaUid: verified.change.checkpoint.schemaUid });
  const rolled = recordRollback(run, id, { response: rollbackResponse, body: afterRollback.body }, { at: now() });
  return failedWith(rolled.ok ? "rolled-back" : "rollback-failed", rolled.change, verified.change.failures);
}
