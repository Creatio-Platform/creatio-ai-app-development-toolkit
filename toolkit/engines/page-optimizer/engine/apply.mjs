// Applying approved proposals to the page's editable body, one proposal per change set, in steps a run folder records. Each change
// set is pinned to the page as the change set before it left it (the current checkpoint), and a failed check rolls back only its own
// proposal. Each step is a function of the run
// folder and one answer from the stand (`prepare`, `recordDryRun`, `recordWrite`, `recordReadback`, `recordVerification`,
// `recordRollback`), so a resumed run reads where it stopped. `applyChangeSet` drives them with an adapter:
//
//   adapter.clioVersion()                                  -> "8.1.0.165"
//   adapter.readPage({ schemaName, schemaUid })            -> { exists, schemaUid, checksum, body, packageLocked }   (get-page, the editable layer)
//   adapter.readLayers({ schemaName })                     -> [{ schemaUid, sourceHash }]   (get-page-hierarchy, the parent layers; the page's own layer may be among them; optional)
//   adapter.validatePage({ schemaName, body })             -> { valid, validation: { errors, warnings } }   (validate-page)
//   adapter.updatePage(args)                               -> { success, conflict, newChecksum, savedSchemaUId, error }   (update-page)
//   adapter.runtimeCheck({ schemaName, recordId, phase })  -> { ready, consoleErrors }   (page-smoke, no click, on the designated test record)
//
// A write is made only to an editable layer that exists, in the environment the run read it from, with the checksum of the run's
// snapshot, so a change another author made meanwhile is a conflict, never an overwrite. A failure before the write leaves the page
// as it was; a write whose answer was not a success is settled by reading the page back; a failed read-back after a write is a
// recorded stop with no rollback; a failed check after it rolls the change set back, pinned to the checksum the write produced.
import fs from "node:fs";
import path from "node:path";
import { parseJsExpression, walkAstBounded } from "../../_page-quality/engine/ast.mjs";
import { APPLICABLE_TIERS, APPLIED_STATUSES, CONTRACT_VERSION, diffHashOf, sha256 } from "./contracts.mjs";
import { analyseSnapshot, candidateFindings, introducedFindings, saveProposals } from "./proposals.mjs";
import { chainOpenEffects, compareRuntime, openCheckAllowed } from "./runtime.mjs";
import { changeSetPathsOf, changeSetsOf, createChangeSet, nextChangeSetId, pathsOf, readJson, worklog, writeJson } from "./runfolder.mjs";
import { splitBody } from "./sections.mjs";
import { applyEdits, checkedEdits, structuralProblems } from "./transforms.mjs";

export const MIN_CLIO_VERSION = [8, 1, 0, 165].join(".");
const FORM_PAGE = /FormPage$/i;
// A change set in one of these states left the page written or in doubt: nothing else is written until the developer settles it.
// A write that was sent and not answered with a success is in doubt until the page is read back.
const UNSETTLED = new Set(["dry-run-ok", "write-failed", "written", "readback-ok", "readback-failed", "rollback-required", "rollback-failed"]);
const APPLIED = new Set(APPLIED_STATUSES);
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

// What validate-page held against a body. An answer without its verdict (a tool failure, a transport error) holds the body back
// the same way an error does.
export const validationErrors = (response) => {
  const errors = response?.validation?.errors;
  if (Array.isArray(errors) && errors.length) return errors.map(String);
  if (typeof response?.valid !== "boolean") return ["validate-page gave no verdict: its answer has no valid field"];
  return response.valid ? [] : ["validate-page reported the body as not valid"];
};

// A widget whose configuration a replace write can damage. Read from the parsed section, so an escaped spelling counts too; a
// section that cannot be read counts as holding one.
function chartWidgetProblem(body) {
  const section = splitBody(body).sections.viewConfigDiff;
  if (!section) return null;
  if (/ChartWidget/.test(section.text)) return "the page holds a crt.ChartWidget, whose configuration a replace write can damage";
  const ast = parseJsExpression(section.text);
  if (!ast) return "the view configuration could not be read, so a crt.ChartWidget in it cannot be ruled out";
  let found = false;
  const walk = walkAstBounded(ast, (n) => {
    if (n.type === "Literal" && n.value === "crt.ChartWidget") found = true;
    if (n.type === "TemplateLiteral" && n.quasis.length === 1 && n.quasis[0].value.cooked === "crt.ChartWidget") found = true;
  });
  if (found) return "the page holds a crt.ChartWidget, whose configuration a replace write can damage";
  return walk.truncated ? "the view configuration is too large to rule out a crt.ChartWidget" : null;
}

