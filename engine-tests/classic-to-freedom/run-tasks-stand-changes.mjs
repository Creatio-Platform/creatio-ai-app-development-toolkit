// STAND AND CONFIGURATION CHANGES. The migration result lists every package install, compile, restart and schema
// import a run made, and every schema or add-on it wrote outside the pages the plan builds, from the `Stand change`
// lines of the task notes and `worklog.md`. A write to a schema the run did not create stands only on a recorded
// decision; an add-on a corrective task wrote is an object-wide change like a planned one.
// The fixture follows a real rerun's shape: a system package updated on the user's answer, three compiles (one failed,
// one that never ran), two restarts, two REPLACE imports, an empty SQL script left in the package, four writes to the
// customer's shared constants module with no decision, and a RelatedPage add-on a corrective task bound.
// Imported and run by `run-tasks.mjs`, which hands it its `check`, `tmp` and the gate-clean `RUN`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderFinalReport } from "../../skills/classic-to-freedom-migration/engine/report.mjs";
import { parseStandChange, readStandChanges, addOnTarget, STAND_CHANGE_MARKER } from "../../skills/classic-to-freedom-migration/engine/stand-changes.mjs";
import { notesMarkers } from "../../skills/classic-to-freedom-migration/engine/tasks.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(DIR, "..", "..", "skills", "classic-to-freedom-migration");

const userAnswer = (id, title) => `## ${id} — ${title}\n- Kind: answer\n- Decided by: user\n- Asked: q\n- Quote: "yes"\n`;
const DECISIONS = [
  userAnswer("D19", "The limits list opens the new limit card"),
  userAnswer("D46", "Update cliogate and import the page parameters"),
  userAnswer("D50", "Grouped products view postponed to the user"),
  userAnswer("D31", "Compile the package for the numbering listener"),
  "## D60 — Add the missing ids to the shared constants module\n- Kind: answer\n- Decided by: orchestrator\n- Asked: q\n",
].join("\n");

const WORKLOG = [
  "Browser: page-smoke (remembered on this machine)",
  "Stand change: restart: stand, after the numbering listener compiled — D31",
].join("\n");
const task = (id, pageKey, notes) => ({ id, file: `${id}.md`, group: id, pageKey, status: "done", origin: "engine",
  dispatched: "yes", agentNonce: `tok-${id}`, notes, rows: [] });
const RERUN_TASKS = [
  task("t-limit-card", "child:UsrLimit", [
    "- Stand change (row 2): add-on: RelatedPage UsrLimit → UsrLimit_FormPage, default + add — D19",
  ].join("\n")),
  task("t-items-from-form", "child:UsrItem", [
    "- Stand change (row 3): schema: UsrJsConstants (existing, UsrWork) — added OrderStatus.Signed, OrderStatus.Delivered — no decision",
  ].join("\n")),
  task("t-items-attrs", "child:UsrItem", [
    "- Stand change (row 5): schema: UsrJsConstants (existing, UsrWork) — added ProductDeliveryType — no decision",
  ].join("\n")),
  task("t-items-rules", "child:UsrItem", [
    "- Stand change (row 4): schema: UsrJsConstants (existing, UsrWork) — added SubscriptionType.Standard — no decision",
  ].join("\n")),
  task("t-items-handlers", "child:UsrItem", [
    "- **Stand change (row 2):** schema: UsrJsConstants (existing, UsrWork) — added SubscriptionType.Free, ProductType.SLA — no decision",
  ].join("\n")),
  task("t-numbering", "child:UsrSubscription", [
    "- Stand change (row 11): compile: UsrWork — FAILED (CS0103) — D31",
    "- Stand change (row 11): compile: UsrWork — no result, never ran — D31",
  ].join("\n")),
  task("t-main", "main", [
    "- Stand change (row 14): package: cliogate 2.0.0.52 → 2.0.0.54 — D46",
    "- Stand change (row 14): import: UsrCIDFormPage (REPLACE) — three page parameters — D46",
    "- Stand change (row 12): schema: UsrVwActiveItems (new, UsrWork) — empty SQL script, body refused — D50",
  ].join("\n")),
  task("t-row-locks", "main", [
    "- Stand change (row 1): import: UsrFieldLockChecker (REPLACE) — 6 localizable messages — no decision",
    "- Stand change (row 1): compile: UsrWork — succeeded, 0 errors — no decision",
    "- Stand change (row 1): restart: stand — no decision",
  ].join("\n")),
];
// The body of one `## <heading>` section of the result, empty when the result has none.
const sectionAt = (md, heading) => {
  const at = md.indexOf(`## ${heading}`);
  if (at < 0) return "";
  const end = md.indexOf("\n## ", at + 3);
  return md.slice(at, end < 0 ? undefined : end);
};
const sectionOf = (md) => sectionAt(md, "Stand and configuration changes");
const objectWideOf = (md) => sectionAt(md, "Object-wide changes");
const rowsOfKind = (section, kind) => section.split("\n").filter((l) => new RegExp(String.raw`^\| \d+ \| ${kind} \|`).test(l));

