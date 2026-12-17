// NO SILENT DROPS. A Classic feature reaches the build as a task row or a person's recorded decision, never as a
// builder's note. Four cases, each from `fixtures/silent-drops/`:
//   1. a re-added "Edit selected records" menu item is a plan row and a ⚠ Confirm item, and a builder note that drops
//      it (or claims Freedom has no equivalent without naming what was checked) keeps the run from completing;
//   2. a row highlight is a ⚠ Confirm item with its own checklist row, and a plan row left without one fails `--verify`;
//   3. a per-row lock on row actions is discovered as a plan row and asked;
//   4. a question that states a Classic fact cites the Classic source, and a judge's ruling on it gates `--verify`.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scanDetailFeatures, checklistOpts, BULK_EDIT_ITEM } from "../../skills/classic-to-freedom-migration/engine/migrate.mjs";
import { checklistGroups, resolveVk, renderVerify, detailFeatureRows, detailFeatureQuestions, verifyRowKey, DETAIL_FEATURE_KIND } from "../../skills/classic-to-freedom-migration/engine/designspec.mjs";
import { parseDecisionRecords, provenanceIssues, premisesOf } from "../../skills/classic-to-freedom-migration/engine/directives.mjs";
import { builderDropReasons, renderFinalReport } from "../../skills/classic-to-freedom-migration/engine/report.mjs";
import os from "node:os";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(DIR, "fixtures", "silent-drops");
const read = (f) => fs.readFileSync(path.join(FIX, f), "utf8");

// A record page with one tab holding the two related lists.
const PAGE = `define("OrderPage",[],function(){return{entitySchemaName:"X",details:{`
  + `History:{schemaName:"ProductHistoryDetail",entitySchemaName:"ProductLine",filter:{detailColumn:"Order",masterColumn:"Id"}},`
  + `Products:{schemaName:"ProductsDetail",entitySchemaName:"ProductLine",filter:{detailColumn:"Order",masterColumn:"Id"}}},diff:[`
  + `{operation:"insert",name:"T",parentName:"Tabs",propertyName:"tabs",values:{itemType:15,isTab:true}},`
  + `{operation:"insert",name:"History",parentName:"T",propertyName:"items",values:{itemType:2}},`
  + `{operation:"insert",name:"Products",parentName:"T",propertyName:"items",values:{itemType:2}}]};});`;

