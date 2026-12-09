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
import { conventionsTaskLines } from "../../skills/classic-to-freedom-migration/engine/conventions.mjs";
import { setClioLintRunner } from "../../skills/classic-to-freedom-migration/engine/clio-lint.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(DIR, "..", "..", "skills", "classic-to-freedom-migration");

export const userAnswer = (id, title) => `## ${id} — ${title}\n- Kind: answer\n- Decided by: user\n- Asked: q\n- Quote: "yes"\n`;
const DECISIONS = [
  userAnswer("D19", "The limits list opens the new limit card"),
  userAnswer("D46", "Update cliogate and import the page parameters"),
  userAnswer("D50", "Grouped products view postponed to the user"),
  userAnswer("D31", "Compile the package for the numbering listener"),
  "## D60 — Add the missing ids to the shared constants module\n- Kind: answer\n- Decided by: orchestrator\n- Asked: q\n",
  `${userAnswer("D61", "Add the order statuses to the shared constants module")}- Approves: \`write:schema:UsrJsConstants@UsrWork:add:OrderStatus.Signed\`\n`,
  userAnswer("D62", "Do not edit the shared constants module UsrJsConstants").replace('"yes"', '"no, leave UsrJsConstants alone"'),
  `${userAnswer("D63", "Add the ids to the other constants module")}- Approves: \`write:schema:UsrOtherConstants@UsrWork:add:OrderStatus.Signed\`,`
    + " `write:section:UsrJsConstants@UsrWork:add:OrderStatus.Signed`\n",
  `${userAnswer("D64", "Add a status constant to UsrJsConstants")}- Approves: \`write:schema:UsrJsConstants\`\n`,
  `${userAnswer("D65", "Add a status constant to UsrJsConstants in Sales")}- Approves: \`write:schema:UsrJsConstants@Sales:add:OrderStatus.Signed\`\n`,
].join("\n");

