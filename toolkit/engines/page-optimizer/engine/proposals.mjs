// The proposals of a page: what the developer can approve, ranked, each with the diff it would make when the engine can make
// it. A proposal is built from the findings of one analysis; `proposals.json` is what a resumed run reads back, so a proposal
// applies only while the artifacts it was built from are the ones on disk and its diff is the one the developer approved.
import fs from "node:fs";
import { analyse } from "./analyse.mjs";
import { APPLICABLE_TIERS, APPLIED_STATUSES, CONTRACT_VERSION, PROPOSAL_STATUSES, TIERS, diffHashOf, proposalKey, validateDocument } from "./contracts.mjs";
import { pageInput } from "./inputs.mjs";
import { editsFor, recipeOf } from "./recipes.mjs";
import { pathsOf, readJson, writeJson } from "./runfolder.mjs";
import { blocks, rankOfSeverity } from "./severity.mjs";
import { applyEdits, checkedEdits, structuralProblems, unifiedDiff } from "./transforms.mjs";

const FILE_NAME = "body.js";

// The findings of a candidate body that the toolkit's lint reproduces (clio's cannot be recomputed here).
export function candidateFindings(analysis, body) {
  const { input, options } = analysis.ctx;
  return analyse({ ...input, body }, { ...options, clio: false }).doc.findings.filter((f) => f.origin === "toolkit");
}

// The toolkit findings of `after` that `before` does not have and that block: what a change must not add.
export function introducedFindings(before, after) {
  const known = new Set(before.filter((f) => f.origin === "toolkit").map((f) => f.id));
  return after.filter((f) => f.origin === "toolkit" && !known.has(f.id) && blocks(f.severity));
}

// The analysis of a run folder's snapshot (`original/`) by the toolkit's lint, with the options the findings were made with.
export function analyseSnapshot(run) {
  const { input } = pageInput(pathsOf(run).original, {});
  const options = readJson(pathsOf(run).findings).options || {};
  return analyse(input, { includeAgentCodes: Boolean(options.includeAgentCodes), clio: false });
}

// Writes `proposals.json` after checking it against the contract, and `proposals.md` beside it, so the two never differ.
export function saveProposals(run, doc, findings = readJson(pathsOf(run).findings).findings) {
  const check = validateDocument("proposals", doc);
  if (!check.ok) throw new Error(`proposals.json does not match the contract: ${check.errors.slice(0, 3).join("; ")}`);
  writeJson(pathsOf(run).proposals, doc);
  fs.writeFileSync(pathsOf(run).proposalsMd, renderProposals(doc, findings));
}

// Problems a candidate has that the page it was made from did not: it breaks the body's structure, it adds a toolkit finding of
// severity medium or higher, or a toolkit finding it was meant to resolve is still there.
export function candidateProblems(analysis, edits, targetFindingIds = []) {
  const { body } = analysis.ctx;
  let candidate;
  try { candidate = applyEdits(body, edits); } catch (e) { return [e.message]; }
  const problems = structuralProblems(body, candidate);
  if (problems.length) return problems;
  const after = candidateFindings(analysis, candidate);
  const added = introducedFindings(analysis.doc.findings, after);
  const targets = new Set(targetFindingIds);
  const kept = after.filter((f) => targets.has(f.id));
  return [...added.map((f) => `the change adds a ${f.severity} finding: ${f.rule} (${f.message.slice(0, 80)})`),
    ...kept.map((f) => `the finding ${f.id} (${f.rule}) is still there after the change`)];
}

function diffOf(body, edits, name = FILE_NAME) {
  return { diffHash: diffHashOf(edits), diffText: unifiedDiff(body, applyEdits(body, edits), name) };
}

// Findings that become one proposal: a finding a developer can approve alone is its own; the rest of a rule in one artifact are
// one proposal that lists them.
function groupFindings(findings) {
  const groups = [];
  const joined = new Map();
  for (const f of findings) {
    const tier = recipeOf(f.rule).tier;
    if (tier === "mechanical" || tier === "guided") { groups.push([f]); continue; }
    const k = `${f.rule}|${f.artifact}`;
    if (!joined.has(k)) { joined.set(k, []); groups.push(joined.get(k)); }
    joined.get(k).push(f);
  }
  return groups;
}

export function buildProposals(analysis) {
  const { doc, ctx } = analysis;
  const page = doc.artifacts.find((a) => a.key === ctx.pageKey);
  const writable = doc.mode === "live" && page.editable;
  const proposals = groupFindings(doc.findings).map((group) => proposalOf(group, analysis, writable));
  proposals.sort((a, b) => Math.min(...a.findingIds.map((id) => rankOf(doc, id))) - Math.min(...b.findingIds.map((id) => rankOf(doc, id)))
    || TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || a.id.localeCompare(b.id));
  proposals.forEach((p, i) => { p.rank = i + 1; });
  return { contract: CONTRACT_VERSION, kind: "proposals", mode: doc.mode, page: { schemaName: doc.page.schemaName }, proposals };
}

