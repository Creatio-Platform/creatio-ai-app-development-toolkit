// ◐ PARTIAL: the verdict of a run where nothing blocks and what is left is a person's check. Each verdict reason is
// blocking (a real miss or an unanswered question: ⛔ NOT COMPLETE, exit 2) or non-blocking (a design pass waiting
// for a browser check, a row the build agent marked as a verifier gap, a task open only for those: ◐ PARTIAL, exit 0).
// Anything not explicitly non-blocking stays blocking. 🟠, 🟡 and 🟢 keep their rules.
// Imported and run by `run-tasks.mjs`, which hands it its `check`, `tmp` and the gate-clean `RUN`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderFinalReport, partialNote, unexercisedNote, ledgerBlocksExit } from "../../skills/classic-to-freedom-migration/engine/report.mjs";
import { verifyExitLegs, outFileNote } from "../../skills/classic-to-freedom-migration/engine/migrate.mjs";
import { ACCEPTED_IMPORT_MARK } from "../../skills/classic-to-freedom-migration/engine/designspec.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(DIR, "..", "..", "skills", "classic-to-freedom-migration");

const STATUS_OF = { ok: "✅ Done", missing: "❌ MISSING", unverified: "⚠ verify" };
const vrow = (n, deliverable, outcome, extra = {}) => ({ n, pageKey: "main", group: "Form", deliverable,
  status: STATUS_OF[outcome], evidence: outcome, outcome,
  kind: "machine", vkType: "fields", owner: "builder", ...extra });
const built = (label, extra = {}) => ({ label, outcomeKind: "built", outcome: "built", outcomeReason: "", ...extra });
const openRow = (label, extra = {}) => ({ label, outcome: "", outcomeReason: "", ...extra });
const postponed = (label) => ({ label, outcomeKind: "postponed", outcome: "postponed — deferred, per decision (D19) → ENG-99999",
  outcomeReason: "deferred, per decision (D19) → ENG-99999" });

const RAN = "Design pass — the design pass RAN";
const JUDGED = "Design pass — the design pass was INDEPENDENTLY JUDGED";
const CAPTIONS = "Captions — culture texts per D22";
const RELATED = "Related list — Contacts";
const OK_COUNT = 121;

// The ticket's run: 121 of 125 rows confirmed, the design pass waiting for the user's browser (2 rows), 2 rows the
// verifier cannot read and the builder marked, 2 rows postponed by a decision.
function verifyOf(extraRows = []) {
  const rows = [];
  for (let i = 1; i <= OK_COUNT; i++) rows.push(vrow(i, `Field ${i}`, "ok"));
  rows.push(vrow(122, RAN, "unverified", { vkType: "evidence", owner: "verifier", awaiting: true }),
    vrow(123, JUDGED, "unverified", { vkType: "evidence", owner: "verifier", awaiting: true }),
    vrow(124, CAPTIONS, "unverified"), vrow(125, RELATED, "unverified"), ...extraRows);
  return { rows, complete: false };
}
const GAP_NOTES = ["Browser checks: 1 — loads clean",
  `- Verifier gap (row 2): the captions are localized, the engine matches ASCII only`,
  `- Check on stand (row 2): open the page in Ukrainian → every caption is translated`,
  `- Verifier gap (row 3): the related list is named after its detail, not the entity`,
  `- Check on stand (row 3): open the Contacts tab → the related list shows the account's contacts`].join("\n");
const postponeTask = (rows) => ({ id: "postpone", file: "postpone.md", group: "Business rules", pageKey: "main", status: "partial",
  origin: "engine", dispatched: "yes", agentNonce: "tok-2", notes: "", rows });
