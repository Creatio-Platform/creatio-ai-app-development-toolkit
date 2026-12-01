// STAND AND CONFIGURATION CHANGES. A run changes more of the stand than the pages it builds: it installs or updates
// packages, compiles, restarts, imports schemas, and writes schemas and add-ons that no page of the plan is. Each one
// is recorded as one line in a fixed shape, so the migration result can list them all and the verdict can hold a
// write to a schema the run did not create:
//   - a builder, under `## Notes`: `Stand change (row N): <kind>: <what> — <D<N> | no decision>`;
//   - the orchestrator, in `worklog.md`: `Stand change: <kind>: <what> — <D<N> | no decision>`.
// `<kind>` is one of STAND_CHANGE_KINDS. A `schema` line says `(existing, <package>)` for a schema the run did not
// create and `(new, <package>)` for one it did; an `import` line names its mode in parentheses; an `add-on` line names
// the add-on and its object (`RelatedPage <Entity> → <Page>`, `entity rules <Entity>`).
// A change made without its line is not listed: the section says so rather than reading "nothing changed".
import { esc } from "./designspec.mjs";
import { notesMarker, notesMarkers, worklogFieldValues } from "./tasks.mjs";

export const STAND_CHANGE_MARKER = notesMarker("Stand change");
export const STAND_CHANGE_FIELD = "Stand change:";
// Kind → the label the result prints, in the order the result lists them.
export const STAND_CHANGE_KINDS = new Map([
  ["package", "Package install or update"],
  ["compile", "Compile"],
  ["restart", "Restart"],
  ["import", "Schema import"],
  ["schema", "Schema outside the plan's pages"],
  ["add-on", "Add-on"],
]);
const OTHER = "other";
const KIND_ORDER = [...STAND_CHANGE_KINDS.keys(), OTHER];
const cell = (s) => esc(String(s ?? ""));
const enc = (f) => encodeURI(String(f || "")).replaceAll("(", "%28").replaceAll(")", "%29");
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// One recorded line → `{ kind, what, text }`. A line whose first word is not a known kind is kept as `other`, with
// its whole text, so a typo still reaches the reader.
export function parseStandChange(value) {
  const text = String(value || "").replaceAll("**", "").trim();
  const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(text);
  const kind = m && STAND_CHANGE_KINDS.has(m[1].toLowerCase()) ? m[1].toLowerCase() : OTHER;
  return { kind, what: kind === OTHER ? text : m[2].trim(), text };
}
// A `schema` line about a schema the run did not create.
export const isExistingSchema = (c) => c.kind === "schema" && /\(\s*existing\b/i.test(c.what);
// The mode an `import` line names in parentheses, or null.
const importMode = (c) => /\(([^)]+)\)/.exec(c.what)?.[1].trim() || null;
// The object an `add-on` line names, and which kind of object-wide change it is.
export function addOnTarget(c) {
  if (c.kind !== "add-on") return null;
  const rp = /^RelatedPage\s+`?([\w.]+)`?/i.exec(c.what);
  if (rp) return { kind: "related-page", entity: rp[1] };
  const er = /^entity\s+(?:business\s+)?rules?\s+(?:on\s+)?`?([\w.]+)`?/i.exec(c.what);
  return er ? { kind: "entity-rules", entity: er[1] } : null;
}

// Every recorded change: the worklog's lines first, then each task's notes in task order.
export function readStandChanges(tasks, worklog = "") {
  return [
    ...worklogFieldValues(worklog, STAND_CHANGE_FIELD).map((v) => ({ ...parseStandChange(v), where: "`worklog.md`" })),
    ...(tasks || []).flatMap((t) => [...notesMarkers(t.notes, STAND_CHANGE_MARKER)].flatMap(([n, values]) => values.map((v) => ({
      ...parseStandChange(v), task: t, n, where: `[${cell(t.group || t.id)}](${enc(t.file)}), row ${n}` })))),
  ];
}

// The blocking verdict reason: a write to a schema the run did not create stands only on a recorded decision.
// `decisionOf(text)` returns the decisions the text cites that `decisions.md` records.
export function standChangeReasons(changes, decisionOf) {
  const open = changes.filter((c) => isExistingSchema(c) && !decisionOf(c.text).length);
  return open.length ? [`${plural(open.length, "write")} to an existing schema the run did not create, without a recorded decision`
    + " — see Stand and configuration changes"] : [];
}

const KIND_COUNT_LABEL = {
  package: ["package install or update", "package installs or updates"], compile: ["compile", "compiles"],
  restart: ["restart", "restarts"], import: ["schema import", "schema imports"],
  schema: ["schema outside the plan's pages", "schemas outside the plan's pages"], "add-on": ["add-on", "add-ons"],
  [OTHER]: ["other line", "other lines"],
};
const decisionCell = (c, refs) => {
  if (refs.length) return refs.map((d) => `**${cell(d.ref)}** — ${cell(d.title)}`).join("<br>");
  return isExistingSchema(c) ? "⛔ no decision" : "no decision";
};
const changeCell = (c) => {
  const what = cell(c.what);
  if (c.kind === "import" && !importMode(c)) return `${what} — ⚠ mode not recorded`;
  return what;
};
// The result's section. Always present: a run that recorded nothing says so, and says what that does not prove.
export function standChangesSection(changes, decisionOf, { unread = null } = {}) {
  const L = ["", `## Stand and configuration changes (${changes.length})`, "",
    "Every package install or update, compile, restart and schema import of this run, and every schema or add-on it"
      + " wrote outside the pages the plan builds, as the task notes (`Stand change (row N):`) and `worklog.md`"
      + " (`Stand change:`) record them. A change made without its line is not listed here."];
  if (unread) L.push("", `\`worklog.md\` was not read (${cell(unread)}), so the changes recorded there are not listed; only the task notes were read.`);
  if (!changes.length) {
    L.push("", unread ? "No task note records a change." : "No task note and no `worklog.md` line records a change.");
    return L;
  }
  const sorted = [...changes].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  const counts = KIND_ORDER.map((k) => [k, sorted.filter((c) => c.kind === k).length]).filter(([, n]) => n)
    .map(([k, n]) => plural(n, ...KIND_COUNT_LABEL[k]));
  const blocked = sorted.filter((c) => isExistingSchema(c) && !decisionOf(c.text).length).length;
  L.push("", counts.join(" · ") + ".");
  if (blocked) L.push("", `**${plural(blocked, "write")} to an existing schema the run did not create, with no recorded decision** — a page`
    + " or process of the customer's that uses it changes too. Ask the user, record the answer, or undo the write.");
  L.push("", "| # | Kind | Change | Recorded in | Decision |", "| --- | --- | --- | --- | --- |");
  sorted.forEach((c, i) => L.push(`| ${i + 1} | ${STAND_CHANGE_KINDS.get(c.kind) || "Other — kind not recognised"} | ${changeCell(c)}`
    + ` | ${c.where} | ${decisionCell(c, decisionOf(c.text))} |`));
  return L;
}
