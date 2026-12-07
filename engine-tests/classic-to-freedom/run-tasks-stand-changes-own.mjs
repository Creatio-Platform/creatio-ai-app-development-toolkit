// THE RUN'S OWN SCHEMAS. A later task's `Stand change` line says `existing` for a schema the run itself created in an
// earlier task — the schema did exist when that task started. Such a write is the run's own work and needs no
// `Approves:` line: the result names where the schema was created and the verdict does not hold it. A schema is the
// run's own when a `(new, <package>)` line of the same kind, name and package stands in the same task or an earlier one
// (or in `worklog.md`), or when it is one of the plan's own pages as the built pages record it (name + package). A write
// to anything else keeps the rule: without the user's answer approving it, the verdict reads ⛔.
// The fixture follows a retest's shape: scaffolding made the app and its form page, the first page-build task created
// the page's own module, and a later task wrote both again with `existing`.
// Imported and run by `run-tasks.mjs`, which hands it its `check`, `tmp` and the gate-clean `RUN`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderFinalReport } from "../../skills/classic-to-freedom-migration/engine/report.mjs";

const SKILL = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "skills", "classic-to-freedom-migration");

const PKG = "UsrOrdersApp";
const userAnswer = (id, title) => `## ${id} — ${title}\n- Kind: answer\n- Decided by: user\n- Asked: q\n- Quote: "yes"\n`;
const DECISIONS = [
  userAnswer("D24", "Build the order pages in the new app"),
  "## D70 — Add the missing ids to the shared constants module\n- Kind: answer\n- Decided by: orchestrator\n- Asked: q\n"
    + "- Approves: `write:schema:UsrSharedConstants@UsrBase:add:OrderStatus.Signed`\n",
].join("\n");
const task = (id, notes) => ({ id, file: `${id}.md`, group: id, pageKey: "main", status: "done", origin: "engine",
  dispatched: "yes", agentNonce: `tok-${id}`, notes: notes.join("\n"), rows: [] });
const line = (row, text) => `- Stand change (row ${row}): ${text}`;
const MODULE_NEW = line(6, `schema: UsrOrders_FormPageModule (new, ${PKG}) — the page's own logic module — D24`);
const MODULE_WRITE = line(5, `schema: UsrOrders_FormPageModule (existing, ${PKG}) — added refreshStages, exportOrders — D24`);
const PAGE_WRITE = line(14, `schema: UsrOrders_FormPage (existing, ${PKG}) — page body, layout and related lists — D24`);
const CUSTOMER_WRITE = line(3, "schema: UsrSharedConstants (existing, UsrBase) — added OrderStatus.Signed — no decision");
const BUILT = { pages: { main: { schemaName: "UsrOrders_FormPage", packageName: PKG }, list: false } };

const sectionOf = (md) => {
  const at = md.indexOf("## Stand and configuration changes");
  if (at < 0) return "";
  const end = md.indexOf("\n## ", at + 3);
  return md.slice(at, end < 0 ? undefined : end);
};
const rowOf = (md, text) => sectionOf(md).split("\n").find((l) => /^\| \d+ \|/.test(l) && l.includes(text)) || "";
const ownCell = (where) => `the run's own — created in ${where}; no decision needed`;