const rankOf = (doc, id) => rankOfSeverity(doc.findings.find((f) => f.id === id).severity);

function proposalOf(group, analysis, writable) {
  const { doc, ctx } = analysis;
  const first = group[0];
  const recipe = recipeOf(first.rule);
  const artifacts = [...new Set(group.map((f) => f.artifact))].map((key) => {
    const a = doc.artifacts.find((x) => x.key === key);
    return { key, sourceHash: a?.sourceHash ?? null, schemaUid: a?.schemaUid ?? null, packageUid: a?.packageUid ?? null };
  });
  const findingIds = group.map((f) => f.id);
  const proposal = { id: "", key: proposalKey({ rule: first.rule, findingIds, artifacts }), rule: first.rule, title: recipe.title, findingIds,
    tier: recipe.tier, status: "proposed", rank: 0, reason: null, group: null, artifacts, edits: null, diffHash: null, diffText: null,
    brief: recipe.brief, checks: recipe.checks, suggested: null, pin: null };
  proposal.id = `P-${proposal.key.slice(0, 8)}`;
  const onPage = first.artifact === ctx.pageKey;
  if (doc.mode !== "live") proposal.reason = "the input is offline, so nothing derived from it can be written back";
  else if (!onPage) proposal.reason = `the finding is in ${first.artifact}, which this run cannot write`;
  else if (!writable) proposal.reason = "the page has no editable layer in this run";
  else if (recipe.tier === "mechanical" || recipe.tier === "guided") planEdits(proposal, recipe, first, analysis);
  if (proposal.edits) proposal.group = `changeset:${ctx.pageKey}`;
  return proposal;
}

// The proposal's own edit (mechanical) or suggested edit (guided), kept only when the candidate passes `candidateProblems`.
function planEdits(proposal, recipe, finding, analysis) {
  const { ctx } = analysis;
  const run = recipe.tier === "mechanical" ? recipe.plan : recipe.suggest;
  const got = editsFor(run, finding, ctx.body, ctx.split, ctx.pageKey);
  if (!got.edits) { downgrade(proposal, got.reason); return; }
  const problems = candidateProblems(analysis, got.edits, [finding.id]);
  if (problems.length) { downgrade(proposal, problems.join("; ")); return; }
  const diff = diffOf(ctx.body, got.edits);
  if (recipe.tier === "mechanical") Object.assign(proposal, { edits: got.edits, ...diff });
  else proposal.suggested = { edits: got.edits, ...diff };
}

// A mechanical recipe whose preconditions are unmet is offered as guided, with its reason; a guided one just says why it has no
// suggestion.
function downgrade(proposal, reason) {
  if (proposal.tier === "mechanical") proposal.tier = "guided";
  if (reason) proposal.reason = reason;
}

// The proposal with its diff made: its suggested edit (`edits === "suggested"`), or the edits the developer and agent wrote.
// `{ ok: true, proposal }`, or `{ ok: false, problems }` and the proposal is unchanged. Only a proposed proposal takes a diff: an
// approval is bound to the diff it was given, and the edits of an applied proposal rebuild the page its change set left.
export function materialize(analysis, proposal, edits = "suggested") {
  const { doc, ctx } = analysis;
  if (proposal.status !== "proposed") return { ok: false, problems: [`${proposal.id}: its status is ${proposal.status}, not proposed; only a proposed proposal takes a new diff`] };
  if (!APPLICABLE_TIERS.includes(proposal.tier)) return { ok: false, problems: [`a ${proposal.tier} proposal has no diff to make`] };
  if (doc.mode !== "live") return { ok: false, problems: ["the input is offline, so nothing derived from it can be written back"] };
  const chosen = edits === "suggested" ? proposal.suggested?.edits : edits;
  if (!Array.isArray(chosen) || !chosen.length) return { ok: false, problems: ["there is no suggested edit; give the edits"] };
  const withArtifact = chosen.map((e) => ({ ...e, artifact: ctx.pageKey }));
  const elsewhere = chosen.filter((e) => e.artifact && e.artifact !== ctx.pageKey);
  if (elsewhere.length) return { ok: false, problems: [`an edit targets ${elsewhere[0].artifact}; only the page's editable body can be written`] };
  try { checkedEdits(ctx.body, withArtifact); } catch (e) { return { ok: false, problems: [e.message] }; }
  const problems = candidateProblems(analysis, withArtifact, proposal.findingIds);
  if (problems.length) return { ok: false, problems };
  return { ok: true, proposal: { ...proposal, edits: withArtifact, ...diffOf(ctx.body, withArtifact), suggested: proposal.suggested } };
}

