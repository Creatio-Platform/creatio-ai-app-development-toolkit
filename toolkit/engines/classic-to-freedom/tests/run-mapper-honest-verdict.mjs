// AN HONEST VERDICT. The run reads ⛔ NOT COMPLETE only for a real miss or a real unanswered question, never for the
// engine's own misreading of the record:
//   - a question asked again with its Classic fact corrected (`Re-asks: D<N>`) supersedes the original premise, so the
//     original is ✅ Superseded rather than ❌ MISSING, and the corrected statement is the premise a judge rules on;
//   - a note that checks whether a page exists, or one about metadata or tooling, drops no Classic feature.
// The fixture `fixtures/honest-verdict/` models a run that is done but for a person's checks: two re-asked premises, two
// such note lines and three rows marked as verifier gaps. It reads ◐ PARTIAL; one real unanswered premise or one real
// undecided drop over the same run reads ⛔.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checklistOpts } from "../../skills/classic-to-freedom-migration/engine/migrate.mjs";
import { renderVerify } from "../../skills/classic-to-freedom-migration/engine/designspec.mjs";
import { parseDecisionRecords, provenanceIssues, premisesOf, provenanceById, approvedObjectWide, userAnswerIds, orchestratorDecisions, userDecision, closedRuleAttributes } from "../../skills/classic-to-freedom-migration/engine/directives.mjs";
import { builderDropReasons, renderFinalReport } from "../../skills/classic-to-freedom-migration/engine/report.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(DIR, "fixtures", "honest-verdict");
const read = (f) => fs.readFileSync(path.join(FIX, f), "utf8");
const DECISIONS = read("decisions.md");
const NOTES = read("builder-notes.md");

const PAGE = `define("OrderPage",[],function(){return{entitySchemaName:"X",diff:[]};});`;
// The two re-asked premises are false, their corrections true — the judge's rulings of the modelled run.
const JUDGE = { "premise:D3": { convincing: false, why: "the limits list removes the item" },
  "premise:D4": { convincing: false, why: "both columns are dropdown lists in Classic" },
  "premise:D7": { convincing: true }, "premise:D8": { convincing: true } };

const STATUS_OF = { ok: "✅ Done", unverified: "⚠ verify" };
const vrow = (deliverable, outcome) => ({ pageKey: "main", group: "Form", deliverable, status: STATUS_OF[outcome],
  evidence: outcome, outcome, kind: "machine", vkType: "fields", owner: "builder" });
const built = (label) => ({ label, outcomeKind: "built", outcome: "built", outcomeReason: "" });
const postponed = (label) => ({ label, outcomeKind: "postponed", outcome: "postponed — deferred, per decision (D19) → ENG-99999",
  outcomeReason: "deferred, per decision (D19) → ENG-99999" });
const GAP_ROWS = ["Captions — culture texts", "Related list — Products", "Tab — Delivery"];
const OK_COUNT = 40;

