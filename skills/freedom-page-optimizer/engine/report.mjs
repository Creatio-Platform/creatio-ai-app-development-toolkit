// `findings.md`: the findings document as a developer reads it, most serious first.
import { SEVERITIES } from "./contracts.mjs";

const where = (f) => `${f.artifact}${f.line ? `:${f.line}` : ""}`;
const oneLine = (text, max = 140) => {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

export function renderFindings(doc) {
  const L = [`# Page analysis: ${doc.page.schemaName}`, ""];
  const s = doc.summary;
  L.push(`Mode: **${doc.mode}**${doc.mode === "offline" ? " (nothing derived from this input can be written back)" : ""}${doc.partial ? " · **partial**" : ""}`);
  L.push(`Findings: ${s.high} high, ${s.medium} medium, ${s.low} low, ${s.info} info.`, "");
  for (const severity of SEVERITIES) {
    const rows = doc.findings.filter((f) => f.severity === severity);
    if (!rows.length) continue;
    L.push(`## ${severity[0].toUpperCase()}${severity.slice(1)} (${rows.length})`, "");
    for (const f of rows) L.push(`- \`${f.rule}\` at \`${where(f)}\` (${f.origin}${f.advisory ? ", advisory" : ""}): ${oneLine(f.message)} · id \`${f.id}\``);
    L.push("");
  }
  if (!doc.findings.length) L.push("No findings.", "");
  if (doc.gaps.length) {
    L.push("## Not checked", "");
    for (const g of doc.gaps) L.push(`- ${g.kind}${g.artifact ? ` (${g.artifact})` : ""}: ${oneLine(g.reason, 220)}`);
    L.push("");
  }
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
    L.push("## Change sets", "");
    for (const cs of changeSets) L.push(`- \`${cs.change.id}\`: ${cs.change.status} (${cs.change.proposalIds.join(", ")})${cs.change.failures?.length ? ` — ${cs.change.failures[0]}` : ""}`);
    L.push("");
  }
  const failed = [...by("failed"), ...by("stale")];
  if (failed.length) {
    L.push("## Not applied", "");
    for (const p of failed) L.push(`- \`${p.id}\` ${p.title}: ${STATUS_NOTE[p.status]}${p.reason ? ` — ${p.reason}` : ""}`);
    L.push("");
  }
  const open = proposals.proposals.filter((p) => ["proposed", "approved"].includes(p.status));
  L.push(`## Left for the developer (${open.length})`, "");
  for (const p of open) L.push(`- \`${p.id}\` **${p.tier}** ${p.title}${p.reason ? ` — ${p.reason}` : ""}`);
  L.push("");
  return `${L.join("\n").trimEnd()}\n`;
}
