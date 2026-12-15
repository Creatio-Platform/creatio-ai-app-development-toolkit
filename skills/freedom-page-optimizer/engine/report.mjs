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