function loadRun(run) {
  const p = pathsOf(run);
  return {
    p,
    original: fs.readFileSync(p.originalBody, "utf8"),
    findings: readJson(p.findings),
    proposals: readJson(p.proposals),
    approvals: readJson(p.approvals, { contract: CONTRACT_VERSION, kind: "approvals", approvals: [] }),
  };
}

const pageArtifactOf = (findings) => findings.artifacts.find((a) => a.kind === "page");

// The page as the run's change sets left it: the snapshot, then the candidate of each applied change set and the checksum its
// write returned, and the checksum a clean rollback returned (the body is the one before that change set). The next change set is
// built on this body and pinned to this checksum.
function checkpointOf(run, original, findings) {
  const at = { body: original, checksum: findings.baseline?.checksum ?? null, schemaUid: findings.baseline?.schemaUid ?? null, packageUid: findings.baseline?.packageUid ?? null, proposalIds: [], changeId: null };
  for (const { change } of changeSetsOf(run)) {
    if (APPLIED.has(change.status)) {
      Object.assign(at, { body: fs.readFileSync(changeSetPathsOf(run, change.id).candidate, "utf8"), checksum: change.checkpoint?.checksum ?? null, schemaUid: change.checkpoint?.schemaUid ?? at.schemaUid, changeId: change.id });
      at.proposalIds = [...at.proposalIds, ...change.proposalIds];
    } else if (change.status === "rolled-back") at.checksum = change.restored?.checksum ?? null;
  }
  return at;
}

// ---- approval ----

// Why one proposal cannot be approved as it stands.
function approvalProblems(proposal, page, original) {
  const id = proposal.id;
  const out = [];
  if (proposal.status !== "proposed") out.push(`${id}: its status is ${proposal.status}, not proposed`);
  if (!APPLICABLE_TIERS.includes(proposal.tier)) out.push(`${id}: a ${proposal.tier} proposal is not applied by this skill`);
  if (!Array.isArray(proposal.edits) || !proposal.edits.length) out.push(`${id}: it has no diff yet; materialize it first`);
  else if (proposal.diffHash !== diffHashOf(proposal.edits)) out.push(`${id}: its diff hash does not match its edits`);
  if (page && proposal.artifacts.some((a) => a.sourceHash !== sha256(original))) out.push(`${id}: it was made for a body other than the run's snapshot`);
  return out;
}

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
    failures.push(...approvalProblems(proposal, page, original));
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
  saveProposals(run, proposals, findings.findings);
  const byNote = by ? ` (by ${by})` : "";
  worklog(run, `approved ${ids.join(", ")}${byNote}`, at);
  return { ok: true, failures: [] };
}

// ---- the gate before a write ----

function baselineValidationProblems(validation) {
  if (!validation) return ["validate-page was not run on the unchanged body"];
  const errors = validationErrors(validation);
  return errors.length ? [`the unchanged body already has validation errors, so a write could not be told from them: ${errors[0]}`] : [];
}

// Why the editable layer read again just before the write is not the one the run's checkpoint says it is (the snapshot, or the
// page as the last change set left it).
function currentLayerProblems(cur, checkpoint) {
  if (cur?.exists !== true) return ["the editable layer was not found when the page was read again"];
  const out = [];
  const since = checkpoint.changeId ? `change set ${checkpoint.changeId}` : "the snapshot";
  if (cur.packageLocked !== false) out.push("the package of the editable layer is locked, or its lock state was not checked");
  if (cur.schemaUid !== checkpoint.schemaUid) out.push(`the editable layer is another schema than the one of ${since}`);
  if (!checkpoint.checksum || cur.checksum !== checkpoint.checksum) out.push(`the editable layer changed since ${since} (its checksum is different)`);
  let text = null;
  if (cur.body != null) text = cur.body;
  else if (cur.bodyFile) text = fs.readFileSync(cur.bodyFile, "utf8");
  if (text === null || sha256(text) !== sha256(checkpoint.body)) out.push(`the editable body changed since ${since}`);
  return out;
}