export function runHonestVerdictChecks({ check, runMigration, CLEAN_SEED, FULL_SIGNALS, docPlanMeta }) {
  const manifest = { entity: "X", seed: CLEAN_SEED, schemas: [{ pkg: "P", body: PAGE }], planMeta: docPlanMeta, signals: FULL_SIGNALS };
  const premiseRows = (decisionsText, judge = JUDGE) => {
    const decisionRecords = parseDecisionRecords(decisionsText);
    return renderVerify(runMigration(manifest, { decisionRecords }), checklistOpts(manifest, { decisionRecords }),
      { pages: { main: { viewConfig: { items: [] } } }, judge }).rows.filter((x) => x.group === "Decision premises");
  };
  const rowOf = (rows, id) => rows.find((x) => new RegExp(`Decision \`${id}\``).test(x.deliverable));

  // A re-ask supersedes the premise it names.
  const records = parseDecisionRecords(DECISIONS);
  const premises = premisesOf(records);
  check("honest verdict (re-ask): `Re-asks: D<N>` on the user's answer marks the premise it names as superseded by that answer, ticks or not; the corrected premise is a premise of its own",
    () => premises.map((p) => `${p.id}>${p.supersededBy || "-"}`).join(",") === "D3>D7,D4>D8,D7>-,D8>-"
      && !provenanceIssues(records).length,
    () => ({ premises, issues: provenanceIssues(records) }));
  const rows = premiseRows(DECISIONS);
  check("honest verdict (re-ask): `--verify` reports a re-asked premise ✅ Superseded naming the re-ask — not ❌ MISSING although the judge ruled it false — and checks the corrected one",
    () => rows.length === 4 && ["D3", "D4"].every((id) => rowOf(rows, id)?.outcome === "ok" && rowOf(rows, id).status === "✅ Superseded")
      && /asked again with the Classic fact corrected in `D7`/.test(rowOf(rows, "D3").evidence) && /`premise:D8`/.test(rowOf(rows, "D4").evidence)
      && rowOf(rows, "D7")?.outcome === "ok" && rowOf(rows, "D8")?.outcome === "ok",
    () => rows.map((x) => [x.deliverable.slice(0, 20), x.status, x.evidence]));
  const notReasked = premiseRows(DECISIONS.replace("- Re-asks: D3\n", ""));
  check("honest verdict (re-ask): a false premise no answer re-asks stays ❌ MISSING and tells the agent to record the new answer with `Re-asks:`",
    () => rowOf(notReasked, "D3")?.outcome === "missing" && /record the new answer with `Re-asks: D3`/.test(rowOf(notReasked, "D3").evidence),
    () => rowOf(notReasked, "D3"));
  const correctionUnjudged = premiseRows(DECISIONS, { ...JUDGE, "premise:D7": undefined });
  check("honest verdict (re-ask): the corrected statement still waits for its own ruling — an unjudged re-ask is ⚠, so superseding never skips the judge",
    () => rowOf(correctionUnjudged, "D7")?.outcome === "unverified" && rowOf(correctionUnjudged, "D3")?.outcome === "ok",
    () => correctionUnjudged.map((x) => [x.deliverable.slice(0, 20), x.outcome]));

  // A re-ask that is not one is named and supersedes nothing.
  const invalid = (from, to) => parseDecisionRecords(DECISIONS.replace(from, to));
  const cases = {
    orchestrator: records.map((r) => (r.id === "D7" ? { ...r, fields: { ...r.fields, decidedBy: "orchestrator" } } : r)),
    unknown: invalid("- Re-asks: D3", "- Re-asks: D99"),
    self: invalid("- Re-asks: D3", "- Re-asks: D7"),
    noFact: parseDecisionRecords(DECISIONS.replace("- Re-asks: D3", "- Re-asks: D2")
      .replace("# Decisions\n", "# Decisions\n\n## D2 — Refresh button\n- Kind: answer\n- Decided by: user\n- Asked: Keep the Refresh button?\n- Quote: \"keep\"\n")),
    uncorrected: invalid("Correction of D3: in Classic \"Edit selected records\" exists only on the product history list (OrderLimitDetail removes it from the limits list). Still not ported?", "Still not ported?"),
  };
  const problems = Object.fromEntries(Object.entries(cases).map(([k, recs]) => [k, provenanceIssues(recs).filter((x) => x.key === "D7").map((x) => x.problem)]));
  const supersededBy = Object.fromEntries(Object.entries(cases).map(([k, recs]) => [k, premisesOf(recs).find((p) => p.id === "D3")?.supersededBy || null]));
  check("honest verdict (re-ask, anti-vacuity): a `Re-asks:` line off the user's own answer, naming no other decision, naming itself, naming a question with no Classic fact, or stating no corrected Classic fact is a provenance issue and supersedes nothing",
    () => Object.values(problems).every((p) => p.some((x) => /Re-asks:|re-ask corrects a Classic fact/.test(x)))
      && Object.values(supersededBy).every((x) => x === null)
      && /user's own answer/.test(problems.orchestrator.join()) && /`D99`, which does not resolve/.test(problems.unknown.join())
      && /`D7`, which is not an earlier entry/.test(problems.self.join()) && /`D2`, whose question states no Classic fact/.test(problems.noFact.join()),
    () => ({ problems, supersededBy }));
  const mutualText = DECISIONS.replace("- Classic source: OrderPage details ProductHistoryDetail, OrderLimitDetail (plan ⚠ Confirm [detail-feature])\n",
    "- Classic source: OrderPage details ProductHistoryDetail, OrderLimitDetail (plan ⚠ Confirm [detail-feature])\n- Re-asks: D7\n");
  const mutual = parseDecisionRecords(mutualText);
  const mutualRows = premiseRows(mutualText, { ...JUDGE, "premise:D7": { convincing: false, why: "still wrong" } });
  check("honest verdict (re-ask, anti-vacuity): of two entries that re-ask each other only the later one supersedes — the forward re-ask is a provenance issue, and the later premise is still held to its judge (ruled false, ❌ MISSING)",
    () => premisesOf(mutual).find((p) => p.id === "D7")?.supersededBy === null
      && provenanceIssues(mutual).some((x) => x.key === "D3" && /`D7`, which is not an earlier entry/.test(x.problem))
      && rowOf(mutualRows, "D7")?.outcome === "missing" && rowOf(mutualRows, "D3")?.status === "✅ Superseded",
    () => ({ premises: premisesOf(mutual), issues: provenanceIssues(mutual), rows: mutualRows.map((x) => [x.deliverable.slice(0, 20), x.status]) }));
  // Chronology is where an id first appears; an amendment keeps that place and its latest fields.
  const amendedText = `${DECISIONS}\n## D3 — Row features of the order lists are not ported (amended)\n- Kind: answer\n- Decided by: user\n`
    + "- Asked: Port \"Edit selected records\" (product history, order limits) and the row colours (product history) as in Classic, or not?\n"
    + "- Classic source: OrderPage details ProductHistoryDetail, OrderLimitDetail (plan ⚠ Confirm [detail-feature])\n- Quote: \"not ported, confirmed\"\n";
  const amended = parseDecisionRecords(amendedText);
  check("honest verdict (re-ask): an amendment of D3 appended after its re-ask keeps D3's place in the log — D7 still re-asks an earlier entry, D3 stays superseded, and the amendment's fields are the ones read",
    () => !provenanceIssues(amended).length && premisesOf(amended).find((p) => p.id === "D3")?.supersededBy === "D7"
      && amended.find((r) => r.id === "D3")?.fields.quote === "not ported, confirmed",
    () => ({ issues: provenanceIssues(amended), premises: premisesOf(amended) }));
  const twiceText = `${DECISIONS}\n## D9 — D3 asked once more\n- Kind: answer\n- Decided by: user\n`
    + "- Asked: In Classic the limits list has no row colours either. Still not ported?\n- Classic source: OrderLimitDetail diff\n- Re-asks: D3\n- Quote: \"yes\"\n";
  check("honest verdict (re-ask): when two answers re-ask the same question, the later one supersedes it",
    () => premisesOf(parseDecisionRecords(twiceText)).find((p) => p.id === "D3")?.supersededBy === "D9",
    () => premisesOf(parseDecisionRecords(twiceText)));
  const outOfOrderText = DECISIONS.replace("## D3 — Row features", "## D12 — Row features").replace("- Re-asks: D3\n", "- Re-asks: D12\n");
  const outOfOrder = parseDecisionRecords(outOfOrderText);
  check("honest verdict (re-ask): \"earlier\" follows the order of the headings in the file, not the D-numbers — D7 may re-ask D12 written above it",
    () => !provenanceIssues(outOfOrder).length && premisesOf(outOfOrder).find((p) => p.id === "D12")?.supersededBy === "D7",
    () => ({ issues: provenanceIssues(outOfOrder), premises: premisesOf(outOfOrder) }));
  const both = parseDecisionRecords(DECISIONS.replace("- Re-asks: `D4`\n", "").replace("- Re-asks: D3", "- Re-asks: D3, `D4`"));
  check("honest verdict (re-ask): one answer that re-asks two questions (`Re-asks: D3, D4`) supersedes both premises",
    () => premisesOf(both).filter((p) => p.supersededBy === "D7").map((p) => p.id).join() === "D3,D4" && !provenanceIssues(both).length,
    () => ({ premises: premisesOf(both), issues: provenanceIssues(both) }));
  const unsourced = parseDecisionRecords(DECISIONS.replace("- Classic source: OrderLimitDetail addRecordOperationsMenuItems (removes the editSelectedRecords item)\n", ""));
  check("honest verdict (re-ask, anti-vacuity): a re-ask whose corrected fact cites no `Classic source:` supersedes nothing — the missing source is named once",
    () => premisesOf(unsourced).find((p) => p.id === "D3")?.supersededBy === null
      && provenanceIssues(unsourced).filter((x) => x.key === "D7").length === 1,
    () => provenanceIssues(unsourced));

  // The drop detector reads what a note is about.
  const decisions = new Map(records.map((r) => [r.id, r.title]));
  const dropsOf = (notes) => builderDropReasons([{ file: "task-main.md", notes }], decisions);
  check("honest verdict (drops): an existence check that found no Freedom counterpart and a note that drops designer metadata are no drop",
    () => dropsOf(NOTES).length === 0, () => dropsOf(NOTES));
  const genuine = [
    "- Dropped: the Classic row colours of the product history list.",
    "- Row 5: no Freedom equivalent of the Classic print button.",
    "- Existence check: no Freedom counterpart of the Classic print button, so it was dropped.",
    "- Only designer metadata was dropped; the Classic row colours were dropped too.",
    "- Row 6: the metadata-driven Classic filter was dropped.",
    "- Dropped: the Account metadata field.",
    "- Row 5: the Classic print preview. It was dropped as debug tooling.",
    "- Searched the package; the Classic print button has no Freedom counterpart, so nothing was duplicated.",
    "- Row 5: the Classic print button. The button was dropped due to tooling limitations.",
    "- Row 5: the Classic print preview; dropped as debug tooling.",
    "- Row 5 ok. The Classic debug panel was not ported.",
    "- Dropped the print button; kept metadata.",
    "- Row 4: designer metadata (className, key) was dropped.",
    "- Existence check: row 7 has no Freedom counterpart.",
    "- Existence check: the Classic print button has no Freedom counterpart.",
    "- Existence check: the Classic OrderPage print button has no Freedom counterpart.",
    "- Existence check: the print button that `get-page` shows on the Classic card has no Freedom counterpart.",
    "- Existence check before the create: the Work package holds no Freedom counterpart of OrderPage.",
    "1. Dropped: the Classic print button.",
    "- Existence check: get-page confirmed the Classic print button has no Freedom counterpart.",
    "- Existence check: `get-page` confirmed the Classic print button has no Freedom counterpart.",
    "- Existence check: `get-page` `OrderPage` found no Freedom counterpart of the print button.",
    "- Existence check: `list-pages` package `Work` found no Freedom counterpart of `OrderPage`. The Classic print button has no Freedom counterpart.",
    "- Existence check: `list-pages` package `Work` found no Freedom counterpart; the Classic print button was dropped.",
    "- Existence check: `list-pages` package `Work` found no Freedom counterpart of `PrintButton`.",
    "- Existence check: `list-pages` package `Work` found no Freedom counterpart of PrintButton.",
    "- Existence check: `list-pages` package `Work` found no Freedom counterpart (`PrintButton`).",
    "- Existence check: `get-page` `PrintButton` found no Freedom counterpart.",
    "- Existence check: get-page found no Freedom counterpart for (print button).",
    "- Existence check: `get-page` `OrderPage` found no Freedom counterpart for (print button).",
    "- Existence check: `list-pages` package `Work` found no Freedom counterpart.",
    "- Existence check: `get-page` `OrderPage` found no Freedom counterpart for `PrintPage`.",
    "- Existence check: `list-pages` `OrderPage*` found no Freedom counterpart for `PrintPage`.",
    "- Existence check: `list-pages` `Order*` found no Freedom counterpart of `PrintPage`.",
    "- Existence check: `list-pages` `Order*` found no Freedom counterpart of `Print*`.",
    "- Existence check: `list-pages` `Order*` found no Freedom counterpart of `OrderPrintPage`.",
    "- Existence check: `get-page` `OrderPage` found no Freedom counterpart of `UsrPrintPage` page.",
  ];
  check("honest verdict (drops, anti-vacuity): a drop of a Classic feature is still flagged — beside an existence check or a metadata clause, when the dropped item is not itself named as metadata or tooling, when the entry names a row, in a no-equivalent claim not about a page or schema, and behind a numbered-list marker",
    () => genuine.every((line) => dropsOf(line).length === 1), () => genuine.map((line) => [line, dropsOf(line)]));
  const benign = [
    "1. Existence check before the create: `list-pages` package `Sales` found only the Classic `OrderPage` and no Freedom counterpart.",
    "- Existence check before the create: `list-pages` package `Sales` found only the Classic `OrderPage` and no Freedom counterpart.",
    "2) Every Classic filter is copied unchanged; only designer metadata (className, key, captions) was dropped.",
    "- The Classic page code is ported; debug logging was dropped.",
    "- Existence check: `get-entity-schema-properties` `Subscription` returned no Freedom counterpart, so nothing was created twice.",
    "- Existence check: `list-app-sections` found no Freedom counterpart of the Orders section.",
    "- Existence check: `list-pages` package `Work` found no Freedom counterpart of `OrderPage`. Created `UsrOrderPage` in `Work`.",
    "- Existence check: `find-entity-schema` `UsrOrder` found no Freedom counterpart of the `UsrOrder` schema.",
    "- Existence check: `list-pages` `*Order*` found no Freedom counterpart of the `UsrOrder_FormPage` page.",
  ];
  check("honest verdict (drops): an existence check is read the same as a bullet or a numbered item, and a drop whose subject is named metadata or tooling is no drop",
    () => benign.every((line) => dropsOf(line).length === 0), () => benign.map((line) => [line, dropsOf(line)]));

  // The modelled run: ◐ PARTIAL, and ⛔ with one real miss.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "honest-verdict-"));
  const dir = path.join(tmp, "build-tasks");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(tmp, "decisions.md"), DECISIONS);
  const report = ({ decisionsText = DECISIONS, notes = NOTES } = {}) => {
    const okRows = Array.from({ length: OK_COUNT }, (_, i) => vrow(`Field ${i + 1}`, "ok"));
    const verifyRows = [...okRows, ...GAP_ROWS.map((l) => vrow(l, "unverified")), ...premiseRows(decisionsText)].map((x, i) => ({ ...x, n: i + 1 }));
    return renderFinalReport({ result: { planVersion: "plan-test" }, verifyRes: { rows: verifyRows, complete: false }, dir, built: {}, repair: null,
      set: { planVersion: "plan-test", tasks: [
        { id: "page-main", file: "page-main.md", group: "Page build", pageKey: "main", writesTo: "page:main", status: "done",
          origin: "engine", dispatched: "yes", agentNonce: "tok-1", notes, rows: [built("Field 1"), ...GAP_ROWS.map(built)] },
        { id: "postpone", file: "postpone.md", group: "Business rules", pageKey: "main", status: "partial", origin: "engine",
          dispatched: "yes", agentNonce: "tok-2", notes: "", rows: [postponed("Rule — `A`"), postponed("Rule — `B`")] }] } });
  };
  const verdictLine = (r) => r.markdown.split("\n").find((l) => l.startsWith("**Verdict:**")) || "";
  const modelled = report();
  check("honest verdict: the modelled run — two re-asked premises, an existence check, a dropped-metadata note and three marked verifier gaps — reads ◐ PARTIAL with nothing blocking, not ⛔",
    () => modelled.verdictColour === "partial" && modelled.reasons.length === 0 && /◐ \*\*PARTIAL\*\* — 44\/47 confirmed · 3 verifier gaps/.test(verdictLine(modelled)),
    () => ({ colour: modelled.verdictColour, reasons: modelled.reasons, line: verdictLine(modelled) }));
  const unanswered = report({ decisionsText: DECISIONS.replace("- Re-asks: D3\n", "") });
  check("honest verdict: the same run with a false premise nobody re-asked is ⛔ NOT COMPLETE",
    () => unanswered.verdictColour === "red" && unanswered.reasons.some((x) => /1 machine-checked plan item MISSING/.test(x)),
    () => unanswered.reasons);
  const dropped = report({ notes: `${NOTES}- Dropped: the Classic row colours of the product history list (row 1).\n` });
  check("honest verdict: the same run with a Classic feature a builder dropped with no decision is ⛔ NOT COMPLETE, and only that line is named",
    () => dropped.verdictColour === "red" && dropped.reasons.length === 1 && /1 note line where a builder dropped/.test(dropped.reasons[0])
      && /row colours/.test(dropped.reasons[0]) && !/Existence check|designer metadata/.test(dropped.reasons[0]),
    () => dropped.reasons);
  const toolingExcuse = report({ notes: `${NOTES}- Row 1: the Classic print button. The button was dropped due to tooling limitations.\n` });
  const existenceOfRow = report({ notes: `${NOTES}- Existence check: row 1 has no Freedom counterpart.\n` });
  check("honest verdict: a Classic feature dropped \"due to tooling limitations\", and an existence check that claims no Freedom counterpart for a plan row, keep the same run ⛔ NOT COMPLETE",
    () => [toolingExcuse, existenceOfRow].every((r) => r.verdictColour === "red" && r.reasons.length === 1 && /1 note line where a builder dropped/.test(r.reasons[0])),
    () => ({ tooling: toolingExcuse.reasons, existence: existenceOfRow.reasons }));
  const pageFeature = report({ notes: `${NOTES}- Existence check: the Classic page print button has no Freedom counterpart.\n` });
  const pageLookup = report({ notes: `${NOTES}- Existence check: \`find-entity-schema\` \`OrderPage\` found no Freedom page schema of that name.\n` });
  check("honest verdict: an existence check whose \"page\" describes a Classic feature (\"the Classic page print button\") is a drop and keeps the run ⛔ NOT COMPLETE; one that names the lookup of the page or schema itself passes",
    () => pageFeature.verdictColour === "red" && pageFeature.reasons.length === 1 && /print button/.test(pageFeature.reasons[0])
      && pageLookup.verdictColour === "partial" && pageLookup.reasons.length === 0,
    () => ({ feature: pageFeature.reasons, lookup: pageLookup.reasons }));
  const lookupConfirmsFeature = report({ notes: `${NOTES}- Existence check: \`get-page\` confirmed the Classic print button has no Freedom counterpart.\n` });
  const lookupThenFeature = report({ notes: `${NOTES}- Existence check: \`list-pages\` package \`Work\` found no Freedom counterpart of \`OrderPage\`. The Classic print button has no Freedom counterpart.\n` });
  check("honest verdict: a leading lookup tool exempts only the page or schema existence claim — a lookup that \"confirmed\" a Classic feature has no counterpart, and a feature claim after the lookup in the same note, keep the run ⛔ NOT COMPLETE",
    () => [lookupConfirmsFeature, lookupThenFeature].every((r) => r.verdictColour === "red" && r.reasons.length === 1 && /print button/.test(r.reasons[0])),
    () => ({ confirms: lookupConfirmsFeature.reasons, followedBy: lookupThenFeature.reasons }));

  const pageNamedControl = report({ notes: `${NOTES}- Existence check: \`get-page\` \`OrderPage\` found no Freedom counterpart for \`PrintPage\`.\n` });
  check("honest verdict: a control whose name ends in `Page`, beside the page the lookup names, is a second identifier — the note is a drop and keeps the run ⛔ NOT COMPLETE",
    () => pageNamedControl.verdictColour === "red" && pageNamedControl.reasons.length === 1 && /PrintPage/.test(pageNamedControl.reasons[0]),
    () => pageNamedControl.reasons);
  // A pattern is the lookup's argument too: a concrete name beside it is its subject only when the pattern matches it
  // and the note says what kind of name it is (`… of the \`OrderPage\` page`) — a name ending in `Page` that the
  // pattern matches may be a control as well as a page.
  const patternControl = report({ notes: `${NOTES}- Existence check: \`list-pages\` \`OrderPage*\` found no Freedom counterpart for \`PrintPage\`.\n` });
  const patternPage = report({ notes: `${NOTES}- Existence check: \`list-pages\` \`Order*\` found no Freedom counterpart of the \`OrderPage\` page.\n` });
  const patternMatchedControl = report({ notes: `${NOTES}- Existence check: \`list-pages\` \`Order*\` found no Freedom counterpart of \`OrderPrintPage\`.\n` });
  check("honest verdict: a wildcard lookup (`Order*`) beside a control it matches (`OrderPrintPage`) but does not call a page is a drop and keeps the run ⛔ NOT COMPLETE",
    () => patternMatchedControl.verdictColour === "red" && patternMatchedControl.reasons.length === 1 && /OrderPrintPage/.test(patternMatchedControl.reasons[0]),
    () => patternMatchedControl.reasons);
  check("honest verdict: a wildcard lookup (`OrderPage*`) beside a control it does not match (`PrintPage`) is a drop and keeps the run ⛔ NOT COMPLETE; a page the pattern matches is the lookup's subject",
    () => patternControl.verdictColour === "red" && patternControl.reasons.length === 1 && /PrintPage/.test(patternControl.reasons[0])
      && patternPage.verdictColour === "partial" && patternPage.reasons.length === 0,
    () => ({ control: patternControl.reasons, page: patternPage.reasons }));
  const parenthesisedControl = report({ notes: `${NOTES}- Existence check: \`get-page\` \`OrderPage\` found no Freedom counterpart for (print button).\n` });
  check("honest verdict: a control named in parentheses beside a genuine page lookup is a drop and keeps the run ⛔ NOT COMPLETE",
    () => parenthesisedControl.verdictColour === "red" && parenthesisedControl.reasons.length === 1 && /print button/.test(parenthesisedControl.reasons[0]),
    () => parenthesisedControl.reasons);
  const backtickedControl = report({ notes: `${NOTES}- Existence check: \`list-pages\` package \`Work\` found no Freedom counterpart of \`PrintButton\`.
` });
  const schemaLookup = report({ notes: `${NOTES}- Existence check: \`find-entity-schema\` \`UsrOrder\` found no Freedom counterpart of the \`UsrOrder\` schema.
` });
  check("honest verdict: an existence check whose found-nothing target is a Classic control, even in backticks (`PrintButton`), keeps the run ⛔ NOT COMPLETE; a lookup of the schema itself passes",
    () => backtickedControl.verdictColour === "red" && backtickedControl.reasons.length === 1 && /PrintButton/.test(backtickedControl.reasons[0])
      && schemaLookup.verdictColour === "partial" && schemaLookup.reasons.length === 0,
    () => ({ control: backtickedControl.reasons, schema: schemaLookup.reasons }));

  // A stand-in's answer is a proxy's, never the user's: it approves no object-wide change.
  const viaLine = (via) => (via ? "- Via: " + via + "\n" : "");
  const listenerEntry = (via, decidedBy = "user") => `\n## D24 — Order numbering listener on the object\n- Kind: answer\n- Decided by: ${decidedBy}\n`
    + viaLine(via) + `- Asked: Number new orders with a server listener that applies to every insert?\n- Quote: "a"\n`
    + "- Approves: `mixed-navigation:Order`\n";
  const ANSWER_BOOK = "answer book row 12 (recommended option)";
  const fromBook = parseDecisionRecords(DECISIONS + listenerEntry(ANSWER_BOOK));
  const proxyLine = parseDecisionRecords(DECISIONS + listenerEntry("", "proxy"));
  const relayed = parseDecisionRecords(DECISIONS + listenerEntry("the user's answer, relayed from session local_0123"));
  check("honest verdict (proxy): an answer from an answer-book row reads `proxy` — `Decided by: user` beside a stand-in's `Via:` is a provenance issue — it is listed as decided without the user, and its `Approves:` approves nothing; an answer the user gave in another session and was relayed stays the user's",
    () => provenanceById(fromBook).D24?.decidedBy === "proxy" && provenanceById(proxyLine).D24?.decidedBy === "proxy"
      && provenanceIssues(fromBook).some((x) => x.key === "D24" && /`Via:` is not one of the forms that name the user's answer and its session .*, so the entry is `Decided by: proxy`/.test(x.problem))
      && provenanceIssues(proxyLine).some((x) => x.key === "D24" && /`Approves:` approves an object-wide change only on the user's own answer/.test(x.problem))
      && !provenanceIssues(proxyLine).some((x) => x.key === "D24" && /needs `Decided by: user`|needs `Quote:`/.test(x.problem))
      && [fromBook, proxyLine].every((recs) => !Object.keys(approvedObjectWide(recs)).length && !userAnswerIds(recs).has("D24")
        && orchestratorDecisions(recs).some((d) => d.id === "D24"))
      && provenanceById(relayed).D24?.decidedBy === "user" && approvedObjectWide(relayed)["mixed-navigation:Order"] === "D24",
    () => ({ book: provenanceIssues(fromBook), proxy: provenanceIssues(proxyLine), relayed: approvedObjectWide(relayed) }));
  const deciderUnder = (via) => provenanceById(parseDecisionRecords(DECISIONS + listenerEntry(via))).D24?.decidedBy;
  const standIns = ["the orchestrator picked the first option", "agent chose", "auto-answered",
    "session \"Migration rerun\", relayed to the build session (default option)",
    "the orchestrator's pick, relayed to the build session", "agent relayed the choice", "relayed from the orchestrator's pick",
    "session \"Migration rerun\" (local_0123), relayed to the build session",
    "the user's question, relayed from session local_0123, answered by the build agent",
    "user's question relayed from session local_0123; the agent answered",
    "the user's answer, relayed from session local_0123, then completed by the agent",
    "user session local_0123, question relayed, answered by the orchestrator",
    "user session", "user session local_session", "the user's answer, relayed", "the user's answer, relayed from session"];
  const users = ["", "user session local_0123", "user session `local_0123`.", "the user's answer, relayed from session local_0123",
    "The user's own answer relayed from user session local_0123"];
  check("honest verdict (proxy, fail closed): a `Via:` counts as the user's only when it is, in full, a form that names the user's answer and its session id — a relayed question an agent answered, a missing or digit-less session id, extra wording, a bare \"relayed\" and a relay that names a stand-in are a proxy's answer — while an answer given in the session (no `Via:`, with its `Quote:`) or relayed from the user stays the user's",
    () => standIns.every((v) => deciderUnder(v) === "proxy") && users.every((v) => deciderUnder(v) === "user"),
    () => Object.fromEntries([...standIns, ...users].map((v) => [v || "(no Via)", deciderUnder(v)])));
  const agentAnswered = parseDecisionRecords(DECISIONS + listenerEntry("the user's question, relayed from session local_0123, answered by the build agent"));
  check("honest verdict (proxy): a relayed user QUESTION that an agent answered approves no object-wide change, is listed as decided without the user and is a provenance issue under `Decided by: user`",
    () => provenanceById(agentAnswered).D24?.decidedBy === "proxy" && !Object.keys(approvedObjectWide(agentAnswered)).length
      && !userAnswerIds(agentAnswered).has("D24") && orchestratorDecisions(agentAnswered).some((d) => d.id === "D24")
      && provenanceIssues(agentAnswered).some((x) => x.key === "D24" && /`Via:` is not one of the forms that name the user's answer/.test(x.problem)),
    () => ({ decider: provenanceById(agentAnswered).D24, approved: approvedObjectWide(agentAnswered), issues: provenanceIssues(agentAnswered) }));
  // A proxy's answer closes nothing, re-asks nothing and is no user decision; the same entry from the user does all three.
  const closesEntry = (via, decidedBy = "user") => `\n## D25 — Amount rule built in the handler\n- Kind: answer\n- Decided by: ${decidedBy}\n`
    + viaLine(via) + "- Asked: Accept the Amount rule as built in the save handler?\n- Quote: \"yes\"\n- Closes: `main#business-rule:Amount`\n";
  const closesOf = (text) => closedRuleAttributes(parseDecisionRecords(DECISIONS + text)).map((c) => `${c.key}:${c.decision}`).join();
  const reAskBy = (from, to) => premisesOf(parseDecisionRecords(DECISIONS.replace("- Decided by: user\n- Asked: Correction of D3", from + to)))
    .find((p) => p.id === "D3")?.supersededBy ?? null;
  const decisionOf = (text, id) => userDecision(provenanceById(parseDecisionRecords(DECISIONS + text)), id);
  check("honest verdict (proxy): a proxy's answer closes no rule (`Closes:`), supersedes no premise (`Re-asks:`) and is no user decision — `Decided by: proxy` and a stand-in's `Via:` alike — while the same entry in the user's own words does all three",
    () => closesOf(closesEntry(ANSWER_BOOK)) === "" && closesOf(closesEntry("", "proxy")) === "" && closesOf(closesEntry("")) === "main#business-rule:Amount:D25"
      && reAskBy("- Decided by: proxy\n", "- Asked: Correction of D3") === null
      && reAskBy("- Decided by: user\n- Via: answer book row 7\n", "- Asked: Correction of D3") === null
      && reAskBy("- Decided by: user\n", "- Asked: Correction of D3") === "D7"
      && decisionOf(listenerEntry(ANSWER_BOOK), "D24") === null && decisionOf(listenerEntry("", "proxy"), "D24") === null
      && decisionOf(listenerEntry(""), "D24")?.quote === "a",
    () => ({ closes: [closesOf(closesEntry(ANSWER_BOOK)), closesOf(closesEntry(""))], reAsk: reAskBy("- Decided by: proxy\n", "- Asked: Correction of D3") }));
  const LISTENER_NOTE ="- Object-wide (row 1): a server listener numbers every new Order, from any source — per D24\n";
  const withLog = (text, notes) => { fs.writeFileSync(path.join(tmp, "decisions.md"), text); return report({ notes: `${NOTES}${notes}` }); };
  const bookRun = withLog(DECISIONS + listenerEntry(ANSWER_BOOK), LISTENER_NOTE);
  const userRun = withLog(DECISIONS + listenerEntry(""), LISTENER_NOTE);
  // A drop is approved only by the user's own answer that approves leaving that feature out — `Approves: omit:<feature>`,
  // the feature as the note names it. A title, the question or the words of the answer approve nothing on their own.
  const printEntry = (title, quote, { by = "user", omits = null } = {}) => `\n## D30 — ${title}\n- Kind: answer\n`
    + `- Decided by: ${by}\n- Asked: Port the Classic print button to Freedom?\n- Quote: "${quote}"\n`
    + (omits ? `- Approves: omit:${omits}\n` : "");
  const PRINT_DROP = "- The Classic print button was dropped. See D30.\n";
  const dropUnder = (title, quote, opts) => withLog(DECISIONS + printEntry(title, quote, opts), PRINT_DROP);
  const dropCases = {
    unrelated: dropUnder("Keep the Classic approval process", "keep it"),
    opposite: dropUnder("Migrate the Classic print button to Freedom", "migrate it"),
    titleSaysDrop: dropUnder("Drop the Classic print button", "No, migrate it"),
    answerSkipsAnother: dropUnder("Print button", "Keep it, but skip exporting reports", { omits: "exporting reports" }),
    wordsOnly: dropUnder("The Classic print button is not ported", "drop it"),
    byProxy: dropUnder("The Classic print button is not ported", "drop it", { by: "proxy", omits: "print button" }),
  };
  const approvedDrop = dropUnder("Print button", "yes, leave it out", { omits: "print button" });
  const approvedTicked = dropUnder("Print button", "drop it", { omits: "`Print Button`" });
  fs.writeFileSync(path.join(tmp, "decisions.md"), DECISIONS);
  check("honest verdict: a drop citing an unrelated decision, the opposite decision, a title that says drop over an answer that refuses, an answer that omits another feature, an answer with no `Approves: omit:` line or a proxy's answer keeps the run ⛔ NOT COMPLETE and names the line",
    () => Object.values(dropCases).every((r) => r.verdictColour === "red" && r.reasons.some((x) => /print button was dropped/.test(x))),
    () => Object.fromEntries(Object.entries(dropCases).map(([k, r]) => [k, r.reasons])));
  check("honest verdict: the user's own answer with `Approves: omit:<feature>` for the feature the note drops approves the drop — the run reads ◐ PARTIAL",
    () => approvedDrop.verdictColour === "partial" && approvedDrop.reasons.length === 0
      && approvedTicked.verdictColour === "partial" && approvedTicked.reasons.length === 0,
    () => ({ approved: approvedDrop.reasons, ticked: approvedTicked.reasons }));
  check("honest verdict (proxy): an object-wide change the builder cites an answer-book answer for stays unapproved and keeps the run ⛔ NOT COMPLETE; the user's own answer approves it and the run reads ◐ PARTIAL",
    () => bookRun.verdictColour === "red" && bookRun.reasons.some((x) => /1 object-wide change without a recorded decision/.test(x))
      && /⚠ no answer of the user's cited/.test(bookRun.markdown) && /## Decided without you \(1\)/.test(bookRun.markdown)
      && userRun.verdictColour === "partial" && /\*\*D24\*\* — Order numbering listener/.test(userRun.markdown),
    () => ({ book: bookRun.reasons, user: userRun.reasons }));
  fs.rmSync(tmp, { recursive: true, force: true });
}
