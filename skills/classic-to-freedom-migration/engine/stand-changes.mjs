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
// Kind → the label the result prints and the words it counts it with, in the order the result lists them.
const KINDS = new Map([
  ["package", { label: "Package install or update", one: "package install or update", many: "package installs or updates" }],
  ["compile", { label: "Compile", one: "compile", many: "compiles" }],
  ["restart", { label: "Restart", one: "restart", many: "restarts" }],
  ["import", { label: "Schema import", one: "schema import", many: "schema imports" }],
  ["schema", { label: "Schema outside the plan's pages", one: "schema outside the plan's pages", many: "schemas outside the plan's pages" }],
  ["add-on", { label: "Add-on", one: "add-on", many: "add-ons" }],
  ["other", { label: "Other — kind not recognised", one: "other line", many: "other lines" }],
]);
const OTHER = "other";
export const STAND_CHANGE_KINDS = [...KINDS.keys()].filter((k) => k !== OTHER);
const KIND_RANK = new Map([...KINDS.keys()].map((k, i) => [k, i]));
const cell = (s) => esc(String(s ?? ""));
const enc = (f) => encodeURI(String(f || "")).replaceAll("(", "%28").replaceAll(")", "%29");
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// One recorded line → `{ kind, what, text }`. A line whose first word is not a known kind is kept as `other`, with
// its whole text, so a typo still reaches the reader.
export function parseStandChange(value) {
  const text = String(value || "").replaceAll("**", "").trim();
  const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(text);
  const kind = m && STAND_CHANGE_KINDS.includes(m[1].toLowerCase()) ? m[1].toLowerCase() : OTHER;
  return { kind, what: kind === OTHER ? text : m[2].trim(), text };
}
// A `schema` line about a schema the run did not create.
export const isExistingSchema = (c) => c.kind === "schema" && /\(\s*existing\b/i.test(c.what);
// The mode an `import` line names in parentheses, or null.
const importMode = (c) => /\(([^)]+)\)/.exec(c.what)?.[1].trim() || null;
// The object-wide kinds an add-on line maps to, as `--verify` names them.
export const ADD_ON_RELATED_PAGE = "related-page";
export const ADD_ON_ENTITY_RULES = "entity-rules";
// The object an `add-on` line names, and which kind of object-wide change it is.
export function addOnTarget(c) {
  if (c.kind !== "add-on") return null;
  const rp = /^RelatedPage\s+`?([\w.]+)`?/i.exec(c.what);
  if (rp) return { kind: ADD_ON_RELATED_PAGE, entity: rp[1] };
  const er = /^entity\s+(?:business\s+)?rules?\s+(?:on\s+)?`?([\w.]+)`?/i.exec(c.what);
  return er ? { kind: ADD_ON_ENTITY_RULES, entity: er[1] } : null;
}

// Every recorded change: the worklog's lines first, then each task's notes in task order. `recordedRefs(text)`
// returns the decisions a text cites that `decisions.md` records; each change carries them as `refs`.
export function readStandChanges(tasks, worklog = "", recordedRefs = () => []) {
  return [
    ...worklogFieldValues(worklog, STAND_CHANGE_FIELD).map((v) => ({ ...parseStandChange(v), where: "`worklog.md`" })),
    ...(tasks || []).flatMap((t) => [...notesMarkers(t.notes, STAND_CHANGE_MARKER)].flatMap(([n, values]) => values.map((v) => ({
      ...parseStandChange(v), task: t, n, where: `[${cell(t.group || t.id)}](${enc(t.file)}), row ${n}` })))),
  ].map((c) => ({ ...c, refs: recordedRefs(c.text) }));
}
// The writes to a schema the run did not create that cite no recorded decision.
const undecidedExisting = (changes) => changes.filter((c) => isExistingSchema(c) && !c.refs.length);

// The blocking verdict reason: a write to a schema the run did not create stands only on a recorded decision.
export function standChangeReasons(changes) {
  const open = undecidedExisting(changes);
  return open.length ? [`${plural(open.length, "write")} to an existing schema the run did not create, without a recorded decision`
    + " — see Stand and configuration changes"] : [];
}

const decisionCell = (c) => {
  if (c.refs.length) return c.refs.map((d) => `**${cell(d.ref)}** — ${cell(d.title)}`).join("<br>");
  return isExistingSchema(c) ? "⛔ no decision" : "no decision";
};
const changeCell = (c) => (c.kind === "import" && !importMode(c) ? `${cell(c.what)} — ⚠ mode not recorded` : cell(c.what));
// The result's section. Always present: a run that recorded nothing says so, and says what that does not prove.
export function standChangesSection(changes, { unread = null } = {}) {
  const L = ["", `## Stand and configuration changes (${changes.length})`, "",
    "Every package install or update, compile, restart and schema import of this run, and every schema or add-on it"
      + " wrote outside the pages the plan builds, as the task notes (`Stand change (row N):`) and `worklog.md`"
      + " (`Stand change:`) record them. A change made without its line is not listed here."];
  if (unread) L.push("", `\`worklog.md\` was not read (${cell(unread)}), so the changes recorded there are not listed; only the task notes were read.`);
  if (!changes.length) {
    L.push("", unread ? "No task note records a change." : "No task note and no `worklog.md` line records a change.");
    return L;
  }
  const sorted = [...changes].sort((a, b) => KIND_RANK.get(a.kind) - KIND_RANK.get(b.kind));
  const tally = new Map();
  for (const c of sorted) tally.set(c.kind, (tally.get(c.kind) || 0) + 1);
  const counts = [...tally].map(([k, n]) => plural(n, KINDS.get(k).one, KINDS.get(k).many));
  const blocked = undecidedExisting(changes).length;
  L.push("", counts.join(" · ") + ".");
  if (blocked) L.push("", `**${plural(blocked, "write")} to an existing schema the run did not create, with no recorded decision** — a page`
    + " or process of the customer's that uses it changes too. Ask the user, record the answer, or undo the write.");
  L.push("", "| # | Kind | Change | Recorded in | Decision |", "| --- | --- | --- | --- | --- |");
  sorted.forEach((c, i) => L.push(`| ${i + 1} | ${KINDS.get(c.kind).label} | ${changeCell(c)} | ${c.where} | ${decisionCell(c)} |`));
  return L;
}
