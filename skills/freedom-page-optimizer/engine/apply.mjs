// Applying approved proposals to the page's editable body, in steps a run folder records. Each step is a function of the run
// folder and one answer from the stand (`prepare`, `recordDryRun`, `recordWrite`, `recordReadback`, `recordVerification`,
// `recordRollback`), so a resumed run reads where it stopped. `applyChangeSet` drives them with an adapter:
//
//   adapter.clioVersion()                                  -> "8.1.0.165"
//   adapter.readPage({ schemaName, schemaUid })            -> { exists, schemaUid, checksum, body, packageLocked }   (get-page, the editable layer)
//   adapter.readLayers({ schemaName })                     -> [{ schemaUid, sourceHash }]   (get-page-hierarchy, the parent layers; optional)
//   adapter.validatePage({ schemaName, body })             -> { valid, validation: { errors, warnings } }   (validate-page)
//   adapter.updatePage(args)                               -> { success, conflict, newChecksum, savedSchemaUId, error }   (update-page)
//   adapter.runtimeCheck({ schemaName, recordId, phase })  -> { ready, consoleErrors }   (page-smoke, no click)
//
// A write is made only to an editable layer that exists, in the environment the run read it from, with the checksum of the run's
// snapshot, so a change another author made meanwhile is a conflict, never an overwrite. A failure before the write leaves the page
// as it was; a write whose answer was not a success is settled by reading the page back; a failed read-back after a write is a
// recorded stop with no rollback; a failed check after it rolls the change set back, pinned to the checksum the write produced.
import fs from "node:fs";
import path from "node:path";
import { parseJsExpression, walkAstBounded } from "../../classic-to-freedom-migration/engine/ast.mjs";
import { APPLICABLE_TIERS, CONTRACT_VERSION, diffHashOf, sha256 } from "./contracts.mjs";
import { analyseSnapshot, candidateFindings, introducedFindings, saveProposals } from "./proposals.mjs";
import { chainOpenEffects, compareRuntime, openCheckAllowed } from "./runtime.mjs";
import { changeSetPathsOf, changeSetsOf, nextChangeSetId, pathsOf, readJson, worklog, writeJson } from "./runfolder.mjs";
import { splitBody } from "./sections.mjs";
import { applyEdits, checkedEdits, structuralProblems } from "./transforms.mjs";

export const MIN_CLIO_VERSION = [8, 1, 0, 165].join(".");
const FORM_PAGE = /FormPage$/i;
// A change set in one of these states left the page written or in doubt: nothing else is written until the developer settles it.
// A write that was sent and not answered with a success is in doubt until the page is read back.
const UNSETTLED = new Set(["dry-run-ok", "write-failed", "written", "readback-ok", "readback-failed", "rollback-required", "rollback-failed"]);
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

// Why the editable layer read again just before the write is not the one the snapshot was made from.
function currentLayerProblems(cur, findings, original) {
  if (cur?.exists !== true) return ["the editable layer was not found when the page was read again"];
  const out = [];
  if (cur.packageLocked !== false) out.push("the package of the editable layer is locked, or its lock state was not checked");
  if (cur.schemaUid !== findings.baseline?.schemaUid) out.push("the editable layer is another schema than the snapshot's");
  if (cur.checksum !== findings.baseline?.checksum) out.push("the editable layer changed since the snapshot (its checksum is different)");
  let text = null;
  if (cur.body != null) text = cur.body;
  else if (cur.bodyFile) text = fs.readFileSync(cur.bodyFile, "utf8");
  if (text === null || sha256(text) !== sha256(original)) out.push("the editable body changed since the snapshot");
  return out;
}

// Why the page may not be written yet; an empty list means it may. `facts` are the answers of the stand and the developer.
// `beforeOpen` leaves out the runtime baseline: these are the gates that must hold before the page is opened to capture it.
export function preconditionFailures({ findings, original, facts, beforeOpen = false }) {
  const fail = [];
  const page = pageArtifactOf(findings);
  if (findings.mode !== "live" || !page?.editable) fail.push("the page has no editable layer in this run's snapshot (offline input, or the editable layer does not exist)");
  if (facts?.exclusive !== true) fail.push("the developer has not declared the target exclusive (nobody else edits this page while the run writes)");
  if (!versionAtLeast(facts?.clioVersion)) fail.push(`clio ${facts?.clioVersion || "(unknown)"} cannot refuse a write without a checksum; ${MIN_CLIO_VERSION} or newer is needed`);
  fail.push(...baselineValidationProblems(facts?.baselineValidation));
  if (!FORM_PAGE.test(findings.page.schemaName)) fail.push("only a form page can be written: a list page has no runtime check yet, so it is analysis-only");
  const open = openCheckAllowed(chainOpenEffects(original, findings, facts?.currentLayers), facts?.runtimeAuthorization);
  if (!open.allowed) fail.push(open.reason);
  if (!beforeOpen && facts?.runtimeBaseline?.ready !== true) fail.push("there is no healthy runtime baseline captured before the write");
  const chart = chartWidgetProblem(original);
  if (chart) fail.push(chart);
  if (!findings.page.environment) fail.push("the run does not name the environment the page was read from, so a write could go to another one");
  fail.push(...currentLayerProblems(facts?.current, findings, original));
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
  const failures = [...unsettledProblems(run), ...preconditionFailures({ findings, original, facts, beforeOpen: true })];
  const open = openCheckAllowed(chainOpenEffects(original, findings, facts?.currentLayers), facts?.runtimeAuthorization);
  return { ok: failures.length === 0, failures, recordId: open.recordId ?? null };
}