// Why the page may not be written yet; an empty list means it may. `facts` are the answers of the stand and the developer.
// `beforeOpen` leaves out the runtime baseline: these are the gates that must hold before the page is opened to capture it.
export function preconditionFailures({ findings, original, facts, beforeOpen = false, checkpoint = null }) {
  const at = checkpoint ?? { body: original, checksum: findings.baseline?.checksum, schemaUid: findings.baseline?.schemaUid, changeId: null };
  const fail = [];
  const page = pageArtifactOf(findings);
  if (findings.mode !== "live" || !page?.editable) fail.push("the page has no editable layer in this run's snapshot (offline input, or the editable layer does not exist)");
  if (facts?.exclusive !== true) fail.push("the developer has not declared the target exclusive (nobody else edits this page while the run writes)");
  if (!versionAtLeast(facts?.clioVersion)) fail.push(`clio ${facts?.clioVersion || "(unknown)"} cannot refuse a write without a checksum; ${MIN_CLIO_VERSION} or newer is needed`);
  fail.push(...baselineValidationProblems(facts?.baselineValidation));
  if (!FORM_PAGE.test(findings.page.schemaName)) fail.push("only a form page can be written: a list page has no runtime check yet, so it is analysis-only");
  const open = openCheckAllowed(chainOpenEffects(at.body, findings, facts?.currentLayers), facts?.runtimeAuthorization);
  if (!open.allowed) fail.push(open.reason);
  if (!beforeOpen && facts?.runtimeBaseline?.ready !== true) fail.push("there is no healthy runtime baseline captured before the write");
  const chart = chartWidgetProblem(at.body);
  if (chart) fail.push(chart);
  if (!findings.page.environment) fail.push("the run does not name the environment the page was read from, so a write could go to another one");
  fail.push(...currentLayerProblems(facts?.current, at));
  if (sha256(original) !== page?.sourceHash) fail.push("original/body.js is not the body the findings were made from");
  return fail;
}

// A change set that left the page written or in doubt: nothing else is opened or written until the developer settles it.
const unsettledProblems = (run) => changeSetsOf(run).filter(({ change }) => UNSETTLED.has(change.status))
  .map(({ change }) => `change set ${change.id} is ${change.status}: the page is not settled, so nothing else is written`);

// The gates checked before the page is opened for its runtime baseline: the live editable layer is the snapshot's, the handler
// chain is known, and the open is authorized. `{ ok, failures, recordId }`; the page may be opened only when `ok`.
export function openGate(run, facts) {
  const { original, findings } = loadRun(run);
  const checkpoint = checkpointOf(run, original, findings);
  const failures = [...unsettledProblems(run), ...preconditionFailures({ findings, original, facts, beforeOpen: true, checkpoint })];
  const open = openCheckAllowed(chainOpenEffects(checkpoint.body, findings, facts?.currentLayers), facts?.runtimeAuthorization);
  return { ok: failures.length === 0, failures, recordId: open.recordId ?? null };
}

// The open-time effects of the run's page across its handler chain, and whether opening it needs the developer's authorization.
export function openEffectsOf(run, currentLayers) {
  const { original, findings } = loadRun(run);
  return chainOpenEffects(checkpointOf(run, original, findings).body, findings, currentLayers);
}

// The body the next change set is built on and its checksum, so the facts of a resumed run read the page it expects.
export function currentCheckpoint(run) {
  const { original, findings } = loadRun(run);
  const { body, ...rest } = checkpointOf(run, original, findings);
  return { ...rest, bodyHash: sha256(body) };
}

// ---- change sets ----

const readChange = (run, id) => readJson(changeSetPathsOf(run, id).change);
const candidateOf = (run, id) => fs.readFileSync(changeSetPathsOf(run, id).candidate, "utf8");
const ownedBy = (change, proposals) => proposals.proposals.filter((x) => change.proposalIds.includes(x.id));
// Why an `update-page` answer is not a success, or null when it is one.
function failureOf(response, what) {
  if (response?.success === true && !response.conflict) return null;
  if (response?.error) return response.error;
  if (response?.conflict) return `conflict: ${response.conflictDetails?.reason || "the editable layer changed"}`;
  return `the ${what} did not succeed`;
}
function saveChange(run, change, at, step, ok, detail) {
  change.steps.push({ step, ok, at, ...(detail ? { detail } : {}) });
  writeJson(changeSetPathsOf(run, change.id).change, change);
  const detailNote = detail ? ` (${detail})` : "";
  worklog(run, `${change.id} ${step}: ${ok ? "ok" : "failed"}${detailNote}`, at);
}
function expectStatus(change, ...allowed) {
  if (!allowed.includes(change.status)) throw new Error(`change set ${change.id} is ${change.status}; this step needs ${allowed.join(" or ")}`);
}

