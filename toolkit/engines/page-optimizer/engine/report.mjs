// `findings.md`: the findings document as a developer reads it, most serious first.
import { SEVERITIES } from "./contracts.mjs";

const where = (f) => (f.line ? `${f.artifact}:${f.line}` : f.artifact);
// ` — <text>` after a line, or nothing when there is no text.
const dashed = (text) => (text ? ` — ${text}` : "");
const oneLine = (text, max = 140) => {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

function findingLine(f) {
  const origin = f.advisory ? `${f.origin}, advisory` : f.origin;
  return `- \`${f.rule}\` at \`${where(f)}\` (${origin}): ${oneLine(f.message)} · id \`${f.id}\``;
}

function severityLines(severity, rows) {
  if (!rows.length) return [];
  return [`## ${severity[0].toUpperCase()}${severity.slice(1)} (${rows.length})`, "", ...rows.map(findingLine), ""];
}

function gapLine(g) {
  const artifact = g.artifact ? ` (${g.artifact})` : "";
  return `- ${g.kind}${artifact}: ${oneLine(g.reason, 220)}`;
}

export function renderFindings(doc) {
  const L = [`# Page analysis: ${doc.page.schemaName}`, ""];
  const s = doc.summary;
  const offline = doc.mode === "offline" ? " (nothing derived from this input can be written back)" : "";
  const partial = doc.partial ? " · **partial**" : "";
  L.push(`Mode: **${doc.mode}**${offline}${partial}`, `Findings: ${s.high} high, ${s.medium} medium, ${s.low} low, ${s.info} info.`, "");
  for (const severity of SEVERITIES) L.push(...severityLines(severity, doc.findings.filter((f) => f.severity === severity)));
  if (!doc.findings.length) L.push("No findings.", "");
  if (doc.gaps.length) L.push("## Not checked", "", ...doc.gaps.map(gapLine), "");
  return `${L.join("\n").trimEnd()}\n`;
}

const STATUS_NOTE = {
  applied: "applied and verified",
  "applied-check-pending": "applied; the manual check below is still to do",
  failed: "rolled back",
  stale: "no longer applies",
  approved: "approved, not applied",
  proposed: "not applied",
  skipped: "skipped",
};

// `report.md`: what the run changed, what it left, and what the developer still has to check.
export function renderReport({ findings, proposals, changeSets }) {
  const L = [`# Optimization report: ${findings.page.schemaName}`, ""];
  const by = (status) => proposals.proposals.filter((p) => p.status === status);
  L.push(`Mode: **${findings.mode}**. Findings: ${findings.summary.high} high, ${findings.summary.medium} medium, ${findings.summary.low} low, ${findings.summary.info} info.`, "");
  const applied = proposals.proposals.filter((p) => p.status === "applied" || p.status === "applied-check-pending");
  L.push(`## Changed (${applied.length})`, "");
  if (!applied.length) L.push("Nothing was written.", "");
  for (const p of applied) {
    L.push(`### ${p.title} — \`${p.id}\` (${p.tier}, ${STATUS_NOTE[p.status]})`, "");
    if (p.status === "applied-check-pending") L.push("Check by hand:", ...p.checks.map((c) => `- ${c}`), "");
    if (p.diffText) L.push("```diff", p.diffText.trimEnd(), "```", "");
  }
  if (changeSets.length) {
    L.push("## Change sets", "", ...changeSets.map(({ change }) => `- \`${change.id}\`: ${change.status} (${change.proposalIds.join(", ")})${dashed(change.failures?.[0])}`), "");
  }
  const failed = [...by("failed"), ...by("stale")];
  if (failed.length) L.push("## Not applied", "", ...failed.map((p) => `- \`${p.id}\` ${p.title}: ${STATUS_NOTE[p.status]}${dashed(p.reason)}`), "");
  const open = proposals.proposals.filter((p) => ["proposed", "approved"].includes(p.status));
  L.push(`## Left for the developer (${open.length})`, "", ...open.map((p) => `- \`${p.id}\` **${p.tier}** ${p.title}${dashed(p.reason)}`), "");
  return `${L.join("\n").trimEnd()}\n`;
}