// Does `proposal` still describe the artifacts of `doc`: every artifact it was built from has the hash it was built from.
export function proposalIsCurrent(proposal, doc) {
  return proposal.artifacts.every((a) => doc.artifacts.find((x) => x.key === a.key)?.sourceHash === a.sourceHash);
}

const sourcesOf = (proposal) => JSON.stringify((proposal.artifacts || []).map((a) => [a.key, a.sourceHash]));

// What a proposal made again keeps of the stored one, or null when it keeps nothing. Both must be made for the same text. The same
// diff keeps its status. A diff made by `materialize` is not made again by an analysis, and the edits of an applied proposal
// rebuild the page its change set left, so those keep the stored edits as well, as long as they are the ones the diff hash is of.
function keptOf(old, fresh) {
  if (sourcesOf(old) !== sourcesOf(fresh)) return null;
  const status = old.status === "stale" ? "proposed" : old.status;
  if (old.diffHash === fresh.diffHash) return { status };
  const stored = old.tier === "guided" || APPLIED_STATUSES.includes(old.status);
  if (!stored || !Array.isArray(old.edits) || old.diffHash !== diffHashOf(old.edits)) return null;
  return { status, edits: old.edits, diffHash: old.diffHash, diffText: old.diffText };
}

// Why a stored proposal is proposed again.
const movedOn = (old, fresh) => (sourcesOf(old) === sourcesOf(fresh)
  ? `it was ${old.status}, and the diff made for it now is a different one`
  : `it was ${old.status} before the page changed, and the body it was made for is different now`);

// The proposals of a new analysis with the state a previous run recorded: see `keptOf`; any other proposal that was past `proposed`
// is proposed again with the reason. When the finding of a stored proposal is not there any more, an approved one is kept as
// stale and an applied one as it is.
export function refreshProposals(previous, fresh) {
  const before = new Map((previous?.proposals || []).map((p) => [p.key, p]));
  const proposals = fresh.proposals.map((p) => {
    const old = before.get(p.key);
    const kept = old && keptOf(old, p);
    if (kept) return { ...p, ...kept };
    if (!old || old.status === "proposed") return p;
    return { ...p, status: "proposed", reason: p.reason ? `${p.reason}; ${movedOn(old, p)}` : movedOn(old, p) };
  });
  const known = new Set(fresh.proposals.map((p) => p.key));
  const gone = [...before.values()].filter((o) => !known.has(o.key));
  const applied = gone.filter((o) => APPLIED_STATUSES.includes(o.status));
  const stale = gone.filter((o) => o.status === "approved").map((o) => ({ ...o, status: "stale", reason: "the finding it was made for is no longer there" }));
  return { ...fresh, proposals: [...proposals, ...applied, ...stale].map((p, i) => ({ ...p, rank: i + 1 })) };
}

export const knownStatus = (status) => PROPOSAL_STATUSES.includes(status);

// `proposals.md`.
export function renderProposals(doc, findings = null) {
  const L = [`# Proposals: ${doc.page.schemaName}`, "", `Mode: **${doc.mode}**. Approve a proposal by its id; a proposal with a diff is approved for that diff only.`, ""];
  if (!doc.proposals.length) L.push("Nothing to propose.", "");
  for (const p of doc.proposals) L.push(...proposalLines(p, findings));
  return `${L.join("\n").trimEnd()}\n`;
}

// The lines of one proposal in `proposals.md`.
function proposalLines(p, findings) {
  const L = [`## ${p.rank}. ${p.title} — \`${p.id}\``, "", `- Tier: **${p.tier}** · rule \`${p.rule}\` · ${p.findingIds.length} finding(s) · status ${p.status}`];
  const f = findings?.find((x) => x.id === p.findingIds[0]);
  if (f) L.push(`- Where: \`${locationOf(f)}\` (${f.severity})`);
  if (p.reason) L.push(`- Note: ${p.reason}`);
  L.push("", p.brief, "");
  if (p.checks.length) L.push("After it is applied, check:", ...p.checks.map((c) => `- ${c}`), "");
  const diff = p.diffText || p.suggested?.diffText;
  if (diff) L.push(p.diffText ? "Diff:" : "Suggested diff (approve to make it the proposal's diff):", "", "```diff", diff.trimEnd(), "```", "");
  return L;
}

const locationOf = (f) => (f.line ? `${f.artifact}:${f.line}` : f.artifact);