// The open-time effects of the run's page across its handler chain, and whether opening it needs the developer's authorization.
export function openEffectsOf(run, currentLayers) {
  const { original, findings } = loadRun(run);
  return chainOpenEffects(original, findings, currentLayers);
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
  const file = rollback ? pathsOf(run).originalBody : changeSetPathsOf(run, change.id).candidate;
  const pin = rollback ? change.checkpoint : change.pin;
  return {
    "schema-name": change.schemaName, "environment-name": change.environment, "body-file": path.resolve(file), mode: "replace", "dry-run": dryRun,
    validate: true, "target-schema-uid": pin.schemaUid, checksum: pin.checksum, "require-checksum": true,
  };
}

// Why the file an `update-page` call would send is not the body the change set was prepared with, or null when it is.
function bodyFileProblem(run, change, { rollback = false } = {}) {
  const file = rollback ? pathsOf(run).originalBody : changeSetPathsOf(run, change.id).candidate;
  const expected = rollback ? change.originalHash : change.candidateHash;
  let actual = null;
  try { actual = sha256(fs.readFileSync(file, "utf8")); } catch { /* a missing file is a mismatch */ }
  const what = rollback ? "original/body.js" : "the candidate body";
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
function candidateProblems(original, candidate, facts, findings) {
  const out = [...structuralProblems(original, candidate)];
  const after = openCheckAllowed(chainOpenEffects(candidate, findings, facts.currentLayers), facts.runtimeAuthorization);
  if (!after.allowed) out.push(`the changed page would need an open check the developer has not authorized: ${after.reason}`);
  const chart = chartWidgetProblem(candidate);
  if (chart) out.push(chart);
  return out;
}

// The approved proposals as one change set: every gate of the write checked, the candidate body made and kept, nothing written.
// `{ ok: true, change, next }` where `next` is what to ask the stand, or `{ ok: false, failures }`.
export function prepare(run, { facts, at = nowIso() }) {
  const { original, findings, proposals, approvals } = loadRun(run);
  const failures = [];
  const selected = proposals.proposals.filter((x) => x.status === "approved");
  if (!selected.length) failures.push("no proposal is approved");
  for (const proposal of selected) failures.push(...approvalRecordProblems(proposal, approvals, findings, original));
  failures.push(...unsettledProblems(run), ...preconditionFailures({ findings, original, facts }));
  const edits = selected.flatMap((x) => x.edits || []);
  let candidate = null;
  if (!failures.length) {
    try { candidate = applyEdits(original, edits); } catch (e) { failures.push(e.message); }
  }
  if (candidate !== null) failures.push(...candidateProblems(original, candidate, facts, findings));
  if (failures.length) { worklog(run, `prepare refused: ${failures[0]}`, at); return { ok: false, failures }; }
  const id = nextChangeSetId(run);
  const files = changeSetPathsOf(run, id);
  fs.mkdirSync(files.dir, { recursive: true });
  fs.writeFileSync(files.candidate, candidate);
  const change = {
    id, status: "prepared", schemaName: findings.page.schemaName, environment: findings.page.environment, proposalIds: selected.map((x) => x.id), diffHash: diffHashOf(edits),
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
    } else if (hash === change.originalHash && (!checksum || checksum === change.pin.checksum)) {
      change.status = "write-refused";
      saveChange(run, change, at, "readback", true, "the page is as it was: the write did not happen");
      return { ok: false, change };
    } else {
      change.status = "readback-failed";
      change.failures = [`the page read back after a write that was not confirmed is neither the candidate (${change.candidateHash}) nor the original (${change.originalHash})`];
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

// The checks after the write: validate-page on the candidate, the toolkit's lint, the runtime. All hold: the proposals are applied.
// Otherwise the change set must be rolled back and `next` says how.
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
    const unsafe = bodyFileProblem(run, change, { rollback: true });
    if (unsafe) change.failures = [...failures, `rollback not possible: ${unsafe}`];
    saveChange(run, change, at, "verify", false, failures[0]);
    return { ok: false, change, next: change.checkpoint?.checksum && !unsafe ? { action: "update-page", args: updateArgsOf(run, change, { dryRun: false, rollback: true }) } : null };
  }
  const owned = ownedBy(change, proposals);
  change.status = owned.some((x) => x.tier === "guided") ? "applied-check-pending" : "applied";
  for (const proposal of owned) proposal.status = proposal.tier === "guided" ? "applied-check-pending" : "applied";
  saveProposals(run, proposals);
  saveChange(run, change, at, "verify", true);
  return { ok: true, change };
}

// The answer to the rollback write, and the page read back after it: it must be the original byte for byte.
export function recordRollback(run, id, { response, body }, { at = nowIso() } = {}) {
  const change = readChange(run, id);
  expectStatus(change, "rollback-required");
  const { original, proposals } = loadRun(run);
  const rollbackFailure = failureOf(response, "rollback write");
  const written = rollbackFailure === null;
  const ok = written && body === original && sha256(original) === change.originalHash;
  change.status = ok ? "rolled-back" : "rollback-failed";
  change.failures = ok ? change.failures : [...change.failures, written ? "the page read back after the rollback is not the original" : rollbackFailure];
  for (const proposal of ownedBy(change, proposals)) proposal.status = "failed";
  saveProposals(run, proposals);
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
  saveProposals(run, proposals);
  worklog(run, `checks confirmed for ${ids.join(", ")}`, at);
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

// The facts known before the page is opened: the editable layer and the parent layers read again, the unchanged body validated.
async function factsBeforeOpen(adapter, findings, original, options) {
  const schemaName = findings.page.schemaName;
  return {
    exclusive: options.exclusive === true, clioVersion: await adapter.clioVersion(), runtimeAuthorization: options.runtimeAuthorization || null,
    current: await adapter.readPage({ schemaName, schemaUid: findings.baseline?.schemaUid ?? null }),
    currentLayers: adapter.readLayers ? await adapter.readLayers({ schemaName }) : null,
    baselineValidation: await adapter.validatePage({ schemaName, body: original }),
  };
}

// After the read-back: validate-page and the runtime check, recorded; a failed check rolls the change set back.
async function verifyOrRollBack(run, id, adapter, schemaName, readbackBody, recordId, now) {
  const validate = await answered(() => adapter.validatePage({ schemaName, body: readbackBody }), noValidation);
  const runtimeAfter = await answered(() => adapter.runtimeCheck({ schemaName, recordId, phase: "after" }), noRuntime);
  const verified = recordVerification(run, id, { validate, runtimeAfter }, { at: now() });
  if (verified.ok) return { ok: true, status: verified.change.status, change: verified.change, failures: [] };
  if (!verified.next) return failedWith("rollback-failed", recordRollback(run, id, { response: null, body: null }, { at: now() }).change, verified.change.failures);
  const unsafe = bodyFileProblem(run, verified.change, { rollback: true });
  const rollbackResponse = unsafe ? { success: false, error: `rollback not sent: ${unsafe}` } : await answered(() => adapter.updatePage(verified.next.args), noWrite("rollback write"));
  const afterRollback = unsafe ? noRead() : await answered(() => adapter.readPage({ schemaName, schemaUid: verified.change.checkpoint.schemaUid }), noRead);
  const rolled = recordRollback(run, id, { response: rollbackResponse, body: afterRollback.body }, { at: now() });
  return failedWith(rolled.ok ? "rolled-back" : "rollback-failed", rolled.change, verified.change.failures);
}

// Applies the approved proposals of a run folder through `adapter`: every gate, the dry run, the write, the read-back and the checks,
// recording each step. `options`: `exclusive`, `runtimeAuthorization`. The page is opened for its baseline only after the gates
// that do not need it hold, so a page that changed or whose handler chain is not known is never opened.
export async function applyChangeSet({ run, adapter, options = {}, now = nowIso }) {
  const { original, findings } = loadRun(run);
  const schemaName = findings.page.schemaName;
  const facts = await factsBeforeOpen(adapter, findings, original, options);
  const gate = openGate(run, facts);
  if (!gate.ok) { worklog(run, `refused before opening the page: ${gate.failures[0]}`, now()); return { ok: false, status: "refused", failures: gate.failures }; }
  facts.runtimeBaseline = await answered(() => adapter.runtimeCheck({ schemaName, recordId: gate.recordId, phase: "baseline" }), noRuntime);
  const prepared = prepare(run, { facts, at: now() });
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
  return verifyOrRollBack(run, id, adapter, schemaName, back.body, gate.recordId, now);
}