// The arguments of `update-page` for a change set's candidate body (or, for a rollback, the original).
export function updateArgsOf(run, change, { dryRun, rollback = false }) {
  const files = changeSetPathsOf(run, change.id);
  const file = rollback ? files.base : files.candidate;
  const pin = rollback ? change.checkpoint : change.pin;
  return {
    "schema-name": change.schemaName, "environment-name": change.environment, "body-file": path.resolve(file), mode: "replace", "dry-run": dryRun,
    validate: true, "target-schema-uid": pin.schemaUid, checksum: pin.checksum, "require-checksum": true,
  };
}

// Why the file an `update-page` call would send is not the body the change set was prepared with, or null when it is.
function bodyFileProblem(run, change, { rollback = false } = {}) {
  const files = changeSetPathsOf(run, change.id);
  const file = rollback ? files.base : files.candidate;
  const expected = rollback ? change.baseHash : change.candidateHash;
  let actual = null;
  try { actual = sha256(fs.readFileSync(file, "utf8")); } catch { /* a missing file is a mismatch */ }
  const what = rollback ? "the body before the change set" : "the candidate body";
  return actual === expected ? null : `${what} is not the body the change set was prepared with`;
}

// Why an approved proposal's approval does not hold for this run: no record, another diff, or another snapshot.
function approvalRecordProblems(proposal, approvals, findings, original) {
  const approval = approvals.approvals.find((a) => a.proposalId === proposal.id);
  if (!approval) return [`${proposal.id}: there is no approval on record`];
  const out = [];
  const recomputed = Array.isArray(proposal.edits) ? diffHashOf(proposal.edits) : null;
  if (!(approval.diffHash === proposal.diffHash && proposal.diffHash === recomputed)) out.push(`${proposal.id}: its stored diff hash, the approved one and the recomputed one are not the same`);
  const pin = approval.pin;
  if (!pin || pin.checksum !== findings.baseline?.checksum || pin.schemaUid !== findings.baseline?.schemaUid || pin.sourceHash !== sha256(original)) {
    out.push(`${proposal.id}: it was approved for another snapshot of the page than this run's; approve it again`);
  }
  return out;
}

// Why the candidate body may not be written: a structural break, an open check not authorized, a chart widget.
function candidateProblems(base, candidate, facts, findings) {
  const out = [...structuralProblems(base, candidate)];
  const after = openCheckAllowed(chainOpenEffects(candidate, findings, facts.currentLayers), facts.runtimeAuthorization);
  if (!after.allowed) out.push(`the changed page would need an open check the developer has not authorized: ${after.reason}`);
  const chart = chartWidgetProblem(candidate);
  if (chart) out.push(chart);
  return out;
}

// The approved proposal to apply next: the one named, or the first approved one in the run's order.
function nextProposal(proposals, proposalId) {
  const approved = proposals.proposals.filter((x) => x.status === "approved");
  if (!approved.length) return { failure: "no proposal is approved" };
  const chosen = proposalId ? approved.find((x) => x.id === proposalId) : approved[0];
  return chosen ? { proposal: chosen } : { failure: `${proposalId}: it is not an approved proposal waiting to be applied` };
}

// The body before the change set and the candidate: the snapshot with the edits of the applied proposals, then with this one's. The
// edits are offsets in the snapshot, so the applied ones must rebuild the checkpoint's body exactly.
function bodiesOf(original, checkpoint, proposals, proposal) {
  const applied = proposals.proposals.filter((x) => checkpoint.proposalIds.includes(x.id)).flatMap((x) => x.edits || []);
  const base = applyEdits(original, applied);
  if (sha256(base) !== sha256(checkpoint.body)) throw new Error(`the applied change sets do not rebuild the page as change set ${checkpoint.changeId} left it`);
  return { base, candidate: applyEdits(original, [...applied, ...proposal.edits]) };
}