export function runSilentDropsChecks({ check, runMigration, CLEAN_SEED, FULL_SIGNALS, docPlanMeta }) {
  const manifest = { entity: "X", seed: CLEAN_SEED, schemas: [{ pkg: "P", body: PAGE }],
    detailSchemas: { ProductHistoryDetail: { body: read("ProductHistoryDetail.js"), editPage: false },
      ProductsDetail: { body: read("ProductsDetail.js"), editPage: false } },
    planMeta: docPlanMeta, signals: FULL_SIGNALS };
  const r = runMigration(manifest);
  const cs = r.changeSet;
  const asked = (cs.needsDecision || []).filter((n) => n.kind === DETAIL_FEATURE_KIND);
  const askedItem = (re) => asked.find((n) => re.test(n.item));
  const rows = detailFeatureRows(cs);
  const groups = checklistGroups(r, checklistOpts(manifest));
  const confirmRows = groups.filter((g) => g.title.startsWith("⚠ Confirm worklist")).flatMap((g) => g.rows);
  const confirmRow = (re) => confirmRows.find((x) => x.confirm?.kind === DETAIL_FEATURE_KIND && re.test(x.confirm.item));

  // 1 — bulk edit
  const products = scanDetailFeatures(read("ProductsDetail.js"));
  check("silent drops (bulk edit): a menu item rebuilt around `editSelectedRecords` is discovered as the tools-menu item \"Edit selected records\", once",
    () => products.toolsMenu.added.filter((i) => i === BULK_EDIT_ITEM).length === 1, () => products.toolsMenu);
  check("silent drops (bulk edit): it is a plan row that names its ⚠ Confirm item, a `detail-feature` question in product words, and a checklist row of its own",
    () => rows.some((x) => x[1] === `Tools menu: + ${BULK_EDIT_ITEM}` && /decide in ⚠ Confirm `\[detail-feature\] ProductsDetail · Tools menu: \+ Edit selected records`/.test(x[3]))
      && /offers 'Edit selected records' in its menu in Classic\. Decide: add the same action to the Freedom list, or Won't do/.test(askedItem(/Edit selected records/)?.reason || "")
      && !!confirmRow(/Edit selected records/)?.id,
    () => ({ rows: rows.filter((x) => /Tools menu/.test(x[1])), asked, confirm: confirmRows.map((x) => x.confirm) }));

  // 2 — row highlight
  check("silent drops (row highlight): a row colour is a ⚠ Confirm item and an evidence row in the checklist, so a build task owns it",
    () => !!askedItem(/^ProductHistoryDetail · Row styling$/) && confirmRow(/Row styling/)?.vk?.type === "evidence",
    () => ({ asked, confirm: confirmRows.map((x) => x.confirm) }));
  const stripped = { ...r, changeSet: { ...cs, needsDecision: cs.needsDecision.filter((n) => !(n.kind === DETAIL_FEATURE_KIND && /Row styling/.test(n.item))) } };
  const unrouted = checklistGroups(stripped, checklistOpts(manifest)).flatMap((g) => g.rows).filter((x) => x.vk?.type === "unrouted");
  const verdict = unrouted[0] ? resolveVk(unrouted[0].vk, {}) : [];
  check("silent drops (row highlight): a plan row that asks for a decision but has no ⚠ Confirm item is a row `--verify` reads ❌ MISSING",
    () => unrouted.length === 1 && /Row styling/.test(unrouted[0].vk.item) && verdict[0] === "❌ MISSING" && verdict[2] === "missing",
    () => ({ unrouted, verdict }));
  check("silent drops (row highlight, anti-vacuity): the routed plan has no unrouted row",
    () => !groups.flatMap((g) => g.rows).some((x) => x.vk?.type === "unrouted"));

  // 3 — per-row lock
  const history = scanDetailFeatures(read("ProductHistoryDetail.js"));
  check("silent drops (row lock): the Copy and Delete getters bound to a per-row `Enabled`, and an active-row hook that sets state, are a per-row lock",
    () => history.rowLock.map((l) => `${l.action}:${l.member}`).join("|")
      === "Copy:getCopyRecordMenuItem|Delete:getDeleteRecordMenuItem|the actions on the selected row:onActiveRowChange",
    () => history.rowLock);
  check("silent drops (row lock): the lock is a plan row and a ⚠ Confirm item with its own checklist row",
    () => rows.some((x) => x[1] === "Row lock" && /getCopyRecordMenuItem/.test(x[2]) && /decide in ⚠ Confirm/.test(x[3]))
      && !!askedItem(/Row lock/) && !!confirmRow(/Row lock/),
    () => ({ rows: rows.filter((x) => x[1] === "Row lock"), asked }));
  const switchedOff = scanDetailFeatures(`define("D",[],function(){return{methods:{getCopyRecordMenuItem:Terrasoft.emptyFn,
    onActiveRowChange:function(){this.callParent(arguments);}}};});`);
  check("silent drops (row lock, anti-vacuity): a getter switched off for every row and an active-row hook that sets nothing are no per-row lock",
    () => switchedOff.rowLock.length === 0, () => switchedOff.rowLock);

  // 4 — decision premises
  const records = parseDecisionRecords(read("decisions.md"));
  const issues = provenanceIssues(records);
  check("silent drops (premise): a question that states a Classic fact with no `Classic source:` is a provenance issue; a question that states none is not",
    () => issues.some((x) => x.key === "D4" && /Classic source:/.test(x.problem)) && !issues.some((x) => x.key === "D5"),
    () => issues);
  const cited = parseDecisionRecords(read("decisions.md").replace("- Quote: \"19 accept",
    "- Classic source: reads/04-bundle-child-product.json — Amount is a MultiCurrencyEdit (PrimaryAmount, Currency, CurrencyRate)\n- Quote: \"19 accept"));
  check("silent drops (premise): with the Classic source cited, the issue is gone and the premise is listed with its source",
    () => !provenanceIssues(cited).some((x) => x.key === "D4")
      && premisesOf(cited).map((p) => `${p.id}:${/MultiCurrencyEdit/.test(p.source)}`).join(",") === "D4:true",
    () => premisesOf(cited));
  const run4 = runMigration(manifest, { decisionRecords: cited });
  const opts4 = checklistOpts(manifest, { decisionRecords: cited });
  const premiseRow = (built) => renderVerify(run4, opts4, built).rows.find((x) => x.group === "Decision premises");
  const pages = { main: { viewConfig: { items: [] } } };
  const unjudged = premiseRow({ pages });
  const rejected = premiseRow({ pages, judge: { "premise:D4": { convincing: false, why: "the Classic Amount is a multi-currency editor" } } });
  const upheld = premiseRow({ pages, judge: { "premise:D4": { convincing: true } } });
  const orphans = renderVerify(run4, opts4, { pages, judge: { "premise:D4": { convincing: true } } }).orphans;
  check("silent drops (premise): `--verify` holds the premise to a judge — unjudged is ⚠, a false premise is ❌ MISSING asking the question again, a true one is ✅",
    () => unjudged?.outcome === "unverified" && rejected?.outcome === "missing" && /ask `D4` again/.test(rejected?.evidence || "")
      && /multi-currency editor/.test(rejected?.evidence || "") && upheld?.outcome === "ok" && !orphans.includes("premise:D4"),
    () => ({ unjudged, rejected, upheld, orphans }));

  const uncited = runMigration(manifest, { decisionRecords: records });
  const uncitedOpts = checklistOpts(manifest, { decisionRecords: records });
  const uncitedRow = renderVerify(uncited, uncitedOpts, { pages, judge: { "premise:D4": { convincing: true } } }).rows.find((x) => x.group === "Decision premises");
  check("silent drops (premise): a question with no `Classic source:` is ❌ MISSING in `--verify`, even with a judge's `convincing: true`",
    () => uncitedRow?.outcome === "missing" && /Classic source:/.test(uncitedRow?.evidence || ""), () => uncitedRow);
  const premiseRowsOf = (scopePageKey) => renderVerify(run4, { ...opts4, scopePageKey }, { pages }).rows.filter((x) => x.group === "Decision premises").length;
  const sweep = renderVerify(run4, opts4, { pages });
  check("silent drops (premise): the premise rows are the run's — only the unscoped sweep carries them, and they count toward its verdict but never a page's open rows (no builder repair round)",
    () => premiseRowsOf(undefined) === 1 && premiseRowsOf("main") === 0 && premiseRowsOf("child:ProductLine") === 0
      && !sweep.complete && !Object.values(sweep.pages).some((p) => p.openRows.some((x) => /Decision `D4`/.test(x.deliverable))),
    () => ({ unscoped: premiseRowsOf(undefined), main: premiseRowsOf("main"), pages: Object.keys(sweep.pages) }));
  const premiseLabel = sweep.rows.find((x) => x.group === "Decision premises")?.deliverable;
  const notHidden = renderVerify(run4, opts4, { pages }, new Set([verifyRowKey("main", premiseLabel)]));
  check("silent drops (premise): a task's recorded decision does not close a premise row — only the judge's ruling does",
    () => notHidden.rows.some((x) => x.group === "Decision premises" && x.outcome === "unverified") && !notHidden.decided.some((x) => x.deliverable === premiseLabel),
    () => notHidden.decided);
  const ukrainian = parseDecisionRecords("## D9 — Поле суми\n- Kind: answer\n- Decided by: user\n- Asked: У класичній картці сума не має валюти. Залишити так?\n- Quote: \"так\"\n");
  check("silent drops (premise): a question that states a Classic fact in Ukrainian is a premise too",
    () => premisesOf(ukrainian).map((p) => p.id).join() === "D9" && provenanceIssues(ukrainian).some((x) => x.key === "D9" && /Classic source:/.test(x.problem)),
    () => premisesOf(ukrainian));

  // the questions are the user's to read
  check("silent drops (questions): a detail-feature question names no Classic member and no tool — those stay in the plan row's Classic cell",
    () => asked.length === 3 && asked.every((n) => !/`|get-component-info|prepareResponseCollectionItem|customStyle|onActiveRowChange|getCopyRecordMenuItem/.test(n.reason))
      && /allows Copy, Delete and the actions on the selected row only on some rows/.test(askedItem(/Row lock/).reason),
    () => asked.map((n) => n.reason));

  // the other ⚠ rows of the table reach a question too
  const unreadableMenu = { ...manifest, detailSchemas: { ...manifest.detailSchemas,
    ProductsDetail: { body: `define("ProductsDetail",[],function(){return{entitySchemaName:"ProductLine",methods:{addToolsButtonMenuItems:Ext.emptyFn.bind(null)}}});`, editPage: false } } };
  const um = runMigration(unreadableMenu);
  const umRows = detailFeatureRows(um.changeSet).filter((x) => x[0] === "ProductsDetail");
  check("silent drops (routing): an unreadable tools-menu override is a `detail-feature` question, and its plan row names it",
    () => um.changeSet.needsDecision.some((n) => n.kind === DETAIL_FEATURE_KIND && n.item === "ProductsDetail · Tools menu")
      && umRows.some((x) => x[1] === "Tools menu" && /decide in ⚠ Confirm `\[detail-feature\] ProductsDetail · Tools menu`/.test(x[3])),
    () => ({ rows: umRows, asked: um.changeSet.needsDecision.filter((n) => n.kind === DETAIL_FEATURE_KIND) }));
  const unbundled = runMigration({ ...manifest, detailSchemas: { ProductHistoryDetail: manifest.detailSchemas.ProductHistoryDetail } });
  const ubRow = detailFeatureRows(unbundled.changeSet).find((x) => x[0] === "ProductsDetail");
  check("silent drops (routing): a detail whose schema was not bundled names the `detail-editability` question that holds it",
    () => /⚠ Confirm `\[detail-editability\] ProductsDetail`/.test(ubRow?.[3] || "")
      && unbundled.changeSet.needsDecision.some((n) => n.kind === "detail-editability" && n.item === "ProductsDetail"),
    () => ubRow);
  const unplaced = { ...cs, details: cs.details.map((d) => ({ ...d, unplaced: true })), needsDecision: [] };
  check("silent drops (routing): an unplaced detail's questions wait for its approval — its rows name no item and no unrouted row is raised",
    () => detailFeatureRows(unplaced).filter((x) => /decided once the detail is approved/.test(x[3])).length === 3
      && !checklistGroups({ ...r, changeSet: unplaced }, checklistOpts(manifest)).flatMap((g) => g.rows).some((x) => x.vk?.type === "unrouted"));

  // discovery stays narrow
  const copiedGetter = scanDetailFeatures(`define("D",[],function(){return{methods:{getCopyRecordMenuItem:function(){return this.getButtonMenuItem({
    Caption:{bindTo:"Resources.Strings.MyCopy"},Click:{bindTo:"copyRecord"},Enabled:{bindTo:"isSingleSelected"}});}}};});`);
  check("silent drops (row lock, anti-vacuity): a row-action getter that keeps the standard selection binding for `Enabled` is no per-row lock",
    () => copiedGetter.rowLock.length === 0, () => copiedGetter.rowLock);
  const unrelatedHook = scanDetailFeatures(`define("D",[],function(){return{methods:{
    onActiveRowChange:function(id){this.callParent(arguments);this.set("ActiveRecordId",id);},
    getDeleteRecordMenuItem:function(){return this.getButtonMenuItem({Click:{bindTo:"deleteRecords"},Enabled:true});}}};});`);
  check("silent drops (row lock, anti-vacuity): an active-row hook setting state no row action binds, and a constant `Enabled`, are no per-row lock",
    () => unrelatedHook.rowLock.length === 0, () => unrelatedHook.rowLock);
  const conditional = scanDetailFeatures(`define("D",[],function(){return{methods:{isMultiSelectVisible:function(){return this.get("CanEdit");}}};});`);
  const conditionalQ = detailFeatureQuestions({ detailSchema: "D", features: conditional });
  check("silent drops (routing): a conditional multi-select is a `detail-feature` question in product words",
    () => conditionalQ.length === 1 && conditionalQ[0].feature === "Multi-select" && /select several rows only in some cases/.test(conditionalQ[0].reason),
    () => conditionalQ);
  const decidedRow = confirmRow(/Row styling/);
  const decidedVerify = renderVerify(r, checklistOpts(manifest), { pages }, new Set([verifyRowKey("main", decidedRow.label)]));
  check("silent drops (routing): a recorded decision closes the detail-feature row and raises no unrouted row",
    () => decidedVerify.decided.some((x) => x.deliverable === decidedRow.label) && !decidedVerify.rows.some((x) => x.vkType === "unrouted"),
    () => ({ decided: decidedVerify.decided, unrouted: decidedVerify.rows.filter((x) => x.vkType === "unrouted") }));
  const commented = scanDetailFeatures(`define("D",[],function(){return{methods:{init:function(){/* this.editSelectedRecords(); */ this.callParent(arguments);}}};});`);
  const hiddenBulk = scanDetailFeatures(`define("D",[],function(){return{methods:{getEditSelectedRecordsMenuItem:Terrasoft.emptyFn}};});`);
  check("silent drops (bulk edit, anti-vacuity): a mention in a comment and a bulk-edit member switched off offer no bulk edit",
    () => !commented.toolsMenu.added.includes(BULK_EDIT_ITEM) && !hiddenBulk.toolsMenu.added.includes(BULK_EDIT_ITEM),
    () => ({ commented: commented.toolsMenu, hidden: hiddenBulk.toolsMenu }));
  const viaGetter = scanDetailFeatures(`define("D",[],function(){return{methods:{
    addToolsButtonMenuItems:function(m){this.callParent(arguments);m.addItem(this.getEditSelectedRecordsMenuItem());},
    getEditSelectedRecordsMenuItem:function(){return this.getButtonMenuItem({Click:{bindTo:"editSelectedRecords"}});}}};});`);
  check("silent drops (bulk edit): a bulk-edit item added through its own getter is one item, not the getter and the item",
    () => viaGetter.toolsMenu.added.join("|") === BULK_EDIT_ITEM, () => viaGetter.toolsMenu.added);

  // the builder's notes
  const decisions = new Map([["D5", "Refresh button"], ["D6", "Order status lock on product lines"]]);
  const omissions = new Map([["D5", new Set(["refresh button"])], ["D6", new Set(["copy and delete lock"])]]);
  const reasons = builderDropReasons([{ file: "task-main-page-build.md", notes: read("builder-notes.md") }], decisions, omissions);
  check("silent drops (builder): a drop citing an unrelated decision, a drop citing none and a no-equivalent claim with no `Checked (row N)` each keep the run from completing",
    () => reasons.length === 1 && reasons[0].startsWith("3 note lines") && /see D5/.test(reasons[0]) && /Dropped/.test(reasons[0]) && /per-row lock/.test(reasons[0]),
    () => reasons);
  check("silent drops (builder, anti-vacuity): a drop citing the decision about it, a negated drop, a wrapped `Decision needed` question and a claim backed by `Checked (row N)` are no drop",
    () => !/D6 task/.test(reasons[0] || "") && !/Nothing was dropped/.test(reasons[0] || "") && !/Decision needed/.test(reasons[0] || "")
      && !/or Won.t do/.test(reasons[0] || "") && !/Row 9/.test(reasons[0] || "") && !/stale duplicate import/.test(reasons[0] || ""),
    () => reasons);

  // A `Checked (row N)` line in another task of the run covers the same plan item: `row N` is the writing task's own
  // row number, so it is read through that task's row table and matched by page + row label.
  const claimRows = Array.from({ length: 11 }, (_, i) => ({ label: i === 10 ? "Post-save handler onSaved" : `Plan item ${i + 1}` }));
  const claimTask = { file: "task-main-page-build.md", pageKey: "main", rows: claimRows,
    notes: "- Row 11: Freedom has no equivalent of the Classic onSaved hook (shared/C01).\n" };
  const checkTask = (over = {}) => ({ file: "task-repair-round1-main-missing.md", pageKey: "main", kind: "repair", repairRound: 1,
    rows: [{ label: "Plan item 3" }, { label: "Post-save handler onSaved" }],
    notes: "- Checked (row 2): `get-guidance` page-handlers — no request runs after a record is saved.\n", ...over });
  const dropsOver = (...tasks) => builderDropReasons(tasks, decisions, omissions);
  check("silent drops (checked in another task): a no-equivalent claim whose plan item a later task's `Checked` line covers, under that task's own row number, is no drop",
    () => dropsOver(claimTask, checkTask()).length === 0, () => dropsOver(claimTask, checkTask()));
  // A row filed under its own page (a whole-run task) is keyed by that page, not the task's.
  const rowFiled = checkTask({ pageKey: "run", rows: [{ label: "Plan item 3" }, { label: "Post-save handler onSaved", pageKey: "main" }] });
  check("silent drops (checked in another task): a `Checked` line on a row filed under the claim's page clears it, whatever page its task carries",
    () => dropsOver(claimTask, rowFiled).length === 0, () => dropsOver(claimTask, rowFiled));
  // `Checked (row N of <task>)` answers a claim under the claiming task's own row number, so it needs no row for it in
  // the writing task. The task is named by its id or its file name.
  const claimById = { ...claimTask, id: "893bbdc7" };
  const checkOf = (ref) => checkTask({ id: "b3c02010", notes: `- Checked (row 11 of ${ref}): \`get-guidance\` page-handlers — no post-save request.\n` });
  for (const ref of ["893bbdc7", "task 893bbdc7", "`893bbdc7`", "task-main-page-build.md", "task-main-page-build"]) {
    const found = dropsOver(claimById, checkOf(ref));
    check(`silent drops (checked in another task): a \`Checked (row 11 of ${ref})\` line clears row 11 of the task it names`, () => found.length === 0, () => found);
  }
  const restated = checkTask({ id: "b3c02010", notes: "- Checked (row 11 of 893bbdc7): `get-guidance` page-handlers — no post-save request.\n- Row 11 of 893bbdc7: Freedom has no equivalent of the Classic onSaved hook, as checked above.\n" });
  check("silent drops (checked in another task): the checking task may restate the claim with the row and the task it names",
    () => dropsOver(claimById, restated).length === 0, () => dropsOver(claimById, restated));
  const restatedBare = (claim) => ({ ...restated, notes: `- Checked (row 11 of 893bbdc7): \`get-guidance\` page-handlers — no post-save request.\n- Row 11: ${claim}\n` });
  // The writing task has a check of its own for row 1, about another plan item.
  const ownCheckOfRow1 = (ref) => checkTask({ id: "b3c02010", notes: `- Checked (row 1): \`get-component-info crt.Button\` — a caption only.\n- Row 1 of ${ref}: Freedom has no equivalent of the Classic onSaved hook.\n` });
  for (const words of ["the plan", "pre-existing handlers", "2-column layout", "v2"]) {
    const found = dropsOver(ownCheckOfRow1(words));
    check(`silent drops (checked in another task): \`Row 1 of ${words}\` names no task, so it reads the writing task's own row`, () => found.length === 0, () => found);
  }
  const ofUnknownRow = { ...checkOf("893bbdc7"), notes: "- Checked (row 12 of 893bbdc7): `get-guidance` page-handlers — no post-save request.\n- Row 12: Freedom has no equivalent of the Classic onSaved hook.\n" };
  const droppedIn = (ref) => ({ ...checkOf(ref), notes: `- Checked (row 11 of ${ref}): the Classic print button was dropped.\n` });
  const restatedByTask = (ref, checkedRow = 11) => ({ ...checkTask({ id: "b3c02010" }), rows: claimRows.map((row, i) => (i === 10 ? { label: "Archive tab" } : row)),
    notes: `- Checked (row ${checkedRow} of 893bbdc7): \`get-guidance\` page-handlers — no post-save request.\n- Row 11 of ${ref}: Freedom has no equivalent of the Classic onSaved hook.\n` });
  for (const ref of ["893bbdc7", "task `893bbdc7`", "task-main-page-build.md"]) {
    const found = dropsOver(claimById, restatedByTask(ref));
    check(`silent drops (checked in another task): a claim on \`Row 11 of ${ref}\` is read as that task's row, whatever row 11 the writing task has`, () => found.length === 0, () => found);
  }
  for (const { what, tasks, count = 1 } of [
    { what: "a restated claim that names no task, on a row the writing task does not have", tasks: [claimById, restatedBare("Freedom has no equivalent of the Classic onSaved hook.")] },
    { what: "a bare claim about another feature, under the number of the row checked in the named task", tasks: [claimById, restatedBare("Freedom has no equivalent of the Classic print button.")] },
    { what: "a claim on a row of a task that is not in the run, beside the writing task's own check of that row number", tasks: [ownCheckOfRow1("task-missing.md")] },
    { what: "a claim on a row of a task id that is not in the run, beside the writing task's own check of that row number", tasks: [ownCheckOfRow1("0f29a720")] },
    { what: "a restated claim on a row neither the writing task nor the task it names has", tasks: [{ ...claimById, notes: "" }, ofUnknownRow] },
    { what: "a drop written on a `Checked (row N of <task>)` line that names no task of the run", tasks: [{ ...claimById, notes: "" }, droppedIn("0f29a720")] },
    { what: "a claim on a named task's row that no `Checked` line covers", tasks: [claimById, restatedByTask("893bbdc7", 3)] , count: 2 },
    { what: "a claim on `Row N of` words that name no task, on a row the writing task has", tasks: [claimById, restatedByTask("the list")] },
    { what: "a checking task's own claim on a row it has, under the number of the row it checked elsewhere", tasks: [claimById, { ...checkOf("893bbdc7"),
      rows: claimRows.map((row, i) => (i === 10 ? { label: "Archive tab" } : row)), notes: restatedBare("Freedom has no equivalent of the Classic onSaved hook.").notes }] },
    { what: "a drop written on a `Checked (row N of <task>)` line whose task has no such row", tasks: [{ ...claimById, notes: "", rows: claimRows.slice(0, 1) }, droppedIn("893bbdc7")] },
    { what: "a `Checked (row N of <task>)` naming no task of the run", tasks: [claimById, checkOf("0f29a720")] },
    { what: "a `Checked (row N of <task>)` naming another task of the run", tasks: [claimById, checkOf("b3c02010")] },
    { what: "a `Checked (row N of <task>)` naming another row of the claiming task", tasks: [claimById, checkTask({ notes: "- Checked (row 3 of 893bbdc7): `get-guidance` page-handlers — no post-save request.\n" })] },
    { what: "the claiming task's own `Checked (row N of <task>)` about a row of another task", tasks: [{ ...claimById,
      notes: claimTask.notes + "- Checked (row 11 of b3c02010): `get-guidance` page-handlers — no post-save request.\n" }, checkTask({ id: "b3c02010", notes: "" })] },
    { what: "a `Checked (row N of <task>)` with nothing after it", tasks: [claimById, checkTask({ notes: "- Checked (row 11 of 893bbdc7):\n" })] },
    { what: "the claim with no `Checked` line anywhere in the run", tasks: [claimTask] },
    { what: "a later task with no `Checked` line for the claim's plan item", tasks: [claimTask, checkTask({ notes: "- Built the handler rows.\n" })] },
    { what: "a `Checked` line on another plan item of the later task", tasks: [claimTask, checkTask({ notes: "- Checked (row 1): `get-component-info crt.Button` — a caption only.\n" })] },
    { what: "a `Checked` line on a row with the same label on another page", tasks: [claimTask, checkTask({ pageKey: "other" })] },
    { what: "a `Checked` line whose row is filed under another page in a task of the same page", tasks: [claimTask, checkTask({ rows: [{ label: "Plan item 3" }, { label: "Post-save handler onSaved", pageKey: "other" }] })] },
    { what: "the claiming task's own `Checked` line on another row number of the same plan item", tasks: [{ ...claimTask,
      rows: claimRows.map((row, i) => (i === 2 ? { label: "Post-save handler onSaved" } : row)),
      notes: claimTask.notes + "- Checked (row 3): `get-guidance` page-handlers — no post-save request.\n" }] },
    { what: "a `Checked (row N)` naming a row its own task does not have", tasks: [claimTask, checkTask({ notes: "- Checked (row 11): `get-guidance` page-handlers — no post-save request.\n" })] },
  ]) {
    const found = dropsOver(...tasks);
    check(`silent drops (checked in another task, anti-vacuity): ${what} still keeps the run from completing`, () => found.length === 1, () => found);
    check(`silent drops (checked in another task, anti-vacuity): ${what} is counted as ${count} note line(s)`, () => !!found[0]?.startsWith(`${count} note line`), () => found);
  }

  // A builder's summary line may name rows a decision already closed: their won't-do is the person's decision, not a
  // drop. Each row number is read through the writing task's own row table; every clause that holds a drop word must
  // name rows, all of them closed `wont-do` / `postponed` / `not-applicable`. A row in another clause may also be built,
  // never one the task has not recorded or has no row for.
  const decidedRun = new Map([...decisions, ["D11", "Legacy print action"], ["D12", "Archive tab"]]);
  const tableOf = (n, closed = {}) => Array.from({ length: n }, (_, i) => ({ label: `Plan item ${i + 1}`, outcomeKind: closed[i + 1] || "built" }));
  const summaryTask = (rows, notes) => ({ file: "task-main-page-build.md", pageKey: "main", rows, notes });
  const dropsIn = (rows, notes) => builderDropReasons([summaryTask(rows, notes)], decidedRun, omissions);
  const closedRows = (from, to) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [from + i, "wont-do"]));
  const builtWithBoundary = tableOf(54, { 8: "wont-do", 54: "not-applicable" });
  const builtWithRange = tableOf(21, { 10: "wont-do", 20: "not-applicable", 21: "not-applicable" });
  for (const { what, rows, notes } of [
    { what: "a summary naming one won't-do row and one boundary row", rows: builtWithBoundary,
      notes: "- 52 rows built; row 8 stays won't-do (D11, pre-filled); row 54 is the plan's boundary.\n" },
    { what: "a summary naming a won't-do row and a range of boundary rows inside parentheses", rows: builtWithRange,
      notes: "- 18 rows built (row 10 is D12 won't-do; rows 20-21 are the plan's boundary). The rest is checked on the stand.\n" },
    { what: "a list of postponed and won't-do rows", rows: tableOf(9, { 3: "wont-do", 5: "postponed", 7: "wont-do" }),
      notes: "- Rows 3, 5 and 7 stay won't-do or postponed per D11.\n" },
    { what: "an en-dash range of won't-do rows", rows: tableOf(6, { 2: "wont-do", 3: "wont-do", 4: "wont-do" }),
      notes: "- Rows 2–4: won't do (D12).\n" },
    { what: "a range and a list in one reference", rows: tableOf(9, { 2: "wont-do", 3: "wont-do", 4: "wont-do", 6: "postponed", 8: "wont-do" }),
      notes: "- Rows 2 - 4, 6 and 8 stay won't-do or postponed (D12).\n" },
    { what: "a list with a range after `and`", rows: tableOf(6, { 1: "wont-do", 3: "wont-do", 4: "postponed", 5: "wont-do" }),
      notes: "- Dropped Classic rows 1 and 3–5 (D12).\n" },
    { what: "a bold sentence naming the built rows, before the sentence about the decided ones", rows: tableOf(17, closedRows(3, 13)),
      notes: "**Rows 1, 2, 14–17 built on `Orders_ListPage` (parent ListPageV3Template).** Rows 3–13 were already closed by D11 (wont-do) and D12 (postponed); left as they were.\n" },
    { what: "a list of decided rows explained in brackets that end with a full stop", rows: tableOf(17, closedRows(3, 13)),
      notes: "- Rows 3–13 (tabs, buttons, etc.) stay won't-do (D11).\n" },
    { what: "a list of decided rows explained with an abbreviation", rows: tableOf(17, closedRows(3, 13)),
      notes: "- Rows 3–13 (tabs, buttons, e.g. the grid bar, i.e. list settings) stay won't-do (D11).\n" },
    { what: "a built row in a clause with no drop word", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 12 is built on the form page.\n" },
    { what: "a built row in a clause that only uses the word `same`", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 12 reuses the same handler.\n" },
    { what: "a built row that also does something else", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 12 also covers the refresh.\n" },
    { what: "two joined drops that both name decided rows", rows: tableOf(9, { 3: "wont-do", 5: "postponed" }),
      notes: "- Row 3 stays won't-do (D11), and row 5 was dropped for now (D12).\n" },
    { what: "a closing remark about checks that ends with `as well`", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); the rest was checked on the stand as well.\n" },
    { what: "a built row that behaves the same as in Classic", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 12 behaves the same as in Classic.\n" },
    { what: "joined drops about decided rows, one explained with an abbreviation", rows: tableOf(17, closedRows(3, 13)),
      notes: "- Rows 3–9 (tabs, e.g. the grid bar) stay won't-do (D11), and rows 10–13 were dropped (D12).\n" },
    { what: "a drop joined without a comma to a clause about decided rows (an accepted gap)", rows: tableOf(17, closedRows(3, 13)),
      notes: "- Rows 3-13 stay won't-do (D11) and the Classic print button was dropped.\n" },
    { what: "a built row in a clause that ends with `too`", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 12 is built too.\n" },
    { what: "a built row in a clause that says it was already added, too", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 12 was already added, too.\n" },
    { what: "built rows in a clause that ends with `as well`", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); rows 12 and 13 built as well.\n" },
    { what: "a clause that says a row is also built", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 12 is also built.\n" },
  ]) {
    const found = dropsIn(rows, notes);
    check(`silent drops (decided rows): ${what} is no drop`, () => found.length === 0, () => found);
  }
  for (const { what, rows, notes, open = "" } of [
    { what: "a won't-do line on a row the task built", rows: builtWithBoundary, notes: "- Row 9 stays won't-do (D11).\n" },
    { what: "a won't-do line on a row the task has not recorded", rows: tableOf(3).map((r, i) => (i === 1 ? { label: r.label } : r)),
      notes: "- Row 2 won't do (D11).\n" },
    { what: "a won't-do line on a row number the task has no row for", rows: tableOf(3, { 3: "wont-do" }),
      notes: "- Rows 3 and 7 stay won't-do (D11).\n", open: "row 7" },
    { what: "a decided row and a built row in one line", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 12 was dropped.\n", open: "row 12" },
    { what: "a built row dropped in its own clause, after a clause with no drop word about a decided row", rows: builtWithBoundary,
      notes: "- Row 8 is closed by D11; row 12 was dropped.\n", open: "row 12" },
    { what: "a decided row and a built row in the clause with the drop word", rows: builtWithBoundary,
      notes: "- Row 8 and row 12 were dropped (D11).\n", open: "row 12" },
    { what: "a bold sentence about a decided row before a sentence that drops a built one", rows: builtWithBoundary,
      notes: "- **Row 8 stays won't-do (D11).** Row 12 was dropped.\n", open: "row 12" },
    { what: "a row the task has not recorded, in a clause with no drop word", rows: tableOf(12, { 8: "wont-do" }).map((r, i) => (i === 11 ? { label: r.label } : r)),
      notes: "- Row 8 stays won't-do (D11); row 12 too.\n", open: "row 12" },
    { what: "a row number the task has no row for, in a clause with no drop word", rows: tableOf(12, { 8: "wont-do" }),
      notes: "- Row 8 stays won't-do (D11); row 14 too.\n", open: "row 14" },
    { what: "a built row in a clause that continues the drop", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 12 too.\n", open: "row 12" },
    { what: "a built row in a sentence that continues the drop", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11). The same for row 12.\n", open: "row 12" },
    { what: "a sentence that drops a Classic feature after `etc.`", rows: tableOf(17, closedRows(3, 13)),
      notes: "- Rows 3-13 stay won't-do (D11), tabs, buttons, etc. The Classic print button was dropped.\n" },
    { what: "a bold sentence that drops a Classic feature after `etc.`", rows: tableOf(17, closedRows(3, 13)),
      notes: "- Rows 3-13 stay won't-do (D11), tabs, buttons, etc. **The Classic print button was dropped.**\n" },
    { what: "a sentence that drops a Classic feature after `e.g.`", rows: tableOf(17, closedRows(3, 13)),
      notes: "- Rows 3-13 stay won't-do (D11), e.g. The Classic print button was dropped.\n" },
    { what: "a built row after `Same:`", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11). Same: row 12.\n", open: "row 12" },
    ...["the Classic print button goes the same way", "the Classic print button too", "the Classic print button likewise", "same for the Classic print button"].map((more) => (
      { what: `a Classic feature naming no row in a clause that continues the drop (${more})`, rows: tableOf(17, closedRows(3, 13)), notes: `- Rows 3-13 stay won't-do (D11); ${more}.\n` })),
    { what: "a built row that goes the same way", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 12 goes the same way.\n", open: "row 12" },
    { what: "a built row that goes the same way as a decided one", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 12 goes the same way as row 8.\n", open: "row 12" },
    { what: "a Classic feature that goes the same way as a decided row", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); the Classic print button went the same way as row 8.\n" },
    { what: "open rows in a sentence that starts with `Also`", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11). Also row 12.\n", open: "row 12" },
    { what: "a built row after `ditto`", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); ditto row 12.\n", open: "row 12" },
    { what: "a built row that ends with `likewise`", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 12 likewise.\n", open: "row 12" },
    { what: "a built row joined to a drop by a comma in one sentence", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11), and row 12 is built.\n", open: "row 12" },
    { what: "a built row dropped after a same-way comparison in one clause", rows: tableOf(54, { 8: "wont-do", 12: "wont-do" }),
      notes: "- Row 8 stays won't-do (D11); row 12 goes the same way as row 8, so row 13 was dropped.\n", open: "row 13" },
    { what: "a built row dropped after a comparison with a row list", rows: tableOf(54, { 8: "wont-do", 9: "wont-do", 12: "wont-do" }),
      notes: "- Row 8 stays won't-do (D11); row 12 goes the same way as rows 8 and 9 and row 13 was dropped.\n", open: "row 13" },
    { what: "a Classic feature compared with a decided row, joined to a drop of a decided row", rows: tableOf(54, { 8: "wont-do", 12: "wont-do" }),
      notes: "- Row 8 stays won't-do (D11); the Classic print button went the same way as row 8, and row 12 was dropped.\n" },
    { what: "a built row that goes the same way, joined to the drop after it", rows: tableOf(54, { 12: "wont-do" }),
      notes: "- Row 13 goes the same way, and row 12 was dropped (D11).\n", open: "row 13" },
    { what: "a compared row that the sentence says was dropped", rows: tableOf(54, { 12: "wont-do" }),
      notes: "- Row 12 goes the same way as row 13, which was dropped.\n", open: "row 13" },
    { what: "a Classic feature compared with a row that was dropped", rows: tableOf(54, { 12: "wont-do" }),
      notes: "- The Classic print button goes the same way as row 12, which was dropped.\n" },
    { what: "a built row described as built-in that continues a drop", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 13, the built-in print button, too.\n", open: "row 13" },
    { what: "a built row described as added earlier that continues a drop", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 13, the button added in 2019, too.\n", open: "row 13" },
    { what: "a built row described with a relative clause that continues a drop", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 13, the button that was added in 2019, too.\n", open: "row 13" },
    { what: "a built row described as built in Classic that continues a drop", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 13 was built in Classic, too.\n", open: "row 13" },
    { what: "a built row described by a works noun that continues a drop", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); row 13, the works calendar, too.\n", open: "row 13" },
    { what: "a drop in lower case after `e.g.`", rows: tableOf(17, closedRows(3, 13)),
      notes: "- Rows 3-13 stay won't-do (D11), e.g. the Classic print button was dropped.\n" },
    ...["but", "while"].map((join) => (
      { what: `a drop naming no row, joined by \`, ${join}\` to a clause about decided rows`, rows: tableOf(17, closedRows(3, 13)),
        notes: `- Rows 3-13 stay won't-do (D11), ${join} the Classic print button was dropped.\n` })),
    { what: "a list of built rows that continues the drop", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); rows 12 and 13 as well.\n", open: "rows 12, 13" },
    { what: "a drop naming no row, joined to a clause about decided rows", rows: tableOf(17, closedRows(3, 13)),
      notes: "- Rows 3–13 (tabs, buttons, e.g. the grid bar) stay won't-do (D11), and the Classic print button was dropped.\n" },
    { what: "a range that runs past the decided rows", rows: builtWithRange,
      notes: "- Rows 19-21 are won't-do (D12).\n", open: "row 19" },
    { what: "a list naming two built rows beside a decided one", rows: builtWithRange,
      notes: "- Rows 10, 11 and 12 were dropped.\n", open: "rows 11, 12" },
    { what: "a list with a range after `and` that covers a built row", rows: tableOf(6, { 1: "wont-do", 3: "wont-do", 5: "wont-do" }),
      notes: "- Dropped Classic rows 1 and 3–5.\n", open: "row 4" },
    { what: "a list with a hyphen range after `, and` that covers a built row", rows: tableOf(8, { 2: "wont-do", 5: "wont-do", 7: "wont-do" }),
      notes: "- Rows 2, and 5-7 were dropped (D12).\n", open: "row 6" },
    { what: "a drop that names built rows only as a list", rows: tableOf(6), notes: "- Rows 3 and 5 were dropped.\n" },
    { what: "a metadata drop that names built rows as a list", rows: tableOf(6),
      notes: "- Designer metadata (className, key) was dropped for rows 3 and 5.\n" },
    { what: "an existence check that names built rows as a range", rows: tableOf(6),
      notes: "- Existence check: `list-pages` package `Work` found no Freedom counterpart of `OrderPage` for rows 3-5.\n" },
    { what: "a decided row beside a clause that drops a Classic feature naming no row", rows: builtWithBoundary,
      notes: "- Row 8 stays won't-do (D11); dropped the Classic print button.\n" },
  ]) {
    const found = dropsIn(rows, notes);
    const named = open ? `, and the reason names ${open}` : "";
    check(`silent drops (decided rows, anti-vacuity): ${what} still keeps the run from completing${named}`,
      () => found.length === 1 && (open ? found[0].includes(`(open: ${open})`) : !found[0].includes("(open:")), () => found);
  }

  // `row N of <task>` in a drop is a row of the task it names, never the writing task's row with that number.
  const otherTask = { id: "893bbdc7", file: "task-other-page-build.md", pageKey: "other", rows: tableOf(12, { 3: "wont-do" }), notes: "" };
  const dropsWithOther = (notes) => builderDropReasons([summaryTask(tableOf(12, { 3: "built", 12: "wont-do" }), notes), otherTask], decidedRun, omissions);
  for (const { what, notes, open } of [
    { what: "a built row of the task it names, under a number the writing task closed", notes: "- Row 12 of task-other-page-build.md was dropped (D11).\n" },
    { what: "a built row of the task it names by id, beside a decided row", notes: "- Row 12 and row 12 of 893bbdc7 were dropped (D11).\n", open: "row 12 of 893bbdc7" },
    { what: "a row of a task that is not in the run", notes: "- Row 12 of 0f29a720 was dropped (D11).\n" },
    { what: "a row the task it names does not have", notes: "- Row 14 of 893bbdc7 was dropped (D11).\n" },
  ]) {
    const found = dropsWithOther(notes);
    check(`silent drops (decided rows, anti-vacuity): a drop of ${what} keeps the run from completing`,
      () => found.length === 1 && (!open || found[0].includes(`(open: ${open})`)), () => found);
  }
  check("silent drops (decided rows): a drop of a decided row of the task it names is no drop",
    () => dropsWithOther("- Rows 3 of task 893bbdc7 stays won't-do (D11).\n").length === 0, () => dropsWithOther("- Rows 3 of task 893bbdc7 stays won't-do (D11).\n"));
  const selfCheck = (n) => builderDropReasons([{ ...summaryTask(tableOf(13), `- Checked (row ${n} of 893bbdc7): Reviewed the print tools.\n- Row ${n} of 893bbdc7: Freedom has no equivalent of the Classic print button.\n`), id: "893bbdc7" }], decidedRun, omissions);
  check("silent drops (checked in the same task, anti-vacuity): a `Checked (row N of <task id>)` naming its own task and a row it does not have clears nothing",
    () => selfCheck(14).length === 1, () => selfCheck(14));
  check("silent drops (checked in the same task): a `Checked (row N of <task id>)` naming its own task and a row it has clears the claim",
    () => selfCheck(13).length === 0, () => selfCheck(13));
  // A row reference is read in time linear in its length: a long run of digits and separators returns at once.
  const longRef = `- Row ${"1".repeat(20000)}${", 2".repeat(5000)}x was dropped.\n`;
  const started = performance.now();
  const longFound = dropsIn(tableOf(3), longRef);
  const elapsed = performance.now() - started;
  check("silent drops (decided rows): a very long row reference is read without backtracking (well under a second) and still blocks",
    () => longFound.length === 1 && elapsed < 1000, () => ({ elapsed, found: longFound.length }));

  // …and the final report reads them
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "silent-drops-"));
  const taskDir = path.join(tmp, "build-tasks");
  fs.mkdirSync(taskDir);
  fs.writeFileSync(path.join(tmp, "decisions.md"), "# Decisions\n\n## D5 — Refresh button\n\n## D6 — Order status lock on product lines\n");
  const report = (notes) => renderFinalReport({ result: r, verifyRes: { rows: [], missing: 0, unverified: 0, complete: true, pages: {} },
    set: { planVersion: r.planVersion, tasks: [{ id: "t1", file: "task-main-page-build.md", status: "done", order: 1, pageKey: "main", rows: [], notes }] }, dir: taskDir });
  const dropped = report(read("builder-notes.md"));
  const clean = report("- Classic detail behaviour ported: list filters by process parameters.\n");
  check("silent drops (builder): the migration result is NOT COMPLETE over notes that drop features, and names them; the same task without them carries no such reason",
    () => !dropped.complete && dropped.reasons.some((x) => /builder dropped a Classic feature/.test(x)) && !clean.reasons.some((x) => /builder dropped a Classic feature/.test(x)),
    () => ({ dropped: dropped.reasons, clean: clean.reasons }));
  const runReport = (tasks) => renderFinalReport({ result: r, verifyRes: { rows: [], missing: 0, unverified: 0, complete: true, pages: {} },
    set: { planVersion: r.planVersion, tasks: tasks.map((t, i) => ({ id: `t${i + 1}`, status: "done", order: i + 1, ...t })) }, dir: taskDir });
  const crossChecked = runReport([claimTask, checkTask()]);
  const ownChecked = runReport([{ ...claimTask, notes: claimTask.notes + "- Checked (row 11): `get-guidance` page-handlers — no post-save request.\n" }]);
  const SUMMARY_LINE = /\| No-equivalent claims checked in another task \|[^\n]*task-main-page-build\.md[^\n]*row 11[^\n]*task-repair-round1-main-missing\.md[^\n]*row 2/;
  check("silent drops (checked in another task): the migration result carries no drop reason and its Summary names the task that holds the check",
    () => !crossChecked.reasons.some((x) => /builder dropped a Classic feature/.test(x)) && SUMMARY_LINE.test(crossChecked.markdown),
    () => ({ reasons: crossChecked.reasons, summary: crossChecked.markdown.split("## Summary")[1]?.slice(0, 1200) }));
  const namedCheck = runReport([{ ...claimTask, id: "893bbdc7" }, checkOf("893bbdc7")]);
  check("silent drops (checked in another task): the Summary names the task that holds a `Checked (row N of <task>)` line, and the row as that line writes it",
    () => !namedCheck.reasons.some((x) => /builder dropped a Classic feature/.test(x))
      && /task-main-page-build\.md row 11 → checked in task-repair-round1-main-missing\.md \(row 11 of task-main-page-build\.md\)/.test(namedCheck.markdown),
    () => ({ reasons: namedCheck.reasons, summary: namedCheck.markdown.split("## Summary")[1]?.slice(0, 1200) }));
  const thirdTask = { ...checkTask({ id: "0f29a720", file: "task-repair-round2-main-missing.md" }), notes: "- Row 11 of 893bbdc7: Freedom has no equivalent of the Classic onSaved hook.\n" };
  const namedClaim = runReport([{ ...claimTask, id: "893bbdc7", notes: "" }, checkOf("893bbdc7"), thirdTask]);
  check("silent drops (checked in another task): the Summary writes a claim on a named task's row with that task",
    () => /task-repair-round2-main-missing\.md \(row 11 of task-main-page-build\.md\) → checked in task-repair-round1-main-missing\.md/.test(namedClaim.markdown),
    () => namedClaim.markdown.split("## Summary")[1]?.slice(0, 1200));
  check("silent drops (checked in another task): the blocking reason says how a later task answers the claim",
    () => runReport([claimTask]).reasons.some((x) => /Checked \(row N of <task id>\)/.test(x)), () => runReport([claimTask]).reasons);
  check("silent drops (checked in another task, anti-vacuity): a claim checked in its own task adds no Summary line",
    () => !/No-equivalent claims checked in another task/.test(ownChecked.markdown) && !ownChecked.reasons.some((x) => /builder dropped a Classic feature/.test(x)),
    () => ownChecked.reasons);
  fs.rmSync(tmp, { recursive: true, force: true });
}