export function runStandChangesChecks({ check, tmp, RUN }) {
  const base = tmp("stand-changes");
  const dir = path.join(base, "build-tasks");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(base, "decisions.md"), DECISIONS);
  fs.writeFileSync(path.join(base, "worklog.md"), WORKLOG);
  const report = (tasks, verifyRes = null, built = null) => renderFinalReport({ result: RUN, verifyRes: verifyRes ?? { rows: [] },
    set: { planVersion: RUN.planVersion, tasks }, dir, built: built ?? {}, repair: null });
  const blockingReason = (n) => `${n} write${n === 1 ? "" : "s"} to an existing schema the run did not create, without the user's recorded decision`
    + " — see Stand and configuration changes";

  const rerun = report(RERUN_TASKS);
  const section = sectionOf(rerun.markdown);
  check("stand changes (AC-1, AC-4): the rerun's result lists the cliogate update, 3 compiles, 2 restarts, both REPLACE imports, the empty SQL schema, the 4 constants-module writes and the RelatedPage add-on",
    () => /^## Stand and configuration changes \(14\)$/m.test(section)
      && /1 package install or update · 3 compiles · 2 restarts · 2 schema imports · 5 schemas outside the plan's pages · 1 add-on\./.test(section)
      && rowsOfKind(section, "Package install or update").length === 1 && /cliogate 2\.0\.0\.52 → 2\.0\.0\.54 .*\| \*\*D46\*\* — Update cliogate/.test(section)
      && rowsOfKind(section, "Compile").length === 3 && rowsOfKind(section, "Restart").length === 2
      && rowsOfKind(section, "Schema import").length === 2 && rowsOfKind(section, "Schema import").every((l) => /\(REPLACE\)/.test(l))
      && /UsrVwActiveItems \(new, UsrWork\) — empty SQL script.*\| \*\*D50\*\*/.test(section)
      && rowsOfKind(section, "Schema outside the plan's pages").filter((l) => l.includes("UsrJsConstants (existing, UsrWork)") && l.endsWith("| ⛔ no decision of the user's |")).length === 4
      && rowsOfKind(section, "Add-on").length === 1 && /RelatedPage UsrLimit → UsrLimit_FormPage/.test(section),
    () => section);
  check("stand changes (AC-1): each line names where it was recorded — the task and row, or worklog.md — and each schema or add-on its decision or `no decision`",
    () => /\| \[t-main\]\(t-main\.md\), row 14 \|/.test(section) && /\| `worklog\.md` \| \*\*D31\*\*/.test(section.replaceAll("ˋ", "`"))
      && rowsOfKind(section, "Restart").some((l) => l.endsWith("| no decision |")),
    () => section);
  check("stand changes (AC-1): the rows are grouped by kind in a fixed order — packages, compiles, restarts, imports, schemas, add-ons",
    () => {
      const kinds = section.split("\n").filter((l) => /^\| \d+ \|/.test(l)).map((l) => l.split("|")[2].trim());
      const order = ["Package install or update", "Compile", "Restart", "Schema import", "Schema outside the plan's pages", "Add-on"];
      return kinds.every((k, i) => i === 0 || order.indexOf(kinds[i - 1]) <= order.indexOf(k));
    },
    () => section);
  check("stand changes (AC-2): the four writes to the shared constants module with no decision are a blocking reason — the verdict reads ⛔ and names them",
    () => rerun.verdictColour === "red" && rerun.complete === false
      && rerun.reasons.includes(blockingReason(4))
      && /\*\*4 writes to an existing schema the run did not create, without the user's recorded decision\*\*/.test(section),
    () => rerun.reasons);
  check("stand changes (AC-3): the RelatedPage add-on the corrective task wrote is an object-wide change, approved by the user's answer it cites",
    () => /RelatedPage UsrLimit → UsrLimit_FormPage.*\| written by a task, not in the plan \| \*\*D19\*\* — The limits list opens/.test(objectWideOf(rerun.markdown)),
    () => objectWideOf(rerun.markdown));

  const decided = report([task("t-shared", "child:UsrItem",
    "- Stand change (row 3): schema: UsrJsConstants (existing, UsrWork) — added OrderStatus.Signed — D46")]);
  check("stand changes (AC-2): a write to an existing schema that cites a recorded decision is listed with it and adds no reason",
    () => !decided.reasons.some((r) => /existing schema/.test(r)) && /UsrJsConstants .*\| \*\*D46\*\*/.test(sectionOf(decided.markdown)),
    () => decided.reasons);
  const unknownRef = report([task("t-shared", "child:UsrItem",
    "- Stand change (row 3): schema: UsrJsConstants (existing, UsrWork) — added OrderStatus.Signed — D99")]);
  check("stand changes (AC-2): a decision `decisions.md` does not record is no decision",
    () => unknownRef.reasons.includes(blockingReason(1)),
    () => unknownRef.reasons);
  const inDescription = report([task("t-shared", "child:UsrItem",
    "- Stand change (row 3): schema: UsrJsConstants (existing, UsrWork) — constants for the D46 page parameters — no decision")]);
  check("stand changes (AC-2): a decision named in the description is not the line's decision — only the trailing slot counts",
    () => inDescription.reasons.includes(blockingReason(1))
      && /constants for the D46 page parameters \| .* \| ⛔ no decision of the user's \|$/m.test(sectionOf(inDescription.markdown)),
    () => sectionOf(inDescription.markdown));
  const orchestratorOnly = report([task("t-shared", "child:UsrItem",
    "- Stand change (row 3): schema: UsrJsConstants (existing, UsrWork) — added OrderStatus.Signed — D60")]);
  check("stand changes (AC-2): a decision the orchestrator recorded alone does not approve a write to an existing schema",
    () => orchestratorOnly.reasons.includes(blockingReason(1))
      && /\*\*D60\*\* — Add the missing ids .*\(not the user's answer\)<br>⛔ no decision of the user's/.test(sectionOf(orchestratorOnly.markdown)),
    () => sectionOf(orchestratorOnly.markdown));
  const unmarked = report([task("t-shared", "child:UsrItem", "- Stand change (row 3): schema: UsrJsConstants — added OrderStatus.Signed — no decision")]);
  check("stand changes (AC-2): a schema line marked neither new nor existing is read as existing — flagged in the row and blocking without the user's decision",
    () => unmarked.reasons.includes(blockingReason(1))
      && /UsrJsConstants — added OrderStatus\.Signed — ⚠ not marked new or existing, read as existing \|.*\| ⛔ no decision of the user's \|/.test(sectionOf(unmarked.markdown)),
    () => sectionOf(unmarked.markdown));
  const newInDescription = report([task("t-shared", "child:UsrItem",
    "- Stand change (row 3): schema: UsrJsConstants (existing, UsrWork) — added OrderStatus (new values) — no decision")]);
  check("stand changes (AC-2): `(new` in the description does not mark the schema new — only the group right after its name does",
    () => newInDescription.reasons.includes(blockingReason(1)),
    () => sectionOf(newInDescription.markdown));
  const wordyTail = report([task("t-shared", "child:UsrItem",
    "- Stand change (row 3): schema: UsrJsConstants (existing, UsrWork) — added ids — D46 page parameters")]);
  const twoRefs = report([task("t-shared", "child:UsrItem",
    "- Stand change (row 3): schema: UsrJsConstants (existing, UsrWork) — added ids — D19, D46")]);
  check("stand changes (AC-2): a tail with words beside its D<N> is description, not a decision slot; a tail of references only is one",
    () => wordyTail.reasons.includes(blockingReason(1)) && /D46 page parameters \| .* \| ⛔ no decision of the user's \|$/m.test(sectionOf(wordyTail.markdown))
      && !twoRefs.reasons.some((r) => /existing schema/.test(r)) && /\*\*D19\*\*.*<br>\*\*D46\*\*/.test(sectionOf(twoRefs.markdown)),
    () => [sectionOf(wordyTail.markdown), sectionOf(twoRefs.markdown)]);
  const fresh = report([task("t-module", "main", "- Stand change (row 2): schema: UsrPageSharedModule (new, UsrWork) — helpers shared by three page modules — no decision")]);
  check("stand changes (AC-2): a schema the run created needs no decision — it is listed as `no decision` and adds no reason",
    () => !fresh.reasons.some((r) => /existing schema/.test(r)) && /UsrPageSharedModule \(new, UsrWork\).*\| no decision \|/.test(sectionOf(fresh.markdown)),
    () => fresh.reasons);

  const plannedAddOn = { rows: [], objectWide: { rows: [{ kind: "related-page", pageKey: "main", entity: "UsrItem", deliverable: "Child page wiring — UsrItem", status: "✅ Done" }] } };
  const builtItem = { pages: { main: { schemaName: "UsrItem_FormPage" } } };
  const planned = report([task("t-wiring", "main", "- Stand change (row 2): add-on: RelatedPage UsrItem → UsrItem_FormPage — no decision")], plannedAddOn, builtItem);
  check("stand changes (AC-3): an add-on binding the page the plan built for it is the plan's row, not listed twice among the object-wide changes",
    () => /^## Object-wide changes \(1\)$/m.test(objectWideOf(planned.markdown)) && rowsOfKind(sectionOf(planned.markdown), "Add-on").length === 1
      && !planned.reasons.some((r) => /object-wide/.test(r)),
    () => objectWideOf(planned.markdown));
  const noBuilt = report([task("t-wiring", "main", "- Stand change (row 2): add-on: RelatedPage UsrItem → UsrItem_FormPage — no decision")], plannedAddOn);
  check("stand changes (AC-3): without the built pages a RelatedPage line naming a page cannot be matched to its plan row, so it is listed as an open object-wide change",
    () => /^## Object-wide changes \(2\)$/m.test(objectWideOf(noBuilt.markdown))
      && /RelatedPage UsrItem → UsrItem_FormPage.*\| ⚠ no answer of the user's cited \|/.test(objectWideOf(noBuilt.markdown)),
    () => objectWideOf(noBuilt.markdown));
  const laterApproval = report([task("t-a", "main", "- Stand change (row 1): add-on: RelatedPage UsrQuote → UsrQuote_FormPage — no decision"),
    task("t-b", "main", "- Stand change (row 2): add-on: RelatedPage UsrQuote → UsrQuote_FormPage — D19")]);
  check("stand changes (AC-3): one add-on recorded twice is approved when any of its lines cites the user's answer, whatever their order",
    () => /^## Object-wide changes \(1\)$/m.test(objectWideOf(laterApproval.markdown))
      && /RelatedPage UsrQuote → UsrQuote_FormPage.*\| \*\*D19\*\*/.test(objectWideOf(laterApproval.markdown))
      && !laterApproval.reasons.some((r) => /object-wide/.test(r)),
    () => objectWideOf(laterApproval.markdown));
  const rebound = report([task("t-wiring", "main", "- Stand change (row 2): add-on: RelatedPage UsrItem → UsrItem_FormPage — D19"),
    task("t-fix", "main", "- Stand change (row 1): add-on: RelatedPage UsrItem → UsrOther_FormPage — no decision")], plannedAddOn, builtItem);
  check("stand changes (AC-3): a second RelatedPage on a planned object, bound to another page with no answer of the user's, is its own open object-wide change",
    () => /^## Object-wide changes \(2\)$/m.test(objectWideOf(rebound.markdown))
      && /RelatedPage UsrItem → UsrOther_FormPage.*\| ⚠ no answer of the user's cited \|/.test(objectWideOf(rebound.markdown))
      && rebound.reasons.some((r) => r.startsWith("1 object-wide change without a recorded decision")),
    () => objectWideOf(rebound.markdown));
  const readRule = report([task("t-rules", "child:UsrItem", "- Stand change (row 4): add-on: entity rules UsrItem — two lookup filters — no decision")],
    { rows: [], objectWide: { rows: [], unplanned: [{ entity: "UsrItem", pageKey: "child:UsrItem", name: "BusinessRule_x1", approvedBy: null }] } });
  check("stand changes (AC-3): an entity-rules line on an object whose rules `--verify` read off the stand is not listed a second time",
    () => /^## Object-wide changes \(1\)$/m.test(objectWideOf(readRule.markdown)) && /BusinessRule_x1/.test(objectWideOf(readRule.markdown))
      && readRule.reasons.some((r) => r.startsWith("1 object-wide change without a recorded decision")),
    () => objectWideOf(readRule.markdown));
  const shapes = report([task("t-rules", "child:UsrQuote", ["- Stand change (row 4): add-on: entity business rules on UsrQuote — one filter — D19",
    "- Stand change (row 5): add-on: a lookup filter on the quote list — no decision"].join("\n"))]);
  check("stand changes (AC-3): the `entity business rules on <Entity>` form joins the object-wide changes, and an add-on line whose object cannot be read is listed there too, open",
    () => /^## Object-wide changes \(2\)$/m.test(objectWideOf(shapes.markdown))
      && /entity business rules on UsrQuote.*\| \*\*D19\*\*/.test(objectWideOf(shapes.markdown))
      && /a lookup filter on the quote list.*\| ⚠ no answer of the user's cited \|/.test(objectWideOf(shapes.markdown)),
    () => objectWideOf(shapes.markdown));
  const unapprovedAddOn = report([task("t-rules", "child:UsrItem", "- Stand change (row 4): add-on: entity rules UsrItem — two lookup filters — no decision")]);
  check("stand changes (AC-3): an add-on written with no answer of the user's is an open object-wide change, and a verdict reason",
    () => /entity rules UsrItem.*\| ⚠ no answer of the user's cited \|/.test(objectWideOf(unapprovedAddOn.markdown))
      && unapprovedAddOn.reasons.some((r) => r.startsWith("1 object-wide change without a recorded decision")),
    () => unapprovedAddOn.reasons);

  const odd = report([task("t-odd", "main", ["- Stand change (row 1): import: UsrPage — no decision",
    "- Stand change (row 1): feature: UsrSomething switched on — no decision"].join("\n"))]);
  check("stand changes: an import without its mode is flagged, and a line of an unknown kind is still listed",
    () => /\| UsrPage — ⚠ mode not recorded \|/.test(sectionOf(odd.markdown))
      && /\| Other — kind not recognised \| feature: UsrSomething switched on/.test(sectionOf(odd.markdown)),
    () => sectionOf(odd.markdown));

  fs.writeFileSync(path.join(base, "worklog.md"), ["Browser: page-smoke (remembered on this machine)",
    "Stand change: schema: UsrJsConstants (existing, UsrWork) — added OrderStatus.Signed — no decision",
    "Stand change: add-on: entity rules UsrQuote — one lookup filter — no decision"].join("\n"));
  const fromWorklog = report([]);
  check("stand changes (AC-2, AC-3): lines the orchestrator wrote in worklog.md block the verdict and join the object-wide changes as task lines do",
    () => fromWorklog.reasons.includes(blockingReason(1))
      && /UsrJsConstants \(existing, UsrWork\).*\| `worklog\.md` \| ⛔ no decision of the user's \|/.test(sectionOf(fromWorklog.markdown))
      && /entity rules UsrQuote.*\| ⚠ no answer of the user's cited \|/.test(objectWideOf(fromWorklog.markdown)),
    () => [fromWorklog.reasons, sectionOf(fromWorklog.markdown), objectWideOf(fromWorklog.markdown)]);

  fs.writeFileSync(path.join(base, "worklog.md"), "Browser: page-smoke (remembered on this machine)\n");
  const none = report([task("t-quiet", "main", "Browser checks: 1 — loads clean")]);
  check("stand changes: a run that recorded no change still has the section, and says the list holds only recorded lines",
    () => /^## Stand and configuration changes \(0\)$/m.test(none.markdown) && /A change made without its line is not listed here/.test(none.markdown)
      && /No task note and no `worklog\.md` line records a change\./.test(none.markdown.replaceAll("ˋ", "`")),
    () => sectionOf(none.markdown));
  fs.rmSync(path.join(base, "worklog.md"));
  const unread = report([]);
  check("stand changes: with no worklog.md the section says it was not read instead of claiming nothing changed",
    () => /was not read/.test(sectionOf(unread.markdown)) && /No task note records a change\./.test(sectionOf(unread.markdown)),
    () => sectionOf(unread.markdown));

  check("stand changes: a line is read with bold around its label, and its kind and text are split off",
    () => [...notesMarkers("- **Stand change (row 2):** compile: UsrWork — ok", STAND_CHANGE_MARKER)].map(([n, v]) => `${n}=${v.join()}`).join() === "2=compile: UsrWork — ok"
      && parseStandChange("Compile: UsrWork — ok").kind === "compile" && parseStandChange("nonsense").kind === "other"
      && readStandChanges([], "- **Stand change:** restart: stand").map((c) => c.kind).join() === "restart");

  const hostile = ["add-on: RelatedPage " + "`".repeat(20000) + " →" + " ".repeat(20000),
    "add-on: entity " + "rules ".repeat(5000) + "x", "schema:" + " ".repeat(30000) + ":" + "D1 — ".repeat(3000), "import: " + "(".repeat(30000)];
  const started = Date.now();
  const parsed = hostile.map((v) => { const c = parseStandChange(v); return [c.kind, addOnTarget(c)]; });
  const hostileImport = report([task("t-hostile", "main", `- Stand change (row 1): ${hostile[3]}`)]);
  check("stand changes: a long hostile line is parsed in linear time — a kind, an add-on target or none, never a hang",
    () => Date.now() - started < 5000 && parsed[0][0] === "add-on" && parsed[0][1] === null && parsed[1][1]?.entity === "rules" && parsed[2][0] === "schema"
      && /⚠ mode not recorded/.test(sectionOf(hostileImport.markdown)),
    () => ({ ms: Date.now() - started, parsed }));
  check("stand changes: an add-on line is read word by word — the object, the bound page, and the entity-rules forms",
    () => JSON.stringify(addOnTarget(parseStandChange("add-on: RelatedPage `UsrLimit` → UsrLimit_FormPage, default + add — D19")))
        === JSON.stringify({ kind: "related-page", entity: "UsrLimit", page: "UsrLimit_FormPage" })
      && addOnTarget(parseStandChange("add-on: RelatedPage UsrLimit — D19")).page === null
      && addOnTarget(parseStandChange("add-on: entity business rules on UsrItem — no decision")).entity === "UsrItem"
      && addOnTarget(parseStandChange("add-on: entity rule UsrItem")).entity === "UsrItem"
      && addOnTarget(parseStandChange("add-on: entity of some kind")) === null);

  const contract = [path.join(SKILL, "engine", "tasks.mjs"), path.join(SKILL, "references", "build-task-execution.md"),
    path.join(SKILL, "references", "orchestrate-build.md")].map((f) => fs.readFileSync(f, "utf8"));
  check("stand changes: the build-task contract, the build-task reference and the orchestrator reference state the `Stand change` line and its kinds",
    () => /Stand change \(row N\): <kind>: <what> — D<N>/.test(contract[0])
      && ["package", "compile", "restart", "import", "schema", "add-on"].every((k) => contract[0].includes(`\`${k}\``))
      && /Stand change \(row N\)/.test(contract[1]) && /`Stand change:/.test(contract[2]));
  fs.rmSync(base, { recursive: true, force: true });
}