function tasksOf({ notes = GAP_NOTES, pageStatus = "in-progress", pageRows = null, extra = [] } = {}) {
  return [
    { id: "page-main", file: "page-main.md", group: "Page build", pageKey: "main", writesTo: "page:main", status: pageStatus,
      origin: "engine", dispatched: "yes", agentNonce: "tok-1", notes,
      rows: pageRows || [built("Field 1"), built(CAPTIONS), built(RELATED), openRow(RAN, { deliverableId: "quality:ran" })] },
    { id: "review-main", file: "review-main.md", group: "Quality gates", pageKey: "main", writesTo: "", status: "todo",
      origin: "engine", dispatched: "no", notes: "", rows: [openRow(JUDGED, { deliverableId: "quality:judged" })] },
    postponeTask([postponed("Rule — `A`"), postponed("Rule — `B`")]),
    ...extra,
  ];
}

export function runPartialVerdictChecks({ check, tmp, RUN }) {
  const base = tmp("partial-verdict");
  const dir = path.join(base, "build-tasks");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(base, "decisions.md"), "## D19 — defer to backlog\n\n## D22 — keep the Classic captions\n");
  const report = (tasks, verifyRes = verifyOf(), gates = null) => renderFinalReport({ result: RUN, verifyRes,
    set: { planVersion: RUN.planVersion, tasks }, dir, built: {}, repair: null, gates });
  const verdictLine = (r) => r.markdown.split("\n").find((l) => l.startsWith("**Verdict:**")) || "";

  const ticket = report(tasksOf());
  check("◐ PARTIAL (AC-1): the ticket's run — 121/125 confirmed, the design pass waiting for a browser, 2 marked verifier gaps, 2 postponed rows — reads ◐ PARTIAL with the counts in the headline, not ⛔",
    () => ticket.verdictColour === "partial" && ticket.partial === true && ticket.complete === false && ticket.reasons.length === 0
      && /◐ \*\*PARTIAL\*\* — 121\/125 confirmed · 2 to check in a browser · 2 verifier gaps · 2 tasks waiting for that check · 2 postponed/.test(verdictLine(ticket))
      && !/NOT COMPLETE|🟢|🟡/.test(verdictLine(ticket)),
    () => ({ colour: ticket.verdictColour, reasons: ticket.reasons, nonBlocking: ticket.nonBlocking, line: verdictLine(ticket) }));
  check("◐ PARTIAL (AC-1): exits 0 like 🟠, with a `◐ PARTIAL` stderr note that tells the agent never to call the run complete; the 🟠 note stays silent",
    () => !ledgerBlocksExit(ticket) && /^migrate\.mjs: ◐ PARTIAL — .*never call this run complete/.test(partialNote(ticket))
      && unexercisedNote(ticket) === "",
    () => partialNote(ticket));
  check("◐ PARTIAL (AC-7): Open items group what is left by what the reader does — Check manually (the design pass, each verifier gap with its Check on stand line) and Nothing to do (the postponed rows) — and no Decide group while nothing blocks",
    () => /## Open items/.test(ticket.markdown) && /### Check manually \(4\)/.test(ticket.markdown)
      && /verifier gap — the captions are localized.*Check on stand: open the page in Ukrainian/.test(ticket.markdown)
      && /### Nothing to do — carried over \(2\)/.test(ticket.markdown) && /postponed per D19/.test(ticket.markdown)
      && !/### Decide or fix/.test(ticket.markdown),
    () => ticket.markdown.slice(ticket.markdown.indexOf("## Open items"), ticket.markdown.indexOf("## Summary")));

  // AC-2: any blocking reason over the same run keeps it ⛔ and exit 2.
  const missing = report(tasksOf(), verifyOf([vrow(126, "Field — Owner", "missing")]));
  check("⛔ (AC-2): the ticket's run plus one ❌ MISSING plan item is NOT COMPLETE and exits 2 — the non-blocking items never soften a real miss, and they move under Check manually beside the Decide group",
    () => missing.verdictColour === "red" && ledgerBlocksExit(missing) && partialNote(missing) === ""
      && missing.reasons.some((r) => /MISSING from the built page/.test(r)) && /### Decide or fix — blocks the run/.test(missing.markdown)
      && /### Check manually/.test(missing.markdown),
    () => ({ colour: missing.verdictColour, reasons: missing.reasons }));
  const blockedRow = { label: "Handler — `onSave`", outcomeKind: "not-built", outcome: "not-built — blocked", outcomeReason: "blocked", outcomeCause: "blocked" };
  const nbRows = [built("Field 1"), built(CAPTIONS), built(RELATED), openRow(RAN, { deliverableId: "quality:ran" }), blockedRow];
  const notBuilt = report(tasksOf({ pageStatus: "partial", pageRows: nbRows }));
  const notBuiltOpen = report(tasksOf({ pageRows: nbRows }));
  check("⛔ (AC-2): a plan item recorded NOT BUILT — blocked (a page exception, a failed save) keeps the run NOT COMPLETE, in a closed task and in one still in progress whose only blank row is the design pass",
    () => notBuilt.verdictColour === "red" && notBuilt.reasons.some((r) => /recorded NOT BUILT \(\d+ needs? a decision · 1 blocked\)/.test(r))
      && notBuiltOpen.verdictColour === "red" && notBuiltOpen.reasons.some((r) => /1 task not closed \(▶ in progress 1\)/.test(r)),
    () => ({ closed: notBuilt.reasons, open: notBuiltOpen.reasons }));
  const gated = report(tasksOf(), verifyOf(), { dispatchFailed: true });
  check("⛔ (AC-2): a failed dispatch gate keeps the run NOT COMPLETE however little else is open",
    () => gated.verdictColour === "red" && gated.reasons.some((r) => /DISPATCH gate failed/.test(r)), () => gated.reasons);

  // AC-3: the marker is honoured only on a ⚠ row that a person can check.
  const onMissing = report(tasksOf(), { rows: verifyOf().rows.map((r) => (r.deliverable === CAPTIONS ? { ...r, outcome: "missing", status: "❌ MISSING" } : r)) });
  check("⛔ (AC-3): a `Verifier gap` line on a ❌ MISSING row is not honoured — the row stays a miss and the report names the line",
    () => onMissing.verdictColour === "red" && onMissing.reasons.some((r) => /`Verifier gap` line not honoured \(page-main\.md row 2: ❌ MISSING row\)/.test(r)),
    () => onMissing.reasons);
  const noCheck = report(tasksOf({ notes: GAP_NOTES.replace(/- Check on stand \(row 3\).*\n?/, "") }));
  check("⛔ (AC-3): a `Verifier gap` line with no `Check on stand (row N)` line is not honoured — nobody could check the row, so it stays unconfirmed and blocking",
    () => noCheck.verdictColour === "red" && noCheck.reasons.some((r) => /1 machine row not confirmed/.test(r))
      && noCheck.reasons.some((r) => /row 3: no `Check on stand \(row N\)` line/.test(r)),
    () => noCheck.reasons);
  // A repair round marks a row as a verifier gap, and a later round closes the same row by a decision (wont-do): the
  // decision supersedes the line, which is named as superseded and blocks nothing. A marker on a ❌ MISSING row with no
  // decision still blocks (above).
  const repairRound = (id, rows, notes = "") => ({ id, file: `${id}.md`, group: "Repair", pageKey: "main", status: "done",
    origin: "repair", dispatched: "yes", agentNonce: `tok-${id}`, notes, rows });
  const wontDo = (label) => ({ label, outcomeKind: "wont-do", outcome: "wont-do — the user declined the localized captions, per decision (D22)",
    outcomeReason: "the user declined the localized captions, per decision (D22)" });
  const decidedLater = report(tasksOf({ notes: GAP_NOTES.split("\n").filter((l) => !/\(row 2\)/.test(l)).join("\n"), extra: [
    repairRound("repair-r1", [built(CAPTIONS)], ["- Verifier gap (row 1): the captions are localized, the engine matches ASCII only",
      "- Check on stand (row 1): open the page in Ukrainian → every caption is translated"].join("\n")),
    repairRound("repair-r2", [wontDo(CAPTIONS)])] }),
  { rows: verifyOf().rows.map((r) => (r.deliverable === CAPTIONS ? { ...r, kind: "na", outcome: "na", status: "⊘ wont-do" } : r)) });
  check("◐ (AC-3): a `Verifier gap` line on a row a later decision closed (wont-do) is superseded — no blocking reason, the run stays ◐ PARTIAL, and the line is named as superseded",
    () => decidedLater.verdictColour === "partial" && !decidedLater.reasons.some((r) => /not honoured/.test(r))
      && /repair-r1\.md row 1: `Verifier gap` line superseded — a later decision closed the row/.test(decidedLater.markdown),
    () => ({ colour: decidedLater.verdictColour, reasons: decidedLater.reasons, nonBlocking: decidedLater.nonBlocking }));
  // A `Verifier gap` line stays in the ledger after a repair round makes its row verify: a row the machine confirms
  // needs no person's check, so its line is satisfied — neither honoured as a gap nor named as a line not honoured.
  const captionsOk = { rows: verifyOf().rows.map((r) => (r.deliverable === CAPTIONS ? { ...r, outcome: "ok", status: STATUS_OF.ok } : r)) };
  const staleOne = report(tasksOf(), captionsOk);
  check("◐ (AC-3): a `Verifier gap` line whose row has since verified is satisfied — the run stays ◐ PARTIAL with only the other gap, and the line is never named as not honoured",
    () => verdictLine(ticket).includes("2 verifier gaps") && staleOne.verdictColour === "partial" && !ledgerBlocksExit(staleOne)
      && verdictLine(staleOne).includes("1 verifier gap") && !staleOne.reasons.some((r) => /not honoured/.test(r)),
    () => ({ verdict: verdictLine(staleOne), reasons: staleOne.reasons }));
  const unmarked = report(tasksOf({ notes: "Browser checks: 1 — loads clean" }));
  check("⛔ (AC-3): with no marker at all the two unreadable rows are unconfirmed machine rows — never inferred from prose — and the run is NOT COMPLETE",
    () => unmarked.verdictColour === "red" && unmarked.reasons.some((r) => /2 machine rows not confirmed/.test(r)),
    () => unmarked.reasons);

  // AC-4: a task open for anything but a person's check blocks.
  const buildLeft = report(tasksOf({ pageRows: [built("Field 1"), built(CAPTIONS), built(RELATED), openRow(RAN, { deliverableId: "quality:ran" }),
    openRow("Handler — `onSave`")] }));
  check("⛔ (AC-4): a task with one open row that is not the design pass and not a marked gap is a task not closed — NOT COMPLETE",
    () => buildLeft.verdictColour === "red" && buildLeft.reasons.some((r) => /1 task not closed \(▶ in progress 1\)/.test(r)),
    () => buildLeft.reasons);
  const blockedTask = report(tasksOf({ pageStatus: "blocked" }));
  check("⛔ (AC-4): a task the build agent declared `blocked` blocks the run even when only the design pass is open",
    () => blockedTask.verdictColour === "red" && blockedTask.reasons.some((r) => /task not closed \(⛔ blocked 1\)/.test(r)),
    () => blockedTask.reasons);

  // AC-5: the marker follows the row into its repair rounds and past the round cap.
  const repair = (status) => ({ id: "repair-1", file: "repair-1.md", group: "Repair", kind: "repair", repairRound: 3, cause: "unverified:other",
    pageKey: "main", writesTo: "page:main", status, origin: "engine", dispatched: "yes", agentNonce: "tok-r", notes: "", rows: [openRow(CAPTIONS)] });
  const inRepair = report(tasksOf({ extra: [repair("todo")] }));
  check("◐ (AC-5): a marked row whose repair round is open stays non-blocking — the round's task is open only for that row, and the run reads ◐ PARTIAL",
    () => inRepair.verdictColour === "partial" && inRepair.counts.waitingTasks === 3,
    () => ({ colour: inRepair.verdictColour, reasons: inRepair.reasons, nonBlocking: inRepair.nonBlocking }));
  const parkedRound = { ...repair("done"), rows: [built(CAPTIONS)] };
  const parked = report(tasksOf({ extra: [parkedRound] }));
  check("◐ (AC-5): a marked row parked after the round cap is still a person's check, listed under Check manually",
    () => parked.verdictColour === "partial" && /Captions — culture texts per D22: verifier gap/.test(parked.markdown),
    () => parked.reasons);
  const unmarkedRepair = report(tasksOf({ notes: GAP_NOTES.replace(/- Verifier gap \(row 2\).*\n/, ""), extra: [repair("todo")] }));
  const unmarkedParked = report(tasksOf({ notes: GAP_NOTES.replace(/- Verifier gap \(row 2\).*\n/, ""), extra: [parkedRound] }));
  check("⛔ (AC-5): an unmarked row stays blocking with its repair round open and once its cause is parked",
    () => [unmarkedRepair, unmarkedParked].every((r) => r.verdictColour === "red" && r.reasons.some((x) => /1 machine row not confirmed/.test(x))),
    () => ({ open: unmarkedRepair.reasons, parked: unmarkedParked.reasons }));

  // A design-pass row softens only while its record or verdict is still to come.
  const wrongPass = report(tasksOf(), { rows: verifyOf().rows.map((r) => (r.deliverable === JUDGED ? { ...r, awaiting: undefined } : r)) });
  check("⛔ (AC-2): a design-pass row whose record raises findings no decision takes, or whose verdict has no record, is not a browser check — the run stays NOT COMPLETE",
    () => wrongPass.verdictColour === "red" && wrongPass.reasons.some((r) => /1 machine row not confirmed/.test(r)),
    () => wrongPass.reasons);
  const unjudged = report(tasksOf(), { rows: verifyOf().rows.map((r) => (r.deliverable === JUDGED ? { ...r, awaiting: undefined, unjudgedRecord: "main#quality" } : r)) });
  check("◐ (AC-1): a design pass filed and waiting only for its judge is still a person's check",
    () => unjudged.verdictColour === "partial", () => unjudged.reasons);
  // A marker on a row a person confirms by hand anyway (☐ confirm) asks for nothing the row does not already ask:
  // it blocks nothing and the verdict reads as it does without it.
  const confirmRows = { rows: verifyOf().rows.map((r) => (r.deliverable === "Field 1" ? { ...r, kind: "confirm", outcome: "skip", status: "☐ confirm on-stand" } : r)) };
  const confirmGapNotes = `${GAP_NOTES}\n- Verifier gap (row 1): x\n- Check on stand (row 1): y`;
  const onConfirm = report(tasksOf({ notes: confirmGapNotes }), confirmRows);
  const confirmUnmarked = report(tasksOf(), confirmRows);
  check("◐: a `Verifier gap` line on a ☐ confirm-manually row does not block — the run reads ◐ PARTIAL, as it does without the line, and no reason names it",
    () => onConfirm.verdictColour === "partial" && onConfirm.reasons.length === 0 && verdictLine(onConfirm) === verdictLine(confirmUnmarked),
    () => ({ colour: onConfirm.verdictColour, reasons: onConfirm.reasons, line: verdictLine(onConfirm), without: verdictLine(confirmUnmarked) }));
  const onConfirmAndMissing = report(tasksOf({ notes: confirmGapNotes }),
    { rows: confirmRows.rows.map((r) => (r.deliverable === CAPTIONS ? { ...r, outcome: "missing", status: "❌ MISSING" } : r)) });
  check("⛔: beside a harmless line on a ☐ row, a `Verifier gap` line on a ❌ MISSING row still blocks and is the only line named",
    () => onConfirmAndMissing.verdictColour === "red"
      && onConfirmAndMissing.reasons.some((r) => /1 `Verifier gap` line not honoured \(page-main\.md row 2: ❌ MISSING row\)/.test(r)),
    () => onConfirmAndMissing.reasons);

  // The CLI's exit legs and its `--out` note follow the report.
  const short = { missing: 0, unverified: 4 };
  check("◐ PARTIAL (AC-1): the CLI's exit legs follow the report — a PARTIAL run sets neither the verify leg nor the ledger leg although its table counts unconfirmed rows; ⛔ sets both; without a task folder the table alone decides",
    () => JSON.stringify(verifyExitLegs(short, ticket)) === JSON.stringify({ verifyIncomplete: false, ledgerIncomplete: false })
      && JSON.stringify(verifyExitLegs({ missing: 1, unverified: 4 }, missing)) === JSON.stringify({ verifyIncomplete: true, ledgerIncomplete: true })
      && verifyExitLegs(short).verifyIncomplete === true,
    () => ({ partial: verifyExitLegs(short, ticket), red: verifyExitLegs({ missing: 1, unverified: 4 }, missing) }));
  check("◐ PARTIAL (AC-8): `--out` on a PARTIAL report says ◐ PARTIAL, present it verbatim, never call the run complete",
    () => /its verdict is ◐ PARTIAL.*PRESENT IT VERBATIM and never call the run complete/.test(outFileNote("migration result report", "r.md", false, true, ticket.verdictColour))
      && /present that file verbatim/.test(outFileNote("migration result report", "r.md", false, true, "green")),
    () => outFileNote("migration result report", "r.md", false, true, ticket.verdictColour));

  // AC-6: nothing open for a person keeps the old ladder.
  const greenRows = { rows: Array.from({ length: 3 }, (_, i) => vrow(i + 1, `Field ${i + 1}`, "ok")) };
  const closed = (extraTasks = [], notes = "Browser checks: 1 — loads clean") => report([{ id: "page-main", file: "page-main.md", group: "Page build",
    pageKey: "main", writesTo: "page:main", status: "done", origin: "engine", dispatched: "yes", agentNonce: "tok-1", notes,
    rows: [built("Field 1"), built("Field 2"), built("Field 3")] }, ...extraTasks], greenRows);
  const green = closed();
  const orange = closed([], "Browser checks: 0 — read-back only");
  const yellow = closed([postponeTask([postponed("Rule — `A`")])]);
  check("🟢/🟠/🟡 (AC-6): a closed run keeps its colour — 🟢 with a browser check, 🟠 with none after the last save, 🟡 with only a postponed row; none of them reads ◐ or exits 2",
    () => green.verdictColour === "green" && orange.verdictColour === "orange" && yellow.verdictColour === "yellow"
      && [green, orange, yellow].every((r) => r.complete && !r.partial && !ledgerBlocksExit(r) && partialNote(r) === "")
      && !/## Open items/.test(green.markdown) && !/## Open items/.test(orange.markdown) && /### Nothing to do — carried over \(1\)/.test(yellow.markdown),
    () => ({ green: green.verdictColour, orange: orange.verdictColour, yellow: yellow.verdictColour }));

  // A section run whose only open row is the section card a person checks: the row is confirmed by hand, never a miss.
  const CARD = "`UsrMembership_FormPage` opens for edit from the section";
  const cardRows = (kind) => ({ rows: [...greenRows.rows, vrow(4, CARD, "unverified", { pageKey: "section", kind, vkType: kind === "machine" ? "onstand" : undefined })] });
  const sectionTasks = [{ id: "section", file: "section.md", group: "Page build", pageKey: "section", writesTo: "page:section", status: "done",
    origin: "engine", dispatched: "yes", agentNonce: "tok-3", notes: "Browser checks: 0 — read-back only", rows: [built(CARD)] }];
  const personCard = report([{ id: "page-main", file: "page-main.md", group: "Page build", pageKey: "main", writesTo: "page:main", status: "done",
    origin: "engine", dispatched: "yes", agentNonce: "tok-1", notes: "Browser checks: 0 — read-back only",
    rows: [built("Field 1"), built("Field 2"), built("Field 3")] }, ...sectionTasks], cardRows("confirm"));
  const machineCard = report([{ id: "page-main", file: "page-main.md", group: "Page build", pageKey: "main", writesTo: "page:main", status: "done",
    origin: "engine", dispatched: "yes", agentNonce: "tok-1", notes: "Browser checks: 0 — read-back only",
    rows: [built("Field 1"), built("Field 2"), built("Field 3")] }, ...sectionTasks], cardRows("machine"));
  check("🟠 (section card): a closed run whose only open row is the section card a person checks reads 🟠 BUILT, NOT EXERCISED, not ⛔, and does not exit 2",
    () => personCard.verdictColour === "orange" && personCard.reasons.length === 0 && !ledgerBlocksExit(personCard),
    () => ({ colour: personCard.verdictColour, reasons: personCard.reasons, line: verdictLine(personCard) }));
  check("⛔ (section card, anti-vacuity): the same row as an unconfirmed machine row is a miss — ⛔ NOT COMPLETE",
    () => machineCard.verdictColour === "red" && machineCard.reasons.some((r) => /1 machine row not confirmed/.test(r)),
    () => ({ colour: machineCard.verdictColour, reasons: machineCard.reasons }));

  const staleAll = closed([], ["Browser checks: 1 — loads clean", "- Verifier gap (row 1): the engine matches ASCII only",
    "- Check on stand (row 1): open the page in Ukrainian"].join("\n"));
  check("🟢 (AC-6): a closed run whose only `Verifier gap` line names a row that now verifies is 🟢 COMPLETE, exactly as with the line removed",
    () => staleAll.verdictColour === "green" && staleAll.complete && !ledgerBlocksExit(staleAll) && staleAll.reasons.length === 0
      && verdictLine(staleAll) === verdictLine(closed()),
    () => ({ verdict: verdictLine(staleAll), reasons: staleAll.reasons }));
  // A confirmed row needs no person's check, so its gap line asks for no `Check on stand` line either.
  const staleNoCheck = closed([], ["Browser checks: 1 — loads clean", "- Verifier gap (row 1): the engine matches ASCII only"].join("\n"));
  check("🟢 (AC-3, AC-6): a `Verifier gap` line with no `Check on stand (row N)` line on a row that now verifies is satisfied too — 🟢 COMPLETE with no reason naming it",
    () => staleNoCheck.verdictColour === "green" && staleNoCheck.complete && staleNoCheck.reasons.length === 0
      && verdictLine(staleNoCheck) === verdictLine(closed()),
    () => ({ verdict: verdictLine(staleNoCheck), reasons: staleNoCheck.reasons }));

  // A closed run whose builder sums up its rows, naming the rows a decision closed with their won't-do, reads as the
  // same run without that line: the summary drops nothing.
  const wontDoRow = { label: "Print action", outcomeKind: "wont-do", outcome: "wont-do — keep the Classic captions (D22)", outcomeReason: "keep the Classic captions (D22)" };
  const boundary = { label: "Archive tab", outcomeKind: "not-applicable", outcome: "not-applicable — the plan's boundary", outcomeReason: "the plan's boundary", na: "the plan's boundary" };
  const summarised = (rows) => report([{ id: "page-main", file: "page-main.md", group: "Page build", pageKey: "main", writesTo: "page:main",
    status: "done", origin: "engine", dispatched: "yes", agentNonce: "tok-1", rows,
    notes: "Browser checks: 1 — loads clean\n- 3 rows built; row 4 stays won't-do (D22, pre-filled); row 5 is the plan's boundary.\n" }], greenRows);
  const decidedSummary = summarised([built("Field 1"), built("Field 2"), built("Field 3"), wontDoRow, boundary]);
  check("🟢 (decided rows): a closed run whose builder's summary line names only rows a decision closed is not ⛔ and carries no drop reason",
    () => decidedSummary.verdictColour !== "red" && !decidedSummary.reasons.some((r) => /builder dropped a Classic feature/.test(r)),
    () => ({ colour: decidedSummary.verdictColour, reasons: decidedSummary.reasons }));
  const builtSummary = summarised([built("Field 1"), built("Field 2"), built("Field 3"), built("Print action"), boundary]);
  check("⛔ (decided rows, anti-vacuity): the same summary line over a row the builder built is a drop and keeps the run NOT COMPLETE",
    () => builtSummary.verdictColour === "red" && builtSummary.reasons.some((r) => /builder dropped a Classic feature/.test(r)),
    () => ({ colour: builtSummary.verdictColour, reasons: builtSummary.reasons }));

  // A closed run whose only open item is a code row an `Unreadable import:` line left unmeasured: a person checks it.
  const acceptedRow = (n) => ({ n, pageKey: "main", group: "Code quality", deliverable: `[code-quality] rule-${n}`, status: ACCEPTED_IMPORT_MARK,
    evidence: "`PlatformConstantsResources` (the resources schema of a platform module; recorded in `page-main.md`) recorded as an import `get-page` cannot return",
    outcome: "skip", kind: "confirm", vkType: "quality", owner: "builder" });
  const withAccepted = renderFinalReport({ result: RUN, verifyRes: { rows: [...greenRows.rows, acceptedRow(4), acceptedRow(5)] },
    set: { planVersion: RUN.planVersion, tasks: [{ id: "page-main", file: "page-main.md", group: "Page build", pageKey: "main", writesTo: "page:main",
      status: "done", origin: "engine", dispatched: "yes", agentNonce: "tok-1", notes: "Browser checks: 1 — loads clean",
      rows: [built("Field 1"), built("Field 2"), built("Field 3")] }] }, dir, built: {}, repair: null, gates: null });
  check("◐ PARTIAL: a closed run whose only open items are code rows an `Unreadable import:` line left unmeasured is not complete, and Check manually names the import",
    () => withAccepted.verdictColour === "partial" && !withAccepted.complete
      && /2 code rows on an unreadable import/.test(verdictLine(withAccepted))
      && /### Check manually[\s\S]*?: 2 code rows not measured — [`ˋ]PlatformConstantsResources[`ˋ]/.test(withAccepted.markdown),
    () => ({ colour: withAccepted.verdictColour, verdict: verdictLine(withAccepted) }));

  // AC-8: every place that tells the agent what to say about the verdict says PARTIAL, exit 0, never complete.
  const read = (f) => fs.readFileSync(path.join(SKILL, f), "utf8");
  const docs = { skill: read("SKILL.md"), orchestrate: read("references/orchestrate-build.md"), execution: read("references/build-task-execution.md") };
  check("◐ PARTIAL (AC-8): SKILL.md and orchestrate-build.md name the ◐ PARTIAL verdict, its exit 0, and say never to call it complete; build-task-execution.md states the `Verifier gap (row N)` line",
    () => /◐ PARTIAL/.test(docs.skill) && /never call it complete/i.test(docs.skill)
      && /◐ PARTIAL/.test(docs.orchestrate) && /exits? 0/.test(docs.orchestrate) && /never call it complete/i.test(docs.orchestrate)
      && /Verifier gap \(row N\)/.test(docs.execution),
    () => Object.fromEntries(Object.entries(docs).map(([k, v]) => [k, /◐ PARTIAL/.test(v)])));
  fs.rmSync(base, { recursive: true, force: true });
}