const WORKLOG = [
  "Browser: page-smoke (remembered on this machine)",
  "Stand change: restart: stand, after the numbering listener compiled — D31",
].join("\n");
export const task = (id, pageKey, notes) => ({ id, file: `${id}.md`, group: id, pageKey, status: "done", origin: "engine",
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
export const sectionAt = (md, heading) => {
  const at = md.indexOf(`## ${heading}`);
  if (at < 0) return "";
  const end = md.indexOf("\n## ", at + 3);
  return md.slice(at, end < 0 ? undefined : end);
};
export const sectionOf = (md) => sectionAt(md, "Stand and configuration changes");
const objectWideOf = (md) => sectionAt(md, "Object-wide changes");
export const rowsOfKind = (section, kind) => section.split("\n").filter((l) => new RegExp(String.raw`^\| \d+ \| ${kind} \|`).test(l));
// The blocking verdict reason for `n` writes to something the run did not create.
export const blockingReason = (n) => `${n} write${n === 1 ? "" : "s"} to an existing schema, section record or binding the run did not create, without the user's recorded decision`
  + " — see Stand and configuration changes";

export function runStandChangesChecks({ check, tmp, RUN }) {
  const base = tmp("stand-changes");
  const dir = path.join(base, "build-tasks");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(base, "decisions.md"), DECISIONS);
  fs.writeFileSync(path.join(base, "worklog.md"), WORKLOG);
  const report = (tasks, verifyRes = null, built = null) => renderFinalReport({ result: RUN, verifyRes: verifyRes ?? { rows: [] },
    set: { planVersion: RUN.planVersion, tasks }, dir, built: built ?? {}, repair: null });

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
      && /\*\*4 writes to an existing schema, section record or binding the run did not create, without the user's recorded decision\*\*/.test(section),
    () => rerun.reasons);
  check("stand changes (AC-3): the RelatedPage add-on the corrective task wrote is an object-wide change, approved by the user's answer it cites",
    () => /RelatedPage UsrLimit → UsrLimit_FormPage.*\| written by a task, not in the plan \| \*\*D19\*\* — The limits list opens/.test(objectWideOf(rerun.markdown)),
    () => objectWideOf(rerun.markdown));

  const decided = report([task("t-shared", "child:UsrItem",
    "- Stand change (row 3): schema: UsrJsConstants (existing, UsrWork) — added OrderStatus.Signed — D61")]);
  check("stand changes (AC-2): a write to an existing schema that cites the user's answer approving that write (`Approves: write:schema:<Name>`) is listed with it and adds no reason",
    () => !decided.reasons.some((r) => /existing schema/.test(r)) && /UsrJsConstants .*\| \*\*D61\*\* — Add the order statuses/.test(sectionOf(decided.markdown)),
    () => decided.reasons);
  // A user's answer stands for a write only when it approves that write: the target and the operation it names.
  const notApproving = (ref) => report([task("t-shared", "child:UsrItem",
    `- Stand change (row 3): schema: UsrJsConstants (existing, UsrWork) — added OrderStatus.Signed — ${ref}`)]);
  const unrelated = notApproving("D46"), refused = notApproving("D62"), otherTarget = notApproving("D63");
  check("stand changes (AC-2): the user's answer about something else (a cliogate update) does not approve a write to an existing schema — the verdict stays ⛔ and the row says no answer approves it",
    () => unrelated.verdictColour === "red" && unrelated.reasons.includes(blockingReason(1))
      && /\*\*D46\*\* — Update cliogate.*<br>⛔ no answer of the user's approves `write:schema:UsrJsConstants@UsrWork:add:OrderStatus.Signed` \|$/m.test(sectionOf(unrelated.markdown)),
    () => sectionOf(unrelated.markdown));
  check("stand changes (AC-2): the user's refusal to edit the module does not approve the write to it — the verdict stays ⛔",
    () => refused.verdictColour === "red" && refused.reasons.includes(blockingReason(1))
      && /\*\*D62\*\* — Do not edit the shared constants module.*⛔ no answer of the user's approves/.test(sectionOf(refused.markdown)),
    () => [refused.reasons, sectionOf(refused.markdown)]);
  check("stand changes (AC-2): an answer approving another target, or another operation on the same name, does not approve this write",
    () => otherTarget.verdictColour === "red" && otherTarget.reasons.includes(blockingReason(1)),
    () => otherTarget.reasons);
  // The approval binds the package, the schema and the operation: the same name in another package, or another
  // operation on the approved schema, is a write nobody approved.
  const writeCiting = (line) => report([task("t-shared", "child:UsrItem", `- Stand change (row 3): schema: ${line}`)]);
  const salesAdd = writeCiting("UsrJsConstants (existing, Sales) — added OrderStatus.Signed — D65");
  const siblingReplace = writeCiting("UsrJsConstants (existing, Billing) — replaced formatDate — D65");
  const secondOperation = writeCiting("UsrJsConstants (existing, Sales) — replaced formatDate — D65");
  const nameOnly = writeCiting("UsrJsConstants (existing, Billing) — replaced formatDate — D64");
  check("stand changes (AC-2): an answer approving an add to UsrJsConstants in Sales (`write:schema:UsrJsConstants@Sales:add:OrderStatus.Signed`) approves that add",
    () => !salesAdd.reasons.some((r) => /existing schema/.test(r)) && /\*\*D65\*\* — Add a status constant/.test(sectionOf(salesAdd.markdown)),
    () => [salesAdd.reasons, sectionOf(salesAdd.markdown)]);
  check("stand changes (AC-2): that answer does not approve replacing a function in the same-named schema of another package — the verdict stays ⛔ and the row names the write it needs",
    () => siblingReplace.verdictColour === "red" && siblingReplace.reasons.includes(blockingReason(1))
      && /⛔ no answer of the user's approves `write:schema:UsrJsConstants@Billing:replace:formatDate` \|$/m.test(sectionOf(siblingReplace.markdown)),
    () => [siblingReplace.reasons, sectionOf(siblingReplace.markdown)]);
  check("stand changes (AC-2): nor a second operation (a replace) on the approved schema in the approved package",
    () => secondOperation.verdictColour === "red" && secondOperation.reasons.includes(blockingReason(1)),
    () => secondOperation.reasons);
  check("stand changes (AC-2): an answer naming the schema alone (`write:schema:UsrJsConstants`, no package, no operation) approves no write",
    () => nameOnly.verdictColour === "red" && nameOnly.reasons.includes(blockingReason(1)),
    () => nameOnly.reasons);
  const unknownOperation = writeCiting("UsrJsConstants (existing, Sales) — tidied the module — D65");
  check("stand changes (AC-2): a write whose description opens with no recognised operation cannot be approved — the row says to name it",
    () => unknownOperation.reasons.includes(blockingReason(1))
      && /⛔ the change does not open with its operation \(add, change, replace or remove\)/.test(sectionOf(unknownOperation.markdown)),
    () => sectionOf(unknownOperation.markdown));
  // The approval binds the member too: an answer approving one addition approves no other addition to the module.
  const unrelatedMember = writeCiting("UsrJsConstants (existing, Sales) — added FeatureFlags.NewCheckout — D65");
  const approvedAndNot = writeCiting("UsrJsConstants (existing, Sales) — added OrderStatus.Signed, FeatureFlags.NewCheckout — D65");
  const noMember = writeCiting("UsrJsConstants (existing, Sales) — added the missing ids — D65");
  check("stand changes (AC-2): an answer approving the addition of OrderStatus.Signed does not approve adding an unrelated feature flag to the same module — the row names the write it needs",
    () => unrelatedMember.verdictColour === "red" && unrelatedMember.reasons.includes(blockingReason(1))
      && /⛔ no answer of the user's approves `write:schema:UsrJsConstants@Sales:add:FeatureFlags\.NewCheckout` \|$/m.test(sectionOf(unrelatedMember.markdown)),
    () => [unrelatedMember.reasons, sectionOf(unrelatedMember.markdown)]);
  check("stand changes (AC-2): a line adding two members, one approved and one not, stays ⛔ and names only the unapproved one",
    () => approvedAndNot.verdictColour === "red" && approvedAndNot.reasons.includes(blockingReason(1))
      && /approves `write:schema:UsrJsConstants@Sales:add:FeatureFlags\.NewCheckout` \|$/m.test(sectionOf(approvedAndNot.markdown))
      && !/approves `[^`]*OrderStatus\.Signed`/.test(sectionOf(approvedAndNot.markdown)),
    () => sectionOf(approvedAndNot.markdown));
  check("stand changes (AC-2): a write that does not list the members it changes cannot be approved — the row says to list them",
    () => noMember.reasons.includes(blockingReason(1)) && /⛔ the change does not list the members it writes/.test(sectionOf(noMember.markdown)),
    () => sectionOf(noMember.markdown));
  // The member list is read as a list: every identifier counts, lowercase ones too, a list with anything else in it is
  // malformed, and a member is matched case-sensitively, as JavaScript names are.
  const lowercaseMember = writeCiting("UsrJsConstants (existing, Sales) — added OrderStatus.Signed and enabled — D65");
  const otherCase = writeCiting("UsrJsConstants (existing, Sales) — added orderStatus.signed — D65");
  const malformed = writeCiting("UsrJsConstants (existing, Sales) — added OrderStatus.Signed plus the flag — D65");
  check("stand changes (AC-2): a lowercase member beside an approved one (`added OrderStatus.Signed and enabled`) is a member of its own — the write stays ⛔ and the row names `…:add:enabled`",
    () => lowercaseMember.verdictColour === "red" && lowercaseMember.reasons.includes(blockingReason(1))
      && /approves `write:schema:UsrJsConstants@Sales:add:enabled` \|$/m.test(sectionOf(lowercaseMember.markdown)),
    () => sectionOf(lowercaseMember.markdown));
  check("stand changes (AC-2): a member is matched case-sensitively — `orderStatus.signed` is not the approved `OrderStatus.Signed`",
    () => otherCase.verdictColour === "red" && /approves `write:schema:UsrJsConstants@Sales:add:orderStatus\.signed` \|$/m.test(sectionOf(otherCase.markdown)),
    () => sectionOf(otherCase.markdown));
  check("stand changes (AC-2): a member list with words that are not one identifier each is malformed and cannot be approved",
    () => malformed.verdictColour === "red" && /⛔ the change does not list the members it writes/.test(sectionOf(malformed.markdown)),
    () => sectionOf(malformed.markdown));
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
    "- Stand change (row 3): schema: UsrJsConstants (existing, UsrWork) — added OrderStatus.Signed — D19, D61")]);
  check("stand changes (AC-2): a tail with words beside its D<N> is description, not a decision slot; a tail of references only is one",
    () => wordyTail.reasons.includes(blockingReason(1)) && /D46 page parameters \| .* \| ⛔ no decision of the user's \|$/m.test(sectionOf(wordyTail.markdown))
      && !twoRefs.reasons.some((r) => /existing schema/.test(r)) && /\*\*D19\*\*.*<br>\*\*D61\*\*/.test(sectionOf(twoRefs.markdown)),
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
  // A retest's shape: the scaffolding task creates the form page and a later task its page module, both `(new …)`;
  // every later builder finds them on the stand and marks its saves `(existing, …)`. Beside them, one real write to a
  // shared constants module the run did not create: only that one blocks.
  const ownPages = report([
    task("t-scaffold", "main", "- Stand change (row 1): schema: UsrVendorV3_FormPage (new, UsrVendorV3) — page scaffolded — no decision"),
    task("t-module", "main", "- Stand change (row 2): schema: UsrVendorV3_FormPageModule (new, UsrVendorV3) — page handlers module — no decision"),
    ...[3, 4, 5, 6, 7].map((n) => task(`t-body-${n}`, "main",
      `- Stand change (row ${n}): schema: UsrVendorV3_FormPage (existing, UsrVendorV3) — replaced body — no decision`)),
    task("t-handlers", "main", "- Stand change (row 8): schema: UsrVendorV3_FormPageModule (existing, UsrVendorV3) — added onSave — no decision"),
    task("t-shared", "child:UsrItem", "- Stand change (row 9): schema: UsrJsConstants (existing, UsrWork) — added OrderStatus.Signed — no decision"),
  ]);
  check("stand changes (AC-2, AC-6): five body saves of the run's form page and a write to its page module, marked `existing` after their `(new …)` lines, owe no decision — only the shared module's write blocks",
    () => ownPages.reasons.includes(blockingReason(1))
      && rowsOfKind(sectionOf(ownPages.markdown), "Schema outside the plan's pages")
        .filter((l) => l.includes("UsrJsConstants (existing, UsrWork)") && l.endsWith("| ⛔ no decision of the user's |")).length === 1,
    () => [ownPages.reasons, sectionOf(ownPages.markdown)]);

  // Page business rules recorded as add-ons, as a builder writes them: on the page only, never object-wide.
  const PAGE_RULE_LINES = [
    "- Stand change (row 4): add-on: page business rules UsrVendorV3_FormPage — require Email when Status is Active — no decision",
    "- Stand change (row 5): add-on: page rule on usrvendorv3_formpage — hide Notes for new records — no decision",
    "- Stand change (row 6): add-on: RelatedPage UsrVendor → UsrVendorV3_FormPage — no decision",
  ];
  const pageOnlyRows = (r) => rowsOfKind(sectionOf(r.markdown), "Add-on").filter((l) => l.includes("on this page only, not object-wide"));
  const createdPage = report([task("t-scaffold", "main", "- Stand change (row 1): schema: UsrVendorV3_FormPage (new, UsrVendorV3) — page scaffolded — no decision"),
    task("t-rules", "main", PAGE_RULE_LINES.join("\n"))]);
  const createdWide = objectWideOf(createdPage.markdown);
  check("stand changes (AC-3): page business rules on a page a `(new …)` line of the run created are listed as page-only, not among the object-wide changes",
    () => /^## Object-wide changes \(1\)$/m.test(createdWide) && /RelatedPage UsrVendor → UsrVendorV3_FormPage/.test(createdWide)
      && !/business rules|page rule/.test(createdWide) && pageOnlyRows(createdPage).length === 2
      && createdPage.reasons.some((r) => r.startsWith("1 object-wide change without a recorded decision")),
    () => [createdWide, createdPage.reasons]);
  const builtPage = report([task("t-rules", "main", PAGE_RULE_LINES.slice(0, 2).join("\n"))], null,
    { pages: { main: { schemaName: "UsrVendorV3_FormPage", packageName: "UsrVendorV3" } } });
  check("stand changes (AC-3): page business rules on a page the plan built are page-only and add no reason",
    () => !objectWideOf(builtPage.markdown) && pageOnlyRows(builtPage).length === 2
      && !builtPage.reasons.some((r) => /object-wide/.test(r)),
    () => [sectionOf(builtPage.markdown), builtPage.reasons]);
  const createdLater = report([task("t-rules", "main", PAGE_RULE_LINES[0]),
    task("t-scaffold", "main", "- Stand change (row 1): schema: UsrVendorV3_FormPage (new, UsrVendorV3) — page scaffolded — no decision")]);
  check("stand changes (AC-2, AC-3): page business rules written before a later task's `(new …)` line for that page are not the run's own — an open object-wide change",
    () => /^## Object-wide changes \(1\)$/m.test(objectWideOf(createdLater.markdown)) && pageOnlyRows(createdLater).length === 0
      && createdLater.reasons.some((r) => r.startsWith("1 object-wide change without a recorded decision")),
    () => [objectWideOf(createdLater.markdown), createdLater.reasons]);
  const foreignPage = report([task("t-rules", "main", [
    "- Stand change (row 4): add-on: page business rules UsrCustomerOwn_FormPage — require Email — no decision",
    "- Stand change (row 5): add-on: page rules on all pages of UsrItem — no decision",
    "- Stand change (row 6): add-on: page rules — no decision",
  ].join("\n"))], null, { pages: { main: { schemaName: "UsrVendorV3_FormPage", packageName: "UsrVendorV3" } } });
  const foreignWide = objectWideOf(foreignPage.markdown);
  check("stand changes (AC-2, AC-3): page business rules on a page the run did not build or create, or naming no page, are open object-wide changes that need the user's decision",
    () => /^## Object-wide changes \(3\)$/m.test(foreignWide)
      && ["UsrCustomerOwn_FormPage", "all pages of UsrItem", String.raw`page rules \(`].every((s) => new RegExp(String.raw`${s}.*\| ⚠ no answer of the user's cited \|`).test(foreignWide))
      && pageOnlyRows(foreignPage).length === 0
      && /UsrCustomerOwn_FormPage — require Email — on a page this run did not build or create/.test(sectionOf(foreignPage.markdown))
      && foreignPage.reasons.some((r) => r.startsWith("3 object-wide changes without a recorded decision")),
    () => [foreignWide, foreignPage.reasons]);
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
      && addOnTarget(parseStandChange("add-on: entity of some kind")) === null
      && JSON.stringify(addOnTarget(parseStandChange("add-on: page business rules of `UsrVendorV3_FormPage` — 6 rules")))
        === JSON.stringify({ kind: "page-rules", page: "UsrVendorV3_FormPage" })
      && addOnTarget(parseStandChange("add-on: entity rules of UsrItem")).entity === "UsrItem"
      && addOnTarget(parseStandChange("add-on: page settings UsrVendorV3_FormPage")) === null
      && addOnTarget(parseStandChange("add-on: page business rules — no decision")) === null);

  // The second half of the rerun: the section record re-pointed with two bindings, the four constants-module writes, the
  // read-only bindings of the built page and a process step the user declined to re-point.
  const SECTION_LINES = [
    "- Stand change (row 1): section: SysModule bf1c161f (existing, UsrWorkSubscription) — UsrSubscription_ListPage / UsrSubscription_FormPage → UsrSubscriptionListPage / UsrSubscriptionFormPage — no decision",
    "- Stand change (row 2): binding: SysModule_Subscription_New (new, UsrWork) — SysModule bf1c161f — no decision",
    "- Stand change (row 3): binding: SysModuleEntity_Subscription_New (new, UsrWork) — SysModuleEntity 7a42bf0d, also bound by UsrWorkSubscription — no decision",
  ].join("\n");
  const processInfo = { pageName: "UsrDeliveryReportPage", parameters: ["AccountReport", "RequestReport", "OrderReport"],
    buttons: [{ classic: "SaveButton", freedom: "SaveButton", behaviour: "complete-save", tag: null },
      { classic: "CancelButton", freedom: "UsrCancelButton", behaviour: "complete-no-save", tag: "Cancel" },
      { classic: "CloseButton", freedom: "CloseButton", behaviour: "close-open", tag: "ClosePage" }],
    stepsResolved: true, steps: [
      { process: "UsrDeliveryReportProcess", element: "DeliveryReportPage", caption: "Delivery report", consent: "declined", resultBranches: false, activeVersion: null, parameters: [] },
      { process: "UsrOrderProcess", element: "ReportPage", caption: null, consent: "approved", resultBranches: false, activeVersion: "4",
        parameters: [{ page: "OrderReport", process: "Order" }, { page: "AccountReport", process: "Account" }] },
      { process: "UsrBranchProcess", element: "ReportPage", caption: null, consent: "approved", resultBranches: true, activeVersion: "2", parameters: [] },
      { process: "UsrDoneProcess", element: "ReportPage", caption: null, consent: "approved", resultBranches: false, activeVersion: "1", parameters: [] }] };
  const verifyRows = [
    { n: 1, pageKey: "main", deliverable: "[process step] `UsrOrderProcess` / `ReportPage` — re-point the Pre-configured page element to the Freedom page", outcome: "unverified", kind: "machine", status: "⚠ verify" },
    { n: 2, pageKey: "main", deliverable: "[process step] `UsrDoneProcess` / `ReportPage` — re-point the Pre-configured page element to the Freedom page", outcome: "ok", kind: "machine", status: "✅ Done" }];
  // The read-only bindings are clio's page-lint findings on the page's body: two bindings, and none for a fixed
  // `readonly: true`, which a Designer edit cannot overwrite.
  const readonlyFinding = (element, binding, line) => ({ file: "page.js", rule: "designer-readonly-binding", severity: "warning",
    section: "viewConfigDiff", line, column: 1, message: `\`${element}\` is read-only through a binding.`, data: { element, binding } });
  const builtPages = { pages: { main: { schemaName: "UsrDeliveryReportFormPage", body: "report-page-body" } } };
  const previousRunner = setClioLintRunner(() => ({ status: "ok", report: { skipped: [], findings: [
    readonlyFinding("AccountReport", "$IsLocked", 4), readonlyFinding("OrderReport", "$CanEdit | crt.InvertBooleanValue", 7)] } }));
  const golden = renderFinalReport({ result: { ...RUN, processPage: processInfo }, verifyRes: { rows: verifyRows },
    set: { planVersion: RUN.planVersion, tasks: [task("t-section", "section", SECTION_LINES), ...RERUN_TASKS.slice(1, 5)] }, dir, built: builtPages, repair: null });
  setClioLintRunner(previousRunner);
  const goldenStand = sectionOf(golden.markdown);
  check("stand changes (AC-5, golden): the section record re-point and its two bindings are listed with their package, beside the four constants-module writes",
    () => rowsOfKind(goldenStand, "Section registration").length === 1
      && /SysModule bf1c161f \(existing, UsrWorkSubscription\).*\| ⛔ no decision of the user's \|/.test(goldenStand)
      && rowsOfKind(goldenStand, "Data binding").length === 2
      && /SysModule_Subscription_New \(new, UsrWork\).*\| no decision \|/.test(goldenStand)
      && rowsOfKind(goldenStand, "Schema outside the plan's pages").filter((l) => l.includes("UsrJsConstants (existing, UsrWork)")).length === 4
      && golden.reasons.includes(blockingReason(5)),
    () => goldenStand);
  const noPackage = report([task("t-b", "main", "- Stand change (row 1): binding: UsrBinding (new) — 2 rows — no decision")]);
  check("stand changes (AC-5): a section row or binding whose line names no package is flagged",
    () => /UsrBinding \(new\) — 2 rows — ⚠ package not recorded \|/.test(sectionOf(noPackage.markdown)),
    () => sectionOf(noPackage.markdown));
  const designer = sectionAt(golden.markdown, "Manual checks after a Designer edit");
  check("stand changes (AC-7, golden): every Designer-fragile read-only binding clio finds on a built page is listed in the manual checks, and a fixed `readonly: true` is not",
    () => /^## Manual checks after a Designer edit \(2\)$/m.test(designer)
      && /`UsrDeliveryReportFormPage`: `AccountReport` read-only while `\$IsLocked`; `OrderReport` read-only while `\$CanEdit \| crt\.InvertBooleanValue`/.test(designer)
      && !/RequestReport/.test(designer),
    () => designer);
  const repoint = sectionAt(golden.markdown, "Process steps to re-point by hand");
  check("stand changes (AC-8, golden): a declined process-step re-point gets a complete recipe — process, active version, step, new page, parameter mapping, completing buttons",
    () => /^## Process steps to re-point by hand \(3\)$/m.test(repoint)
      && /### `UsrDeliveryReportProcess` \/ `DeliveryReportPage` \(Delivery report\) — the user declined the re-point/.test(repoint)
      && /from its ACTIVE version \(read it with `describe-business-process`\)/.test(repoint)
      && /replace the Classic page with `UsrDeliveryReportFormPage`/.test(repoint)
      && /⚠ the mapping was not recorded.*\n.*page parameter `AccountReport` ← \?/.test(repoint)
      && /`SaveButton` completes the step, validate true/.test(repoint) && /`UsrCancelButton` completes the step, validate false/.test(repoint)
      && !/`CloseButton` completes/.test(repoint),
    () => repoint);
  check("stand changes (AC-8): a step whose re-point did not verify gets its recorded version and mapping; a branching step maps each Classic tag; a verified step gets no recipe",
    () => /### `UsrOrderProcess` \/ `ReportPage` — the re-point did not verify on the stand/.test(repoint)
      && /from its active version \(4\)/.test(repoint) && /page parameter `OrderReport` ← process parameter `Order`/.test(repoint)
      && /### `UsrBranchProcess` \/ `ReportPage` — the process branches on this step's result/.test(repoint)
      && /Classic tag `Cancel` → Freedom button `UsrCancelButton`/.test(repoint)
      && !/UsrDoneProcess/.test(repoint),
    () => repoint);
  const quietProcess = renderFinalReport({ result: { ...RUN, processPage: { ...processInfo, steps: [processInfo.steps[3]] } },
    verifyRes: { rows: verifyRows }, set: { planVersion: RUN.planVersion, tasks: [] }, dir, built: {}, repair: null });
  check("stand changes (AC-7, AC-8): with every step re-pointed and no read-only binding, neither section is written",
    () => !/Process steps to re-point by hand/.test(quietProcess.markdown) && !/Manual checks after a Designer edit/.test(quietProcess.markdown));
  check("stand changes (AC-6): the build rule for an id the constants module lacks — ask, or add it to the run's own module — reaches every build task",
    () => /An id the module does not hold is NOT added to it.*Ask \(`Decision needed`\), or add the id to a module this run created/
      .test(conventionsTaskLines({ requestPrefix: "ab", validatorPrefix: "ab", converterPrefix: "ab", helperModules: [], constantsModules: ["AbConstants"] }, String).join("\n")));

  const contract = [path.join(SKILL, "engine", "tasks.mjs"), path.join(SKILL, "references", "build-task-execution.md"),
    path.join(SKILL, "references", "orchestrate-build.md")].map((f) => fs.readFileSync(f, "utf8"));
  check("stand changes: the build-task contract, the build-task reference and the orchestrator reference state the `Stand change` line and its kinds",
    () => /Stand change \(row N\): <kind>: <what> — D<N>/.test(contract[0])
      && ["package", "compile", "restart", "import", "schema", "section", "binding", "add-on"].every((k) => contract[0].includes(`\`${k}\``))
      && /Stand change \(row N\)/.test(contract[1]) && /`Stand change:/.test(contract[2]));
  fs.rmSync(base, { recursive: true, force: true });
}