// One approved proposal as a change set, built on the current checkpoint: every gate of the write checked, the body before it and
// the candidate made and kept, nothing written. `proposalId` names the proposal; without it, the first approved one.
// `{ ok: true, change, next }` where `next` is what to ask the stand, or `{ ok: false, failures }`.
export function prepare(run, { facts, proposalId = null, at = nowIso() }) {
  const { original, findings, proposals, approvals } = loadRun(run);
  const checkpoint = checkpointOf(run, original, findings);
  const { proposal, failure } = nextProposal(proposals, proposalId);
  const failures = failure ? [failure] : approvalRecordProblems(proposal, approvals, findings, original);
  failures.push(...unsettledProblems(run), ...preconditionFailures({ findings, original, facts, checkpoint }));
  let bodies = null;
  if (!failures.length) {
    try { bodies = bodiesOf(original, checkpoint, proposals, proposal); } catch (e) { failures.push(e.message); }
  }
  if (bodies) failures.push(...candidateProblems(bodies.base, bodies.candidate, facts, findings));
  if (failures.length) { worklog(run, `prepare refused: ${failures[0]}`, at); return { ok: false, failures }; }
  const id = nextChangeSetId(run);
  const change = {
    id, status: "prepared", schemaName: findings.page.schemaName, environment: findings.page.environment, proposalIds: [proposal.id], diffHash: diffHashOf(proposal.edits),
    after: checkpoint.changeId, pin: { checksum: checkpoint.checksum, schemaUid: checkpoint.schemaUid, packageUid: checkpoint.packageUid ?? null },
    originalHash: sha256(original), baseHash: sha256(bodies.base), candidateHash: sha256(bodies.candidate), checkpoint: null, failures: [],
    facts: { clioVersion: facts.clioVersion, runtimeBaseline: facts.runtimeBaseline, recordId: facts.runtimeAuthorization?.testRecordId ?? null }, steps: [],
  };
  createChangeSet(run, id, { base: bodies.base, candidate: bodies.candidate, change });
  saveChange(run, change, at, "prepare", true);
  return { ok: true, change, next: { action: "update-page", args: updateArgsOf(run, change, { dryRun: true }) } };
}

export function recordDryRun(run, id, response, { at = nowIso() } = {}) {
  const change = readChange(run, id);
  expectStatus(change, "prepared");
  const failure = failureOf(response, "dry run") || bodyFileProblem(run, change);
  const ok = failure === null;
  change.status = ok ? "dry-run-ok" : "dry-run-failed";
  if (!ok) change.failures = [failure];
  saveChange(run, change, at, "dry-run", ok, change.failures[0]);
  return ok ? { ok, change, next: { action: "update-page", args: updateArgsOf(run, change, { dryRun: false }) } } : { ok, change };
}

// Right before the real write: the candidate file must still be the body that was dry-run, byte for byte. A changed file is a
// stop with nothing written; the change set is settled as `candidate-changed`.
export function checkBeforeWrite(run, id, { at = nowIso() } = {}) {
  const change = readChange(run, id);
  expectStatus(change, "dry-run-ok");
  const problem = bodyFileProblem(run, change);
  if (!problem) return { ok: true, change, next: { action: "update-page", args: updateArgsOf(run, change, { dryRun: false }) } };
  change.status = "candidate-changed";
  change.failures = [problem];
  saveChange(run, change, at, "before-write", false, problem);
  return { ok: false, change };
}

export function recordWrite(run, id, response, { at = nowIso() } = {}) {
  const change = readChange(run, id);
  expectStatus(change, "dry-run-ok");
  const failure = failureOf(response, "write") || bodyFileProblem(run, change);
  const ok = failure === null;
  if (!ok) {
    // A conflict is the stand's own refusal: nothing was written. Any other failure may have come after the stand saved.
    const refused = response?.conflict === true;
    change.status = refused ? "write-refused" : "write-failed";
    change.failures = [failure];
    saveChange(run, change, at, "write", false, change.failures[0]);
    return refused ? { ok, change } : { ok, change, next: { action: "read-page", schemaUid: change.pin.schemaUid } };
  }
  change.status = "written";
  change.checkpoint = { checksum: response.newChecksum ?? null, schemaUid: response.savedSchemaUId ?? change.pin.schemaUid, packageUid: response.savedPackageUId ?? change.pin.packageUid };
  saveChange(run, change, at, "write", true);
  return { ok, change, next: { action: "read-page", schemaUid: change.checkpoint.schemaUid } };
}