export function runStandChangesOwnChecks({ check, tmp, RUN }) {
  const base = tmp("stand-changes-own");
  const dir = path.join(base, "build-tasks");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(base, "decisions.md"), DECISIONS);
  const writeWorklog = (lines) => fs.writeFileSync(path.join(base, "worklog.md"), ["Browser: page-smoke", ...lines].join("\n"));
  const report = (tasks, built = {}) => renderFinalReport({ result: RUN, verifyRes: { rows: [] },
    set: { planVersion: RUN.planVersion, tasks }, dir, built, repair: null });
  const blocking = (r) => r.reasons.filter((x) => /existing schema, section record or binding/.test(x));
  const blockingReason = (n) => `${n} write${n === 1 ? "" : "s"} to an existing schema, section record or binding the run did not create, without the user's recorded decision`
    + " — see Stand and configuration changes";
  writeWorklog([]);

  // AC-1 / AC-6: created in task A, written in task B.
  const own = report([task("t-scaffold", []), task("t-fields", [MODULE_NEW]), task("t-actions", [MODULE_WRITE])]);
  check("own schemas (AC-1, AC-6): a module task A created `(new, <pkg>)` and task B wrote as `existing` is the run's own — no ⛔, no blocking reason",
    () => !blocking(own).length && !/⛔/.test(rowOf(own.markdown, "UsrOrders_FormPageModule (existing"))
      && rowOf(own.markdown, "UsrOrders_FormPageModule (existing").includes(ownCell("[t-fields](t-fields.md), row 6")),
    () => sectionOf(own.markdown));
  check("own schemas (AC-5): the result counts the write as the run's own and writes no ⛔ headline",
    () => /1 write to a schema, section record or binding this run created — the run's own work, no decision needed\./.test(sectionOf(own.markdown))
      && !/without the user's recorded decision\*\*/.test(sectionOf(own.markdown)),
    () => sectionOf(own.markdown));
  const sameTask = report([task("t-fields", [MODULE_NEW, line(9, `schema: UsrOrders_FormPageModule (existing, ${PKG}) — added loadStages — no decision`)])]);
  check("own schemas (AC-1): a `(new)` line earlier in the same task makes that task's own `existing` write the run's own",
    () => !blocking(sameTask).length && rowOf(sameTask.markdown, "(existing").includes(ownCell("[t-fields](t-fields.md), row 6")),
    () => sectionOf(sameTask.markdown));

  // AC-2 / AC-6: no match keeps the ⛔ rule.
  const customer = report([task("t-fields", [MODULE_NEW]), task("t-actions", [MODULE_WRITE, CUSTOMER_WRITE])]);
  check("own schemas (AC-2, AC-6): a write to a schema that existed before the run is still a customer write — ⛔, and only it is counted",
    () => customer.verdictColour === "red" && blocking(customer).length === 1 && customer.reasons.includes(blockingReason(1))
      && rowOf(customer.markdown, "UsrSharedConstants").endsWith("| ⛔ no decision of the user's |")
      && /\*\*1 write to an existing schema, section record or binding the run did not create, without the user's recorded decision\*\*/.test(sectionOf(customer.markdown))
      && rowOf(customer.markdown, "UsrOrders_FormPageModule (existing").includes(ownCell("[t-fields](t-fields.md), row 6")),
    () => sectionOf(customer.markdown));
  const later = report([task("t-actions", [MODULE_WRITE]), task("t-fields", [MODULE_NEW])]);
  check("own schemas (AC-2): a `(new)` line in a LATER task does not clear an earlier `existing` write",
    () => later.reasons.includes(blockingReason(1)) && /⛔ no/.test(rowOf(later.markdown, "(existing")),
    () => sectionOf(later.markdown));
  const otherPackage = report([task("t-fields", [MODULE_NEW]),
    task("t-actions", [line(5, "schema: UsrOrders_FormPageModule (existing, UsrBase) — added refreshStages — no decision")])]);
  check("own schemas (AC-2): the same name in another package is not the run's own — a replacing schema of the customer's is still ⛔",
    () => otherPackage.reasons.includes(blockingReason(1)),
    () => sectionOf(otherPackage.markdown));
  const otherKind = report([task("t-fields", [line(2, `binding: UsrOrdersData (new, ${PKG}) — 3 rows — D24`)]),
    task("t-actions", [line(4, `schema: UsrOrdersData (existing, ${PKG}) — added rowCount — no decision`)])]);
  check("own schemas (AC-2): a `(new)` line of another kind (a binding) does not make a schema of that name the run's own",
    () => otherKind.reasons.includes(blockingReason(1)),
    () => sectionOf(otherKind.markdown));
  const noPackage = report([task("t-fields", [MODULE_NEW]),
    task("t-actions", [line(5, "schema: UsrOrders_FormPageModule (existing) — added refreshStages — no decision")])]);
  check("own schemas (AC-2): a write that records no package cannot be matched to a created schema — still ⛔",
    () => noPackage.reasons.includes(blockingReason(1)),
    () => sectionOf(noPackage.markdown));

  // AC-3: the plan's own pages, also a page deleted and re-created on a template.
  const page = report([task("t-scaffold", []), task("t-fields", [PAGE_WRITE])], BUILT);
  check("own schemas (AC-3): a write to one of the plan's own pages, in the package the built page lives in, is the run's own",
    () => !blocking(page).length && rowOf(page.markdown, "UsrOrders_FormPage (existing").includes(ownCell("a page the plan builds")),
    () => sectionOf(page.markdown));
  const pageElsewhere = report([task("t-fields", [line(14, "schema: UsrOrders_FormPage (existing, UsrBase) — page body — no decision")])], BUILT);
  check("own schemas (AC-3): the plan page's name in another package is not the plan's page — still ⛔",
    () => pageElsewhere.reasons.includes(blockingReason(1)),
    () => sectionOf(pageElsewhere.markdown));
  const recreated = report([
    task("t-scaffold", [line(2, `schema: UsrOrders_FormPage (new, ${PKG}) — deleted the generated page and re-created it on the template — D24`)]),
    task("t-fields", [PAGE_WRITE])]);
  check("own schemas (AC-3): a page the run deleted and re-created on a template, recorded `(new)`, stays the run's own for a later write",
    () => !blocking(recreated).length && rowOf(recreated.markdown, "UsrOrders_FormPage (existing").includes(ownCell("[t-scaffold](t-scaffold.md), row 2")),
    () => sectionOf(recreated.markdown));

  // worklog.md lines have no task position: a `(new)` there counts for every task, and an `existing` there matches any task.
  writeWorklog([`Stand change: schema: UsrOrders_FormPageModule (new, ${PKG}) — the page's own module — D24`]);
  const worklogNew = report([task("t-actions", [MODULE_WRITE])]);
  writeWorklog([`Stand change: schema: UsrOrders_FormPageModule (existing, ${PKG}) — added refreshStages — no decision`]);
  const worklogWrite = report([task("t-fields", [MODULE_NEW])]);
  writeWorklog([]);
  check("own schemas (AC-1): a `(new)` line in worklog.md makes a task's later write the run's own, and a worklog.md write matches a task's `(new)` line",
    () => !blocking(worklogNew).length && rowOf(worklogNew.markdown, "(existing").includes(ownCell("`worklog.md`"))
      && !blocking(worklogWrite).length && rowOf(worklogWrite.markdown, "(existing").includes(ownCell("[t-fields](t-fields.md), row 6")),
    () => [sectionOf(worklogNew.markdown), sectionOf(worklogWrite.markdown)]);

  // AC-4: a stand-in answer still approves no customer write, even beside own writes.
  const standIn = report([task("t-fields", [MODULE_NEW]), task("t-actions", [MODULE_WRITE,
    line(3, "schema: UsrSharedConstants (existing, UsrBase) — added OrderStatus.Signed — D70")])]);
  check("own schemas (AC-4): a stand-in answer naming the customer write in `Approves:` still approves nothing — ⛔ for that write only",
    () => standIn.reasons.includes(blockingReason(1))
      && /\*\*D70\*\* — Add the missing ids .*\(not the user's answer\)<br>⛔ no decision of the user's/.test(rowOf(standIn.markdown, "UsrSharedConstants")),
    () => sectionOf(standIn.markdown));

  const contract = [path.join("engine", "tasks.mjs"), path.join("references", "build-task-execution.md"),
    path.join("references", "orchestrate-build.md"), path.join("engine", "README.md")]
    .map((f) => fs.readFileSync(path.join(SKILL, f), "utf8").replaceAll(/["+\s]+/g, " "));
  check("own schemas: the build-task contract, both references and the engine README say a schema the run created stays its own",
    () => contract.every((text) => /run's own/.test(text) && /\(new, <package>\)/.test(text)));
  fs.rmSync(base, { recursive: true, force: true });
}