// The page read back after the write must be the candidate byte for byte. A difference is a recorded stop: the write happened, so
// nothing is rolled back on a read that may itself be wrong; the developer decides. A write whose answer was not a success (or
// never came) is settled here too: the page read back is the candidate (the write happened), the original (it did not), or
// neither (a stop).
export function recordReadback(run, id, { body, checksum = null }, { at = nowIso() } = {}) {
  const change = readChange(run, id);
  expectStatus(change, "written", "write-failed", "dry-run-ok");
  const unsure = change.status !== "written";
  const text = String(body ?? "");
  const hash = sha256(text);
  fs.writeFileSync(changeSetPathsOf(run, id).readback, text);
  if (unsure) {
    if (hash === change.candidateHash) {
      change.checkpoint = { checksum, schemaUid: change.pin.schemaUid, packageUid: change.pin.packageUid };
      change.failures = [];
    } else if (hash === change.baseHash && (!checksum || checksum === change.pin.checksum)) {
      change.status = "write-refused";
      saveChange(run, change, at, "readback", true, "the page is as it was: the write did not happen");
      return { ok: false, change };
    } else {
      change.status = "readback-failed";
      change.failures = [`the page read back after a write that was not confirmed is neither the candidate (${change.candidateHash}) nor the body before it (${change.baseHash})`];
      saveChange(run, change, at, "readback", false, change.failures[0]);
      return { ok: false, change };
    }
  }
  if (!change.checkpoint.checksum && checksum) change.checkpoint.checksum = checksum;
  const checksumOk = !change.checkpoint.checksum || !checksum || change.checkpoint.checksum === checksum;
  const ok = hash === change.candidateHash && checksumOk;
  change.status = ok ? "readback-ok" : "readback-failed";
  if (!ok) change.failures = [hash === change.candidateHash ? "the checksum read back is not the one the write returned" : `the body read back (${hash}) is not the candidate (${change.candidateHash})`];
  saveChange(run, change, at, "readback", ok, change.failures[0]);
  return { ok, change };
}

// Why no rollback can be sent for a change set whose checks failed, or null when it can: the rollback is pinned to the checksum the
// write left, and it sends the body the change set was prepared from.
function rollbackBlocker(run, change) {
  if (!change.checkpoint?.checksum) return "the write returned no checksum and none was read back, so a rollback cannot be pinned to the page the write left";
  return bodyFileProblem(run, change, { rollback: true });
}

// A change set whose checks failed and for which no rollback is sent: the page stays as the write left it, its proposals fail,
// and the step says why nothing was sent. The developer settles it.
function settleWithoutRollback(run, change, reason, at) {
  const { proposals } = loadRun(run);
  change.status = "rollback-failed";
  change.failures = [...change.failures, `no rollback was sent: ${reason}`];
  for (const proposal of ownedBy(change, proposals)) proposal.status = "failed";
  saveProposals(run, proposals);
  saveChange(run, change, at, "rollback-not-sent", false, reason);
  return { ok: false, change, next: null };
}

// The rollback of a change set that `recordVerification` offered, not sent because `reason` holds right before the call.
export function recordRollbackNotSent(run, id, reason, { at = nowIso() } = {}) {
  const change = readChange(run, id);
  expectStatus(change, "rollback-required");
  return settleWithoutRollback(run, change, reason, at);
}

// The checks after the write: validate-page on the candidate, the toolkit's lint, the runtime. All hold: the proposals are applied.
// Otherwise the change set must be rolled back and `next` says how; when no rollback can be sent, it is settled as
// `rollback-failed` with the reason, and `next` is null.
export function recordVerification(run, id, { validate, runtimeAfter }, { at = nowIso() } = {}) {
  const change = readChange(run, id);
  expectStatus(change, "readback-ok");
  const { proposals } = loadRun(run);
  const failures = [];
  failures.push(...validationErrors(validate).map((e) => `validate-page: ${e}`));
  const analysis = analyseSnapshot(run);
  failures.push(...introducedFindings(analysis.doc.findings, candidateFindings(analysis, candidateOf(run, id))).map((f) => `new finding ${f.rule}: ${f.message.slice(0, 80)}`));
  const runtime = compareRuntime(change.facts.runtimeBaseline, runtimeAfter);
  if (!runtime.ok) failures.push(`runtime: ${runtime.reason}`);
  if (failures.length) {
    change.status = "rollback-required";
    change.failures = failures;
    saveChange(run, change, at, "verify", false, failures[0]);
    const blocker = rollbackBlocker(run, change);
    if (blocker) return settleWithoutRollback(run, change, blocker, at);
    return { ok: false, change, next: { action: "update-page", args: updateArgsOf(run, change, { dryRun: false, rollback: true }) } };
  }
  const owned = ownedBy(change, proposals);
  change.status = owned.some((x) => x.tier === "guided") ? "applied-check-pending" : "applied";
  for (const proposal of owned) proposal.status = proposal.tier === "guided" ? "applied-check-pending" : "applied";
  saveProposals(run, proposals);
  saveChange(run, change, at, "verify", true);
  return { ok: true, change };
}

// The answer to the rollback write, and the page read back after it: it must be the body before the change set byte for byte (the
// snapshot for the first change set, the page as the change set before it left it otherwise). The checksum the rollback returned
// (or the one read back) is where the next change set is pinned.
export function recordRollback(run, id, { response, body, checksum = null }, { at = nowIso() } = {}) {
  const change = readChange(run, id);
  expectStatus(change, "rollback-required");
  const { proposals } = loadRun(run);
  const rollbackFailure = failureOf(response, "rollback write");
  const written = rollbackFailure === null;
  let base = null;
  try { base = fs.readFileSync(changeSetPathsOf(run, id).base, "utf8"); } catch { /* a missing file is a failed rollback */ }
  const ok = written && base !== null && body === base && sha256(base) === change.baseHash;
  change.status = ok ? "rolled-back" : "rollback-failed";
  if (ok) change.restored = { checksum: response?.newChecksum ?? checksum ?? null };
  change.failures = ok ? change.failures : [...change.failures, written ? "the page read back after the rollback is not the body before the change set" : rollbackFailure];
  for (const proposal of ownedBy(change, proposals)) proposal.status = "failed";
  saveProposals(run, proposals);
  saveChange(run, change, at, "rollback", ok, ok ? null : change.failures.at(-1));
  return { ok, change };
}

// The manual checks of guided proposals done by the developer: their status goes from applied-check-pending to applied, and so
// does the status of each change set none of whose proposals still waits for its check.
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
  saveProposals(run, proposals);
  worklog(run, `checks confirmed for ${ids.join(", ")}`, at);
  for (const { change } of changeSetsOf(run)) {
    if (change.status !== "applied-check-pending" || ownedBy(change, proposals).some((x) => x.status === "applied-check-pending")) continue;
    change.status = "applied";
    saveChange(run, change, at, "confirm-check", true);
  }
  return { ok: true, failures: [] };
}

// ---- the driver ----

const failedWith = (status, change, failures) => ({ ok: false, status, change, failures: failures || change.failures });

// An adapter call whose rejection becomes an answer the next step records, so a stand that does not answer after the write still
// reaches the recorded checks and the rollback instead of leaving the page changed and unrecorded.
async function answered(call, onError) {
  try { return await call(); } catch (e) { return onError(e?.message || String(e)); }
}
const noValidation = (msg) => ({ valid: false, validation: { errors: [`validate-page gave no answer: ${msg}`] } });
const noRuntime = (msg) => ({ ready: false, consoleErrors: [], error: `page-smoke gave no answer: ${msg}` });
const noWrite = (what) => (msg) => ({ success: false, error: `the ${what} got no answer: ${msg}` });
const noRead = () => ({ body: null, checksum: null });

// The facts known before the page is opened: the editable layer and the parent layers read again, the page as the run's
// checkpoint says it is (the snapshot, or the page as the last applied change set left it) validated.
async function factsBeforeOpen(adapter, findings, checkpoint, options) {
  const schemaName = findings.page.schemaName;
  return {
    exclusive: options.exclusive === true, clioVersion: await adapter.clioVersion(), runtimeAuthorization: options.runtimeAuthorization || null,
    current: await adapter.readPage({ schemaName, schemaUid: checkpoint.schemaUid ?? null }),
    currentLayers: adapter.readLayers ? await adapter.readLayers({ schemaName }) : null,
    baselineValidation: await adapter.validatePage({ schemaName, body: checkpoint.body }),
  };
}

// After the read-back: validate-page and the runtime check, recorded; a failed check rolls the change set back to the body before it.
async function verifyOrRollBack(run, id, adapter, schemaName, readbackBody, recordId, now) {
  const validate = await answered(() => adapter.validatePage({ schemaName, body: readbackBody }), noValidation);
  const runtimeAfter = await answered(() => adapter.runtimeCheck({ schemaName, recordId, phase: "after" }), noRuntime);
  const verified = recordVerification(run, id, { validate, runtimeAfter }, { at: now() });
  if (verified.ok) return { ok: true, status: verified.change.status, change: verified.change, failures: [] };
  if (!verified.next) return failedWith("rollback-failed", verified.change);
  const unsafe = bodyFileProblem(run, verified.change, { rollback: true });
  if (unsafe) return failedWith("rollback-failed", recordRollbackNotSent(run, id, unsafe, { at: now() }).change);
  const rollbackResponse = await answered(() => adapter.updatePage(verified.next.args), noWrite("rollback write"));
  const afterRollback = await answered(() => adapter.readPage({ schemaName, schemaUid: verified.change.checkpoint.schemaUid }), noRead);
  const rolled = recordRollback(run, id, { response: rollbackResponse, body: afterRollback.body, checksum: afterRollback.checksum }, { at: now() });
  return failedWith(rolled.ok ? "rolled-back" : "rollback-failed", rolled.change, verified.change.failures);
}

// One approved proposal through the whole protocol: prepare on the current checkpoint, validate the candidate, dry run, write,
// read back, verify, and roll back on a failed check.
async function applyOne(run, adapter, facts, proposalId, recordId, now) {
  const schemaName = facts.schemaName;
  const prepared = prepare(run, { facts, proposalId, at: now() });
  if (!prepared.ok) return { ok: false, status: "refused", failures: prepared.failures };
  const id = prepared.change.id;
  const candidateValidation = await adapter.validatePage({ schemaName, body: candidateOf(run, id) });
  if (validationErrors(candidateValidation).length) {
    const change = readChange(run, id);
    change.status = "candidate-invalid";
    change.failures = validationErrors(candidateValidation);
    saveChange(run, change, now(), "validate-candidate", false, change.failures[0]);
    return failedWith("candidate-invalid", change);
  }
  const dry = recordDryRun(run, id, await answered(() => adapter.updatePage(prepared.next.args), noWrite("dry run")), { at: now() });
  if (!dry.ok) return failedWith("dry-run-failed", dry.change);
  const ready = checkBeforeWrite(run, id, { at: now() });
  if (!ready.ok) return failedWith("candidate-changed", ready.change);
  const wrote = recordWrite(run, id, await answered(() => adapter.updatePage(ready.next.args), noWrite("write")), { at: now() });
  if (wrote.change.status === "write-refused") return failedWith("write-failed", wrote.change);
  const back = await answered(() => adapter.readPage({ schemaName, schemaUid: wrote.ok ? wrote.change.checkpoint.schemaUid : wrote.next.schemaUid }), noRead);
  const readback = recordReadback(run, id, { body: back.body, checksum: back.checksum }, { at: now() });
  if (readback.change.status === "write-refused") return failedWith("write-failed", readback.change, wrote.change.failures);
  if (!readback.ok) return failedWith("readback-failed", readback.change);
  return verifyOrRollBack(run, id, adapter, schemaName, back.body, recordId, now);
}

// The outcome of a run of change sets: applied when every one was; otherwise the first that was not, with its reasons.
function outcomeOf(results) {
  const stop = results.find((r) => !r.ok);
  const pending = results.some((r) => r.status === "applied-check-pending");
  const last = stop ?? results.at(-1);
  return {
    ok: !stop, status: stop?.status ?? (pending ? "applied-check-pending" : "applied"), change: last.change, failures: stop?.failures ?? [],
    changeSets: results.map((r) => ({ id: r.change?.id ?? null, proposalIds: r.change?.proposalIds ?? [], status: r.status })),
  };
}

// Applies the approved proposals of a run folder through `adapter`, one proposal per change set, in the run's order: every gate,
// the dry run, the write, the read-back and the checks, recording each step. Each change set is pinned to the page as the one
// before it left it, read again before it is prepared. A change set rolled back after a failed check leaves the page as it was, so
// the next proposal is still tried; any other stop ends the run. `options`: `exclusive`, `runtimeAuthorization` (the designated
// test record, and the authorization when the open may write). The page is opened for its baseline only after the gates that do
// not need it hold, so a page that changed or whose handler chain is not known is never opened.
export async function applyChangeSet({ run, adapter, options = {}, now = nowIso }) {
  const { original, findings, proposals } = loadRun(run);
  const schemaName = findings.page.schemaName;
  const facts = { schemaName, ...await factsBeforeOpen(adapter, findings, checkpointOf(run, original, findings), options) };
  const gate = openGate(run, facts);
  if (!gate.ok) { worklog(run, `refused before opening the page: ${gate.failures[0]}`, now()); return { ok: false, status: "refused", failures: gate.failures }; }
  facts.runtimeBaseline = await answered(() => adapter.runtimeCheck({ schemaName, recordId: gate.recordId, phase: "baseline" }), noRuntime);
  const queue = proposals.proposals.filter((x) => x.status === "approved").map((x) => x.id);
  const results = [];
  for (const proposalId of queue.length ? queue : [null]) {
    if (results.length) facts.current = await adapter.readPage({ schemaName, schemaUid: currentCheckpoint(run).schemaUid });
    const result = await applyOne(run, adapter, facts, proposalId, gate.recordId, now);
    results.push(result);
    if (!result.ok && result.status !== "rolled-back") break;
  }
  return outcomeOf(results);
}
