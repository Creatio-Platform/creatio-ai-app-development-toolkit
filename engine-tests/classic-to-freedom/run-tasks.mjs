// Offline unit tests for `engine/tasks.mjs` — the approved plan sliced into a FOLDER of one-task files plus a
// derived `index.md`, and the `migrate.mjs --tasks <dir>` CLI mode that writes it. The mode replaced a monolithic
// prose step (one agent holding every deliverable in one context; a killed session lost the progress), so the
// invariants under test are the ones that make a FOLDER safer than that table: content-derived ids, a leaf-first
// build order, the caller's recorded state surviving a re-run, nothing ever deleted, and a plan-level gap writing
// nothing at all. Zero dependencies (node built-ins only).
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { runMigration, checklistOpts, repairRoundLines } from "../../skills/classic-to-freedom-migration/engine/migrate.mjs";
import { checklistGroups, subPageNodes, planGaps, LIST_PAGE_KEY, renderVerify, verifyRowKey, mixedNavigationDecisions } from "../../skills/classic-to-freedom-migration/engine/designspec.mjs";
import { renderFinalReport, browserChecksOf, savedPage, readDecisionTexts, unexercisedNote, browserAnswerUnreadNote } from "../../skills/classic-to-freedom-migration/engine/report.mjs";
import { buildTaskSet, mergeTaskSet, parseTaskFile, renderTaskFile, renderTaskIndex, syncTaskDir, notBuiltRows, notBuiltOpenRows, notBuiltOpenItems, NOT_BUILT_CAUSES, assertedBoundaryRows,
  taskFileName, addTasks, unreadableLedger, TASK_STATUSES, TASK_ORIGINS, TASK_INDEX_FILE, TASK_BUDGET,
  ARTIFACT_SCAFFOLD, ARTIFACT_REFS, ARTIFACT_WHOLE, REFS_DIR, buildRepairTasks, syncRepairDir,
  startTask, readTimings, readTimingsFile, forecastMinutes, renderProgress, TIMINGS_FILE,
  dispatchAudit, readTaskDir,
  startBlocker, startableTasks, HOLD_BROWSER, HOLD_DEPS, HOLD_OVERLAP, HOLD_SEQUENCED, HOLD_STATUS, HOLD_UNREAD, HOLD_LEDGER, HOLD_DECISION,
  NEXT_STARTABLE, NEXT_WAITING, NEXT_FINISHED, NEXT_STUCK, NEXT_LEDGER, NEXT_VERDICTS, HOLD_CAUSES,
  REPAIR_ROUND_CAP, buildTaskSetFromSplit, taskSetFor, freezeSplit, readMergedTaskDir, unclaimedPlanRows,
  cutProblems, cutRefusal, REFUSED_COVERAGE, REFUSED_CUT,
  applyDecision, revokeDecision, decidedRowKeys, parseDecisionsMap, renderDecisionsMap,
  RESUME_FILE, RESUME_MANIFEST_FILE, DISPATCH_ROUTES, planApprovalLine, approvedPlanVersions, worklogRoute,
  BROWSER_ANSWERS, worklogBrowser, writesPage, browserAnswerOf, pageWorkBegun, browserAnswerOwed, browserAnswerUngated,
  withTimingsLock, TIMINGS_LOCK, TIMINGS_LOCK_FILE, REFUSED_TIMINGS_LOCKED, REFUSED_LEDGER_BUSY,
  readFrozenMode, freezeMode, resolveFrozenMode, effectiveFrozenMode, RECONCILE_MODE_CLASSIC, RECONCILE_MODE_OVERLAY,
  RECONCILE_MODE_DEFAULT, TASK_CARD_HEADING } from "../../skills/classic-to-freedom-migration/engine/tasks.mjs";
import { writeFileAtomic, FileBusyError, LEDGER_RENAME } from "../../skills/classic-to-freedom-migration/engine/fsatomic.mjs";
import { runPartialVerdictChecks } from "./run-tasks-partial-verdict.mjs";
import { parseSplit, resolveSplit, rowKey, splitProblems, SPLIT_FILE, isFiledGateRow } from "../../skills/classic-to-freedom-migration/engine/split.mjs";
import { readPlan, ensureRecordFiles, recordFilesWarning, MERGE_ATTEMPTS, RENAME_ATTEMPTS, isRenameLockError } from "../../skills/classic-to-freedom-migration/engine/reads.mjs";
// The build-phase tables, read as a namespace so the guard over them reports a missing export as a failed check
// rather than a module that does not link.
import * as TASKS_MODULE from "../../skills/classic-to-freedom-migration/engine/tasks.mjs";
import { approvePlan, recordBrowserAnswer, setOutcome } from "./_testkit.mjs";
import { parseDecisionRecords, provenanceIssues, directivesOf, orchestratorDecisions, scopeKeys, approvedObjectWide }
  from "../../skills/classic-to-freedom-migration/engine/directives.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ENGINE_DIR = path.join(DIR, "..", "..", "skills", "classic-to-freedom-migration", "engine");
const MIGRATE = path.join(ENGINE_DIR, "migrate.mjs");

let pass = 0, fail = 0;
// Same contract as the other runners: `cond` may be a thunk, evaluated in try/catch so ONE assertion that throws
// fails only itself instead of aborting the runner and hiding every check after it. `detail` is printed on FAILURE
// only, so a red golden in CI shows computed-vs-expected without a local rerun.
const check = (name, cond, detail) => {
  let c = cond, threw = null;
  if (typeof cond === "function") { try { c = cond(); } catch (e) { c = false; threw = e; } }
  if (c) { pass++; console.log("  ✅ " + name); return; }
  fail++; console.log("  ❌ " + name + (threw ? "  (threw: " + threw.message + ")" : ""));
  if (detail !== undefined) {
    let d; try { d = typeof detail === "function" ? detail() : detail; } catch (e) { d = "<detail threw: " + e.message + ">"; }
    console.log("      ↳ " + (typeof d === "string" ? d : JSON.stringify(d)));
  }
};

/* ================================================================================================
   ONE GATE-CLEAN FIXTURE, built inline (no stand-sourced page body is ever copied into the repo).
   It deliberately publishes FOUR distinct page keys at once, because every ordering invariant below
   is vacuous on a plan with one page:

       main ─ detail R1D → child:C1 ─ detail GD → child:G1   (a GRANDCHILD, so leaf-first is testable)
            + a section with resolved list columns             → the `list` page gets its own gated unit

   `seed` carries 8 method bodies on purpose: the correctness gate rejects a hand-typed base template
   with fewer than 5 as skeletal, and a BLOCKED plan is exactly what `--tasks` refuses to slice —
   so a skeletal seed would make every CLI check below test the refusal path instead of the happy one.
   ================================================================================================ */
const SEED_METHODS = ["init", "getActions", "onSaved", "setColumns", "loadValues", "onRender", "onEntry", "onExit"]
  .map((m, i) => `${m}:function(){return ${i + 1};}`).join(",");
const SEED = [{ pkg: "BaseModulePageV2", body: `define("BaseModulePageV2",[],function(){return{diff:[{operation:"insert",name:"ProfileContainer",values:{itemType:15}},{operation:"insert",name:"Tabs",values:{itemType:15}}],methods:{${SEED_METHODS}}};});` }];
const leafBundle = (entity, page) => ({ entity, seed: SEED,
  schemas: [{ pkg: "P", body: `define("${page}",[],function(){return{entitySchemaName:"${entity}",diff:[{operation:"insert",name:"${entity}F",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"${entity}F"}}]};});` }] });
const C1_BUNDLE = { entity: "C1", seed: SEED,
  schemas: [{ pkg: "P", body: 'define("C1Page",[],function(){return{entitySchemaName:"C1",details:{G:{schemaName:"GD",entitySchemaName:"G1",filter:{detailColumn:"c",masterColumn:"Id"}}},diff:[{operation:"insert",name:"GT",parentName:"Tabs",values:{itemType:15,isTab:true}},{operation:"insert",name:"G",parentName:"GT",values:{itemType:2}},{operation:"insert",name:"C1F",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"C1F"}}]};});' }],
  detailSchemas: { GD: { entity: "G1", columns: ["Number"], editPage: "G1Page" } },
  childPageSchemas: { G1Page: leafBundle("G1", "G1Page") } };
// The main page body, parameterised by the two independent plan edits the checks below need:
//   `extraChild` adds a SECOND child page  → a page INSERTED into the plan (ids must not renumber);
//   `extraField` adds one more form field  → a task's ROW SET changes while the task itself stays the same
//                                            (the drift signal), with no page inserted at all.
//   `renameField` renames that same field    → the row LABELS and the counts are untouched and only the verifier
//                                              payload moves, which is the drift a label-only digest missed;
//   `bulk` adds many fields and handlers      → the `page:main` bucket outgrows the budget, so the chunking path
//                                              is exercised instead of the monolithic one.
const mainBody = ({ extraChild, extraField, renameField, bulk, handlers }) => {
  const dets = ['R1:{schemaName:"R1D",entitySchemaName:"C1",filter:{detailColumn:"m",masterColumn:"Id"}}'];
  const items = ['{operation:"insert",name:"R1",parentName:"T",values:{itemType:2}}'];
  if (extraChild) {
    dets.push('R2:{schemaName:"R2D",entitySchemaName:"C2",filter:{detailColumn:"m",masterColumn:"Id"}}');
    items.push('{operation:"insert",name:"R2",parentName:"T",values:{itemType:2}}');
  }
  const f1 = renameField ? "MainRenamed" : "MainF";
  items.push(`{operation:"insert",name:"${f1}",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"${f1}"}}`);
  if (extraField) items.push('{operation:"insert",name:"MainF2",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"MainF2"}}');
  for (let i = 0; i < (bulk || 0); i++) {
    items.push(`{operation:"insert",name:"BulkF${i}",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"BulkF${i}"}}`);
  }
  // Handlers are the heaviest row kind per unit, so a handful of them is what pushes a bucket over the budget
  // without needing a page body so large it stops resembling a real one.
  // `handlers` sets their number for a page whose weight is mostly handlers, the shape of a big custom form page.
  const methodCount = handlers ?? (bulk ? 8 : 0);
  const methods = methodCount
    ? ",methods:{" + Array.from({ length: methodCount }, (_, i) => `onBulk${i}:function(){return this.get("x");}`).join(",") + "}"
    : "";
  return `define("MPage",[],function(){return{entitySchemaName:"M",details:{${dets.join(",")}},diff:[{operation:"insert",name:"T",parentName:"Tabs",values:{itemType:15,isTab:true}},${items.join(",")}]${methods}};});`;
};
const PLAN_META = { scope: "single-section", environment: "test", package: "P → UsrM", approach: "Parallel rebuild",
  whatItDoes: "M register.", sectionSchema: "MSection", listTemplate: "ListPageV3", formTemplate: "FormPageTemplate" };
const RESOLVED = { resolved: true, present: false };
const manifestOf = (edit = {}) => ({
  entity: "M", seed: SEED,
  schemas: [{ pkg: "P", body: mainBody(edit) }],
  detailSchemas: edit.extraChild
    ? { R1D: { entity: "C1", columns: ["Number"], editPage: "C1Page" }, R2D: { entity: "C2", columns: ["Number"], editPage: "C2Page" } }
    : { R1D: { entity: "C1", columns: ["Number"], editPage: "C1Page" } },
  childPageSchemas: edit.extraChild ? { C1Page: C1_BUNDLE, C2Page: leafBundle("C2", "C2Page") } : { C1Page: C1_BUNDLE },
  addRecordMiniPage: false,   // the agent's on-stand verification that none exists — else STRUCTURE is incomplete
  section: { schemas: [], listColumns: { success: true, sectionSchema: "MSection", entity: "M", source: "schema-default", columns: [{ name: "Name" }] } },
  planMeta: PLAN_META,
  signals: { dcm: RESOLVED, processes: RESOLVED, printables: RESOLVED, deduplication: RESOLVED },
});

// Fixtures A-F are all small enough that the DEFAULT budget would collapse them into one build task plus one
// review — which is the right answer for a run that size and the wrong fixture for everything below, all of which
// is about where the per-artifact boundaries fall. `run: 0` turns the collapse off so those boundaries exist to be
// checked; the collapse itself has its own block at the end, on the default budget.
const optsOf = (m) => ({ ...checklistOpts(m), taskBudget: { run: 0 } });

const MANIFEST = manifestOf();
const OPTS = optsOf(MANIFEST);                   // the SAME opts `buildTaskSet` forwards to `checklistGroups`
const RUN = runMigration(MANIFEST);
const SET = buildTaskSet(RUN, OPTS);
const GROUPS = checklistGroups(RUN, OPTS);

// B — the same plan with one page INSERTED (a second child page).
const MANIFEST2 = manifestOf({ extraChild: true });
const OPTS2 = optsOf(MANIFEST2);
const RUN2 = runMigration(MANIFEST2);
const SET2 = buildTaskSet(RUN2, OPTS2);

// C — the same plan with the same pages, but one task's DELIVERABLE ROWS changed (an extra form field). Kept apart
// from B on purpose: drift is about a row set moving under a recorded status, not about the page set moving.
const MANIFEST3 = manifestOf({ extraField: true });
const OPTS3 = optsOf(MANIFEST3);
const RUN3 = runMigration(MANIFEST3);
const SET3 = buildTaskSet(RUN3, OPTS3);
// `page:main` is where every group that writes the main form page now lands, so it is the task a changed
// deliverable drifts under. The old per-group name (`Form — Coverage (verified)`) is one of the groups INSIDE it.
const DRIFT_GROUP = "Page build";
const SCAFFOLD_LABEL = "Scaffolding";

// D — a field RENAMED and nothing else. The layout row still reads `Side profile — 1 field` and the coverage row
// still reads `Fields — 1 expected`: the caption and the count are both untouched, and only the verifier's expected
// NAMES move. Digesting labels alone reported no drift here, on exactly the change a built page must be re-checked
// against, so this fixture exists to keep that hole closed.
const MANIFEST4 = manifestOf({ renameField: true });
const OPTS4 = optsOf(MANIFEST4);
const RUN4 = runMigration(MANIFEST4);
const SET4 = buildTaskSet(RUN4, OPTS4);

// E — the same plan grown past the budget, so `page:main` is CUT into chunks. Everything about chunking below is
// vacuous on a plan small enough to stay monolithic, which manifests A-D all are.
const MANIFEST5 = manifestOf({ bulk: 40 });
const OPTS5 = optsOf(MANIFEST5);
const RUN5 = runMigration(MANIFEST5);
const SET5 = buildTaskSet(RUN5, OPTS5);
// F — E with ONE more field. Under count-derived chunk numbering every chunk after the first shifts and every
// status recorded against them orphans; under a structural anchor the chunks keep their ids.
const MANIFEST6 = manifestOf({ bulk: 41 });
const SET6 = buildTaskSet(runMigration(MANIFEST6), optsOf(MANIFEST6));

// The reference cache is a RUN-level task, not a page's — it is excluded wherever the question is about pages.
const pageTasks = (set) => set.tasks.filter((t) => t.artifact !== ARTIFACT_REFS);
const keysOf = (set) => [...new Set(pageTasks(set).map((t) => t.pageKey))];
const cliTasksEarly = (args, manifest) => cliApproved(args, manifest);
const taskAt = (set, pageKey, group) => set.tasks.find((t) => t.pageKey === pageKey && t.group === group);
const orderOf = (set, pageKey, group) => taskAt(set, pageKey, group)?.order;
const artifactsOf = (set) => [...new Set(set.tasks.map((t) => t.artifact))];
const tasksOn = (set, artifact) => set.tasks.filter((t) => t.artifact === artifact);

// The budget: a chunk is two sittings, so a big page is written by about half as many fresh contexts as at one
// sitting per chunk, and a page within one chunk is still written by one.
{
  // A page whose weight is mostly handlers (30 of them, about a big custom form page with ~20 handlers and ~40 rules).
  const BIG = manifestOf({ bulk: 2, handlers: 30 });
  const bigRun = runMigration(BIG);
  const atOneSitting = tasksOn(buildTaskSet(bigRun, { ...optsOf(BIG), taskBudget: { chunk: 40 } }), "page:main").length;
  const now = tasksOn(buildTaskSet(bigRun, optsOf(BIG)), "page:main").length;
  check("budget: a big handler-heavy page is cut into at most half the tasks one sitting per chunk gave it, and still more than one",
    () => TASK_BUDGET.chunk === 80 && atOneSitting >= 4 && now > 1 && now * 2 <= atOneSitting, () => ({ atOneSitting, now }));
  check("budget: a page within one chunk stays ONE task", () => tasksOn(SET, "page:main").length === 1,
    () => tasksOn(SET, "page:main").map((t) => t.id));
}
const tmp = (label) => fs.mkdtempSync(path.join(os.tmpdir(), `c2f_tasks_${label}_`));
// The user's approval of the plan a manifest renders, recorded in the migration folder above `dir` — `--tasks`,
// `--start` and `--route` write nothing without it. The version is computed once per manifest.
const PLAN_VERSIONS = new Map();
const planVersionOf = (manifest, baseDir = DIR) => {
  const key = JSON.stringify([baseDir, manifest]);
  if (!PLAN_VERSIONS.has(key)) PLAN_VERSIONS.set(key, runMigration(manifest, { baseDir }).planVersion);
  return PLAN_VERSIONS.get(key);
};
const approve = (dir, manifest = MANIFEST, baseDir = DIR) => approvePlan(dir, planVersionOf(manifest, baseDir));
const approveTasksArg = (args, manifest, baseDir) => {
  const at = args.indexOf("--tasks");
  if (at >= 0 && args[at + 1]) {
    approve(args[at + 1], manifest, baseDir);
    // `--start` and `--next` hold a page-writing task until worklog.md records the browser answer (step 7.0b).
    if (args.includes("--start") || args.includes("--next")) recordBrowserAnswer(args[at + 1]);
  }
};
// THE BUILD LOOP OF AN APPROVED PLAN: `migrate.mjs` on a manifest piped to stdin, run the way the orchestrator runs
// it once the user approved the plan — so a `--tasks <dir>` run first records that approval for the manifest it
// pipes. Every refusal for a MISSING approval is exercised with a raw spawn instead.
const cliUnapproved = (args, manifest) =>
  spawnSync(process.execPath, [MIGRATE, "-", ...args], { cwd: DIR, input: JSON.stringify(manifest), encoding: "utf8" });
const cliApproved = (args, manifest) => { approveTasksArg(args, manifest, DIR); return cliUnapproved(args, manifest); };
// The same, for a manifest read from a FILE: its bodies resolve against the file's own folder.
const cliFileApproved = (manifestPath, ...args) => {
  approveTasksArg(args, JSON.parse(fs.readFileSync(manifestPath, "utf8")), path.dirname(path.resolve(manifestPath)));
  return spawnSync(process.execPath, [MIGRATE, manifestPath, ...args], { encoding: "utf8" });
};
// The (file, id) pairs actually on disk — what the regenerated index has to keep describing.
const readExistingMeta = (dir) => fs.readdirSync(dir)
  .filter((f) => f.endsWith(".md") && f !== TASK_INDEX_FILE)
  .map((f) => ({ file: f, id: parseTaskFile(fs.readFileSync(path.join(dir, f), "utf8")).meta?.id || null }));
const readIndex = (dir) => fs.readFileSync(path.join(dir, TASK_INDEX_FILE), "utf8");

// ---- dispatching a task the way a real run does ----------------------------------------------
// `--start` refuses a task whose `dependsOn` is still open, so a test that wants to exercise ONE task has to
// bring the queue to that task first. Flipping the dependencies to `done` by hand would not do it: they would
// then be closures with no dispatch record, which is the other thing `--start` refuses. So each dependency is
// dispatched, signed and closed, depth-first, exactly as the orchestrator would.
const AT = (min) => new Date(Date.UTC(2026, 0, 1, 12, min)).toISOString();
const taskFilePath = (dir, id) => path.join(dir, fs.readdirSync(dir).find((x) => x.endsWith(".md")
  && x !== TASK_INDEX_FILE && new RegExp(String.raw`^id: ${id}\s*$`, "m").test(fs.readFileSync(path.join(dir, x), "utf8"))));
const NOT_BUILT_BLOCKED = "not-built — blocked";
// The same outcome in a different recorded text: a round closed with it has CHANGED the row's record, so the next
// round opens rather than reading the row as stalled.
const NOT_BUILT_BLOCKED_ALT = "not-built - blocked";
const rowCount = (text) => text.split("\n").filter((l) => { const c = l.split(/(?<!\\)\|/); return c.length >= 7 && /^\s*\d+\s*$/.test(c[1]); }).length;
const allBuilt = (text) => {
  let t = text;
  for (let i = 1; i <= rowCount(text); i++) { t = setOutcome(t, i, "built"); }
  return t;
};

// CLOSE A TASK THE WAY AN AGENT DOES: account for every row. Typing the word is not a closure.
const closeCells = (dir, id, mark = "built") => {
  const f = taskFilePath(dir, id);
  let text = fs.readFileSync(f, "utf8");
  const n = (text.match(/^\|\s*\d+\s*\|/gm) || []).length;
  // A LEGACY four-column table has no `Outcome` cell to fill, so there is nothing to account for and the
  // recorded word is the only close such a file has ever had.
  if (!/\| Outcome \|/.test(text)) {
    fs.writeFileSync(f, text.replace(/^status: .*$/m, "status: done"));
    return;
  }
  for (let i = 1; i <= n; i++) text = setOutcome(text, i, typeof mark === "function" ? mark(i) : mark);
  fs.writeFileSync(f, text);
};
// The shape a folder written BEFORE these fields carries: no `declared:`, no `statusFrom:`.
// A LEGACY body carries NEITHER field, so a fixture claiming that shape must strip both.
const asLegacyBody = (t) => t.split("\n")
  .filter((l) => !l.startsWith("declared:") && !l.startsWith("statusFrom:")).join("\n");
const asLegacyFile = (dir, id) => {
  const f = taskFilePath(dir, id);
  fs.writeFileSync(f, fs.readFileSync(f, "utf8")
    .replace(/^declared: .*$\n/m, "").replace(/^statusFrom: .*$\n/m, ""));
};
// Everything but the status line and the stamp that moves with it. The lines are REMOVED, not blanked, so a file
// that acquires a stamp still compares equal to one that never had it.
const sansStatusLines = (x) => x.split("\n")
  .filter((l) => !l.startsWith("status:") && !l.startsWith("statusFrom:")).join("\n");
const editFrontMatter = (dir, id, key, value) => {
  const f = taskFilePath(dir, id);
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(new RegExp(`^${key}:.*$`, "m"), `${key}: ${value}`));
};
// Dispatch + sign + close ONE task. Returns the token it was issued.
function runTask(dir, id, run, opts, min) {
  const token = `tok-${id}`;
  startTask(dir, id, run, { ...opts, dispatchToken: token }, null, AT(min));
  closeCells(dir, id);
  editFrontMatter(dir, id, "agentNonce", token);
  syncTaskDir(dir, run, { ...opts, now: AT(min + 1) });
  return token;
}
// Close everything `id` waits on, depth-first, so `id` itself can then be started.
function clearDepsOf(dir, id, run, opts, min = 0) {
  const byId = () => new Map(syncTaskDir(dir, run, opts).tasks.map((t) => [t.id, t]));
  const order = [], seen = new Set();
  const visit = (x) => {
    if (seen.has(x)) return;
    seen.add(x);
    const t = byId().get(x);
    if (!t) return;
    for (const d of t.dependsOn) visit(d);
    order.push(x);
  };
  for (const d of byId().get(id)?.dependsOn || []) visit(d);
  let m = min;
  for (const depId of order) {
    if (byId().get(depId)?.status === "done") continue;
    runTask(dir, depId, run, opts, m);
    m += 2;
  }
  return m;
}

console.log("\n===== fixture preconditions (anti-vacuity) =====");
// Asserted BEFORE anything reads the ordering: "a sub-page's tasks come before main's" and "list comes after main"
// are both trivially true on a plan that publishes neither, and a fixture that silently lost its child page would
// turn this whole runner green while testing nothing.
check("fixture: the plan is GATE-CLEAN — `planGaps` is empty, so every CLI check below exercises the writing path and not the refusal path",
  planGaps(RUN).length === 0, () => ({ gaps: planGaps(RUN), gate: RUN.gate?.reasons, structure: RUN.structure?.issues, coverage: RUN.coverage?.issues }));
check("fixture: the tree really is main + a folded child + its GRANDCHILD + a gated `list` page — four distinct page keys, so the ordering invariants below are not vacuous",
  () => {
    const keys = keysOf(SET);
    return keys.includes("main") && keys.includes("child:C1") && keys.includes("child:G1") && keys.includes(LIST_PAGE_KEY)
      && new Set(keys).size === 4 && subPageNodes(RUN).map((n) => n.pageKey).join(",") === "child:C1,child:G1";
  }, () => ({ keys: keysOf(SET), subs: subPageNodes(RUN).map((n) => n.pageKey) }));
check("fixture: inserting the second detail really INSERTS a page into the plan — manifest B publishes `child:C2` on top of A's four keys",
  keysOf(SET2).includes("child:C2") && keysOf(SET2).length === keysOf(SET).length + 1,
  () => ({ a: keysOf(SET), b: keysOf(SET2) }));
check("fixture: manifest C changes ONE task's deliverable rows and NO page — same page keys, same task count, but `main · Form — Coverage (verified)` really carries a different row set (else every drift check below is vacuous)",
  () => keysOf(SET3).join(",") === keysOf(SET).join(",") && SET3.tasks.length === SET.tasks.length
    && taskAt(SET3, "main", DRIFT_GROUP).rowsDigest !== taskAt(SET, "main", DRIFT_GROUP).rowsDigest,
  () => ({ a: taskAt(SET, "main", DRIFT_GROUP), c: taskAt(SET3, "main", DRIFT_GROUP) }));

console.log("\n===== buildTaskSet: one task per ARTIFACT, rows verbatim, nothing lost =====");
check("buildTaskSet: EVERY plan row lands in exactly one task — bucketing by artifact regroups who builds a row and must never drop one or hand the same one to two sub-agents",
  () => {
    const planRows = GROUPS.flatMap((g) => g.rows.map((r) => `${g.pageKey} ${g.baseTitle} ${r.label}`)).sort((a, b) => a.localeCompare(b));
    const taskRows = pageTasks(SET).flatMap((t) => t.rows.map((r) => `${t.pageKey} ${r.group} ${r.label}`)).sort((a, b) => a.localeCompare(b));
    return planRows.length === taskRows.length && planRows.every((k, i) => k === taskRows[i]);
  }, () => ({ plan: GROUPS.flatMap((g) => g.rows.map((r) => `${g.pageKey}·${g.baseTitle}·${r.label}`)).length,
    tasks: pageTasks(SET).flatMap((t) => t.rows.map((r) => `${t.pageKey}·${r.group}·${r.label}`)).length }));
check("buildTaskSet: a row keeps the plan GROUP it was read from — a task can span several groups, so without it the file could not say which part of the plan a deliverable belongs to",
  () => pageTasks(SET).every((t) => t.rows.every((r) => GROUPS.some((g) => g.pageKey === t.pageKey && g.baseTitle === r.group
    && g.rows.some((x) => x.label === r.label)))),
  () => pageTasks(SET).flatMap((t) => t.rows.map((r) => `${t.pageKey}·${r.group}`)));
check("buildTaskSet: rows inside a task are in the plan's own build order — bucketing changes WHO builds a row, never WHEN it is built relative to the others, so the Confirm worklist still precedes the layout it gates",
  () => {
    const t = taskAt(SET, "main", DRIFT_GROUP);
    const seen = t.rows.map((r) => r.group);
    return seen[0] === "⚠ Confirm worklist" && seen.lastIndexOf("⚠ Confirm worklist") < seen.indexOf("Form — Layout (by tab/region)");
  }, () => taskAt(SET, "main", DRIFT_GROUP).rows.map((r) => `${r.group} :: ${r.label.slice(0, 40)}`));
check("buildTaskSet: `gatedRows` / `naRows` are COUNTED off the task's own rows, not restated — each equals the number of rows carrying a `vk` / an `na`",
  () => SET.tasks.every((t) => t.gatedRows === t.rows.filter((r) => r.vk).length && t.naRows === t.rows.filter((r) => r.na).length),
  () => SET.tasks.map((t) => ({ t: `${t.pageKey}·${t.group}`, gated: t.gatedRows, na: t.naRows })));

console.log("\n===== artifacts: two tasks never write the same thing =====");
check("artifacts (anti-vacuity): the fixture really does fold SEVERAL plan groups into one artifact — `page:main` carries the layout, the coverage and the confirm worklist between them, so the no-two-writers invariant below is not trivially true",
  () => taskAt(SET, "main", DRIFT_GROUP).groups.length >= 3,
  () => taskAt(SET, "main", DRIFT_GROUP)?.groups);
check("artifacts: NO stand artifact has more than one task writing it unless those tasks are CHAINED — a page body handed to two sub-agents at once is the read-modify-write clobber the bucketing exists to remove",
  () => {
    const byArtifact = new Map();
    for (const t of SET5.tasks.filter((x) => x.writesTo)) {
      if (!byArtifact.has(t.writesTo)) byArtifact.set(t.writesTo, []);
      byArtifact.get(t.writesTo).push(t);
    }
    return [...byArtifact.values()].every((ts) => ts.length === 1
      || ts.slice(1).every((t, i) => t.dependsOn.includes(ts[i].id)));
  }, () => SET5.tasks.map((t) => `${t.order}:${t.writesTo || "—"}:${t.id}:deps=${t.dependsOn.join(",")}`));
check("artifacts: a review task WRITES NOTHING — it reads a built page and files a verdict, so it carries an empty `writesTo` and may run beside anything it does not depend on",
  () => {
    const reviews = SET.tasks.filter((t) => t.artifact.startsWith("review:"));
    return reviews.length >= 2 && reviews.every((t) => t.writesTo === "")
      && pageTasks(SET).filter((t) => !t.artifact.startsWith("review:")).every((t) => t.writesTo === t.artifact);
  }, () => SET.tasks.map((t) => `${t.artifact} → writesTo=${JSON.stringify(t.writesTo)}`));
check("artifacts: the scaffolding is its own artifact — the app/package/section placement and the page shells are the preconditions every page task builds into, not one page's body",
  () => {
    const s = SET.tasks.filter((t) => t.artifact === ARTIFACT_SCAFFOLD);
    return s.length === 1 && s[0].pageKey === "main" && s[0].order === 2 && s[0].group === SCAFFOLD_LABEL;
  }, () => artifactsOf(SET));
check("artifacts: every page key publishes its own `page:` artifact, and a child page's body is NEVER the same artifact as its parent's — two pages that shared one would be two sub-agents on one schema",
  () => {
    const pages = SET.tasks.filter((t) => t.artifact.startsWith("page:"));
    const byKey = new Map(pages.map((t) => [t.pageKey, t.artifact]));
    return byKey.size === 4 && new Set(byKey.values()).size === 4;
  }, () => SET.tasks.map((t) => `${t.pageKey} → ${t.artifact}`));

console.log("\n===== the reference cache: fetched once per run, and it blocks without writing =====");
// Every build sub-agent starts with an empty context and re-reads the guidance, the contracts and the component
// docs the previous one just read. One read-only task fetches them once and the rest are handed paths.
const REFS = SET.tasks.find((t) => t.artifact === ARTIFACT_REFS);
check("refs: the cache is the FIRST task of the run — a builder that starts before it has nothing to read and refetches everything, which is the cost the cache exists to remove",
  () => REFS?.order === 1 && REFS.group === "Reference cache",
  () => SET.tasks.slice(0, 3).map((t) => `${t.order}:${t.artifact}`));
check("refs: it writes NOTHING on the stand, yet EVERY other task depends on it — that pair is why a dependency is published separately from the write target instead of being inferred from it",
  () => REFS.writesTo === "" && REFS.dependsOn.length === 0
    && SET.tasks.filter((t) => t.id !== REFS.id).every((t) => t.dependsOn.includes(REFS.id)),
  () => SET.tasks.map((t) => `${t.artifact}:writes=${JSON.stringify(t.writesTo)}:deps=${t.dependsOn.join(",")}`));
check("refs: it names ONE spec file and names every page it covers — the engine renders a single design spec and has no per-page slice, so a row promising `--spec --page <key>` sent a run to cache the same file under two names and report both as written",
  () => {
    const spec = REFS.rows.filter((r) => r.label.includes(`${REFS_DIR}/spec`));
    return spec.length === 1 && !/--page/.test(spec[0].label)
      && keysOf(SET).every((k) => spec[0].label.includes(`\`${k}\``));
  },
  () => ({ keys: keysOf(SET), rows: REFS.rows.map((r) => r.label.slice(0, 60)) }));
check("refs: it names the shared files by PATH — the guidance topics and the design spec, plus the index whose TIERS are the invalidation story",
  () => [`${REFS_DIR}/guidance-`, `${REFS_DIR}/spec.md`, `${REFS_DIR}/index.md`]
    .every((f) => REFS.rows.some((r) => r.label.includes(f)))
    && REFS.rows.some((r) => /stable-docs/.test(r.label) && /plan/.test(r.label)),
  () => REFS.rows.map((r) => r.label.slice(0, 80)));
check("refs: the cache holds NOTHING a builder can fetch for itself — no tool contracts and no component docs, because one `get-tool-contract` call for eight tools returns ~55KB: a copy every builder can read is a summary, and summarising is what lost `optional-template-data-json` and a file list's `columns` on measured runs",
  () => {
    const text = renderTaskFile(REFS, SET);
    return !/contracts\.md/.test(text) && !/components\.md/.test(text)
      && /Tool contracts and component docs are NOT cached/.test(text)
      && /get-tool-contract/.test(text) && /get-component-info/.test(text);
  }, () => renderTaskFile(REFS, SET));
check("refs: a cache big enough to be CUT is chained like any other artifact — chunk 2 waits on chunk 1, and every build task still waits on the whole cache rather than on whichever chunk happened to be last",
  () => {
    const tight = buildTaskSet(RUN, { ...OPTS, taskBudget: { ...OPTS.taskBudget, chunk: 4 } });
    const refs = tight.tasks.filter((t) => t.artifact === ARTIFACT_REFS);
    if (refs.length < 2) return false;
    const ids = refs.map((t) => t.id);
    return refs[0].dependsOn.length === 0
      && refs.slice(1).every((t, i) => t.dependsOn.includes(refs[i].id))
      && tight.tasks.filter((t) => t.artifact !== ARTIFACT_REFS)
        .every((t) => ids.every((id) => t.dependsOn.includes(id)));
  }, () => buildTaskSet(RUN, { ...OPTS, taskBudget: { ...OPTS.taskBudget, chunk: 4 } }).tasks
    .map((t) => `${t.order}:${t.artifact}:${t.id}:deps=${t.dependsOn.join(",")}`));
check("refs: its rows are NOT plan deliverables — it is the engine's own preparation task, so it carries no `--verify` gate and no plan group",
  () => REFS.gatedRows === 0 && REFS.rows.every((r) => r.group === "Reference cache"),
  () => REFS.rows.map((r) => `${r.group}:${r.vk}`));

console.log("\n===== the budget: monolithic under it, cut on a structural seam over it =====");
check("budget (anti-vacuity): manifest A really is UNDER the budget and manifest E really is OVER it — otherwise 'monolithic' and 'chunked' below are the same fixture tested twice",
  () => tasksOn(SET, "page:main").length === 1 && tasksOn(SET5, "page:main").length > 1,
  () => ({ a: tasksOn(SET, "page:main").map((t) => t.weight), e: tasksOn(SET5, "page:main").map((t) => t.weight) }));
check("budget: a bucket under the budget is exactly ONE task — the monolithic case is the same contract with one chunk in it, not a second path with rules of its own",
  () => {
    const t = tasksOn(SET, "page:main")[0];
    return t.weight <= TASK_BUDGET.chunk && t.group === "Page build" && t.rows.length > 1;
  }, () => tasksOn(SET, "page:main").map((t) => ({ w: t.weight, rows: t.rows.length, label: t.group })));
check("budget: a bucket over the budget is CUT, and every chunk that is not a single oversized row stays within the budget — the point of the cut is a task one sub-agent can finish in one sitting",
  () => tasksOn(SET5, "page:main").every((t) => t.weight <= TASK_BUDGET.chunk || t.rows.length === 1),
  () => tasksOn(SET5, "page:main").map((t) => ({ w: t.weight, rows: t.rows.length })));
check("budget: a chunk NEVER splits a row — a structural unit (one region, one tab, one handler) is the smallest thing a task may be, so a row heavier than the whole budget gets a chunk to itself rather than being cut in half",
  () => {
    const all = tasksOn(SET5, "page:main").flatMap((t) => t.rows.map((r) => r.label));
    const planned = GROUPS.length && buildTaskSet(RUN5, OPTS5).tasks.filter((t) => t.artifact === "page:main")
      .flatMap((t) => t.rows.map((r) => r.label));
    return all.length === planned.length && new Set(all).size === all.length;
  }, () => tasksOn(SET5, "page:main").map((t) => t.rows.length));
check("budget: the chunks of one bucket are CONTIGUOUS in the queue and chained by `dependsOn` — they write one page body, so the queue order is the thing that keeps their writes from racing",
  () => {
    const chunks = tasksOn(SET5, "page:main");
    const orders = chunks.map((t) => t.order).sort((a, b) => a - b);
    return orders.at(-1) - orders[0] === orders.length - 1
      && chunks.slice(1).every((t, i) => t.dependsOn.includes(chunks[i].id));
  }, () => tasksOn(SET5, "page:main").map((t) => `${t.order}:${t.id}:deps=${t.dependsOn.join(",")}`));
check("budget: the thresholds are DECLARED, not buried at the call site — calibration changes with evidence, and `opts.taskBudget` overrides them without a code change",
  () => {
    const tight = buildTaskSet(RUN5, { ...OPTS5, taskBudget: { ...OPTS5.taskBudget, chunk: 8 } });
    const loose = buildTaskSet(RUN5, { ...OPTS5, taskBudget: { ...OPTS5.taskBudget, chunk: 10000 } });
    return typeof TASK_BUDGET.chunk === "number"
      && tight.tasks.filter((t) => t.artifact === "page:main").length > tasksOn(SET5, "page:main").length
      && loose.tasks.filter((t) => t.artifact === "page:main").length === 1;
  }, () => ({ declared: TASK_BUDGET,
    tight: buildTaskSet(RUN5, { ...OPTS5, taskBudget: { ...OPTS5.taskBudget, chunk: 8 } }).tasks.filter((t) => t.artifact === "page:main").length,
    loose: buildTaskSet(RUN5, { ...OPTS5, taskBudget: { ...OPTS5.taskBudget, chunk: 10000 } }).tasks.filter((t) => t.artifact === "page:main").length }));

console.log("\n===== dependsOn: the ordering the orchestrator can CHECK rather than infer =====");
check("dependsOn: the scaffolding depends on nothing and EVERY task that writes depends on it — a page cannot be saved into a package that does not exist yet",
  () => {
    const scaffold = SET.tasks.find((t) => t.artifact === ARTIFACT_SCAFFOLD);
    const refs = SET.tasks.find((t) => t.artifact === ARTIFACT_REFS);
    return scaffold.dependsOn.join(",") === refs.id
      && SET.tasks.filter((t) => t.writesTo && t.id !== scaffold.id).every((t) => t.dependsOn.includes(scaffold.id));
  }, () => SET.tasks.map((t) => `${t.group}:${t.writesTo || "—"}:deps=${t.dependsOn.join(",")}`));
check("dependsOn: a review depends on every task that wrote the page it judges — the `creatio-ui-guidelines` pass needs a page to look at, and half a page is what it would otherwise be handed",
  () => tasksOn(SET5, "review:main")[0].dependsOn.length >= tasksOn(SET5, "page:main").length
    && tasksOn(SET5, "page:main").every((p) => tasksOn(SET5, "review:main")[0].dependsOn.includes(p.id)),
  () => ({ review: tasksOn(SET5, "review:main")[0]?.dependsOn, page: tasksOn(SET5, "page:main").map((t) => t.id) }));
check("dependsOn: nothing depends on itself, and every id it names is a task in the same set — a dependency the orchestrator cannot resolve is one it will silently skip",
  () => {
    const ids = new Set(SET5.tasks.map((t) => t.id));
    return SET5.tasks.every((t) => !t.dependsOn.includes(t.id) && t.dependsOn.every((d) => ids.has(d)));
  }, () => SET5.tasks.map((t) => `${t.id}:${t.dependsOn.join(",")}`));
check("dependsOn: every dependency sits EARLIER in the queue — the queue order and the dependency graph must agree, or an orchestrator walking `order` dispatches a task whose precondition has not run",
  () => SET5.tasks.every((t) => t.dependsOn.every((d) => SET5.tasks.find((x) => x.id === d).order < t.order)),
  () => SET5.tasks.map((t) => `${t.order}:${t.id}→${t.dependsOn.join(",")}`));
check("buildTaskSet: every task is `origin: engine` / `status: todo` out of the box, and both values are in the published vocabularies",
  SET.tasks.every((t) => t.origin === "engine" && t.status === "todo")
  && TASK_ORIGINS.includes("engine") && TASK_ORIGINS.includes("orchestrator") && TASK_STATUSES[0] === "todo",
  () => ({ origins: TASK_ORIGINS, statuses: TASK_STATUSES }));
check("buildTaskSet: `order` is a dense 1..N sequence over the whole set — the orchestrator walks it as a queue, so a hole or a duplicate is a task nobody is handed",
  SET.tasks.every((t, i) => t.order === i + 1), () => SET.tasks.map((t) => t.order));

console.log("\n===== build order: leaf-first across pages, worklist-first within a page =====");
check("build order: the SCAFFOLDING leads every BUILD — it is not a page's layout but the app/section/package placement, the entity binding and the page shells, so a child page built before it would need a package that does not exist yet",
  () => pageTasks(SET)[0].pageKey === "main" && pageTasks(SET)[0].artifact === ARTIFACT_SCAFFOLD,
  () => SET.tasks.slice(0, 3).map((t) => `${t.order}:${t.pageKey}·${t.group}`));
check("build order: apart from that scaffolding task, EVERY sub-page's tasks come before `main`'s — leaf-first is a build requirement, not a preference: a related list's Add/Edit opens the child's own form, so the child page must exist before the parent list is wired to it",
  () => {
    const mainBuild = SET.tasks.filter((t) => t.pageKey === "main" && t.artifact !== ARTIFACT_SCAFFOLD);
    const firstMain = Math.min(...mainBuild.map((t) => t.order));
    const subKeys = new Set(subPageNodes(RUN).map((n) => n.pageKey));
    return mainBuild.length > 0 && SET.tasks.filter((t) => subKeys.has(t.pageKey)).every((t) => t.order < firstMain);
  }, () => SET.tasks.map((t) => `${t.order}:${t.pageKey}`));
check("build order: a GRANDCHILD precedes its own parent child page — reversing the parent-then-children walk puts every node after all of its descendants, so `child:G1` is built before `child:C1`",
  () => Math.max(...SET.tasks.filter((t) => t.pageKey === "child:G1").map((t) => t.order))
    < Math.min(...SET.tasks.filter((t) => t.pageKey === "child:C1").map((t) => t.order)),
  () => SET.tasks.map((t) => `${t.order}:${t.pageKey}`));
check("build order: the `list` page follows `main` — a list page's deliverables are gated off the built form page it opens",
  () => Math.min(...SET.tasks.filter((t) => t.pageKey === LIST_PAGE_KEY).map((t) => t.order))
    > Math.max(...SET.tasks.filter((t) => t.pageKey === "main").map((t) => t.order)),
  () => SET.tasks.map((t) => `${t.order}:${t.pageKey}`));
check("build order: within a page the `⚠ Confirm worklist` rows come FIRST — they are open questions answered by reading the stand, and resolving them after the page is built is how a page gets built against a guess. They are rows of the page task now, so the sub-agent that answers them is the one that builds against the answers.",
  () => ["main", "child:C1", "child:G1", LIST_PAGE_KEY].every((k) => {
    const first = SET.tasks.filter((t) => t.artifact === `page:${k}`).sort((a, b) => a.order - b.order)[0];
    if (!first) return true;
    const at = first.rows.findIndex((r) => r.group === "⚠ Confirm worklist");
    return at < 0 || at === 0;
  }), () => SET.tasks.map((t) => `${t.order}:${t.pageKey}·${t.group}[${t.rows.map((r) => r.group).join("|")}]`));
check("build order: within a page `Quality gates` is LAST — the `creatio-ui-guidelines` pass needs a page to look at",
  () => ["main", "child:C1", "child:G1", LIST_PAGE_KEY].every((k) => {
    const own = SET.tasks.filter((t) => t.pageKey === k);
    const gates = own.find((t) => t.artifact.startsWith("review:"));
    return !gates || gates.order === Math.max(...own.map((t) => t.order));
  }), () => SET.tasks.map((t) => `${t.order}:${t.pageKey}·${t.group}`));
check("build order: a page's tasks are CONTIGUOUS — no other page's task is interleaved into the middle of one page's build (main's scaffolding task is the one declared exception: it leads the run)",
  () => keysOf(SET).every((k) => {
    const orders = SET.tasks.filter((t) => t.pageKey === k && t.artifact !== ARTIFACT_SCAFFOLD)
      .map((t) => t.order).sort((a, b) => a - b);
    return orders.at(-1) - orders[0] === orders.length - 1;
  }), () => SET.tasks.map((t) => `${t.order}:${t.pageKey}·${t.group}`));

console.log("\n===== ids are content-derived, not positional =====");
check("ids: inserting a page into the plan does NOT renumber any id — every (pageKey, group) that survives keeps the SAME `id` across manifest A and B, so a recorded status stays attached to its own task",
  () => SET.tasks.every((t) => taskAt(SET2, t.pageKey, t.group)?.id === t.id),
  () => SET.tasks.filter((t) => taskAt(SET2, t.pageKey, t.group)?.id !== t.id)
    .map((t) => ({ task: `${t.pageKey}·${t.group}`, a: t.id, b: taskAt(SET2, t.pageKey, t.group)?.id })));
check("ids: `order` IS the field that moves — the inserted page pushes `main`'s page build further down the queue while its id stands still (else the check above would be vacuous)",
  () => orderOf(SET2, "main", DRIFT_GROUP) > orderOf(SET, "main", DRIFT_GROUP),
  () => ({ a: orderOf(SET, "main", DRIFT_GROUP), b: orderOf(SET2, "main", DRIFT_GROUP) }));
check("ids: a task whose ROWS changed is the SAME task with a changed deliverable, not a new task whose status resets — the added form field moves `main · Form — Coverage (verified)`'s `rowsDigest` while its `id` stands still",
  () => {
    const a = taskAt(SET, "main", DRIFT_GROUP), c = taskAt(SET3, "main", DRIFT_GROUP);
    return a.id === c.id && a.rowsDigest !== c.rowsDigest;
  }, () => ({ a: taskAt(SET, "main", DRIFT_GROUP), c: taskAt(SET3, "main", DRIFT_GROUP) }));
{
  const TEXT_BODY = `define("MPage", [], function() {
  return {
    entitySchemaName: "M",
    diff: [{ "operation": "insert", "name": "MainTab", "parentName": "Tabs", "propertyName": "tabs",
      "values": { "caption": { "bindTo": "Resources.Strings.MainTabCaption" }, "items": [] } },
      { "operation": "insert", "name": "Number", "parentName": "MainTab", "propertyName": "items", "values": { "bindTo": "Number" } }]
  };
});`;
  const textManifest = (fr) => ({ ...manifestOf(), schemas: [{ pkg: "P", body: TEXT_BODY }],
    resources: { MainTabCaption: "Main" }, resourceStrings: { MainTabCaption: { "en-US": "Main", "fr-FR": fr } } });
  const [ma, mb] = [textManifest("Principal"), textManifest("Général")];
  const [ra, rb] = [runMigration(ma), runMigration(mb)];
  const formTexts = (run, m) => checklistGroups(run, optsOf(m)).flatMap((g) => g.rows).find((r) => r.deliverableId === "page:form")?.vk.texts;
  const [sa, sb] = [buildTaskSet(ra, optsOf(ma)), buildTaskSet(rb, optsOf(mb))];
  check("ids: a Classic text whose other-culture value changed leaves every task's `rowsDigest` as it was — the form-page row's texts are checked against the built page, not built by a task",
    () => JSON.stringify(formTexts(ra, ma)) !== JSON.stringify(formTexts(rb, mb))
      && sa.tasks.length === sb.tasks.length
      && sa.tasks.every((t) => taskAt(sb, t.pageKey, t.group)?.rowsDigest === t.rowsDigest),
    () => sa.tasks.filter((t) => taskAt(sb, t.pageKey, t.group)?.rowsDigest !== t.rowsDigest).map((t) => `${t.pageKey}·${t.group}`));
}
check("ids: an id is unique across the set, and two pages' identically-shaped tasks never collide — every page carries a `Page build` and a `Quality gates` task and they must still be told apart",
  () => new Set(SET.tasks.map((t) => t.id)).size === SET.tasks.length
    && taskAt(SET, "main", "Quality gates").id !== taskAt(SET, "child:C1", "Quality gates").id
    && taskAt(SET, "main", DRIFT_GROUP).id !== taskAt(SET, "child:C1", DRIFT_GROUP).id,
  () => SET.tasks.map((t) => `${t.id} ${t.pageKey}·${t.group}`));
check("ids: ONE MORE FIELD does not renumber the chunks — the anchor is the chunk's first row with its digits MASKED, so `Side profile — 40 fields` and `— 41 fields` are one anchor and every status recorded against a later chunk stays attached to it. Numbering the chunks instead is what orphans them all.",
  () => {
    const a = tasksOn(SET5, "page:main"), b = tasksOn(SET6, "page:main");
    return a.length > 1 && a.length === b.length && a.every((t, i) => t.id === b[i].id);
  }, () => ({ e: tasksOn(SET5, "page:main").map((t) => `${t.id}:${t.anchor}`),
    f: tasksOn(SET6, "page:main").map((t) => `${t.id}:${t.anchor}`) }));
check("ids: the anchor really is digit-masked (anti-vacuity) — the chunk that carries the field count has a DIFFERENT row label across E and F while its anchor is the same string, so the check above is not passing because nothing moved",
  () => {
    const a = tasksOn(SET5, "page:main"), b = tasksOn(SET6, "page:main");
    const la = a.flatMap((t) => t.rows.map((r) => r.label)).join("|");
    const lb = b.flatMap((t) => t.rows.map((r) => r.label)).join("|");
    // Only a chunk that STARTS on a count row is asked about: a chunk may also start on a handler whose own name
    // carries a digit (`onBulk7`), and that digit is a name, not a count the mask is for.
    const counted = a.filter((t) => /\d fields?/.test(t.rows[0].label));
    return la !== lb && a.map((t) => t.anchor).join(",") === b.map((t) => t.anchor).join(",")
      && counted.length > 0 && counted.every((t) => !/\d/.test(t.anchor.replace(/#\d+$/, "")));
  }, () => ({ e: tasksOn(SET5, "page:main").map((t) => t.rows[0].label), anchors: tasksOn(SET5, "page:main").map((t) => t.anchor) }));
check("ids: a RENAMED field moves the `rowsDigest` while the id stands still — the renamed field is its own deliverable row, so the task that carries it reads as changed and its id is kept",
  () => {
    const a = taskAt(SET, "main", DRIFT_GROUP), d = taskAt(SET4, "main", DRIFT_GROUP);
    const renamed = a.rows.some((r) => r.label === "Field `MainF`") && d.rows.some((r) => r.label === "Field `MainRenamed`");
    return a.id === d.id && renamed && a.rowsDigest !== d.rowsDigest;
  }, () => ({ a: taskAt(SET, "main", DRIFT_GROUP)?.rowsDigest, d: taskAt(SET4, "main", DRIFT_GROUP)?.rowsDigest,
    labelsEqual: taskAt(SET, "main", DRIFT_GROUP)?.rows.map((r) => r.label).join("|")
      === taskAt(SET4, "main", DRIFT_GROUP)?.rows.map((r) => r.label).join("|") }));
{
  // The plan's layout rows given field `names`, as a tab row carries them, and its Fields rows with one field renamed.
  const GROUPS = checklistGroups(RUN, OPTS);
  const withVk = (edit) => buildTaskSet(RUN, OPTS, GROUPS.map((g) => ({ ...g, rows: g.rows.map((r) => (r.vk ? { ...r, vk: edit(r.vk) } : r)) })));
  const tabNames = (names) => withVk((vk) => (vk.type === "layout" ? { ...vk, names } : vk));
  const renamed = withVk((vk) => (vk.type === "fields" ? { ...vk, names: vk.names.map((n) => `${n}Renamed`) } : vk));
  const digests = (set) => set.tasks.map((t) => `${t.id}:${t.rowsDigest}`).join(" ");
  const layoutRows = GROUPS.flatMap((g) => g.rows).filter((r) => r.vk?.type === "layout").length;
  check("rowsDigest: a layout row's field names are not digested — the fields a tab row names can change with every task's digest unchanged, while a renamed field in a Fields row changes it",
    () => layoutRows > 0 && digests(tabNames(["A", "B"])) === digests(tabNames(["B", "C"]))
      && digests(tabNames(["A", "B"])) === digests(SET) && digests(renamed) !== digests(SET),
    () => ({ layoutRows, ab: digests(tabNames(["A", "B"])) === digests(tabNames(["B", "C"])), renamed: digests(renamed) !== digests(SET) }));
}
check("taskFileName: the file name carries the id as well as a slug — non-Latin captions all strip to the same characters, so a slug ALONE would be many-to-one",
  () => SET.tasks.every((t) => t.file === taskFileName(t) && t.file.endsWith(`-${t.id}.md`))
    && new Set(SET.tasks.map((t) => t.file)).size === SET.tasks.length
    && taskFileName({ pageKey: "Ω", group: "✅", id: "abcd1234" }) === "task-task-abcd1234.md",
  () => SET.tasks.map((t) => t.file));

console.log("\n===== the task FILE: rendered, and read back =====");
const SAMPLE = taskAt(SET, "child:C1", DRIFT_GROUP);
const SAMPLE_TEXT = renderTaskFile(SAMPLE, SET);
check("renderTaskFile: a builder is told a Classic feature is never its to drop, and that a no-equivalent claim names what it checked in `Checked (row N)`",
  () => SAMPLE_TEXT.includes("**A Classic feature is never yours to drop either.**") && SAMPLE_TEXT.includes("`Checked (row N): <the component(s) or")
    && /without naming the person's `D<N>` keeps the run from\s+completing/.test(SAMPLE_TEXT.replace(/\s+/g, " ")),
  () => SAMPLE_TEXT.slice(0, 4000));
check("renderTaskFile: the front matter carries the identity and the recorded state the next run reads back — id, status, origin, pageKey, group, order, rowsDigest",
  () => {
    const { meta, malformed } = parseTaskFile(SAMPLE_TEXT);
    return !malformed && meta.id === SAMPLE.id && meta.status === "todo" && meta.origin === "engine"
      && meta.pageKey === SAMPLE.pageKey && meta.group === SAMPLE.group && meta.order === String(SAMPLE.order)
      && meta.rowsDigest === SAMPLE.rowsDigest;
  }, () => parseTaskFile(SAMPLE_TEXT));
check("renderTaskFile: the front matter also carries what the ORCHESTRATOR needs to schedule it — the artifact it writes, the tasks it waits on, and an empty `agentNonce` for the sub-agent to fill",
  () => {
    const { meta } = parseTaskFile(SAMPLE_TEXT);
    return meta.writesTo === SAMPLE.writesTo && meta.dependsOn === SAMPLE.dependsOn.join(" ")
      && meta.agentNonce === "" && SAMPLE.dependsOn.length > 0;
  }, () => parseTaskFile(SAMPLE_TEXT).meta);
check("renderTaskFile: the file STATES the one-sub-agent contract and the parallelism rule it is bound by — the task file is the prompt the sub-agent is handed, so a rule that lives only in the orchestrator's instructions is a rule the reader never sees",
  () => /\*\*One sub-agent, one task:\*\*/.test(SAMPLE_TEXT) && /agentNonce/.test(SAMPLE_TEXT)
    && SAMPLE_TEXT.includes("`" + SAMPLE.writesTo + "`") && /no other task may be running against this artifact/.test(SAMPLE_TEXT)
    && /\*\*Depends on:\*\*/.test(SAMPLE_TEXT) && /Read their `## Notes` first/.test(SAMPLE_TEXT),
  () => SAMPLE_TEXT);
// The writer OWNS the page's code, and the file it is handed is its brief (the task card).
check("owner: a page task gives its writer the page's code to own; it carries no `Build ONLY what is listed` or `sequential is not permission` wording, and a deliverable outside its rows is a proposal under `## Notes`",
  () => /you OWN this page's code/.test(SAMPLE_TEXT) && /yours to refactor/.test(SAMPLE_TEXT)
    && /`Page code` row passes/.test(SAMPLE_TEXT) && SAMPLE_TEXT.includes("outside your rows") && SAMPLE_TEXT.includes("is not yours to change")
    && !/Build ONLY what is listed/.test(SAMPLE_TEXT) && !/sequential is not permission/.test(SAMPLE_TEXT),
  () => SAMPLE_TEXT.split("\n").slice(18, 32).join("\n"));
{
  const ob = fs.readFileSync(path.join(DIR, "..", "..", "skills", "classic-to-freedom-migration", "references", "orchestrate-build.md"), "utf8");
  check("owner: orchestrate-build.md rule 2 hands the next task to a different sub-agent that takes the page over as its OWNER, sends post-build changes for one page as one dispatch, and carries no `Sequential is not an exception` wording",
    () => /it is not a guest: it takes the\s+page over as its \*\*owner\*\*/.test(ob) && /one task per page per round/.test(ob)
      && !/Sequential is not an exception/.test(ob));
}
check("owner: the next task on the page still goes to a DIFFERENT sub-agent, which takes the page over as its owner — the per-task check and the dispatch token stay",
  () => /The NEXT task on this artifact goes to a DIFFERENT sub-agent, which takes the page over as its owner/.test(SAMPLE_TEXT)
    && /agentNonce/.test(SAMPLE_TEXT), () => SAMPLE_TEXT);
{
  const decisions = new Map([["D4", "Hide every element the Classic page did not have"], ["Adjustment 1", "Keep the Notes tab"]]);
  const carded = renderTaskFile(SAMPLE, { ...SET, cardDecisions: decisions });
  const card = carded.slice(carded.indexOf(TASK_CARD_HEADING), carded.indexOf("## Deliverables"));
  check("task card: a page task carries the card — its brief is this file and the spec section, NOT plan.md / decisions.md / worklog.md, and it runs the code map before and after it writes",
    () => card.startsWith(TASK_CARD_HEADING) && /Your brief is this file/.test(card)
      && /Do not read `plan\.md`, `decisions\.md`, `worklog\.md` or the `customizations-\*` part files/.test(card)
      && card.includes(`node engine/codemap.mjs <file> --page ${SAMPLE.pageKey}`) && /One place per behaviour/.test(card),
    () => card);
  check("task card: a repeat finding is fixed by sharing, never by rewording — the judge rejects a rewritten copy",
    () => /A repeat finding is fixed by sharing, never by rewording/.test(card) && /also not under another name/.test(card)
      && /does not fix it, and the judge\s+rejects it/.test(card), () => card);
  check("task file: the builder records each client module it created as `Module created: <ModuleSchemaName>`",
    () => carded.includes("`Module created: <ModuleSchemaName>`") && /a build task of this run created it/.test(carded), () => carded);
  check("task card: the decisions in force are inline, verbatim, the plan's Adjustments included",
    () => card.includes("- `D4` — Hide every element the Classic page did not have") && card.includes("- `Adjustment 1` — Keep the Notes tab"),
    () => card);
  check("task card: an empty decisions file says none are recorded; a render without the map sends the writer to the orchestrator, never to decisions.md",
    () => renderTaskFile(SAMPLE, { ...SET, cardDecisions: new Map() }).includes("**Decisions in force:** none recorded.")
      && /\*\*Decisions in force:\*\* not available to this render — ask the orchestrator to re-run `--tasks`/.test(SAMPLE_TEXT));
  check("task card: the cited behaviour cards travel inline with their content, and the plan's ⚠ Confirm items and boundaries are pointed at in the table — no part-file read",
    () => {
      const rows = [
        { label: "Handler — `onSaved`", group: "⚠ Custom methods worklist", vk: "handler",
          behaviour: { card: "main/C03", ac: ["AC-1 saving keeps the owner"], whatItDoes: "Re-reads the owner after save.", useCase: "The user saves; the owner field refreshes." } },
        { label: "[mixin] CompletenessMixin", group: "⚠ Confirm worklist", vk: null, confirm: true },
        { label: "Dashboards", group: "Pages", vk: null, na: "another section owns it" },
      ];
      const text = renderTaskFile({ ...SAMPLE, rows }, { ...SET, cardDecisions: decisions });
      const c = text.slice(text.indexOf(TASK_CARD_HEADING), text.indexOf("## Deliverables"));
      return c.includes("- `main/C03` — does: Re-reads the owner after save. · use case: The user saves; the owner field refreshes. · acceptance: AC-1 saving keeps the owner")
        && c.includes("**⚠ Confirm — answer each on the stand before you build**") && c.includes("  - [mixin] CompletenessMixin")
        && c.includes("**Plan boundaries — never built**") && c.includes("  - Dashboards — another section owns it")
        && c.includes("`customizations-*`") && !/read by its id in its part file/.test(c);
    }, () => renderTaskFile(SAMPLE, { ...SET, cardDecisions: decisions }));
  check("task card: each decision carries its full text under its title, indented so no line of it can open a heading of the file",
    () => {
      const texts = new Map([["D4", "Decided by: the user\n## not a heading here\nHide Back, Close and Export too."]]);
      const t = renderTaskFile(SAMPLE, { ...SET, cardDecisions: decisions, cardDecisionTexts: texts });
      return t.includes("  - `D4` — Hide every element the Classic page did not have\n    Decided by: the user\n    \\## not a heading here\n    Hide Back, Close and Export too.")
        && !t.split("\n").some((l) => l.trim() === "## not a heading here");
    });
  check("task card: a decision text that carries the file's own markers (an indented `## Notes`, `## Deliverables`, a `| 1 |` row) is inert — the file parses back to no notes and its own rows, and a re-render from the parse is byte-identical",
    () => {
      const texts = new Map([["D4", "Use this shape:\n\n    ## Notes\n    - what was built\n  ## Deliverables\n  | 1 | Fake row | built |\n| # | Deliverable | Outcome |"]]);
      const cardSet = { ...SET, cardDecisions: decisions, cardDecisionTexts: texts };
      const first = renderTaskFile(SAMPLE, cardSet);
      const parsed = parseTaskFile(first);
      const again = renderTaskFile({ ...SAMPLE, notes: parsed.notes }, cardSet);
      const plain = parseTaskFile(renderTaskFile(SAMPLE, SET));
      return parsed.notes === "" && parsed.rowCount === plain.rowCount
        && JSON.stringify(parsed.outcomes) === JSON.stringify(plain.outcomes) && again === first
        && first.includes(String.raw`    \## Notes`) && first.includes(String.raw`  \| 1 | Fake row | built |`);
    }, () => JSON.stringify(parseTaskFile(renderTaskFile(SAMPLE, { ...SET, cardDecisions: decisions,
      cardDecisionTexts: new Map([["D4", "    ## Notes\n    - x"]]) })).notes));
  check("decision texts: the lines under a `D<N>` heading and the text of a plan Adjustment are read in full; a decision with no body has no entry",
    () => {
      const base = tmp("decision-texts");
      fs.writeFileSync(path.join(base, "decisions.md"), "# Decisions\n\n## D4 — Hide Freedom-only elements\nDecided by: the user\nKeep Back, Close and Export.\n\n## D5 — Bare\n## Plan approval\nApproved by: someone\n");
      fs.writeFileSync(path.join(base, "plan.md"), "# Plan\n\n### Adjustments\n\n1. **Keep the Notes tab** — the user asked for it.\n   It stays on the main page.\n2. **Drop History**\n");
      const t = readDecisionTexts(base);
      fs.rmSync(base, { recursive: true, force: true });
      return t.get("D4") === "Decided by: the user\nKeep Back, Close and Export." && !t.has("D5")
        && t.get("Adjustment 1") === "the user asked for it.\nIt stays on the main page." && !t.has("Adjustment 2");
    });
  check("task card: a collapsed whole-run task carries the card with the decisions in force",
    () => {
      const whole = buildTaskSet(RUN, { ...OPTS, decisions, taskBudget: { run: 100000 } }).tasks.find((t) => t.writesTo === ARTIFACT_WHOLE);
      const t = whole && renderTaskFile(whole, { ...SET, cardDecisions: decisions });
      return !!t && t.includes(TASK_CARD_HEADING) && t.includes("- `D4` — Hide every element the Classic page did not have");
    });
  check("task card: a read-only review task has no card — it owns no page code",
    () => !renderTaskFile(taskAt(SET, "child:C1", "Quality gates"), { ...SET, cardDecisions: decisions }).includes(TASK_CARD_HEADING));
  check("task card: the decisions ride on the task set itself, so every path that renders the set — sync, start, decide, revoke — writes the same card",
    () => buildTaskSet(RUN, { ...OPTS, decisions }).cardDecisions === decisions && mergeTaskSet(buildTaskSet(RUN, { ...OPTS, decisions }), []).cardDecisions === decisions);
}
check("renderTaskFile: a read-only task says so instead of naming an artifact — a review that claimed a `writesTo` would block every task that shares its page for no reason",
  () => {
    const review = taskAt(SET, "child:C1", "Quality gates");
    const text = renderTaskFile(review, SET);
    return review.writesTo === "" && /\*\*Writes:\*\* nothing — read-only/.test(text);
  }, () => renderTaskFile(taskAt(SET, "child:C1", "Quality gates"), SET));
check("renderTaskFile: each deliverable row names the plan group it came from — a task spans several groups now, so the `From` column is what keeps the file saying which part of the plan a row is",
  () => /\| # \| From \| Deliverable \| Closed by \|/.test(SAMPLE_TEXT)
    && SAMPLE.rows.every((r) => SAMPLE_TEXT.includes(`| ${r.group} | ${r.label} |`)),
  () => SAMPLE_TEXT);
check("renderTaskFile: every deliverable row of the task is in the rendered table, numbered, with the mechanism that CLOSES it — a machine-checked row names `--verify` and its verifier kind",
  () => SAMPLE.rows.length > 0 && SAMPLE.rows.every((r, i) => new RegExp(String.raw`^\| ${i + 1} \| `, "m").test(SAMPLE_TEXT))
    && SAMPLE.rows.some((r) => r.vk)
    && SAMPLE.rows.filter((r) => r.vk).every((r) => SAMPLE_TEXT.includes("`--verify` (`" + r.vk + "`)")),
  () => SAMPLE_TEXT);
check("renderTaskFile: the deliverable block is marked engine-owned EXCEPT the Outcome column, and the notes block is marked as the caller's — the ownerships are stated in the file, not only in the module",
  /ENGINE-OWNED except the `Outcome` column, which is YOURS/.test(SAMPLE_TEXT) && /YOURS\. Never rewritten/.test(SAMPLE_TEXT),
  () => SAMPLE_TEXT);
check("parseTaskFile: `## Notes` is read back verbatim, with the guidance comment stripped — the caller's own record survives the round trip",
  () => parseTaskFile(renderTaskFile({ ...SAMPLE, notes: "built C1F\nevidence: ev-42" }, SET)).notes === "built C1F\nevidence: ev-42",
  () => JSON.stringify(parseTaskFile(renderTaskFile({ ...SAMPLE, notes: "built C1F\nevidence: ev-42" }, SET)).notes));
check("parseTaskFile: a file with no front matter, and one whose front matter is never terminated, are both reported as `malformed` — the engine says it could not read the status instead of returning a default one",
  () => parseTaskFile("# just a heading\n").malformed === "no front matter"
    && parseTaskFile("---\nid: abc\nstatus: done\n").malformed === "front matter is not terminated"
    && parseTaskFile("---\nid: abc\nstatus: done\n").meta.status === "done",
  () => ({ a: parseTaskFile("# just a heading\n"), b: parseTaskFile("---\nid: abc\nstatus: done\n") }));
check("parseTaskFile: tolerant about WHITESPACE — extra spacing around a front-matter value and around the `## Notes` heading still read",
  () => {
    const p = parseTaskFile("---\nid:   x1  \nstatus:\tdone \n---\n\n##   body\n\n## Notes  \n\n  kept  \n");
    return p.meta.id === "x1" && p.meta.status === "done" && p.notes === "kept";
  }, () => parseTaskFile("---\nid:   x1  \nstatus:\tdone \n---\n\n## Notes  \n\n  kept  \n"));

console.log("\n===== mergeTaskSet: the caller's recorded state survives a re-run =====");
const asExisting = (task, meta = {}, notes = "") => ({
  file: task.file, notes, malformed: null,
  meta: { id: task.id, status: "todo", origin: "engine", pageKey: task.pageKey, group: task.group,
    order: String(task.order), rowsDigest: task.rowsDigest, ...meta },
});
const MERGED = mergeTaskSet(SET, [
  asExisting(taskAt(SET, "main", SCAFFOLD_LABEL), { status: "in-progress" }, "half of the pages minted"),
  asExisting(taskAt(SET, "child:G1", "Quality gates"), { status: "done" }, "guidelines pass clean"),
]);
check("mergeTaskSet: a re-run KEEPS the caller's recorded `status` — the plan's rows are the engine's, the status is not",
  () => taskAt(MERGED, "main", SCAFFOLD_LABEL).status === "in-progress" && taskAt(MERGED, "child:G1", "Quality gates").status === "done",
  () => MERGED.tasks.map((t) => `${t.pageKey}·${t.group}=${t.status}`));
check("mergeTaskSet: a re-run KEEPS the caller's `## Notes` — the record of what was built, what was filed and what blocked is never the engine's to overwrite",
  () => taskAt(MERGED, "main", SCAFFOLD_LABEL).notes === "half of the pages minted"
    && taskAt(MERGED, "child:G1", "Quality gates").notes === "guidelines pass clean",
  () => MERGED.tasks.map((t) => `${t.pageKey}·${t.group}=${JSON.stringify(t.notes)}`));
check("mergeTaskSet: a task with no recorded state is untouched — merging does not invent a status or a note for a task the caller never opened",
  () => MERGED.tasks.filter((t) => t.status !== "todo").length === 2
    && MERGED.tasks.filter((t) => t.notes !== "").length === 2,
  () => MERGED.tasks.map((t) => `${t.status}:${JSON.stringify(t.notes)}`));
check("mergeTaskSet: a file the caller RENAMED keeps its name — the id is the identity, the file name is for a human opening the folder",
  () => {
    const t = taskAt(SET, "main", SCAFFOLD_LABEL);
    const m = mergeTaskSet(SET, [{ ...asExisting(t), file: "01-do-the-pages-first.md" }]);
    return taskAt(m, "main", SCAFFOLD_LABEL).file === "01-do-the-pages-first.md";
  });
check("mergeTaskSet: the engine's deliverable rows always LOSE to the current plan — a stale recorded row set is replaced by the plan's, and the fresh `rowsDigest` is what the rewritten file carries",
  () => {
    const t = taskAt(SET2, "main", SCAFFOLD_LABEL);
    const m = mergeTaskSet(SET2, [asExisting(taskAt(SET, "main", SCAFFOLD_LABEL), { status: "in-progress" })]);
    const got = taskAt(m, "main", SCAFFOLD_LABEL);
    return got.rows.length === t.rows.length && got.rowsDigest === t.rowsDigest
      && got.rows.every((r, i) => r.label === t.rows[i].label);
  }, () => taskAt(mergeTaskSet(SET2, [asExisting(taskAt(SET, "main", SCAFFOLD_LABEL))]), "main", "Pages"));

console.log("\n===== an unrecognised status is reported, never coerced =====");
const BOGUS = mergeTaskSet(SET, [asExisting(taskAt(SET, "main", SCAFFOLD_LABEL), { status: "kinda-done" })]);
check("status vocabulary: an unrecognised `status` is carried through AS-IS, never folded into `todo` — a mistyped status that silently read as 'not done' would re-dispatch a sub-agent onto a page that is already built",
  taskAt(BOGUS, "main", SCAFFOLD_LABEL).status === "kinda-done" && !TASK_STATUSES.includes("kinda-done"),
  () => taskAt(BOGUS, "main", SCAFFOLD_LABEL));
check("status vocabulary: the unrecognised value is REPORTED on the index's Attention section, naming the file and the vocabulary it must use",
  () => {
    const idx = renderTaskIndex(BOGUS);
    return /## Attention/.test(idx) && idx.includes("unrecognised status `kinda-done`") && idx.includes(TASK_STATUSES.join(" / "));
  }, () => renderTaskIndex(BOGUS));
check("status vocabulary: an unrecognised status counts as NEITHER done nor open — it is surfaced as `Other` in the index header rather than padding either number",
  () => /\*\*Done:\*\* 0 · \*\*Open:\*\* \d+ · \*\*Other:\*\* 1/.test(renderTaskIndex(BOGUS)),
  () => renderTaskIndex(BOGUS).split("\n")[2]);
check("unreadable file: a file the engine could not parse in full is refused, NOT read and NOT written — rewriting it would destroy the `## Notes` that record work already done on a stand",
  () => {
    const t = taskAt(SET, "main", SCAFFOLD_LABEL);
    const m = mergeTaskSet(SET, [{ file: t.file, notes: "", malformed: "front matter is not terminated", meta: { id: t.id } }]);
    return (m.blocked || []).some((b) => b.file === t.file && /front matter is not terminated/.test(b.reason))
      && renderTaskIndex(m).includes("NOT READ and NOT WRITTEN");
  }, () => mergeTaskSet(SET, [{ file: taskAt(SET, "main", SCAFFOLD_LABEL).file, notes: "", malformed: "front matter is not terminated", meta: { id: taskAt(SET, "main", SCAFFOLD_LABEL).id } }]).blocked);
check("unreadable file: a file with NO readable `id` is refused the same way — filtering it out as absent is what let a corrupted file's notes be overwritten by a task the engine then read as new",
  () => {
    const m = mergeTaskSet(SET, [{ file: "task-hand-edited.md", notes: "built already", malformed: "no front matter", meta: {} }]);
    return (m.blocked || []).some((b) => b.file === "task-hand-edited.md") && renderTaskIndex(m).includes("task-hand-edited.md");
  }, () => mergeTaskSet(SET, [{ file: "task-hand-edited.md", notes: "x", malformed: "no front matter", meta: {} }]).blocked);
check("unreadable file: its QUEUE ROW says `⚠ unread`, never the fresh task's default `todo` — the refused file may record `done`, and reading `todo` off the queue is how a sub-agent gets dispatched onto a page that is already built",
  () => {
    const t = taskAt(SET, "main", SCAFFOLD_LABEL);
    const m = mergeTaskSet(SET, [{ file: t.file, notes: "built already", malformed: "no front matter", meta: {} , }]);
    const broken = mergeTaskSet(SET, [{ file: t.file, notes: "x", malformed: "front matter is not terminated", meta: { id: t.id } }]);
    const idx = renderTaskIndex(broken);
    const row = idx.split("\n").find((l) => l.includes(t.file) && l.startsWith("|"));
    return m.blocked.length === 1 && /⚠ unread/.test(row) && !/☐ todo/.test(row);
  }, () => renderTaskIndex(mergeTaskSet(SET, [{ file: taskAt(SET, "main", SCAFFOLD_LABEL).file, notes: "x", malformed: "front matter is not terminated", meta: { id: taskAt(SET, "main", SCAFFOLD_LABEL).id } }])));
check("unreadable file: it counts as `Other`, not as an OPEN task — the queue must not claim to know a status nobody recorded",
  () => {
    const t = taskAt(SET, "main", SCAFFOLD_LABEL);
    const idx = renderTaskIndex(mergeTaskSet(SET, [{ file: t.file, notes: "x", malformed: "front matter is not terminated", meta: { id: t.id } }]));
    return /\*\*Other:\*\* 1/.test(idx) && new RegExp(String.raw`\*\*Open:\*\* ${SET.tasks.length - 1}`).test(idx);
  }, () => renderTaskIndex(mergeTaskSet(SET, [{ file: taskAt(SET, "main", SCAFFOLD_LABEL).file, notes: "x", malformed: "front matter is not terminated", meta: { id: taskAt(SET, "main", SCAFFOLD_LABEL).id } }])).split("\n")[2]);
check("duplicate id: when two files claim one `id` the engine cannot tell whose record it holds, so BOTH are refused and named — never a coin flip on `readdir` order that overwrites one of them",
  () => {
    const t = taskAt(SET, "main", SCAFFOLD_LABEL);
    const m = mergeTaskSet(SET, [asExisting(t, { status: "done" }), { ...asExisting(t, { status: "in-progress" }), file: "task-copy.md" }]);
    const files = new Set((m.blocked || []).map((b) => b.file));
    return files.has(t.file) && files.has("task-copy.md")
      && (m.blocked || []).every((b) => /claimed by more than one file/.test(b.reason));
  }, () => mergeTaskSet(SET, [asExisting(taskAt(SET, "main", SCAFFOLD_LABEL), { status: "done" }), { ...asExisting(taskAt(SET, "main", SCAFFOLD_LABEL), { status: "in-progress" }), file: "task-copy.md" }]).blocked);
check("duplicate id: an ORCHESTRATOR file carrying an engine task's `id` never becomes that task's record — copying a task file as a template would otherwise have the engine write the plan's rows into the file it promises never to rewrite",
  () => {
    const t = taskAt(SET, "main", SCAFFOLD_LABEL);
    const orch = { ...asExisting(t, { status: "in-progress" }), file: "task-orch-copy.md", meta: { ...asExisting(t, { status: "in-progress" }).meta, origin: "orchestrator" } };
    const m = mergeTaskSet(SET, [orch]);
    const same = m.tasks.find((x) => x.id === t.id);
    return same.origin === "engine" && same.file === t.file && same.status === "todo";
  }, () => mergeTaskSet(SET, [{ ...asExisting(taskAt(SET, "main", SCAFFOLD_LABEL), { status: "in-progress" }), file: "task-orch-copy.md", meta: { ...asExisting(taskAt(SET, "main", SCAFFOLD_LABEL), { status: "in-progress" }).meta, origin: "orchestrator" } }]).tasks.filter((x) => x.id === taskAt(SET, "main", SCAFFOLD_LABEL).id));

check("duplicate id: that orchestrator file is REFUSED by name rather than dropped — a file that appears in no queue row and on no `## Attention` line is one `syncTaskDir` would happily write the engine task over",
  () => {
    const t = taskAt(SET, "main", SCAFFOLD_LABEL);
    const orch = { ...asExisting(t, { status: "in-progress" }), file: "task-orch-copy.md", meta: { ...asExisting(t, { status: "in-progress" }).meta, origin: "orchestrator" } };
    const m = mergeTaskSet(SET, [orch]);
    const b = (m.blocked || []).find((x) => x.file === "task-orch-copy.md");
    return Boolean(b) && /also claimed by an engine task/.test(b.reason) && b.id === t.id
      && m.tasks.find((x) => x.id === t.id).unread === true;
  }, () => mergeTaskSet(SET, [{ ...asExisting(taskAt(SET, "main", SCAFFOLD_LABEL), { status: "in-progress" }), file: "task-orch-copy.md", meta: { ...asExisting(taskAt(SET, "main", SCAFFOLD_LABEL), { status: "in-progress" }).meta, origin: "orchestrator" } }]).blocked);
check("unreadable file: the refusal is linked by `id`, not by filename — a corrupted file the caller RENAMED still makes its task read `unread`, or the queue would dispatch a sub-agent onto a page whose only record (possibly `done`) sits in that file",
  () => {
    const t = taskAt(SET, "main", SCAFFOLD_LABEL);
    const m = mergeTaskSet(SET, [{ file: "renamed-by-hand.md", notes: "", malformed: "front matter is not terminated", meta: { id: t.id } }]);
    const same = m.tasks.find((x) => x.id === t.id);
    return same.unread === true && (m.blocked || []).some((b) => b.file === "renamed-by-hand.md" && b.id === t.id);
  }, () => mergeTaskSet(SET, [{ file: "renamed-by-hand.md", notes: "", malformed: "front matter is not terminated", meta: { id: taskAt(SET, "main", SCAFFOLD_LABEL).id } }]).tasks.filter((x) => x.id === taskAt(SET, "main", SCAFFOLD_LABEL).id));

console.log("\n===== a recorded status whose deliverables later changed is flagged =====");
// The recorded state is manifest A's; the plan is now manifest C's, whose `main · Form — Coverage (verified)`
// carries a different row set. `driftedOn(status)` is that one situation with the status varied.
const driftedOn = (status) => taskAt(mergeTaskSet(SET3, [asExisting(taskAt(SET, "main", DRIFT_GROUP), { status })]), "main", DRIFT_GROUP);
const DRIFT = driftedOn("done");
check("drift: a task recorded `done` against one row set, whose plan rows have CHANGED since, is flagged `drifted` — the row set it was closed against is not the row set now in the file",
  DRIFT.drifted === true, () => DRIFT);
check("drift: the flag is on the index's Attention section, naming `done` and telling the caller to re-check the task against the rows now in its file and to reopen it with `status: todo`",
  () => {
    const idx = renderTaskIndex(mergeTaskSet(SET3, [asExisting(taskAt(SET, "main", DRIFT_GROUP), { status: "done" })]));
    return /recorded `done`, but the plan's deliverables for it have CHANGED since/.test(idx)
      && /re-check it against the rows now in the file/.test(idx)
      && /re-opened \(`status: todo`\) or when the stale `rowsDigest:` line is emptied/.test(idx);
  }, () => renderTaskIndex(mergeTaskSet(SET3, [asExisting(taskAt(SET, "main", DRIFT_GROUP), { status: "done" })])));
check("drift: an UNCHANGED `done` task is NOT flagged — the signal is the changed row set, not the `done` status (else every re-run would cry drift)",
  () => taskAt(mergeTaskSet(SET, [asExisting(taskAt(SET, "main", DRIFT_GROUP), { status: "done" })]), "main", DRIFT_GROUP).drifted === false,
  () => taskAt(mergeTaskSet(SET, [asExisting(taskAt(SET, "main", DRIFT_GROUP), { status: "done" })]), "main", DRIFT_GROUP));
check("drift: EVERY status the caller recorded is falsified by a row change, not only `done` — `in-progress`, `blocked` and `n/a` were all recorded against the older deliverables too, and the Attention line says which one it was",
  () => ["in-progress", "blocked"].every((s) => {
    const t = driftedOn(s);
    return t.drifted === true
      && renderTaskIndex(mergeTaskSet(SET3, [asExisting(taskAt(SET, "main", DRIFT_GROUP), { status: s })]))
        .includes(`status \`${s}\` was recorded against an OLDER set of deliverables`);
  }), () => ["in-progress", "blocked"].map((s) => ({ s, drifted: driftedOn(s).drifted })));
check("drift: a task back at `todo` is NOT flagged and ADOPTS the current rows — reopening a task is what clears the held digest, so a re-opened task does not carry a warning about work nobody claims any more",
  () => {
    const t = driftedOn("todo");
    return t.drifted === false && t.recordedDigest === taskAt(SET3, "main", DRIFT_GROUP).rowsDigest;
  }, () => driftedOn("todo"));
check("drift: the digest the status was recorded AGAINST is what the rewritten file keeps for as long as that status stands — writing the current one would erase the warning on the very re-slice that must raise it",
  () => {
    const held = taskAt(SET, "main", DRIFT_GROUP).rowsDigest;
    const { meta } = parseTaskFile(renderTaskFile(DRIFT, SET3));
    return meta.rowsDigest === held && held !== taskAt(SET3, "main", DRIFT_GROUP).rowsDigest;
  }, () => parseTaskFile(renderTaskFile(DRIFT, SET3)).meta);
check("drift: the flagged task's DELIVERABLE rows are still the plan's current ones — the warning is about the recorded status, and it never freezes the task on the row set it was recorded for",
  () => {
    const now = taskAt(SET3, "main", DRIFT_GROUP);
    return DRIFT.rows.length === now.rows.length && DRIFT.rows.every((r, i) => r.label === now.rows[i].label);
  }, () => ({ merged: DRIFT.rows.map((r) => r.label), plan: taskAt(SET3, "main", DRIFT_GROUP).rows.map((r) => r.label) }));

console.log("\n===== agentNonce: one sub-agent per task, checked OUTSIDE the loop that could break it =====");
// The observed failure this exists for: an orchestrator handed 12 task files to 5 sub-agents and 10 to 1. The
// orchestrator composes the prompt and reads the reply, so it cannot also be the evidence that it dispatched one
// sub-agent per task. A nonce the sub-agent mints for itself is evidence neither of them controls.
const withNonce = (task, nonce, status = "done") => ({
  file: task.file, notes: "", malformed: null,
  meta: { id: task.id, status, origin: "engine", pageKey: task.pageKey, group: task.group,
    order: String(task.order), rowsDigest: task.rowsDigest, agentNonce: nonce },
});
check("agentNonce: a nonce recorded by the sub-agent SURVIVES a re-run — it is the caller's record like `status` and `## Notes`, and rewriting it away would erase the one fact that shows which session closed the task",
  () => {
    const t = taskAt(SET, "main", DRIFT_GROUP);
    const m = mergeTaskSet(SET, [withNonce(t, "sa-7f3c")]);
    return taskAt(m, "main", DRIFT_GROUP).agentNonce === "sa-7f3c"
      && parseTaskFile(renderTaskFile(taskAt(m, "main", DRIFT_GROUP), m)).meta.agentNonce === "sa-7f3c";
  }, () => taskAt(mergeTaskSet(SET, [withNonce(taskAt(SET, "main", DRIFT_GROUP), "sa-7f3c")]), "main", DRIFT_GROUP));
check("agentNonce: the SAME nonce on two task files is reported — that is one sub-agent that closed both, which is the contract violation, and it is found without asking either the orchestrator or the sub-agent",
  () => {
    const a = taskAt(SET, "main", DRIFT_GROUP), b = taskAt(SET, "child:C1", DRIFT_GROUP);
    const idx = renderTaskIndex(mergeTaskSet(SET, [withNonce(a, "sa-dup"), withNonce(b, "sa-dup")]));
    return /## Attention/.test(idx) && idx.includes("`agentNonce: sa-dup` is on 2 task files")
      && idx.includes(a.file) && idx.includes(b.file) && /one sub-agent per task/i.test(idx);
  }, () => renderTaskIndex(mergeTaskSet(SET, [withNonce(taskAt(SET, "main", DRIFT_GROUP), "sa-dup"),
    withNonce(taskAt(SET, "child:C1", DRIFT_GROUP), "sa-dup")])));
check("agentNonce: DISTINCT nonces are not reported — the signal is one session closing several tasks, not the presence of a nonce, else every honest run would raise it",
  () => {
    const a = taskAt(SET, "main", DRIFT_GROUP), b = taskAt(SET, "child:C1", DRIFT_GROUP);
    const idx = renderTaskIndex(mergeTaskSet(SET, [withNonce(a, "sa-1"), withNonce(b, "sa-2")]));
    return !/agentNonce/.test(idx);
  }, () => renderTaskIndex(mergeTaskSet(SET, [withNonce(taskAt(SET, "main", DRIFT_GROUP), "sa-1"),
    withNonce(taskAt(SET, "child:C1", DRIFT_GROUP), "sa-2")])));
check("agentNonce: an OPEN task with no nonce is not reported — nobody has closed it, so there is nothing it has failed to show",
  () => !/agentNonce/.test(renderTaskIndex(mergeTaskSet(SET, []))),
  () => renderTaskIndex(mergeTaskSet(SET, [])));
check("agentNonce: a task recorded `done` with an EMPTY nonce IS reported — leaving the field blank is the cheaper evasion, and reporting only duplicates would miss the session that closed ten tasks at once and marked none of them",
  () => {
    const t = taskAt(SET, "main", DRIFT_GROUP);
    const idx = renderTaskIndex(mergeTaskSet(SET, [withNonce(t, "")]));
    return /recorded `done` with NO `agentNonce`/.test(idx) && idx.includes(t.file);
  }, () => renderTaskIndex(mergeTaskSet(SET, [withNonce(taskAt(SET, "main", DRIFT_GROUP), "")])));
check("agentNonce: `in-progress` is NOT reported for a missing nonce — the sub-agent writes its file before it finishes, so the mark is required at `done` and not before",
  () => !/agentNonce/.test(renderTaskIndex(mergeTaskSet(SET, [withNonce(taskAt(SET, "main", DRIFT_GROUP), "", "in-progress")]))),
  () => renderTaskIndex(mergeTaskSet(SET, [withNonce(taskAt(SET, "main", DRIFT_GROUP), "", "in-progress")])));
check("agentNonce: the duplicate is caught END TO END on disk — two files that record the same nonce raise it on the regenerated index, which is where the orchestrator would actually meet it",
  () => {
    const dir = tmp("nonce");
    const first = syncTaskDir(dir, RUN, OPTS);
    for (const key of ["main", "child:C1"]) {
      const f = path.join(dir, taskAt(first, key, DRIFT_GROUP).file);
      fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("status: todo", "status: done").replace("agentNonce:", "agentNonce: sa-same"));
    }
    syncTaskDir(dir, RUN, OPTS);
    const idx = readIndex(dir);
    fs.rmSync(dir, { recursive: true, force: true });
    return idx.includes("`agentNonce: sa-same` is on 2 task files");
  });

console.log("\n===== an orchestrator-authored task is read, never authored =====");
const ORCH_FILE = "task-orchestrator-deploy.md";
const orchExisting = (order, notes = "package pushed to the stand") => ({
  file: ORCH_FILE, notes, malformed: null,
  meta: { id: "orch0001", status: "in-progress", origin: "orchestrator", pageKey: "main", group: "Deploy the package", order },
});
check("origin: orchestrator: an orchestrator-authored task is carried through with its own status, notes and file, and is NEVER listed as stale — it is not the engine's to author or to retire",
  () => {
    const m = mergeTaskSet(SET, [orchExisting("3")]);
    const t = m.tasks.find((x) => x.origin === "orchestrator");
    return t?.status === "in-progress" && t.notes === "package pushed to the stand" && t.file === ORCH_FILE
      && t.group === "Deploy the package" && (m.stale || []).length === 0;
  }, () => mergeTaskSet(SET, [orchExisting("3")]));
check("origin: orchestrator: it is placed in the queue by its OWN `order` field — an `order: 3` task sits among the engine tasks rather than being appended at the end",
  () => {
    const m = mergeTaskSet(SET, [orchExisting("3")]);
    const at = m.tasks.findIndex((t) => t.origin === "orchestrator");
    return at > 0 && at < m.tasks.length - 1;
  }, () => mergeTaskSet(SET, [orchExisting("3")]).tasks.map((t) => `${t.order}:${t.origin}:${t.group}`));
check("origin: orchestrator: an `order` that is absent or unparseable sorts it AFTER every engine task instead of at the front — an unreadable field must not jump the queue",
  () => [undefined, "later"].every((o) => {
    const m = mergeTaskSet(SET, [orchExisting(o)]);
    return m.tasks[m.tasks.length - 1].origin === "orchestrator";
  }), () => mergeTaskSet(SET, [orchExisting("later")]).tasks.map((t) => `${t.order}:${t.origin}`));
check("origin: orchestrator: the merged set still carries a dense 1..N `order` with the orchestrator task in it — the queue the caller walks has no hole where the adopted task sits",
  () => {
    const m = mergeTaskSet(SET, [orchExisting("3")]);
    return m.tasks.every((t, i) => t.step === i + 1) && m.tasks.length === SET.tasks.length + 1;
  }, () => mergeTaskSet(SET, [orchExisting("3")]).tasks.map((t) => `${t.step}:${t.origin}`));
check("origin: orchestrator: `step` is the QUEUE position and is NOT written back into the orchestrator's own file — its declared `order` stands, because the engine never rewrites that file, and calling both `#` invited reading two different facts as one number",
  () => {
    const m = mergeTaskSet(SET, [orchExisting("3")]);
    const orch = m.tasks.find((t) => t.origin === "orchestrator");
    return orch.order === 3 && orch.step !== orch.order;
  }, () => mergeTaskSet(SET, [orchExisting("3")]).tasks.map((t) => `${t.step}/${t.order}:${t.origin}`));

console.log("\n===== the write chain is re-derived over the MERGED queue =====");
// `buildTaskSet` chains the tasks it authored. An orchestrator task is adopted afterwards and may declare a
// `writesTo` of its own — a repair task added for a page the engine already sliced is exactly that shape.
const orchWriter = (id, order, writesTo, dependsOn = "") => ({
  file: `task-orch-${id}.md`, notes: "", malformed: null,
  meta: { id, status: "todo", origin: "orchestrator", pageKey: "main", group: "Repair the form page",
    order: String(order), writesTo, dependsOn },
});
check("merged chain: an ORCHESTRATOR task that writes a page the engine already sliced is CHAINED to the engine task before it — sliced-time chaining alone left it in the queue writing a page body with nothing depending on it, which is the arrangement `writesTo` exists to make impossible",
  () => {
    const m = mergeTaskSet(SET, [orchWriter("orchw001", 99, "page:main")]);
    const orch = m.tasks.find((t) => t.id === "orchw001");
    const enginePage = m.tasks.filter((t) => t.artifact === "page:main" && t.origin === "engine");
    return orch.dependsOn.includes(enginePage.at(-1).id);
  }, () => mergeTaskSet(SET, [orchWriter("orchw001", 99, "page:main")]).tasks.map((t) => `${t.step}:${t.id}:${t.writesTo || "—"}:deps=${t.dependsOn.join(",")}`));
check("merged chain: the invariant holds on the MERGED set, not only on a fresh slice — every task writing one artifact is chained to the previous writer of it, engine and orchestrator tasks alike",
  () => {
    const m = mergeTaskSet(SET, [orchWriter("orchw002", 99, "page:main"), orchWriter("orchw003", 100, "page:main")]);
    const byArtifact = new Map();
    for (const t of m.tasks.filter((x) => x.writesTo)) {
      if (!byArtifact.has(t.writesTo)) byArtifact.set(t.writesTo, []);
      byArtifact.get(t.writesTo).push(t);
    }
    return [...byArtifact.values()].every((ts) => ts.slice(1).every((t, i) => t.dependsOn.includes(ts[i].id)));
  }, () => mergeTaskSet(SET, [orchWriter("orchw002", 99, "page:main"), orchWriter("orchw003", 100, "page:main")])
    .tasks.map((t) => `${t.step}:${t.id}:${t.writesTo || "—"}:deps=${t.dependsOn.join(",")}`));
check("merged chain: a dependency the ORCHESTRATOR declared is KEPT and added to, never replaced — it knows things about its own task the engine does not",
  () => {
    const m = mergeTaskSet(SET, [orchWriter("orchw004", 99, "page:main", "some-earlier-id")]);
    const orch = m.tasks.find((t) => t.id === "orchw004");
    return orch.dependsOn.includes("some-earlier-id") && orch.dependsOn.length > 1;
  }, () => mergeTaskSet(SET, [orchWriter("orchw004", 99, "page:main", "some-earlier-id")]).tasks.find((t) => t.id === "orchw004"));
check("merged chain: a read-only orchestrator task (no `writesTo`) joins no chain and blocks nobody — it still waits on the reference cache like everything else",
  () => {
    const m = mergeTaskSet(SET, [orchWriter("orchw005", 99, "")]);
    const orch = m.tasks.find((t) => t.id === "orchw005");
    const refs = m.tasks.find((t) => t.artifact === ARTIFACT_REFS);
    return orch.dependsOn.join(",") === refs.id
      && m.tasks.every((t) => !t.dependsOn.includes("orchw005"));
  }, () => mergeTaskSet(SET, [orchWriter("orchw005", 99, "")]).tasks.map((t) => `${t.id}:deps=${t.dependsOn.join(",")}`));
check("merged chain: no task depends on itself and every link points BACKWARDS in the queue — chaining by queue order is what makes a cycle impossible",
  () => {
    const m = mergeTaskSet(SET, [orchWriter("orchw006", 3, "page:main")]);
    const at = new Map(m.tasks.map((t) => [t.id, t.step]));
    return m.tasks.every((t) => !t.dependsOn.includes(t.id)
      && t.dependsOn.every((d) => !at.has(d) || at.get(d) < t.step));
  }, () => mergeTaskSet(SET, [orchWriter("orchw006", 3, "page:main")]).tasks.map((t) => `${t.step}:${t.id}→${t.dependsOn.join(",")}`));

console.log("\n===== an engine task that left the plan becomes stale, and is NOT deleted =====");
const GONE = mergeTaskSet(SET, [asExisting(taskAt(SET2, "child:C2", "Page build"), { status: "done" }, "built on the stand already")]);
check("stale: an engine task absent from the plan is reported as `stale` rather than being dropped silently",
  () => (GONE.stale || []).length === 1 && GONE.stale[0].file === taskAt(SET2, "child:C2", "Page build").file
    && !GONE.tasks.some((t) => t.id === taskAt(SET2, "child:C2", "Page build").id),
  () => GONE.stale);
check("stale: it is listed on the index with the reason it is KEPT — deleting the file is how a record of work already done on a stand disappears",
  () => {
    const idx = renderTaskIndex(GONE);
    return /## Attention/.test(idx) && /no longer in the plan \(kept, not deleted/.test(idx)
      && idx.includes(taskAt(SET2, "child:C2", "Page build").file);
  }, () => renderTaskIndex(GONE));

console.log("\n===== renderTaskIndex: derived, and complete =====");
check("renderTaskIndex: every task in the set has a row, in queue order, linking to its own file — the index is the queue the orchestrator walks",
  () => {
    const m = mergeTaskSet(SET, []);
    const idx = renderTaskIndex(m);
    return m.tasks.every((t) => idx.includes(`| ${t.step} | ${t.group} | \`${t.pageKey}\` |`) && idx.includes(`[${t.file}](${t.file})`));
  }, () => renderTaskIndex(SET));
check("renderTaskIndex: it states in the file itself that it is DERIVED and carries no fact of its own, and it names the plan version the folder was sliced from",
  () => /DERIVED FILE/.test(renderTaskIndex(SET)) && /it carries no fact/i.test(renderTaskIndex(SET))
    && /\*\*Plan version:\*\*/.test(renderTaskIndex(SET)),
  () => renderTaskIndex(SET).split("\n").slice(0, 8).join("\n"));
check("renderTaskIndex: with nothing to report there is NO Attention section — a clean run must not print an empty warning block for the caller to interpret",
  !/## Attention/.test(renderTaskIndex(SET)), () => renderTaskIndex(SET));

console.log("\n===== syncTaskDir: the task file is the record, the index is regenerated =====");
{
  const dir = tmp("sync");
  const first = syncTaskDir(dir, RUN, OPTS);
  const written = fs.readdirSync(dir).filter((f) => f !== TASK_INDEX_FILE).sort();
  check("syncTaskDir: it creates the folder and writes one file per task plus the index, and returns the set it wrote",
    written.length === first.tasks.length && first.tasks.every((t) => written.includes(t.file))
      && fs.existsSync(path.join(dir, TASK_INDEX_FILE)),
    () => ({ written, tasks: first.tasks.map((t) => t.file) }));
  // The caller records progress the only way the design sanctions: in the task's OWN file.
  const target = taskAt(first, "child:G1", "Quality gates");
  const p = path.join(dir, target.file);
  fs.writeFileSync(p, allBuilt(fs.readFileSync(p, "utf8")) + "\nguidelines pass filed as ev-7\n");
  const second = syncTaskDir(dir, RUN, OPTS);
  check("syncTaskDir: a re-run reads the recorded state back OFF THE FILES — the status and the notes written into one task file survive, and the index counts them",
    () => taskAt(second, "child:G1", "Quality gates").status === "done"
      && taskAt(second, "child:G1", "Quality gates").notes === "guidelines pass filed as ev-7"
      && /guidelines pass filed as ev-7/.test(fs.readFileSync(p, "utf8"))
      && /\*\*Done:\*\* 1 /.test(readIndex(dir)),
    () => ({ task: taskAt(second, "child:G1", "Quality gates"), header: readIndex(dir).split("\n")[2] }));
  // The index is DERIVED: editing it changes nothing, in both directions.
  fs.writeFileSync(path.join(dir, TASK_INDEX_FILE), "# hand-written nonsense\n");
  const third = syncTaskDir(dir, RUN, OPTS);
  check("syncTaskDir: the index is REGENERATED from the task files — an index destroyed (or a write killed halfway) costs nothing, because it carries no fact of its own",
    () => !/hand-written nonsense/.test(readIndex(dir)) && /DERIVED FILE/.test(readIndex(dir))
      && third.tasks.every((t) => readIndex(dir).includes(`[${t.file}](${t.file})`)),
    () => readIndex(dir).slice(0, 300));
  fs.writeFileSync(path.join(dir, TASK_INDEX_FILE), readIndex(dir).replaceAll("☐ todo", "✅ done"));
  const fourth = syncTaskDir(dir, RUN, OPTS);
  check("syncTaskDir: EDITING the index changes nothing — a status typed into the derived table is overwritten by what the task's own file says, so the two can never disagree about what is built",
    () => fourth.tasks.filter((t) => t.status === "done").length === 1 && /\*\*Done:\*\* 1 /.test(readIndex(dir)),
    () => ({ done: fourth.tasks.filter((t) => t.status === "done").map((t) => t.file), header: readIndex(dir).split("\n")[2] }));
  // An ORCHESTRATOR file dropped into the folder by hand: never rewritten, never removed.
  const orchPath = path.join(dir, ORCH_FILE);
  const ORCH_BODY = "---\nid: orch0001\nstatus: in-progress\norigin: orchestrator\npageKey: main\ngroup: Deploy the package\norder: 3\n---\n\n# Deploy the package\n\n## Notes\n\npackage pushed to the stand\n";
  fs.writeFileSync(orchPath, ORCH_BODY);
  const fifth = syncTaskDir(dir, RUN, OPTS);
  check("syncTaskDir: an `origin: orchestrator` file in the folder is left BYTE-FOR-BYTE as it was, is placed in the order by its own `order`, and appears on the index — read, never authored",
    // Its BODY is untouched. The `status:` line and the stamp beside it are the engine's, and a file that never
    // had a stamp acquires one the first time the engine writes its status.
    () => sansStatusLines(fs.readFileSync(orchPath, "utf8")) === sansStatusLines(ORCH_BODY)
      && fifth.tasks.some((t) => t.origin === "orchestrator" && t.file === ORCH_FILE)
      && readIndex(dir).includes(`[${ORCH_FILE}](${ORCH_FILE})`),
    () => ({ unchanged: fs.readFileSync(orchPath, "utf8") === ORCH_BODY, index: readIndex(dir) }));
  // An adopted `id` is free text from outside the engine, and it is interpolated into the `--start` commands the
  // CLI prints for a human to paste into a shell. A file whose `id` is not a task id is refused by name, exactly
  // as a colliding one is — and it never reaches the queue, so nothing carries that text onward.
  {
    const badPath = path.join(dir, "orch-bad-id.md");
    const BAD_ID = "x; rm -rf $HOME";
    fs.writeFileSync(badPath, `---
id: ${BAD_ID}
status: todo
origin: orchestrator
pageKey: main
group: Bad id
order: 4
---

## Notes

n/a
`);
    const withBad = syncTaskDir(dir, RUN, OPTS);
    check("syncTaskDir: an adopted file whose `id` is not a task id is REFUSED by name and never enters the queue — the id is interpolated into a command a human pastes into a shell, so its shape is checked where the file is adopted rather than trusted downstream",
      () => (withBad.blocked || []).some((b) => b.file === "orch-bad-id.md" && /not a task id/.test(b.reason))
        && !withBad.tasks.some((t) => t.id === BAD_ID),
      () => ({ blocked: (withBad.blocked || []).map((b) => b.file), ids: withBad.tasks.map((t) => t.id) }));
    fs.rmSync(badPath, { force: true });
    syncTaskDir(dir, RUN, OPTS);
  }
  check("syncTaskDir: an ENGINE task file IS rewritten from the plan — an edit to its deliverable table is replaced, because the rows are the plan's and the plan may have changed",
    () => {
      const ep = path.join(dir, taskAt(fifth, "main", SCAFFOLD_LABEL).file);
      fs.writeFileSync(ep, fs.readFileSync(ep, "utf8").replace(/^\| 1 \| .*$/m, "| 1 | a row I invented | nothing |"));
      syncTaskDir(dir, RUN, OPTS);
      return !/a row I invented/.test(fs.readFileSync(ep, "utf8"));
    });
  // DRIFT, end to end on disk: a task closed on one plan, re-sliced against a plan whose rows for it moved.
  check("syncTaskDir: a status recorded in a file, re-sliced against a plan whose rows for that task CHANGED, is flagged on the index and keeps the digest it was recorded against — the whole point of the folder is that a closed task cannot quietly stand for deliverables it was never closed against",
    () => {
      const dp = path.join(dir, taskAt(SET, "main", DRIFT_GROUP).file);
      // Closed the LEGACY way on purpose: this fixture is about a status recorded against an older row set, and
      // cells would make the re-slice compute `partial` and print that remedy instead of the drift one.
      fs.writeFileSync(dp, asLegacyBody(fs.readFileSync(dp, "utf8")).replace("status: todo", "status: done"));
      const drifted = syncTaskDir(dir, RUN3, OPTS3);
      return taskAt(drifted, "main", DRIFT_GROUP).drifted === true
        && /the plan's deliverables for it have CHANGED since/.test(readIndex(dir))
        && parseTaskFile(fs.readFileSync(dp, "utf8")).meta.rowsDigest === taskAt(SET, "main", DRIFT_GROUP).rowsDigest;
    }, () => readIndex(dir));
  check("syncTaskDir: re-opening that task (`status: todo`) clears the flag and adopts the plan's current rows — the warning is not sticky once the caller has acted on it",
    () => {
      const dp = path.join(dir, taskAt(SET, "main", DRIFT_GROUP).file);

      fs.writeFileSync(dp, fs.readFileSync(dp, "utf8").replace("status: done", "status: todo"));
      const reopened = syncTaskDir(dir, RUN3, OPTS3);
      return taskAt(reopened, "main", DRIFT_GROUP).drifted === false
        && !/the plan's deliverables for it have CHANGED since/.test(readIndex(dir))
        && parseTaskFile(fs.readFileSync(dp, "utf8")).meta.rowsDigest === taskAt(SET3, "main", DRIFT_GROUP).rowsDigest;
    }, () => readIndex(dir));
  syncTaskDir(dir, RUN, OPTS);   // back to plan A before the grow/shrink pair below
  // Grow the plan (manifest B), then shrink it back: `child:C2`'s files are on disk while the plan omits them.
  const grown = syncTaskDir(dir, RUN2, OPTS2);
  const c2File = taskAt(SET2, "child:C2", "Page build").file;
  check("syncTaskDir: a RENAMED corrupted file gets no duplicate written beside it — the fresh `todo` file the engine would otherwise emit is a second record for one task, and the queue would schedule the wrong one",
    () => {
      const d2 = tmp("renamed");
      const t = taskAt(SET, "main", SCAFFOLD_LABEL);
      const broken = path.join(d2, "renamed-by-hand.md");
      fs.writeFileSync(broken, `---\nid: ${t.id}\nstatus: done\n`);   // front matter never terminated
      const before = fs.readFileSync(broken, "utf8");
      const merged = syncTaskDir(d2, RUN, OPTS);
      return !fs.existsSync(path.join(d2, t.file))
        && fs.readFileSync(broken, "utf8") === before
        && merged.tasks.find((x) => x.id === t.id).unread === true;
    },
    () => "see the folder listing for the renamed-refusal case");
  check("syncTaskDir: NOTHING is ever deleted — a plan that GREW keeps every file already in the folder, the orchestrator's included",
    () => grown.tasks.length > fifth.tasks.length && fs.existsSync(orchPath)
      && fifth.tasks.every((t) => fs.existsSync(path.join(dir, t.file))),
    () => fs.readdirSync(dir));
  const shrunk = syncTaskDir(dir, RUN, OPTS);
  check("syncTaskDir: a task file whose task LEFT the plan stays on disk and is listed as stale on the index — a folder is a record of work done on a stand, and deleting a file is how that record disappears",
    () => fs.existsSync(path.join(dir, c2File)) && (shrunk.stale || []).some((s) => s.file === c2File)
      && /no longer in the plan \(kept, not deleted/.test(readIndex(dir)) && readIndex(dir).includes(c2File),
    () => ({ stale: shrunk.stale, exists: fs.existsSync(path.join(dir, c2File)) }));
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log("\n===== the split: a cut decided once, validated here, frozen in the folder =====");
// The fixture's whole plan, as a split file would name it. Built FROM the groups so the test cannot drift out of
// step with the plan: a hand-typed row list would start passing for the wrong reason the moment a row changed.
const allRows = (pageKey) => GROUPS.filter((g) => g.pageKey === pageKey).flatMap((g) => g.rows.map((r) => r.label));
const splitItem = (id, pageKey, writesTo, rows, extra = {}) => ({ id, title: id, pageKey, writesTo, rows, ...extra });
// One item per page, in the order the engine builds the page BODIES — leaf-first, so `main` comes after the children
// whose related lists it wires. Read off the engine's own queue rather than re-derived here.
function bodyOrder(set) {
  return [...new Set(set.tasks.filter((t) => t.writesTo && t.artifact !== ARTIFACT_SCAFFOLD).map((t) => t.pageKey))];
}
const SPLIT_KEYS = bodyOrder(SET);
const FULL_SPLIT = { planVersion: RUN.planVersion, items: SPLIT_KEYS.map((k) =>
  splitItem(`build-${slugKey(k)}`, k, k === "main" ? "main" : k, allRows(k))) };
function slugKey(k) { return k.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-/, "").replace(/-$/, ""); }

// The four deliberately-broken variants, built once so the assertion and its failure detail cannot drift apart.
const withItem = (extra) => ({ ...FULL_SPLIT, items: [...FULL_SPLIT.items, extra] });
const mapMain = (fn) => ({ ...FULL_SPLIT, items: FULL_SPLIT.items.map((i) => i.pageKey === "main" ? fn(i) : i) });
const DUP_SPLIT = () => withItem(splitItem("second-claim", "main", "main", [allRows("main")[0]]));
const BOGUS_SPLIT = () => withItem(splitItem("invented", "main", "main", ["Build the thing the plan forgot"]));
const SHORT_SPLIT = () => mapMain((i) => ({ ...i, rows: i.rows.slice(1) }));
const BAD_WRITES_SPLIT = () => mapMain((i) => ({ ...i, writesTo: "mian" }));

check("split (anti-vacuity): the fixture split really covers EVERY plan row across all four pages — otherwise the coverage checks below pass because there is nothing to miss",
  () => {
    const inSplit = FULL_SPLIT.items.flatMap((i) => i.rows).length;
    const inPlan = GROUPS.flatMap((g) => g.rows).length;
    return inSplit === inPlan && inPlan > 30;
  }, () => ({ split: FULL_SPLIT.items.flatMap((i) => i.rows).length, plan: GROUPS.flatMap((g) => g.rows).length }));
check("split: a complete cut builds a task per ITEM — the seams are the file's, and the engine's own budget does not decide them",
  () => {
    const set = buildTaskSetFromSplit(RUN, FULL_SPLIT, OPTS);
    const build = set.tasks.filter((t) => t.artifact !== ARTIFACT_REFS);
    return !set.refused && build.length === FULL_SPLIT.items.length
      && build.every((t, i) => t.id === FULL_SPLIT.items[i].id);
  }, () => buildTaskSetFromSplit(RUN, FULL_SPLIT, OPTS).problems
    || buildTaskSetFromSplit(RUN, FULL_SPLIT, OPTS).tasks.map((t) => `${t.order}:${t.id}`));
// The same cut, with each page's rows claimed by GROUP: a plan that gains a deliverable row stays covered.
const GROUP_SPLIT = { planVersion: RUN.planVersion, items: SPLIT_KEYS.map((k) =>
  splitItem(`build-${slugKey(k)}`, k, k === "main" ? "main" : k, [...new Set(GROUPS.filter((g) => g.pageKey === k).map((g) => `@${g.baseTitle}`))])) };
check("split: the item's `id` IS the task's identity — a frozen cut does not move, so the slug someone chose survives any change to the rows inside it (the mechanical slicer had to hash content because it re-decided the cut every run)",
  () => {
    const set = buildTaskSetFromSplit(RUN, GROUP_SPLIT, OPTS);
    const set3 = buildTaskSetFromSplit(RUN3, GROUP_SPLIT, OPTS3);   // manifest C: one task's rows changed
    const a = set.tasks.find((t) => t.id === "build-main");
    const c = set3.tasks.find((t) => t.id === "build-main");
    return a && c && a.id === c.id && a.rowsDigest !== c.rowsDigest;
  }, () => "see build-main across manifests A and C");
check("split: EVERY plan row still lands in exactly one task — the guarantee the mechanical slicer gave is the one the engine keeps when the cut becomes a judgement",
  () => {
    const set = buildTaskSetFromSplit(RUN, FULL_SPLIT, OPTS);
    const planRows = GROUPS.flatMap((g) => g.rows.map((r) => `${g.pageKey} ${r.label}`)).sort((a, b) => a.localeCompare(b));
    const taskRows = set.tasks.filter((t) => t.artifact !== ARTIFACT_REFS)
      .flatMap((t) => t.rows.map((r) => `${t.pageKey} ${r.label}`)).sort((a, b) => a.localeCompare(b));
    return planRows.length === taskRows.length && planRows.every((k, i) => k === taskRows[i]);
  }, () => "row sets differ");
check("split: a row claimed by TWO items is REFUSED and names both — one deliverable handed to two sub-agents is the failure the whole artifact model exists to prevent",
  () => {
    const set = buildTaskSetFromSplit(RUN, DUP_SPLIT(), OPTS);
    return set.refused && set.problems.some((p) => /is claimed 2 times/.test(p) && p.includes("second-claim"));
  }, () => buildTaskSetFromSplit(RUN, DUP_SPLIT(), OPTS).problems);
check("split: a row the plan does NOT have is REFUSED — a split naming work the plan never described would schedule a sub-agent against a deliverable nothing can verify",
  () => {
    const set = buildTaskSetFromSplit(RUN, BOGUS_SPLIT(), OPTS);
    return set.refused && set.problems.some((p) => /claims a row the plan does not have/.test(p));
  }, () => buildTaskSetFromSplit(RUN, BOGUS_SPLIT(), OPTS).problems);
check("split: a plan row in NO item is REFUSED and named, and the engine picks no owner — a row nobody claims is work nobody is scheduled to do, and which item it belongs to is exactly the judgement the split records",
  () => {
    const set = buildTaskSetFromSplit(RUN, SHORT_SPLIT(), OPTS);
    return set.refused && set.tasks.length === 0
      && set.problems.some((p) => /is in NO item/.test(p) && /will not pick an owner/.test(p));
  }, () => buildTaskSetFromSplit(RUN, SHORT_SPLIT(), OPTS).problems);
check("split (anti-vacuity): the SAME split with that row restored resolves and builds — the refusal above is the unclaimed row, not the fixture",
  () => {
    const set = buildTaskSetFromSplit(RUN, FULL_SPLIT, OPTS);
    return !set.refused && set.tasks.length > 0;
  }, () => buildTaskSetFromSplit(RUN, FULL_SPLIT, OPTS).problems);
check("split: matching MASKS DIGITS in counts, and a plan that gains a field keeps a split that claims by GROUP resolving — a split that names rows one by one refuses, naming the new field row to place",
  () => {
    const byGroup = buildTaskSetFromSplit(RUN3, GROUP_SPLIT, OPTS3);   // C: one more field
    const byRow = buildTaskSetFromSplit(RUN3, FULL_SPLIT, OPTS3);
    return !byGroup.refused && byGroup.problems.length === 0 && byRow.refused
      && byRow.problems.some((p) => /Field `MainF2`/.test(p) && /is in NO item/.test(p))
      && rowKey("Side profile — 19 fields") === rowKey("Side profile — 20 fields");
  }, () => ({ byGroup: buildTaskSetFromSplit(RUN3, GROUP_SPLIT, OPTS3).problems, byRow: buildTaskSetFromSplit(RUN3, FULL_SPLIT, OPTS3).problems }));
check("split: a split written when the plan had ONE `Fields — N expected` / `Related lists — N expected` row refuses with the remedy — the row is now one per item, claim them by group or by their own text",
  () => {
    const old = mapMain((i) => ({ ...i, rows: [...i.rows.filter((r) => !/^(Field|Related list) `/.test(r)), "Fields — 1 expected", "Related lists — 1 expected"] }));
    const set = buildTaskSetFromSplit(RUN, old, OPTS);
    return set.refused && ["Fields — 1 expected", "Related lists — 1 expected"].every((l) => set.problems.some((p) => p.includes(l) && /now one row per item/.test(p) && /@Form — Coverage \(verified\)/.test(p)));
  }, () => buildTaskSetFromSplit(RUN, mapMain((i) => ({ ...i, rows: [...i.rows.filter((r) => !/^(Field|Related list) `/.test(r)), "Fields — 1 expected", "Related lists — 1 expected"] })), OPTS).problems);
check("split: an item left with NO rows by a changed plan is reported and KEPT, never deleted — its file may hold the only record of work already done on a stand",
  () => {
    const extra = { ...FULL_SPLIT, items: [...FULL_SPLIT.items, splitItem("gone-from-plan", "main", "main", [])] };
    // An empty `rows` array is refused by `parseSplit`, so this is the runtime shape: an item whose rows all left.
    const resolved = resolveSplit({ items: [{ id: "gone", title: "gone", pageKey: "main", rows: ["a row that left the plan"] }] }, GROUPS, new Map());
    return resolved.errors.length === 1 && /claims a row the plan does not have/.test(resolved.errors[0])
      && parseSplit(JSON.stringify(extra)).errors.some((e) => /claims no rows/.test(e));
  }, () => parseSplit(JSON.stringify({ ...FULL_SPLIT, items: [...FULL_SPLIT.items, splitItem("gone-from-plan", "main", "main", [])] })).errors);
check("split: two items writing ONE page are chained — the file says where the seams are, the engine still guarantees they are never two writers at once",
  () => {
    const rows = allRows("main");
    const two = { ...FULL_SPLIT, items: [
      ...FULL_SPLIT.items.filter((i) => i.pageKey !== "main"),
      splitItem("main-a", "main", "main", rows.slice(0, 5)),
      splitItem("main-b", "main", "main", rows.slice(5)),
    ] };
    const set = buildTaskSetFromSplit(RUN, two, OPTS);
    const b = set.tasks.find((t) => t.id === "main-b");
    return !set.refused && b.dependsOn.includes("main-a") && b.writesTo === set.tasks.find((t) => t.id === "main-a").writesTo;
  }, () => "see main-a / main-b chain");
check("split: a READ-ONLY item joins no chain and blocks nobody — a recon item that answered the on-stand questions writes nothing, so nothing may wait on it by write conflict (only by an explicit dependency)",
  () => {
    const rows = allRows("main");
    const withRecon = { ...FULL_SPLIT, items: [
      splitItem("recon", "main", "", rows.slice(0, 3)),
      ...FULL_SPLIT.items.filter((i) => i.pageKey !== "main"),
      splitItem("main-build", "main", "main", rows.slice(3)),
    ] };
    const set = buildTaskSetFromSplit(RUN, withRecon, OPTS);
    const recon = set.tasks.find((t) => t.id === "recon");
    return !set.refused && recon.writesTo === "" && !set.tasks.some((t) => t.id !== "recon" && t.dependsOn.includes("recon"));
  }, () => buildTaskSetFromSplit(RUN, FULL_SPLIT, OPTS).tasks.map((t) => `${t.id}:${t.writesTo}`));
check("split: `writesTo` naming a page the plan does not publish is REFUSED — the item would write an artifact nothing else is chained against, which is the silent-collision case spelled as a typo",
  () => {
    const set = buildTaskSetFromSplit(RUN, BAD_WRITES_SPLIT(), OPTS);
    return set.refused && set.problems.some((p) => /which is not a page in this plan/.test(p));
  }, () => buildTaskSetFromSplit(RUN, BAD_WRITES_SPLIT(), OPTS).problems);
// The folded-chain rule is about the ROW TEXT — the plan writes `(ported with \`X\`)` into the helper's own label —
// so it is tested against groups carrying exactly those labels rather than against a manifest coaxed into folding.
const CHAIN_GROUPS = [{ pageKey: "main", baseTitle: "Form — Logic", rows: [
  { label: "Handler — `onContactChange`" },
  { label: "Handler — `setContactInfo` (ported with `onContactChange`)" },
  { label: "Handler — `clearContactInfo` (ported with `onContactChange`)" },
  { label: "Handler — `onSaved`" },
] }];
const chainSplit = (items) => resolveSplit({ items }, CHAIN_GROUPS, new Map());
// A GROUP claim. The plan this exists for carries 282 custom methods on one typed form and 188 on another; a split
// naming several hundred rows verbatim is a file nobody authors and one typo refuses whole.
const BULK_GROUPS = [{ pageKey: "main", baseTitle: "Form — Logic", rows:
  Array.from({ length: 12 }, (_, i) => ({ label: `Handler — \`h${i}\`` })) },
  { pageKey: "main", baseTitle: "Card actions", rows: [{ label: "Card action — Print" }] }];
const bulkSplit = (items) => resolveSplit({ items }, BULK_GROUPS, new Map());
// TWO ROWS, ONE KEY. `rowKey` masks digits and truncates at 80 characters, so each pair below shares a key while
// the labels differ. Each item names the row the OTHER would take first, and must still get the row it named.
const LONG = "Detail — a related list whose caption runs long enough that the structural key stops before the end ";
const TWIN_GROUPS = [{ pageKey: "main", baseTitle: "Form — Layout", rows: [
  { label: "Tab 1 — fields" }, { label: "Tab 2 — fields" },
  { label: `${LONG}(Orders)` }, { label: `${LONG}(Invoices)` },
] }];
const twinSplit = () => resolveSplit({ items: [
  { id: "second", title: "s", pageKey: "main", writesTo: "main", rows: ["Tab 2 — fields", `${LONG}(Invoices)`] },
  { id: "first", title: "f", pageKey: "main", writesTo: "main", rows: ["Tab 1 — fields", `${LONG}(Orders)`] },
] }, TWIN_GROUPS, new Map());
check("split: an item naming one of two rows that share a `rowKey` gets the row whose label it wrote, even when it resolves first — the first free row of the key belonged to the other item",
  () => {
    const r = twinSplit();
    const labels = (id) => r.items.find((i) => i.id === id).rows.map((x) => x.label);
    return rowKey("Tab 1 — fields") === rowKey("Tab 2 — fields") && rowKey(`${LONG}(Orders)`) === rowKey(`${LONG}(Invoices)`)
      && r.errors.length === 0
      && JSON.stringify(labels("second")) === JSON.stringify(["Tab 2 — fields", `${LONG}(Invoices)`])
      && JSON.stringify(labels("first")) === JSON.stringify(["Tab 1 — fields", `${LONG}(Orders)`]);
  }, () => { const r = twinSplit(); return { errors: r.errors, items: r.items.map((i) => [i.id, i.rows.map((x) => x.label)]) }; });
check("split: `@<group>` claims every unclaimed row of that group — a plan whose checklist runs to several hundred rows has to be expressible in a file a person or an agent can actually write",
  () => {
    const r = bulkSplit([
      { id: "logic", title: "l", pageKey: "main", writesTo: "main", rows: ["@Form — Logic"] },
      { id: "actions", title: "a", pageKey: "main", writesTo: "main", rows: ["@Card actions"] },
    ]);
    return r.errors.length === 0 && r.unplaced.length === 0
      && r.items[0].rows.length === 12 && r.items[1].rows.length === 1;
  }, () => bulkSplit([{ id: "logic", title: "l", pageKey: "main", writesTo: "main", rows: ["@Form — Logic"] },
    { id: "actions", title: "a", pageKey: "main", writesTo: "main", rows: ["@Card actions"] }]).errors);
check("split: `@<group>[N]` takes the next N in PLAN ORDER, so repeated claims cut one long group into CONSECUTIVE chunks — an arbitrary selection would put two halves of a chain in different items, which is the defect the rows exist to avoid",
  () => {
    const r = bulkSplit([
      { id: "logic-a", title: "a", pageKey: "main", writesTo: "main", rows: ["@Form — Logic[5]"] },
      { id: "logic-b", title: "b", pageKey: "main", writesTo: "main", rows: ["@Form — Logic[5]"] },
      { id: "logic-c", title: "c", pageKey: "main", writesTo: "main", rows: ["@Form — Logic", "@Card actions"] },
    ]);
    const labels = (i) => r.items[i].rows.map((x) => x.label);
    return r.errors.length === 0 && r.unplaced.length === 0
      && labels(0).join() === Array.from({ length: 5 }, (_, i) => `Handler — \`h${i}\``).join()
      && labels(1).join() === Array.from({ length: 5 }, (_, i) => `Handler — \`h${i + 5}\``).join()
      && r.items[2].rows.length === 3;
  }, () => bulkSplit([{ id: "logic-a", title: "a", pageKey: "main", writesTo: "main", rows: ["@Form — Logic[5]"] },
    { id: "logic-b", title: "b", pageKey: "main", writesTo: "main", rows: ["@Form — Logic[5]"] },
    { id: "logic-c", title: "c", pageKey: "main", writesTo: "main", rows: ["@Form — Logic", "@Card actions"] }])
    .items.map((i) => i.rows.map((x) => x.label)));
check("split: naming a row explicitly still WINS over a later group claim — that is how the seams that matter stay expressible while the bulk of a long group is swept in one entry",
  () => {
    const r = bulkSplit([
      { id: "pinned", title: "p", pageKey: "main", writesTo: "main", rows: ["Handler — `h7`", "@Card actions"] },
      { id: "rest", title: "r", pageKey: "main", writesTo: "main", rows: ["@Form — Logic"] },
    ]);
    return r.errors.length === 0 && r.unplaced.length === 0
      && r.items[0].rows.some((x) => x.label === "Handler — `h7`")
      && r.items[1].rows.length === 11 && !r.items[1].rows.some((x) => x.label === "Handler — `h7`");
  }, () => bulkSplit([{ id: "pinned", title: "p", pageKey: "main", writesTo: "main", rows: ["Handler — `h7`", "@Card actions"] },
    { id: "rest", title: "r", pageKey: "main", writesTo: "main", rows: ["@Form — Logic"] }]).items.map((i) => i.rows.length));
check("split: a group the plan does not have is REFUSED and the error LISTS the groups that page does have — a typo in a group name would otherwise silently claim nothing and leave the whole group unplaced",
  () => {
    const r = bulkSplit([{ id: "x", title: "x", pageKey: "main", writesTo: "main", rows: ["@Form — Logik"] }]);
    return r.errors.length === 1 && /which the plan does not have/.test(r.errors[0])
      && r.errors[0].includes("Form — Logic") && r.errors[0].includes("Card actions");
  }, () => bulkSplit([{ id: "x", title: "x", pageKey: "main", writesTo: "main", rows: ["@Form — Logik"] }]).errors);
check("split: a group claim that finds EVERYTHING already taken is refused — an item that ends up with no rows is work the plan does not describe, and silently emitting it would schedule a sub-agent with nothing to build",
  () => {
    const r = bulkSplit([
      { id: "first", title: "f", pageKey: "main", writesTo: "main", rows: ["@Form — Logic", "@Card actions"] },
      { id: "second", title: "s", pageKey: "main", writesTo: "main", rows: ["@Form — Logic"] },
    ]);
    return r.errors.length === 1 && /every row of it is already/.test(r.errors[0]) && r.errors[0].includes("second");
  }, () => bulkSplit([{ id: "first", title: "f", pageKey: "main", writesTo: "main", rows: ["@Form — Logic", "@Card actions"] },
    { id: "second", title: "s", pageKey: "main", writesTo: "main", rows: ["@Form — Logic"] }]).errors);
check("split: the folded-chain rule still applies to rows claimed by GROUP — the guarantee is about where rows END UP, never about how the file happened to name them",
  () => {
    const groups = [{ pageKey: "main", baseTitle: "Form — Logic", rows: [
      { label: "Handler — `onContactChange`" },
      { label: "Handler — `setContactInfo` (ported with `onContactChange`)" },
    ] }];
    const r = resolveSplit({ items: [
      { id: "one", title: "1", pageKey: "main", writesTo: "main", rows: ["Handler — `onContactChange`"] },
      { id: "two", title: "2", pageKey: "main", writesTo: "main", rows: ["@Form — Logic"] },
    ] }, groups, new Map());
    return r.errors.length === 1 && /the plan folds it under/.test(r.errors[0]);
  });

check("split: a folded helper separated from its caller is REFUSED — the plan says in the row itself that the two are one piece of work, so this seam is one the engine can CHECK rather than trust, and it is the seam the row-count slicer actually got wrong",
  () => {
    const r = chainSplit([
      { id: "chain-a", title: "a", pageKey: "main", writesTo: "main", rows: ["Handler — `onContactChange`", "Handler — `setContactInfo` (ported with `onContactChange`)"] },
      { id: "chain-b", title: "b", pageKey: "main", writesTo: "main", rows: ["Handler — `clearContactInfo` (ported with `onContactChange`)", "Handler — `onSaved`"] },
    ]);
    return r.errors.length === 1 && /is in `chain-b` but the plan folds it under/.test(r.errors[0])
      && r.errors[0].includes("chain-a") && /Put them in the same item/.test(r.errors[0]);
  }, () => chainSplit([
    { id: "chain-a", title: "a", pageKey: "main", writesTo: "main", rows: ["Handler — `onContactChange`", "Handler — `setContactInfo` (ported with `onContactChange`)"] },
    { id: "chain-b", title: "b", pageKey: "main", writesTo: "main", rows: ["Handler — `clearContactInfo` (ported with `onContactChange`)", "Handler — `onSaved`"] },
  ]).errors);
check("split: the WHOLE chain in one item passes, and an unrelated handler beside it is not dragged in — the rule is about the fold the plan declares, not about keeping every handler together",
  () => {
    const r = chainSplit([
      { id: "chain-all", title: "a", pageKey: "main", writesTo: "main", rows: ["Handler — `onContactChange`", "Handler — `setContactInfo` (ported with `onContactChange`)", "Handler — `clearContactInfo` (ported with `onContactChange`)"] },
      { id: "other", title: "b", pageKey: "main", writesTo: "main", rows: ["Handler — `onSaved`"] },
    ]);
    return r.errors.length === 0;
  }, () => chainSplit([
    { id: "chain-all", title: "a", pageKey: "main", writesTo: "main", rows: ["Handler — `onContactChange`", "Handler — `setContactInfo` (ported with `onContactChange`)", "Handler — `clearContactInfo` (ported with `onContactChange`)"] },
    { id: "other", title: "b", pageKey: "main", writesTo: "main", rows: ["Handler — `onSaved`"] },
  ]).errors);
check("split: a helper whose CALLER is not in the plan at all is not a chain defect — the rule fires on a fold the plan declares and both halves of which it carries, never on a dangling reference",
  () => {
    const groups = [{ pageKey: "main", baseTitle: "Form — Logic", rows: [
      { label: "Handler — `setContactInfo` (ported with `onContactChange`)" },
    ] }];
    const r = resolveSplit({ items: [{ id: "lone", title: "l", pageKey: "main", writesTo: "main",
      rows: ["Handler — `setContactInfo` (ported with `onContactChange`)"] }] }, groups, new Map());
    return r.errors.length === 0;
  });

// A `Child page wiring` row binds a related list to a child page, so the item carrying it goes after every item
// writing that child page. The row's `vk` names the child page key, so the order is checked, not trusted.
{
  const c1Row = GROUPS.find((g) => g.pageKey === "child:C1" && g.baseTitle !== "Child page wiring" && g.rows.length)?.rows[0]?.label;
  const WIRE_ITEM = { id: "wire-main", title: "w", pageKey: "main", writesTo: "main", rows: ["@Child page wiring"] };
  const C1_ITEM = { id: "c1-build", title: "c", pageKey: "child:C1", writesTo: "child:C1", rows: [c1Row] };
  const wiringErrors = (items) => resolveSplit({ items }, GROUPS, new Map()).errors.filter((e) => /wires /.test(e));
  check("split: an item wiring a related list to `child:C1` may not sit before the item that writes `child:C1` — the list cannot be bound to a page that has not been built",
    () => {
      const errs = wiringErrors([WIRE_ITEM, C1_ITEM]);
      return !!c1Row && errs.length === 1 && /`wire-main` wires `child:C1` but sits BEFORE 1 item\(s\)/.test(errs[0])
        && errs[0].includes("c1-build") && /Move it after them/.test(errs[0]);
    }, () => wiringErrors([WIRE_ITEM, C1_ITEM]));
  check("split: the same two items in the RIGHT order raise no wiring error",
    () => !!c1Row && wiringErrors([C1_ITEM, WIRE_ITEM]).length === 0,
    () => wiringErrors([C1_ITEM, WIRE_ITEM]));
  const MAIN_ITEM = { id: "main-build", title: "m", pageKey: "main", writesTo: "main",
    rows: [GROUPS.find((g) => g.pageKey === "main" && g.baseTitle === "Form — Coverage (verified)")?.rows[0]?.label] };
  check("split: a binding-only item may not sit before the item that writes the page HOLDING the related list either — the list must exist before it is wired",
    () => {
      const errs = wiringErrors([C1_ITEM, WIRE_ITEM, MAIN_ITEM]);
      return errs.length === 1 && /`wire-main` wires `main` but sits BEFORE 1 item\(s\)/.test(errs[0]) && errs[0].includes("main-build")
        && wiringErrors([C1_ITEM, MAIN_ITEM, WIRE_ITEM]).length === 0;
    }, () => [wiringErrors([C1_ITEM, WIRE_ITEM, MAIN_ITEM]), wiringErrors([C1_ITEM, MAIN_ITEM, WIRE_ITEM])]);
  const writesOf = (items, id) => resolveSplit({ items }, GROUPS, new Map()).items.find((it) => it.id === id)?.writesTo;
  const mainRow = GROUPS.find((g) => g.pageKey === "main" && g.baseTitle === "Form — Coverage (verified)")?.rows[0]?.label;
  check("split: an item holding ONLY binding rows writes `wiring:<page>`, the artifact the engine's own cut gives them; one that also holds page rows writes the page",
    () => writesOf([C1_ITEM, WIRE_ITEM], "wire-main") === "wiring:main"
      && !!mainRow && writesOf([C1_ITEM, { ...WIRE_ITEM, rows: ["@Child page wiring", mainRow] }], "wire-main") === "page:main",
    () => [writesOf([C1_ITEM, WIRE_ITEM], "wire-main"), mainRow]);
  // A binding-only item writes add-ons, not the holder page, so it is no writer a wiring item has to follow.
  const mainWiring = GROUPS.find((g) => g.pageKey === "main" && g.baseTitle === "Child page wiring");
  const secondBind = { ...mainWiring?.rows[0], label: 'Related list "R8D" opens the rebuilt child page `child:C1@R8D`', deliverableId: "child-page-wiring:R8D" };
  const TWO_GROUPS = GROUPS.map((g) => (g === mainWiring ? { ...g, rows: [...g.rows, secondBind] } : g));
  const twoSplit = (items, groups) => resolveSplit({ items }, groups, new Map()).errors.filter((e) => /wires /.test(e));
  const WIRE_C1 = { id: "wire-c1", title: "w", pageKey: "child:C1", writesTo: "child:C1", rows: ["@Child page wiring"] };
  const halves = [{ ...WIRE_ITEM, id: "wire-main-1", rows: ["@Child page wiring[1]"] }, { ...WIRE_ITEM, id: "wire-main-2" }];
  check("split: binding-only items raise no wiring error against each other — two on one holder, or the holder's before a child page's own — since neither writes the page the other wires",
    () => !!mainWiring?.rows[0]?.vk && twoSplit([C1_ITEM, MAIN_ITEM, ...halves], TWO_GROUPS).length === 0
      && twoSplit([C1_ITEM, MAIN_ITEM, WIRE_ITEM, WIRE_C1], GROUPS).length === 0,
    () => [twoSplit([C1_ITEM, MAIN_ITEM, ...halves], TWO_GROUPS), twoSplit([C1_ITEM, MAIN_ITEM, WIRE_ITEM, WIRE_C1], GROUPS)]);
  // The inline grid's no-page row sits in the same `Child page wiring` group as the binding rows and has no `vk`.
  const naRow = { label: 'Related list "R9D" — `C9`', deliverableId: "child-page-wiring:R9D", na: "no page to wire — an inline-editable related list" };
  const NA_GROUPS = GROUPS.map((g) => (g.pageKey === "main" && g.baseTitle === "Child page wiring" ? { ...g, rows: [...g.rows, naRow] } : g));
  const mainFiled = NA_GROUPS.find((g) => g.pageKey === "main" && g.baseTitle === "Quality gates")?.rows.find((r) => r.deliverableId === "quality:ran");
  const naSplit = resolveSplit({ items: [C1_ITEM, { ...MAIN_ITEM, rows: [...MAIN_ITEM.rows, ...(mainFiled ? ["@Quality gates[1]"] : [])] }, WIRE_ITEM] }, NA_GROUPS, new Map());
  check("split: an item holding the whole `Child page wiring` group, the inline grid's no-page row included, writes `wiring:<page>` and leaves the page's filed gate with the page's last writer",
    () => !!mainFiled && naSplit.items.find((it) => it.id === "wire-main")?.writesTo === "wiring:main"
      && naSplit.items.find((it) => it.id === "wire-main").rows.some((r) => r.na)
      && !naSplit.errors.some((e) => /quality:ran/.test(e)),
    () => [!!mainFiled, naSplit.items.map((it) => [it.id, it.writesTo]), naSplit.errors]);
}

// Per-type routing binds each Type's form by the Type column, so it cannot run before those forms exist. Like the
// folded chain, the engine emits the row itself and knows which page keys are typed — so this ordering is checked,
// not trusted. It is a real mistake: on a 94-item split of a real plan the routing item sat second, ahead of both
// typed pages, while the split's own summary said it could only start once both were built.
const TYPED_GROUPS = [
  { pageKey: "main", baseTitle: "Pages", rows: [
    { label: "Per-type page routing — bind EACH Type's form by the Type column" },
    { label: "Form page → PageWithTabsFreedomTemplate" },
  ] },
  { pageKey: "typed:P1Page", baseTitle: "Form — Layout (by tab/region)", rows: [{ label: "Side profile — 3 fields" }] },
];
const typedSplit = (items) => resolveSplit({ items }, TYPED_GROUPS, new Map());
const ROUTE_ITEM = { id: "routing", title: "r", pageKey: "main", writesTo: "scaffold",
  rows: ["Per-type page routing — bind EACH Type's form by the Type column", "Form page → PageWithTabsFreedomTemplate"] };
const TYPED_ITEM = { id: "typed-build", title: "t", pageKey: "typed:P1Page", writesTo: "typed:P1Page",
  rows: ["Side profile — 3 fields"] };
check("split: an item carrying the per-type ROUTING row may not sit before the items that build the typed pages — routing binds each Type's form by the Type column, and a form that has not been built cannot be bound",
  () => {
    const r = typedSplit([ROUTE_ITEM, TYPED_ITEM]);
    return r.errors.length === 1 && /carries the per-type routing row but sits BEFORE/.test(r.errors[0])
      && r.errors[0].includes("typed-build") && /Move it after them/.test(r.errors[0]);
  }, () => typedSplit([ROUTE_ITEM, TYPED_ITEM]).errors);
check("split: the same two items in the RIGHT order pass — the rule is about ordering, not about which item owns the row",
  () => typedSplit([TYPED_ITEM, ROUTE_ITEM]).errors.length === 0,
  () => typedSplit([TYPED_ITEM, ROUTE_ITEM]).errors);
check("split: a plan with NO typed pages is never reported — the rule fires on an order that is actually impossible, not on the presence of a routing row",
  () => {
    const groups = [{ pageKey: "main", baseTitle: "Pages", rows: [
      { label: "Per-type page routing — bind EACH Type's form by the Type column" }] }];
    const r = resolveSplit({ items: [{ id: "only", title: "o", pageKey: "main", writesTo: "scaffold",
      rows: ["Per-type page routing — bind EACH Type's form by the Type column"] }] }, groups, new Map());
    return r.errors.length === 0;
  });
// SIX blocking items, so the truncation is actually exercised: with three or fewer the "…and N more" tail never
// appears and the check would pass without testing anything.
const MANY_TYPED = (() => {
  const labels = Array.from({ length: 6 }, (_, i) => `Region ${i} — 3 fields`);
  const groups = [TYPED_GROUPS[0], { pageKey: "typed:P1Page", baseTitle: "Form — Layout (by tab/region)",
    rows: labels.map((label) => ({ label })) }];
  const items = [ROUTE_ITEM, ...labels.map((label, i) => ({
    id: `typed-${i}`, title: "t", pageKey: "typed:P1Page", writesTo: "typed:P1Page", rows: [label] }))];
  return { groups, items };
})();
check("split: the message NAMES a few of the blocking items and COUNTS the rest — a plan with two typed forms puts fifty items after the routing one, and a message listing them all is one nobody reads",
  () => {
    const r = resolveSplit({ items: MANY_TYPED.items }, MANY_TYPED.groups, new Map());
    return r.errors.length === 1 && /sits BEFORE 6 item\(s\)/.test(r.errors[0])
      && /…and 3 more/.test(r.errors[0]) && r.errors[0].length < 340;
  }, () => resolveSplit({ items: MANY_TYPED.items }, MANY_TYPED.groups, new Map()).errors);

check("parseSplit: a duplicate `id`, a missing `rows` array and a malformed id are each named — the file is authored by hand or by an agent, so the error has to say what to change",
  () => {
    const dup = parseSplit(JSON.stringify({ items: [splitItem("a", "main", "", ["x"]), splitItem("a", "main", "", ["y"])] }));
    const noRows = parseSplit(JSON.stringify({ items: [{ id: "a", title: "t", pageKey: "main" }] }));
    const badId = parseSplit(JSON.stringify({ items: [splitItem("Not A Slug", "main", "", ["x"])] }));
    return dup.errors.some((e) => /duplicate item/.test(e))
      && noRows.errors.some((e) => /has no `rows` array/.test(e))
      && badId.errors.some((e) => /lower-case letters, digits and dashes/.test(e));
  }, () => parseSplit(JSON.stringify({ items: [{ id: "a", title: "t", pageKey: "main" }] })).errors);
check("split: NO split file falls back to the engine's own budget slicer — a plan small enough that the seams do not matter still gets a folder without anyone having to cut it by hand",
  () => {
    const dir = tmp("nosplit");
    const set = taskSetFor(dir, RUN, OPTS, null);
    fs.rmSync(dir, { recursive: true, force: true });
    return !set.split && set.tasks.length === SET.tasks.length;
  });
// The reference cache is engine-authored and counted on neither side, so the fault is injected into a task that
// holds PLAN rows.
const planCarrier = SET.tasks.findIndex((t) => t.artifact !== ARTIFACT_REFS && t.rows.length);
const dropOneRow = () => SET.tasks.map((t, i) => i === planCarrier ? { ...t, rows: t.rows.slice(1) } : t);
const addOneRow = () => SET.tasks.map((t, i) => i === planCarrier
  ? { ...t, rows: [...t.rows, { label: "Build the thing the plan forgot", group: t.rows[0].group }] } : t);
check("the engine's own cut answers to the SAME rule as a split file: every plan row is claimed by exactly one task row, so a row the slicer drops refuses the run instead of going unbuilt",
  () => {
    const { unplaced, surplus } = unclaimedPlanRows(dropOneRow(), GROUPS);
    return unplaced.length === 1 && surplus.length === 0
      && unplaced[0].label === SET.tasks[planCarrier].rows[0].label;
  }, () => unclaimedPlanRows(dropOneRow(), GROUPS));
check("the same check names a task row NO plan row backs — the other half of `exactly one`, and the same defect seen from the other side",
  () => {
    const { unplaced, surplus } = unclaimedPlanRows(addOneRow(), GROUPS);
    return unplaced.length === 0 && surplus.length === 1;
  }, () => unclaimedPlanRows(addOneRow(), GROUPS));
check("(anti-vacuity) the REAL cut of the real plan is clean under that check — the two refusals above are the injected fault, not a check that fires on everything",
  () => {
    const { unplaced, surplus } = unclaimedPlanRows(SET.tasks, GROUPS);
    return unplaced.length === 0 && surplus.length === 0 && GROUPS.flatMap((g) => g.rows).length > 30;
  }, () => unclaimedPlanRows(SET.tasks, GROUPS));
// The COLLAPSED cut is the shape that makes per-row keying load-bearing: the whole-run task's own `pageKey` is
// the literal `run`, while its rows keep their source pages. Keying on the task would report every row of it as
// unplaced and refuse a correct run outright.
check("the same check is clean over a COLLAPSED whole-run task, whose own `pageKey` is `run` while its rows keep their source pages",
  () => {
    const collapsed = buildTaskSet(RUN, checklistOpts(MANIFEST));
    const whole = collapsed.tasks.find((t) => t.artifact === ARTIFACT_WHOLE);
    const { unplaced, surplus } = unclaimedPlanRows(collapsed.tasks, GROUPS);
    return unplaced.length === 0 && surplus.length === 0
      && whole?.pageKey === "run" && whole.rows.some((r) => r.pageKey && r.pageKey !== "run");
  }, () => {
    const collapsed = buildTaskSet(RUN, checklistOpts(MANIFEST));
    return { problems: unclaimedPlanRows(collapsed.tasks, GROUPS),
      whole: collapsed.tasks.find((t) => t.artifact === ARTIFACT_WHOLE)?.rows.map((r) => r.pageKey) };
  });
// What the engine's own cut SAYS when it finds a row on either side. The remedy is the operator's only signal
// that no file of theirs is at fault, so it is asserted rather than assumed from the helper's return.
check("a row the mechanical cut drops reads as the SAME finding a split file's does — one sentence for one condition — while carrying its own remedy: a slicer defect, and the `--split` escape that lets the folder move meanwhile",
  () => {
    const dropped = cutProblems(unclaimedPlanRows(dropOneRow(), GROUPS));
    const viaSplit = splitProblems({ unplaced: [{ pageKey: "main", rows: [{ label: "x" }], unclaimed: 1 }] });
    return dropped.length === 1
      && /is in NO item/.test(dropped[0]) && /is in NO item/.test(viaSplit[0])   // one sentence, both paths
      && /defect in the slicer/.test(dropped[0]) && /supply a `--split`/.test(dropped[0])
      && !/Add it to an item in the split file/.test(dropped[0]);                // that remedy is the split path's
  }, () => cutProblems(unclaimedPlanRows(dropOneRow(), GROUPS)));
check("the refusal the cut produces carries the shape every caller branches on — refused, `engine-cut`, and NO tasks, so half a plan is never handed out beside the banner",
  () => {
    const dropped = cutRefusal({ tasks: dropOneRow(), planVersion: RUN.planVersion }, GROUPS);
    const clean = cutRefusal({ tasks: SET.tasks, planVersion: RUN.planVersion }, GROUPS);
    return dropped?.refused === true && dropped.refusal === REFUSED_CUT
      && dropped.tasks.length === 0 && dropped.problems.length === 1
      && clean === null;
  }, () => ({ dropped: cutRefusal({ tasks: dropOneRow() }, GROUPS), clean: cutRefusal({ tasks: SET.tasks }, GROUPS) }));
check("the CHUNKED plan reaches `taskSetFor` and is clean — the fixture whose pages the budget actually slices across several tasks is where a dropped or duplicated row would come from",
  () => {
    const dir = tmp("cut-chunked");
    const set5 = taskSetFor(dir, RUN5, OPTS5, null);
    fs.rmSync(dir, { recursive: true, force: true });
    const { unplaced, surplus } = unclaimedPlanRows(SET5.tasks, checklistGroups(RUN5, OPTS5));
    return !set5.refused && set5.tasks.length > 1 && unplaced.length === 0 && surplus.length === 0;
  }, () => unclaimedPlanRows(SET5.tasks, checklistGroups(RUN5, OPTS5)));
check("a task row backed by no plan row is named with its own page and text — the other half of `exactly one`",
  () => {
    const invented = cutProblems(unclaimedPlanRows(addOneRow(), GROUPS));
    return invented.length === 1 && /backed by no plan/.test(invented[0])
      && /the mechanical cut invented it/.test(invented[0]);
  }, () => cutProblems(unclaimedPlanRows(addOneRow(), GROUPS)));
check("a label the plan carries twice and the split claims once names the COUNT still owed — without it the operator places one, re-runs, and meets a byte-identical refusal",
  () => {
    const two = splitProblems({ unplaced: [{ pageKey: "main", rows: [{ label: "Quality gates" }], unclaimed: 2 }] });
    const one = splitProblems({ unplaced: [{ pageKey: "main", rows: [{ label: "Quality gates" }], unclaimed: 1 }] });
    return /\(2 occurrences unclaimed\)/.test(two[0]) && !/occurrences unclaimed/.test(one[0]);
  }, () => splitProblems({ unplaced: [{ pageKey: "main", rows: [{ label: "Quality gates" }], unclaimed: 2 }] }));

console.log("\n===== a review waits for the page it judges, and may not precede a writer of it =====");
// A late scaffolding item is legitimate; a review before a writer of its page never is — it would file a verdict
// on a page that is still being built. The `Quality gates` rows name the page, so the engine says so.
{
  const rows = allRows("main");
  // The JUDGED row is what makes an item a review; the filed row is build work and stays with the writer.
  const gateRow = GROUPS.find((g) => g.pageKey === "main" && g.baseTitle === "Quality gates").rows
    .find((r) => r.deliverableId === "quality:judged").label;
  const build = rows.filter((r) => r !== gateRow);
  const REVIEW = splitItem("the-review", "main", "", [gateRow]);
  const BUILD = splitItem("the-build", "main", "main", build);
  const others = FULL_SPLIT.items.filter((i) => i.pageKey !== "main");
  check("review (anti-vacuity): the fixture really separates the review row from the writing rows — otherwise 'a review is not a writer' is asserted about one item that is both",
    () => build.length > 1 && !build.includes(gateRow) && /creatio-ui-guidelines/.test(gateRow),
    () => ({ gateRow: gateRow.slice(0, 60), build: build.length }));
  check("split: a review placed BEFORE an item that still writes the page it judges is REFUSED — the verdict would be filed on a page that is not finished",
    () => {
      const set = buildTaskSetFromSplit(RUN, { ...FULL_SPLIT, items: [REVIEW, ...others, BUILD] }, OPTS);
      return set.refused && set.problems.some((p) => /reviews `main` but sits BEFORE/.test(p) && p.includes("the-build"));
    }, () => buildTaskSetFromSplit(RUN, { ...FULL_SPLIT, items: [REVIEW, ...others, BUILD] }, OPTS).problems);
  check("split: the same two in the right order pass, and the READ-ONLY review still waits on every writer of that page — with no `writesTo` it joins no chain, so without this dependency nothing would make it wait at all",
    () => {
      const set = mergeTaskSet(buildTaskSetFromSplit(RUN, { ...FULL_SPLIT, items: [...others, BUILD, REVIEW] }, OPTS), []);
      const rev = set.tasks.find((t) => t.id === "the-review");
      const at = new Map(set.tasks.map((t) => [t.id, t.step]));
      return !set.refused && rev.writesTo === "" && rev.dependsOn.includes("the-build")
        && set.tasks.every((t) => t.dependsOn.every((d) => !at.has(d) || at.get(d) < t.step));
    }, () => mergeTaskSet(buildTaskSetFromSplit(RUN, { ...FULL_SPLIT, items: [...others, BUILD, REVIEW] }, OPTS), [])
      .tasks.map((t) => `${t.step}:${t.id}:${t.writesTo || "—"}→${t.dependsOn.join(",")}`));
  check("split: an item that carries NO `Quality gates` row is never treated as a review — the rule reads the rows, not the item's name",
    () => {
      const set = buildTaskSetFromSplit(RUN, { ...FULL_SPLIT, items: [
        splitItem("looks-like-a-review", "main", "", [rows[0]]),
        ...others,
        splitItem("later-writer", "main", "main", rows.slice(1)),
      ] }, OPTS);
      return !set.refused;
    }, () => "an item named like a review but carrying no gate row");
}

console.log("\n===== a split may place SCAFFOLDING late, and the queue must still be walkable =====");
// Per-type routing binds each Type's form by the Type column, so it belongs AFTER the typed pages even though it
// is scaffolding. Depending on ALL scaffold tasks made every earlier task wait on that late one — 83 dependencies
// pointing forward in one real 94-item queue, which is a deadlock and not an ordering.
{
  const rows = allRows("main");
  const lateScaffold = { ...FULL_SPLIT, items: [
    splitItem("scaffold-early", "main", "scaffold", rows.slice(0, 3)),
    ...FULL_SPLIT.items.filter((i) => i.pageKey !== "main"),
    splitItem("main-build", "main", "main", rows.slice(3)),
    splitItem("scaffold-late", "main", "scaffold", []),
  ].filter((i) => i.rows.length) };
  const set = mergeTaskSet(buildTaskSetFromSplit(RUN, lateScaffold, OPTS), []);
  const at = new Map(set.tasks.map((t) => [t.id, t.step]));
  check("late scaffolding: NO dependency points forward in the queue — an orchestrator walking `Step` order must never meet a task whose precondition it has not reached yet",
    () => set.tasks.every((t) => t.dependsOn.every((d) => !at.has(d) || at.get(d) < t.step)),
    () => set.tasks.filter((t) => t.dependsOn.some((d) => at.has(d) && at.get(d) >= t.step))
      .map((t) => `${t.step}:${t.id}→${t.dependsOn.join(",")}`));
  check("late scaffolding: a task still waits on the scaffolding that PRECEDES it — the rule narrowed to what the split's own order declares, it did not stop enforcing the precondition",
    () => {
      const build = set.tasks.find((t) => t.id === "main-build");
      return build.dependsOn.includes("scaffold-early");
    }, () => set.tasks.map((t) => `${t.step}:${t.id}:${t.writesTo || "—"}→${t.dependsOn.join(",")}`));
}

console.log("\n===== repair: the rows `--verify` left open, merged by (page, cause) =====");
// `--verify` publishes its open rows per page with the SAME text the reader saw. A repair task is cut from those,
// not from the plan — so it is never rewritten by a re-slice and never retired for "not being in the plan".
const openRow = (n, deliverable, outcome = "missing", status = "❌ MISSING", evidence = "not on the built page") =>
  ({ n, deliverable, status, evidence, outcome, owner: "builder" });
// Shaped like what `renderVerify` actually publishes: the handlers are ONE ROW EACH (that is where a cause with
// many symptoms really comes from), while the fields arrive as a single coverage row reporting the shortfall.
const VERIFY_PAGES = {
  main: { missing: 18, unverified: 1, complete: false, openRows: [
    ...Array.from({ length: 16 }, (_, i) => openRow(i + 1, `Handler — \`onThing${i}\``)),
    openRow(17, "Fields — 19 expected", "missing", "❌ MISSING", "0 of 19 matched on the built page"),
    openRow(18, "Business rules × 3"),
    openRow(19, "`creatio-ui-guidelines` skill invoked on EVERY built page", "unverified", "⚠ unverified", "no record filed"),
  ] },
};
check("repair (anti-vacuity): the fixture really carries 16 rows of ONE cause plus three of other causes — otherwise 'merged by cause' and 'not one task per row' are the same assertion",
  () => VERIFY_PAGES.main.openRows.filter((r) => r.deliverable.startsWith("Handler —")).length === 16
    && new Set(VERIFY_PAGES.main.openRows.map((r) => r.outcome)).size === 2,
  () => VERIFY_PAGES.main.openRows.length);
check("repair: 16 handlers missing from one page is ONE task, not 16 — a defect with many symptoms is one defect, and 16 tasks is 16 sub-agent startups to make one edit each, which the orchestrator would group anyway",
  () => {
    const { tasks } = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []);
    const h = tasks.filter((t) => t.cause === "missing:handlers");
    return h.length === 1 && h[0].rows.length === 16;
  }, () => buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks.map((t) => `${t.cause}:${t.rows.length}`));
check("repair: a merged task that outgrows the budget is CUT like any other — merging by cause is not a licence to hand one sub-agent unbounded work",
  () => {
    const many = { main: { openRows: Array.from({ length: 60 }, (_, i) => openRow(i + 1, `Handler — \`m${i}\``)) } };
    const { tasks } = buildRepairTasks(RUN, many, OPTS, []);
    return tasks.length > 1 && tasks.every((t) => t.cause === "missing:handlers")
      && new Set(tasks.map((t) => t.id)).size === tasks.length;
  }, () => buildRepairTasks(RUN, { main: { openRows: Array.from({ length: 60 }, (_, i) => openRow(i + 1, `Handler — \`m${i}\``)) } }, OPTS, []).tasks.map((t) => t.rows.length));
check("repair: DIFFERENT causes are different tasks — a missing handler and an unfiled evidence record need opposite work, and `unverified` is separated from `missing` first because one is a thing to build and the other a record to file",
  () => {
    const { tasks } = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []);
    const causes = tasks.map((t) => t.cause);
    return new Set(causes).size === causes.length && causes.length === 4
      && causes.some((c) => c.startsWith("unverified:")) && causes.includes("missing:fields");
  }, () => buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks.map((t) => t.cause));
check("repair: a repair task WRITES the page's artifact, so it is chained behind the build tasks for that page — a repair that raced the build it repairs is the same clobber as two builders",
  () => {
    const { tasks } = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []);
    return tasks.every((t) => t.writesTo === taskAt(SET, "main", DRIFT_GROUP).writesTo);
  }, () => buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks.map((t) => t.writesTo));
check("repair: the rendered file shows what was ACTUALLY RECORDED per row — a sub-agent sent to fix a row needs the observation itself, because re-describing it is how a round gets spent on a row that was never the problem; the heading names no source, since the row may come from `--verify` or from a build agent's own Outcome cell",
  () => {
    const t = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks[0];
    const text = renderTaskFile(t, SET);
    return /\| # \| Deliverable \| What was recorded \| Evidence behind it \|/.test(text)
      && text.includes("❌ MISSING") && text.includes("not on the built page");
  }, () => renderTaskFile(buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks[0], SET));
check("repair: the file says it is a REPAIR round and carries NO spec slice — the deliverable is the failing row, not the page's whole design, and it states that a row open because the PLAN is wrong is a proposal, never a row closed by asserting it",
  () => {
    const t = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks[0];
    const text = renderTaskFile(t, SET);
    return /REPAIR — round 1 of at most 3/.test(text) && /no spec slice here on purpose/i.test(text)
      && /proposal to the user/.test(text);
  }, () => renderTaskFile(buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks[0], SET));
check("repair: the round is read off the FOLDER, not remembered — a cause already repaired once comes back as round 2, because counting rounds from a session's memory is how a capped cause quietly gets another sub-agent",
  () => {
    const first = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks.find((t) => t.cause === "missing:handlers");
    const asFile = { file: first.file, notes: "", malformed: null,
      meta: { id: first.id, status: "done", origin: "engine", pageKey: "main", kind: "repair",
        cause: first.cause, repairRound: "1" } };
    const second = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, [asFile]).tasks.find((t) => t.cause === "missing:handlers");
    return first.repairRound === 1 && second.repairRound === 2 && first.id !== second.id;
  }, () => buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks.map((t) => `${t.cause}:r${t.repairRound}`));
check(`repair: after ${REPAIR_ROUND_CAP} rounds the cause is PARKED and no further task is written — three sub-agents have failed at it, so a fourth is not the answer; it is a decision for the user`,
  () => {
    const prior = [];
    for (let r = 1; r <= REPAIR_ROUND_CAP; r++) {
      prior.push({ file: `task-repair-round${r}-main-x.md`, notes: "", malformed: null,
        meta: { id: `r${r}`, status: "done", origin: "engine", pageKey: "main", kind: "repair",
          cause: "missing:handlers", repairRound: String(r) } });
    }
    const { tasks, parked } = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, prior);
    return !tasks.some((t) => t.cause === "missing:handlers")
      && parked.some((p) => p.cause === "missing:handlers" && p.pageKey === "main" && p.rows === 16)
      && tasks.some((t) => t.cause === "missing:fields");   // other causes are NOT capped by this one
  }, () => buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks.map((t) => t.cause));
check("repair: a repair file is ADOPTED by a later plain re-slice — never rewritten (its rows are one verify run's, not the plan's) and never reported stale (it never was in the plan)",
  () => {
    const t = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks[0];
    const asFile = { file: t.file, notes: "fixed 12 of 19", malformed: null,
      meta: { id: t.id, status: "in-progress", origin: "engine", pageKey: "main", kind: "repair",
        cause: t.cause, repairRound: "1", writesTo: t.writesTo } };
    const m = mergeTaskSet(SET, [asFile]);
    const got = m.tasks.find((x) => x.id === t.id);
    return got?.status === "in-progress" && got.notes === "fixed 12 of 19"
      && (m.stale || []).length === 0 && (m.blocked || []).length === 0;
  }, () => mergeTaskSet(SET, [{ file: "x.md", notes: "", malformed: null,
      meta: { id: "zz", status: "todo", origin: "engine", pageKey: "main", kind: "repair", cause: "c", repairRound: "1" } }]));
check("repair: an adopted repair file joins the WRITE CHAIN of the page it repairs — it declares the artifact, so the merged queue sequences it behind the build tasks rather than beside them",
  () => {
    const t = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks[0];
    const asFile = { file: t.file, notes: "", malformed: null,
      meta: { id: t.id, status: "todo", origin: "engine", pageKey: "main", kind: "repair",
        cause: t.cause, repairRound: "1", writesTo: t.writesTo, order: "999" } };
    const m = mergeTaskSet(SET, [asFile]);
    const got = m.tasks.find((x) => x.id === t.id);
    const lastBuild = m.tasks.findLast((x) => x.writesTo === t.writesTo && x.id !== t.id);
    return got.dependsOn.includes(lastBuild.id);
  }, () => "see the merged queue");
check("repair: a repair task that writes a page carries the task card with the decisions in force, and no `Build ONLY what is listed` wording",
  () => {
    const dir = tmp("repair-card");
    const opts = { ...OPTS, decisions: new Map([["D2", "Keep the Notes tab"]]) };
    syncTaskDir(dir, RUN, opts);
    const res = syncRepairDir(dir, RUN, VERIFY_PAGES, opts);
    const texts = res.written.filter((t) => String(t.writesTo).startsWith("page:")).map((t) => fs.readFileSync(path.join(dir, t.file), "utf8"));
    fs.rmSync(dir, { recursive: true, force: true });
    return texts.length > 0 && texts.every((x) => x.includes(TASK_CARD_HEADING) && x.includes("- `D2` — Keep the Notes tab")
      && /Do not read `plan\.md`/.test(x) && !/Build ONLY what is listed/.test(x));
  });
// A run on the collapse line stays ONE build task (plus its review) with the `Page code` row in it: the row checks
// code the other rows produce and weighs nothing.
check("budget: a run at exactly `TASK_BUDGET.run` weight still collapses to one build task with the `Page code` row inside it",
  () => {
    const rows = checklistGroups(RUN, OPTS).flatMap((g) => g.rows);
    const pc = rows.some((r) => r.vk?.type === "pagecode");
    const base = buildTaskSet(RUN, OPTS);
    const weight = base.tasks.filter((t) => t.writesTo).reduce((a, t) => a + (t.weight || 0), 0);
    const atLine = buildTaskSet(RUN, { ...OPTS, taskBudget: { run: weight } });
    const builds = atLine.tasks.filter((t) => t.writesTo);
    return pc && weight > 0 && builds.length === 1 && builds[0].rows.some((r) => r.vk === "pagecode");
  }, () => buildTaskSet(RUN, OPTS).tasks.map((t) => `${t.group}:${t.weight}:${t.writesTo}`));
check("repair: syncRepairDir ADDS to the folder and never overwrites — the plan tasks are untouched, and re-verifying an UNCHANGED page opens no second round, because a round is an ATTEMPT and counting verify runs would burn the cap with nobody having run",
  () => {
    const dir = tmp("repair");
    syncTaskDir(dir, RUN, OPTS);
    const before = fs.readdirSync(dir).length;
    const first = syncRepairDir(dir, RUN, VERIFY_PAGES, OPTS);
    const after = fs.readdirSync(dir).length;
    const again = syncRepairDir(dir, RUN, VERIFY_PAGES, OPTS);
    const settled = fs.readdirSync(dir).length;
    const idx = readIndex(dir);
    fs.rmSync(dir, { recursive: true, force: true });
    return first.written.length === 4 && after === before + 4
      && again.written.length === 0 && again.pending.length === 4 && settled === after
      && /Repair round 1/.test(idx);
  }, () => {
    const dir = tmp("repair-dbg");
    syncTaskDir(dir, RUN, OPTS);
    const first = syncRepairDir(dir, RUN, VERIFY_PAGES, OPTS);
    const again = syncRepairDir(dir, RUN, VERIFY_PAGES, OPTS);
    const out = { wrote: first.written.map((t) => t.file), again: again.written.map((t) => t.file),
      pending: again.pending };
    fs.rmSync(dir, { recursive: true, force: true });
    return out;
  });
check("repair: with a FROZEN split in the folder, syncRepairDir regenerates the index from that split — deriving it from the engine's own cut instead would hand the merge content-hash ids while every file on disk carries the split's slug ids, so nothing would match and the whole folder would be rewritten back to `todo`",
  () => {
    const dir = tmp("repair-split");
    freezeSplit(dir, JSON.stringify(FULL_SPLIT));
    syncTaskDir(dir, RUN, OPTS);
    const before = readExistingMeta(dir);
    const res = syncRepairDir(dir, RUN, VERIFY_PAGES, OPTS);
    const after = readExistingMeta(dir);
    fs.rmSync(dir, { recursive: true, force: true });
    const splitIds = new Set(FULL_SPLIT.items.map((i) => i.id));
    // Every build task the split named is still in the regenerated index, under the SLUG id the files carry.
    const keptSplitIds = [...splitIds].every((id) => res.set.tasks.some((t) => t.id === id));
    // And the files themselves were neither renamed nor reset by the repair round.
    const untouched = before.every((b) => after.some((a) => a.file === b.file && a.id === b.id));
    return keptSplitIds && untouched && res.written.length > 0;
  }, () => {
    const dir = tmp("repair-split-dbg");
    freezeSplit(dir, JSON.stringify(FULL_SPLIT));
    syncTaskDir(dir, RUN, OPTS);
    const res = syncRepairDir(dir, RUN, VERIFY_PAGES, OPTS);
    const out = { splitIds: FULL_SPLIT.items.map((i) => i.id),
      indexIds: res.set.tasks.map((t) => t.id), files: fs.readdirSync(dir) };
    fs.rmSync(dir, { recursive: true, force: true });
    return out;
  });
// A frozen split meeting a plan that GAINED rows — the drift case, mid-build. Fatal by design, so what has to
// hold is that it is fatal WITHOUT COST: the recorded work is still on disk and the refusal says what clears it.
const driftedFolder = () => {
  const dir = tmp("split-drift");
  freezeSplit(dir, JSON.stringify(FULL_SPLIT));
  syncTaskDir(dir, RUN, OPTS);
  editFrontMatter(dir, FULL_SPLIT.items[0].id, "status", "done");
  const before = fs.readdirSync(dir).sort();
  // RUN5 adds handler rows and changes no existing label, so the split still RESOLVES and only its coverage
  // falls short — the drift case proper, kept clear of the `claims a row the plan does not have` path.
  const read = readMergedTaskDir(dir, RUN5, OPTS5);
  const repair = syncRepairDir(dir, RUN5, VERIFY_PAGES, OPTS5);
  const after = fs.readdirSync(dir).sort();
  const kept = readTaskDir(dir).find((t) => t.id === FULL_SPLIT.items[0].id);
  fs.rmSync(dir, { recursive: true, force: true });
  return { before, after, read, repair, kept };
};
check("frozen split + a plan that GAINED a row: an in-flight folder REFUSES until the row is placed — a queue that keeps handing out tasks while part of the plan is scheduled to nobody is the state this check exists to end",
  () => {
    const { read, repair } = driftedFolder();
    return read.refused === true && read.tasks.length === 0
      && read.refusal === REFUSED_COVERAGE
      && read.problems.some((p) => /is in NO item/.test(p))
      && repair.refused === true && repair.written.length === 0;
  }, () => { const { read, repair } = driftedFolder(); return { read: read.problems, repair: repair.problems }; });
check("…and that refusal costs NOTHING already recorded: every file survives and a task whose front matter said `done` still says `done`, so the drift is cleared by editing the split rather than by rebuilding the run",
  () => {
    const { before, after, kept } = driftedFolder();
    return JSON.stringify(before) === JSON.stringify(after) && kept?.recordedStatus === "done";
  }, () => { const { before, after, kept } = driftedFolder(); return { before, after, status: kept?.recordedStatus }; });
check("repair: an UNREADABLE frozen split writes nothing at all — a folder repaired against a cut that cannot be parsed would be renumbered wholesale, which is the same reason a build run refuses it",
  () => {
    const dir = tmp("repair-bad-split");
    syncTaskDir(dir, RUN, OPTS);
    const before = fs.readdirSync(dir).sort();
    freezeSplit(dir, "{ this is not json");
    const res = syncRepairDir(dir, RUN, VERIFY_PAGES, OPTS);
    const after = fs.readdirSync(dir).sort();
    fs.rmSync(dir, { recursive: true, force: true });
    return res.refused === true && res.written.length === 0
      && JSON.stringify(before) === JSON.stringify(after.filter((f) => f !== SPLIT_FILE));
  }, () => {
    const dir = tmp("repair-bad-split-dbg");
    syncTaskDir(dir, RUN, OPTS);
    freezeSplit(dir, "{ this is not json");
    const res = syncRepairDir(dir, RUN, VERIFY_PAGES, OPTS);
    fs.rmSync(dir, { recursive: true, force: true });
    return { refused: res.refused, problems: res.problems, written: res.written };
  });
check("repair: a round that was ATTEMPTED and came back opens the next one — `done` with the rows still open is the repeat failure the cap is about, while `todo` / `in-progress` / `blocked` are the round that is still somebody's work",
  () => {
    const first = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks.find((t) => t.cause === "missing:handlers");
    const asFile = (status) => ({ file: first.file, notes: "", malformed: null,
      meta: { id: first.id, status, origin: "engine", pageKey: "main", kind: "repair",
        cause: first.cause, repairRound: "1" } });
    const opened = ["done", "not-applicable"].every((st) =>
      buildRepairTasks(RUN, VERIFY_PAGES, OPTS, [asFile(st)]).tasks.some((t) => t.cause === "missing:handlers"));
    const held = ["todo", "in-progress", "blocked"].every((st) => {
      const r = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, [asFile(st)]);
      return !r.tasks.some((t) => t.cause === "missing:handlers")
        && r.pending.some((p) => p.cause === "missing:handlers" && p.status === st);
    });
    return opened && held;
  }, () => "see buildRepairTasks with each recorded status");

console.log("\n===== a run too small to split: ONE build task plus ONE review =====");
{
  // The artifact rule exists so two sub-agents never write one page body. On a run this small there is only ever
  // one builder, so the rule protects nothing while each extra task pays a fresh context that re-reads what the
  // last one read. MANIFEST is the same fixture A-D use; here it is sliced with the REAL default budget.
  const small = buildTaskSet(RUN, checklistOpts(MANIFEST));
  const writers = small.tasks.filter((t) => t.writesTo);
  const readers = small.tasks.filter((t) => !t.writesTo);
  check("small run: the whole build is ONE task and the review is the only other one — six sub-agent startups for a section this size cost more than the split saves",
    () => small.tasks.length === 2 && writers.length === 1 && readers.length === 1
      && writers[0].artifact === ARTIFACT_WHOLE && writers[0].writesTo === ARTIFACT_WHOLE,
    () => small.tasks.map((t) => `${t.id} ${t.pageKey}·${t.group} writes=${t.writesTo || "-"}`));
  check("small run (anti-vacuity): the SAME plan with the collapse switched off cuts into more than two tasks, so the check above is not passing because the plan is trivial",
    () => buildTaskSet(RUN, OPTS).tasks.length > 2,
    () => buildTaskSet(RUN, OPTS).tasks.map((t) => t.group));
  check("small run: the review still WAITS on the build and is still read-only — a verdict filed by the agent that just built the page is not a verdict, however small the run",
    () => readers[0].dependsOn.length === 1 && readers[0].dependsOn[0] === writers[0].id
      && readers[0].writesTo === "",
    () => ({ review: readers[0].dependsOn, build: writers[0].id }));
  check("small run: NO reference-cache task — the cache exists to stop N fresh contexts re-fetching the same contracts, and with one builder there is no second reader to amortise it over",
    () => !small.tasks.some((t) => t.artifact === ARTIFACT_REFS), () => small.tasks.map((t) => t.artifact));
  check("small run: every plan row the per-artifact cut carried is still carried — the collapse moves rows between tasks, it never drops one",
    () => {
      const rowsOf = (set) => set.tasks.filter((t) => t.artifact !== ARTIFACT_REFS)
        .flatMap((t) => t.rows.map((r) => r.label)).sort();
      return JSON.stringify(rowsOf(small)) === JSON.stringify(rowsOf(buildTaskSet(RUN, OPTS)));
    },
    () => ({ small: small.tasks.flatMap((t) => t.rows.length), full: buildTaskSet(RUN, OPTS).tasks.length }));
  // The collapse must be exercised through the REAL pipeline, not only a
  // hand-built set. `buildTaskSet` → `collapseSmallRun` → `chunksOf` → `taskOf` (rows[].pageKey = r.pageKey || pageKey)
  // over `artifactRows` (pageKey: g.pageKey) must give the whole-run task rows that carry their SOURCE page, not "run".
  check("(collapsed run, real pipeline): the whole-run task's rows each carry their source page key (not the task's `run`), spanning ≥2 pages — buildTaskSet/artifactRows/taskOf actually propagate pageKey",
    () => { const whole = small.tasks.find((t) => t.artifact === ARTIFACT_WHOLE);
      return whole.pageKey === "run" && whole.rows.length > 0
        && whole.rows.every((r) => r.pageKey && r.pageKey !== "run")
        && new Set(whole.rows.map((r) => r.pageKey)).size >= 2; },
    () => (small.tasks.find((t) => t.artifact === ARTIFACT_WHOLE)?.rows || []).map((r) => [r.label, r.pageKey]));
  // A COLLAPSED RUN ROUTES EACH RESIDUAL TO ITS ROW'S PAGE. The whole-run task is `pageKey: run`; two rows with
  // one label on two pages must open two repair rounds, each on its own page, and closing one must not close the
  // other.
  {
    const SMALL = checklistOpts(MANIFEST);
    const whole = small.tasks.find((t) => t.artifact === ARTIFACT_WHOLE);
    const onPage = (k) => new Set(whole.rows.filter((r) => r.pageKey === k && !r.na).map((r) => r.label));
    const shared = [...onPage("main")].find((l) => onPage("child:C1").has(l));
    const twins = whole.rows.map((r, i) => ({ n: i + 1, r })).filter((x) => x.r.label === shared
      && (x.r.pageKey === "main" || x.r.pageKey === "child:C1"));
    const d = tmp("collapsed-route");
    syncTaskDir(d, RUN, SMALL);
    clearDepsOf(d, whole.id, RUN, SMALL);
    startTask(d, whole.id, RUN, { ...SMALL, dispatchToken: `tok-${whole.id}` }, null, AT(40));
    const fp = taskFilePath(d, whole.id);
    let text = allBuilt(fs.readFileSync(fp, "utf8"));
    for (const x of twins) text = setOutcome(text, x.n, NOT_BUILT_BLOCKED);
    fs.writeFileSync(fp, text);
    editFrontMatter(d, whole.id, "agentNonce", `tok-${whole.id}`);
    syncTaskDir(d, RUN, { ...SMALL, now: AT(41) });
    const routed = syncRepairDir(d, RUN, {}, SMALL);
    const pages = routed.written.map((t) => t.pageKey).sort();
    check("collapsed run: two not-built rows sharing a label on two pages open TWO repair rounds, one per row's own page, each writing that page's artifact — keyed on the task's `run` they collapsed into one round on a page that does not exist",
      () => twins.length === 2 && JSON.stringify(pages) === JSON.stringify(["child:C1", "main"])
        && routed.written.every((t) => t.writesTo && t.writesTo !== "page:run"),
      () => ({ twins: twins.map((x) => [x.n, x.r.pageKey]), written: routed.written.map((t) => [t.pageKey, t.writesTo, t.cause]) }));
    const mainRound = routed.written.find((t) => t.pageKey === "main");
    if (mainRound) {
      clearDepsOf(d, mainRound.id, RUN, SMALL, 50);
      runTask(d, mainRound.id, RUN, SMALL, 52);
    }
    const after = syncRepairDir(d, RUN, {}, SMALL);
    const w = after.set.tasks.find((t) => t.id === whole.id);
    const residuals = twins.map((x) => w.rows[x.n - 1].residual);
    check("collapsed run: closing the round on ONE page settles only that page's row — the other page's twin stays open and the whole task stays `partial`",
      () => !!mainRound && w.status === "partial" && residuals.filter((x) => x === "closed").length === 1,
      () => ({ status: w?.status, residuals, written: after.written.map((t) => t.pageKey) }));
    fs.rmSync(d, { recursive: true, force: true });
  }
  check("small run: the threshold is the RUN's weight, not its row count — the same plan grown past `TASK_BUDGET.run` keeps the per-artifact cut, and one page is still never written by two tasks that are not chained",
    () => {
      const big = buildTaskSet(RUN5, checklistOpts(MANIFEST5));
      return !big.tasks.some((t) => t.artifact === ARTIFACT_WHOLE) && big.tasks.length > 2;
    },
    () => buildTaskSet(RUN5, checklistOpts(MANIFEST5)).tasks.map((t) => t.artifact));
  check("small run: the threshold is DECLARED like the rest of the budget — `TASK_BUDGET.run` at 0 turns the collapse off and a large value forces it, both without a code change",
    () => buildTaskSet(RUN5, { ...OPTS5, taskBudget: { run: 100000 } }).tasks.length === 2
      && buildTaskSet(RUN, { ...OPTS, taskBudget: { run: 0 } }).tasks.length > 2,
    () => ({ forced: buildTaskSet(RUN5, { ...OPTS5, taskBudget: { run: 100000 } }).tasks.length }));
  check("small run: the review still waits on the build after a RE-SLICE, and the dependency is in the file on disk — `dependsOn` is re-derived on every `--tasks` run, and what the collapsed review judges is named by no `review:<page>` artifact, so this is the path that would silently lose it",
    () => {
      const base = tmp("small-resync");
      const dir = path.join(base, "build-tasks");
      const cOpts = checklistOpts(MANIFEST);
      syncTaskDir(dir, RUN, cOpts);
      const again = syncTaskDir(dir, RUN, cOpts);
      const build = again.tasks.find((t) => t.writesTo);
      const review = again.tasks.find((t) => !t.writesTo);
      const onDisk = fs.readFileSync(path.join(dir, review.file), "utf8");
      fs.rmSync(base, { recursive: true, force: true });
      return again.tasks.length === 2 && review.dependsOn.length === 1
        && review.dependsOn[0] === build.id && new RegExp(`dependsOn: .*${build.id}`).test(onDisk);
    },
    () => {
      const base = tmp("small-resync-why");
      const dir = path.join(base, "build-tasks");
      syncTaskDir(dir, RUN, checklistOpts(MANIFEST));
      const again = syncTaskDir(dir, RUN, checklistOpts(MANIFEST));
      const out = again.tasks.map((t) => `${t.id} writes=${t.writesTo || "-"} deps=${t.dependsOn.join(",")}`);
      fs.rmSync(base, { recursive: true, force: true });
      return out;
    });
  check("small run: the collapsed task renders and reads back like any other — it is one more artifact, not a second file format",
    () => {
      const text = renderTaskFile(writers[0], small);
      const back = parseTaskFile(text);
      const tableRows = text.split(/\r?\n/).filter((l) => /^\|\s*\d+\s*\|/.test(l)).length;
      return back.malformed === null && back.meta.id === writers[0].id
        && back.meta.writesTo === ARTIFACT_WHOLE && tableRows === writers[0].rows.length;
    },
    () => parseTaskFile(renderTaskFile(writers[0], small)).meta);
}

console.log("\n===== the clock: what has started, what it cost, what the next one costs =====");
{
  const at = (min) => new Date(Date.UTC(2026, 0, 1, 12, min)).toISOString();
  const fresh = () => { const d = path.join(tmp("clock"), "build-tasks"); syncTaskDir(d, RUN, OPTS); return d; };
  const idOf = (d, pred) => syncTaskDir(d, RUN, OPTS).tasks.find(pred).id;
  const taskOfId = (d, id) => syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === id);

  // 1 — the whole point: the index has to move when the orchestrator DISPATCHES, not only when an agent finishes.
  {
    const d = fresh();
    const id = idOf(d, (t) => t.artifact === ARTIFACT_SCAFFOLD);
    clearDepsOf(d, id, RUN, OPTS);
    const before = readIndex(d);
    const res = startTask(d, id, RUN, OPTS, null, at(0));
    const t = taskOfId(d, id);
    check("clock: `--start` marks the task in-progress and opens its clock BEFORE the agent runs — until this existed a run in flight looked identical to one that had not begun",
      () => res.started?.id === id && t.status === "in-progress" && readTimingsFile(d).running[id]?.startedAt === at(0)
        && /▶ in-progress/.test(readIndex(d)) && !/▶ in-progress/.test(before),
      () => ({ status: t.status, running: readTimingsFile(d).running, row: readIndex(d).split("\n").find((l) => l.includes(id)) }));
    check("clock: the times are NOT in the task file — the sub-agent legitimately edits that front matter, and on the first live run it filled `endedAt` in itself with a rounded value, which cost the run its only measurement",
      () => { const raw = fs.readFileSync(path.join(d, t.file), "utf8"); return !/startedAt|endedAt/.test(raw); },
      () => fs.readFileSync(path.join(d, t.file), "utf8").split("---")[1]);
    check("clock: an id the folder does not hold marks nothing and says so — a typo must not silently start the wrong task",
      () => { const r = startTask(d, "nosuchid", RUN, OPTS, null, at(0)); return r.started === null && r.unknownId === "nosuchid"; },
      () => startTask(d, "nosuchid", RUN, OPTS, null, at(0)).started);
  }

  // 1b — a truncated `timings.json` is refused, never read as empty and then overwritten.
  {
    const d = fresh();
    const id = idOf(d, (t) => t.artifact === ARTIFACT_SCAFFOLD);
    clearDepsOf(d, id, RUN, OPTS);
    startTask(d, id, RUN, OPTS, null, at(0));
    const f = path.join(d, "timings.json");
    const truncated = fs.readFileSync(f, "utf8").slice(0, 40);
    fs.writeFileSync(f, truncated);
    const started = startTask(d, id, RUN, OPTS, null, at(1));
    const synced = syncTaskDir(d, RUN, OPTS);
    const cliRun = cliTasksEarly(["--tasks", d, "--start", id], MANIFEST);
    check("clock: a truncated `timings.json` is REFUSED on `--start` and on a sync, and stays byte-identical — reading it as empty reported every closed task as never dispatched and the next write replaced the evidence",
      () => started.refused === true && started.refusal === "timings-unreadable" && synced.refused === true
        && started.problems.some((x) => /timings\.json/.test(x)) && fs.readFileSync(f, "utf8") === truncated,
      () => ({ started: { refused: started.refused, refusal: started.refusal, problems: started.problems },
        synced: synced.refusal, same: fs.readFileSync(f, "utf8") === truncated }));
    check("clock: the CLI answers the same refusal with exit 2, names `timings.json`, and leaves the file as it was",
      () => cliRun.status === 2 && /timings\.json/.test(cliRun.stdout + cliRun.stderr) && fs.readFileSync(f, "utf8") === truncated,
      () => ({ status: cliRun.status, out: (cliRun.stdout + cliRun.stderr).slice(0, 600) }));
    check("clock (control): an ABSENT `timings.json` is still an ordinary empty record — only a file that exists and does not parse is refused",
      () => { fs.rmSync(f); return syncTaskDir(d, RUN, OPTS).refused !== true; },
      () => syncTaskDir(d, RUN, OPTS).problems);
  }

  {
    const d = fresh();
    const f = path.join(d, TIMINGS_FILE);
    const mark = (state) => {
      if (state === null) fs.rmSync(f, { force: true });
      else fs.writeFileSync(f, state);
      return readTimingsFile(d).malformed;
    };
    check("readTimingsFile: a file that does not parse reads `malformed`; an absent or valid one does not",
      () => typeof mark("{ not json") === "string" && !!mark("{ not json") && !mark(null) && !mark(JSON.stringify({ running: {}, samples: [] })),
      () => ({ bad: mark("{ not json"), absent: mark(null) }));
    const id = idOf(d, (t) => t.artifact === ARTIFACT_SCAFFOLD);
    fs.writeFileSync(f, "{ not json");
    try { startTask(d, id, RUN, { ...OPTS, dispatchToken: "tok-m" }, null, at(0)); } catch { /* a refusal is the expected answer */ }
    const written = fs.readFileSync(f, "utf8");
    check("readTimingsFile: `--start` over a malformed timings file leaves it byte-identical",
      () => !!id && written === "{ not json", () => written);
  }

  // 1c — re-opening a closed task by its `status:` line alone cannot hold: the cells outrank it.
  {
    const d = fresh();
    const id = idOf(d, (t) => t.artifact === ARTIFACT_SCAFFOLD);
    clearDepsOf(d, id, RUN, OPTS);
    startTask(d, id, RUN, OPTS, null, at(0));
    closeCells(d, id);
    syncTaskDir(d, RUN, { ...OPTS, now: at(10) });
    const f = taskFilePath(d, id);
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^status: .*$/m, "status: todo"));
    const refused = startTask(d, id, RUN, OPTS, null, at(20));
    const clockAfterRefusal = readTimingsFile(d).running[id];
    const cleared = fs.readFileSync(f, "utf8").split("\n")
      .map((l) => (/^\|\s*\d+\s*\|/.test(l) ? l.replace(/\|[^|]*\|$/, "| |") : l)).join("\n");
    fs.writeFileSync(f, cleared.replace(/^status: .*$/m, "status: todo"));
    const restarted = startTask(d, id, RUN, OPTS, null, at(30));
    const after = syncTaskDir(d, RUN, { ...OPTS, now: at(31) });
    const t = after.tasks.find((x) => x.id === id);
    check("clock: `--start` on a closed task whose `Outcome` cells are still filled is REFUSED and names the cells — otherwise the next sync re-derives the closed status under a running sub-agent and fails the ledger",
      () => refused.started === null && refused.filledCells?.rows.length > 0 && !clockAfterRefusal,
      () => ({ filledCells: refused.filledCells, started: refused.started?.id, clock: clockAfterRefusal }));
    check("clock: once the cells are cleared the same task starts, and the next sync keeps it `in-progress` with a passing ledger",
      () => restarted.started?.id === id && t.status === "in-progress" && after.dispatch.failing.length === 0,
      () => ({ started: restarted.started?.id, status: t.status, failing: after.dispatch.failing.map((x) => x.id) }));
  }

  // 2 — the duration is recorded ONCE, by the first regeneration that sees the task closed.
  {
    const d = fresh();
    const id = idOf(d, (t) => t.artifact === ARTIFACT_SCAFFOLD);
    clearDepsOf(d, id, RUN, OPTS);
    startTask(d, id, RUN, OPTS, null, at(0));
    const f = path.join(d, taskOfId(d, id).file);
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("status: in-progress", "status: done"));
    syncTaskDir(d, RUN, { ...OPTS, now: at(12) });
    const mine = (xs) => xs.filter((x) => x.id === id);
    const one = mine(readTimings(d));
    syncTaskDir(d, RUN, { ...OPTS, now: at(30) });          // a later re-slice must not move or duplicate it
    const two = mine(readTimings(d));
    check("clock: closing a started task records exactly ONE sample and closes its open clock, and a later re-slice neither duplicates nor re-times it — a duration that drifts with every regeneration measures the regenerations",
      () => one.length === 1 && one[0].minutes === 12 && one[0].weight > 0
        && two.length === 1 && two[0].minutes === 12 && !readTimingsFile(d).running[id],
      () => ({ one, two, running: readTimingsFile(d).running }));
  }

  // 3 — a task closed without ever being started has no duration to record. Inventing one poisons every later
  // forecast with a number nobody measured.
  {
    const d = fresh();
    const id = idOf(d, (t) => t.artifact === ARTIFACT_SCAFFOLD);
    const f = path.join(d, taskOfId(d, id).file);
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("status: todo", "status: done"));
    syncTaskDir(d, RUN, { ...OPTS, now: at(12) });
    check("clock: a task closed without ever being STARTED records no sample — the folder has no start to measure from, and a guessed duration would poison every later forecast",
      () => readTimings(d).length === 0 && !fs.existsSync(path.join(d, TIMINGS_FILE)),
      () => readTimings(d));
  }

  // 3b — closed without ever being dispatched. The nonce only proves two tasks were not closed by the SAME
  // context; it cannot tell the orchestrator from a sub-agent. On the first live run of `--start` the review task
  // was closed by the orchestrator that had just judged its own build, and nothing in the folder objected.
  {
    const d = fresh();
    const id = idOf(d, (t) => t.artifact === ARTIFACT_SCAFFOLD);
    const f = path.join(d, taskOfId(d, id).file);
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("status: todo", "status: done"));
    const set = syncTaskDir(d, RUN, { ...OPTS, now: at(12) });
    check("attention: a task recorded `done` that was never STARTED is reported by name — nobody dispatched a sub-agent for it through the engine, and for a review that is exactly the failure the task exists to prevent",
      () => set.undispatched.some((t) => t.id === id)
        && /never STARTED through/.test(readIndex(d)) && readIndex(d).includes(taskOfId(d, id).file),
      () => ({ undispatched: set.undispatched.map((t) => t.id), attention: readIndex(d).split("## Attention")[1]?.slice(0, 300) }));
    // 3b — `--start` applies the SAME write guards `syncTaskDir` owns. Until it did, the prescribed
    // "--start before every dispatch" re-rendered an adopted repair file through `renderTaskFile`, whose
    // `rows` are empty for an adopted task: the Deliverables table came back empty and the sub-agent was
    // dispatched with nothing to build.
    check("start: `--start` on an ADOPTED repair task moves only its `status:` line and the stamp that belongs to it — its Deliverables, its origin and its authored body are byte-identical afterwards, because the engine never parsed that body and re-rendering it empties the table the sub-agent is dispatched against",
      () => {
        const d3 = tmp("start-adopted");
        syncTaskDir(d3, RUN, OPTS);
        const rep = syncRepairDir(d3, RUN, VERIFY_PAGES, OPTS).written[0];
        clearDepsOf(d3, rep.id, RUN, OPTS);
        const f3 = path.join(d3, rep.file);
        const before3 = fs.readFileSync(f3, "utf8");
        const res3 = startTask(d3, rep.id, RUN, OPTS, null, at(0));
        const after3 = fs.readFileSync(f3, "utf8");
        const ok = res3.started?.id === rep.id
          && sansStatusLines(after3) === sansStatusLines(before3)
          && /^status: in-progress$/m.test(after3)
          && res3.started.origin === "orchestrator"
          && (before3.match(/^[ \t]*\|[ \t]*\d+[ \t]*\|/gm) || []).length === (after3.match(/^[ \t]*\|[ \t]*\d+[ \t]*\|/gm) || []).length
          && (after3.match(/^[ \t]*\|[ \t]*\d+[ \t]*\|/gm) || []).length > 0;
        fs.rmSync(d3, { recursive: true, force: true });
        return ok;
      }, () => "see the adopted repair file before/after --start");
    check("start: `--start` REFUSES a file the engine could not read rather than overwriting it — that file's `## Notes` are the only record of work already done on a stand, which is why the plain merge leaves it byte-identical too",
      () => {
        const d4 = tmp("start-unread");
        const set4 = syncTaskDir(d4, RUN, OPTS);
        const victim = set4.tasks[0];
        const f4 = path.join(d4, victim.file);
        // Unterminated front matter plus notes that exist nowhere else.
        fs.writeFileSync(f4, `---\nid: ${victim.id}\nstatus: todo\n\n## Notes\nthe stand already has the handler wired\n`);
        const before4 = fs.readFileSync(f4, "utf8");
        const res4 = startTask(d4, victim.id, RUN, OPTS, null, at(0));
        const after4 = fs.readFileSync(f4, "utf8");
        const ok = res4.started === null && res4.unread === victim.file && after4 === before4;
        fs.rmSync(d4, { recursive: true, force: true });
        return ok;
      }, () => "see the unread task file before/after --start");
    check("index: an adopted repair task reports the rows ITS OWN FILE lists, not the empty `rows` the engine carries for it — a repair row reading `0` is one the user is invited to skip",
      () => {
        const d5 = tmp("adopted-rows");
        syncTaskDir(d5, RUN, OPTS);
        syncRepairDir(d5, RUN, VERIFY_PAGES, OPTS);
        const row = readIndex(d5).split("\n").find((l) => /Repair round 1/.test(l));
        fs.rmSync(d5, { recursive: true, force: true });
        return row && !/\|\s*0\s*\|/.test(row);
      }, () => "see the Repair round 1 row of index.md");

    check("attention (anti-vacuity): the SAME task closed after a `--start` raises nothing — the check is about the dispatch, not about the status",
      () => {
        const d2 = fresh();
        const id2 = idOf(d2, (t) => t.artifact === ARTIFACT_SCAFFOLD);
        clearDepsOf(d2, id2, RUN, OPTS);
        startTask(d2, id2, RUN, OPTS, null, at(0));
        const f2 = path.join(d2, taskOfId(d2, id2).file);
        fs.writeFileSync(f2, fs.readFileSync(f2, "utf8").replace("status: in-progress", "status: done"));
        return syncTaskDir(d2, RUN, { ...OPTS, now: at(9) }).undispatched.length === 0;
      }, () => "see above");
  }

  /* ============================================================================================
     THE DISPATCH GATE. Three mechanisms left advisory let a run walk past all three:
     dispatching one sub-agent per PAGE, closing the chunk tasks of that page from the one context
     and closing the four `Quality gates` tasks from the orchestrator itself. Every check below is
     about making an already-written rule FAIL rather than warn.

     The two recorded folders are the reference shapes and are NOT copied in — they hold customer
     page content. They are reproduced here as fixtures: a "services" folder (closures with no
     clock, incl. a review) and an "applicants" folder (every closure dispatched).
     ============================================================================================ */
  console.log("\n===== the dispatch gate: a closure with no dispatch record FAILS =====");
  {
    const gateDir = () => { const d = path.join(tmp("gate"), "build-tasks"); syncTaskDir(d, RUN, OPTS); return d; };
    const idOf2 = (d, pred) => syncTaskDir(d, RUN, OPTS).tasks.find(pred).id;
    // READ-ONLY, and it has to be: `syncTaskDir` closes clocks, so a helper that re-sliced the folder to find a
    // file would close the very clock the open-clock case exists to leave open.
    const fileOf = (d, id) => path.join(d, fs.readdirSync(d).find((x) => x.endsWith(".md") && x !== TASK_INDEX_FILE
      && new RegExp(String.raw`^id: ${id}\s*$`, "m").test(fs.readFileSync(path.join(d, x), "utf8"))));
    // A task closes by accounting for its rows; the two words an agent writes go in `declared:`.
    const setStatus = (d, id, s) => {
      if (s === "done") { closeCells(d, id); return; }
      const f = fileOf(d, id);
      fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^declared: .*$/m, `declared: ${s}`));
    };
    // Fixed tokens so the assertions can name them; a real dispatch mints its own.
    const CLOSED_FOR_TEST = new Set(["done", "not-applicable"]);
    const TOK_A = "tok-alpha", TOK_BUILDER = "tok-builder", TOK_REVIEW = "tok-review", TOK_OPEN = "tok-open";
    const setNonce = (d, id, n) => {
      const f = fileOf(d, id);
      fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^agentNonce:.*$/m, `agentNonce: ${n}`));
    };

    // ---- the failing shape: closed, never started ----
    {
      const d = gateDir();
      const id = idOf2(d, (t) => t.artifact === ARTIFACT_SCAFFOLD);
      setStatus(d, id, "done");
      const set = syncTaskDir(d, RUN, { ...OPTS, now: at(12) });
      check("gate: a task closed with NO clock ever opened is in `failing` — this is the exit-2 set, not an advisory list, because nothing re-running the mode can supply a dispatch that never happened",
        () => set.dispatch.failing.some((t) => t.id === id) && set.dispatch.never.some((t) => t.id === id),
        () => ({ failing: set.dispatch.failing.map((t) => t.id), never: set.dispatch.never.map((t) => t.id) }));
      check("gate: `--start` REFUSES while that stands and opens NO clock — the run stops at the next dispatch instead of at the final gate, so one broken ledger costs one task and not a whole run",
        () => {
          const other = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.status === "todo");
          const res = startTask(d, other.id, RUN, OPTS, null, at(20));
          return res.started === null && res.blockedByDispatch?.failing.length > 0
            && !readTimingsFile(d).running[other.id]
            && /todo/.test(fs.readFileSync(path.join(d, other.file), "utf8").split("---")[1]);
        },
        () => ({ running: readTimingsFile(d).running }));
    }

    // removed: the `n/a` dispatch-gate tests are gone — task-level `not-applicable` is no
    // longer a hand-declared status (it is computed only when every row is a plan boundary), so the
    // "one-edit-writes-off-the-run" attack surface those tests protected against is now closed by
    // construction. The new-contract equivalents live in the test block at the end of the file.

    // ---- the queue order, and one writer per artifact, enforced where the token is ISSUED ----
    {
      const d = gateDir();
      const all = syncTaskDir(d, RUN, OPTS).tasks;
      const dependent = all.find((t) => t.dependsOn.length && all.some((x) => x.id === t.dependsOn[0]));
      const dep = dependent && all.find((x) => x.id === dependent.dependsOn[0]);
      check("order (anti-vacuity): the fixture really has a task that names another one in `dependsOn`, and that other one is OPEN — otherwise the refusal below is asserted about a chain that does not exist",
        () => !!dependent && !!dep && !CLOSED_FOR_TEST.has(dep.status),
        () => ({ dependent: dependent?.id, dep: dep?.id, depStatus: dep?.status }));
      if (dependent && dep) {
        const res = startTask(d, dependent.id, RUN, OPTS, null, at(0));
        check("order: `--start` REFUSES a task whose `dependsOn` has not closed, and names each one with its status — a task built before its dependency reads answers that do not exist yet, so the queue order is not the caller's to honour",
          () => res.started === null && res.blockedByDeps?.some((x) => x.id === dep.id)
            && !readTimingsFile(d).running[dependent.id],
          () => ({ blocked: res.blockedByDeps?.map((x) => x.id), running: Object.keys(readTimingsFile(d).running) }));
      }
    }
    {
      // ONE WRITER PER ARTIFACT is enforced by the dependency chain: `chainMerged` makes every task that writes an
      // artifact depend on the previous writer of it, so two tasks on one artifact are serialized and `--start`
      // refuses the second while the first is open. Two repair tasks of different causes on one page are that
      // shape — same `writesTo`, the later chained onto the earlier. (`blockedByOverlap` is the secondary net for
      // a folder that somehow omits the chain; the chain is what actually holds a single sub-agent off both.)
      const d = gateDir();
      const reps = syncRepairDir(d, RUN, VERIFY_PAGES, OPTS).written;
      const set = syncTaskDir(d, RUN, OPTS);
      const pool = reps.map((r) => set.tasks.find((t) => t.id === r.id)).filter((t) => t?.writesTo);
      const b = pool.find((t) => pool.some((x) => x.writesTo === t.writesTo && t.dependsOn.includes(x.id)));
      const a = b && pool.find((x) => x.writesTo === b.writesTo && b.dependsOn.includes(x.id));
      check("one writer (anti-vacuity): two repair tasks really write the SAME artifact and are chained — the later depends on the earlier, so the refusal below is asserted about a real pair",
        () => !!a && !!b && a.writesTo === b.writesTo && b.dependsOn.includes(a.id),
        () => ({ a: a && { id: a.id, writesTo: a.writesTo }, b: b && { id: b.id, dependsOn: b.dependsOn } }));
      if (a && b) {
        clearDepsOf(d, a.id, RUN, OPTS);
        startTask(d, a.id, RUN, { ...OPTS, dispatchToken: TOK_A }, null, at(0));
        const res = startTask(d, b.id, RUN, OPTS, null, at(1));
        check("one writer: `--start` REFUSES the second writer of an artifact while the first is open — the chain serializes same-artifact tasks so one sub-agent can never hold both at once",
          () => res.started === null && res.blockedByDeps?.some((x) => x.id === a.id)
            && !readTimingsFile(d).running[b.id],
          () => ({ deps: res.blockedByDeps?.map((x) => x.id), overlap: res.blockedByOverlap?.map((x) => x.id) }));
      }
      // A read-only task claims no artifact, so it never conflicts and never blocks.
      const d2 = gateDir();
      const tasks2 = syncTaskDir(d2, RUN, OPTS).tasks;
      const writer = tasks2.find((t) => t.writesTo);
      const readOnly = tasks2.find((t) => !t.writesTo && !t.dependsOn.length);
      check("one writer (anti-vacuity): the fixture really holds both a writer and an independent read-only task — otherwise the read-only-starts-beside-a-writer case runs zero assertions and still reports green",
        () => !!writer && !!readOnly,
        () => ({ writer: writer?.id, readOnly: readOnly?.id }));
      if (writer && readOnly) {
        startTask(d2, writer.id, RUN, OPTS, null, at(0));
        const res2 = startTask(d2, readOnly.id, RUN, OPTS, null, at(1));
        check("one writer: a READ-ONLY task still starts beside a writer — it claims no artifact, so a rule that counted open clocks instead of comparing `writesTo` would serialise a run that has no reason to be serial",
          () => res2.started?.id === readOnly.id && !!readTimingsFile(d2).running[readOnly.id],
          () => ({ started: res2.started?.id, overlap: res2.blockedByOverlap?.map((x) => x.id) }));
      }
    }

    // ---- closed with the clock still OPEN: the books are behind, not wrong ----
    {
      const d = gateDir();
      const id = idOf2(d, (t) => t.artifact === ARTIFACT_SCAFFOLD);
      clearDepsOf(d, id, RUN, OPTS);
      startTask(d, id, RUN, { ...OPTS, dispatchToken: TOK_OPEN }, null, at(0));
      setStatus(d, id, "done");
      setNonce(d, id, TOK_OPEN);   // properly dispatched and properly signed: the ONLY thing wrong is the open clock
      // READ-ONLY, deliberately: `syncTaskDir` closes clocks before it audits, so this state is only ever
      // visible to a caller that reads the folder without re-slicing it — which is what `--verify` does.
      const audit = dispatchAudit(readTaskDir(d), d);
      check("gate: a task closed while its clock is STILL OPEN fails, and is reported apart from a never-dispatched one — its remedy is to re-run the mode, not to rebuild the task",
        () => audit.failing.some((t) => t.id === id) && audit.openClock.some((t) => t.id === id)
          && audit.never.length === 0,
        () => ({ open: audit.openClock.map((t) => t.id), never: audit.never.map((t) => t.id) }));
      check("gate: re-running `--tasks` CLEARS it — the sample is recorded and the same folder then passes, so the remedy the message gives actually works",
        () => syncTaskDir(d, RUN, { ...OPTS, now: at(12) }).dispatch.failing.length === 0,
        () => syncTaskDir(d, RUN, { ...OPTS, now: at(12) }).dispatch);
    }

    // ---- a dispatch that starts and closes within ONE timestamp tick ----
    // `closeClocks` deletes the open clock the moment a task closes. If it recorded a sample only for a positive
    // duration, a same-tick close (minute-granular `now`, or the clock skewing back) would leave neither clock
    // nor sample, and the gate would read a correctly dispatched-and-closed task as NEVER dispatched — failing a
    // run that did everything right. A sample is dispatch evidence first and a duration second.
    {
      const d = gateDir();
      const id = idOf2(d, (t) => t.artifact === ARTIFACT_SCAFFOLD);
      clearDepsOf(d, id, RUN, OPTS);
      startTask(d, id, RUN, { ...OPTS, dispatchToken: TOK_A }, null, at(0));
      setStatus(d, id, "done");
      setNonce(d, id, TOK_A);
      const set = syncTaskDir(d, RUN, { ...OPTS, now: at(0) });   // SAME tick as the start: zero elapsed
      check("gate: a task started and closed within ONE tick is still a dispatch record — a zero-duration sample is written, the gate does NOT fail it, and it counts toward `dispatched N of M`",
        () => set.dispatch.failing.length === 0
          && !set.dispatch.never.some((t) => t.id === id)
          && readTimingsFile(d).samples.some((s) => s.id === id)
          && set.dispatch.dispatched >= 1,
        () => ({ failing: set.dispatch.failing.map((t) => t.id), samples: readTimingsFile(d).samples.map((s) => ({ id: s.id, minutes: s.minutes })) }));
      check("gate: the zero-duration sample stays OUT of the forecast — it proves dispatch, not timing, so `readTimings` (the forecast's source) does not carry it",
        () => !readTimings(d).some((s) => s.id === id),
        () => readTimings(d).map((s) => ({ id: s.id, minutes: s.minutes })));
    }

    // ---- an ORCHESTRATOR-origin closure the gate exempts must read `—`, not `⚠ never`, in the column ----
    // `classifyUndispatched` exempts a non-engine-origin (repair) task from the dispatch gate. The Dispatched
    // column has to agree, or a row the gate does not fail carries a warning the run's dispatch state does not.
    {
      const d = gateDir();
      const rep = syncRepairDir(d, RUN, VERIFY_PAGES, OPTS).written[0];
      setStatus(d, rep.id, "done");   // closed with no dispatch record, exactly the shape the gate exempts
      const set = syncTaskDir(d, RUN, { ...OPTS, now: at(12) });
      const adopted = set.tasks.find((t) => t.id === rep.id);
      check("column (anti-vacuity): the repair task is adopted as `origin: orchestrator` — otherwise the exemption below is asserted about an engine-origin row",
        () => adopted?.origin === "orchestrator",
        () => adopted);
      check("column: an adopted task that WRITES an artifact IS held to a dispatch record — it writes a page exactly as a plan task does, and \"the engine did not schedule it\" is not a reason a closure needs no builder",
        () => set.dispatch.failing.some((t) => t.id === rep.id) && set.dispatch.never.some((t) => t.id === rep.id),
        () => ({ failing: set.dispatch.failing.map((t) => t.id), repairWritesTo: adopted?.writesTo }));
      check("column: and its Dispatched cell reads `\u26a0 never` — the column READS the gate rather than restating it, so the two cannot disagree about which row is failing",
        () => adopted?.dispatched === "never"
          && /⚠ never/.test(readIndex(d).split("\n").find((x) => x.includes(rep.file)) || ""),
        () => readIndex(d).split("\n").find((l) => l.includes(rep.file)));
    }

    // ---- an adopted READ-ONLY task claims nothing, so it is still exempt ----
    {
      const d = gateDir();
      const roFile = "task-orch-readonly.md";
      fs.writeFileSync(path.join(d, roFile),
        "---\nid: orch-ro\nstatus: done\ndeclared: \norigin: orchestrator\npageKey: main\ngroup: A read-only review\norder: 3\nwritesTo: \n---\n\n# A read-only review\n\n## Notes\n\njudged it myself\n");
      const set = syncTaskDir(d, RUN, { ...OPTS, now: at(12) });
      const ro = set.tasks.find((t) => t.id === "orch-ro");
      check("gate: an adopted READ-ONLY task is held to a dispatch record too — a verdict filed by the context that did the work is the failure this gate exists for, and a declared review is no exception",
        () => !!ro && !ro.writesTo && set.dispatch.failing.some((t) => t.id === "orch-ro"),
        () => ({ found: !!ro, writesTo: ro?.writesTo, status: ro?.status, failing: set.dispatch.failing.map((t) => t.id) }));
    }

    // ---- the signature: a value the agent does not choose ----
    {
      const d = gateDir();
      const id = idOf2(d, (t) => t.artifact === ARTIFACT_SCAFFOLD);
      clearDepsOf(d, id, RUN, OPTS);
      const res = startTask(d, id, RUN, { ...OPTS, dispatchToken: TOK_A }, null, at(0));
      check("signature: `--start` mints the token and hands it BACK to the caller — it is never written into the task file, because an agent holding several files would read a valid token off each one",
        () => res.dispatchToken === TOK_A
          && !/tok-alpha/.test(fs.readFileSync(path.join(d, res.started.file), "utf8")),
        () => res.dispatchToken);
      setStatus(d, id, "done");
      setNonce(d, id, TOK_A);
      check("signature: the task closed carrying the token it was issued PASSES — the honest run is not made to fail",
        () => syncTaskDir(d, RUN, { ...OPTS, now: at(12) }).dispatch.failing.length === 0,
        () => syncTaskDir(d, RUN, { ...OPTS, now: at(12) }).dispatch.signature);
    }
    {
      const d = gateDir();
      const id = idOf2(d, (t) => t.artifact === ARTIFACT_SCAFFOLD);
      clearDepsOf(d, id, RUN, OPTS);
      startTask(d, id, RUN, { ...OPTS, dispatchToken: TOK_A }, null, at(0));
      setStatus(d, id, "done");
      setNonce(d, id, "a-value-i-made-up");
      const set = syncTaskDir(d, RUN, { ...OPTS, now: at(12) });
      check("signature: a value the agent MINTED ITSELF fails — a self-chosen value is distinct on every file one agent closes, which is exactly why it can never show one agent closing several",
        () => set.dispatch.signature.some((s) => s.task.id === id && s.got === "a-value-i-made-up" && !s.owner),
        () => set.dispatch.signature);
    }

    // ---- the review signed by the builder of the very work it judges ----
    {
      const d = gateDir();
      const all = syncTaskDir(d, RUN, OPTS).tasks;
      const review = all.find((t) => !t.writesTo && t.dependsOn.length && t.group !== "Reference cache");
      const builder = review && all.find((t) => t.id === review.dependsOn[review.dependsOn.length - 1]);
      check("review (anti-vacuity): the fixture really pairs a read-only review with a WRITER it names in `dependsOn` — otherwise the check below is asserted about a task that is its own builder",
        () => !!review && !!builder && !!builder.writesTo && review.id !== builder.id,
        () => ({ review: review?.id, builder: builder?.id }));
      if (review && builder) {
        clearDepsOf(d, builder.id, RUN, OPTS);
        startTask(d, builder.id, RUN, { ...OPTS, dispatchToken: TOK_BUILDER }, null, at(0));
        setStatus(d, builder.id, "done");
        setNonce(d, builder.id, TOK_BUILDER);
        syncTaskDir(d, RUN, { ...OPTS, now: at(10) });
        startTask(d, review.id, RUN, { ...OPTS, dispatchToken: TOK_REVIEW }, null, at(10));
        setStatus(d, review.id, "done");
        setNonce(d, review.id, TOK_BUILDER);     // the builder's own context closing its own review
        const set = syncTaskDir(d, RUN, { ...OPTS, now: at(20) });
        const found = set.dispatch.signature.find((s) => s.task.id === review.id);
        check("signature: a `Quality gates` task signed with the token of a task it DEPENDS ON fails and names that task — a verdict filed by the context that did the work is not a verdict, which is the whole reason the review is a separate task",
          () => !!found && found.owner === builder.id,
          () => set.dispatch.signature.map((s) => ({ id: s.task.id, owner: s.owner })));
        check("signature: the index says so in those words, naming the review as judged by its own builder",
          () => /review task signed by a builder of the very work it judges/.test(readIndex(d)),
          () => readIndex(d).split("## Attention")[1]?.slice(0, 600));
      }
    }

    // ---- the shapes `timings.json` may legitimately be in ----
    {
      const d = gateDir();
      const id = idOf2(d, (t) => t.artifact === ARTIFACT_SCAFFOLD);
      setStatus(d, id, "done");
      const write = (running) => fs.writeFileSync(path.join(d, TIMINGS_FILE),
        JSON.stringify({ version: 1, samples: [], running }, null, 2));
      check("shape: an open clock is read as a bare `{id: iso}` map, as `{id: {startedAt}}`, AND as a LIST — a shape the reader does not recognise yields no open clocks, which is indistinguishable from a run in which everything was dispatched",
        () => {
          write({ [id]: at(0) });
          const a = dispatchAudit(readTaskDir(d), d).openClock.length;
          write({ [id]: { startedAt: at(0), token: "t" } });
          const b = dispatchAudit(readTaskDir(d), d).openClock.length;
          write([{ id, startedAt: at(0), token: "t" }]);
          const c = dispatchAudit(readTaskDir(d), d).openClock.length;
          return a === 1 && b === 1 && c === 1;
        }, () => "see the three running shapes");
    }

    // ---- the two visible surfaces ----
    {
      const d = gateDir();
      const id = idOf2(d, (t) => t.artifact === ARTIFACT_SCAFFOLD);
      clearDepsOf(d, id, RUN, OPTS);
      startTask(d, id, RUN, OPTS, null, at(0));
      const set = syncTaskDir(d, RUN, { ...OPTS, now: at(7) });
      check("progress: the block carries `dispatched N of M` — it is pasted into the chat after every dispatch and is the only surface a watching user has while the run is happening",
        // Two: the dependency that was dispatched and closed to reach this task, and this task itself, which is
        // still running. A clock counts from the moment it opens, not from the moment it closes.
        () => /dispatched 2 of \d+/.test(renderProgress(set, d, at(7))),
        () => renderProgress(set, d, at(7)));
      check("index: the dispatch fact is a CELL in the main table, not a paragraph below it — a row nobody was dispatched for is read at a glance beside its status",
        () => {
          const idx = readIndex(d);
          return /\| Step \| Task \| Page \| Writes \| Status \| Dispatched \|/.test(idx)
            && /▶ started/.test(idx);
        }, () => readIndex(d).split("\n").slice(7, 11).join("\n"));
      check("index: a task that is still OPEN reads `—`, never `⚠ never` — it has not had its turn yet, and a warning on every waiting row is what makes the ONE row that matters stop standing out",
        () => !/⚠ never/.test(readIndex(d)) && /\| — \|/.test(readIndex(d)),
        () => readIndex(d).split("\n").slice(7, 12).join("\n"));
      check("index: `⚠ never` appears once the task is CLOSED with no dispatch — the warning marks work that was finished with nobody sent to do it, which is the whole point of the column",
        () => {
          const dN = gateDir();
          const idN = idOf2(dN, (t) => t.artifact === ARTIFACT_SCAFFOLD);
          setStatus(dN, idN, "done");
          syncTaskDir(dN, RUN, { ...OPTS, now: at(12) });
          const idx = readIndex(dN);
          return /⚠ never/.test(idx) && idx.split("\n").filter((l) => /⚠ never/.test(l)).length === 1;
        }, () => "see the Dispatched column after one task closes undispatched");
      check("index: the Dispatched cell carries NO duration — the index is compared byte for byte, so two regenerations at different clock times must still be the same file",
        () => {
          const a = readIndex(d);
          syncTaskDir(d, RUN, { ...OPTS, now: at(99) });
          return a === readIndex(d) && !/\d min/.test(a);
        }, () => readIndex(d).slice(0, 400));
    }

    // ---- the recorded-run shapes, end to end through the CLI ----
    {
      // Defined locally: the shared `cliTasks` below is declared after this block.
      const cli = cliApproved;
      // The folder is cut BY THE CLI, which slices with the real default budget — a folder cut in-process with the
      // test's own budget carries different ids, and every closure written into it would read as stale instead.
      // "services": closures with no clock. Exit 2, every file named.
      const dS = path.join(tmp("gate-cli-s"), "build-tasks");
      cli(["--tasks", dS], MANIFEST);
      const closed = readTaskDir(dS).slice(0, 2);
      for (const t of closed) setStatus(dS, t.id, "done");
      const runS = cli(["--tasks", dS], MANIFEST);
      check("recorded shape (services): the CLI exits 2 and NAMES every closed task that no sub-agent was dispatched for, each with the `--start` that re-opens it — never a generic 'process violation'",
        () => runS.status === 2 && /DISPATCH GATE/.test(runS.stderr || "")
          && closed.every((t) => (runS.stderr || "").includes(t.file))
          && closed.every((t) => (runS.stderr || "").includes(`--start ${t.id}`)),
        () => ({ status: runS.status, stderr: (runS.stderr || "").slice(0, 700) }));
      check("recorded shape (services): the folder and the index WERE written — what failed is the run, not the slice, and a caller that reads exit 2 as 'nothing was written' would re-cut a folder that is already correct",
        () => fs.existsSync(path.join(dS, TASK_INDEX_FILE))
          && /what failed is the run, not the slice/.test(runS.stderr || ""),
        () => (runS.stderr || "").slice(0, 400));

      // Dispatch every task in DEPENDENCY ORDER, the way the orchestrator must: `--start` refuses a task whose
      // `dependsOn` is still open, so picking files in directory order does not work.
      const dispatchAll = (dir) => {
        for (let i = 0; i < 20; i++) {
          const tasks = readTaskDir(dir);
          const next = tasks.find((t) => t.status === "todo" && t.dependsOn.every((d) => {
            const dep = tasks.find((x) => x.id === d);
            return !dep || dep.status === "done" || dep.status === "not-applicable";
          }));
          if (!next) return;
          const started = cli(["--tasks", dir, "--start", next.id], MANIFEST);
          const tok = /DISPATCH TOKEN for `[^`]+`: (\S+)/.exec(started.stdout || "")?.[1];
          setStatus(dir, next.id, "done");
          setNonce(dir, next.id, tok || "");
          cli(["--tasks", dir], MANIFEST);
        }
      };
      // "applicants": the same plan with every closure dispatched AND signed. Unchanged: exit 0.
      const dA = path.join(tmp("gate-cli-a"), "build-tasks");
      cli(["--tasks", dA], MANIFEST);
      dispatchAll(dA);
      const runA = cli(["--tasks", dA], MANIFEST);
      check("recorded shape (applicants): the SAME plan with every closure dispatched exits 0 and raises nothing — the gate has to tell the two runs apart, which is the whole point, and a gate that failed both would just be noise",
        () => runA.status === 0 && !/DISPATCH GATE/.test(runA.stderr || ""),
        () => ({ status: runA.status, stderr: (runA.stderr || "").slice(0, 400) }));

      // THE HEADLINE CASE: a run whose PLAN and BUILD are both fine and which still must not pass. The plan is
      // gate-clean and this mode computes no build verdict at all, so exit 2 here is attributable to the dispatch
      // gate ALONE — nothing else in the exit-code decision can produce it.
      check("attribution: the services folder's exit 2 comes from the DISPATCH gate and nothing else — no plan-level banner and no build verdict is present, so a run that is otherwise entirely clean still does not pass",
        () => runS.status === 2 && /DISPATCH GATE/.test(runS.stderr || "")
          && !/GATE BLOCKED|STRUCTURE INCOMPLETE|COVERAGE INCOMPLETE|VERIFY INCOMPLETE/.test(runS.stderr || ""),
        () => (runS.stderr || "").slice(0, 500));
      check("attribution: the message says this is neither a plan gap nor a short build — the three exit-2 verdicts have different remedies, and re-planning or rebuilding buys nothing here",
        () => /NOT a plan gap and NOT a short build/.test(runS.stderr || ""),
        () => (runS.stderr || "").slice(0, 500));

      // The verify leg carries its own assignment of the verdict, so it needs its own assertion: removing it
      // would leave the `--tasks` checks above green while the FINAL gate went quiet.
      const builtEmpty = path.join(path.dirname(dS), "built.json");
      fs.writeFileSync(builtEmpty, JSON.stringify({ pages: { main: false } }));
      const runV = cli(["--verify", "--built", builtEmpty, "--tasks", dS], MANIFEST);
      check("verify leg: `--verify --tasks` runs the dispatch gate over the folder too, so the run's FINAL gate cannot pass a folder whose work nobody was dispatched for",
        () => runV.status === 2 && /DISPATCH GATE/.test(runV.stderr || ""),
        () => ({ status: runV.status, stderr: (runV.stderr || "").slice(0, 400) }));
      check("verify leg: NO repair task is written while that gate fails — a repair round would schedule more sub-agents on top of work nobody was dispatched for, and its rows cannot be trusted to describe what was built",
        () => /NO REPAIR TASKS WRITTEN/.test(runV.stdout || "")
          && !fs.readdirSync(dS).some((f) => /repair/i.test(f)),
        () => fs.readdirSync(dS).join(" · "));
      check("verify leg: the failing files are listed on ONE stream — stdout carries the verify table the caller presents verbatim, so the same list on both streams is that report read twice",
        () => {
          const onOut = ((runV.stdout || "").match(/ · task-/g) || []).length;
          const onErr = ((runV.stderr || "").match(/ · task-/g) || []).length;
          return onOut === 0 && onErr > 0;
        },
        () => ({ stdout: ((runV.stdout || "").match(/ · task-/g) || []).length,
                 stderr: ((runV.stderr || "").match(/ · task-/g) || []).length }));
      check("verify leg: a plain `--verify` with no folder SAYS the dispatch gate did not run, on stderr — the caller presents stdout verbatim as the report, so a note about what was not checked must not land inside that table",
        () => {
          const runP = cli(["--verify", "--built", builtEmpty], MANIFEST);
          return /the dispatch\s+gate did not run/.test(runP.stderr || "")
            && !/dispatch/i.test(runP.stdout || "");
        }, () => cli(["--verify", "--built", builtEmpty], MANIFEST).stdout?.slice(-300));

      // A repair round re-derives the index, so it has to carry the dispatch fact forward like every other run.
      check("repair round: the Dispatched column SURVIVES a `--verify --tasks` regeneration — the index it rewrites is the same derived file, and a repair round that blanked the column would erase what the build rounds recorded",
        () => {
          const dR = path.join(tmp("gate-repair"), "build-tasks");
          cli(["--tasks", dR], MANIFEST);
          dispatchAll(dR);
          const b = path.join(path.dirname(dR), "b.json");
          fs.writeFileSync(b, JSON.stringify({ pages: { main: false } }));
          cli(["--verify", "--built", b, "--tasks", dR], MANIFEST);
          const idx = fs.readFileSync(path.join(dR, TASK_INDEX_FILE), "utf8");
          return /\| Dispatched \|/.test(idx) && /✔ yes/.test(idx);
        }, () => "see index.md after a repair round");
    }
  }

  // 4 — the forecast is a RANGE, and it comes from this run once this run has data.
  check("forecast: with no samples it is the engine's calibrated rate ±50% — a single number would claim a precision the measured spread (0.49-1.00 min per weight unit) does not have",
    () => {
      const f = forecastMinutes(40, []);
      return f.n === 0 && f.low === Math.round(40 * TASK_BUDGET.minutesPerWeight * 0.5)
        && f.high === Math.round(40 * TASK_BUDGET.minutesPerWeight * 1.5) && f.low < f.high;
    }, () => forecastMinutes(40, []));
  check("forecast: from four samples on it uses THIS run's observed quartiles instead of the constant — the constant is one run's median and the folder in front of it is not",
    () => {
      const slow = [1, 2, 3, 4].map((i) => ({ weight: 10, minutes: 100 + i }));
      const f = forecastMinutes(10, slow);
      return f.n === 4 && f.low >= 100 && f.high >= f.low && f.low > forecastMinutes(10, []).high;
    }, () => forecastMinutes(10, [1, 2, 3, 4].map((i) => ({ weight: 10, minutes: 100 + i }))));
  check("forecast: a weightless task gets no forecast at all rather than a zero — nothing is not the same claim as instant",
    () => forecastMinutes(0, []) === null && forecastMinutes(undefined, []) === null,
    () => [forecastMinutes(0, []), forecastMinutes(undefined, [])]);

  // 5 — the progress block, and the index's freedom from the clock.
  {
    // The reference cache is the run's FIRST task and waits on nothing, so this exercises a folder in which
    // no task has closed yet — which is what the cold-start basis below is about.
    const d = fresh();
    const id = idOf(d, (t) => t.artifact === ARTIFACT_REFS);
    startTask(d, id, RUN, OPTS, null, at(0));
    const set = syncTaskDir(d, RUN, { ...OPTS, now: at(7) });
    const text = renderProgress(set, d, at(7));
    check("progress: the block names the running task, how long it has been running and what it is expected to take, plus the counts and the remaining estimate — one paste, rendered by the engine so the chat and the folder cannot drift apart",
      () => /RUNNING/.test(text) && /running 7 min/.test(text) && /expected \d+-\d+ min/.test(text)
        && /done 0 · running 1 · todo/.test(text) && /min left/.test(text) && /dispatched 1 of/.test(text),
      () => text);
    check("progress: it says WHICH basis the estimate rests on — this run's own closed tasks, or the calibrated rate when none has closed yet",
      () => /no task of this run has closed yet/.test(text), () => text);
    check("index.md carries NO clock — it is a DERIVED file the goldens compare byte for byte, so a timestamp in it would make every regeneration a different file; the times live in the task files and the progress block",
      () => {
        const a = readIndex(d);
        const b = (syncTaskDir(d, RUN, { ...OPTS, now: at(99) }), readIndex(d));
        return a === b && !/\d{4}-\d{2}-\d{2}T/.test(a) && / min/.test(text);
      }, () => readIndex(d).slice(0, 400));
  }
}

console.log("\n===== migrate.mjs --tasks <dir> (CLI) =====");
const cliTasks = cliApproved;
// The CLI has no `run: 0` to hand it, so it slices this small fixture with the REAL default budget — which
// collapses it. Everything the CLI block asserts about counts and file names has to be read off that set.
const CLI_SET = buildTaskSet(RUN, checklistOpts(MANIFEST));
{
  const base = tmp("cli");
  const dir = path.join(base, "build-tasks");   // deliberately NOT pre-created: the mode must create it
  const run = cliTasks(["--tasks", dir], MANIFEST);
  // The note does not tell the caller to pick the next task off the index's `Step` column. That
  // instruction and the `--next` mode are two answers to one question printed on one stream, and the index is a
  // DERIVED report whose shape has already moved under a caller parsing it.
  check("migrate.mjs --tasks: a gate-clean plan exits 0, creates the directory, writes one file per task plus the index, and prints a note naming the count, the index to present and the mode that answers WHICH task to start",
    () => run.status === 0 && fs.existsSync(path.join(dir, TASK_INDEX_FILE))
      && new RegExp(String.raw`wrote ${CLI_SET.tasks.length} build task\(s\) \+ ${TASK_INDEX_FILE}`).test(run.stdout || "")
      && /Do NOT pick the next task off that index/.test(run.stdout || "")
      && /--next/.test(run.stdout || "")
      && !/in the `Step` order that index lists/.test(run.stdout || ""),
    () => ({ status: run.status, stdout: run.stdout, stderr: run.stderr, ls: fs.existsSync(dir) ? fs.readdirSync(dir) : null }));
  check("migrate.mjs --tasks: with nothing recorded yet the note says 0 done and prints NO ⚠ line — a clean slice must not ask for a human eye it does not need",
    () => new RegExp(String.raw`— 0 done, ${CLI_SET.tasks.length} not\.`).test(run.stdout || "") && !/need a human eye/.test(run.stdout || ""),
    () => run.stdout);
  // An unrecognised status recorded by hand: the ⚠ stdout line is the other half of "reported, never coerced".
  const victim = path.join(dir, CLI_SET.tasks.find((t) => t.writesTo).file);
  fs.writeFileSync(victim, fs.readFileSync(victim, "utf8").replace("status: todo", "status: kinda-done"));
  const rerun = cliTasks(["--tasks", dir], MANIFEST);
  check("migrate.mjs --tasks: an unrecognised recorded status is reported on STDOUT as an item needing a human eye, is on the index's Attention section, and is still in the task's own file verbatim — never rewritten to `todo`",
    () => /⚠ 1 task\(s\) need a human eye/.test(rerun.stdout || "")
      && /unrecognised status `kinda-done`/.test(readIndex(dir))
      && /status: kinda-done/.test(fs.readFileSync(victim, "utf8")),
    () => ({ stdout: rerun.stdout, file: fs.readFileSync(victim, "utf8").slice(0, 200) }));
  fs.rmSync(base, { recursive: true, force: true });
}
{
  const base = tmp("both");
  const dir = path.join(base, "build-tasks");
  const out = path.join(base, "artifact.md");
  const run = cliTasks(["--tasks", dir, "--out", out], MANIFEST);
  check("migrate.mjs --tasks: combining it with `--out` is exit 1 with an actionable message — the mode writes the folder itself, so `--out` names no artifact here and silently ignoring it would leave the caller waiting on a file that is never written",
    run.status === 1 && /--tasks/.test(run.stderr || "") && /--out/.test(run.stderr || "") && (run.stdout || "").trim() === "",
    () => ({ status: run.status, stdout: run.stdout, stderr: run.stderr }));
  check("migrate.mjs --tasks + --out: the refusal happens before anything is written — neither the folder nor the `--out` file exists afterwards",
    !fs.existsSync(dir) && !fs.existsSync(out), () => fs.readdirSync(base));
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // A PLAN-level gap. `gate` / `structure` / `coverage` describe the PLAN and no build round closes one, so slicing
  // this into tasks would hand sub-agents write access to a stand against deliverables the plan cannot state.
  const skeletal = { ...MANIFEST, seed: [{ pkg: "BaseModulePageV2", body: 'define("BaseModulePageV2",[],function(){return{diff:[{operation:"insert",name:"ProfileContainer",values:{itemType:15}},{operation:"insert",name:"Tabs",values:{itemType:15}}],methods:{init:function(){return 1;}}};});' }] };
  const gapRun = runMigration(skeletal);
  check("plan gap fixture (anti-vacuity): the skeletal-seed manifest really does carry a PLAN-level gap, so the refusal below is the behaviour under test and not an accident of a clean plan",
    planGaps(gapRun).length > 0, () => planGaps(gapRun));
  const base = tmp("gap");
  const dir = path.join(base, "build-tasks");
  const run = cliUnapproved(["--tasks", dir], skeletal);
  check("migrate.mjs --tasks: a plan-level gap writes NOTHING and exits 2 — the directory is never created, so a sub-agent cannot be dispatched with write access to a stand against a plan that is not buildable-out-of",
    run.status === 2 && !fs.existsSync(dir) && fs.readdirSync(base).length === 0,
    () => ({ status: run.status, exists: fs.existsSync(dir), ls: fs.readdirSync(base), stdout: run.stdout }));
  check("migrate.mjs --tasks: the refusal names every gap and says what to do instead — fix the manifest / the stand, re-run `--plan`, re-approve if the plan changed, and slice tasks only then",
    () => /⛔ NOTHING WRITTEN — no task folder for a plan with gaps/.test(run.stdout || "")
      && planGaps(gapRun).every((g) => (run.stdout || "").includes(g))
      && /re-run `--plan`/.test(run.stdout || ""),
    () => run.stdout);
  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n===== migrate.mjs --tasks / --start (CLI): the plan approval gate =====");
{
  // No build task is written for a plan nobody approved at the version this manifest renders. The approval is read
  // off decisions.md in the migration folder by the rule `--handoff` applies (`planApprovalLine`).
  const V = RUN.planVersion;
  const snapOf = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true }).sort()
    .filter((f) => fs.statSync(path.join(d, f)).isFile()).map((f) => [f, fs.readFileSync(path.join(d, f), "utf8")]) : null);
  const NOT_APPROVED = /⛔ NOTHING WRITTEN — no task folder for a plan that is not approved/;

  // T1 — no decisions.md at all.
  {
    const base = tmp("approval-none");
    const dir = path.join(base, "build-tasks");
    const run = cliUnapproved(["--tasks", dir], MANIFEST);
    check("approval gate T1 (R1): `--tasks` with no decisions.md exits 2, creates no task folder and writes nothing into the migration folder",
      () => run.status === 2 && NOT_APPROVED.test(run.stdout || "") && !fs.existsSync(dir) && fs.readdirSync(base).length === 0,
      () => ({ status: run.status, ls: fs.readdirSync(base), stdout: run.stdout }));
    check("approval gate T1 (R1): the refusal names the plan version it expected an approval of, and the fields an approval holds",
      () => (run.stdout || "").includes(`\`${V}\``) && /Approved by:/.test(run.stdout || "") && /7\.1 step 1/.test(run.stdout || ""),
      () => run.stdout);
    check("approval gate T1 (R1): the refusal is not mistaken for a plan gap — it names no gap and no other banner",
      () => !/plan with gaps/.test(run.stdout || "") && !/GATE BLOCKED|STRUCTURE INCOMPLETE|COVERAGE INCOMPLETE/.test(run.stderr || ""),
      () => ({ stdout: run.stdout, stderr: run.stderr }));
    // A frozen split is a write too: refused before it is copied in.
    const splitPath = path.join(base, "split.json");
    fs.writeFileSync(splitPath, JSON.stringify({ planVersion: V, items: FULL_SPLIT.items }, null, 2));
    const split = cliUnapproved(["--tasks", dir, "--split", splitPath], MANIFEST);
    check("approval gate T1 (R1): `--tasks --split` with no approval exits 2 and freezes no split — the folder does not exist afterwards",
      () => split.status === 2 && NOT_APPROVED.test(split.stdout || "") && !fs.existsSync(dir),
      () => ({ status: split.status, stdout: split.stdout }));
    fs.rmSync(base, { recursive: true, force: true });
  }

  // T2 — an approval of a different (stale) version.
  {
    const base = tmp("approval-stale");
    const dir = path.join(base, "build-tasks");
    fs.writeFileSync(path.join(base, "decisions.md"), "# Decisions And Approvals\n\n"
      + "## Plan approved\n- Approved by: user\n- Plan version: `plan-000000000000`\n\n"
      + "## Plan re-approved\n- Approved by: user\n- Plan version: `plan-111111111111`\n");
    const run = cliUnapproved(["--tasks", dir], MANIFEST);
    check("approval gate T2 (R2): `--tasks` over an approval of a different plan version exits 2 and writes no task folder",
      () => run.status === 2 && NOT_APPROVED.test(run.stdout || "") && !fs.existsSync(dir),
      () => ({ status: run.status, stdout: run.stdout }));
    check("approval gate T2 (R2): the refusal names every version decisions.md approves AND the version this manifest renders, so the operator sees the plan changed after it was approved",
      () => (run.stdout || "").includes("`plan-000000000000`") && (run.stdout || "").includes("`plan-111111111111`")
        && (run.stdout || "").includes(`\`${V}\``) && /plan changed after it was approved/.test(run.stdout || ""),
      () => run.stdout);
    fs.rmSync(base, { recursive: true, force: true });
  }

  // T3 — the version is named but nobody approved it.
  {
    const base = tmp("approval-unsigned");
    const dir = path.join(base, "build-tasks");
    fs.writeFileSync(path.join(base, "decisions.md"),
      `# Decisions And Approvals\n\n## Scope change\n- Decision: drop a page\n- Approved by:\n- Plan version: \`${V}\`\n`);
    const run = cliUnapproved(["--tasks", dir], MANIFEST);
    check("approval gate T3 (R4): an entry holding the plan version with an EMPTY `Approved by:` is no approval — exit 2, no task folder, and it is not reported as an approval of any version",
      () => run.status === 2 && NOT_APPROVED.test(run.stdout || "") && !fs.existsSync(dir)
        && /records no approval of plan version/.test(run.stdout || ""),
      () => ({ status: run.status, stdout: run.stdout }));
    fs.rmSync(base, { recursive: true, force: true });
  }

  // T4 — a matching approval: the mode runs and prints as it does on any approved folder.
  {
    const base = tmp("approval-ok");
    const dir = path.join(base, "build-tasks");
    fs.writeFileSync(path.join(base, "decisions.md"),
      `# Decisions And Approvals\n\n## Plan approved\n- **Approved by:** user\n- **Plan version:** \`${V}\`\n`);
    const run = cliUnapproved(["--tasks", dir], MANIFEST);
    check("approval gate T4 (R3): with an approval of THIS plan version `--tasks` exits 0, writes every task file plus the index and prints the slice note — no approval wording",
      () => run.status === 0 && CLI_SET.tasks.every((t) => fs.existsSync(path.join(dir, t.file)))
        && fs.existsSync(path.join(dir, TASK_INDEX_FILE))
        && new RegExp(String.raw`wrote ${CLI_SET.tasks.length} build task\(s\)`).test(run.stdout || "")
        && !/not approved/.test((run.stdout || "") + (run.stderr || "")),
      () => ({ status: run.status, stdout: (run.stdout || "").slice(0, 600), stderr: run.stderr }));

    // `--start` over that same folder once the approval is gone: no clock, no status change, nothing written.
    const id = CLI_SET.tasks.find((t) => !t.dependsOn?.length)?.id;
    const copy = path.join(tmp("approval-start"), "mig");
    fs.cpSync(base, copy, { recursive: true });
    const cdir = path.join(copy, "build-tasks");
    fs.writeFileSync(path.join(copy, "decisions.md"), "# Decisions And Approvals\n");
    const before = snapOf(copy);
    const start = cliUnapproved(["--tasks", cdir, "--start", id], MANIFEST);
    check("approval gate T1 (R1): `--tasks --start <id>` with no approval exits 2, opens no clock, issues no dispatch token and leaves the folder byte-identical",
      () => !!id && start.status === 2 && NOT_APPROVED.test(start.stdout || "") && !/DISPATCH TOKEN/.test(start.stdout || "")
        && JSON.stringify(snapOf(copy)) === JSON.stringify(before),
      () => ({ id, status: start.status, stdout: start.stdout }));
    fs.writeFileSync(path.join(copy, "decisions.md"), `## Plan approved\n- Approved by: user\n- Plan version: ${V}\n`);
    recordBrowserAnswer(cdir);
    const started = cliUnapproved(["--tasks", cdir, "--start", id], MANIFEST);
    check("approval gate T4 (R3, anti-vacuity): the same `--start` with the approval restored starts the task — the refusal above is the gate, not a task that could not start",
      () => started.status === 0 && /DISPATCH TOKEN/.test(started.stdout || ""),
      () => ({ status: started.status, stdout: (started.stdout || "").slice(0, 600) }));
    fs.rmSync(path.dirname(copy), { recursive: true, force: true });
    fs.rmSync(base, { recursive: true, force: true });
  }
}
{
  // `approvedPlanVersions` reads decisions.md by the same rule as `planApprovalLine`: every version it lists is one
  // that call accepts, and an entry with no (or an empty) `Approved by:` lists nothing.
  const A = "plan-aaaaaaaaaaaa", B = "plan-bbbbbbbbbbbb", C = "plan-cccccccccccc";
  const text = "# Decisions And Approvals\n\n"
    + `## Plan approved\n- Approved by: user\n- Plan version: \`${A}\`\n\n`
    + `## Scope change\n- Decision: drop a page\n- Plan version: \`${C}\`\n\n`
    + `## Unsigned\n- Approved by:\n- Plan version: ${C}\n\n`
    + `## Plan re-approved\n- **Approved by:** user\n- **Plan version:** \`${B}\`\n\n`
    + `## Plan approved again\n- Approved by: user\n- Plan version: ${A}\n`;
  check("approvedPlanVersions: lists each approved version once, in file order, and skips an entry nobody approved",
    () => JSON.stringify(approvedPlanVersions(text)) === JSON.stringify([A, B]),
    () => approvedPlanVersions(text));
  check("approvedPlanVersions: agrees with planApprovalLine on every version — listed ones are accepted, the unapproved one is not",
    () => [A, B].every((v) => planApprovalLine(text, v) !== null) && planApprovalLine(text, C) === null,
    () => [A, B, C].map((v) => [v, planApprovalLine(text, v)]));
  check("approvedPlanVersions: an empty or missing decisions.md approves nothing, and an `Approved by:` with an empty `Plan version:` names no version",
    () => approvedPlanVersions("").length === 0 && approvedPlanVersions(undefined).length === 0
      && approvedPlanVersions("## Plan approved\n- Approved by: user\n- Plan version:\n").length === 0,
    () => approvedPlanVersions("## Plan approved\n- Approved by: user\n- Plan version:\n"));
}

console.log("\n===== migrate.mjs --tasks --split (CLI): validated once, then frozen =====");
{
  const base = tmp("cli-split");
  const dir = path.join(base, "build-tasks");
  const splitPath = path.join(base, "split.json");
  fs.writeFileSync(splitPath, JSON.stringify({ planVersion: RUN.planVersion, items: FULL_SPLIT.items }, null, 2));
  const run = cliTasks(["--tasks", dir, "--split", splitPath], MANIFEST);
  check("migrate.mjs --split: a resolving split cuts the folder and SAYS which cut it used — a caller must be able to tell a hand-decided folder from one the budget slicer produced",
    () => run.status === 0 && /Cut by a frozen split of \d+ item\(s\)/.test(run.stdout || "")
      && fs.existsSync(path.join(dir, TASK_INDEX_FILE)),
    () => ({ status: run.status, stdout: run.stdout, stderr: run.stderr }));
  check("migrate.mjs --split: the file is COPIED INTO the folder — that copy is what makes every later run a reconciliation instead of a second opinion, and it must not depend on the caller still having the original path",
    () => fs.existsSync(path.join(dir, SPLIT_FILE))
      && JSON.parse(fs.readFileSync(path.join(dir, SPLIT_FILE), "utf8")).items.length === FULL_SPLIT.items.length,
    () => fs.readdirSync(dir));
check("migrate.mjs --split: a re-slice with NO `--split` reads the frozen copy and produces the same tasks — the cut does not get re-decided, so a recorded `done` cannot move to a task that does not exist",
    () => {
      const ids = () => fs.readdirSync(dir).filter((f) => f.startsWith("task-")).sort().join(",");
      const before = ids();
      const again = cliTasks(["--tasks", dir], MANIFEST);
      return again.status === 0 && /Cut by a frozen split/.test(again.stdout || "") && ids() === before;
    }, () => fs.readdirSync(dir));
  fs.rmSync(base, { recursive: true, force: true });
}
{
  const base = tmp("cli-split-bad");
  const dir = path.join(base, "build-tasks");
  const splitPath = path.join(base, "split.json");
  // One item short of the plan: a row nobody is scheduled to build.
  const short = FULL_SPLIT.items.map((i) => i.pageKey === "main" ? { ...i, rows: i.rows.slice(1) } : i);
  fs.writeFileSync(splitPath, JSON.stringify({ planVersion: RUN.planVersion, items: short }, null, 2));
  const run = cliTasks(["--tasks", dir, "--split", splitPath], MANIFEST);
  check("migrate.mjs --split: a row claimed by NOBODY writes NOTHING at all — a folder that schedules every row but one still leaves that row unbuilt, and nothing downstream measures a row no task holds",
    () => /NOTHING WRITTEN/.test(run.stdout || "") && /is in NO item/.test(run.stdout || "")
      && /will not pick an owner/.test(run.stdout || "")
      && !fs.existsSync(path.join(dir, TASK_INDEX_FILE)),
    () => ({ status: run.status, stdout: run.stdout, exists: fs.existsSync(dir) ? fs.readdirSync(dir) : null }));
  check("migrate.mjs --split: that refusal names the file the operator PASSED, not a frozen one — nothing is frozen on a first cut and the folder does not exist yet, so `the frozen split in <dir>` would send them to edit a file that is not there",
    () => /the split passed with --split does not cover this plan/.test(run.stdout || "")
      && !/frozen split/.test(run.stdout || "")
      && /drop --split to fall back/.test(run.stdout || "")
      && !/Expected shape/.test(run.stdout || ""),   // it parsed and resolved; its coverage is short, not its shape
    () => run.stdout);
  // A row claimed twice: refused, and NOTHING is written.
  const base2 = tmp("cli-split-dup");
  const dir2 = path.join(base2, "build-tasks");
  const dupPath = path.join(base2, "split.json");
  const mainRows = FULL_SPLIT.items.find((i) => i.pageKey === "main").rows;
  fs.writeFileSync(dupPath, JSON.stringify({ planVersion: RUN.planVersion,
    items: [...FULL_SPLIT.items, { id: "double-claim", title: "d", pageKey: "main", writesTo: "main", rows: [mainRows[0]] }] }, null, 2));
  const bad = cliTasks(["--tasks", dir2, "--split", dupPath], MANIFEST);
  check("migrate.mjs --split: a row claimed TWICE writes NOTHING at all — a folder built from half a split schedules part of a plan and drops the rest, which is the exact failure the coverage check exists to prevent",
    () => /NOTHING WRITTEN/.test(bad.stdout || "") && /is claimed 2 times/.test(bad.stdout || "")
      && !fs.existsSync(path.join(dir2, TASK_INDEX_FILE)),
    () => ({ stdout: bad.stdout, exists: fs.existsSync(dir2) ? fs.readdirSync(dir2) : null }));
  check("migrate.mjs --split: that refusal's remedy NAMES the file to fix — its cause line is the generic 'does not resolve', which mentions no file, so a bare `that file` would refer to nothing the reader has been shown",
    () => /Fix the file you passed with --split and re-run/.test(bad.stdout || "")
      && !/Fix that file/.test(bad.stdout || ""),
    () => bad.stdout);
  // A folder cut against one plan, met by a plan that GAINED rows. The split still PARSES and its coverage falls
  // short, and the refusal has to say which, because the two are cleared by different edits.
  const baseD = tmp("cli-split-drift");
  const dirD = path.join(baseD, "build-tasks");
  const splitD = path.join(baseD, "split.json");
  fs.writeFileSync(splitD, JSON.stringify(FULL_SPLIT, null, 2));
  cliTasks(["--tasks", dirD, "--split", splitD], MANIFEST);        // built against plan A
  const drift = cliTasks(["--tasks", dirD], MANIFEST5);            // plan B gained handler rows
  const driftRoute = cliTasks(["--tasks", dirD, "--route"], MANIFEST5);
  const builtD = path.join(baseD, "built.json");
  fs.writeFileSync(builtD, JSON.stringify({ pages: { main: false } }));
  const driftVerify = cliTasks(["--verify", "--built", builtD, "--tasks", dirD], MANIFEST5);
  check("migrate.mjs: a frozen split met by a plan that GAINED rows names THAT as the cause and offers both remedies — 'could not be read' would send the operator to fix a file whose syntax is fine",
    () => /NOTHING WRITTEN/.test(drift.stdout || "") && /no longer covers this plan/.test(drift.stdout || "")
      && !/could not be read/.test(drift.stdout || "")
      && /Place the named rows/.test(drift.stdout || "")
      && /delete `?split\.json`? to fall back/.test(drift.stdout || ""),
    () => drift.stdout);
  check("--route names the SAME cause and remedy for that folder — a repair round reads the cut the build leg reads, so one state cannot be a coverage shortfall on one command and an unreadable file on the other",
    () => /NO REPAIR TASKS WRITTEN/.test(driftRoute.stdout || "")
      && /no longer covers this plan/.test(driftRoute.stdout || "")
      && !/could not be read/.test(driftRoute.stdout || "")
      && /Place the named rows/.test(driftRoute.stdout || ""),
    () => driftRoute.stdout);
  check("--verify's repair leg answers that folder the same way — the two legs share one cause writer, so a reader cannot be told the file is unreadable on one and short on coverage on the other",
    () => {
      const out = (driftVerify.stdout || "") + (driftVerify.stderr || "");
      return /yielded no tasks/.test(out) && /is in NO item/.test(out) && !/could not be read/.test(out);
    },
    () => ({ banner: ((driftVerify.stdout || "") + (driftVerify.stderr || ""))
      .split(/\r?\n/).filter((l) => /REPAIR|covers|could not be read/.test(l)).join(" | ").slice(0, 700) }));
  fs.rmSync(baseD, { recursive: true, force: true });
  // A split cut against a DIFFERENT plan version.
  const base3 = tmp("cli-split-ver");
  const dir3 = path.join(base3, "build-tasks");
  const verPath = path.join(base3, "split.json");
  fs.writeFileSync(verPath, JSON.stringify({ planVersion: "plan-deadbeef0000", items: FULL_SPLIT.items }, null, 2));
  const ver = cliTasks(["--tasks", dir3, "--split", verPath], MANIFEST);
  check("migrate.mjs --split: a split cut against ANOTHER plan version is refused by name — the seams were decided against different deliverables, and honouring them would schedule a cut nobody made for this plan",
    () => ver.status === 1 && /was cut against plan/.test(ver.stderr || "") && !fs.existsSync(dir3),
    () => ({ status: ver.status, stderr: ver.stderr }));
  check("migrate.mjs --split: `--split` without `--tasks` is refused — it names where a folder's seams are, and there is no folder to cut",
    () => {
      const r = cliTasks(["--split", verPath, "--plan"], MANIFEST);
      return r.status === 1 && /only means something with/.test(r.stderr || "");
    }, () => cliTasks(["--split", verPath, "--plan"], MANIFEST).stderr);
  fs.rmSync(base, { recursive: true, force: true });
  fs.rmSync(base2, { recursive: true, force: true });
  fs.rmSync(base3, { recursive: true, force: true });
}

console.log("\n===== a ⛔ refusal EXITS non-zero, whichever mode printed it (CLI) =====");
// The exit code is what an orchestrator reads to tell an approvable folder from one the engine declined to touch:
// the ⛔ banner is prose a machine does not parse. A refusal writes nothing and names no task, so exiting like an
// answer would have the run schedule sub-agents against a folder that was never cut.
// Each refusal KIND gets its own pin, because they are indistinguishable to a caller and share the one banner.
for (const { kind, split, said } of [
  { kind: "a row claimed TWICE", split: DUP_SPLIT(), said: /is claimed 2 times/ },
  { kind: "a row the plan does not have", split: BOGUS_SPLIT(), said: /claims a row the plan does not have/ },
]) {
  const base = tmp("cli-refusal-kind");
  const dir = path.join(base, "build-tasks");
  const splitPath = path.join(base, "split.json");
  fs.writeFileSync(splitPath, JSON.stringify(split, null, 2));
  const run = cliTasks(["--tasks", dir, "--split", splitPath], MANIFEST);
  check(`migrate.mjs --tasks: a split refused for ${kind} exits 2 and writes nothing — the banner and the exit code are one verdict, not two`,
    () => run.status === 2 && /⛔ NOTHING WRITTEN/.test(run.stdout || "") && said.test(run.stdout || "")
      && !fs.existsSync(path.join(dir, TASK_INDEX_FILE)),
    () => ({ status: run.status, stdout: (run.stdout || "").slice(0, 400), exists: fs.existsSync(dir) ? fs.readdirSync(dir) : null }));
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // `--start` is the command the orchestrator runs before EVERY dispatch, so a refusal it exits 0 on is the most
  // expensive one to misread: the caller hands the named task to a sub-agent while no clock was opened for it and
  // the folder records nothing started.
  const base = tmp("cli-start-refusal");
  const dir = path.join(base, "build-tasks");
  const cut = cliTasks(["--tasks", dir], MANIFEST);
  check("start-refusal fixture (anti-vacuity): the folder is really cut and clean, so the refusals below are the id and the unreadable file rather than a missing folder",
    () => cut.status === 0 && fs.existsSync(path.join(dir, TASK_INDEX_FILE)),
    () => ({ status: cut.status, stdout: (cut.stdout || "").slice(0, 300) }));
  const ghost = cliTasks(["--tasks", dir, "--start", "no-such-task-id"], MANIFEST);
  check("migrate.mjs --start: an id the folder does not hold is refused with an exit of 2 — nothing was marked started, and a caller reading that as success dispatches a sub-agent onto a task with no clock",
    () => ghost.status === 2 && /⛔ no task `no-such-task-id`/.test(ghost.stdout || ""),
    () => ({ status: ghost.status, stdout: (ghost.stdout || "").slice(0, 300) }));
  // A file the engine cannot parse is left untouched rather than rewritten, so the id it holds can never be started.
  const victim = fs.readdirSync(dir).find((f) => f.startsWith("task-"));
  const startId = /^id:\s*(\S+)/m.exec(fs.readFileSync(path.join(dir, victim), "utf8"))?.[1];
  fs.writeFileSync(path.join(dir, victim), "---\nid: " + startId + "\nstatus: todo\n");
  const unread = cliTasks(["--tasks", dir, "--start", startId], MANIFEST);
  check("migrate.mjs --start: a task whose file cannot be read is refused with an exit of 2 — the engine will not rewrite that file, so the task it names cannot be started and the run must not continue as though it were",
    () => unread.status === 2 && /⛔/.test(unread.stdout || "") && /could not be read/.test(unread.stdout || ""),
    () => ({ status: unread.status, stdout: (unread.stdout || "").slice(0, 400) }));
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // ONE folder state, read by every mode that can refuse it. A code that differs per mode makes the same folder
  // approvable or not depending on which command happened to ask, which is the contradiction the parity closes.
  const base = tmp("cli-refusal-parity");
  const dir = path.join(base, "build-tasks");
  const splitPath = path.join(base, "split.json");
  fs.writeFileSync(splitPath, JSON.stringify(FULL_SPLIT, null, 2));
  const cut = cliTasks(["--tasks", dir, "--split", splitPath], MANIFEST);
  check("refusal parity (anti-vacuity): the folder is really CUT and clean first, so the three modes below refuse over a folder that exists rather than over a missing one",
    () => cut.status === 0 && fs.existsSync(path.join(dir, TASK_INDEX_FILE)) && fs.existsSync(path.join(dir, SPLIT_FILE)),
    () => ({ status: cut.status, stdout: (cut.stdout || "").slice(0, 300), stderr: (cut.stderr || "").slice(0, 300) }));
  // The frozen copy is what every later run reconciles against, so replacing it with a cut that does not resolve
  // puts the SAME refusal in front of each mode without any of them being handed a different input.
  fs.writeFileSync(path.join(dir, SPLIT_FILE), JSON.stringify(DUP_SPLIT(), null, 2));
  const MODES = [["--tasks", ["--tasks", dir]], ["--tasks --next", ["--tasks", dir, "--next"]],
    ["--tasks --route", ["--tasks", dir, "--route"]]];
  const runs = MODES.map(([label, args]) => [label, cliTasks(args, MANIFEST)]);
  for (const [label, r] of runs) {
    check(`migrate.mjs \`${label}\`: a folder whose frozen cut does not resolve against the plan is refused with an exit of 2 — every mode that prints the banner owes the caller the same verdict the banner states`,
      () => r.status === 2 && /⛔/.test((r.stdout || "") + (r.stderr || "")),
      () => ({ status: r.status, stdout: (r.stdout || "").slice(0, 400), stderr: (r.stderr || "").slice(0, 400) }));
  }
  check("migrate.mjs: every refusing mode answers 2 for one folder state — a caller must not have to remember which command it asked with to know whether the folder is approvable",
    () => runs.every(([, r]) => r.status === 2),
    () => runs.map(([label, r]) => `${label}: ${r.status}`).join(" | "));
  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n===== migrate.mjs --verify --tasks <dir> (CLI): the repair round =====");
{
  const base = tmp("cli-repair");
  const dir = path.join(base, "build-tasks");
  cliTasks(["--tasks", dir], MANIFEST);
  const planFiles = fs.readdirSync(dir).length;
  // An EMPTY built payload: every machine row is open, so the verify run has real rows to cut a round from.
  const builtFile = path.join(base, "built.json");
  // `false` = the page is genuinely absent, which is a valid payload entry and a hard MISSING on every row.
  fs.writeFileSync(builtFile, JSON.stringify({ pages: { main: false } }));
  const run = cliTasks(["--verify", "--built", builtFile, "--tasks", dir], MANIFEST);
  check("migrate.mjs --verify --tasks: the ONE legal pairing — `--verify` is still the mode and the folder is where its OPEN ROWS are written, so the migration result report is printed AND the repair round lands",
    () => run.status === 2 && (run.stdout || "").startsWith("# Migration result")
      && /wrote \d+ repair task\(s\) \(round 1\)/.test(run.stdout || "")
      && fs.readdirSync(dir).length > planFiles,
    () => ({ status: run.status, stdout: (run.stdout || "").slice(-800), ls: fs.readdirSync(dir) }));
  check("migrate.mjs --verify --tasks: the repair files are engine-authored REPAIR tasks, named by round and cause, and they declare the page artifact they write so the queue sequences them behind that page's build",
    () => {
      const repairs = fs.readdirSync(dir).filter((f) => f.startsWith("task-repair-round1-"));
      return repairs.length > 0 && repairs.every((f) => {
        const { meta } = parseTaskFile(fs.readFileSync(path.join(dir, f), "utf8"));
        return meta.kind === "repair" && meta.repairRound === "1" && meta.origin === "engine"
          && meta.cause && meta.writesTo.startsWith("page:");
      });
    }, () => fs.readdirSync(dir).filter((f) => f.startsWith("task-repair-")));
  const again = cliTasks(["--verify", "--built", builtFile, "--tasks", dir], MANIFEST);
  check("migrate.mjs --verify --tasks: re-verifying the same unchanged page opens NO second round and says why — a round is an attempt, and counting verify runs would burn the cap with nobody having run",
    () => /already have an OPEN repair task/.test(again.stdout || "")
      && !/round 2/.test(again.stdout || "")
      && fs.readdirSync(dir).filter((f) => f.startsWith("task-repair-round2-")).length === 0,
    () => (again.stdout || "").slice(-600));
  check("migrate.mjs --verify --tasks: a plain re-slice ADOPTS the repair files — never rewritten (their rows are one verify run's, not the plan's) and never reported stale (they never were in the plan)",
    () => {
      const one = fs.readdirSync(dir).find((f) => f.startsWith("task-repair-round1-"));
      const p1 = path.join(dir, one);
      fs.writeFileSync(p1, fs.readFileSync(p1, "utf8").replace("status: todo", "status: in-progress") + "\nfixed 3 so far\n");
      const before = fs.readFileSync(p1, "utf8");
      const res = cliTasks(["--tasks", dir], MANIFEST);
      // Its BODY is untouched; the `status:` line and the stamp that moves with it are the engine's.
      return sansStatusLines(fs.readFileSync(p1, "utf8")) === sansStatusLines(before)
        && !/no longer in the plan/.test(fs.readFileSync(path.join(dir, TASK_INDEX_FILE), "utf8"))
        && res.status === 0;
    }, () => fs.readFileSync(path.join(dir, TASK_INDEX_FILE), "utf8").slice(-900));
  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n===== migrate.mjs --verify --tasks <dir> (CLI): a DISPUTED row keeps the page open =====");
{
  const base = tmp("cli-disputed");
  const dir = path.join(base, "build-tasks");
  const builtFile = path.join(base, "built.json");
  fs.writeFileSync(builtFile, JSON.stringify({ pages: { main: false } }));
  const isRepair = (t) => t.file.startsWith("task-repair-");
  // Dispatched through `--start`, every row closed `built`, signed, and closed by a `--tasks` pass.
  const closeAllBuilt = (pick) => {
    for (let moved = true; moved;) {
      moved = false;
      for (const t of readTaskDir(dir).filter((x) => x.status === "todo" && pick(x))) {
        const tok = /DISPATCH TOKEN for `[^`]+`: (\S+)/.exec(cliTasks(["--tasks", dir, "--start", t.id], MANIFEST).stdout || "")?.[1];
        if (!tok) continue;
        const fp = path.join(dir, t.file);
        fs.writeFileSync(fp, allBuilt(fs.readFileSync(fp, "utf8")).replace(/^agentNonce:.*$/m, `agentNonce: ${tok}`));
        cliTasks(["--tasks", dir], MANIFEST);
        moved = true;
      }
    }
  };
  cliTasks(["--tasks", dir], MANIFEST);
  closeAllBuilt((t) => !isRepair(t));
  const first = cliTasks(["--verify", "--built", builtFile, "--tasks", dir], MANIFEST);
  closeAllBuilt(isRepair);
  const round1 = readTaskDir(dir).filter(isRepair);
  const labels = round1.flatMap((t) => t.rows.map((r) => r.label));
  const again = cliTasks(["--verify", "--built", builtFile, "--tasks", dir], MANIFEST);
  const out = again.stdout || "";
  const report = out.split("migrate.mjs: DISPUTED check")[0];
  const unconfirmed = Number(/## 3\. The machine could not confirm \((\d+)\)/.exec(report)?.[1] ?? -1);
  check("migrate.mjs --verify --tasks: rows a round closed `built` that read open again on the same cells open no round, are named on the DISPUTED line, and stay in the report as rows the machine could not confirm, with the verdict still failing",
    () => /wrote \d+ repair task\(s\) \(round 1\)/.test(first.stdout || "")
      && round1.length > 0 && round1.every((t) => t.status === "done")
      && new RegExp(String.raw`DISPUTED check — ${labels.length} row\(s\)`).test(out)
      && !fs.readdirSync(dir).some((f) => f.startsWith("task-repair-round2-"))
      && unconfirmed >= labels.length && /⛔/.test(report) && again.status === 2,
    () => ({ status: again.status, disputed: labels.length, unconfirmed,
      round2: fs.readdirSync(dir).filter((f) => f.startsWith("task-repair-round2-")), tail: out.slice(-1200) }));
  fs.rmSync(base, { recursive: true, force: true });
}

{
  // A PLAN-level gap reaches `--verify --tasks` too, and it must write NOTHING — not the repair tasks, and not the
  // regenerated index, which would be re-derived from a plan the repair rows were never cut against.
  const skeletal = { ...MANIFEST, seed: [{ pkg: "BaseModulePageV2", body: 'define("BaseModulePageV2",[],function(){return{diff:[{operation:"insert",name:"ProfileContainer",values:{itemType:15}},{operation:"insert",name:"Tabs",values:{itemType:15}}],methods:{init:function(){return 1;}}};});' }] };
  check("plan gap fixture (anti-vacuity): the skeletal-seed manifest really carries a PLAN-level gap, so the refusal below is the behaviour under test",
    planGaps(runMigration(skeletal)).length > 0, () => planGaps(runMigration(skeletal)));
  const base = tmp("cli-repair-gap");
  const dir = path.join(base, "build-tasks");
  fs.mkdirSync(dir, { recursive: true });
  const marker = path.join(dir, TASK_INDEX_FILE);
  fs.writeFileSync(marker, "# an index from an EARLIER, gap-free slice\n");
  const builtFile = path.join(base, "built.json");
  fs.writeFileSync(builtFile, JSON.stringify({ pages: { main: false } }));
  const run = cliTasks(["--verify", "--built", builtFile, "--tasks", dir], skeletal);
  check("migrate.mjs --verify --tasks: a PLAN-level gap writes NO repair task AND does not regenerate the index — repairing against a plan that cannot state its own deliverables spends sub-agents on rows nothing can close, and re-deriving the index would replace it from a plan the existing rows were never cut against",
    () => /NO REPAIR TASKS WRITTEN/.test(run.stdout || "")
      && fs.readFileSync(marker, "utf8") === "# an index from an EARLIER, gap-free slice\n"
      && fs.readdirSync(dir).filter((f) => f.startsWith("task-repair-")).length === 0,
    () => ({ stdout: (run.stdout || "").slice(-400), ls: fs.readdirSync(dir), index: fs.readFileSync(marker, "utf8") }));
  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n===== designspec: pageGroup publishes `baseTitle` =====");
check("pageGroup: every group publishes `baseTitle` — its own name, unprefixed and unescaped — so a consumer that must RECOGNISE the group never unpicks the rendered `title`'s escaped page prefix",
  () => GROUPS.every((g) => typeof g.baseTitle === "string" && g.baseTitle.length > 0)
    && GROUPS.filter((g) => g.pageKey === "main").every((g) => g.title === g.baseTitle)
    && GROUPS.filter((g) => g.pageKey !== "main").every((g) => g.title.endsWith(` · ${g.baseTitle}`) && g.title !== g.baseTitle),
  () => GROUPS.map((g) => ({ pageKey: g.pageKey, title: g.title, baseTitle: g.baseTitle })));
check("pageGroup: the SAME group name on two different pages yields the same `baseTitle` while the rendered `title`s differ — that is what lets `tasks.mjs` order its build phases by it, and what a prefixed `title` cannot do",
  () => {
    const named = GROUPS.filter((g) => g.baseTitle === "Quality gates");
    return named.length >= 2 && new Set(named.map((g) => g.title)).size === named.length;
  }, () => GROUPS.filter((g) => g.baseTitle === "Quality gates").map((g) => g.title));

console.log("\n===== the OUTCOME column: the status is computed from the rows, not typed =====");
// `setOutcome` (from `_testkit.mjs`) rewrites the Outcome cell of row `n` of a rendered task file. The agent edits
// this cell and nothing else in the table; every test below goes through the same path a sub-agent would.
// Hoisted: written by most checks below.
// One task re-read through the merge, exactly as `syncTaskDir` does it: render → edit → parse → carry over.
const reread = (task, set, edit) => {
  const text = edit(renderTaskFile(task, set));
  const merged = mergeTaskSet({ ...set, tasks: [task] }, [{ file: task.file, ...parseTaskFile(text) }]);
  return merged.tasks[0];
};

check("BACKWARD COMPATIBLE: a task in a LEGACY folder (no `declared:` field) whose Outcome column is entirely empty keeps the status it recorded — every folder written before this existed is in exactly that shape, and turning them all `partial` on the first re-slice would make the new state meaningless",
  () => {
    const asDone = reread(SAMPLE, SET, (t) => asLegacyBody(t).replace("status: todo", "status: done"));
    const asTodo = reread(SAMPLE, SET, (t) => asLegacyBody(t));
    return asDone.status === "done" && asTodo.status === "todo";
  }, () => ({ done: reread(SAMPLE, SET, (t) => asLegacyBody(t).replace("status: todo", "status: done")).status }));

check("BACKWARD COMPATIBLE: a file carrying the OLD four-column table (no Outcome column at all) parses to no outcomes and keeps its recorded status — the parser must not read the `Closed by` cell as an outcome",
  () => {
    const old = renderTaskFile(SAMPLE, SET)
      .replace("| # | From | Deliverable | Closed by | Outcome |", "| # | From | Deliverable | Closed by |")
      .replace("| --- | --- | --- | --- | --- |", "| --- | --- | --- | --- |")
      .split("\n").map((l) => (/^\|\s*\d+\s*\|/.test(l) ? l.replace(/\|\s*—\s*\|\s*$/, "|") : l)).join("\n")
      .replace("status: todo", "status: done");
    const parsed = parseTaskFile(old);
    return parsed.outcomes.size === 0 && parsed.meta.status === "done";
  }, () => parseTaskFile(renderTaskFile(SAMPLE, SET)).outcomes.size);

check("a table the AGENT wrote under `## Notes` is NOT read as deliverables — a real recorded run carries a nine-row list-column table there whose rows have enough cells to look exactly like a deliverables row, and computing a task's status off a table the engine never wrote is the same defect one level down",
  () => {
    const withNotesTable = renderTaskFile(SAMPLE, SET).replace(/## Notes\n/, [
      "## Notes", "",
      "| # | Column | Type | Source | Outcome |",
      "| --- | --- | --- | --- | --- |",
      "| 1 | PDS_TsName | Text | profile | built |",
      "| 2 | PDS_TsAccount | Lookup | profile | built |",
      "",
    ].join("\n"));
    const parsed = parseTaskFile(withNotesTable);
    return parsed.outcomes.size === 0 && parsed.table.length === SAMPLE.rows.length;
  }, () => parseTaskFile(renderTaskFile(SAMPLE, SET)).table.length);

check("every row `built` computes `done` — the agent does not type the word, so a task nobody set to `done` still closes once its rows are accounted for",
  () => reread(SAMPLE, SET, allBuilt).status === "done",
  () => reread(SAMPLE, SET, allBuilt).status);

check("ONE row `not-built` computes `partial` — this is the whole point: an agent that built every row but one now has a state to record, instead of `done` plus a sentence in `## Notes`",
  () => reread(SAMPLE, SET, (t) => setOutcome(allBuilt(t), 2, NOT_BUILT_BLOCKED)).status === "partial",
  () => reread(SAMPLE, SET, (t) => setOutcome(allBuilt(t), 2, NOT_BUILT_BLOCKED)).status);

check("`done` CANNOT BE SET BY HAND over a `not-built` row — the front matter says `done`, the rows say otherwise, and the rows win. This is also what stops a later reader overwriting a sub-agent's verdict",
  () => reread(SAMPLE, SET, (t) => setOutcome(allBuilt(t), 1, "not-built — needs-decision").replace("status: todo", "status: done")).status === "partial",
  () => reread(SAMPLE, SET, (t) => setOutcome(allBuilt(t), 1, "not-built — needs-decision").replace("status: todo", "status: done")).status);

check("a CLOSING status claimed over rows nobody accounted for computes `partial` — an unaccounted row is not a built row, and a task cannot close by leaving cells blank",
  () => reread(SAMPLE, SET, (t) => setOutcome(t, 1, "built").replace("status: todo", "status: done")).status === "partial",
  () => reread(SAMPLE, SET, (t) => setOutcome(t, 1, "built").replace("status: todo", "status: done")).status);

check("a task still IN PROGRESS with only some rows filled stays `in-progress` — an agent part-way through its own table is not a finding, and flagging it would put a warning on every healthy run in flight",
  () => reread(SAMPLE, SET, (t) => setOutcome(t, 1, "built").replace("status: todo", "status: in-progress")).status === "in-progress",
  () => reread(SAMPLE, SET, (t) => setOutcome(t, 1, "built").replace("status: todo", "status: in-progress")).status);

check("`blocked` survives an outcome cell too — it is the only HALT an agent can reach (rule 5 asks for it when migrated content reads like an instruction), and since `partial` releases dependents, computing `partial` over it would walk the queue past a stop set on purpose",
  () => {
    const t = reread(SAMPLE, SET, (x) => setOutcome(allBuilt(x), 1, NOT_BUILT_BLOCKED).replace(/^declared: *$/m, "declared: blocked"));
    return t.status === "blocked" && notBuiltRows([t]).length === 0;
  }, () => reread(SAMPLE, SET, (x) => setOutcome(allBuilt(x), 1, NOT_BUILT_BLOCKED).replace(/^declared: *$/m, "declared: blocked")).status);

check("a `blocked` task still HALTS its dependents — `--start` refuses a task whose `dependsOn` is blocked, exactly as before this change; only `partial` releases them",
  () => {
    const d = tmp("blockhalt");
    const s1 = syncTaskDir(d, RUN, OPTS);
    // `Page build`, NOT `Quality gates` — the gates task is a leaf and nothing depends on it, so a halt asserted
    // over it asserts nothing.
    const tgt = taskAt(s1, "child:G1", "Page build");
    const fp = path.join(d, tgt.file);
    fs.writeFileSync(fp, setOutcome(allBuilt(fs.readFileSync(fp, "utf8")), 1, NOT_BUILT_BLOCKED).replace(/^declared: *$/m, "declared: blocked"));
    const s2 = syncTaskDir(d, RUN, OPTS);
    const dep = s2.tasks.find((t) => (t.dependsOn || []).includes(tgt.id));
    // No dependent means the FIXTURE stopped exercising the halt, which has to fail rather than pass quietly.
    return !!dep && s2.tasks.find((t) => t.id === tgt.id).status === "blocked"
      && !!startTask(d, dep.id, RUN, OPTS).blockedByDeps;
  }, "a blocked dependency must still refuse the dispatch");

check("an outcome is keyed by the DELIVERABLE, not by the row number — it survives a re-slice that renumbers the rows, because a mark that silently detaches from its row is the same loss this change exists to prevent",
  () => {
    const text = setOutcome(allBuilt(renderTaskFile(SAMPLE, SET)), 1, NOT_BUILT_BLOCKED);
    const { outcomes } = parseTaskFile(text);
    const shuffled = { ...SAMPLE, rows: [...SAMPLE.rows].reverse() };
    const merged = mergeTaskSet({ ...SET, tasks: [shuffled] }, [{ file: SAMPLE.file, ...parseTaskFile(text) }]);
    const t = merged.tasks[0];
    const marked = t.rows.filter((r) => r.outcomeKind === "not-built");
    return outcomes.size === SAMPLE.rows.length && t.status === "partial"
      && marked.length === 1 && marked[0].label === SAMPLE.rows[0].label;
  }, () => reread(SAMPLE, SET, (t) => setOutcome(allBuilt(t), 1, NOT_BUILT_BLOCKED)).rows.map((r) => [r.label, r.outcomeKind]));

check("the cause vocabulary is exactly the two ways routing branches — `blocked` (a re-run may clear it) and `needs-decision` (a person settles it); a third token nothing branches on is one the agent has to guess between",
  () => NOT_BUILT_CAUSES.length === 2 && NOT_BUILT_CAUSES.join(",") === "blocked,needs-decision",
  () => NOT_BUILT_CAUSES);

check("a cause outside that vocabulary degrades to `needs-decision` rather than being dropped — the row is still not built, and a token the engine cannot route is by definition one a person has to look at",
  () => {
    const t = reread(SAMPLE, SET, (x) => setOutcome(allBuilt(x), 1, "not-built — no-surface"));
    return t.status === "partial" && notBuiltRows([t])[0].cause === "needs-decision";
  }, () => notBuiltRows([reread(SAMPLE, SET, (x) => setOutcome(allBuilt(x), 1, "not-built — no-surface"))]));

check("a `not-built` with no recognised cause still counts as not built and routes to a human — dropping it would turn a written admission back into an empty cell, which is the failure mode itself",
  () => {
    const t = reread(SAMPLE, SET, (x) => setOutcome(allBuilt(x), 1, "not-built — ran out of time"));
    return t.status === "partial" && notBuiltRows([t])[0].cause === "needs-decision";
  }, () => notBuiltRows([reread(SAMPLE, SET, (x) => setOutcome(allBuilt(x), 1, "not-built — ran out of time"))]));

check("notBuiltRows names the DELIVERABLE and its cause, not just the task — `task 5 is partial` is not the fact anyone needs; `the static Type filter was not built, and the stand was unreachable` is",
  () => {
    const t = reread(SAMPLE, SET, (x) => setOutcome(allBuilt(x), 2, NOT_BUILT_BLOCKED));
    const items = notBuiltRows([t]);
    return items.length === 1 && items[0].n === 2 && items[0].cause === "blocked"
      && items[0].row.label === SAMPLE.rows[1].label;
  }, () => notBuiltRows([reread(SAMPLE, SET, (x) => setOutcome(allBuilt(x), 2, NOT_BUILT_BLOCKED))]));

console.log("\n===== a hand-written task is computed from its own cells, like every other =====");
// An ADOPTED file: read, never re-authored. Built from the engine's own rendering so the table is in the shape a
// declared task carries, and re-keyed to an id no plan task claims (`matchFor` would otherwise match it).
const ADOPTED_ID = "orch-hand-written";
const ADOPTED_FILE = "task-orch-hand-written.md";
const handWrittenText = (mutate, status, id = ADOPTED_ID) => {
  const text = renderTaskFile(SAMPLE, SET)
    .replace(/^id: .*$/m, `id: ${id}`)
    .replace(/^origin: .*$/m, "origin: orchestrator")
    .replace("status: todo", `status: ${status}`);
  return mutate ? mutate(text) : text;
};
const handWritten = (mutate, status = "done") =>
  mergeTaskSet(SET, [{ file: ADOPTED_FILE, ...parseTaskFile(handWrittenText(mutate, status)) }])
    .tasks.find((t) => t.id === ADOPTED_ID);

check("hand-written: a table that parses and carries a `not-built` row computes `partial` — a typed `done` does not stand, because the word would be the verdict of the party that did the work",
  () => {
    const t = handWritten((x) => setOutcome(allBuilt(x), 1, NOT_BUILT_BLOCKED));
    return t.origin === "orchestrator" && t.status === "partial";
  }, () => { const t = handWritten((x) => setOutcome(allBuilt(x), 1, NOT_BUILT_BLOCKED));
    return { origin: t?.origin, status: t?.status, rows: t?.rows.map((r) => r.outcome) }; });

check("hand-written: its rows are READ, so the unbuilt deliverable is NAMED — an adopted file carries its rows into the report and the gate, so the admission is visible even where the recorded word is right",
  () => {
    const t = handWritten((x) => setOutcome(allBuilt(x), 2, NOT_BUILT_BLOCKED));
    const items = notBuiltRows([t]);
    return items.length === 1 && items[0].n === 2 && items[0].cause === "blocked"
      && items[0].row.label === SAMPLE.rows[1].label;
  }, () => notBuiltRows([handWritten((x) => setOutcome(allBuilt(x), 2, NOT_BUILT_BLOCKED))]));

check("hand-written: the row reaches the OPEN list too — the report, the index attention list and the exit-2 unrouted count all read through it",
  () => notBuiltOpenItems([handWritten((x) => setOutcome(allBuilt(x), 1, NOT_BUILT_BLOCKED))]).length === 1,
  () => notBuiltOpenItems([handWritten((x) => setOutcome(allBuilt(x), 1, NOT_BUILT_BLOCKED))]));

check("hand-written: all rows `built` computes `done` as well — the rule is symmetric, not a way of failing adopted files",
  () => handWritten((x) => allBuilt(x), "todo").status === "done",
  () => handWritten((x) => allBuilt(x), "todo"));

check("hand-written: a body with NO parseable deliverables table keeps its recorded word — the one case the engine genuinely cannot say anything about",
  () => {
    const t = handWritten((x) => x.slice(0, x.indexOf("## Deliverables")) + "## Notes\n\nfreeform body\n", "done");
    return t.rows.length === 0 && t.status === "done";
  }, () => { const t = handWritten((x) => x.slice(0, x.indexOf("## Deliverables")) + "## Notes\n\nfreeform body\n", "done");
    return { rows: t?.rows.length, status: t?.status }; });

check("hand-written: `not built` as PROSE under `## Notes` computes nothing — the table parser is scoped to the Deliverables section, so an agent explaining itself cannot move its own status",
  () => handWritten((x) => allBuilt(x) + "\n\nrow 1 was not built — not-built — blocked, see above\n", "done").status === "done",
  () => handWritten((x) => allBuilt(x) + "\n\nrow 1 was not built — not-built — blocked, see above\n", "done"));

check("hand-written: `blocked` is never computed over — it is the ONE word an agent chooses deliberately, and it keeps meaning what it says. retired `n/a` from this list: a whole-task scope decision is a person's answer, recorded through `--decide`, and a folder still declaring it reads as unrecognised.",
  () => ["blocked"].every((w) =>
    handWritten((x) => setOutcome(allBuilt(x), 1, NOT_BUILT_BLOCKED).replace(/^declared: *$/m, `declared: ${w}`), "done").status === w),
  () => ["blocked"].map((w) => handWritten((x) => setOutcome(allBuilt(x), 1, NOT_BUILT_BLOCKED).replace(/^declared: *$/m, `declared: ${w}`), "done").status));

check("hand-written: a task still OPEN is left alone — a `not-built` recorded while its sub-agent is still filling cells is not yet a verdict, and routing a round at it would send a second agent at a row somebody is holding",
  () => {
    const t = handWritten((x) => setOutcome(x, 1, NOT_BUILT_BLOCKED), "in-progress");
    return t.status === "in-progress" && notBuiltRows([t]).length === 0;
  }, () => { const t = handWritten((x) => setOutcome(x, 1, NOT_BUILT_BLOCKED), "in-progress");
    return { status: t?.status, open: notBuiltRows([t]).length }; });

// ON DISK: the computed word lands in the file too, or the folder disagrees with its own index. Only the
// `status:` line moves; the body is never re-authored.
// Everything after the front matter: what must come back byte-identical.
const afterFrontMatter = (x) => x.split("---").slice(2).join("---");
const writeBackRun = (name) => {
  const d = tmp(name);
  syncTaskDir(d, RUN, OPTS);
  const f = path.join(d, ADOPTED_FILE);
  fs.writeFileSync(f, handWrittenText((x) => setOutcome(allBuilt(x), 1, NOT_BUILT_BLOCKED), "done"));
  const before = fs.readFileSync(f, "utf8");
  syncTaskDir(d, RUN, OPTS);
  return { before, after: fs.readFileSync(f, "utf8") };
};
check("hand-written: the computed word is written back into the FILE — one line, with the body byte-identical, so the folder and the index cannot disagree about it",
  () => {
    const { before, after } = writeBackRun("orch-computed-writeback");
    return /^status: partial$/m.test(after) && afterFrontMatter(after) === afterFrontMatter(before);
  }, () => writeBackRun("orch-computed-writeback-d").after.split("\n").slice(0, 12).join("\n"));

console.log("\n===== `declared:` is the agent's field, `status:` is the engine's =====");
// `declared` holds the agent's two words and nothing else; `status` is output and only the engine writes it.
const withDeclared = (mutate, declared, status = "todo") => {
  let text = renderTaskFile(SAMPLE, SET)
    .replace(/^id: .*$/m, "id: orch-declared")
    .replace(/^origin: .*$/m, "origin: orchestrator")
    .replace("status: todo", `status: ${status}`);
  text = declared === null ? text.replace(/^declared: .*$/m, "") : text.replace(/^declared: .*$/m, `declared: ${declared}`);
  text = mutate ? mutate(text) : text;
  return mergeTaskSet(SET, [{ file: "task-orch-declared.md", ...parseTaskFile(text) }])
    .tasks.find((t) => t.id === "orch-declared");
};

check("declared: the engine WRITES the field into every task file it renders, empty when nothing is declared - its presence is what makes the two owners visible in the file itself",
  () => /^declared: *$/m.test(renderTaskFile(SAMPLE, SET)) && /^status: todo$/m.test(renderTaskFile(SAMPLE, SET)),
  () => renderTaskFile(SAMPLE, SET).split("\n").slice(0, 6).join("\n"));

for (const word of ["blocked"]) {
  check(`declared: \`${word}\` is an INPUT to the derivation, not an exception inside it - it stands over cells that would otherwise compute \`done\``,
    () => withDeclared((x) => allBuilt(x), word).status === word,
    () => withDeclared((x) => allBuilt(x), word).status);
  check(`declared: and the legacy spelling still works - \`status: ${word}\` with no \`declared:\` field is read as that declaration, so folders and agents on the old contract keep working`,
    () => withDeclared((x) => allBuilt(x), null, word).status === word,
    () => withDeclared((x) => allBuilt(x), null, word).status);
}

check("declared: a CLOSING word cannot be declared - `declared: done` is not in the agent's vocabulary, so it is ignored and the cells decide",
  () => withDeclared((x) => setOutcome(allBuilt(x), 1, NOT_BUILT_BLOCKED), "done", "done").status === "partial",
  () => withDeclared((x) => setOutcome(allBuilt(x), 1, NOT_BUILT_BLOCKED), "done", "done").status);

check("declared: nor typed into `status:` - a `done` there over a `not-built` cell is not a declaration and does not stand, which is the whole point of the split",
  () => withDeclared((x) => setOutcome(allBuilt(x), 1, NOT_BUILT_BLOCKED), "", "done").status === "partial",
  () => withDeclared((x) => setOutcome(allBuilt(x), 1, NOT_BUILT_BLOCKED), "", "done").status);

check("declared: the declaration SURVIVES a re-render - the engine rewrites a plan task's body from the plan on every pass, and the agent's field is carried across like its `## Notes`",
  () => {
    const d = tmp("declared-survives");
    const first = syncTaskDir(d, RUN, OPTS);
    const tgt = taskAt(first, "child:G1", "Quality gates");
    editFrontMatter(d, tgt.id, "declared", "blocked");
    const after = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === tgt.id);
    return after.status === "blocked"
      && /^declared: blocked$/m.test(fs.readFileSync(taskFilePath(d, tgt.id), "utf8"));
  }, () => {
    const d = tmp("declared-survives-d");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    editFrontMatter(d, tgt.id, "declared", "blocked");
    syncTaskDir(d, RUN, OPTS);
    return fs.readFileSync(taskFilePath(d, tgt.id), "utf8").split("\n").slice(0, 6).join("\n");
  });

check("declared: clearing it re-opens the derivation - the halt was an input, so removing it lets the cells answer again",
  () => {
    const d = tmp("declared-cleared");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, allBuilt(fs.readFileSync(f, "utf8")));
    editFrontMatter(d, tgt.id, "declared", "blocked");
    const halted = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === tgt.id).status;
    editFrontMatter(d, tgt.id, "declared", "");
    return halted === "blocked" && syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === tgt.id).status === "done";
  }, "a cleared declaration must let the cells decide again");

console.log("\n===== `statusFrom:` - a status the engine did not write is NAMED =====");
// A closing word written over a task's front matter changes nothing the word is derived from, so the stamp is
// what makes the edit visible.
const editedStatusFolder = (name, word = "done") => {
  const d = tmp(name);
  const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
  const f = taskFilePath(d, tgt.id);
  // A real close: every cell filled, one of them not built. The engine derives `partial` and stamps it.
  fs.writeFileSync(f, setOutcome(allBuilt(fs.readFileSync(f, "utf8")), 1, NOT_BUILT_BLOCKED));
  syncTaskDir(d, RUN, OPTS);
  // ...and then the word somebody wanted, touching nothing it is derived from.
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^status: .*$/m, `status: ${word}`));
  return { d, tgt, set: syncTaskDir(d, RUN, OPTS) };
};

check("statusFrom: a `status:` edited after the engine wrote it is NAMED on Attention - the cells did not move, so the stamp does not match it and the edit is visible",
  () => {
    const { d, tgt, set } = editedStatusFolder("status-edited");
    const t = set.tasks.find((x) => x.id === tgt.id);
    return t.statusEdited === true && t.status === "partial"
      && /its `status:` was edited after the engine wrote it/.test(readIndex(d));
  }, () => {
    const { d, tgt, set } = editedStatusFolder("status-edited-d");
    return { edited: set.tasks.find((x) => x.id === tgt.id)?.statusEdited,
      attention: readIndex(d).split("\n").filter((l) => l.includes("status:")).join(" | ").slice(0, 300) };
  });

check("statusFrom: the word the engine derives still WINS - the edit is reported, never honoured, so naming it costs nothing in correctness",
  () => {
    const { d, tgt, set } = editedStatusFolder("status-edited-wins");
    const t = set.tasks.find((x) => x.id === tgt.id);
    return t.status === "partial"
      && /^status: partial$/m.test(fs.readFileSync(taskFilePath(d, tgt.id), "utf8"));
  }, () => {
    const { d, tgt } = editedStatusFolder("status-edited-wins-d");
    return fs.readFileSync(taskFilePath(d, tgt.id), "utf8").split("\n").slice(0, 5).join(" / ");
  });

check("statusFrom (no false positive): an ordinary re-run names nothing - the engine re-stamps what it writes, so a folder nobody edited is silent however many times it is re-sliced",
  () => {
    const d = tmp("status-unedited");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, setOutcome(allBuilt(fs.readFileSync(f, "utf8")), 1, NOT_BUILT_BLOCKED));
    syncTaskDir(d, RUN, OPTS);
    const set = syncTaskDir(d, RUN, OPTS);
    return set.tasks.every((t) => !t.statusEdited)
      && !/was edited after the engine wrote it/.test(readIndex(d));
  }, () => {
    const d = tmp("status-unedited-d");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, setOutcome(allBuilt(fs.readFileSync(f, "utf8")), 1, NOT_BUILT_BLOCKED));
    syncTaskDir(d, RUN, OPTS);
    return syncTaskDir(d, RUN, OPTS).tasks.filter((t) => t.statusEdited).map((t) => t.file);
  });

check("statusFrom (no false positive): a folder written before the stamp existed names nothing either - an absent stamp is not an edit",
  () => {
    const d = tmp("status-unstamped");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^statusFrom: .*$/m, "").replace(/^status: .*$/m, "status: done"));
    const set = syncTaskDir(d, RUN, OPTS);
    return set.tasks.find((x) => x.id === tgt.id)?.statusEdited !== true;
  }, "an unstamped file predates the mechanism and must not be reported as edited");

/* ================================================================================================
   A HALT IS RETIRED BY A RE-OPEN AND BY NOTHING ELSE. `declared:` outranks the cells, so a halt
   promoted into that field is echoed back on every later pass unless something retires it — and the
   next write then puts the caller's `status: todo` back to `blocked`. A LIFECYCLE word edited into
   `status:` retires it. A CLOSING word does not: that is the claim the derivation exists to refuse.
   ================================================================================================ */
const haltedFolder = (name) => {
  const d = tmp(name);
  const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
  const f = taskFilePath(d, tgt.id);
  // The one documented way to halt a task, promoted by the engine on the next pass.
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^declared: .*$/m, "declared: blocked"));
  const halted = syncTaskDir(d, RUN, OPTS).tasks.find((x) => x.id === tgt.id);
  return { d, f, id: tgt.id, halted };
};
const typeStatus = (f, word) => fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^status: .*$/m, `status: ${word}`));
const afterTyping = (name, word) => {
  const { d, f, id, halted } = haltedFolder(name);
  typeStatus(f, word);
  return { halted, after: syncTaskDir(d, RUN, OPTS).tasks.find((x) => x.id === id) };
};

check("re-open (derived status): the documented recovery — `status: todo` over a promoted halt — actually reopens the task, and the declaration that halted it is gone from the derived set",
  () => {
    const { halted, after } = afterTyping("reopen-halt", "todo");
    // The halt has to have been real first, or the re-open is a re-open of nothing.
    return halted.status === "blocked" && halted.declared === "blocked"
      && after.status === "todo" && after.declared === "";
  }, () => { const { halted, after } = afterTyping("reopen-halt-d", "todo");
    return { halted: { status: halted.status, declared: halted.declared },
      after: { status: after.status, declared: after.declared } }; });

check("re-open (derived status): a CLOSING word typed over a promoted halt retires nothing — `status: done` is the exact claim the derivation refuses, so the task still reads blocked",
  () => afterTyping("reopen-closing", "done").after.status === "blocked",
  () => afterTyping("reopen-closing-d", "done").after.status);

/* ================================================================================================
   A FILE IS WRITTEN ONLY WHEN ITS BYTES CHANGE. Every command ends in the one write phase, so an
   unconditional write makes each call rewrite the whole folder. The mtimes are backdated first, so
   the check does not depend on the clock's resolution.
   ================================================================================================ */
const BACKDATE = new Date(2000, 0, 1);
const backdate = (d) => fs.readdirSync(d).forEach((f) => fs.utimesSync(path.join(d, f), BACKDATE, BACKDATE));
const movedSince = (d) => fs.readdirSync(d).filter((f) => fs.statSync(path.join(d, f)).mtimeMs !== BACKDATE.getTime());

check("one write phase: a re-sync that changes nothing rewrites nothing — a folder whose files all still carry their backdated mtime was not touched, so a run's I/O is proportional to what it changed and not to the folder's size",
  () => {
    const d = tmp("write-idempotent");
    syncTaskDir(d, RUN, OPTS);
    backdate(d);
    const files = fs.readdirSync(d).length;
    syncTaskDir(d, RUN, OPTS);
    return files > 1 && movedSince(d).length === 0;
  }, () => {
    const d = tmp("write-idempotent-d");
    syncTaskDir(d, RUN, OPTS);
    backdate(d);
    syncTaskDir(d, RUN, OPTS);
    return { rewritten: movedSince(d) };
  });

check("one write phase (anti-vacuity): a re-sync over a file the caller CHANGED does rewrite it — the comparison is on content, so a halt declared in the file is still promoted on the next pass",
  () => {
    const d = tmp("write-changed");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^declared: .*$/m, "declared: blocked"));
    backdate(d);
    syncTaskDir(d, RUN, OPTS);
    return movedSince(d).includes(path.basename(f));
  }, () => {
    const d = tmp("write-changed-d");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^declared: .*$/m, "declared: blocked"));
    backdate(d);
    syncTaskDir(d, RUN, OPTS);
    return { rewritten: movedSince(d), expected: path.basename(f) };
  });

/* ================================================================================================
   EVERY CLOSURE IS HELD TO A DISPATCH RECORD, with one exemption: an adopted file carrying neither
   `declared:` nor `statusFrom:` was written before either field existed, and closed under the rule
   in force then. The exemption is about the file's SHAPE, not about who filed the task.
   ================================================================================================ */
const LEGACY_ID = "orch-legacy";
const adoptedClosure = (name, legacy) => {
  const d = tmp(name);
  syncTaskDir(d, RUN, OPTS);
  const text = handWrittenText(allBuilt, "done", LEGACY_ID);
  fs.writeFileSync(path.join(d, `task-${LEGACY_ID}.md`), legacy ? asLegacyBody(text) : text);
  const set = syncTaskDir(d, RUN, OPTS);
  return { task: set.tasks.find((t) => t.id === LEGACY_ID), failing: dispatchAudit(set.tasks, d).failing };
};

check("dispatch gate: an adopted file carrying NEITHER `declared:` nor `statusFrom:` closes `done` without a dispatch record — it predates both fields, so holding it to this gate would fail a run over a task nothing about which has changed",
  () => {
    const { task, failing } = adoptedClosure("dispatch-legacy", true);
    // The closure has to be real first, or the exemption is over a task the gate would never have looked at.
    return task?.status === "done" && !failing.some((t) => t.id === LEGACY_ID);
  }, () => { const { task, failing } = adoptedClosure("dispatch-legacy-d", true);
    return { status: task?.status, failing: failing.map((t) => t.id) }; });

check("dispatch gate (anti-vacuity): the SAME closure in a file that DOES carry those fields is held to a dispatch record — a verdict filed by the context that did the work is the failure this gate exists for, adopted or not",
  () => adoptedClosure("dispatch-current", false).failing.some((t) => t.id === LEGACY_ID),
  () => { const { task, failing } = adoptedClosure("dispatch-current-d", false);
    return { status: task?.status, failing: failing.map((t) => t.id) }; });

// THE TWO READERS ANSWER THE SAME. `readTaskDir` and the merged read parse the same bytes, so the dispatch gate
// has to reach the same verdict through either — a folder must not pass `--verify` and fail a re-slice.
// Read WITHOUT syncing first: the write phase adds the stamp a legacy file lacks, which is itself the precondition.
const legacyUnsynced = (name) => {
  const d = tmp(name);
  syncTaskDir(d, RUN, OPTS);
  fs.writeFileSync(path.join(d, `task-${LEGACY_ID}.md`),
    asLegacyBody(handWrittenText(allBuilt, "done", LEGACY_ID)));
  const failing = (tasks) => dispatchAudit(tasks, d).failing.map((t) => t.id)
    .sort((a, b) => a.localeCompare(b));
  return { plain: failing(readTaskDir(d)), merged: failing(readMergedTaskDir(d, RUN, OPTS).tasks) };
};

check("dispatch gate: `readTaskDir` and the merged read reach the SAME verdict over one unsynced legacy folder — the gate is one predicate over the parsed files, so a folder that passes `--verify` cannot fail a re-slice",
  () => {
    const { plain, merged } = legacyUnsynced("readers-agree");
    // The exemption has to be doing something here, or the two readers agree trivially.
    return !merged.includes(LEGACY_ID) && JSON.stringify(plain) === JSON.stringify(merged);
  }, () => { const { plain, merged } = legacyUnsynced("readers-agree-d");
    return { readTaskDir: plain, merged, divergence: plain.filter((x) => !merged.includes(x)) }; });

console.log("\n===== minted: the orchestrator declares, the engine writes the file =====");

// Declared rather than hand-authored, every task carries the engine's `Outcome` table, so the derivation always
// has cells to read.
const DECL = { id: "orch-render-blocker", pageKey: "child:G1", group: "Render blocker", order: 3,
  // The artifact string the engine derives for that page, which is what `--add` validates against.
  writesTo: taskAt(SET, "child:G1", "Page build").writesTo, deliverables: ["A minimal page proven to render", "The offending wiring named"] };
const minted = (over = {}, dirName = "mint") => {
  const d = tmp(dirName);
  syncTaskDir(d, RUN, OPTS);
  return { d, res: addTasks(d, RUN, { ...DECL, ...over }, OPTS) };
};

// A declared task that writes a page carries the task card with the decisions in force — at minting, and again
// after a later sync, which re-renders only the card block of an adopted file and leaves its cells and notes alone.
check("minted: a declared page-writing task carries the decisions in force, and a later sync refreshes ONLY its card when a decision is added",
  () => {
    const d = tmp("mint-card");
    const opts = { ...OPTS, decisions: new Map([["D2", "Keep the Notes tab"]]) };
    syncTaskDir(d, RUN, opts);
    const res = addTasks(d, RUN, DECL, opts);
    const f = path.join(d, res.written[0].file);
    const first = fs.readFileSync(f, "utf8");
    fs.writeFileSync(f, first + "\nnoted by the writer\n");
    syncTaskDir(d, RUN, { ...opts, decisions: new Map([["D2", "Keep the Notes tab"], ["D3", "Drop the History tab"]]) });
    const second = fs.readFileSync(f, "utf8");
    const cardOut = (t) => t.replace(/\n## Task card\n[\s\S]*?(?=\n\n## Deliverables)/, "");
    fs.rmSync(d, { recursive: true, force: true });
    return first.includes("- `D2` — Keep the Notes tab") && second.includes("- `D3` — Drop the History tab")
      && cardOut(second) === cardOut(first + "\nnoted by the writer\n");
  });

// A LINE BREAK IN A DECLARED STRING FORGES FRONT MATTER: the value is interpolated into a line of its own, so an
// embedded newline adds a line, and a `status:` there is read ahead of the engine's. Refused before anything is
// written, and the message names which value carried it.
const forged = (over, name) => minted(over, name).res;

check("minted: a declared `group` carrying a LINE BREAK is refused — the value is interpolated into the `group:` line, so a newline would forge a second `status:` line and that one is what the parser reads",
  () => {
    const res = forged({ group: "Owner filter\nstatus: done" }, "mint-forge-group");
    return res.refused === true && res.problems.some((p) => /`group`/.test(p) && /line break/.test(p));
  }, () => forged({ group: "Owner filter\nstatus: done" }, "mint-forge-group-d").problems);

check("minted: the same rule covers a declared DELIVERABLE, which the engine interpolates into a table cell, and the message names WHICH one carried the break",
  () => {
    const rows = ["A minimal page proven to render", "The offending wiring named\nstatus: done"];
    const res = forged({ deliverables: rows }, "mint-forge-row");
    return res.refused === true && res.problems.some((p) => /deliverables\[2\]/.test(p) && /line break/.test(p));
  }, () => forged({ deliverables: ["A minimal page proven to render", "The offending wiring named\nstatus: done"] },
    "mint-forge-row-d").problems);

check("minted (anti-vacuity): the same declaration WITHOUT the line break is accepted — the refusal is about the break, not about the text around it",
  () => forged({ group: "Owner filter status: done" }, "mint-forge-control").refused === false,
  () => forged({ group: "Owner filter status: done" }, "mint-forge-control-d").problems);

// THE RE-OPEN RULE HOLDS ON BOTH WRITE PATHS. A plan task is re-rendered, so its `declared:` line is rewritten
// from the derived task; an adopted file keeps its body and takes its `status:` line alone, so the same write has
// to clear the declaration there too, or the recovery lasts exactly one read.
const mintedHalt = (name) => {
  const { d, res } = minted({}, name);
  const f = path.join(d, res.written[0].file);
  const id = res.written[0].id ?? DECL.id;
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^declared: ?.*$/m, "declared: blocked"));
  syncTaskDir(d, RUN, OPTS);
  const halted = readTaskDir(d).find((t) => t.id === id);
  // The documented recovery, followed literally: clear the Outcome cells, set `status: todo`.
  let text = fs.readFileSync(f, "utf8").split("\n")
    .map((l) => (/^\|\s*\d+\s*\|/.test(l) ? l.replace(/\|[^|]*\|$/, "| |") : l)).join("\n");
  fs.writeFileSync(f, text.replace(/^status: .*$/m, "status: todo"));
  syncTaskDir(d, RUN, OPTS);
  const once = readTaskDir(d).find((t) => t.id === id);
  syncTaskDir(d, RUN, OPTS);
  return { halted, once, twice: readTaskDir(d).find((t) => t.id === id) };
};

check("re-open (adopted file): the documented recovery survives the WRITE, not just the read — an adopted file takes only its `status:` line, so the write has to clear `declared:` there as well or the next pass re-halts it for ever",
  () => {
    const { halted, once, twice } = mintedHalt("adopted-reopen");
    // The halt has to have been real first, and the recovery has to still hold on a SECOND pass.
    return halted.status === "blocked" && once.status === "todo" && twice.status === "todo";
  }, () => { const { halted, once, twice } = mintedHalt("adopted-reopen-d");
    return { halted: halted.status, afterWrite: once.status, afterSecondPass: twice.status,
      declaredNow: twice.declared }; });

check("minted: a declared deliverable carrying `|` is ESCAPED into its cell and read back whole — a label shaped like `x | built | y` cannot shift the Outcome column, so it arrives as text rather than as a mark nobody recorded",
  () => {
    const { d, res } = minted({ deliverables: ["x | built | y"] }, "mint-pipe");
    const text = fs.readFileSync(path.join(d, res.written[0].file), "utf8");
    const row = parseTaskFile(text).table[0];
    return res.refused === false && /x \\\| built \\\| y/.test(text)
      && row.label === "x | built | y" && !row.outcome;
  }, () => { const { d, res } = minted({ deliverables: ["x | built | y"] }, "mint-pipe-d");
    if (res.refused) return { problems: res.problems };
    const row = parseTaskFile(fs.readFileSync(path.join(d, res.written[0].file), "utf8")).table[0];
    return { label: row.label, outcome: row.outcome }; });

check("minted: a declared task is WRITTEN by the engine, carrying its `Outcome` table and its declared rows - the orchestrator supplies the judgement, not the file shape",
  () => {
    const { d, res } = minted();
    const text = fs.readFileSync(path.join(d, res.written[0].file), "utf8");
    return res.refused === false && res.written.length === 1
      && /\| # \| From \| Deliverable \| Closed by \| Outcome \|/.test(text)
      && /A minimal page proven to render/.test(text) && /The offending wiring named/.test(text);
  }, () => { const { d, res } = minted({}, "mint-d");
    return res.refused ? res.problems : fs.readFileSync(path.join(d, res.written[0].file), "utf8").slice(0, 700); });

check("minted: and its status is DERIVED from that table like any other task's - the point of minting is that the derivation always has cells to read",
  () => {
    const { d, res } = minted({}, "mint-derives");
    const f = path.join(d, res.written[0].file);
    fs.writeFileSync(f, setOutcome(allBuilt(fs.readFileSync(f, "utf8")), 1, NOT_BUILT_BLOCKED));
    const t = syncTaskDir(d, RUN, OPTS).tasks.find((x) => x.id === DECL.id);
    return t.status === "partial" && notBuiltOpenItems([t]).length === 1;
  }, () => { const { d, res } = minted({}, "mint-derives-d");
    const f = path.join(d, res.written[0].file);
    fs.writeFileSync(f, setOutcome(allBuilt(fs.readFileSync(f, "utf8")), 1, NOT_BUILT_BLOCKED));
    return syncTaskDir(d, RUN, OPTS).tasks.find((x) => x.id === DECL.id)?.status; });

check("minted: it is ADOPTED afterwards, never re-authored - the body is the orchestrator's from the moment it is written, like a repair round's",
  () => {
    const { d, res } = minted({}, "mint-adopted");
    const f = path.join(d, res.written[0].file);
    const withNotes = fs.readFileSync(f, "utf8") + "\nwhat I actually did\n";
    fs.writeFileSync(f, withNotes);
    syncTaskDir(d, RUN, OPTS);
    return fs.readFileSync(f, "utf8") === withNotes
      && syncTaskDir(d, RUN, OPTS).tasks.find((x) => x.id === DECL.id).origin === "orchestrator";
  }, () => { const { d, res } = minted({}, "mint-adopted-d");
    return fs.readFileSync(path.join(d, res.written[0].file), "utf8").slice(0, 300); });

check("minted: a `pageKey` the plan does not build is REFUSED - the repair cap buckets on (pageKey, cause), so a key matching no page gets its own bucket and the three-round cap over that page is bypassed",
  () => {
    const { res } = minted({ pageKey: "child:NOPE" }, "mint-badpage");
    return res.refused === true && res.problems.some((x) => /is not a page this plan builds/.test(x));
  }, () => minted({ pageKey: "child:NOPE" }, "mint-badpage-d").res.problems);

check("minted: a declaration with NO deliverables is refused - a task with no rows has nothing to derive a status from, which is the hole minting exists to close",
  () => {
    const { res } = minted({ deliverables: [] }, "mint-norows");
    return res.refused === true && res.problems.some((x) => /declares no `deliverables`/.test(x));
  }, () => minted({ deliverables: [] }, "mint-norows-d").res.problems);

check("minted: an `id` already in the folder is refused - two files claiming one id is the state the merge refuses to write over at all",
  () => {
    const d = tmp("mint-dupe");
    const first = syncTaskDir(d, RUN, OPTS);
    const { res } = { res: addTasks(d, RUN, { ...DECL, id: first.tasks[1].id }, OPTS) };
    return res.refused === true && res.problems.some((x) => /already claimed/.test(x));
  }, () => { const d = tmp("mint-dupe-d"); const first = syncTaskDir(d, RUN, OPTS);
    return addTasks(d, RUN, { ...DECL, id: first.tasks[1].id }, OPTS).problems; });

check("minted: a REFUSED set writes NOTHING - one bad declaration in a batch leaves the folder exactly as it was, because half a set is a judgement with a hole nobody can see",
  () => {
    const d = tmp("mint-allornothing");
    syncTaskDir(d, RUN, OPTS);
    const before = fs.readdirSync(d).length;
    const res = addTasks(d, RUN, [DECL, { ...DECL, id: "orch-second", pageKey: "child:NOPE" }], OPTS);
    return res.refused === true && fs.readdirSync(d).length === before;
  }, () => addTasks(tmp("mint-allornothing-d"), RUN, [DECL, { ...DECL, id: "orch-second", pageKey: "child:NOPE" }], OPTS).problems);

// THE MAIN FORM PAGE AND THE LIST PAGE ARE PAGES A DECLARATION CAN NAME. They are not in the sub-page walk, and
// a validator built from that walk alone refused the most common fix target on a live run — the orchestrator then
// parked the fix in another task's notes, where `--verify` does not check it.
const mintedOn = (pageKey, group, name) => {
  const target = taskAt(SET, pageKey, group);
  return { target, ...minted({ id: `orch-${name}`, pageKey, writesTo: target.writesTo }, name) };
};
for (const [pageKey, group] of [["main", "Page build"], [LIST_PAGE_KEY, "Page build"]]) {
  check(`minted: a declaration on \`${pageKey}\` with the engine's own \`writesTo\` is ACCEPTED, and the written task writes the same artifact as the engine's task on that page`,
    () => {
      const { target, d, res } = mintedOn(pageKey, group, `mint-on-${pageKey}`);
      const t = res.set?.tasks.find((x) => x.id === `orch-mint-on-${pageKey}`);
      return !!target && res.refused === false && t?.origin === "orchestrator" && t.writesTo === target.writesTo
        && fs.existsSync(path.join(d, res.written[0].file));
    }, () => { const { target, res } = mintedOn(pageKey, group, `mint-on-${pageKey}-d`);
      return { target: target && { id: target.id, writesTo: target.writesTo }, problems: res.problems,
        written: res.set?.tasks.find((x) => x.id === `orch-mint-on-${pageKey}-d`) }; });
}

// The same section with its one detail taken out of the page body, so the sub-page walk is empty.
const NO_SUB = { ...manifestOf(), detailSchemas: {}, childPageSchemas: {},
  schemas: [{ pkg: "P", body: mainBody({}).replace(/details:\{[^}]*\}\}/, "details:{}")
    .replace('{operation:"insert",name:"R1",parentName:"T",values:{itemType:2}},', "") }] };
const RUN_NO_SUB = runMigration(NO_SUB);
const OPTS_NO_SUB = optsOf(NO_SUB);
check("minted: on a plan with NO sub-pages a declaration on `main` is still accepted — the valid-page list is never empty",
  () => {
    const d = tmp("mint-nosub");
    const set = syncTaskDir(d, RUN_NO_SUB, OPTS_NO_SUB);
    const main = set.tasks.find((t) => t.pageKey === "main" && t.writesTo === "page:main");
    const res = addTasks(d, RUN_NO_SUB, { ...DECL, pageKey: "main", writesTo: main?.writesTo }, OPTS_NO_SUB);
    return subPageNodes(RUN_NO_SUB).length === 0 && !!main && res.refused === false;
  }, () => { const d = tmp("mint-nosub-d"); const set = syncTaskDir(d, RUN_NO_SUB, OPTS_NO_SUB);
    const main = set.tasks.find((t) => t.pageKey === "main" && t.writesTo === "page:main");
    return { subPages: subPageNodes(RUN_NO_SUB).length, main: main?.writesTo,
      problems: addTasks(d, RUN_NO_SUB, { ...DECL, pageKey: "main", writesTo: main?.writesTo }, OPTS_NO_SUB).problems }; });

// THE `decisions:` MAP FOLLOWS ITS ROW, NOT ITS NUMBER. The file below was written when the plan had one row
// fewer above the decided one; the current plan puts that row back, so the decided deliverable moves from 1 to 2.
const shiftedDecision = (name) => {
  const d = tmp(name);
  const t = taskAt(syncTaskDir(d, RUN, OPTS), "main", "Page build");
  const f = taskFilePath(d, t.id);
  const lines = fs.readFileSync(f, "utf8").split("\n");
  const firstRow = lines.findIndex((l) => /^\|\s*\d+\s*\|/.test(l));
  const decidedLabel = parseTaskFile(fs.readFileSync(f, "utf8")).table[1].label;
  lines.splice(firstRow, 1);
  let n = 0;
  const shifted = lines.map((l) => (/^\|\s*\d+\s*\|/.test(l) ? l.replace(/^\|\s*\d+\s*\|/, `| ${++n} |`) : l)).join("\n");
  fs.writeFileSync(f, shifted.replace(/^decisions:.*$/m, "decisions: 1:D7"));
  syncTaskDir(d, RUN, OPTS);
  const back = parseTaskFile(fs.readFileSync(f, "utf8"));
  return { decidedLabel, map: String(back.meta.decisions || ""), row2: back.table[1]?.label };
};
check("decisions: an entry recorded against a row is re-keyed to that row's CURRENT number when the plan inserts a row above it — copied verbatim it would mark the inserted row as decided",
  () => { const r = shiftedDecision("decision-rekey"); return r.map.trim() === "2:D7" && r.row2 === r.decidedLabel; },
  () => shiftedDecision("decision-rekey-d"));

console.log("\n===== review round: the held-back boundary is reported, and the stamp fires only on an edit =====");
// A row the ledger settled by decision is not routed. Everything that decides that must also SAY it, or the row
// is dropped in silence.
const boundaryFolder = (name) => {
  const d = tmp(name);
  const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
  clearDepsOf(d, tgt.id, RUN, OPTS);
  const token = `tok-${tgt.id}`;
  startTask(d, tgt.id, RUN, { ...OPTS, dispatchToken: token }, null, AT(40));
  const f = taskFilePath(d, tgt.id);
  fs.writeFileSync(f, setOutcome(allBuilt(fs.readFileSync(f, "utf8")), 1, "not-applicable \u2014 approved boundary, per D1"));
  editFrontMatter(d, tgt.id, "agentNonce", token);
  const label = syncTaskDir(d, RUN, { ...OPTS, now: AT(41) }).tasks.find((t) => t.id === tgt.id).rows[0].label;
  const res = syncRepairDir(d, RUN, { "child:G1": { missing: 1, unverified: 0, complete: false,
    openRows: [openRow(1, label)] } }, OPTS);
  return { d, tgt, res };
};

check("boundary: a verify row on a deliverable the ledger closed `n-a` WITH A REASON opens no repair round",
  () => { const { res } = boundaryFolder("bnd-noround"); return res.written.length === 0 && res.boundaries.length === 1; },
  () => { const { res } = boundaryFolder("bnd-noround-d"); return { written: res.written.length, boundaries: res.boundaries.length }; });

check("boundary: and it is NAMED on the index, so the decision is confirmable rather than silently dropped",
  () => { const { d } = boundaryFolder("bnd-index"); return /a verify run re-opened/.test(readIndex(d)); },
  () => { const { d } = boundaryFolder("bnd-index-d"); return readIndex(d).split("## Attention")[1]?.slice(0, 400); });

check("boundary: rendering an index that carries one does not throw \u2014 the line is built on the same array as every other Attention line",
  () => { const { res } = boundaryFolder("bnd-render"); renderTaskIndex(res.set); return true; },
  () => { try { renderTaskIndex(boundaryFolder("bnd-render-d").res.set); return "no throw"; } catch (e) { return `${e.constructor.name}: ${e.message}`; } });

check("boundary (anti-vacuity): the SAME row recorded `not-built` instead DOES open a round \u2014 the reason is what buys the exemption",
  () => {
    const d = tmp("bnd-notbuilt");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    clearDepsOf(d, tgt.id, RUN, OPTS);
    startTask(d, tgt.id, RUN, { ...OPTS, dispatchToken: `tok-${tgt.id}` }, null, AT(40));
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, setOutcome(allBuilt(fs.readFileSync(f, "utf8")), 1, NOT_BUILT_BLOCKED));
    editFrontMatter(d, tgt.id, "agentNonce", `tok-${tgt.id}`);
    syncTaskDir(d, RUN, { ...OPTS, now: AT(41) });
    const res = syncRepairDir(d, RUN, {}, OPTS);
    return res.written.length === 1 && (res.boundaries || []).length === 0;
  }, "a not-built row must still route");

check("statusFrom: an agent filling its `Outcome` column is NOT an edit \u2014 the stamp answers one question, so filling cells and declaring a halt leave it alone",
  () => {
    const d = tmp("stamp-honest");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, allBuilt(fs.readFileSync(f, "utf8")));
    const first = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === tgt.id);
    return first.statusEdited === false && !/was edited after the engine wrote it/.test(readIndex(d));
  }, () => {
    const d = tmp("stamp-honest-d");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, allBuilt(fs.readFileSync(f, "utf8")));
    return { edited: syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === tgt.id).statusEdited };
  });

console.log("\n===== a hand-written table is read on its header, not on its heading =====");
// `## Notes` is the boundary. Everything before it is the task's body, and a table is a deliverables table when
// it carries a `#` column and an `Outcome` column - the heading above it decides nothing.
const HANDWRITTEN = ["---", "id: orch-rowhdr", "status: done", "declared: ", "origin: orchestrator",
  "pageKey: main", "group: Owner filter", "order: 3", "writesTo: page:main", "---", "",
  "# Owner filter", "", "| # | Row | Outcome |", "| --- | --- | --- |",
  "| 1 | The owner filter on the lookup | built |", `| 2 | The escape-dirty handler | ${NOT_BUILT_BLOCKED} |`,
  "", "## Notes", "", "blocked on a decision"].join("\n");
let handReadSeq = 0;
const handRead = (body) => {
  handReadSeq += 1;
  const d = tmp("rowhdr-" + handReadSeq);
  syncTaskDir(d, RUN, OPTS);
  fs.writeFileSync(path.join(d, "task-orch-rowhdr.md"), body);
  return syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === "orch-rowhdr");
};

check("header: a table headed `| # | Row | Outcome |` with NO `## Deliverables` heading is read - its rows parse and its status derives from the cells, rather than the whole file being written off over a heading word",
  () => {
    const t = handRead(HANDWRITTEN);
    return t.rows.length === 2 && t.rows[1].outcomeKind === "not-built" && t.status === "partial";
  }, () => { const t = handRead(HANDWRITTEN); return { rows: t?.rows.length, status: t?.status, kinds: t?.rows.map((r) => r.outcomeKind) }; });

check("header: and its unbuilt row reaches the gate like any other",
  () => notBuiltOpenItems([handRead(HANDWRITTEN)]).length === 1,
  () => notBuiltOpenItems([handRead(HANDWRITTEN)]));

check("header: a PROSE table above the real one does not win - the first header carrying an `Outcome` column is the deliverables table, and a hand-written body leading with `| # | Field | Type |` is read past",
  () => {
    const t = handRead(HANDWRITTEN.replace("| # | Row | Outcome |",
      ["| # | Field | Type |", "| --- | --- | --- |", "| 1 | Owner | Lookup |", "", "| # | Row | Outcome |"].join("\n")));
    return t.rows.length === 2 && t.status === "partial" && unreadableLedger([t]).length === 0;
  }, () => { const t = handRead(HANDWRITTEN.replace("| # | Row | Outcome |",
      ["| # | Field | Type |", "| --- | --- | --- |", "| 1 | Owner | Lookup |", "", "| # | Row | Outcome |"].join("\n")));
    return { rows: t?.rows.length, status: t?.status }; });

check("header (the guard it must not break): a table under `## Notes` is still NOT read - Notes are the agent's, and a table written there is not a deliverables table however it is headed",
  () => {
    const t = handRead(HANDWRITTEN.replace("# Owner filter\n\n| # | Row | Outcome |", "# Owner filter\n\n## Notes\n\n| # | Row | Outcome |"));
    return t.rows.length === 0;
  }, () => handRead(HANDWRITTEN.replace("# Owner filter\n\n| # | Row | Outcome |", "# Owner filter\n\n## Notes\n\n| # | Row | Outcome |")).rows.length);

check("header: a table with NO `Outcome` column is still unreadable - the alias is on the label column alone, and without cells there is nothing to derive",
  () => {
    const t = handRead(HANDWRITTEN.replace("| # | Row | Outcome |", "| # | Row | Closed by |")
      .replace("| --- | --- | --- |", "| --- | --- | --- |"));
    return t.rows.length === 0 && unreadableLedger([t]).length === 1;
  }, () => handRead(HANDWRITTEN.replace("| # | Row | Outcome |", "| # | Row | Closed by |")).rows.length);

console.log("\n===== a closing word over a table where NOTHING is accounted for =====");
// The last way a typed word could stand. `blocked`/`n/a` are declarations and unaffected; a legacy body carries
// no stamp, so its word still stands; what is refused is a closing word written over a current file whose every
// cell is empty.
const typedOverBlank = (word) => {
  const d = tmp("blank-" + word.replace("/", ""));
  const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
  const f = taskFilePath(d, tgt.id);
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^status: .*$/m, `status: ${word}`));
  return syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === tgt.id);
};

check("blank: a `done` typed over a table with NO cell filled computes `partial` — an unaccounted row is not a built one, and the stamp says the word did not come from the engine",
  () => typedOverBlank("done").status === "partial",
  () => ({ status: typedOverBlank("done").status, edited: typedOverBlank("done").statusEdited }));

check("blank: the run cannot close over it — `partial` counts as open everywhere. The individual rows are NOT named: the collector keeps its own \"nothing recorded anywhere\" guard, so the task blocks the verdict while its deliverables stay unnamed",
  () => { const t = typedOverBlank("done"); return t.status === "partial" && notBuiltOpenItems([t]).length === 0; },
  () => { const t = typedOverBlank("done"); return { status: t.status, rows: t.rows.length, named: notBuiltOpenItems([t]).length }; });

check("blank: a LEGACY body (no `declared:`, no `statusFrom:`) with the same empty column keeps its word — a folder written before the column existed is all-blank by nature",
  () => {
    const d = tmp("blank-legacy");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, asLegacyBody(fs.readFileSync(f, "utf8")).replace(/^status: .*$/m, "status: done"));
    return syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === tgt.id).status === "done";
  }, "a legacy file carries no stamp, so nothing says its word was typed");

check("blank: a task nobody has started is untouched — every `todo` task is all-blank, and the rule fires only over a CLOSING word",
  () => typedOverBlank("todo").status === "todo",
  () => typedOverBlank("todo").status);

check("blank: a DECLARED halt stands — `declared:` is read before the cells, so a declaration is never computed over",
  () => ["blocked"].every((w) => {
    const d = tmp("blank-decl-" + w.replace("/", ""));
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    editFrontMatter(d, tgt.id, "declared", w);
    return syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === tgt.id).status === w;
  }), "a declaration in its own field must stand over an empty column");

check("blank: a declarable word TYPED into `status:` is still read as a declaration — the engine only writes `blocked`/`n/a` there alongside a matching `declared:`, so one that does not match its stamp came from an agent and must keep halting",
  () => ["blocked"].every((w) => typedOverBlank(w).status === w),
  () => ["blocked"].map((w) => `${w}->${typedOverBlank(w).status}`));


console.log("\n===== one reader: every path derives the same word for one folder =====");
// `edited` is the input a caller can silently omit, and two readers that disagree about it derive two words.
check("one reader: `readTaskDir` and the merged path agree on a typed close over an all-blank table — the flag is derived the same way at every call site, so the folder has one answer",
  () => {
    const d = tmp("one-word");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^status: .*$/m, "status: done"));
    const read = readTaskDir(d).find((t) => t.id === tgt.id);
    const merged = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === tgt.id);
    return read.status === "partial" && merged.status === "partial";
  }, () => {
    const d = tmp("one-word-d");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^status: .*$/m, "status: done"));
    return { read: readTaskDir(d).find((t) => t.id === tgt.id).status,
      merged: syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === tgt.id).status };
  });

check("stamp: a file that never had one ACQUIRES it the first time the engine writes its status — without that, the engine keeps writing the word while every edit to it stays undetectable",
  () => {
    const d = tmp("stamp-acquire");
    const body = ["---", "id: orch-nostamp", "status: todo", "origin: orchestrator", "pageKey: main",
      "group: Legacy note", "order: 3", "writesTo: page:main", "---", "", "# Legacy note", "",
      "| # | Deliverable | Outcome |", "| --- | --- | --- |", "| 1 | A row | built |", "", "## Notes", "", "x"];
    syncTaskDir(d, RUN, OPTS);
    const f = path.join(d, "task-orch-nostamp.md");
    fs.writeFileSync(f, body.join("\n"));
    syncTaskDir(d, RUN, OPTS);
    const after = fs.readFileSync(f, "utf8");
    return /^statusFrom: \S+$/m.test(after) && /^status: done$/m.test(after);
  }, () => {
    const d = tmp("stamp-acquire-d");
    syncTaskDir(d, RUN, OPTS);
    const f = path.join(d, "task-orch-nostamp.md");
    fs.writeFileSync(f, ["---", "id: orch-nostamp", "status: todo", "origin: orchestrator", "pageKey: main",
      "group: Legacy note", "order: 3", "writesTo: page:main", "---", "", "# Legacy note", "",
      "| # | Deliverable | Outcome |", "| --- | --- | --- |", "| 1 | A row | built |", "", "## Notes", "", "x"].join("\n"));
    syncTaskDir(d, RUN, OPTS);
    return fs.readFileSync(f, "utf8").split("\n").slice(0, 6).join(" / ");
  });

check("add: `dependsOn` naming a task the folder does not have is REFUSED — the minted task would sit behind a gate that never closes and `--start` would refuse it for ever",
  () => {
    const d = tmp("add-badstep");
    syncTaskDir(d, RUN, OPTS);
    const res = addTasks(d, RUN, { ...DECL, dependsOn: ["nosuchtask"] }, OPTS);
    return res.refused === true && res.problems.some((x) => /no task in this folder has/.test(x));
  }, () => { const d = tmp("add-badstep-d"); syncTaskDir(d, RUN, OPTS);
    return addTasks(d, RUN, { ...DECL, dependsOn: ["nosuchtask"] }, OPTS).problems; });

check("add: a valid `dependsOn` is carried into the minted file, so a declared corrective task can be ordered behind a real one",
  () => {
    const d = tmp("add-step");
    const first = syncTaskDir(d, RUN, OPTS);
    const dep = first.tasks[1].id;
    const res = addTasks(d, RUN, { ...DECL, dependsOn: [dep] }, OPTS);
    return !res.refused && res.written[0].dependsOn.includes(dep)
      && new RegExp(`^dependsOn: .*${dep}`, "m").test(fs.readFileSync(path.join(d, res.written[0].file), "utf8"));
  }, () => { const d = tmp("add-step-d"); const first = syncTaskDir(d, RUN, OPTS);
    const res = addTasks(d, RUN, { ...DECL, dependsOn: [first.tasks[1].id] }, OPTS);
    return res.refused ? res.problems : res.written[0].dependsOn; });

console.log("\n===== a halt survives the pass that honours it =====");
// A declaration promoted out of `status:` has to be WRITTEN into its own field. The stamp the engine refreshes on
// that same write is the only evidence the word was typed, so a promotion that is not persisted lasts one pass.
const haltedRepair = (name, word) => {
  const d = tmp(name);
  const first = syncTaskDir(d, RUN, OPTS);
  const tgt = taskAt(first, "child:G1", "Quality gates");
  clearDepsOf(d, tgt.id, RUN, OPTS);
  const token = `tok-${tgt.id}`;
  startTask(d, tgt.id, RUN, { ...OPTS, dispatchToken: token }, null, AT(40));
  const f = taskFilePath(d, tgt.id);
  fs.writeFileSync(f, setOutcome(allBuilt(fs.readFileSync(f, "utf8")), 1, NOT_BUILT_BLOCKED));
  editFrontMatter(d, tgt.id, "agentNonce", token);
  syncTaskDir(d, RUN, { ...OPTS, now: AT(41) });
  const rep = syncRepairDir(d, RUN, {}, OPTS).written[0];
  // Its agent ACCOUNTS for every row and then types the halt into the engine's field instead of its own. The
  // filled cells are what make this reproduce: with them blank the carried word alone would keep the halt.
  const rf = taskFilePath(d, rep.id);
  let rtext = fs.readFileSync(rf, "utf8");
  for (let i = 1; i <= rowCount(rtext); i++) rtext = setOutcome(rtext, i, NOT_BUILT_BLOCKED);
  fs.writeFileSync(rf, rtext);
  editFrontMatter(d, rep.id, "status", word);
  const pass1 = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === rep.id).status;
  const pass2 = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === rep.id).status;
  return { d, rep, pass1, pass2, file: fs.readFileSync(taskFilePath(d, rep.id), "utf8") };
};

for (const word of ["blocked"]) {
  check(`halt: \`status: ${word}\` typed on an ADOPTED file survives the pass that honours it — the promotion is written into \`declared:\`, so the re-stamp that removes the evidence cannot drop the halt`,
    () => { const r = haltedRepair("halt-" + word.replace("/", ""), word); return r.pass1 === word && r.pass2 === word; },
    () => { const r = haltedRepair("halt-d-" + word.replace("/", ""), word); return { pass1: r.pass1, pass2: r.pass2 }; });
}

check("halt: and the word is in `declared:` on disk afterwards — that field is what makes it stick, and the body is otherwise untouched",
  () => {
    const r = haltedRepair("halt-ondisk", "blocked");
    return /^declared: blocked$/m.test(r.file) && /^status: blocked$/m.test(r.file)
      && /not-built/.test(r.file);
  }, () => haltedRepair("halt-ondisk-d", "blocked").file.split("\n").slice(0, 8).join(" / "));

check("re-open: the documented remedy raises NO edit warning — clearing the cells and setting `status: todo` resolves to a lifecycle word, which is the engine's own, not a verdict typed over its rows",
  () => {
    const d = tmp("reopen-clean");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, allBuilt(fs.readFileSync(f, "utf8")));
    syncTaskDir(d, RUN, OPTS);
    // The remedy SKILL.md prescribes: clear the cells, then re-open.
    const cleared = fs.readFileSync(f, "utf8").split("\n")
      .map((l) => (/^\|\s*\d+\s*\|/.test(l) ? l.replace(/\| built \|$/, "| |") : l)).join("\n");
    fs.writeFileSync(f, cleared.replace(/^status: .*$/m, "status: todo"));
    const t = syncTaskDir(d, RUN, OPTS).tasks.find((x) => x.id === tgt.id);
    return t.status === "todo" && !/was edited after the engine wrote it/.test(readIndex(d));
  }, () => {
    const d = tmp("reopen-clean-d");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, allBuilt(fs.readFileSync(f, "utf8")));
    syncTaskDir(d, RUN, OPTS);
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^status: .*$/m, "status: todo"));
    const t = syncTaskDir(d, RUN, OPTS).tasks.find((x) => x.id === tgt.id);
    return { status: t.status, warned: /was edited after the engine wrote it/.test(readIndex(d)) };
  });

check("re-open (anti-vacuity): a CLOSING word typed over the same file IS still warned about",
  () => {
    const d = tmp("reopen-closing");
    const tgt = taskAt(syncTaskDir(d, RUN, OPTS), "child:G1", "Quality gates");
    const f = taskFilePath(d, tgt.id);
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^status: .*$/m, "status: done"));
    syncTaskDir(d, RUN, OPTS);
    return /was edited after the engine wrote it/.test(readIndex(d));
  }, "the warning must still fire where the word is a verdict");

console.log("\n===== `partial` on the index, the progress block and the gates =====");
{
  const dir = tmp("partial");
  const first = syncTaskDir(dir, RUN, OPTS);
  const target = taskAt(first, "child:G1", "Quality gates");
  const p = path.join(dir, target.file);
  fs.writeFileSync(p, setOutcome(allBuilt(fs.readFileSync(p, "utf8")), 1, "not-built — needs-decision"));
  const second = syncTaskDir(dir, RUN, OPTS);
  const idx = readIndex(dir);
  const back = second.tasks.find((t) => t.id === target.id);

  check("syncTaskDir: the computed `partial` is WRITTEN BACK into the front matter — the next reader of that file, and any tool that only greps `status:`, sees the computed value rather than what the agent last typed",
    () => back.status === "partial" && /status: partial/.test(fs.readFileSync(p, "utf8")),
    () => fs.readFileSync(p, "utf8").split("\n").slice(0, 4));

  // Two filed gate rows of different pages differ only in the id they name at the end, and the collapsed run puts
  // them in ONE task.
  const twins = (() => {
    const d = tmp("partial-twins");
    const opts = checklistOpts(MANIFEST);
    const whole = syncTaskDir(d, RUN, opts).tasks.find((t) => t.artifact === ARTIFACT_WHOLE);
    const at = whole.rows.map((r, i) => [r, i + 1]).filter(([r]) => r.deliverableId === "quality:ran").map(([, n]) => n);
    const fp = path.join(d, whole.file);
    fs.writeFileSync(fp, setOutcome(allBuilt(fs.readFileSync(fp, "utf8")), at[0], "not-built — needs-decision"));
    const rows = syncTaskDir(d, RUN, opts).tasks.find((t) => t.id === whole.id).rows;
    return { at, rows: at.map((n) => rows[n - 1]) };
  })();
  check("two deliverables of ONE task that share a long common prefix keep SEPARATE outcomes — two pages' filed `Quality gates` rows differ only in the id they name at the end, and filing both under a truncated key would let the second silently overwrite the first",
    () => {
      const [a, b] = twins.rows;
      return twins.at.length >= 2 && a.label.slice(0, 60) === b.label.slice(0, 60)
        && a.outcomeKind === "not-built" && b.outcomeKind === "built";
    }, () => ({ at: twins.at, kinds: twins.rows.map((r) => r?.outcomeKind) }));

  check("the index counts `partial` in its OWN bucket and NOT as done — a run with unbuilt deliverables that reads `Done: 9 · Open: 0` has told the reader the opposite of the truth",
    () => /\*\*⚠ Partial:\*\* 1/.test(idx) && !/\*\*Done:\*\* 1 /.test(idx) && /◐ partial/.test(idx),
    () => idx.split("\n").slice(0, 4));

  check("the index Attention section names the unbuilt DELIVERABLE, its cause and where the detail is — the file that recorded it is where the reason lives, so the line points there rather than repeating prose",
    () => /## Attention/.test(idx) && /row 1 — \*\*not built\*\*/.test(idx)
      && /needs-decision/.test(idx) && /`## Notes`/.test(idx),
    () => idx.slice(idx.indexOf("## Attention")).split("\n").slice(0, 6));

  check("the progress block — the one surface a watching user reads while the run happens — carries the partial count AND names each unbuilt row, because that is the boundary the two lost filters died at",
    () => {
      const prog = renderProgress(second, dir);
      // …and says what the row is waiting on: only `blocked` is routed, a `needs-decision` row waits for
      // `--decide D<N> [--build|--wont-do|--postponed]`.
      return /⚠ partial 1/.test(prog) && /⚠ NOT BUILT — 1 deliverable/.test(prog)
        && /a decision settles it, not a re-run: `--decide D<N> \[--build\|--wont-do\|--postponed\]`/.test(prog)
        && !/not re-dispatched/.test(prog);
    }, () => renderProgress(second, dir));

  check("a `partial` task with NO `agentNonce` is named by the nonce audit exactly as a `done` one is — it is a task that stopped claiming work was done by somebody, and a closed state the audit skips is the cheapest way past the one-sub-agent contract",
    // Scoped to the audit LINE: every task file is also listed in the index table above, so a whole-document
    // search passes whether the audit named it or not.
    () => {
      const line = readIndex(dir).split("\n").find((l) => /with NO `agentNonce`/.test(l)) || "";
      return line.includes(target.file);
    }, () => readIndex(dir).split("\n").filter((l) => /agentNonce/.test(l)));

  const todoCount = (set, d) => Number(/todo (\d+)/.exec(renderProgress(set, d))?.[1]);
  check("a `partial` task leaves the OPEN set — it is settled, so it stops being counted as `todo` and its weight leaves the remaining-minutes forecast. Counted as open it quotes a queue deeper and a run longer than they are",
    () => todoCount(second, dir) === todoCount(first, dir) - 1,
    () => ({ beforePartial: todoCount(first, dir), afterPartial: todoCount(second, dir) }));

  check("`partial` RELEASES the tasks that depend on it — it holds up calling the run complete, not the queue. A state that halted dependents is exactly the state agents avoided by writing `done`",
    // Built on its OWN folder around `Page build`: the `Quality gates` task this block otherwise uses is a leaf,
    // so a release asserted over it asserts nothing. The source is dispatched and signed so the only thing that
    // could refuse the dependent is the dependency rule under test.
    () => {
      const d = tmp("partial-releases");
      const s1 = syncTaskDir(d, RUN, OPTS);
      const src = taskAt(s1, "child:G1", "Page build");
      const dependent = s1.tasks.find((t) => (t.dependsOn || []).includes(src.id));
      if (!dependent) return false;
      clearDepsOf(d, src.id, RUN, OPTS);
      const token = `tok-${src.id}`;
      startTask(d, src.id, RUN, { ...OPTS, dispatchToken: token }, null, AT(80));
      const fp = taskFilePath(d, src.id);
      fs.writeFileSync(fp, setOutcome(allBuilt(fs.readFileSync(fp, "utf8")), 1, "not-built — needs-decision"));
      editFrontMatter(d, src.id, "agentNonce", token);
      const s2 = syncTaskDir(d, RUN, { ...OPTS, now: AT(81) });
      if (s2.tasks.find((t) => t.id === src.id).status !== "partial") return false;
      const res = startTask(d, dependent.id, RUN, { ...OPTS, dispatchToken: "tok-dep" }, null, AT(82));
      return !!res.started && !res.blockedByDeps;
    }, "a `partial` dependency must not refuse the dispatch of what waits on it");

  check("a `partial` task is still held to the DISPATCH gate — it was worked and finished, so it must carry a dispatch record exactly as a `done` one does; exempting it would make `partial` the new way to close a task nobody was sent out for",
    () => dispatchAudit(readTaskDir(dir), dir).never.some((t) => t.id === target.id),
    () => dispatchAudit(readTaskDir(dir), dir).never.map((t) => t.id));

  check("readTaskDir RE-COMPUTES the status off the file's own cells — a `partial` edited back to `done` by hand is still `partial` to the read-only path, so the gate cannot be cleared with a text editor",
    () => {
      const tampered = fs.readFileSync(p, "utf8").replace("status: partial", "status: done");
      fs.writeFileSync(p, tampered);
      const seen = readTaskDir(dir).find((t) => t.id === target.id);
      return seen.status === "partial" && seen.recordedStatus === "done";
    }, () => readTaskDir(dir).find((t) => t.id === target.id));
}


console.log("\n===== end to end through the CLI: the run FAILS and the list is generated, not summarised =====");
{
  const cliT = cliApproved;
  const dP = path.join(tmp("notbuilt-cli"), "build-tasks");
  cliT(["--tasks", dP], MANIFEST);
  const victim = readTaskDir(dP).find((t) => t.rows.length >= 2);
  const vf = path.join(dP, victim.file);
  let text = fs.readFileSync(vf, "utf8");
  let seen = 0;
  text = text.split("\n").map((line) => {
    const cells = line.split(/(?<!\\)\|/);
    if (cells.length < 7 || !/^\s*\d+\s*$/.test(cells[1])) return line;
    seen++;
    // TWO rows on ONE page — the shape the incident had. One unbuilt row can be named by a list that cannot
    // count, and a gate that reports one deliverable while two are open is the failure being replaced.
    cells[5] = seen <= 2 ? " not-built — blocked " : " built ";
    return cells.join("|");
  }).join("\n");
  fs.writeFileSync(vf, text);
  const run = cliT(["--tasks", dP], MANIFEST);

  check("CLI: a folder holding an unbuilt deliverable exits 2 — the run cannot report success over work its own agent recorded as not done",
    run.status === 2, () => ({ status: run.status, stderr: run.stderr.slice(0, 400) }));

  check("CLI: the failure names EVERY unbuilt deliverable, its task and its cause on stderr, and says what the cause means — this is the text that replaces a summary composed from memory, which is where the two filters were lost",
    () => /⛔ NOT BUILT — 2 deliverable\(s\)/.test(run.stderr) && run.stderr.includes(victim.file)
      && /row 1 —/.test(run.stderr) && /row 2 —/.test(run.stderr)
      && /blocked: the stand or a service was unreachable/.test(run.stderr),
    () => run.stderr.slice(-900));

  // The command it names has to be one a run with pages still unbuilt can take: `--verify` needs a `--built`
  // payload for every page, `--route` needs none.
  check("CLI: the report names the ONE command that routes these rows — `--tasks <dir> --route`, which needs no `--built` payload — warns off hand-writing a repair file, and names PARKED as where the routing ends",
    () => /--tasks <dir> --route` to open a repair/.test(run.stderr)
      && !/`--verify --tasks <dir>` to open a repair round/.test(run.stderr)
      && /Do NOT hand-write a repair file/.test(run.stderr)
      && /PARKED and will not get another/.test(run.stderr),
    () => run.stderr.slice(-700));

  check("CLI: the task FOLDER and the index are still written — the run failed, the slice did not, so the record of what was built is not withheld as a punishment",
    () => fs.existsSync(path.join(dP, TASK_INDEX_FILE)) && /⚠ Partial:/.test(readIndex(dP))
      && fs.readFileSync(vf, "utf8").includes("status: partial"),
    () => readIndex(dP).split("\n").slice(0, 4));

  // THE REPAIR-MODE LEG OF THE SAME GATE. `--tasks` alone routes nothing, so the row above fails the run; the
  // pairing below is the command that routes it. Asserted through the CLI because the wiring between
  // `runRepairMode`, `partialGateFailure` and `notReady` lives there and nowhere else — a flag folded into the
  // wrong variable, or an exit code not surfaced, is invisible to every in-process test.
  const baseR = tmp("notbuilt-repair");
  const dR = path.join(baseR, "build-tasks");
  cliT(["--tasks", dR], MANIFEST);
  // Dispatched and signed the way a real run closes a task (`--start` → token → nonce). Required: the repair leg
  // checks the ledger BEFORE it schedules anything, so a folder that fails the dispatch gate writes no repair
  // task at all — and a test that skipped this would assert the refusal, not the routing.
  const closeAllViaCli = (dir) => {
    for (;;) {
      const tasks = readTaskDir(dir);
      const next = tasks.find((t) => t.status === "todo" && (t.dependsOn || []).every((d) => {
        const dep = tasks.find((x) => x.id === d);
        return !dep || dep.status === "done" || dep.status === "not-applicable";
      }));
      if (!next) break;
      const started = cliT(["--tasks", dir, "--start", next.id], MANIFEST);
      closeCells(dir, next.id);
      editFrontMatter(dir, next.id, "agentNonce", /DISPATCH TOKEN for `[^`]+`: (\S+)/.exec(started.stdout || "")?.[1] || "");
      cliT(["--tasks", dir], MANIFEST);
    }
  };
  closeAllViaCli(dR);
  const vic = readTaskDir(dR).find((t) => t.rows.length >= 2);
  const vfR = path.join(dR, vic.file);
  fs.writeFileSync(vfR, setOutcome(allBuilt(fs.readFileSync(vfR, "utf8")), 1, NOT_BUILT_BLOCKED));
  const unrouted = cliT(["--tasks", dR], MANIFEST);
  const builtR = path.join(baseR, "built.json");
  fs.writeFileSync(builtR, JSON.stringify({ pages: {} }));
  const routed = cliT(["--verify", "--built", builtR, "--tasks", dR], MANIFEST);
  // Read off the FILES, not off a return value: both legs below are asserting that the round reached the folder.
  const repairFilesIn = (dir) => fs.readdirSync(dir).filter((f) => f.startsWith("task-repair-"));
  const repairCausesIn = (dir) => repairFilesIn(dir)
    .map((f) => parseTaskFile(fs.readFileSync(path.join(dir, f), "utf8")).meta.cause);
  const repairCause = repairCausesIn(dR);

  check("CLI (anti-vacuity): the same folder DOES fail `--tasks` first — otherwise the pairing below could be routing nothing and the two checks would agree for no reason",
    () => unrouted.status === 2 && /⛔ NOT BUILT/.test(unrouted.stderr || ""),
    () => ({ status: unrouted.status, stderr: (unrouted.stderr || "").slice(-500) }));

  check("CLI `--verify --tasks`: the unbuilt row is ROUTED — a repair task keyed `not-built:<kind>` is written for it, which is exactly the command the `--tasks` failure told the user to run",
    () => repairCause.some((c) => String(c).startsWith("not-built:")),
    () => ({ status: routed.status, causes: repairCause, stdout: (routed.stdout || "").slice(-700) }));

  check("CLI `--verify --tasks`: once routed, the row is NOT an unrouted NOT BUILT failure — the gate reads folder state, so the row that failed `--tasks` is somebody's open work here instead of a second identical refusal. This is the only test that drives `runRepairMode`'s gate wiring end to end",
    () => !/⛔ NOT BUILT/.test(routed.stderr || ""),
    () => (routed.stderr || "").slice(-700));

  // ---- `--route`: THE SAME ROUND, WITHOUT A `--built` PAYLOAD ------------------------------------------------
  // The leg above routes only from a verify run, which needs every page built. This one routes the same rows off
  // the folder alone, so a run still building pages can clear the gate that names them.
  const baseO = tmp("notbuilt-route");
  const dO = path.join(baseO, "build-tasks");
  cliT(["--tasks", dO], MANIFEST);
  closeAllViaCli(dO);
  const vicO = readTaskDir(dO).find((t) => t.rows.length >= 2);
  const vfO = path.join(dO, vicO.file);
  fs.writeFileSync(vfO, setOutcome(allBuilt(fs.readFileSync(vfO, "utf8")), 1, NOT_BUILT_BLOCKED));
  const unroutedO = cliT(["--tasks", dO], MANIFEST);
  {
    // The SAME folder state the routed run below opens a round on, with decisions.md approving an EARLIER plan
    // version: `--route` schedules sub-agents too, so it writes nothing for a plan nobody approved at this version.
    const baseU = path.join(tmp("notbuilt-route-unapproved"), "mig");
    fs.cpSync(baseO, baseU, { recursive: true });
    const dU = path.join(baseU, "build-tasks");
    fs.writeFileSync(path.join(baseU, "decisions.md"),
      "# Decisions And Approvals\n\n## Plan approved\n- Approved by: user\n- Plan version: `plan-000000000000`\n");
    const snap = () => fs.readdirSync(baseU, { recursive: true }).sort()
      .filter((f) => fs.statSync(path.join(baseU, f)).isFile()).map((f) => [f, fs.readFileSync(path.join(baseU, f), "utf8")]);
    const before = snap();
    const refusedRoute = cliUnapproved(["--tasks", dU, "--route"], MANIFEST);
    check("approval gate T5 (R1): `--tasks --route` over a folder whose plan version is not approved exits 2, writes NO repair task and leaves every file of the migration folder byte-identical",
      () => refusedRoute.status === 2 && /NOTHING WRITTEN — no repair tasks for a plan that is not approved/.test(refusedRoute.stdout || "")
        && repairFilesIn(dU).length === 0 && JSON.stringify(snap()) === JSON.stringify(before),
      () => ({ status: refusedRoute.status, stdout: (refusedRoute.stdout || "").slice(0, 600), repair: repairFilesIn(dU) }));
    check("approval gate T5 (R2): the `--route` refusal names the version decisions.md approves and the version this manifest renders",
      () => (refusedRoute.stdout || "").includes("`plan-000000000000`") && (refusedRoute.stdout || "").includes(`\`${RUN.planVersion}\``),
      () => refusedRoute.stdout);
    fs.rmSync(path.dirname(baseU), { recursive: true, force: true });
  }
  {
    // A plan with GAPS and no approval of its version: the gaps refusal answers, not the approval one — approving
    // a plan that cannot be built would send the operator the wrong way. Gaps are checked before approval.
    const gapped = { ...MANIFEST, seed: [{ pkg: "BaseModulePageV2", body: 'define("BaseModulePageV2",[],function(){return{diff:[{operation:"insert",name:"ProfileContainer",values:{itemType:15}},{operation:"insert",name:"Tabs",values:{itemType:15}}],methods:{init:function(){return 1;}}};});' }] };
    const baseG = path.join(tmp("notbuilt-route-gapped"), "mig");
    fs.cpSync(baseO, baseG, { recursive: true });
    const dG = path.join(baseG, "build-tasks");
    fs.writeFileSync(path.join(baseG, "decisions.md"),
      "# Decisions And Approvals\n\n## Plan approved\n- Approved by: user\n- Plan version: `plan-000000000000`\n");
    const snap = () => fs.readdirSync(baseG, { recursive: true }).sort()
      .filter((f) => fs.statSync(path.join(baseG, f)).isFile()).map((f) => [f, fs.readFileSync(path.join(baseG, f), "utf8")]);
    const before = snap();
    const gappedRoute = cliUnapproved(["--tasks", dG, "--route"], gapped);
    check("approval gate (R5): `--tasks --route` on a plan with gaps and no matching approval exits 2 with the PLAN-level gaps refusal, never the not-approved one, and leaves every file of the migration folder byte-identical",
      () => gappedRoute.status === 2 && /this run has PLAN-level gaps/.test(gappedRoute.stdout || "")
        && !/not approved/.test(gappedRoute.stdout || "")
        && repairFilesIn(dG).length === 0 && JSON.stringify(snap()) === JSON.stringify(before),
      () => ({ status: gappedRoute.status, stdout: (gappedRoute.stdout || "").slice(0, 600), repair: repairFilesIn(dG) }));
    fs.rmSync(path.dirname(baseG), { recursive: true, force: true });
  }
  const route = cliT(["--tasks", dO, "--route"], MANIFEST);
  const routeCauses = repairCausesIn(dO);

  check("CLI (anti-vacuity): the folder DOES fail `--tasks` before `--route` runs — otherwise the routing below could be routing nothing",
    () => unroutedO.status === 2 && /⛔ NOT BUILT/.test(unroutedO.stderr || ""),
    () => ({ status: unroutedO.status, stderr: (unroutedO.stderr || "").slice(-400) }));

  check("CLI `--tasks --route`: the unbuilt row is routed with NO `--built` payload and no verify run — same repair machinery, keyed `not-built:<kind>`, reachable by a run that still has pages left to build",
    () => routeCauses.some((c) => String(c).startsWith("not-built:")),
    () => ({ status: route.status, causes: routeCauses, stdout: (route.stdout || "").slice(-700) }));

  check("CLI `--tasks --route`: once routed the row is somebody's open work, so the unrouted-NOT-BUILT gate stops firing — the same folder state the `--verify` leg produces, reached without one",
    () => !/⛔ NOT BUILT/.test(route.stderr || ""),
    () => ({ status: route.status, stderr: (route.stderr || "").slice(-700) }));

  check("CLI `--tasks --route`: the report says the rows came from a BUILD agent, not from a verify run — a sub-agent handed the repair task acts differently on 'the verifier could not find it' than on 'the agent wrote down that they did not build it'",
    () => /recorded as NOT BUILT, merged by \(page, cause\)/.test(route.stdout || "")
      && !/the open rows of THIS verify run/.test(route.stdout || ""),
    () => (route.stdout || "").slice(-700));

  check("CLI `--tasks --route`: it prints the progress block, which is what the orchestrator pastes after a status change — routing IS a status change, and a mode that changed the folder silently would leave the chat's count behind the folder's",
    () => /--- progress ---/.test(route.stdout || "") && /dispatched \d+ of \d+/.test(route.stdout || ""),
    () => (route.stdout || "").slice(-500));

  check("CLI `--route` with nothing to route: a second run writes no new round and says so, rather than manufacturing one — a round is an ATTEMPT, and re-routing an unchanged folder would burn the cap with nobody having run",
    () => {
      const again = cliT(["--tasks", dO, "--route"], MANIFEST);
      return repairFilesIn(dO).length === routeCauses.length && /already have an OPEN repair task/.test(again.stdout || "");
    },
    () => (cliT(["--tasks", dO, "--route"], MANIFEST).stdout || "").slice(-600));

  // The flag is refused rather than ignored wherever it would silently do nothing or do two things at once.
  for (const [why, args] of [
    ["without `--tasks <dir>` there is no folder to open a round in", ["--route"]],
    ["`--verify --tasks` already routes these rows, and `--route` beside it would claim a second, different round", ["--verify", "--built", builtR, "--tasks", dO, "--route"]],
    ["`--start` marks a task for dispatch; routing SCHEDULES one, and one call doing both cannot say which task the printed token belongs to", ["--tasks", dO, "--route", "--start", "x"]],
    ["`--split` CUTS a folder; `--route` opens a round in one already cut, reading the split frozen inside it", ["--tasks", dO, "--route", "--split", "./split.json"]],
  ]) {
    check(`CLI: \`--route\` is REFUSED, not ignored — ${why}`,
      () => { const r = cliT(args, MANIFEST); return r.status === 1 && /migrate\.mjs: `--route`|`--route`/.test(r.stderr || ""); },
      () => { const r = cliT(args, MANIFEST); return { status: r.status, stderr: (r.stderr || "").slice(0, 400) }; });
  }

  // A clean folder must not trip the gate.
  const dOk = path.join(tmp("notbuilt-cli-ok"), "build-tasks");
  const ok = cliT(["--tasks", dOk], MANIFEST);
  check("CLI (no false positive): a folder with no outcomes recorded anywhere does NOT trip the gate — every folder written before this existed is in that shape, and a gate that fires on all of them is a gate nobody keeps",
    ok.status === 0 && !/NOT BUILT/.test(ok.stderr), () => ({ status: ok.status, stderr: ok.stderr.slice(0, 300) }));
}


console.log("\n===== review fixes: mid-flight, n-a, drift remedy, escaped pipes =====");

check("MID-FLIGHT: a `not-built` cell recorded while other rows are still blank leaves the task `in-progress` — the agent fills cells as it goes, so settling there would stop the clock, release dependents and demand a dispatch record from a sub-agent still running",
  () => {
    let t = renderTaskFile(SAMPLE, SET).replace("status: todo", "status: in-progress");
    t = setOutcome(t, 1, "built");
    t = setOutcome(t, 2, NOT_BUILT_BLOCKED);
    const m = mergeTaskSet({ ...SET, tasks: [SAMPLE] }, [{ file: SAMPLE.file, ...parseTaskFile(t) }]).tasks[0];
    return SAMPLE.rows.length > 2 && m.status === "in-progress" && notBuiltRows([m]).length === 0;
  }, () => {
    let t = renderTaskFile(SAMPLE, SET).replace("status: todo", "status: in-progress");
    t = setOutcome(setOutcome(t, 1, "built"), 2, NOT_BUILT_BLOCKED);
    return mergeTaskSet({ ...SET, tasks: [SAMPLE] }, [{ file: SAMPLE.file, ...parseTaskFile(t) }]).tasks[0].status;
  });

check("MID-FLIGHT: once the LAST blank cell is filled the same `not-built` computes `partial` — the reorder must not disable the feature, only defer it until the task is actually accounted for",
  () => {
    let t = allBuilt(renderTaskFile(SAMPLE, SET)).replace("status: todo", "status: in-progress");
    t = setOutcome(t, 2, NOT_BUILT_BLOCKED);
    const m = mergeTaskSet({ ...SET, tasks: [SAMPLE] }, [{ file: SAMPLE.file, ...parseTaskFile(t) }]).tasks[0];
    return m.status === "partial" && notBuiltRows([m]).length === 1;
  }, () => {
    let t = allBuilt(renderTaskFile(SAMPLE, SET)).replace("status: todo", "status: in-progress");
    return mergeTaskSet({ ...SET, tasks: [SAMPLE] }, [{ file: SAMPLE.file, ...parseTaskFile(setOutcome(t, 2, NOT_BUILT_BLOCKED)) }]).tasks[0].status;
  });

check("`n-a` WITHOUT a reason counts as `not-built` — a row closed without being built and without a reason is a self-certified skip, and it must not compute `done` the way the task-level `n/a` must carry a reason to skip its dispatch record",
  () => {
    let t = renderTaskFile(SAMPLE, SET);
    for (let i = 1; i <= SAMPLE.rows.length; i++) t = setOutcome(t, i, "not-applicable");
    const m = mergeTaskSet({ ...SET, tasks: [SAMPLE] }, [{ file: SAMPLE.file, ...parseTaskFile(t) }]).tasks[0];
    return m.status === "partial" && notBuiltRows([m]).length === SAMPLE.rows.length;
  }, () => {
    let t = renderTaskFile(SAMPLE, SET);
    for (let i = 1; i <= SAMPLE.rows.length; i++) t = setOutcome(t, i, "not-applicable");
    return mergeTaskSet({ ...SET, tasks: [SAMPLE] }, [{ file: SAMPLE.file, ...parseTaskFile(t) }]).tasks[0].status;
  });

check("`n-a` WITH a reason closes its row, but on a row the plan did not mark N/A it is named on Attention — the plan's own boundaries are approved and silent; an agent asserting one is a claim someone should see",
  () => {
    let t = allBuilt(renderTaskFile(SAMPLE, SET));
    t = setOutcome(t, 1, "not-applicable — no Freedom analog, confirmed with the user");
    const set = mergeTaskSet({ ...SET, tasks: [SAMPLE] }, [{ file: SAMPLE.file, ...parseTaskFile(t) }]);
    const m = set.tasks[0];
    const idx = renderTaskIndex(set);
    return m.status === "done" && !SAMPLE.rows[0].na
      && assertedBoundaryRows([m]).length === 1
      && /recorded `not-applicable` on a row the plan did NOT mark/.test(idx);
  }, () => {
    let t = setOutcome(allBuilt(renderTaskFile(SAMPLE, SET)), 1, "not-applicable — no Freedom analog, confirmed with the user");
    return mergeTaskSet({ ...SET, tasks: [SAMPLE] }, [{ file: SAMPLE.file, ...parseTaskFile(t) }]).tasks[0].status;
  });

check("a drifted `partial` is NOT told to re-open as `status: todo` — the status is computed, so a hand-set `todo` recomputes straight back; the remedy names the cells and `rowsDigest:` instead",
  () => {
    const drifted = { ...SAMPLE, status: "partial", drifted: true, file: SAMPLE.file };
    const idx = renderTaskIndex({ ...SET, tasks: [drifted] });
    return /Re-opening it as `status: todo` will NOT clear this/.test(idx)
      && !/This clears when the task is\s+re-opened/.test(idx.slice(idx.indexOf("computes `partial`")));
  }, () => renderTaskIndex({ ...SET, tasks: [{ ...SAMPLE, status: "partial", drifted: true }] }).slice(-400));

check("a `|` in a Classic caption does not shift the Outcome cell — deliverable labels are customer captions, and the column is read back by position, so an unescaped pipe would truncate the label and read the outcome out of the wrong cell",
  () => {
    const piped = { ...SAMPLE, rows: [{ ...SAMPLE.rows[0], label: "Caption A | B" }, ...SAMPLE.rows.slice(1)] };
    const t = setOutcome(renderTaskFile(piped, SET), 1, NOT_BUILT_BLOCKED);
    const parsed = parseTaskFile(t);
    const m = mergeTaskSet({ ...SET, tasks: [piped] }, [{ file: piped.file, ...parseTaskFile(t) }]).tasks[0];
    return parsed.table[0].label === "Caption A | B"
      && parsed.table[0].mark?.outcome === "not-built"
      && m.rows[0].outcomeKind === "not-built";
  }, () => {
    const piped = { ...SAMPLE, rows: [{ ...SAMPLE.rows[0], label: "Caption A | B" }, ...SAMPLE.rows.slice(1)] };
    return parseTaskFile(setOutcome(renderTaskFile(piped, SET), 1, NOT_BUILT_BLOCKED)).table[0];
  });

check("a `|` typed INSIDE the Outcome cell keeps the whole reason — the agent hand-types free prose there (`n-a — <reason>`, the reason is REQUIRED), so a raw pipe is already in the file and cannot be escaped away on write; truncating at it left a HALF reason that still read as a validly-reasoned, accounted skip",
  () => {
    const reason = "not-applicable — approved per CRM-123, replaces the A | B filter";
    const m = mergeTaskSet({ ...SET, tasks: [SAMPLE] },
      [{ file: SAMPLE.file, ...parseTaskFile(setOutcome(allBuilt(renderTaskFile(SAMPLE, SET)), 1, reason)) }]).tasks[0];
    return m.rows[0].outcomeReason === "approved per CRM-123, replaces the A | B filter" && !m.rows[0].naNoReason;
  }, () => reread(SAMPLE, SET, (t) => setOutcome(allBuilt(t), 1, "not-applicable — approved per CRM-123, replaces the A | B filter"))
    .rows.map((r) => [r.outcomeKind, r.outcomeReason]));

check("that reason SURVIVES the re-render — the engine escapes the cell on the way back out, so a second pass reads the same text rather than splitting it further each time the folder is re-sliced",
  () => {
    const reason = "not-applicable — approved per CRM-123, replaces the A | B filter";
    const once = mergeTaskSet({ ...SET, tasks: [SAMPLE] },
      [{ file: SAMPLE.file, ...parseTaskFile(setOutcome(allBuilt(renderTaskFile(SAMPLE, SET)), 1, reason)) }]);
    const twice = mergeTaskSet({ ...SET, tasks: [SAMPLE] },
      [{ file: SAMPLE.file, ...parseTaskFile(renderTaskFile(once.tasks[0], once)) }]);
    return twice.tasks[0].rows[0].outcomeReason === "approved per CRM-123, replaces the A | B filter";
  }, "the Outcome cell must round-trip a typed pipe");

check("the generated task body names `declared:` as the agent's only status input and never instructs a `status:` write — the file IS the sub-agent's prompt, so guidance that names the engine's own field is guidance that loses a halt. Under the new vocab `declared:` takes ONE word (`blocked`); a scope decision goes through `--decide D<N>`.",
  () => /Never write `status:`/.test(SAMPLE_TEXT)
    && /`declared: blocked`/.test(SAMPLE_TEXT)
    && /--decide D<N>/.test(SAMPLE_TEXT)
    && !/Do \*\*not\*\* set `status:`/.test(SAMPLE_TEXT)
    && !/those you DO write/.test(SAMPLE_TEXT),
  () => SAMPLE_TEXT.slice(SAMPLE_TEXT.indexOf("How you close this task"), SAMPLE_TEXT.indexOf("How you close this task") + 900));


check("an agent-asserted boundary reaches the PROGRESS BLOCK, not just `index.md` — a row nobody built that appears only in a file the user may never open is the shape this whole change exists to prevent, one step over",
  () => {
    const d = tmp("asserted-progress");
    const s1 = syncTaskDir(d, RUN, OPTS);
    const tgt = taskAt(s1, "child:G1", "Page build");
    const fp = path.join(d, tgt.file);
    fs.writeFileSync(fp, setOutcome(allBuilt(fs.readFileSync(fp, "utf8")), 1, "not-applicable — no Freedom equivalent, my call"));
    const s2 = syncTaskDir(d, RUN, OPTS);
    const prog = renderProgress(s2, d);
    const back = s2.tasks.find((t) => t.id === tgt.id);
    return back.status === "done"
      && /agent-asserted boundary/.test(prog)
      && /no Freedom equivalent, my call/.test(prog)
      && !/⚠ partial/.test(prog);
  }, () => {
    const d = tmp("asserted-progress-d");
    const s1 = syncTaskDir(d, RUN, OPTS);
    const tgt = taskAt(s1, "child:G1", "Page build");
    const fp = path.join(d, tgt.file);
    fs.writeFileSync(fp, setOutcome(allBuilt(fs.readFileSync(fp, "utf8")), 1, "not-applicable — no Freedom equivalent, my call"));
    return renderProgress(syncTaskDir(d, RUN, OPTS), d);
  });

check("an asserted boundary does NOT fail the run — gating it is the open decision this change deliberately leaves alone, so the line is informational and the exit code is untouched",
  () => {
    const d = tmp("asserted-nogate");
    const s1 = syncTaskDir(d, RUN, OPTS);
    const tgt = taskAt(s1, "child:G1", "Quality gates");
    const fp = path.join(d, tgt.file);
    fs.writeFileSync(fp, setOutcome(allBuilt(fs.readFileSync(fp, "utf8")), 1, "not-applicable — approved boundary"));
    const s2 = syncTaskDir(d, RUN, OPTS);
    return notBuiltRows(s2.tasks).length === 0 && assertedBoundaryRows(s2.tasks).length === 1;
  }, "an asserted boundary must not enter notBuiltRows, which is what sets the exit-2 gate");


console.log("\n===== the residual is ROUTED: a not-built row becomes a repair round, and closes the task when it closes =====");

// A folder whose one `Quality gates` deliverable the build agent recorded as NOT BUILT — dispatched, signed and
// closed the way a real run closes it, because the residual's closure is checked against the dispatch record.
// A task of the fixture with more than one deliverable row, for the checks that record different outcomes on two
// rows of ONE task. The review task holds a single row (the judged gate), so it cannot be that task.
const TWO_ROW_TARGET = ["child:G1", "Page build"];
const partialFolder = (name, notBuilt = [1], [pageKey, group] = ["child:G1", "Quality gates"]) => {
  const d = tmp(name);
  const tgt = taskAt(syncTaskDir(d, RUN, OPTS), pageKey, group);
  clearDepsOf(d, tgt.id, RUN, OPTS);
  const token = `tok-${tgt.id}`;
  startTask(d, tgt.id, RUN, { ...OPTS, dispatchToken: token }, null, AT(40));
  const fp = taskFilePath(d, tgt.id);
  let text = allBuilt(fs.readFileSync(fp, "utf8"));
  for (const n of notBuilt) text = setOutcome(text, n, "not-built — blocked");
  fs.writeFileSync(fp, text);
  editFrontMatter(d, tgt.id, "agentNonce", token);
  syncTaskDir(d, RUN, { ...OPTS, now: AT(41) });
  return { d, tgt, fp };
};
const repairFiles = (d) => fs.readdirSync(d).filter((f) => f.startsWith("task-repair-"));
const repairIds = (d) => repairFiles(d)
  .map((f) => parseTaskFile(fs.readFileSync(path.join(d, f), "utf8")).meta?.id).filter(Boolean);
// Dispatched, signed and closed — the same three steps a build task takes.
let repairMin = 50;
const nextMin = () => { repairMin += 2; return repairMin; };
const closeRepairs = (d) => repairIds(d).forEach((id) => runTask(d, id, RUN, OPTS, nextMin()));
// Dispatched, signed, and closed THE WAY A BUILD TASK IS: every `Outcome` cell filled, no status word typed.
// `mark` may be a function of the row number, for a round that fixed some of its rows and not others.
// A task an earlier helper already closed is re-opened the documented way first (cells cleared, `status: todo`):
// `--start` refuses a closed task whose cells are still filled.
const reopenCells = (d, id) => {
  const f = taskFilePath(d, id);
  const text = fs.readFileSync(f, "utf8").split("\n")
    .map((l) => (/^\|\s*\d+\s*\|/.test(l) ? l.replace(/\|[^|]*\|$/, "| |") : l)).join("\n");
  fs.writeFileSync(f, text.replace(/^status: .*$/m, "status: todo"));
};
const runRepair = (d, id, mark = "built") => {
  if (/^status: (done|partial)\s*$/m.test(fs.readFileSync(taskFilePath(d, id), "utf8"))) reopenCells(d, id);
  startTask(d, id, RUN, { ...OPTS, dispatchToken: `tok-${id}` }, null, AT(nextMin()));
  const f = taskFilePath(d, id);
  let text = fs.readFileSync(f, "utf8");
  for (let i = 1; i <= rowCount(text); i++) text = setOutcome(text, i, typeof mark === "function" ? mark(i) : mark);
  fs.writeFileSync(f, text);
  editFrontMatter(d, id, "agentNonce", `tok-${id}`);
  syncTaskDir(d, RUN, { ...OPTS, now: AT(repairMin + 1) });
};
const runRepairs = (d, mark) => repairIds(d).forEach((id) => runRepair(d, id, mark));
// The round ran and the sub-agent stated why it could not proceed.
const blockRepairsAs = (d, status) => repairIds(d).forEach((id) => {
  startTask(d, id, RUN, { ...OPTS, dispatchToken: `tok-${id}` }, null, AT(nextMin()));
  editFrontMatter(d, id, "status", status);
  editFrontMatter(d, id, "agentNonce", `tok-${id}`);
  syncTaskDir(d, RUN, { ...OPTS, now: AT(repairMin + 1) });
});
const backAt = (set, id) => set.tasks.find((t) => t.id === id);

// THE WRITE PHASE RUNS LAST. A task's word is only true for the coverage it was derived against, and opening the
// next round changes that coverage.
const reopenRow = (label) => ({ "child:G1": { missing: 1, unverified: 0, complete: false, openRows: [openRow(1, label)] } });
check("reopen: a round that RE-OPENS a settled row rewrites the task file too — the file may not keep the `done` it was resolved to while round 1 was the only round",
  () => {
    const { d, tgt } = partialFolder("reopen-writes-back");
    syncRepairDir(d, RUN, {}, OPTS);
    closeRepairs(d);
    const resolved = backAt(syncTaskDir(d, RUN, OPTS), tgt.id);
    const onDiskAfterRound1 = parseTaskFile(fs.readFileSync(taskFilePath(d, tgt.id), "utf8")).meta.status;
    // Round 2 over the same deliverable — the row is open again, so the parent is not `done` any more.
    syncRepairDir(d, RUN, reopenRow(resolved.rows[0].label), OPTS);
    const onDiskAfterRound2 = parseTaskFile(fs.readFileSync(taskFilePath(d, tgt.id), "utf8")).meta.status;
    return resolved.status === "done" && onDiskAfterRound1 === "done" && onDiskAfterRound2 === "partial";
  }, () => {
    const { d, tgt } = partialFolder("reopen-writes-back-d");
    syncRepairDir(d, RUN, {}, OPTS);
    closeRepairs(d);
    const resolved = backAt(syncTaskDir(d, RUN, OPTS), tgt.id);
    const r1 = parseTaskFile(fs.readFileSync(taskFilePath(d, tgt.id), "utf8")).meta.status;
    syncRepairDir(d, RUN, reopenRow(resolved.rows[0].label), OPTS);
    return { afterRound1: r1, afterRound2: parseTaskFile(fs.readFileSync(taskFilePath(d, tgt.id), "utf8")).meta.status };
  });

check("reopen: and the file agrees with the index it was written beside — one write phase, so the folder cannot hold two answers to the same question",
  () => {
    const { d, tgt } = partialFolder("reopen-file-vs-index");
    syncRepairDir(d, RUN, {}, OPTS);
    closeRepairs(d);
    const resolved = backAt(syncTaskDir(d, RUN, OPTS), tgt.id);
    const set = syncRepairDir(d, RUN, reopenRow(resolved.rows[0].label), OPTS).set;
    const onDisk = parseTaskFile(fs.readFileSync(taskFilePath(d, tgt.id), "utf8")).meta.status;
    const row = readIndex(d).split("\n").find((l) => l.includes(`](${backAt(set, tgt.id).file})`));
    return onDisk === "partial" && /◐ partial/.test(row);
  }, () => {
    const { d, tgt } = partialFolder("reopen-file-vs-index-d");
    syncRepairDir(d, RUN, {}, OPTS);
    closeRepairs(d);
    const resolved = backAt(syncTaskDir(d, RUN, OPTS), tgt.id);
    syncRepairDir(d, RUN, reopenRow(resolved.rows[0].label), OPTS);
    return { file: parseTaskFile(fs.readFileSync(taskFilePath(d, tgt.id), "utf8")).meta.status,
      index: readIndex(d).split("\n").filter((l) => l.includes("Quality gates")).join(" | ") };
  });

// ONE READER. `readTaskDir` (the dispatch preflight, the CLI's own folder read) and the merged path must answer
// the same question the same way, or a row reads open through one and closed through the other.
check("ONE READER: `readTaskDir` resolves residuals like the merged path does — a row a repair round settled reads closed through BOTH, so the two views of one folder cannot disagree",
  () => {
    const { d, tgt } = partialFolder("one-reader-agree");
    syncRepairDir(d, RUN, {}, OPTS);
    closeRepairs(d);
    const merged = backAt(syncTaskDir(d, RUN, OPTS), tgt.id);
    const read = readTaskDir(d).find((t) => t.id === tgt.id);
    return merged.status === "done" && read.status === "done"
      && notBuiltOpenItems(readTaskDir(d)).length === 0;
  }, () => {
    const { d, tgt } = partialFolder("one-reader-agree-d");
    syncRepairDir(d, RUN, {}, OPTS);
    closeRepairs(d);
    const merged = backAt(syncTaskDir(d, RUN, OPTS), tgt.id);
    const read = readTaskDir(d).find((t) => t.id === tgt.id);
    return { merged: merged.status, read: read.status, open: notBuiltOpenItems(readTaskDir(d)).length };
  });

check("ONE READER (anti-vacuity): before the round closes, BOTH views still read the row as open — the agreement above is not two views that never say anything",
  () => {
    const { d, tgt } = partialFolder("one-reader-open");
    syncRepairDir(d, RUN, {}, OPTS);
    const merged = backAt(syncTaskDir(d, RUN, OPTS), tgt.id);
    const read = readTaskDir(d).find((t) => t.id === tgt.id);
    return merged.status === "partial" && read.status === "partial"
      && notBuiltOpenItems(readTaskDir(d)).length === 1;
  }, () => {
    const { d, tgt } = partialFolder("one-reader-open-d");
    syncRepairDir(d, RUN, {}, OPTS);
    const read = readTaskDir(d).find((t) => t.id === tgt.id);
    return { read: read.status, open: notBuiltOpenItems(readTaskDir(d)).length };
  });

check("the residual goes through the EXISTING repair machinery — a row the build agent recorded as not built opens a repair task keyed `not-built:<kind>`, on a verify run that found nothing open itself, so the routing is the residual's own and not a side effect of a short build",
  () => {
    const { d } = partialFolder("residual-routed");
    const res = syncRepairDir(d, RUN, {}, OPTS);
    return res.written.length === 1 && res.written[0].cause.startsWith("not-built:")
      && res.written[0].pageKey === "child:G1" && res.written[0].kind === "repair";
  }, () => syncRepairDir(partialFolder("residual-routed-d").d, RUN, {}, OPTS).written.map((t) => `${t.pageKey} ${t.cause} r${t.repairRound}`));

check("the repair file carries what the BUILD agent wrote in the Outcome cell and where it wrote it — a repair round is spent on the wrong row when the engine paraphrases the observation instead of handing it over",
  () => {
    const { d, tgt } = partialFolder("residual-evidence");
    syncRepairDir(d, RUN, {}, OPTS);
    const text = fs.readFileSync(path.join(d, repairFiles(d)[0]), "utf8");
    return text.includes("not-built — blocked") && text.includes(tgt.file);
  }, () => { const { d } = partialFolder("residual-evidence-d"); syncRepairDir(d, RUN, {}, OPTS);
    return fs.readFileSync(path.join(d, repairFiles(d)[0]), "utf8"); });

check("a row with an OPEN repair round is NOT a gate failure — it is somebody's scheduled work, and a gate that keeps failing over a row already routed is a gate that can never be cleared by doing the work",
  () => {
    const { d } = partialFolder("residual-gate-open");
    const res = syncRepairDir(d, RUN, {}, OPTS);
    const rows = notBuiltRows(res.set.tasks);
    return rows.length === 1 && rows[0].residual === "open";
  }, () => notBuiltRows(syncRepairDir(partialFolder("residual-gate-open-d").d, RUN, {}, OPTS).set.tasks).map((r) => r.residual));

check("the task STAYS `partial` while its residual is open — the deliverable is still not built, so nothing about opening a repair round makes the page finished",
  () => {
    const { d, tgt } = partialFolder("residual-stays-partial");
    return backAt(syncRepairDir(d, RUN, {}, OPTS).set, tgt.id).status === "partial";
  }, "an open residual must not close its originating task");

check("the task closes to `done` when its residual closes — COMPUTED from the repair task's status, never typed, so the one way to clear a `partial` is to actually build the row",
  () => {
    const { d, tgt } = partialFolder("residual-closes");
    syncRepairDir(d, RUN, {}, OPTS);
    closeRepairs(d);
    const after = syncTaskDir(d, RUN, OPTS);
    // `notBuiltOpenItems`, not the raw collector: the row's Outcome cell keeps reading `not-built` after the
    // round that fixed it, so "nothing is open" is the list the report and the gate read through.
    return backAt(after, tgt.id).status === "done" && notBuiltOpenItems(after.tasks).length === 0;
  }, () => { const { d, tgt } = partialFolder("residual-closes-d"); syncRepairDir(d, RUN, {}, OPTS); closeRepairs(d);
    return backAt(syncTaskDir(d, RUN, OPTS), tgt.id).status; });

check("the closure survives a re-read: the Outcome cell still says `not-built`, so `computeStatus` recomputes `partial` on every read and the residual re-closes it — a one-shot flip would come undone on the next run",
  () => {
    const { d, tgt } = partialFolder("residual-idempotent");
    syncRepairDir(d, RUN, {}, OPTS);
    closeRepairs(d);
    syncTaskDir(d, RUN, OPTS);
    return backAt(syncTaskDir(d, RUN, OPTS), tgt.id).status === "done";
  }, "the resolution must hold across repeated syncs");

// A repair round the sub-agent could not complete either. The existing machinery answers a `blocked` round with a
// person, not a fourth identical task — so this is where the automatic procedure ENDS for a residual.
const blockRepairs = (d) => blockRepairsAs(d, "blocked");

check("a BLOCKED repair round puts the row back in front of the user — nothing is scheduled against it any more, so it reads as unrouted and the run keeps failing; a blocked round counted as open work would let a run pass over a deliverable TWO agents have now failed to build",
  () => {
    const { d, tgt } = partialFolder("residual-blocked");
    syncRepairDir(d, RUN, {}, OPTS);
    blockRepairs(d);
    const after = syncTaskDir(d, RUN, OPTS);
    const rows = notBuiltRows(after.tasks);
    return backAt(after, tgt.id).status === "partial" && rows.length === 1 && rows[0].residual === null;
  }, () => { const { d } = partialFolder("residual-blocked-d"); syncRepairDir(d, RUN, {}, OPTS); blockRepairs(d);
    return notBuiltRows(syncTaskDir(d, RUN, OPTS).tasks).map((r) => r.residual); });

check("a blocked round is not re-opened by re-verifying — the cause stays `pending` rather than manufacturing a second identical task, which is the existing rule for a sub-agent that stated why it could not proceed",
  () => {
    const { d } = partialFolder("residual-blocked-norepeat");
    syncRepairDir(d, RUN, {}, OPTS);
    blockRepairs(d);
    const again = syncRepairDir(d, RUN, {}, OPTS);
    return again.written.length === 0 && again.pending.some((p) => p.cause.startsWith("not-built:"));
  }, () => { const { d } = partialFolder("residual-blocked-norepeat-d"); syncRepairDir(d, RUN, {}, OPTS); blockRepairs(d);
    const a = syncRepairDir(d, RUN, {}, OPTS); return { written: a.written.length, pending: a.pending }; });

check("a residual closes its task only if SOMEBODY WAS DISPATCHED for it — typing `done` into the repair file clears nothing. A repair file is exempt from the dispatch gate and `--verify` re-measures the page, so that exemption is free for a machine-checked row; a `not-built` row is re-measured by NOBODY, and its repair task's status is the only evidence there is",
  () => {
    const { d, tgt } = partialFolder("residual-handedit");
    syncRepairDir(d, RUN, {}, OPTS);
    for (const f of repairFiles(d)) {
      const p = path.join(d, f);
      fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace(/^status: .*$/m, "status: done"));
    }
    const after = syncTaskDir(d, RUN, OPTS);
    const rows = notBuiltRows(after.tasks);
    // The typed word credits nothing: the parent stays `partial` and the row is still open work. Its residual
    // reads `open` rather than absent, because the repair task exists and its own blank cells leave it unclosed.
    return backAt(after, tgt.id).status === "partial" && rows.length === 1 && rows[0].residual === "open";
  }, () => { const { d, tgt } = partialFolder("residual-handedit-d"); syncRepairDir(d, RUN, {}, OPTS);
    for (const f of repairFiles(d)) { const p = path.join(d, f);
      fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace(/^status: .*$/m, "status: done")); }
    const a = syncTaskDir(d, RUN, OPTS);
    return { status: backAt(a, tgt.id).status, residual: notBuiltRows(a.tasks).map((r) => r.residual) }; });

check("a `partial` repair round counts as an ATTEMPT — left out of the round vocabulary it holds its cause `pending` forever: no next round opens and the cap that would park it never fires, so the residual deadlocks behind a round nobody can close",
  () => {
    const first = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks[0];
    const prior = [{ file: "task-repair-round1-x.md", notes: "", malformed: null,
      meta: { id: "r1", status: "partial", origin: "engine", pageKey: first.pageKey, kind: "repair",
        cause: first.cause, repairRound: "1" } }];
    const r = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, prior);
    return r.tasks.some((t) => t.cause === first.cause && t.repairRound === 2)
      && !r.pending.some((p) => p.cause === first.cause);
  }, "a `partial` prior round must open round 2, not hold the cause pending");

console.log("\n===== a repair task closes the way every other task does: its own Outcome cells =====");

check("a repair file carries an `Outcome` column and says it closes on those cells — one status word over N rows cannot say WHICH of them the round fixed, and a second closing contract for the same reader is how the two drift apart",
  () => {
    const t = buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks[0];
    const text = renderTaskFile(t, SET);
    return /\| # \| Deliverable \| What was recorded \| Evidence behind it \| Outcome \|/.test(text)
      && /fill the `Outcome` cell of EVERY row below, exactly as a build task does/.test(text)
      && /Never write `status:`/.test(text) && /`declared: blocked`/.test(text)
      && !/Status vocabulary/.test(text);
  }, () => renderTaskFile(buildRepairTasks(RUN, VERIFY_PAGES, OPTS, []).tasks[0], SET));

check("a `|` in a Classic caption does not shift the REPAIR table either — the repair branch interpolated the label raw while nothing parsed it; a parsed table reads the outcome out of the wrong cell the moment a caption carries a pipe",
  () => {
    const pages = { main: { openRows: [{ deliverable: "Caption A | B", outcome: "missing", status: "⚠ verify", evidence: "none" }] } };
    const t = buildRepairTasks(RUN, pages, OPTS, []).tasks[0];
    const text = setOutcome(renderTaskFile(t, SET), 1, NOT_BUILT_BLOCKED);
    const row = parseTaskFile(text).table[0];
    return row.label === "Caption A | B" && row.mark?.outcome === "not-built";
  }, () => parseTaskFile(renderTaskFile(buildRepairTasks(RUN,
    { main: { openRows: [{ deliverable: "Caption A | B", outcome: "missing", status: "s", evidence: "e" }] } },
    OPTS, []).tasks[0], SET)).table[0]);

check("the round's OWN status is computed from its cells — every row `built` reads `done` and the routed task closes; every row `not-built` reads `partial` and it does not, whatever the front matter says",
  () => {
    const fixed = partialFolder("repair-cells-built");
    syncRepairDir(fixed.d, RUN, {}, OPTS); runRepairs(fixed.d, "built");
    const a = syncRepairDir(fixed.d, RUN, {}, OPTS).set;
    const failed = partialFolder("repair-cells-notbuilt");
    syncRepairDir(failed.d, RUN, {}, OPTS); runRepairs(failed.d, NOT_BUILT_BLOCKED);
    const b = syncRepairDir(failed.d, RUN, {}, OPTS).set;
    return backAt(a, fixed.tgt.id).status === "done" && a.tasks.find((t) => t.kind === "repair").status === "done"
      && backAt(b, failed.tgt.id).status === "partial" && b.tasks.find((t) => t.kind === "repair").status === "partial";
  }, () => { const { d, tgt } = partialFolder("repair-cells-d");
    syncRepairDir(d, RUN, {}, OPTS); runRepairs(d, NOT_BUILT_BLOCKED);
    const s = syncRepairDir(d, RUN, {}, OPTS).set;
    return { task: backAt(s, tgt.id).status, round: s.tasks.find((t) => t.kind === "repair").status }; });

check("a round that fixed SOME of its rows closes those and only those — the whole point of per-row outcomes: crediting every row it covers because one status word said `done` is the bucket problem one level down",
  () => {
    const { d, tgt } = partialFolder("repair-cells-some", [1, 2], TWO_ROW_TARGET);
    syncRepairDir(d, RUN, {}, OPTS);
    runRepairs(d, (n) => (n === 1 ? "built" : NOT_BUILT_BLOCKED_ALT));
    const set = syncRepairDir(d, RUN, {}, OPTS).set;
    const residuals = new Set(backAt(set, tgt.id).rows.map((r) => r.residual).filter(Boolean));
    return backAt(set, tgt.id).status === "partial"
      && residuals.has("closed") && residuals.has("open");
  }, () => { const { d, tgt } = partialFolder("repair-cells-some-d", [1, 2], TWO_ROW_TARGET);
    syncRepairDir(d, RUN, {}, OPTS); runRepairs(d, (n) => (n === 1 ? "built" : NOT_BUILT_BLOCKED_ALT));
    return backAt(syncRepairDir(d, RUN, {}, OPTS).set, tgt.id).rows.map((r) => [r.outcome, r.residual]); });

check("the rows a round could not fix open the NEXT round, and the cap does not reset behind them — a row routed as `unverified:…` comes back recorded `not-built:…`, so a cap keyed on the whole cause is a fresh bucket at round 1 and three agents quietly become six",
  () => {
    const { d } = partialFolder("repair-cap-lineage");
    syncRepairDir(d, RUN, {}, OPTS); runRepairs(d, NOT_BUILT_BLOCKED_ALT);
    const res = syncRepairDir(d, RUN, {}, OPTS);
    return res.written.length === 1 && res.written[0].repairRound === 2;
  }, () => { const { d } = partialFolder("repair-cap-lineage-d");
    syncRepairDir(d, RUN, {}, OPTS); runRepairs(d, NOT_BUILT_BLOCKED_ALT);
    return syncRepairDir(d, RUN, {}, OPTS).written.map((t) => `${t.cause} r${t.repairRound}`); });

check("a deliverable is routed ONCE however many files record it — a `partial` round leaves the row open in its own table AND in the task it came from, whose cell keeps reading `not-built` by design, so routing per source doubles every round and puts two rows with one label in one agent's table",
  () => {
    const { d } = partialFolder("repair-dedupe");
    syncRepairDir(d, RUN, {}, OPTS); runRepairs(d, NOT_BUILT_BLOCKED_ALT);
    const r2 = syncRepairDir(d, RUN, {}, OPTS).written[0];
    return r2.rows.length === 1 && r2.covers.length === 1
      && new Set(r2.covers).size === r2.covers.length;
  }, () => { const { d } = partialFolder("repair-dedupe-d");
    syncRepairDir(d, RUN, {}, OPTS); runRepairs(d, NOT_BUILT_BLOCKED_ALT);
    const r2 = syncRepairDir(d, RUN, {}, OPTS).written[0];
    return { rows: r2.rows.length, covers: r2.covers }; });

check("a row a round has SETTLED stops being named as NOT BUILT — its own Outcome cell reads `not-built` for good, so the progress block and the index Attention kept printing a deliverable that is on the stand while the gate had correctly stopped counting it; two surfaces disagreeing about one row is how a reader learns to skip the list",
  () => {
    const { d, tgt } = partialFolder("notbuilt-settled", [1, 2], TWO_ROW_TARGET);
    syncRepairDir(d, RUN, {}, OPTS);
    runRepairs(d, (n) => (n === 1 ? "built" : NOT_BUILT_BLOCKED_ALT));
    const set = syncRepairDir(d, RUN, {}, OPTS).set;
    const residuals = new Set(backAt(set, tgt.id).rows.map((r) => r.residual));
    const idxLines = renderTaskIndex(set).split("\n").filter((l) => /row \d+ — \*\*not built\*\*/.test(l));
    // Before either round runs, BOTH rows are open and the line has to count two of them on one task — a list
    // that only ever renders `1` cannot say it lost one.
    const { d: d2 } = partialFolder("notbuilt-settled-both", [1, 2], TWO_ROW_TARGET);
    const both = renderProgress(syncTaskDir(d2, RUN, OPTS), d2);
    return residuals.has("closed") && residuals.has("open")
      && /⚠ NOT BUILT — 2 deliverable\(s\) across 1 task\(s\)/.test(both)
      && /⚠ NOT BUILT — 1 deliverable\(s\)/.test(renderProgress(set, d))
      && idxLines.length === 1;
  }, () => { const { d } = partialFolder("notbuilt-settled-d", [1, 2], TWO_ROW_TARGET);
    syncRepairDir(d, RUN, {}, OPTS); runRepairs(d, (n) => (n === 1 ? "built" : NOT_BUILT_BLOCKED_ALT));
    const s = syncRepairDir(d, RUN, {}, OPTS).set;
    return { progress: renderProgress(s, d).split("\n").filter((l) => /NOT BUILT/.test(l)),
      attention: renderTaskIndex(s).split("\n").filter((l) => /\*\*not built\*\*/.test(l)) }; });

check("a row the cap has EXHAUSTED fails the gate instead of passing as scheduled work — the last round ran and did not build it, `buildRepairTasks` parks the (page, kind) and writes no fourth, so reading it as an open round exits 0 over a deliverable nobody built and nothing will ever schedule",
  () => {
    const { d, tgt } = partialFolder("cap-exhausted");
    for (let r = 1; r <= REPAIR_ROUND_CAP + 1; r++) {
      const res = syncRepairDir(d, RUN, {}, OPTS);
      if (!res.written.length) break;
      for (const t of res.written) runRepair(d, t.id, r % 2 ? NOT_BUILT_BLOCKED_ALT : NOT_BUILT_BLOCKED);
    }
    const set = syncRepairDir(d, RUN, {}, OPTS).set;
    const items = notBuiltOpenItems(set.tasks);
    return backAt(set, tgt.id).status === "partial"
      && backAt(set, tgt.id).rows.every((r) => r.residual === null || r.residual === undefined)
      && items.length === 1 && items.every((it) => !it.residual);
  }, () => { const { d, tgt } = partialFolder("cap-exhausted-d");
    for (let r = 1; r <= REPAIR_ROUND_CAP + 1; r++) {
      const res = syncRepairDir(d, RUN, {}, OPTS);
      if (!res.written.length) break;
      for (const t of res.written) runRepair(d, t.id, r % 2 ? NOT_BUILT_BLOCKED_ALT : NOT_BUILT_BLOCKED);
    }
    const s = syncRepairDir(d, RUN, {}, OPTS).set;
    return { parent: backAt(s, tgt.id).status, residuals: backAt(s, tgt.id).rows.map((r) => r.residual),
      unrouted: notBuiltOpenItems(s.tasks).filter((it) => !it.residual).length }; });

{
  const { d } = partialFolder("cap-parked-beside-decision");
  for (let r = 1; r <= REPAIR_ROUND_CAP; r++) {
    const res = syncRepairDir(d, RUN, {}, OPTS);
    for (const t of res.written) runRepair(d, t.id, r % 2 ? NOT_BUILT_BLOCKED_ALT : NOT_BUILT_BLOCKED);
  }
  const other = taskAt(syncRepairDir(d, RUN, {}, OPTS).set, "main", "Page build");
  clearDepsOf(d, other.id, RUN, OPTS, nextMin());
  startTask(d, other.id, RUN, { ...OPTS, dispatchToken: `tok-${other.id}` }, null, AT(nextMin()));
  const fpO = taskFilePath(d, other.id);
  fs.writeFileSync(fpO, setOutcome(allBuilt(fs.readFileSync(fpO, "utf8")), 1, "not-built — needs-decision"));
  editFrontMatter(d, other.id, "agentNonce", `tok-${other.id}`);
  syncTaskDir(d, RUN, { ...OPTS, now: AT(nextMin()) });
  const res = syncRepairDir(d, RUN, {}, OPTS);
  const awaiting = TASKS_MODULE.decisionWaitingRows(res.set.tasks);
  const text = repairRoundLines({ ...res, awaiting }, d, "route").join("\n");
  check("--route: a cause parked after the round cap is reported as PARKED beside a row that waits on a decision, and neither the awaiting-decision report nor the nothing-to-route text is printed",
    () => awaiting.length === 1 && res.parked.length === 1 && new RegExp(`PARKED after ${REPAIR_ROUND_CAP} rounds`).test(text)
      && !/wait(s)? on a decision/.test(text) && !/nothing there is waiting to be routed/.test(text),
    () => ({ awaiting: awaiting.length, parked: res.parked.length, text }));
  fs.rmSync(d, { recursive: true, force: true });
}

{
  // The scheduler and the coverage read ONE attempt rule: after the cap's rounds over row 1, a row of the same kind
  // recorded later gets a round of its own, and the coverage reads row 1 parked and the new row open — the round the
  // cap writes and the residual the index shows agree.
  const { d, tgt, fp } = partialFolder("cap-per-row-agrees", [1], ["child:G1", "Page build"]);
  for (let r = 1; r <= REPAIR_ROUND_CAP; r++) {
    const res = syncRepairDir(d, RUN, {}, OPTS);
    for (const t of res.written) runRepair(d, t.id, r % 2 ? NOT_BUILT_BLOCKED_ALT : NOT_BUILT_BLOCKED);
  }
  fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 2, NOT_BUILT_BLOCKED));
  syncTaskDir(d, RUN, { ...OPTS, now: AT(nextMin()) });
  const res = syncRepairDir(d, RUN, {}, OPTS);
  const residuals = backAt(res.set, tgt.id).rows.map((r) => r.residual);
  check("round cap per row: after the cap's rounds over row 1, row 2 of the same kind gets its own round while row 1 is parked, and the coverage reads row 1 parked and row 2 open",
    () => res.written.length === 1 && res.written[0].rows.length === 1 && res.written[0].rows[0].label === tgt.rows[1].label
      && res.parked.length === 1 && res.parked[0].rows === 1 && !residuals[0] && residuals[1] === "open",
    () => ({ written: res.written.map((t) => `${t.cause} r${t.repairRound}: ${t.rows.map((r) => r.label.slice(0, 40)).join(" / ")}`),
      parked: res.parked, residuals }));
  fs.rmSync(d, { recursive: true, force: true });
}

check("a newly recorded cause gets its OWN round rather than waiting behind another cause's open one — the cap counts the KIND, but an `unverified:fields` round still open must not hold a `not-built:fields` row unroutable while the gate names it and tells the user to run `--route`, which would write nothing",
  () => {
    const openOther = [{ file: "task-repair-round1-main-unverified-fields-x.md", notes: "", malformed: null,
      meta: { id: "rx", status: "todo", origin: "engine", pageKey: "main", kind: "repair",
        cause: "unverified:fields", repairRound: "1", covers: "aaaa" } }];
    const pages = { main: { openRows: [{ deliverable: "Fields — 3 fields", outcome: "not-built",
      status: "not-built — blocked", evidence: "recorded on task-x.md, row 1" }] } };
    const opened = buildRepairTasks(RUN, pages, OPTS, openOther);
    // The KIND still caps: three rounds on THESE field rows is three, whatever each was opened for. Rounds that
    // covered other rows of the kind do not spend this row's cap.
    const covers = opened.tasks.find((t) => t.cause === "not-built:fields")?.covers.join(" ");
    const capped = [1, 2, 3].map((n) => ({ file: `task-repair-round${n}-main-unverified-fields-${n}.md`, notes: "", malformed: null,
      meta: { id: `rc${n}`, status: "done", origin: "engine", pageKey: "main", kind: "repair",
        cause: "unverified:fields", repairRound: String(n), covers } }));
    const atCap = buildRepairTasks(RUN, pages, OPTS, capped);
    return opened.tasks.some((t) => t.cause === "not-built:fields") && !opened.pending.length
      && !atCap.tasks.length && atCap.parked.some((p) => p.cause === "not-built:fields");
  }, () => "an open round on one cause must not hold a different cause of the same kind pending");

check("the ⚠ NOT BUILT list names each deliverable ONCE — the verdict was right while the list a human reads carried the same row under the parent file and under every round that had held it",
  () => {
    const { d } = partialFolder("repair-notbuilt-count");
    syncRepairDir(d, RUN, {}, OPTS); runRepairs(d, NOT_BUILT_BLOCKED);
    const set = syncRepairDir(d, RUN, {}, OPTS).set;
    const items = notBuiltRows(set.tasks);
    // Two files hold the row — the task it came from and the round that failed it — and it is ONE deliverable.
    return items.length === 2 && new Set(items.map((x) => x.row.label)).size === 1
      && notBuiltOpenRows(set.tasks)["child:G1"].openRows.length === 1
      && /⚠ NOT BUILT — 1 deliverable\(s\)/.test(renderProgress(set, d));
  }, () => { const { d } = partialFolder("repair-notbuilt-count-d");
    syncRepairDir(d, RUN, {}, OPTS); runRepairs(d, NOT_BUILT_BLOCKED);
    const s = syncRepairDir(d, RUN, {}, OPTS).set;
    return { rows: notBuiltRows(s.tasks).map((x) => x.task.file),
      routed: Object.values(notBuiltOpenRows(s.tasks)).map((p) => p.openRows.length) }; });

check("NOT-BUILT WINS WITHIN A ROUND — `coverKey` hashes the label alone (no `::n`, unlike `rowKeys`), so two rows of one table can share a key; a settled-keys Set alone let a `built` cell close the deliverable its same-label twin recorded `not-built`, and the run reported success over it",
  () => {
    const { d, tgt } = partialFolder("repair-veto");
    syncRepairDir(d, RUN, {}, OPTS);
    const id = repairIds(d)[0];
    startTask(d, id, RUN, { ...OPTS, dispatchToken: `tok-${id}` }, null, AT(nextMin()));
    const f = taskFilePath(d, id);
    // The same deliverable listed twice in one round — one key, two cells.
    const lines = fs.readFileSync(f, "utf8").split("\n");
    const at = lines.findIndex((l) => { const c = l.split(/(?<!\\)\|/); return c.length >= 7 && /^\s*\d+\s*$/.test(c[1]); });
    const twin = lines[at].split(/(?<!\\)\|/); twin[1] = " 2 ";
    lines.splice(at + 1, 0, twin.join("|"));
    const covers = lines.findIndex((l) => l.startsWith("covers:"));
    lines[covers] = `${lines[covers]} ${lines[covers].split(/\s+/)[1]}`;
    let text = lines.join("\n");
    text = setOutcome(setOutcome(text, 1, "built"), 2, NOT_BUILT_BLOCKED);
    fs.writeFileSync(f, text);
    editFrontMatter(d, id, "agentNonce", `tok-${id}`);
    const set = syncRepairDir(d, RUN, {}, OPTS).set;
    return backAt(set, tgt.id).status === "partial"
      && set.tasks.find((t) => t.kind === "repair").status === "partial";
  }, () => "a `built` cell must not close the deliverable its same-label twin recorded not-built");

check("a repair round's COMPUTED status is written back into its front matter — the file the standard calls the record of that task would otherwise say `in-progress` for good while the index, the progress block and the gate all read `done`, and a resumed orchestrator reads the file",
  () => {
    const { d } = partialFolder("repair-writeback");
    syncRepairDir(d, RUN, {}, OPTS); runRepairs(d, "built");
    syncTaskDir(d, RUN, OPTS);
    const onDisk = repairIds(d).map((id) => parseTaskFile(fs.readFileSync(taskFilePath(d, id), "utf8")).meta.status);
    // The body is still the round's own record: the engine writes the one line and re-authors nothing.
    const body = fs.readFileSync(taskFilePath(d, repairIds(d)[0]), "utf8");
    return onDisk.every((s) => s === "done") && /REPAIR — round 1 of at most/.test(body);
  }, () => { const { d } = partialFolder("repair-writeback-d");
    syncRepairDir(d, RUN, {}, OPTS); runRepairs(d, "built"); syncTaskDir(d, RUN, OPTS);
    return repairIds(d).map((id) => parseTaskFile(fs.readFileSync(taskFilePath(d, id), "utf8")).meta.status); });

check("the round that started the chain closes when a LATER round fixes its rows — its own cells still read `not-built` forever, so the latest round to speak about a row is the authority; taking any open mark over any closed one holds the row open for as long as the folder exists",
  () => {
    const { d, tgt } = partialFolder("repair-chain");
    syncRepairDir(d, RUN, {}, OPTS); runRepairs(d, NOT_BUILT_BLOCKED_ALT);   // round 1 fails
    const r2 = syncRepairDir(d, RUN, {}, OPTS).written[0];
    runRepair(d, r2.id, "built");                                         // round 2 fixes it
    const set = syncRepairDir(d, RUN, {}, OPTS).set;
    const rounds = set.tasks.filter((t) => t.kind === "repair").map((t) => t.status);
    return backAt(set, tgt.id).status === "done" && rounds.every((s) => s === "done");
  }, () => { const { d, tgt } = partialFolder("repair-chain-d");
    syncRepairDir(d, RUN, {}, OPTS); runRepairs(d, NOT_BUILT_BLOCKED_ALT);
    const r2 = syncRepairDir(d, RUN, {}, OPTS).written[0];
    runRepair(d, r2.id, "built");
    const s = syncRepairDir(d, RUN, {}, OPTS).set;
    return { task: backAt(s, tgt.id).status, rounds: s.tasks.filter((t) => t.kind === "repair").map((t) => `${t.cause} r${t.repairRound} ${t.status}`) }; });

check("a round still being worked holds its cause PENDING — some cells filled and the rest blank is a sub-agent mid-task, and opening the next round over it would put a second agent on rows the first has not reached",
  () => {
    const { d } = partialFolder("repair-midflight", [1, 2], TWO_ROW_TARGET);
    syncRepairDir(d, RUN, {}, OPTS);
    const id = repairIds(d)[0];
    startTask(d, id, RUN, { ...OPTS, dispatchToken: `tok-${id}` }, null, AT(nextMin()));
    const f = taskFilePath(d, id);
    fs.writeFileSync(f, setOutcome(fs.readFileSync(f, "utf8"), 1, "built"));   // row 2 still blank
    editFrontMatter(d, id, "agentNonce", `tok-${id}`);
    const res = syncRepairDir(d, RUN, {}, OPTS);
    return res.written.length === 0 && res.set.tasks.find((t) => t.kind === "repair").status === "in-progress";
  }, () => { const { d } = partialFolder("repair-midflight-d", [1, 2], TWO_ROW_TARGET);
    syncRepairDir(d, RUN, {}, OPTS);
    const id = repairIds(d)[0];
    startTask(d, id, RUN, { ...OPTS, dispatchToken: `tok-${id}` }, null, AT(nextMin()));
    const f = taskFilePath(d, id);
    fs.writeFileSync(f, setOutcome(fs.readFileSync(f, "utf8"), 1, "built"));
    const r = syncRepairDir(d, RUN, {}, OPTS);
    return { written: r.written.length, round: r.set.tasks.find((t) => t.kind === "repair").status }; });

check("BACKWARD COMPATIBLE: a repair file with a FOUR-COLUMN table — written before the `Outcome` column existed — closes on its status word, because a header carrying no `Outcome` cell yields no marks at all rather than a row read out of the wrong column",
  () => {
    const { d, tgt } = partialFolder("repair-4col");
    syncRepairDir(d, RUN, {}, OPTS);
    const id = repairIds(d)[0];
    const f = taskFilePath(d, id);
    // A four-column table: the `Outcome` column absent from the header and from every row.
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").split("\n").map((l) => {
      const c = l.split(/(?<!\\)\|/);
      return c.length >= 7 && (/^\s*\d+\s*$/.test(c[1]) || c[1].trim() === "#" || c[1].trim() === "---")
        ? [...c.slice(0, 5), ""].join("|") : l;
    }).join("\n"));
    runTask(d, id, RUN, OPTS, nextMin());          // status word only — there is no column to fill
    const set = syncRepairDir(d, RUN, {}, OPTS).set;
    return backAt(set, tgt.id).status === "done" && set.tasks.find((t) => t.kind === "repair").status === "done";
  }, () => "a four-column repair file must keep closing exactly as it did before");

check("BACKWARD COMPATIBLE: a repair file with nothing in its cells still closes on the status word it recorded — every folder written before the `Outcome` column existed is in exactly that shape, and reading them all as `partial` on the first re-slice would strand a finished run",
  () => {
    const { d, tgt } = partialFolder("repair-legacy");
    syncRepairDir(d, RUN, {}, OPTS);
    closeRepairs(d);                                  // status word only, no cells filled
    const set = syncRepairDir(d, RUN, {}, OPTS).set;
    return backAt(set, tgt.id).status === "done" && set.tasks.find((t) => t.kind === "repair").status === "done";
  }, () => { const { d, tgt } = partialFolder("repair-legacy-d");
    syncRepairDir(d, RUN, {}, OPTS); closeRepairs(d);
    return backAt(syncRepairDir(d, RUN, {}, OPTS).set, tgt.id).status; });

console.log("\n===== a residual credits the ROWS IT COVERS, never the cause bucket =====");

// The fixture above, carried one step further: the residual is routed, dispatched and CLOSED, so the task reads
// `done`. Everything below then changes the task AFTER that, which is the case the earlier checks never made.
const closedResidual = (name, target = undefined) => {
  const { d, tgt } = partialFolder(name, [1], target);
  syncRepairDir(d, RUN, {}, OPTS);
  closeRepairs(d);
  return { d, tgt };
};

check("a repair task records WHICH ROWS it covers — a cause is a bucket (`causeOf` falls through to `other` for any label the six kind patterns miss, so most of a page shares one), and a bucket cannot say whose work closed",
  () => {
    const { d } = partialFolder("covers-recorded");
    const t = syncRepairDir(d, RUN, {}, OPTS).written[0];
    const meta = parseTaskFile(fs.readFileSync(path.join(d, t.file), "utf8")).meta;
    return (t.covers || []).length === 1 && meta.covers === t.covers.join(" ");
  }, () => { const { d } = partialFolder("covers-recorded-d");
    const t = syncRepairDir(d, RUN, {}, OPTS).written[0];
    return { covers: t.covers, onDisk: parseTaskFile(fs.readFileSync(path.join(d, t.file), "utf8")).meta.covers }; });

check("a repair task's rows are READ, and `covers` is carried beside them — the rows are what say which of them this round fixed, and the front-matter list is what says which rows it was opened over at all",
  () => {
    const { d } = closedResidual("covers-frontmatter");
    const rep = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.kind === "repair");
    return (rep.rows || []).length === 1 && (rep.covers || []).length === 1;
  }, () => { const { d } = closedResidual("covers-frontmatter-d");
    const rep = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.kind === "repair");
    return { rows: rep.rows, covers: rep.covers }; });

check("a SECOND row recorded not-built after the first residual closed is NOT credited by it — same page, same cause bucket, a repair task that never listed it. Crediting it is this ticket's own failure mode: the run would report success over a deliverable the build agent wrote down as not built",
  () => {
    const { d, tgt } = closedResidual("covers-second-row", TWO_ROW_TARGET);
    const fp = taskFilePath(d, tgt.id);
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 2, "not-built — blocked"));
    const after = syncTaskDir(d, RUN, OPTS);
    const back = after.tasks.find((t) => t.id === tgt.id);
    const rows = notBuiltRows(after.tasks);
    const unrouted = rows.filter((r) => !r.residual);
    // Row 1 is still `not-built` in its cell and still listed — it is CREDITED, which is a different fact.
    return back.status === "partial" && rows.length === 2
      && rows.find((r) => r.n === 1).residual === "closed"
      && unrouted.length === 1 && unrouted[0].n === 2;
  }, () => { const { d, tgt } = closedResidual("covers-second-row-d", TWO_ROW_TARGET);
    const fp = taskFilePath(d, tgt.id);
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 2, "not-built — blocked"));
    const a = syncTaskDir(d, RUN, OPTS);
    return { status: a.tasks.find((t) => t.id === tgt.id).status,
      rows: notBuiltRows(a.tasks).map((r) => `${r.n}:${r.residual}`) }; });

check("that second row opens a NEW repair round rather than sitting uncredited — the prior round closed `done`, which is an ATTEMPT, so the cause advances to round 2 and the cap stays the terminal",
  () => {
    const { d, tgt } = closedResidual("covers-second-round", TWO_ROW_TARGET);
    const fp = taskFilePath(d, tgt.id);
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 2, "not-built — blocked"));
    const next = syncRepairDir(d, RUN, {}, OPTS);
    return next.written.length === 1 && next.written[0].repairRound === 2
      && next.written[0].cause.startsWith("not-built:");
  }, () => { const { d, tgt } = closedResidual("covers-second-round-d", TWO_ROW_TARGET);
    const fp = taskFilePath(d, tgt.id);
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 2, "not-built — blocked"));
    const n = syncRepairDir(d, RUN, {}, OPTS);
    return n.written.map((t) => `${t.cause} r${t.repairRound}`); });

check("a row BLANKED after the residual closed is not credited either — an unaccounted row is the weaker claim of the two (nobody said anything about it at all), so a bucket that credits it is the same defect with less evidence",
  () => {
    const { d, tgt } = closedResidual("covers-blanked", TWO_ROW_TARGET);
    const fp = taskFilePath(d, tgt.id);
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 2, "—"));
    const after = syncTaskDir(d, RUN, OPTS);
    const unrouted = notBuiltRows(after.tasks).filter((r) => !r.residual);
    return after.tasks.find((t) => t.id === tgt.id).status === "partial"
      && unrouted.length === 1 && unrouted[0].n === 2 && unrouted[0].cause === null;
  }, () => { const { d, tgt } = closedResidual("covers-blanked-d", TWO_ROW_TARGET);
    const fp = taskFilePath(d, tgt.id);
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 2, "—"));
    const a = syncTaskDir(d, RUN, OPTS);
    return { status: a.tasks.find((t) => t.id === tgt.id).status,
      rows: notBuiltRows(a.tasks).map((r) => `${r.n}:${r.cause}/${r.residual}`) }; });

check("a RE-SLICE after the residual closed keeps the credit on the row it was earned on — `covers` is a label hash, so it survives the task ids and the row numbering being re-derived, which is the whole reason the folder is re-read rather than remembered",
  () => {
    const { d, tgt } = closedResidual("covers-reslice");
    const one = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === tgt.id);
    const two = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === tgt.id);
    return one.status === "done" && two.status === "done"
      && two.rows[0].residual === "closed" && notBuiltOpenItems(syncTaskDir(d, RUN, OPTS).tasks).length === 0;
  }, () => { const { d, tgt } = closedResidual("covers-reslice-d");
    const t = syncTaskDir(d, RUN, OPTS).tasks.find((x) => x.id === tgt.id);
    return { status: t.status, residuals: t.rows.map((r) => r.residual) }; });

check("the residual's repair file does NOT tell its sub-agent the rows came from `--verify` — one says the verifier could not find it, the other says the previous agent wrote down that they did not build it, and those call for different first moves",
  () => {
    const { d } = partialFolder("residual-blockquote");
    const t = syncRepairDir(d, RUN, {}, OPTS).written[0];
    const text = fs.readFileSync(path.join(d, t.file), "utf8");
    return /recorded as NOT BUILT by the agent that built the page/.test(text)
      && !/left OPEN by a `--verify`/.test(text);
  }, () => { const { d } = partialFolder("residual-blockquote-d");
    return fs.readFileSync(path.join(d, syncRepairDir(d, RUN, {}, OPTS).written[0].file), "utf8"); });

check("when BOTH legs hold one deliverable the build agent's record wins — a row nobody built is usually also one `--verify` cannot find, and the verifier's copy says only that nothing is on the stand while the agent's names a cause and points at its `## Notes`",
  () => {
    const { d, tgt } = partialFolder("lineage-overlap");
    // The verify leg reports the SAME deliverable the task recorded not built.
    const label = tgt.rows[0].label;
    const pages = { [tgt.pageKey]: { openRows: [{ deliverable: label, outcome: "missing",
      status: "MISSING on the stand", evidence: "get-page did not return it" }] } };
    const res = syncRepairDir(d, RUN, pages, OPTS);
    const text = fs.readFileSync(path.join(d, res.written[0].file), "utf8");
    return res.written.length === 1 && res.written[0].rows.length === 1
      && String(res.written[0].cause).startsWith("not-built:")
      && /recorded as NOT BUILT by the agent that built the page/.test(text)
      && !/left OPEN by a `--verify`/.test(text);
  }, () => { const { d, tgt } = partialFolder("lineage-overlap-d");
    const pages = { [tgt.pageKey]: { openRows: [{ deliverable: tgt.rows[0].label, outcome: "missing",
      status: "MISSING on the stand", evidence: "get-page did not return it" }] } };
    const res = syncRepairDir(d, RUN, pages, OPTS);
    return res.written.map((t) => `${t.cause} rows=${t.rows.length} recorded=${t.rows[0]?.status}`); });

check("a `--verify` repair file still says its rows came from `--verify` — the branch must not rewrite the machine-checked lineage, which is the one this sentence was written for",
  () => {
    const dir = tmp("verify-blockquote");
    const t = syncRepairDir(dir, RUN, VERIFY_PAGES, OPTS).written[0];
    const text = fs.readFileSync(path.join(dir, t.file), "utf8");
    return /left OPEN by a `--verify`/.test(text) && !/recorded as NOT BUILT/.test(text);
  }, () => { const dir = tmp("verify-blockquote-d");
    return fs.readFileSync(path.join(dir, syncRepairDir(dir, RUN, VERIFY_PAGES, OPTS).written[0].file), "utf8"); });
/* ================================================================================================
   The build-time RECONCILE MODE (overlay | classic-layout). It is chosen once with
   `--reconcile-mode` at the `--tasks` cut, frozen in the folder, read back on every re-slice, and
   stamped into `index.md` + every engine task's front matter so the ONE sub-agent handed a task file
   knows how to place elements. It changes HOW a build reconciles, never the plan — so `--plan`/`--spec`
   reject it, and a rebuild (no `planMeta.freedomExists`) rejects it too. A modeless run is byte-for-byte
   unchanged, which is why every existing golden above still holds.
   ================================================================================================ */
{
  // ---- the freeze/read primitives (mirror readFrozenSplit/freezeSplit) ----
  const d0 = tmp("mode_freeze");
  check("readFrozenMode is null before any freeze", () => readFrozenMode(d0) === null);
  freezeMode(d0, RECONCILE_MODE_CLASSIC);
  check("freezeMode → readFrozenMode round-trips", () => readFrozenMode(d0) === RECONCILE_MODE_CLASSIC);
  check("an unrecognised frozen value reads back as null (strict about values, like a bad status)",
    () => { fs.writeFileSync(path.join(d0, ".reconcile-mode"), "bogus\n"); return readFrozenMode(d0) === null; });

  // ---- resolveFrozenMode: flag wins, else frozen, else null; freezes when set ----
  const d1 = tmp("mode_resolve");
  check("resolveFrozenMode returns null and freezes nothing with no flag and no frozen file",
    () => resolveFrozenMode(d1, {}) === null && readFrozenMode(d1) === null);
  check("resolveFrozenMode freezes the flag value and returns it",
    () => resolveFrozenMode(d1, { reconcileMode: RECONCILE_MODE_CLASSIC }) === RECONCILE_MODE_CLASSIC
      && readFrozenMode(d1) === RECONCILE_MODE_CLASSIC);
  check("a re-slice with NO flag reads the frozen mode back (the orchestrator need not re-pass it)",
    () => resolveFrozenMode(d1, {}) === RECONCILE_MODE_CLASSIC);
  check("RECONCILE_MODE_DEFAULT is overlay (the implicit, unstamped current behavior)",
    () => RECONCILE_MODE_DEFAULT === RECONCILE_MODE_OVERLAY);

  // ---- syncTaskDir stamps index + every engine task's front matter, and freezes ----
  const d2 = tmp("mode_stamp");
  const setC = syncTaskDir(d2, RUN, { ...checklistOpts(MANIFEST), reconcileMode: RECONCILE_MODE_CLASSIC });
  check("the built set carries the resolved mode", () => setC.reconcileMode === RECONCILE_MODE_CLASSIC);
  check("syncTaskDir freezes the mode in the folder", () => readFrozenMode(d2) === RECONCILE_MODE_CLASSIC);
  const idxC = fs.readFileSync(path.join(d2, TASK_INDEX_FILE), "utf8");
  check("index.md names the reconcile mode in its headline", () => /Reconcile mode:\*\*\s*`classic-layout`/.test(idxC), () => idxC.split("\n").slice(0, 4));
  const engFile = setC.tasks.find((t) => t.origin === "engine").file;
  const tfC = fs.readFileSync(path.join(d2, engFile), "utf8");
  check("an engine task's front matter carries `reconcileMode: classic-layout`",
    () => /^reconcileMode: classic-layout$/m.test(tfC), () => tfC.split("\n").slice(0, 16));
  check("the stamped front matter round-trips through parseTaskFile",
    () => parseTaskFile(tfC).meta.reconcileMode === RECONCILE_MODE_CLASSIC);

  // ---- a re-slice with NO flag keeps the frozen mode (index + set) ----
  const setC2 = syncTaskDir(d2, RUN, checklistOpts(MANIFEST));
  check("a re-slice with no flag keeps the frozen mode on the set", () => setC2.reconcileMode === RECONCILE_MODE_CLASSIC);
  check("and the index still names it after a modeless re-slice",
    () => /Reconcile mode:\*\*\s*`classic-layout`/.test(fs.readFileSync(path.join(d2, TASK_INDEX_FILE), "utf8")));

  // ---- a MODELESS run is byte-for-byte unchanged (backward compat): no line, no front-matter key ----
  const dN = tmp("mode_none");
  const setN = syncTaskDir(dN, RUN, checklistOpts(MANIFEST));
  check("a modeless run resolves to null on the set (implicit overlay, unstamped)", () => setN.reconcileMode === null);
  check("a modeless run freezes NO .reconcile-mode file", () => readFrozenMode(dN) === null);
  check("a modeless index has no Reconcile-mode line", () => !/Reconcile mode:/.test(fs.readFileSync(path.join(dN, TASK_INDEX_FILE), "utf8")));
  check("a modeless engine task file has no reconcileMode front-matter key",
    () => !/reconcileMode:/.test(fs.readFileSync(path.join(dN, setN.tasks.find((t) => t.origin === "engine").file), "utf8")));

  // ---- CLI: the flag on a reconcile plan writes the folder, freezes, exits 0; guards on misuse ----
  const RECON = { ...MANIFEST, planMeta: { ...MANIFEST.planMeta, freedomExists: true } };
  const bR = tmp("cli_recon"); const dR = path.join(bR, "bt");
  const okRun = cliTasks(["--tasks", dR, "--reconcile-mode", "classic-layout"], RECON);
  check("CLI: `--tasks --reconcile-mode classic-layout` on a reconcile plan exits 0 and writes the folder",
    () => okRun.status === 0 && fs.existsSync(path.join(dR, TASK_INDEX_FILE)), () => ({ status: okRun.status, err: okRun.stderr, out: (okRun.stdout || "").slice(0, 300) }));
  check("CLI: the folder is frozen in `classic-layout`", () => readFrozenMode(dR) === RECONCILE_MODE_CLASSIC);
  check("CLI: a re-slice with no flag keeps the frozen mode (index still names it)",
    () => { const r = cliTasks(["--tasks", dR], RECON); return r.status === 0 && /Reconcile mode:\*\*\s*`classic-layout`/.test(fs.readFileSync(path.join(dR, TASK_INDEX_FILE), "utf8")); });
  check("CLI: re-passing a DIFFERENT mode over a frozen folder is REFUSED (exit 1, names the frozen one)",
    () => { const r = cliTasks(["--tasks", dR, "--reconcile-mode", "overlay"], RECON); return r.status === 1 && /cut in `classic-layout`/.test(r.stderr || r.stdout || ""); });
  fs.rmSync(bR, { recursive: true, force: true });

  check("CLI: an unknown mode value is REFUSED (exit 1, names the allowed set)",
    () => { const r = cliTasks(["--tasks", path.join(tmp("cli_bad"), "bt"), "--reconcile-mode", "sideways"], RECON);
      return r.status === 1 && /must be one of/.test(r.stderr || r.stdout || "") && /classic-layout/.test(r.stderr || r.stdout || ""); });
  check("CLI: `--reconcile-mode` without `--tasks` is REFUSED (`--spec` — it is a task-cut choice)",
    () => { const r = cliTasks(["--spec", "--reconcile-mode", "classic-layout"], RECON);
      return r.status === 1 && /only means something with `--tasks/.test(r.stderr || r.stdout || ""); });
  check("CLI: `--reconcile-mode` on a REBUILD (no planMeta.freedomExists) is REFUSED (nothing to reconcile onto)",
    () => { const r = cliTasks(["--tasks", path.join(tmp("cli_rebuild"), "bt"), "--reconcile-mode", "classic-layout"], MANIFEST);
      return r.status === 1 && /existing-Freedom reconcile/.test(r.stderr || r.stdout || ""); });

  // ---- the mode is chosen on the FIRST cut and frozen: a modeless cut cannot gain one on a re-slice ----
  const bMl = tmp("cli_modeless"); const dMl = path.join(bMl, "bt");
  cliTasks(["--tasks", dMl], RECON); // first cut, NO mode
  check("CLI: a folder cut WITHOUT a mode refuses a later `--reconcile-mode` (first-cut freeze)",
    () => { const r = cliTasks(["--tasks", dMl, "--reconcile-mode", "classic-layout"], RECON);
      return r.status === 1 && /already cut WITHOUT a reconcile mode/.test(r.stderr || r.stdout || ""); });
  fs.rmSync(bMl, { recursive: true, force: true });
  // ---- a corrupted `.reconcile-mode` is refused, not silently overwritten ----
  const bCorrupt = tmp("cli_corrupt"); const dCorrupt = path.join(bCorrupt, "bt");
  cliTasks(["--tasks", dCorrupt, "--reconcile-mode", "classic-layout"], RECON);
  fs.writeFileSync(path.join(dCorrupt, ".reconcile-mode"), "sideways\n");
  check("CLI: a corrupted `.reconcile-mode` value is REFUSED rather than overwritten",
    () => { const r = cliTasks(["--tasks", dCorrupt, "--reconcile-mode", "classic-layout"], RECON);
      return r.status === 1 && /unrecognised value/.test(r.stderr || r.stdout || ""); });
  fs.rmSync(bCorrupt, { recursive: true, force: true });

  // ---- overlay is frozen + stamped exactly like classic-layout, and a later classic-layout is refused (AC7) ----
  const bOv = tmp("cli_overlay"); const dOv = path.join(bOv, "bt");
  const ovRun = cliTasks(["--tasks", dOv, "--reconcile-mode", "overlay"], RECON);
  check("CLI overlay: exits 0, freezes overlay, stamps the index headline",
    () => ovRun.status === 0 && readFrozenMode(dOv) === RECONCILE_MODE_OVERLAY
      && /Reconcile mode:\*\*\s*`overlay`/.test(fs.readFileSync(path.join(dOv, TASK_INDEX_FILE), "utf8")),
    () => ({ status: ovRun.status, frozen: readFrozenMode(dOv) }));
  check("CLI overlay: an engine task's front matter carries `reconcileMode: overlay`",
    () => { const set = readTaskDir(dOv); const eng = set.find((t) => t.origin === "engine");
      return !!eng && /^reconcileMode: overlay$/m.test(fs.readFileSync(path.join(dOv, eng.file), "utf8")); });
  check("CLI overlay: a later `--reconcile-mode classic-layout` over an overlay folder is REFUSED",
    () => { const r = cliTasks(["--tasks", dOv, "--reconcile-mode", "classic-layout"], RECON);
      return r.status === 1 && /cut in `overlay` mode/.test(r.stderr || r.stdout || ""); });
  fs.rmSync(bOv, { recursive: true, force: true });

  // ---- `--reconcile-mode` refuses to combine with the read/query/decision modes (set once at the cut) ----
  // Each `other` gets its own required args so the flow reaches the reconcile-mode combo guard (not an earlier
  // arg-shape error), and all of them carry the "set once at the --tasks cut" refusal.
  const comboBuilt = path.join(tmp("cli_combo_built"), "built.json");
  fs.writeFileSync(comboBuilt, JSON.stringify({ pages: { main: { schemaUId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", viewConfig: { items: [] } } } }));
  const combos = { "--verify": ["--verify", "--built", comboBuilt], "--route": ["--route"], "--next": ["--next"],
    "--decide": ["--decide", "D13", "--wont-do", "--pages", "main"], "--revoke": ["--revoke", "D13"] };
  for (const [other, extra] of Object.entries(combos)) {
    const dC = path.join(tmp(`cli_combo${other.replaceAll("-", "_")}`), "bt");
    check(`CLI: \`--reconcile-mode\` + \`${other}\` is refused (exit 1, set once at the --tasks cut)`,
      () => { const r = cliTasks(["--tasks", dC, ...extra, "--reconcile-mode", "classic-layout"], RECON);
        return r.status === 1 && /set once at the .--tasks. cut/.test(r.stderr || r.stdout || ""); },
      () => { const r = cliTasks(["--tasks", dC, ...extra, "--reconcile-mode", "classic-layout"], RECON); return { status: r.status, err: (r.stderr || r.stdout || "").slice(0, 200) }; });
  }

  // ---- --decide / --revoke keep the frozen stamp on the task files AND the index headline ----
  {
    const dD = path.join(tmp("mode_decide_stamp"), "bt");
    syncTaskDir(dD, RUN, { ...OPTS, reconcileMode: RECONCILE_MODE_CLASSIC });
    const dm = new Map([["D13", "descope — test"]]);
    applyDecision(dD, RUN, { ...OPTS, decision: "D13", mode: "wont-do", pages: ["main"], decisions: dm });
    const idxAfterDecide = fs.readFileSync(path.join(dD, TASK_INDEX_FILE), "utf8");
    check("--decide keeps the `Reconcile mode:` headline on index.md",
      () => /Reconcile mode:\*\*\s*`classic-layout`/.test(idxAfterDecide), () => idxAfterDecide.split("\n").slice(0, 4));
    const engD = readTaskDir(dD).find((t) => t.origin === "engine");
    check("--decide keeps `reconcileMode: classic-layout` in engine task front matter",
      () => !!engD && /^reconcileMode: classic-layout$/m.test(fs.readFileSync(path.join(dD, engD.file), "utf8")));
    revokeDecision(dD, RUN, { ...OPTS, decision: "D13", decisions: dm });
    check("--revoke keeps the `Reconcile mode:` headline on index.md",
      () => /Reconcile mode:\*\*\s*`classic-layout`/.test(fs.readFileSync(path.join(dD, TASK_INDEX_FILE), "utf8")));
  }
  // ---- readMergedTaskDir (feeds the refused-round index refresh) carries the frozen stamp ----
  {
    const dR = path.join(tmp("mode_readmerged"), "bt");
    syncTaskDir(dR, RUN, { ...OPTS, reconcileMode: RECONCILE_MODE_CLASSIC });
    check("readMergedTaskDir carries the frozen reconcileMode (so a refused-round index refresh keeps it)",
      () => readMergedTaskDir(dR, RUN, OPTS).reconcileMode === RECONCILE_MODE_CLASSIC);
  }
  // ---- syncRepairDir stamps every repair task file on a frozen folder (AC1: in every build brief) ----
  {
    const dRep = path.join(tmp("mode_repair_stamp"), "bt");
    syncTaskDir(dRep, RUN, { ...OPTS, reconcileMode: RECONCILE_MODE_CLASSIC });
    const rep = syncRepairDir(dRep, RUN, VERIFY_PAGES, OPTS);
    const repFile = (rep.written || [])[0];
    check("syncRepairDir stamps `reconcileMode: classic-layout` on a repair task file and it round-trips",
      () => {
        if (!repFile) return false;
        const txt = fs.readFileSync(path.join(dRep, repFile.file), "utf8");
        return /^reconcileMode: classic-layout$/m.test(txt) && parseTaskFile(txt).meta.reconcileMode === RECONCILE_MODE_CLASSIC;
      },
      () => ({ repFile: repFile?.file }));
  }
  // ---- --verify --built --tasks reads the frozen mode; the applied mode is printed, never silently off ----
  {
    const dV = path.join(tmp("mode_verify_cli"), "bt");
    cliTasks(["--tasks", dV, "--reconcile-mode", "classic-layout"], RECON);
    const bf = path.join(tmp("mode_verify_built"), "built.json");
    fs.writeFileSync(bf, JSON.stringify({ pages: { main: { schemaUId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", schemaName: "X_FormPage", parentSchemaName: "X_FormPage", viewConfig: { items: [] } } } }));
    const vOn = cliTasks(["--tasks", dV, "--verify", "--built", bf], RECON);
    check("verify on a classic-layout folder announces the applied mode (EXTRA gate ON), not a silent overlay",
      () => /reconcile verify mode = classic-layout — EXTRA-field gate ON/.test(vOn.stderr || ""), () => vOn.stderr);
    // end-to-end: a built page carrying a base field NOT in the plan makes --verify flag ❌ EXTRA and exit non-zero.
    const bfExtra = path.join(tmp("mode_verify_extra_built"), "built.json");
    fs.writeFileSync(bfExtra, JSON.stringify({ pages: { main: { schemaUId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", schemaName: "X_FormPage", parentSchemaName: "X_FormPage", viewConfig: { items: [{ name: "StrayBase", type: "crt.Input" }] } } } }));
    const vExtra = cliTasks(["--tasks", dV, "--verify", "--built", bfExtra], RECON);
    check("verify on a classic-layout folder flags a base field NOT in the plan as ❌ EXTRA and does not pass (exit != 0)",
      () => vExtra.status !== 0 && /❌ EXTRA/.test(vExtra.stdout || "") && /StrayBase/.test(vExtra.stdout || ""),
      () => ({ status: vExtra.status, extra: (vExtra.stdout || "").split("\n").filter((l) => /EXTRA/.test(l)) }));
    const vOff = cliTasks(["--verify", "--built", bf], RECON); // no --tasks → gate not applied
    check("verify WITHOUT --tasks on a reconcile plan announces the EXTRA gate is NOT applied",
      () => /EXTRA-field gate NOT applied/.test(vOff.stderr || ""), () => vOff.stderr);
    // A corrupted .reconcile-mode on --verify must NOT silently verify a classic-layout folder as overlay.
    fs.writeFileSync(path.join(dV, ".reconcile-mode"), "sideways\n");
    const vCorrupt = cliTasks(["--tasks", dV, "--verify", "--built", bf], RECON);
    check("verify REFUSES a corrupted .reconcile-mode rather than silently skipping the classic-layout gate",
      () => vCorrupt.status === 1 && /unrecognised value/.test(vCorrupt.stderr || vCorrupt.stdout || ""), () => vCorrupt.stderr);
  }
  // ---- a DROPPED `.reconcile-mode` (dotfile gone, task files still stamped) is a lost dotfile, not a mode reset ----
  // A mutation op (--decide/--revoke) or a repair round must NOT strip the stamp off every rewritten task file and
  // silently revert the folder to overlay; and --verify must restore the mode from the stamp, keeping the gate ON.
  {
    const engStamped = (dir) => { const eng = readTaskDir(dir).find((t) => t.origin === "engine");
      return !!eng && /^reconcileMode: classic-layout$/m.test(fs.readFileSync(path.join(dir, eng.file), "utf8")); };
    const dropDotfile = (dir) => fs.rmSync(path.join(dir, ".reconcile-mode"), { force: true });
    const dm = new Map([["D13", "descope — test"]]);
    // --decide with the dotfile gone keeps the stamp on the rewritten task files (restored from the stamp).
    const dDec = path.join(tmp("mode_lost_decide"), "bt");
    syncTaskDir(dDec, RUN, { ...OPTS, reconcileMode: RECONCILE_MODE_CLASSIC });
    dropDotfile(dDec);
    applyDecision(dDec, RUN, { ...OPTS, decision: "D13", mode: "wont-do", pages: ["main"], decisions: dm });
    check("--decide with a DROPPED .reconcile-mode keeps `reconcileMode: classic-layout` on the task files (restored from the stamp, not reset to overlay)",
      () => engStamped(dDec), () => ({ eng: readTaskDir(dDec).find((t) => t.origin === "engine")?.file }));
    // --revoke with the dotfile gone likewise keeps the stamp.
    const dRevL = path.join(tmp("mode_lost_revoke"), "bt");
    syncTaskDir(dRevL, RUN, { ...OPTS, reconcileMode: RECONCILE_MODE_CLASSIC });
    applyDecision(dRevL, RUN, { ...OPTS, decision: "D13", mode: "wont-do", pages: ["main"], decisions: dm });
    dropDotfile(dRevL);
    revokeDecision(dRevL, RUN, { ...OPTS, decision: "D13", decisions: dm });
    check("--revoke with a DROPPED .reconcile-mode keeps `reconcileMode: classic-layout` on the task files",
      () => engStamped(dRevL));
    // a repair round with the dotfile gone stamps the repair file from the task-file stamp, not overlay.
    const dRepL = path.join(tmp("mode_lost_repair"), "bt");
    syncTaskDir(dRepL, RUN, { ...OPTS, reconcileMode: RECONCILE_MODE_CLASSIC });
    dropDotfile(dRepL);
    const repL = syncRepairDir(dRepL, RUN, VERIFY_PAGES, OPTS);
    const repLFile = (repL.written || [])[0];
    check("a repair round with a DROPPED .reconcile-mode still stamps `reconcileMode: classic-layout` on the repair task",
      () => !!repLFile && /^reconcileMode: classic-layout$/m.test(fs.readFileSync(path.join(dRepL, repLFile.file), "utf8")),
      () => ({ repFile: repLFile?.file }));
    // --verify --tasks with the dotfile gone restores the mode from the stamp and keeps the EXTRA gate ON.
    const dVerL = path.join(tmp("mode_lost_verify"), "bt");
    cliTasks(["--tasks", dVerL, "--reconcile-mode", "classic-layout"], RECON);
    dropDotfile(dVerL);
    const bfL = path.join(tmp("mode_lost_verify_built"), "built.json");
    fs.writeFileSync(bfL, JSON.stringify({ pages: { main: { schemaUId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", schemaName: "X_FormPage", parentSchemaName: "X_FormPage", viewConfig: { items: [] } } } }));
    const vLost = cliTasks(["--tasks", dVerL, "--verify", "--built", bfL], RECON);
    check("verify with a DROPPED .reconcile-mode restores classic-layout from the stamp — EXTRA gate stays ON, not silently overlay",
      () => /reconcile verify mode = classic-layout — EXTRA-field gate ON/.test(vLost.stderr || ""), () => vLost.stderr);
    // the CUT path (syncTaskDir/resolveFrozenMode) restores AND re-freezes the dotfile from the stamp on a no-flag re-slice.
    const dReslice = path.join(tmp("mode_lost_reslice"), "bt");
    syncTaskDir(dReslice, RUN, { ...OPTS, reconcileMode: RECONCILE_MODE_CLASSIC });
    dropDotfile(dReslice);
    const reSet = syncTaskDir(dReslice, RUN, checklistOpts(MANIFEST)); // NO flag
    check("a no-flag re-slice with a DROPPED .reconcile-mode restores classic-layout from the stamp (set + front matter) AND re-freezes the dotfile",
      () => reSet.reconcileMode === RECONCILE_MODE_CLASSIC && engStamped(dReslice) && readFrozenMode(dReslice) === RECONCILE_MODE_CLASSIC,
      () => ({ set: reSet.reconcileMode, dotfile: readFrozenMode(dReslice) }));
    // MIXED stamps (task files disagree) are ambiguous — treated like a corrupted dotfile, not first-wins.
    const dMixed = path.join(tmp("mode_lost_mixed"), "bt");
    const mixedSet = syncTaskDir(dMixed, RUN, { ...OPTS, reconcileMode: RECONCILE_MODE_CLASSIC });
    dropDotfile(dMixed);
    const engMix = mixedSet.tasks.find((t) => t.origin === "engine").file; // flip ONE task file's stamp to overlay
    fs.writeFileSync(path.join(dMixed, engMix), fs.readFileSync(path.join(dMixed, engMix), "utf8").replace(/^reconcileMode: classic-layout$/m, "reconcileMode: overlay"));
    check("a folder with DISAGREEING task-file stamps resolves to null (ambiguous, not first-wins) so the mode is not silently trusted",
      () => effectiveFrozenMode(dMixed) === null, () => ({ resolved: effectiveFrozenMode(dMixed) }));
    // CLI: re-passing the SAME mode on a dropped-dotfile folder is accepted (not a false "cut WITHOUT a mode" refusal).
    const dCliSame = path.join(tmp("mode_lost_cli_same"), "bt");
    cliTasks(["--tasks", dCliSame, "--reconcile-mode", "classic-layout"], RECON);
    dropDotfile(dCliSame);
    const rSame = cliTasks(["--tasks", dCliSame, "--reconcile-mode", "classic-layout"], RECON);
    check("CLI: re-passing the SAME mode on a dropped-dotfile folder is accepted and re-freezes it (no false 'cut WITHOUT a mode')",
      () => rSame.status === 0 && readFrozenMode(dCliSame) === RECONCILE_MODE_CLASSIC, () => ({ status: rSame.status, err: rSame.stderr }));
    // CLI: re-passing a DIFFERENT mode on a dropped-dotfile folder is refused and names the mode restored from the stamps.
    const dCliDiff = path.join(tmp("mode_lost_cli_diff"), "bt");
    cliTasks(["--tasks", dCliDiff, "--reconcile-mode", "classic-layout"], RECON);
    dropDotfile(dCliDiff);
    const rDiff = cliTasks(["--tasks", dCliDiff, "--reconcile-mode", "overlay"], RECON);
    check("CLI: re-passing a DIFFERENT mode on a dropped-dotfile folder is refused, naming the mode restored from the stamps",
      () => rDiff.status === 1 && /cut in `classic-layout`/.test(rDiff.stderr || rDiff.stdout || ""), () => rDiff.stderr);
    // CLI: a dropped-dotfile folder with DISAGREEING task stamps is refused on a no-flag re-slice (not silently overlaid).
    const dCliMix = path.join(tmp("mode_lost_cli_mixed"), "bt");
    cliTasks(["--tasks", dCliMix, "--reconcile-mode", "classic-layout"], RECON);
    dropDotfile(dCliMix);
    const engCliMix = readTaskDir(dCliMix).find((t) => t.origin === "engine");
    fs.writeFileSync(path.join(dCliMix, engCliMix.file), fs.readFileSync(path.join(dCliMix, engCliMix.file), "utf8").replace(/^reconcileMode: classic-layout$/m, "reconcileMode: overlay"));
    const rMix = cliTasks(["--tasks", dCliMix], RECON);
    check("CLI: a dropped-dotfile folder with DISAGREEING task stamps is refused on re-slice (not silently overlaid)",
      () => rMix.status === 1 && /DISAGREEING/.test(rMix.stderr || rMix.stdout || ""), () => rMix.stderr);
    // verify on that mixed folder is refused too — the EXTRA gate is never silently turned off by an ambiguous folder.
    const bfMix = path.join(tmp("mode_lost_cli_mixed_built"), "built.json");
    fs.writeFileSync(bfMix, JSON.stringify({ pages: { main: { schemaUId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", schemaName: "X_FormPage", parentSchemaName: "X_FormPage", viewConfig: { items: [] } } } }));
    const vMix = cliTasks(["--tasks", dCliMix, "--verify", "--built", bfMix], RECON);
    check("verify on a dropped-dotfile folder with DISAGREEING stamps is refused (EXTRA gate not silently overlaid)",
      () => vMix.status === 1 && /DISAGREEING/.test(vMix.stderr || vMix.stdout || ""), () => vMix.stderr);
    // BOTH index.md AND .reconcile-mode gone, task files still stamped: the guard keys off the task files (not the
    // regenerable index), so a no-flag re-slice restores the mode from the stamp rather than slipping through as a fresh cut.
    const dCliNoIdx = path.join(tmp("mode_lost_cli_noindex"), "bt");
    cliTasks(["--tasks", dCliNoIdx, "--reconcile-mode", "classic-layout"], RECON);
    dropDotfile(dCliNoIdx);
    fs.rmSync(path.join(dCliNoIdx, TASK_INDEX_FILE), { force: true });
    const rNoIdx = cliTasks(["--tasks", dCliNoIdx], RECON);
    check("CLI: a no-flag re-slice with BOTH index.md and .reconcile-mode gone restores classic-layout from the task stamps (not a silent fresh-cut overlay)",
      () => rNoIdx.status === 0 && readFrozenMode(dCliNoIdx) === RECONCILE_MODE_CLASSIC, () => ({ status: rNoIdx.status, frozen: readFrozenMode(dCliNoIdx), err: rNoIdx.stderr }));
    // An UNRECOGNISED stamp with the dotfile dropped is refused the same way a corrupted dotfile is (not read as overlay).
    const dCliBad = path.join(tmp("mode_lost_cli_badstamp"), "bt");
    cliTasks(["--tasks", dCliBad, "--reconcile-mode", "classic-layout"], RECON);
    dropDotfile(dCliBad);
    for (const t of readTaskDir(dCliBad)) {
      const p = path.join(dCliBad, t.file);
      fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace(/^reconcileMode: classic-layout$/m, "reconcileMode: Classic-Layout"));
    }
    const rBad = cliTasks(["--tasks", dCliBad], RECON);
    check("CLI: a dropped-dotfile folder whose task stamps hold an UNRECOGNISED value is refused (not read as overlay)",
      () => rBad.status === 1 && /UNRECOGNISED/.test(rBad.stderr || rBad.stdout || ""), () => rBad.stderr);
    // --decide on a mixed-stamp dropped-dotfile folder is refused too (the guard runs on every --tasks entry path).
    const dCliDecMix = path.join(tmp("mode_lost_cli_decide_mixed"), "bt");
    cliTasks(["--tasks", dCliDecMix, "--reconcile-mode", "classic-layout"], RECON);
    dropDotfile(dCliDecMix);
    const engDecMix = readTaskDir(dCliDecMix).find((t) => t.origin === "engine");
    fs.writeFileSync(path.join(dCliDecMix, engDecMix.file), fs.readFileSync(path.join(dCliDecMix, engDecMix.file), "utf8").replace(/^reconcileMode: classic-layout$/m, "reconcileMode: overlay"));
    const rDecMix = cliTasks(["--tasks", dCliDecMix, "--decide", "D13", "--wont-do", "--pages", "main"], RECON);
    check("CLI: --decide on a dropped-dotfile folder with DISAGREEING stamps is refused (guard runs on the --decide entry path)",
      () => rDecMix.status === 1 && /DISAGREEING/.test(rDecMix.stderr || rDecMix.stdout || ""), () => rDecMix.stderr);
    // LIBRARY-level: syncTaskDir (via resolveFrozenMode) THROWS on ambiguous stamps with a dropped dotfile, so a direct
    // caller that never passes through the CLI guard fails closed rather than silently re-slicing the folder to overlay.
    const dLibMix = path.join(tmp("mode_lib_mixed"), "bt");
    const libSet = syncTaskDir(dLibMix, RUN, { ...OPTS, reconcileMode: RECONCILE_MODE_CLASSIC });
    dropDotfile(dLibMix);
    const engLibMix = libSet.tasks.find((t) => t.origin === "engine").file;
    fs.writeFileSync(path.join(dLibMix, engLibMix), fs.readFileSync(path.join(dLibMix, engLibMix), "utf8").replace(/^reconcileMode: classic-layout$/m, "reconcileMode: overlay"));
    check("syncTaskDir THROWS on DISAGREEING task stamps with a dropped dotfile (library fail-closed, not a silent overlay re-slice)",
      () => { try { syncTaskDir(dLibMix, RUN, checklistOpts(MANIFEST)); return false; } catch (e) { return /disagreeing/i.test(e.message); } });
    const dLibBad = path.join(tmp("mode_lib_badstamp"), "bt");
    const libBadSet = syncTaskDir(dLibBad, RUN, { ...OPTS, reconcileMode: RECONCILE_MODE_CLASSIC });
    dropDotfile(dLibBad);
    for (const t of libBadSet.tasks) {
      const p = path.join(dLibBad, t.file);
      if (fs.existsSync(p)) fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace(/^reconcileMode: classic-layout$/m, "reconcileMode: Classic-Layout"));
    }
    check("syncTaskDir THROWS on an UNRECOGNISED task stamp with a dropped dotfile (library fail-closed)",
      () => { try { syncTaskDir(dLibBad, RUN, checklistOpts(MANIFEST)); return false; } catch (e) { return /unrecognised/i.test(e.message); } });
  }
  // ---- addTasks stamps the frozen mode on a task it mints (AC3 stamp reaches orchestrator-minted tasks) ----
  {
    const dAdd = path.join(tmp("mode_addtasks_stamp"), "bt");
    syncTaskDir(dAdd, RUN, { ...OPTS, reconcileMode: RECONCILE_MODE_CLASSIC });
    addTasks(dAdd, RUN, { ...DECL }, OPTS);
    const minted = readTaskDir(dAdd).find((t) => t.id === DECL.id);
    check("addTasks stamps `reconcileMode: classic-layout` on the task it mints on a frozen folder",
      () => {
        if (!minted) return false;
        const txt = fs.readFileSync(path.join(dAdd, minted.file), "utf8");
        return /^reconcileMode: classic-layout$/m.test(txt) && parseTaskFile(txt).meta.reconcileMode === RECONCILE_MODE_CLASSIC;
      },
      () => ({ minted: minted?.file }));
  }
  // ---- --revoke keeps the stamp on the rewritten TASK FRONT MATTER, not only the index headline ----
  {
    const dRv = path.join(tmp("mode_revoke_frontmatter"), "bt");
    syncTaskDir(dRv, RUN, { ...OPTS, reconcileMode: RECONCILE_MODE_CLASSIC });
    const dm = new Map([["D13", "descope — test"]]);
    applyDecision(dRv, RUN, { ...OPTS, decision: "D13", mode: "wont-do", pages: ["main"], decisions: dm });
    revokeDecision(dRv, RUN, { ...OPTS, decision: "D13", decisions: dm });
    const engRv = readTaskDir(dRv).find((t) => t.origin === "engine");
    check("--revoke keeps `reconcileMode: classic-layout` in the rewritten engine task front matter",
      () => !!engRv && /^reconcileMode: classic-layout$/m.test(fs.readFileSync(path.join(dRv, engRv.file), "utf8")));
  }
}
/* ================================================================================================
   THE MIGRATION RESULT REPORT. An orchestrated run must not end on two files that disagree: the
   `--verify` table ("2 machine row(s) not confirmed") and `build-tasks/index.md` (5 open, 3 partial, three handlers
   recorded NOT BUILT), with the agent presenting the first. `--verify --built <f> --tasks <dir>` prints ONE report
   computed from both, and its verdict is their conjunction. Measured on the Applicants run, 2026-09-17.
   ================================================================================================ */
console.log("\n===== the migration result report — one artifact, computed from the ledger AND the built pages =====");
{
  const cliR = cliApproved;
  const closeAll = (dir) => {
    for (;;) {
      const tasks = readTaskDir(dir);
      const next = tasks.find((t) => t.status === "todo" && (t.dependsOn || []).every((d) => {
        const dep = tasks.find((x) => x.id === d);
        return !dep || dep.status === "done" || dep.status === "not-applicable";
      }));
      if (!next) break;
      const started = cliR(["--tasks", dir, "--start", next.id], MANIFEST);
      editFrontMatter(dir, next.id, "status", "done");
      editFrontMatter(dir, next.id, "agentNonce", /DISPATCH TOKEN for `[^`]+`: (\S+)/.exec(started.stdout || "")?.[1] || "");
      cliR(["--tasks", dir], MANIFEST);
    }
  };
  const base = tmp("result-report");
  const dir = path.join(base, "build-tasks");
  cliR(["--tasks", dir], MANIFEST);
  closeAll(dir);
  // THE INCIDENT'S SHAPE: every task dispatched and closed, one of them with a handler-like row the agent recorded
  // as NOT BUILT because it needs a decision. The built payload reports the pages absent, so the machine table is
  // short too — the report has to say BOTH, and say the not-built one first.
  // A PLAN task, not the engine's reference cache (also ≥2 rows, first in the folder, and deliberately absent
  // from the report).
  // The small fixture collapses to ONE whole-run task (page key `run`) plus the read-only reference cache, which
  // is also keyed `run` but writes nothing — the writer is the plan task.
  const victim = readTaskDir(dir).filter((t) => t.writesTo && t.rows.length >= 1).sort((a, b) => b.rows.length - a.rows.length)[0];
  const rowN = Math.min(2, victim.rows.length);
  const vf = path.join(dir, victim.file);
  fs.writeFileSync(vf, setOutcome(allBuilt(fs.readFileSync(vf, "utf8")), rowN, "not-built — needs-decision"));
  const built = path.join(base, "built.json");
  fs.writeFileSync(built, JSON.stringify({ pages: { main: false } }));
  const run = cliR(["--verify", "--built", built, "--tasks", dir], MANIFEST);
  const out = run.stdout || "";

  check("CLI: `--verify --built --tasks` prints the MIGRATION RESULT REPORT and nothing else — the plan-vs-built table is neither appended nor written beside it, because nothing reads it and the report already carries what it says",
    () => out.startsWith("# Migration result") && /\*\*Verdict:\*\* ⛔ \*\*NOT COMPLETE\*\*/.test(out)
      && !/Plan-vs-Done — VERIFIED against the built page/.test(out) && !/## Appendix/.test(out)
      && /## \d+\. Task details/.test(out),
    () => out.slice(0, 600));
  check("CLI: the verdict line names EVERY reason in the order a person acts on them — the plan item recorded NOT BUILT (needs a decision) BEFORE the machine rows the payload could not confirm; the word is `plan item`, never `deliverable`",
    () => { const v = out.split("\n").find((l) => l.startsWith("**Verdict:**")) || "";
      // The verify leg WRITES a repair round into the folder, so the ledger the report reads now also holds that
      // round's queued tasks — open work, counted as such in the same line.
      return /1 plan item recorded NOT BUILT \(1 needs a decision\)/.test(v) && /tasks? not closed \(◐ partial 1/.test(v)
        && /machine-checked plan items? MISSING/.test(v) && v.indexOf("NOT BUILT") < v.indexOf("MISSING") && !/deliverable/i.test(out.slice(0, out.indexOf("## 1."))); },
    () => out.split("\n").find((l) => l.startsWith("**Verdict:**")));
  check("CLI: section 1 names the not-built plan item, WHICH decision is needed (or that the agent did not state it), and where it was recorded — the fact the old table never carried",
    () => { const s1 = out.slice(out.indexOf("## 1."), out.indexOf("## 2."));
      return /## 1\. Needs a decision \(1\)/.test(s1) && s1.includes(victim.rows[rowN - 1].label)
        && /did not state the question/.test(s1) && s1.includes(`](${victim.file}), row ${rowN}`); },
    () => out.slice(out.indexOf("## 1."), out.indexOf("## 2.")));
  check("CLI: the Tasks section is the ledger with HOW each task was verified — Confirmed / To confirm manually columns, the partial task naming the plan item it did not build; no dispatch column, no reference-cache row",
    () => { const s4 = out.slice(out.search(/## \d+\. Tasks \(/), out.search(/## \d+\. Task details/));
      const line = s4.split("\n").find((l) => l.includes(`](${victim.file})`)) || "";
      return /\| Step \| Task \| Page \| Status \| Confirmed \| To confirm manually \| Not built \|/.test(s4)
        && /◐ partial/.test(line) && line.includes(victim.rows[rowN - 1].label) && /needs a decision/.test(line)
        && !/Dispatch/i.test(s4) && !/Reference cache/.test(s4) && /Form page|Child page|List page|Whole run/.test(line) && !/\| `?(main|run)`? \|/.test(line); },
    () => out.slice(out.search(/## \d+\. Tasks \(/), out.search(/## \d+\. Task details/)).split("\n").slice(0, 8));
  check("CLI: the summary carries the counts a reader takes away — tasks by status, open questions, one confirmed count, the manual remainder — and nothing about dispatch",
    () => /\| Tasks \| \d+ — ✅ done \d+ · ◐ partial 1( · ☐ queued \d+)? \|/.test(out) && /\| Open questions \(plan items recorded NOT BUILT, no decision yet\) \| 1 \|/.test(out)
      && /\| Plan items confirmed \(on the built page, or by review\) \| \d+\/\d+ \|/.test(out)
      && /\| Plan items to confirm manually \| \d+ \|/.test(out) && !/Dispatch/i.test(out.slice(0, out.indexOf("## Appendix"))),
    () => out.slice(out.indexOf("## Summary"), out.indexOf("## 1.")));
  check("CLI: with `--out` the report is the ONLY file written — no plan-vs-built.md beside it and no link to one (nothing reads that file, so it is a second artifact to reconcile for nothing)",
    () => { const outFile = path.join(base, "report-split.md");
      cliR(["--verify", "--built", built, "--tasks", dir, "--out", outFile], MANIFEST);
      const rep = fs.readFileSync(outFile, "utf8");
      return rep.startsWith("# Migration result") && !fs.existsSync(path.join(base, "plan-vs-built.md")) && !/plan-vs-built\.md/.test(rep) && !/## Appendix/.test(rep); },
    () => fs.readdirSync(base));
  check("CLI: exit 2 with a stderr line that names the RUN as not complete and points at the report — an orchestrator reading stderr alone cannot mistake this for a finished run",
    () => run.status === 2 && /⛔ RUN NOT COMPLETE — .*recorded NOT BUILT/.test(run.stderr || "") && /migration result report/.test(run.stderr || ""),
    () => ({ status: run.status, stderr: (run.stderr || "").slice(0, 700) }));
  check("CLI: `--out` names the artifact a migration result report and tells the caller to present IT — not the index, not the table, not a hand-written summary",
    () => { const outFile = path.join(base, "report.md");
      const r = cliR(["--verify", "--built", built, "--tasks", dir, "--out", outFile], MANIFEST);
      return /wrote migration result report to/.test(r.stdout || "") && /PRESENT IT VERBATIM/.test(r.stdout || "")
        && /do not present `build-tasks\/index\.md`/.test(r.stdout || "")
        && fs.readFileSync(outFile, "utf8").startsWith("# Migration result"); },
    () => cliR(["--verify", "--built", built, "--tasks", dir, "--out", path.join(base, "report2.md")], MANIFEST).stdout);
  check("CLI (unchanged): a plain `--verify` with NO task folder still prints the bare plan-vs-built table — the report is the orchestrated run's closing artifact, and a run with no ledger has nothing to add to the table",
    () => { const r = cliR(["--verify", "--built", built], MANIFEST); return (r.stdout || "").startsWith("### ✅ Plan-vs-Done") && !/# Migration result/.test(r.stdout || ""); },
    () => cliR(["--verify", "--built", built], MANIFEST).stdout?.slice(0, 200));
  // The machine rows run through resolveVk on EVERY --verify, so a plain --verify
  // (no --tasks) whose payload carries the new optional fields (handlers / viewModelConfig) must still emit the
  // legacy plan-vs-built table, not the migration result report — the report is the orchestrated close artifact only.
  {
    const pvBase = tmp("plain-verify-newfields"); const pvBuilt = path.join(pvBase, "built.json");
    fs.mkdirSync(pvBase, { recursive: true });
    fs.writeFileSync(pvBuilt, JSON.stringify({ pages: { main: { viewConfig: { items: [{ type: "crt.Input", name: "AField", control: "$A" }] },
      packageName: "UsrX", parentSchemaName: "FormPageTemplate", entitySchemaName: MANIFEST.entity,
      schemaUId: "44444444-4444-4444-8444-444444444444", schemaName: "UsrDemo_FormPage",
      handlers: "[{ request: 'crt.SaveRecordRequest', handler: (r,n)=>n }]", viewModelConfig: { attributes: { A: {} } } } } }));
    const pvR = cliR(["--verify", "--built", pvBuilt], MANIFEST);
    check("CLI: plain `--verify` (no --tasks) with a payload carrying `handlers`/`viewModelConfig` still prints the legacy plan-vs-built table, never the migration result report",
      () => (pvR.stdout || "").startsWith("### ✅ Plan-vs-Done") && !/# Migration result/.test(pvR.stdout || ""),
      () => ({ status: pvR.status, head: (pvR.stdout || "").slice(0, 160), err: (pvR.stderr || "").slice(0, 160) }));
  }

  // an UNREADABLE ledger (a corrupt frozen split) must never read COMPLETE. The
  // fallback set carries `refused`, so `renderFinalReport` pushes a verdict reason and the CLI exits 2 naming the
  // folder — the precise false-green (COMPLETE over a ledger that was never read) this PR targets.
  {
    const dBad = path.join(tmp("result-report-refused"), "build-tasks");
    cliR(["--tasks", dBad], MANIFEST);                                    // freeze a valid split first
    fs.writeFileSync(path.join(dBad, SPLIT_FILE), "not valid JSON {{{");  // then corrupt it
    const rBad = cliR(["--verify", "--built", built, "--tasks", dBad], MANIFEST);
    check("CLI: a corrupt frozen split (unreadable ledger) is NOT COMPLETE — the report names the ledger as unreadable and the CLI exits 2, never printing COMPLETE over a folder it could not read",
      () => rBad.status === 2 && (rBad.stdout || "").startsWith("# Migration result")
        && /the task ledger could not be read/.test(rBad.stdout || "") && /⛔ \*\*NOT COMPLETE\*\*/.test(rBad.stdout || "")
        && /RUN NOT COMPLETE/.test(rBad.stderr || ""),
      () => ({ status: rBad.status, head: (rBad.stdout || "").slice(0, 400), stderr: (rBad.stderr || "").slice(0, 200) }));
  }

  // the LEDGER LEG reaches the CLI verdict on its own. A fresh folder (every task
  // ☐ queued, none dispatched) contributes a `☐ queued N` reason that the machine/verify leg CANNOT produce (that
  // leg emits MISSING / not-confirmed), so exit 2 here is NOT attributable to `verifyIncomplete` alone. The clean
  // conjunction in isolation — a GREEN machine leg + an open ledger ⇒ ONLY the ledger reason — is the `openRep`
  // unit below; a fully green `--built` for this 4-page fixture would need ~14 judged evidence records rebuilt by hand.
  {
    const dQ = path.join(tmp("result-report-queued"), "build-tasks");
    cliR(["--tasks", dQ], MANIFEST);   // sync only — every task todo, nothing started
    const rQ = cliR(["--verify", "--built", built, "--tasks", dQ], MANIFEST);
    const vQ = (rQ.stdout || "").split("\n").find((l) => l.startsWith("**Verdict:**")) || "";
    check("CLI: a run over a ledger of ☐ queued tasks carries a `☐ queued N` reason — a LEDGER-only fact the verify leg never emits — into BOTH the report verdict and stderr, at exit 2; so the CLI gate reads the ledger leg, not `verifyIncomplete` alone",
      () => rQ.status === 2 && /☐ queued \d+/.test(vQ) && /RUN NOT COMPLETE/.test(rQ.stderr || "")
        && /☐ queued \d+/.test(rQ.stderr || "") && / todo of /.test(rQ.stderr || ""),
      () => ({ status: rQ.status, verdict: vQ, stderr: (rQ.stderr || "").slice(0, 300) }));
  }

  // THE HEADLINE DEFECT, in isolation: a machine table with NOTHING open over a ledger that still holds work. The
  // old verdict read ✅ here. The report's does not, and says why.
  const greenVerify = { markdown: "### ✅ Plan-vs-Done — VERIFIED against the built page\n\n(all rows ✅)", missing: 0, unverified: 0, complete: true, pages: {},
    rows: [{ n: 1, pageKey: "main", group: "Pages", deliverable: "Form page", status: "✅ Done", evidence: "built", outcome: "ok", kind: "machine", vkType: "formpage", owner: "builder" },
      { n: 2, pageKey: "main", group: "Form — Custom methods", deliverable: "Handler — `init`", status: "☐ confirm on-stand", evidence: "not derivable", outcome: "skip", kind: "confirm", vkType: null, owner: "builder" }] };
  const dOpen = path.join(tmp("result-report-open"), "build-tasks");
  syncTaskDir(dOpen, RUN, OPTS);   // every task `todo`, nothing dispatched
  const openSet = readMergedTaskDir(dOpen, RUN, OPTS);
  const openRep = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: openSet, dir: dOpen });
  check("renderFinalReport: a GREEN machine table over a ledger of queued tasks is NOT COMPLETE — the verdict is the conjunction, and the reason names the open tasks (the old `--verify` verdict read ✅ here)",
    () => openRep.complete === false && openRep.reasons.some((r) => /task(s)? not closed \(☐ queued \d+\)/.test(r))
      && /⛔ \*\*NOT COMPLETE\*\*/.test(openRep.markdown) && !openRep.reasons.some((r) => /MISSING|not confirmed/.test(r)),
    () => openRep.reasons);
  check("renderFinalReport: the confirm-on-stand row is counted as 'to confirm manually' in the summary and named per task in the details section — neither hidden nor counted as a failure; the reference-cache task is not listed",
    () => /\| Plan items to confirm manually \| 1 \|/.test(openRep.markdown) && /## 4\. Task details/.test(openRep.markdown)
      // The task is still queued, so its rows have no outcome yet — the details say THAT, not "check by hand".
      && /\| \d+ \| .+ \| — \| — no outcome recorded yet \(task ☐ todo\) \|/.test(openRep.markdown)
      && !/Reference cache/.test(openRep.markdown) && !/\| Dispatch/.test(openRep.markdown),
    () => openRep.markdown.slice(openRep.markdown.indexOf("## 4.")));
  const dNone = tmp("result-report-empty");
  const doneRep = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: { tasks: [], planVersion: RUN.planVersion }, dir: dNone });
  check("renderFinalReport: with every task closed, nothing recorded not built and every machine row present, the verdict IS 🟢 COMPLETE — and it still names how many plan items need a check by hand, so it never reads as 'nothing left to look at'",
    () => doneRep.complete === true && /🟢 \*\*COMPLETE\*\*/.test(doneRep.markdown) && /1 plan item still to confirm manually on the stand/.test(doneRep.markdown),
    () => ({ complete: doneRep.complete, reasons: doneRep.reasons, head: doneRep.markdown.split("\n")[2] }));
  // RC-9: the combined gate can PASS on a REAL, non-empty closed ledger — every task done,
  // its rows built, a green machine table, a gate-clean run ⇒ complete:true / 🟢 COMPLETE with no gate/dispatch/not-applicable
  // reason (the pass path every CLI golden's exit-2 assertion left unproven).
  const closedSet = { planVersion: RUN.planVersion, tasks: [
    { id: "c-a", file: "c-a.md", group: "Form build", pageKey: "main", status: "done", notes: "", rows: [{ label: "Form page", outcomeKind: "built", outcome: "built" }] },
    { id: "c-b", file: "c-b.md", group: "Child build", pageKey: "child:C1", status: "done", notes: "", rows: [{ label: "Fields — 1 expected", outcomeKind: "built", outcome: "built" }] },
  ] };
  // The banner names the input mode that ran: `--from` is the canonical close command, `--built` the replay.
  const fromRep = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: closedSet, dir: tmp("result-report-from"), source: "--from <migration-folder>" }).markdown;
  const builtRep = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: closedSet, dir: tmp("result-report-built"), source: "--built <file>" }).markdown;
  check("result report: the banner names the input mode that ran — `--verify --from … --tasks …` on a composed run, `--built` only on a replay",
    () => fromRep.includes("`migrate.mjs --verify --from <migration-folder> --tasks <dir>`") && !fromRep.includes("--built")
      && builtRep.includes("`migrate.mjs --verify --built <file> --tasks <dir>`"),
    () => ({ from: fromRep.split("\n").find((l) => l.includes("Written by")), built: builtRep.split("\n").find((l) => l.includes("Written by")) }));
  const passRep = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: closedSet, dir: tmp("result-report-pass") });
  check("renderFinalReport (RC-9): a NON-empty ledger of closed tasks + a green machine table + a gate-clean run PASSES — complete:true, 🟢 COMPLETE, zero verdict reasons (the pass path the CLI goldens never exercised)",
    () => passRep.complete === true && /🟢 \*\*COMPLETE\*\*/.test(passRep.markdown) && passRep.reasons.length === 0,
    () => ({ complete: passRep.complete, reasons: passRep.reasons }));

  // BUILT IS NOT EXERCISED. A page whose build tasks never opened it after a save is reported as such: the verdict
  // counts what a browser check exercised, not only what the read-back found. The count is the `Browser checks: N`
  // line each page-writing task writes under `## Notes`; a missing line counts as 0.
  check("browserChecksOf: reads N off the plain, listed or bold `Browser checks: N — …` line, and null when there is none",
    () => browserChecksOf("Browser checks: 2 — 1: loads clean; 2: confirms the fix") === 2
      && browserChecksOf("- **Browser checks:** 0 — the user chose no browser") === 0
      && browserChecksOf("## Notes\nsome prose\n") === null && browserChecksOf("") === null,
    () => [browserChecksOf("Browser checks: 2 — x"), browserChecksOf("- **Browser checks:** 0 — y")]);
  {
    // Only a field line sets the count: prose ABOUT the line — a quoted example, a fenced one, a mention mid-sentence
    // or in inline code — never flips the number a verdict rests on, and a later field line corrects an earlier one.
    const real = "Browser checks: 2 — loads clean; fix confirmed";
    const cases = {
      quoted: [`${real}`, "> Browser checks: 0 — <why>"].join("\n"),
      fenced: [`${real}`, "```text", "Browser checks: 0 — <why>", "```"].join("\n"),
      tildeFence: ["~~~", "Browser checks: 3 — example", "~~~", "Browser checks: 0 — the user chose no browser"].join("\n"),
      inline: [`${real}`, "The brief's shape is `Browser checks: 0 — <why>`; mine is above."].join("\n"),
      corrected: ["Browser checks: 0 — not yet", "- Browser checks: 1 — loads clean after the fix"].join("\n"),
    };
    const got = Object.fromEntries(Object.entries(cases).map(([k, v]) => [k, browserChecksOf(v)]));
    check("browserChecksOf: a quoted, fenced or inline example never sets the count; the last FIELD line wins, so a builder corrects its count by writing it again",
      () => JSON.stringify(got) === JSON.stringify({ quoted: 2, fenced: 2, tildeFence: 0, inline: 2, corrected: 1 }),
      () => got);
  }
  const pageTask = (id, pageKey, notes, writesTo = `page:${pageKey}`) => ({ id, file: `${id}.md`, group: "Page build", pageKey,
    writesTo, status: "done", notes, rows: [{ label: `Form page ${id}`, outcomeKind: "built", outcome: "built" }] });
  const exercisedRep = (tasks, dir) => renderFinalReport({ result: RUN, verifyRes: greenVerify,
    set: { planVersion: RUN.planVersion, tasks }, dir });
  const allChecked = exercisedRep([pageTask("e-b", "main", "Browser checks: 0 — read-back only"),
    pageTask("e-a", "main", "Browser checks: 1 — loads clean"), pageTask("e-c", "child:C1", "Browser checks: 2 — loads; fix confirmed")],
  tmp("result-report-exercised"));
  check("exercised: every page whose last built task reports `Browser checks: ≥1` keeps 🟢 COMPLETE, no not-exercised section and no stderr note",
    () => allChecked.complete === true && /🟢 \*\*COMPLETE\*\*/.test(allChecked.markdown) && allChecked.verdictColour === "green"
      && !/Not exercised in a browser/.test(allChecked.markdown) && unexercisedNote(allChecked) === "",
    () => allChecked.markdown.split("\n")[2]);
  {
    // The exercised section, byte for byte: each page beside its last built task, the count, and the builder's own
    // words after the dash, so the number a 🟢 verdict rests on is read next to what each check answered.
    const md = allChecked.markdown;
    const from = md.indexOf("## Exercised in a browser");
    const got = from < 0 ? [] : md.slice(from).split("\n\n## ")[0].split("\n").filter((l) => l.startsWith("- ") || l.startsWith("## "));
    const want = [
      "## Exercised in a browser (2)",
      "- **Main page** (`page:main`) — [Page build](e-a.md), 1 check: loads clean",
      "- **C1 page** (`page:child:C1`) — [Page build](e-c.md), 2 checks: loads; fix confirmed",
    ];
    const pageNames = got.slice(1).map((l) => l.replace(/^- \*\*[^*]+\*\* /, "- **<page>** "));
    const wantNames = want.slice(1).map((l) => l.replace(/^- \*\*[^*]+\*\* /, "- **<page>** "));
    check("exercised: a 🟢 run quotes each exercised page's `Browser checks` prose beside its count, from the page's last built task",
      () => got[0] === want[0] && JSON.stringify(pageNames) === JSON.stringify(wantNames),
      () => ({ got, want }));
    const bare = exercisedRep([pageTask("b-a", "main", "Browser checks: 1")], tmp("result-report-exercised-bare"));
    check("exercised: a `Browser checks: N` line with no prose is named as such beside the page, not left blank",
      () => bare.verdictColour === "green" && /, 1 check: no account of what the checks answered$/m.test(bare.markdown),
      () => bare.markdown.slice(bare.markdown.indexOf("## Exercised")));
  }
  const lastChunkUnchecked = exercisedRep([pageTask("k-a", "main", "Browser checks: 1 — loads clean"),
    pageTask("k-b", "main", "Browser checks: 0 — saved the handlers")], tmp("result-report-last-chunk"));
  check("exercised: a page whose LAST built chunk reports no check is unexercised even though an earlier chunk checked it — the page is opened as it finally stands",
    () => lastChunkUnchecked.verdictColour === "orange" && lastChunkUnchecked.counts.unexercised === 1,
    () => lastChunkUnchecked.markdown.split("\n")[2]);
  {
    // THE LAST SAVE, NOT THE LAST TASK. The item mini page of a real run: its build task opened it after its save,
    // and a later repair recorded outcomes only. The two notes are that run's own words.
    const built = pageTask("v3-build", "child:C1", "Browser checks: 1 — 1: page-smoke edit mode on item \"Spare parts kit\": ready in 6.5 s, all fields populated");
    const recordOnly = "Browser checks: 0 — this repair saved no page (accounting-only repair), so there was no save to check.";
    const marked = exercisedRep([built, pageTask("v3-repair", "child:C1", `${recordOnly}\n\nPage saved: no`)], tmp("result-report-unsaved-later"));
    const unmarked = exercisedRep([built, pageTask("v3-repair", "child:C1", recordOnly)], tmp("result-report-unsaved-unmarked"));
    check("exercised (last save): a later task that writes `Page saved: no` leaves the check made after the page's last save standing — 🟢, quoting the saving task's check",
      () => marked.verdictColour === "green" && marked.counts.unexercised === 0
        && /\[Page build\]\(v3-build\.md\), 1 check: 1: page-smoke edit mode on item/.test(marked.markdown),
      () => marked.markdown.split("\n")[2]);
    check("exercised (last save): without the line a later task is taken to have saved, so the page stays unexercised — prose alone never excuses a check",
      () => unmarked.verdictColour === "orange" && unmarked.counts.unexercised === 1, () => unmarked.markdown.split("\n")[2]);
    // A check made after the last save counts whichever task made it, and a real save after it still starts over.
    const laterCheck = exercisedRep([pageTask("lc-a", "main", "Browser checks: 0 — saved the handlers"),
      pageTask("lc-b", "main", "Browser checks: 1 — page-smoke after the save\nPage saved: no")], tmp("result-report-later-check"));
    const savedAgain = exercisedRep([pageTask("sa-a", "main", "Browser checks: 1 — loads clean"),
      pageTask("sa-b", "main", "Browser checks: 0 — read only\nPage saved: no"), pageTask("sa-c", "main", "Browser checks: 0 — saved the layout")],
    tmp("result-report-saved-again"));
    check("exercised (last save): a check by a task that saved nothing counts for the save before it; a later real save without a check is unexercised again",
      () => laterCheck.verdictColour === "green" && savedAgain.verdictColour === "orange" && savedAgain.counts.unexercised === 1,
      () => [laterCheck.markdown.split("\n")[2], savedAgain.markdown.split("\n")[2]]);
    check("exercised (last save): `Page saved: no` inside a fence or a quote is prose, and `Page saved: yes` is a save",
      () => savedPage("```\nPage saved: no\n```") && savedPage("> Page saved: no") && savedPage("Page saved: yes")
        && !savedPage("- **Page saved:** no") && !savedPage("Page saved: yes\nPage saved: no"),
      () => [savedPage("```\nPage saved: no\n```"), savedPage("> Page saved: no"), savedPage("- **Page saved:** no")]);
  }
  {
    // A REAL RUN'S BROWSER VERDICT. Every page-writing task of a benchmark run, in queue order, with its own
    // `Browser checks:` line and queue position (fixtures/mbcontract-v3-browser). Its no-save tasks are what the run ended on for three
    // pages; marked `Page saved: no`, the run is exercised, and unmarked it reproduces the run's own 🟠 verdict.
    const v3 = JSON.parse(fs.readFileSync(path.join(DIR, "fixtures", "mbcontract-v3-browser", "tasks.json"), "utf8")).tasks;
    const v3Tasks = (mark) => v3.map((t) => ({ ...pageTask(t.id, t.pageKey, `${t.browserChecks}${mark && t.unsaved ? "\n\nPage saved: no" : ""}`, t.writesTo),
      file: t.file, group: t.group || "Page build", status: t.status, order: t.order }));
    const marked = exercisedRep(v3Tasks(true), tmp("result-report-v3-marked"));
    const unmarked = exercisedRep(v3Tasks(false), tmp("result-report-v3-unmarked"));
    // The pages the "Not exercised" section lists — that section only, up to the next heading.
    const unexercisedOf = (rep) => rep.markdown.slice(rep.markdown.indexOf("## Not exercised")).split("\n## ")[0].split("\n")
      .filter((l) => l.startsWith("- **")).map((l) => /\(`([^`]+)`\)/.exec(l)?.[1]).sort();
    check("exercised (v3 run): the fixture is the run's 16 page-writing tasks over 5 pages, 6 of them no-save",
      () => v3.length === 16 && new Set(v3.map((t) => t.writesTo)).size === 5 && v3.filter((t) => t.unsaved).length === 6,
      () => v3.map((t) => [t.id, t.writesTo, t.unsaved]));
    check("exercised (v3 run): with its no-save tasks marked `Page saved: no`, the run's five pages are all exercised and the verdict is 🟢 COMPLETE",
      () => marked.verdictColour === "green" && marked.counts.unexercised === 0 && /🟢 \*\*COMPLETE\*\*/.test(marked.markdown),
      () => marked.markdown.split("\n")[2]);
    check("exercised (v3 run): unmarked, it ends as the run did — 🟠 on the item mini page, the form page and the list page",
      () => unmarked.verdictColour === "orange"
        && JSON.stringify(unexercisedOf(unmarked)) === JSON.stringify(["page:child::MbContractItemPage", "page:list", "page:main"]),
      () => unexercisedOf(unmarked));
  }
  {
    // A whole-run build is ONE artifact in the browser verdict, whatever pages it saved: its single
    // `Browser checks: N` line decides all of them at once, as one check line decides one page's last chunk.
    const wholeTask = (notes) => ({ ...pageTask("wh-a", "run", notes, ARTIFACT_WHOLE), group: "Whole run",
      rows: [{ label: "Form page main", pageKey: "main", outcomeKind: "built", outcome: "built" },
        { label: "List page list", pageKey: "list", outcomeKind: "built", outcome: "built" }] });
    const wholeChecked = exercisedRep([wholeTask("Browser checks: 1 — form loads clean")], tmp("result-report-whole-checked"));
    const wholeUnchecked = exercisedRep([wholeTask("Browser checks: 0 — read-back only")], tmp("result-report-whole-unchecked"));
    check("exercised: a whole-run build is one artifact in the browser verdict — one reported check marks the run exercised, none leaves the whole run as the one unexercised entry",
      () => wholeChecked.verdictColour === "green" && wholeChecked.counts.unexercised === 0
        && (wholeChecked.markdown.match(/^- \*\*.*\(`whole`\)/gm) || []).length === 1
        && wholeUnchecked.verdictColour === "orange" && wholeUnchecked.counts.unexercised === 1
        && wholeUnchecked.unexercisedPages.length === 1,
      () => ({ checked: wholeChecked.verdictColour, unchecked: wholeUnchecked.unexercisedPages }));
  }
  const oneUnchecked = exercisedRep([pageTask("u-a", "main", "Browser checks: 1 — loads clean"),
    { ...pageTask("u-b", "child:C1", "Check on stand (row 1): open a C1 record → the Owner field is filled"), status: "done" }],
  tmp("result-report-unexercised"));
  check("not exercised: one page with no task reporting a browser check turns the green verdict into 🟠 BUILT, NOT EXERCISED, keeps the run complete, and lists that page with its `Check on stand` lines",
    () => oneUnchecked.complete === true && oneUnchecked.verdictColour === "orange"
      && /🟠 \*\*BUILT, NOT EXERCISED\*\*/.test(oneUnchecked.markdown) && !/🟢/.test(oneUnchecked.markdown)
      && /## Not exercised in a browser/.test(oneUnchecked.markdown)
      && /the Owner field is filled/.test(oneUnchecked.markdown.slice(oneUnchecked.markdown.indexOf("## Not exercised")))
      && oneUnchecked.counts.unexercised === 1,
    () => oneUnchecked.markdown.slice(0, 1600));
  {
    // Each unexercised page's bullet, byte for byte: its last built task and why that task reports no check, in the
    // builder's words — a refused check, a check never attempted and a missing line are different jobs on the stand.
    const reasons = exercisedRep([pageTask("r-a", "main", "Browser checks: 0 — page-smoke cannot open a list page; no surface available"),
      pageTask("r-b", "child:C1", "Browser checks: 0"), pageTask("r-c", "child:C2", "")], tmp("result-report-unexercised-reasons"));
    const md = reasons.markdown;
    const got = md.slice(md.indexOf("## Not exercised")).split("\n").filter((l) => l.startsWith("- **"))
      .map((l) => l.replace(/^- \*\*[^*]+\*\* /, "- **<page>** "));
    const want = [
      "- **<page>** (`page:main`) — [Page build](r-a.md), `Browser checks: 0`: page-smoke cannot open a list page; no surface available",
      "- **<page>** (`page:child:C1`) — [Page build](r-b.md), `Browser checks: 0`: no account of why",
      "- **<page>** (`page:child:C2`) — [Page build](r-c.md) wrote no `Browser checks` line",
    ];
    check("not exercised: each unexercised page quotes its last built task's `Browser checks` reason, says when there is none, and says when the line is missing",
      () => JSON.stringify(got) === JSON.stringify(want),
      () => ({ got, want }));
  }
  check("not exercised: the 🟠 run keeps `complete` (exit code untouched) and says the unchecked pages on stderr, by name",
    () => /^migrate\.mjs: 🟠 BUILT, NOT EXERCISED — .*Check them on the stand/.test(unexercisedNote(oneUnchecked))
      && unexercisedNote(oneUnchecked).includes(oneUnchecked.unexercisedPages[0]) && oneUnchecked.unexercisedPages.length === 1
      && unexercisedNote({ ...oneUnchecked, complete: false }) === "",
    () => ({ note: unexercisedNote(oneUnchecked), pages: oneUnchecked.unexercisedPages }));
  {
    const nbase = tmp("result-report-browser-none");
    const ndir = path.join(nbase, "build-tasks");
    fs.mkdirSync(ndir, { recursive: true });
    fs.writeFileSync(path.join(nbase, "worklog.md"), "# Worklog\n\nBrowser: none (user: \"I will check the pages myself\")\n");
    const noneRep = exercisedRep([pageTask("n-a", "main", "Browser checks: 0 — the user chose no browser")], ndir);
    check("not exercised: `Browser: none` is honoured — the run ends 🟠 BUILT, NOT EXERCISED and the browser section quotes the recorded answer",
      () => noneRep.verdictColour === "orange" && /🟠 \*\*BUILT, NOT EXERCISED\*\*/.test(noneRep.markdown)
        && /Browser: none \(user: "I will check the pages myself"\)/.test(noneRep.markdown),
      () => noneRep.markdown.slice(noneRep.markdown.indexOf("## Not exercised")));
    const checkedRep = exercisedRep([pageTask("n-b", "main", "Browser checks: 2 — loads clean; fix confirmed")], ndir);
    const sec = checkedRep.markdown.slice(checkedRep.markdown.indexOf("## Not exercised"));
    check("not exercised: under `Browser: none` the section says the user declined the check, so a page whose task reported one is listed without the section claiming nobody opened it",
      () => checkedRep.verdictColour === "orange" && /The user declined the browser check for this run/.test(sec)
        && /including any a build task did report a check for/.test(sec) && !/no build task opened them/.test(sec)
        && /`Browser checks: 2`: loads clean; fix confirmed/.test(sec) && checkedRep.browserAnswerUnread === null,
      () => sec.slice(0, 900));
  }
  {
    // An answer the report could not read is said, not taken for "no answer": without it a recorded `Browser: none`
    // cannot be applied, so the verdict may be greener than the answer earns.
    const lost = path.join(tmp("result-report-browser-unread"), "build-tasks");
    fs.mkdirSync(lost, { recursive: true });
    const lostRep = exercisedRep([pageTask("l-a", "main", "Browser checks: 1 — loads clean")], lost);
    const md = lostRep.markdown;
    const browserAt = md.indexOf("## Browser answer not read");
    check("browser answer unread: a task folder with no `worklog.md` beside it puts `Browser answer not read` first in the browser section, names the missing file, and raises the stderr note",
      () => browserAt > 0 && browserAt < md.indexOf("## Exercised in a browser")
        && /no `worklog\.md` beside the task folder/.test(lostRep.browserAnswerUnread || "")
        && /A recorded `Browser: none` is therefore not applied/.test(md)
        && browserAnswerUnreadNote(lostRep).startsWith("migrate.mjs: ⚠ BROWSER ANSWER NOT READ — no `worklog.md` beside the task folder"),
      () => ({ unread: lostRep.browserAnswerUnread, note: browserAnswerUnreadNote(lostRep), at: browserAt }));
    const dirBase = tmp("result-report-browser-unreadable");
    const blocked = path.join(dirBase, "build-tasks");
    fs.mkdirSync(blocked, { recursive: true });
    fs.mkdirSync(path.join(dirBase, "worklog.md"));
    const blockedRep = exercisedRep([pageTask("l-b", "main", "")], blocked);
    check("browser answer unread: a `worklog.md` that exists but cannot be read says so, and the not-exercised section reads `could not be read`, not `has no Browser: line`",
      () => /could not be read \(E/.test(blockedRep.browserAnswerUnread || "")
        && /Browser answer recorded for this run: none — `worklog\.md` could not be read\./.test(blockedRep.markdown),
      () => ({ unread: blockedRep.browserAnswerUnread }));
    const quiet = exercisedRep([], lost);
    check("browser answer unread: with no page built the answer decides nothing, so there is no finding and no stderr note",
      () => quiet.browserAnswerUnread === null && !/Browser answer not read/.test(quiet.markdown) && browserAnswerUnreadNote(quiet) === "",
      () => ({ unread: quiet.browserAnswerUnread }));
    const ok = path.join(tmp("result-report-browser-read"), "build-tasks");
    fs.mkdirSync(ok, { recursive: true });
    fs.writeFileSync(path.join(path.dirname(ok), "worklog.md"), "# Worklog\n\nRoute: agent\n");
    const okRep = exercisedRep([pageTask("l-c", "main", "Browser checks: 1 — loads clean")], ok);
    check("browser answer unread: a readable `worklog.md` with no `Browser:` line is no read failure — no unread section, no note",
      () => okRep.browserAnswerUnread === null && !/Browser answer not read/.test(okRep.markdown) && browserAnswerUnreadNote(okRep) === "",
      () => ({ unread: okRep.browserAnswerUnread }));
  }
  const nothingBuilt = exercisedRep([pageTask("w-a", "main", "Browser checks: 1 — loads clean"),
    { ...pageTask("w-b", "child:C1", ""), status: "wont-do" }, { ...pageTask("w-c", "child:C2", ""), status: "not-applicable" },
    { ...pageTask("w-d", "child:C3", ""), status: "postponed" }], tmp("result-report-nothing-built"));
  check("exercised: a page whose only task closed wont-do, not-applicable or postponed built nothing, so it never turns the run 🟠",
    () => nothingBuilt.counts.unexercised === 0 && !/🟠/.test(nothingBuilt.markdown) && !/Not exercised in a browser/.test(nothingBuilt.markdown),
    () => nothingBuilt.markdown.split("\n")[2]);
  {
    const dbase = tmp("result-report-browser-declined");
    const ddir = path.join(dbase, "build-tasks");
    fs.mkdirSync(ddir, { recursive: true });
    fs.writeFileSync(path.join(dbase, "worklog.md"), "Browser:none (user: \"no browser\")\n");
    const declinedRep = exercisedRep([pageTask("d-a", "main", "Browser checks: 1 — opened it anyway")], ddir);
    check("not exercised: under `Browser: none` a built page counts as unexercised even when its task reports a check — the user declined the check for the run",
      () => declinedRep.verdictColour === "orange" && declinedRep.counts.unexercised === 1,
      () => declinedRep.markdown.split("\n")[2]);
  }
  const overCap = exercisedRep([pageTask("o-a", "main", "Browser checks: 4 — loads; fix; fix again; fix again")], tmp("result-report-cap"));
  check("cap: a task reporting more than two browser checks is listed as a cap breach — a warning, so the verdict stays 🟢",
    () => overCap.verdictColour === "green" && /Browser checks over the cap of 2/.test(overCap.markdown) && /o-a/.test(overCap.markdown)
      && overCap.counts.capBreaches === 1,
    () => overCap.markdown);
  const redStaysRed = exercisedRep([{ ...pageTask("r-a", "main", ""), status: "todo", rows: [{ label: "Form page r-a" }] }], tmp("result-report-red-unexercised"));
  check("not exercised: an incomplete run stays ⛔ NOT COMPLETE — the browser tier never replaces a red verdict",
    () => redStaysRed.verdictColour === "red" && /⛔ \*\*NOT COMPLETE\*\*/.test(redStaysRed.markdown) && !/🟠/.test(redStaysRed.markdown.split("\n")[2]),
    () => redStaysRed.markdown.split("\n")[2]);

  // TWO WAYS A CLOSED TASK CAN CARRY A WORD NOTHING STANDS BEHIND, neither of which the machine leg can see. The
  // set they are measured against is `closedSet` above, which the check before this one proves reads 🟢 COMPLETE.
  // `DRIFT` is the real thing, merged out of a folder recorded against SET's rows and re-read against SET3's.
  const driftedSet = { planVersion: RUN.planVersion, tasks: [...closedSet.tasks, DRIFT] };
  const driftRep = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: driftedSet, dir: tmp("result-report-drift") });
  check("renderFinalReport: a task closed `done` whose ROWS DRIFTED since its cells were recorded blocks the verdict and is named — the cells were filled against deliverables the plan has since dropped, so no mark re-attaches and the collector sees nothing owed",
    // Its drift and its closure both have to be real, or the reason is asserted over a task the guard never sees.
    () => DRIFT.drifted === true && DRIFT.status === "done" && driftRep.complete === false
      && driftRep.reasons.some((r) => /deliverables CHANGED since its cells were recorded/.test(r)
        && r.includes(DRIFT.file)),
    () => ({ complete: driftRep.complete, reasons: driftRep.reasons }));
  const unreadSet = { planVersion: RUN.planVersion, tasks: [...closedSet.tasks,
    { id: "o-x", file: "o-x.md", group: "Hand-written", pageKey: "main", status: "done", notes: "", origin: "orchestrator", rows: [] }] };
  const unreadRep = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: unreadSet, dir: tmp("result-report-unread") });
  check("renderFinalReport: a task closed `done` whose `## Deliverables` table could not be read blocks the verdict and is named — its status is derived from nothing at all, and no other leg of the verdict looks at the ledger's shape",
    () => unreadRep.complete === false
      && unreadRep.reasons.some((r) => /could not be read/.test(r) && /o-x\.md/.test(r)),
    () => ({ complete: unreadRep.complete, reasons: unreadRep.reasons }));

  // A task closed `not-applicable` with a plan row left unaccounted (no outcomeKind, not a boundary)
  // must NOT let the run read COMPLETE — the same self-assertion guard the row-level n-a boundary already carries.
  const naSet = { planVersion: RUN.planVersion, tasks: [
    { id: "na-x", file: "na-x.md", group: "Custom methods", pageKey: "main", status: "not-applicable", notes: "", rows: [{ label: "Handler — `onSaved`", outcome: "" }] },
  ] };
  const naRep = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: naSet, dir: tmp("result-report-na") });
  check("renderFinalReport : a task waved off `not-applicable` with an unaccounted plan row is NOT COMPLETE — the verdict names it, so a sub-agent cannot close a task not-applicable to bypass the conjunction gate",
    () => naRep.complete === false && /⛔ \*\*NOT COMPLETE\*\*/.test(naRep.markdown)
      && naRep.reasons.some((r) => /closed not-applicable with no recorded decision/.test(r)),
    () => ({ complete: naRep.complete, reasons: naRep.reasons }));

  // a COLLAPSED whole-run task (pageKey "run") whose rows now carry their OWN
  // page must not bleed state across identically-labeled rows on different pages — `Handler — init` not-built on
  // main and built on child:C1. A label-only fallback would mark BOTH not-built.
  const collapseSet = { planVersion: RUN.planVersion, tasks: [
    { id: "whole", file: "whole.md", group: "Whole run", pageKey: "run", status: "partial", notes: "", rows: [
      { label: "Handler — `init`", pageKey: "main", outcomeKind: "not-built", outcomeCause: "needs-decision", outcome: "not-built — needs-decision", outcomeReason: "" },
      { label: "Handler — `init`", pageKey: "child:C1", outcomeKind: "built", outcome: "built", outcomeReason: "" },
    ] },
  ] };
  const vCollapse = { markdown: "", missing: 0, unverified: 0, complete: true, pages: {},
    rows: [{ n: 1, pageKey: "child:C1", group: "Form — Custom methods", deliverable: "Handler — `init`", status: "✅ Done", evidence: "a handler defines `init`", outcome: "ok", kind: "machine", vkType: "handler", owner: "builder" }] };
  const repCollapse = renderFinalReport({ result: RUN, verifyRes: vCollapse, set: collapseSet, dir: tmp("result-report-collapse") });
  const tasksSecC = repCollapse.markdown.slice(repCollapse.markdown.search(/## \d+\. Tasks \(/), repCollapse.markdown.search(/## \d+\. Task details/));
  const lineW = tasksSecC.split("\n").find((l) => l.includes("](whole.md)")) || "";
  check("(collapsed run): a whole-run task's rows keep their OWN page — `Handler — init` not-built on main + built on child:C1 do NOT cross-attribute; the built copy counts Confirmed 1/1 and `needs a decision` appears exactly once (row-page join, no label-only bleed)",
    () => repCollapse.counts.openNotBuilt === 1 && /\| 1\/1 \|/.test(lineW) && (lineW.match(/needs a decision/g) || []).length === 1,
    () => ({ openNotBuilt: repCollapse.counts.openNotBuilt, lineW }));
  const sec1C = repCollapse.markdown.slice(repCollapse.markdown.indexOf("## 1."), repCollapse.markdown.indexOf("## 2."));
  const detC = repCollapse.markdown.slice(repCollapse.markdown.search(/## \d+\. Task details/));
  check("(collapsed run, sections): section 1's Page column shows the not-built row's OWN page (`Form page`, from its pageKey), and Task details lists the whole task with just the main row's decision — the built child:C1 copy is settled, not listed and not bled",
    () => /\| Form page \| Handler/.test(sec1C) && !/\| Whole run \| Handler/.test(sec1C)
      && /## \d+\. Task details/.test(detC) && detC.includes("](whole.md)")
      && (detC.match(/Handler — /g) || []).length === 1,
    () => ({ sec1: sec1C, det: detC.slice(0, 500) }));
  // readDecisions must accept the D-heading grammar variants an agent may write —
  // dash, colon, space, dot after the id — so boundaries citing those decisions are backed, not falsely unbacked.
  {
    const baseG = tmp("result-report-grammar"); fs.mkdirSync(baseG, { recursive: true });
    fs.writeFileSync(path.join(baseG, "decisions.md"), "# Decisions\n\n## D7 — dash title\n\n### D8: colon title\n\n#### D9 space title\n\n## D10. dot title\n");
    const dG = path.join(baseG, "build-tasks");
    const bnd = (id, ref) => ({ id, file: `${id}.md`, group: "Repair", pageKey: "main", status: "partial", kind: "repair", repairRound: 1, notes: "",
      rows: [{ label: `Card action ${id}`, outcomeKind: "not-applicable", outcome: `not-applicable — closed per ${ref}`, outcomeReason: `closed per ${ref}`, na: null }] });
    const repG = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: { planVersion: RUN.planVersion, tasks: [bnd("b7", "D7"), bnd("b8", "D8"), bnd("b9", "D9"), bnd("b10", "D10")] }, dir: dG });
    check("(readDecisions grammar): D-heading variants `## D7 — …`, `### D8: …`, `#### D9 …`, `## D10. …` all parse, so boundaries citing D7–D10 are backed (0 unbacked) and each renders with its title",
      () => repG.counts.unbackedBoundaries === 0
        && /\*\*D7\*\* — dash title/.test(repG.markdown) && /\*\*D8\*\* — colon title/.test(repG.markdown)
        && /\*\*D9\*\* — space title/.test(repG.markdown) && /\*\*D10\*\* — dot title/.test(repG.markdown),
      () => ({ unbacked: repG.counts.unbackedBoundaries, s2: repG.markdown.slice(repG.markdown.indexOf("## 2."), repG.markdown.indexOf("## 3.")) }));
  }
  // A filter the user did not want object-wide is closed `wont-do` under its decision: section 2 lists it with
  // the decision, so the reader learns it was not migrated and has to be added by hand. A `wont-do` citing no
  // recorded decision is not listed there.
  {
    const baseW = tmp("result-report-declined"); fs.mkdirSync(baseW, { recursive: true });
    fs.writeFileSync(path.join(baseW, "decisions.md"), "# Decisions\n\n## D4 — Lookup filters not migrated — add manually: Freedom page rules have no lookup filter\n");
    const dW = path.join(baseW, "build-tasks");
    const wnt = (id, reason) => ({ id, file: `${id}.md`, group: "Logic", pageKey: "main", status: "done", kind: "build", notes: "",
      rows: [{ label: `Filter · ${id}`, outcomeKind: "wont-do", outcome: `wont-do — ${reason}`, outcomeReason: reason, na: null }] });
    const repW = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: { planVersion: RUN.planVersion, tasks: [wnt("Lk", "declined object-wide scope (D4)"), wnt("St", "not wanted")] }, dir: dW });
    const s2 = repW.markdown.slice(repW.markdown.indexOf("## 2."), repW.markdown.indexOf("## 3.") > 0 ? repW.markdown.indexOf("## 3.") : undefined);
    check("report section 2 lists a `wont-do` row that cites a recorded decision, with the decision's title — a declined filter is visible as not migrated",
      () => /Closed by a recorded decision/.test(s2) && /Filter · Lk/.test(s2)
        && /\*\*D4\*\* — Lookup filters not migrated — add manually: Freedom page rules have no lookup filter/.test(s2),
      () => s2);
    check("report section 2 does not list a `wont-do` row that cites no recorded decision",
      () => !/Filter · St/.test(s2), () => s2);
    const summaryN = /\| Boundaries the agent closed \| (\d+)/.exec(repW.markdown)?.[1];
    const headingN = /## 2\. Boundaries the agent closed \((\d+)\)/.exec(repW.markdown)?.[1];
    check("report summary counts the declined row as a boundary closed by a recorded decision, the same number section 2's heading gives",
      () => summaryN === "1" && headingN === "1" && /Boundaries the agent closed \| 1 — with a recorded decision 1 · without 0/.test(repW.markdown),
      () => ({ summaryN, headingN }));
  }
  // decisions.md written as a TABLE (`| D1 | **title** | … |`), per references/migration-documentation.md — the
  // second cell is the title (bold lead lifted). Structured shapes (heading / table) take precedence, so a plain
  // `D<n> —` PROSE line in the same file does NOT register a decision.
  {
    const baseT = tmp("result-report-grammar-table"); fs.mkdirSync(baseT, { recursive: true });
    fs.writeFileSync(path.join(baseT, "decisions.md"),
      "# decisions.md\n\n| # | Decision | Answered by |\n|---|---|---|\n| D1 | **Section boundary — Requests stay Classic.** keeps opening the Classic page | User |\n| D2 | **Section host — new app.** primary package UsrX | User |\n\nD9 — still waiting on the user, not decided yet\n");
    const dT = path.join(baseT, "build-tasks");
    const bndT = (id, ref) => ({ id, file: `${id}.md`, group: "Repair", pageKey: "main", status: "partial", kind: "repair", repairRound: 1, notes: "",
      rows: [{ label: `Card action ${id}`, outcomeKind: "not-applicable", outcome: `not-applicable — closed per ${ref}`, outcomeReason: `closed per ${ref}`, na: null }] });
    const repT = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: { planVersion: RUN.planVersion, tasks: [bndT("t1", "D1"), bndT("t2", "D2")] }, dir: dT });
    check("readDecisions table rows: `| D1 | **title** | … |` parses (bold lead as the title), so boundaries citing D1/D2 are backed (0 unbacked) and each renders with its title",
      () => repT.counts.unbackedBoundaries === 0
        && /\*\*D1\*\* — Section boundary — Requests stay Classic/.test(repT.markdown)
        && /\*\*D2\*\* — Section host — new app/.test(repT.markdown),
      () => ({ unbacked: repT.counts.unbackedBoundaries, s2: repT.markdown.slice(repT.markdown.indexOf("## 2."), repT.markdown.indexOf("## 3.")) }));
    const repProse = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: { planVersion: RUN.planVersion, tasks: [bndT("t9", "D9")] }, dir: dT });
    check("readDecisions precedence: a plain `D9 — …` PROSE line in a table/heading file does NOT back a boundary — structured shapes win, so a citation of that id stays a question (1 unbacked)",
      () => repProse.counts.unbackedBoundaries === 1 && repProse.reasons.some((r) => /boundary closed by the agent with NO recorded decision/.test(r)),
      () => ({ unbacked: repProse.counts.unbackedBoundaries, reasons: repProse.reasons }));
  }
  // A plain-line-only decisions.md (no heading / table): the dated line IS the sanctioned shape, so a boundary
  // citing it is backed.
  {
    const baseP = tmp("result-report-grammar-plain"); fs.mkdirSync(baseP, { recursive: true });
    fs.writeFileSync(path.join(baseP, "decisions.md"), "# decisions.md\n\nD3 — plain dated line boundary decision\nD4: another decision\n");
    const dP = path.join(baseP, "build-tasks");
    const bndP = (id, ref) => ({ id, file: `${id}.md`, group: "Repair", pageKey: "main", status: "partial", kind: "repair", repairRound: 1, notes: "",
      rows: [{ label: `Card action ${id}`, outcomeKind: "not-applicable", outcome: `not-applicable — closed per ${ref}`, outcomeReason: `closed per ${ref}`, na: null }] });
    const repP = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: { planVersion: RUN.planVersion, tasks: [bndP("p3", "D3"), bndP("p4", "D4")] }, dir: dP });
    check("readDecisions plain lines: in a file with no heading/table, `D3 — …` and `D4: …` parse, so boundaries citing them are backed (0 unbacked)",
      () => repP.counts.unbackedBoundaries === 0
        && /\*\*D3\*\* — plain dated line boundary decision/.test(repP.markdown)
        && /\*\*D4\*\* — another decision/.test(repP.markdown),
      () => ({ unbacked: repP.counts.unbackedBoundaries, s2: repP.markdown.slice(repP.markdown.indexOf("## 2."), repP.markdown.indexOf("## 3.")) }));
  }

  // renderFinalReport unit — the refused-ledger path at the source. `readMergedTaskDir` over a
  // folder whose frozen split is corrupt returns `refused` with `tasks: []`; renderFinalReport must NOT read that
  // empty task list as "everything closed" — `refused` forces `complete: false` and a verdict reason naming it.
  {
    const dRef = path.join(tmp("refused-unit"), "build-tasks");
    syncTaskDir(dRef, RUN, OPTS);
    fs.writeFileSync(path.join(dRef, SPLIT_FILE), "{ broken");
    const refusedSet = readMergedTaskDir(dRef, RUN, OPTS);
    const refRep = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: refusedSet, dir: dRef });
    check("renderFinalReport: a refused/unreadable ledger is complete:false with a verdict reason naming it — an empty `tasks: []` from a REFUSED read is never mistaken for a fully-closed run (the false-green this PR targets)",
      () => refusedSet.refused === true && refRep.complete === false
        && refRep.reasons.some((r) => /task ledger could not be read/.test(r))
        && /⛔ \*\*NOT COMPLETE\*\*/.test(refRep.markdown),
      () => ({ refused: refusedSet.refused, complete: refRep.complete, reasons: refRep.reasons }));
  }
  // THE DECISION MARKER: what section 1 quotes. A `needs-decision` row whose task notes carry
  // `Decision needed (row N): …` shows that sentence; a boundary whose reason cites a recorded decision is
  // information, one that cites nothing is a question; a decision the reason cites but nobody recorded is named.
  {
    const base2 = tmp("result-report-markers");
    const d2 = path.join(base2, "build-tasks");
    fs.mkdirSync(base2, { recursive: true });
    fs.writeFileSync(path.join(base2, "decisions.md"), "# Decisions\n\n## D7 — Print is not migrated (2026-09-17)\n\nno printables exist.\n");
    syncTaskDir(d2, RUN, OPTS);
    const t2 = readTaskDir(d2).find((t) => t.rows.length >= 3);
    const f2 = path.join(d2, t2.file);
    let text2 = setOutcome(allBuilt(fs.readFileSync(f2, "utf8")), 1, "not-built — needs-decision");
    text2 = setOutcome(text2, 2, "not-applicable — approved by D7, see decisions");
    text2 = setOutcome(text2, 3, "not-applicable — nothing to build here, D99 says so");
    text2 += "\nDecision needed (row 1): keep the Classic allow-list behaviour (a) or drop it as inert in Freedom (b)?\nCheck on stand (row 1): open any record → the field is read-only.\n";
    fs.writeFileSync(f2, text2);
    const set2 = readMergedTaskDir(d2, RUN, OPTS);
    const rep2 = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: set2, dir: d2 });
    check("markers: section 1 quotes the `Decision needed (row N)` line verbatim as the decision the person has to make",
      () => /\| 1 \| .* \| keep the Classic allow-list behaviour \(a\) or drop it as inert in Freedom \(b\)\? \| /.test(rep2.markdown),
      () => rep2.markdown.slice(rep2.markdown.indexOf("## 1."), rep2.markdown.indexOf("## 2.")));
    check("boundaries: an `n-a` citing a decision that decisions.md records is listed as information with the decision's title; one citing a decision nobody recorded is a question and names the missing reference — and only the latter is a verdict reason",
      () => { const s2 = rep2.markdown.slice(rep2.markdown.indexOf("## 2."), rep2.markdown.indexOf("## 3."));
        return /Closed by a recorded decision \(1\)/.test(s2) && /\*\*D7\*\* — Print is not migrated/.test(s2)
          && /Without a recorded decision \(1\)/.test(s2) && /cites D99, not found in decisions\.md/.test(s2)
          && rep2.reasons.some((r) => /1 boundary closed by the agent with NO recorded decision/.test(r)); },
      () => ({ reasons: rep2.reasons, s2: rep2.markdown.slice(rep2.markdown.indexOf("## 2."), rep2.markdown.indexOf("## 3.")) }));

    // splitDecided: a not-built row whose SAME (page,label) is closed n-a with a RECORDED decision in ANOTHER
    // task is reclassified as decided — it leaves section 1 for the informational part of section 2. Hand-built so
    // the two tasks share a deliverable (the Applicants shape: init not-built in the build task, n-a by D18 in the
    // repair task). `dir` is d2, whose decisions.md records D7.
    {
      const shared = "Handler — `dup`";
      const A = { id: "bd-a", file: "bd-a.md", group: "Build", pageKey: "main", status: "partial", notes: "",
        rows: [{ label: shared, outcomeKind: "not-built", outcomeCause: "needs-decision", outcome: "not-built — needs-decision", outcomeReason: "" }] };
      const B = { id: "bd-b", file: "bd-b.md", group: "Repair round 1", pageKey: "main", status: "partial", kind: "repair", repairRound: 1, notes: "",
        rows: [{ label: shared, outcomeKind: "not-applicable", outcome: "not-applicable — superseded, per D7", outcomeReason: "superseded, per D7", na: null }] };
      const rep4 = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: { tasks: [A, B], planVersion: RUN.planVersion }, dir: d2 });
      const sec1 = rep4.markdown.slice(rep4.markdown.indexOf("## 1."), rep4.markdown.indexOf("## 2."));
      check("splitDecided: a not-built row whose same deliverable is n-a'd with a recorded decision elsewhere is 'not built BY DECISION' (section 2), NOT an open question (section 1)",
        () => /\| Plan items not built BY DECISION \| 1 \|/.test(rep4.markdown) && rep4.counts.decidedNotBuilt === 1
          && rep4.counts.openNotBuilt === 0 && !sec1.includes(shared)
          && !rep4.reasons.some((r) => /recorded NOT BUILT/.test(r)),
        () => ({ counts: rep4.counts, reasons: rep4.reasons, sec1 }));

      // decision B: a code mentioned as an INCIDENTAL comparison ("like D7 …") is NOT a load-bearing citation, so
      // the boundary stays a question (unbacked) even though decisions.md records D7 — while a real "per D7" does
      // authorise it. Guards against an accidental/parallel mention flipping a boundary to closed.
      const boundary = (reason) => ({ id: "bx", file: "bx.md", group: "Repair", pageKey: "main", status: "partial", kind: "repair", repairRound: 1, notes: "",
        rows: [{ label: "Card action - Export", outcomeKind: "not-applicable", outcome: "not-applicable - " + reason, outcomeReason: reason, na: null }] });
      const repIncidental = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: { tasks: [boundary("nothing to build, like D7 in the Leads section")], planVersion: RUN.planVersion }, dir: d2 });
      const repCited = renderFinalReport({ result: RUN, verifyRes: greenVerify, set: { tasks: [boundary("nothing to build here, per D7")], planVersion: RUN.planVersion }, dir: d2 });
      check("decisionRefs (B): an incidental 'like D7' does NOT authorise a boundary (stays a question / verdict reason); a load-bearing 'per D7' does",
        () => repIncidental.counts.unbackedBoundaries === 1
          && repIncidental.reasons.some((r) => /boundary closed by the agent with NO recorded decision/.test(r))
          && repCited.counts.unbackedBoundaries === 0
          && !repCited.reasons.some((r) => /NO recorded decision/.test(r)),
        () => ({ incidental: repIncidental.counts, cited: repCited.counts }));

      // taskRows — a not-built plan item on ONE page must not bleed onto a
      // same-labeled row on ANOTHER page. Two tasks share the deliverable label but live on different pages: one
      // not-built (main), one built and machine-confirmed (child:C1). A whole-run label fallback matching by
      // bare label would mark BOTH rows not-built; taskRows falls back to the label ONLY for the synthetic `run`
      // task, so the child's row stays confirmed (Not built "—") and only the main task carries the open question.
      const shBleed = "Handler — `save`";
      const bA = { id: "bl-a", file: "bl-a.md", group: "Form build", pageKey: "main", status: "partial", notes: "",
        rows: [{ label: shBleed, outcomeKind: "not-built", outcomeCause: "needs-decision", outcome: "not-built — needs-decision", outcomeReason: "" }] };
      const bC = { id: "bl-c", file: "bl-c.md", group: "Child build", pageKey: "child:C1", status: "done", notes: "",
        rows: [{ label: shBleed, outcomeKind: "built", outcome: "built", outcomeReason: "" }] };
      const vBleed = { markdown: "", missing: 0, unverified: 0, complete: true, pages: {},
        rows: [{ n: 1, pageKey: "child:C1", group: "Form — Custom methods", deliverable: shBleed, status: "✅ Done", evidence: "a handler defines `save`", outcome: "ok", kind: "machine", vkType: "handler", owner: "builder" }] };
      const repBleed = renderFinalReport({ result: RUN, verifyRes: vBleed, set: { tasks: [bA, bC], planVersion: RUN.planVersion }, dir: d2 });
      const secTasks = repBleed.markdown.slice(repBleed.markdown.search(/## \d+\. Tasks \(/), repBleed.markdown.search(/## \d+\. Task details/));
      const lineA = secTasks.split("\n").find((l) => l.includes("](bl-a.md)")) || "";
      const lineC = secTasks.split("\n").find((l) => l.includes("](bl-c.md)")) || "";
      check("taskRows: a not-built row on `main` does NOT bleed onto a same-labeled built row on `child:C1` — the child task's Not-built cell stays `—` while only the main task carries the open question; one open question in all",
        () => repBleed.counts.openNotBuilt === 1
          && /save/.test(lineA) && /needs a decision/.test(lineA)
          && !/needs a decision/.test(lineC) && lineC.trim().endsWith("| — |"),
        () => ({ openNotBuilt: repBleed.counts.openNotBuilt, lineA, lineC }));
    }
  }

  // AC-4/AC-5: a REAL `--built` payload carrying the three new optional fields (schemaName, handlers,
  // viewModelConfig) is accepted end to end, and the report names the page by its Freedom schemaName rather than
  // the engine key — a field-name typo or a validator that rejected the new keys would fail here.
  {
    const baseN = tmp("result-report-schemaname");
    const dN = path.join(baseN, "build-tasks");
    cliR(["--tasks", dN], MANIFEST);
    const builtN = path.join(baseN, "built.json");
    const mainEntity = RUN.entity || "X";
    fs.writeFileSync(builtN, JSON.stringify({ pages: { main: {
      viewConfig: { items: [{ type: "crt.Input", name: "AField", control: "$A" }] },
      packageName: "UsrX", parentSchemaName: "FormPageTemplate", entitySchemaName: mainEntity,
      schemaUId: "33333333-3333-4333-8333-333333333333", schemaName: "UsrDemo_FormPage",
      handlers: "[{ request: \"crt.SaveRecordRequest\", handler: async (r, n) => n?.handle(r) }]",
      viewModelConfig: { attributes: { A: {} } },
    } } }));
    const outN = path.join(baseN, "report.md");
    const runN = cliR(["--verify", "--built", builtN, "--tasks", dN, "--out", outN], MANIFEST);
    check("CLI: a --built payload with schemaName/handlers/viewModelConfig is accepted (no exit-1 shape/validator error) and the report names the page by its Freedom schemaName, not the engine key",
      () => runN.status === 2 && !/cannot read --built|Expected/.test(runN.stderr || "")
        && /UsrDemo_FormPage/.test(fs.readFileSync(outN, "utf8")) && !/\| Form page \|/.test(fs.readFileSync(outN, "utf8")),
      () => ({ status: runN.status, stderr: (runN.stderr || "").slice(0, 300), hasName: /UsrDemo_FormPage/.test(fs.readFileSync(outN, "utf8")) }));
  }
}


/* ================================================================================================
   "What is startable NOW", answered by the engine instead of by each orchestrator.
   The claim under test is an EQUIVALENCE, not a second scheduler: the same predicate `--start`
   refuses through is the one the query reports, so the two cannot drift. Every check below pairs
   its claim with an anti-vacuity check, because "no two members share an artifact" and "nothing is
   withheld" are both trivially true of an empty answer.
   ================================================================================================ */
console.log("\n===== the startable set — one predicate, two callers =====");
{
  // A folder brought to a known state, with every dependency dispatched/signed/closed the way a real run does.
  const folderAt = (closeThrough = 0) => {
    const d = tmp("next");
    syncTaskDir(d, RUN, OPTS);
    let m = 0;
    for (const t of [...SET.tasks].sort((a, b) => a.order - b.order)) {
      if (t.order > closeThrough) break;
      runTask(d, t.id, RUN, OPTS, m); m += 2;
    }
    return d;
  };
  const answerOf = (d) => startableTasks(syncTaskDir(d, RUN, OPTS), d);
  const idsOf = (list) => list.map((x) => (x.task || x).id);
  const HEAD = SET.tasks.find((t) => t.order === 1).id;          // the reference cache: the only task with no deps

  // ---- T1 (R1) — the head of the queue, and everything behind it withheld -----------------------
  {
    const d = folderAt(0);
    const a = answerOf(d);
    check("T1 fixture (anti-vacuity): the fresh folder really holds a dependency CHAIN — exactly one task has no `dependsOn`, and the other eleven wait on it directly or transitively, so 'withholds what waits' is not a claim about an empty list",
      () => SET.tasks.filter((t) => (t.dependsOn || []).length === 0).length === 1 && SET.tasks.length === 12,
      () => SET.tasks.map((t) => ({ id: t.id, dep: t.dependsOn })));
    check("T1 (R1): on a fresh folder the answer names the head of the queue and NOTHING else — the orchestrator asks which task to start instead of reading the `Step` column off a derived index",
      () => a.verdict === NEXT_STARTABLE && idsOf(a.startable).join(",") === HEAD,
      () => ({ verdict: a.verdict, startable: idsOf(a.startable) }));
    check("T1 (R1): every other task is WITHHELD with the cause that holds it — `deps`, naming the open task(s) it waits on, so an empty-looking queue is never unexplained",
      () => a.withheld.length === SET.tasks.length - 1 && a.withheld.every((w) => w.cause === HOLD_DEPS && w.tasks.length > 0),
      () => a.withheld.map((w) => ({ id: w.task.id, cause: w.cause, on: idsOf(w.tasks || []) })));
    fs.rmSync(d, { recursive: true, force: true });
  }

  // ---- the vocabulary is CHECKED, not free text ------------------------------------------------
  // A cause or a verdict spelled differently from the published constant reaches a caller as a string that
  // matches nothing, and that caller's `else` branch then silently does the wrong thing. Same rule the status
  // vocabulary in this module already carries.
  {
    const d = folderAt(1);
    const a = answerOf(d);
    check("vocabulary (anti-vacuity): the sampled answer really carries a verdict AND at least one withheld cause, so the membership check below reads something",
      () => !!a.verdict && a.withheld.length > 0, () => ({ verdict: a.verdict, withheld: a.withheld.length }));
    check("vocabulary: every verdict and every cause the query emits is one of the published constants — a caller branching on these strings must never meet a spelling nobody declared",
      () => NEXT_VERDICTS.includes(a.verdict)
        && [...a.withheld, ...a.held].every((w) => HOLD_CAUSES.includes(w.cause)),
      () => ({ verdict: a.verdict, causes: [...new Set([...a.withheld, ...a.held].map((w) => w.cause))] }));
    fs.rmSync(d, { recursive: true, force: true });
  }

  // ---- T1b (R1) — several unblocked at once, in queue order ------------------------------------
  {
    const d = folderAt(2);   // reference cache + scaffolding closed: the four page builds are all unblocked
    const a = answerOf(d);
    check("T1b fixture (anti-vacuity): closing the cache and the scaffolding really unblocks MORE THAN ONE task — an ordering claim over a one-member answer is vacuous",
      () => a.startable.length > 1, () => ({ verdict: a.verdict, startable: idsOf(a.startable) }));
    check("T1b (R1): the answer is the whole set of tasks startable right now, in QUEUE order — an orchestrator can fan out from one call instead of asking once per page",
      () => a.verdict === NEXT_STARTABLE
        && a.startable.map((t) => t.order).join(",") === [...a.startable].sort((x, y) => x.order - y.order).map((t) => t.order).join(","),
      () => a.startable.map((t) => ({ order: t.order, id: t.id })));
    fs.rmSync(d, { recursive: true, force: true });
  }

  // ---- T3 (R2) — the set is mutually exclusive with ITSELF on `writesTo` ------------------------
  {
    const d = folderAt(2);
    // An orchestrator-authored task on an artifact the plan already schedules — the case SKILL.md 7.2 rule 5
    // describes verbatim ("copy the `writesTo` from the task whose page it touches").
    fs.writeFileSync(path.join(d, "zz-orchestrator-main.md"),
      `---\nid: orch0001\nstatus: todo\norigin: orchestrator\npageKey: main\ngroup: Extra main work\norder: 99\nwritesTo: page:main\n---\n\n## Notes\nAdded by the orchestrator.\n`);
    const a = answerOf(d);
    check("T3 fixture (anti-vacuity): the folder really holds TWO todo tasks writing `page:main` and an answer with SEVERAL writers in it — so 'no two members share an artifact' is a claim about a real choice and not about a one-member list",
      () => {
        const set = syncTaskDir(d, RUN, OPTS);
        return set.tasks.filter((t) => t.writesTo === "page:main" && t.status === "todo").length === 2
          && a.startable.filter((t) => t.writesTo).length > 1;
      }, () => ({ pair: syncTaskDir(d, RUN, OPTS).tasks.filter((t) => t.writesTo === "page:main").map((t) => ({ id: t.id, dep: t.dependsOn })), startable: idsOf(a.startable) }));
    check("T3 (R2): no two tasks in ONE answer write the same artifact — over a real folder the write chain already serializes them (the second writer waits on the first), so the answer carries at most one writer per artifact and an orchestrator may fan the whole set out at once",
      () => new Set(a.startable.filter((t) => t.writesTo).map((t) => t.writesTo)).size === a.startable.filter((t) => t.writesTo).length,
      () => a.startable.map((t) => ({ id: t.id, w: t.writesTo })));
    // ---- the PER-TASK overlap arm (R2) — a writer that is already DISPATCHED ---------------------
    // The set rule below holds a second writer while BOTH are merely `todo`. The OTHER arm is the one the gate
    // refuses through: a conflicting writer with an OPEN CLOCK. Nothing above opens one, so `overlap` — a live
    // branch of the query and the only cause the CLI renders as "is being written by" — was reached solely
    // through `--start`, and the refuse loop that names it was silently vacuous.
    // The write chain is what keeps the ORDER-99 task above away from this arm: a same-artifact task added AFTER
    // the engine's writer waits on it, so `deps` answers first. A task added BEFORE it does not — the chain points
    // the other way — so it meets the open clock itself, which is the only shape that reaches `overlap` on a real
    // folder.
    {
      const od = folderAt(2);
      const writer = syncTaskDir(od, RUN, OPTS).tasks.find((t) => t.writesTo === "page:main");
      startTask(od, writer.id, RUN, { ...OPTS, dispatchToken: "tok-main" }, null, AT(30));
      fs.writeFileSync(path.join(od, "zz-orchestrator-main.md"),
        `---\nid: orch0002\nstatus: todo\norigin: orchestrator\npageKey: main\ngroup: Extra main work\norder: 0\nwritesTo: page:main\n---\n\n## Notes\nAdded by the orchestrator.\n`);
      const ov = answerOf(od);
      const w = ov.withheld.find((x) => x.task.id === "orch0002");
      check("T3 fixture (anti-vacuity): the engine's own `page:main` writer really holds an OPEN CLOCK here, and the orchestrator's task does NOT wait on it — without both, the overlap arm is never reached and the assertion below would pass over a cause nothing produced",
        () => !!readTimingsFile(od).running[writer.id]
          && !(syncTaskDir(od, RUN, OPTS).tasks.find((t) => t.id === "orch0002")?.dependsOn || []).includes(writer.id),
        () => ({ running: Object.keys(readTimingsFile(od).running), writer: writer.id,
          deps: syncTaskDir(od, RUN, OPTS).tasks.find((t) => t.id === "orch0002")?.dependsOn }));
      check("T3 (R2): a task whose artifact is being written by a DISPATCHED task is WITHHELD as `overlap`, naming that writer — the arm `--start` refuses through, reported before a sub-agent is sent at a page somebody else is already editing",
        () => w?.cause === HOLD_OVERLAP && idsOf(w.tasks).join(",") === writer.id,
        () => ({ withheld: ov.withheld.map((x) => ({ id: x.task.id, cause: x.cause, on: idsOf(x.tasks || []) })) }));
      // …and the LINE that renders it. `overlap` is the one cause whose sentence names the ARTIFACT rather than
      // the task waited on, so a caller reading stdout learns which deliverable is busy — and that sentence had no
      // reader anywhere until here. It needs its OWN folder: the CLI re-cuts with the DEFAULT budget, so a folder
      // sliced with the test budget is reshaped out from under the clock opened above.
      {
        const cbase = tmp("cli-overlap");
        const cdir = path.join(cbase, "tasks");
        const cman = path.join(cbase, "manifest.json");
        fs.writeFileSync(cman, JSON.stringify(MANIFEST));
        const cli = (...args) => cliFileApproved(cman, ...args);
        cli("--tasks", cdir);
        const busy = readTaskDir(cdir).find((t) => t.writesTo);
        cli("--tasks", cdir, "--start", busy.id);
        // Added BEFORE the running writer in queue order, for the same reason as above: behind it the write chain
        // would answer `deps` and the overlap arm would never be reached.
        fs.writeFileSync(path.join(cdir, "zz-orchestrator-overlap.md"),
          `---\nid: orch0003\nstatus: todo\norigin: orchestrator\npageKey: ${busy.pageKey}\ngroup: Extra work\norder: 0\nwritesTo: ${busy.writesTo}\n---\n\n## Notes\nAdded by the orchestrator.\n`);
        // A second orchestrator task, on an artifact NOBODY else writes, so the folder still has something to hand
        // out: the withheld list is rendered under the STARTABLE verdict, and an answer with nothing startable
        // prints only what is in flight — which is where the overlap line would have gone unread again.
        fs.writeFileSync(path.join(cdir, "zz-orchestrator-free.md"),
          `---\nid: orch0004\nstatus: todo\norigin: orchestrator\npageKey: ${busy.pageKey}\ngroup: Unrelated work\norder: 0\nwritesTo: notes:extra\n---\n\n## Notes\nAdded by the orchestrator.\n`);
        const ovCli = cli("--tasks", cdir, "--next");
        check("T3 fixture (anti-vacuity): the folder the CLI cut really has a DISPATCHED writer with an open clock and a second task on that same artifact — else the rendered line below is asserted over an answer that never reaches the overlap arm",
          () => !!readTimingsFile(cdir).running[busy.id]
            && readTaskDir(cdir).filter((t) => t.writesTo === busy.writesTo).length === 2,
          () => ({ running: Object.keys(readTimingsFile(cdir).running), busy: busy.id,
            onArtifact: readTaskDir(cdir).filter((t) => t.writesTo === busy.writesTo).map((t) => t.id) }));
        check("T3 (R2, CLI): the overlap is RENDERED — stdout names the busy ARTIFACT and the task writing it, not the generic 'waits on N task(s)' every other cause prints",
          () => (ovCli.stdout || "").includes("`" + busy.writesTo + "` is being written by " + busy.id),
          () => ({ status: ovCli.status, stdout: ovCli.stdout, stderr: ovCli.stderr }));
        fs.rmSync(cbase, { recursive: true, force: true });
      }
      fs.rmSync(od, { recursive: true, force: true });
    }
    fs.rmSync(d, { recursive: true, force: true });
    // …and the SET-LEVEL rule itself, which does not depend on that chain existing. `chainMerged` is what makes
    // two same-artifact tasks unreachable at once TODAY; the answer's own contract is that it never names two
    // writers of one artifact, so it is asserted directly rather than being left to a property of the merge that
    // a later change to the queue could quietly remove.
    {
      const bare = tmp("next-set-rule");
      const twin = (id, order) => ({ id, order, file: `${id}.md`, status: "todo", origin: "engine",
        pageKey: "main", group: "Page build", writesTo: "page:main", dependsOn: [], rows: [] });
      const solo = { ...twin("solo0001", 3), writesTo: "page:list", pageKey: "list" };
      const tasks = [twin("first001", 1), twin("second01", 2), solo];
      const hand = startableTasks({ tasks }, bare);
      check("T3 fixture (anti-vacuity): with the chain removed, the per-task predicate really does pass BOTH writers of `page:main` — so the exclusion below is the set rule doing the work and nothing else",
        () => tasks.filter((t) => t.writesTo === "page:main").every((t) => startBlocker(t, tasks, {}) === null),
        () => tasks.map((t) => ({ id: t.id, blocker: startBlocker(t, tasks, {}) })));
      check("T3 (R2): the answer excludes its own members against each other — the FIRST writer of an artifact in queue order is named, the second is withheld as `sequenced`, and a task on a different artifact is unaffected",
        () => hand.startable.map((t) => t.id).join(",") === "first001,solo0001"
          && hand.withheld.length === 1 && hand.withheld[0].task.id === "second01"
          && hand.withheld[0].cause === HOLD_SEQUENCED && hand.withheld[0].tasks[0].id === "first001",
        () => ({ startable: hand.startable.map((t) => t.id), withheld: hand.withheld.map((w) => ({ id: w.task.id, cause: w.cause })) }));
      fs.rmSync(bare, { recursive: true, force: true });
    }
  }

  // ---- T2 (R4) — the answer AGREES with `--start`, in both directions ---------------------------
  {
    const src = folderAt(2);
    const inFlightId = SET.tasks.find((t) => t.order === 3).id;
    startTask(src, inFlightId, RUN, { ...OPTS, dispatchToken: "tok-inflight" }, null, AT(30));
    const a = answerOf(src);
    check("T2 fixture (anti-vacuity): the folder really holds all three states at once — an OPEN clock, a non-empty startable set and a non-empty withheld set — so neither direction of the equivalence below is asserted over nothing",
      () => Object.keys(readTimingsFile(src).running).length > 0 && a.startable.length > 0 && a.withheld.length > 0,
      () => ({ running: Object.keys(readTimingsFile(src).running), startable: idsOf(a.startable), withheld: a.withheld.length }));
    // ACCEPT DIRECTION — each against its OWN copy of the folder, because starting one changes the answer for the rest.
    check("T2 (R4, accept): every task the query NAMES is accepted by `--start` on the same folder — the query does not advertise work the gate would then refuse",
      () => a.startable.every((t) => {
        const copy = tmp("next-accept");
        fs.cpSync(src, copy, { recursive: true });
        const res = startTask(copy, t.id, RUN, OPTS, null, AT(40));
        fs.rmSync(copy, { recursive: true, force: true });
        return res.started?.id === t.id;
      }), () => idsOf(a.startable));
    // REFUSE DIRECTION — and with the SAME cause, which is what makes this one predicate rather than two rules.
    check("T2 (R4, refuse): every task the query WITHHOLDS for a per-task cause is refused by `--start` with that same cause, naming the same task(s) — agreement produced by one predicate, not by two rules kept in step by hand",
      () => a.withheld.filter((w) => w.cause !== HOLD_SEQUENCED).every((w) => {
        const copy = tmp("next-refuse");
        fs.cpSync(src, copy, { recursive: true });
        const res = startTask(copy, w.task.id, RUN, OPTS, null, AT(40));
        fs.rmSync(copy, { recursive: true, force: true });
        if (res.started) return false;
        if (w.cause === HOLD_DEPS) return (res.blockedByDeps || []).map((x) => x.id).sort().join(",") === idsOf(w.tasks).sort().join(",");
        if (w.cause === HOLD_OVERLAP) return (res.blockedByOverlap || []).map((x) => x.id).sort().join(",") === idsOf(w.tasks).sort().join(",");
        if (w.cause === HOLD_DECISION) return (res.blockedByDecision?.tasks || []).map((x) => x.id).sort().join(",") === idsOf(w.tasks).sort().join(",");
        return !!res.unread;
      }), () => a.withheld.map((w) => ({ id: w.task.id, cause: w.cause, on: idsOf(w.tasks || []) })));
    // HELD DIRECTION — the class an equivalence can skip. A task the query holds for its STATUS must be
    // refused by `--start` too: a gate that stamped a clock on it would send a sub-agent at work somebody has
    // already decided to stop, while the query was still printing it as a decision nobody has made.
    check("T2 (R4, refuse): a task the query HOLDS for its status is refused by `--start` on the same folder — the held class is part of the equivalence, not an exception to it",
      () => {
        const copy = tmp("next-held");
        fs.cpSync(src, copy, { recursive: true });
        const target = a.startable[0];
        editFrontMatter(copy, target.id, "status", "blocked");
        const heldAnswer = answerOf(copy);
        const res = startTask(copy, target.id, RUN, OPTS, null, AT(40));
        fs.rmSync(copy, { recursive: true, force: true });
        return heldAnswer.held.some((h) => h.task.id === target.id && h.cause === HOLD_STATUS)
          && !res.started && res.blockedByStatus === "blocked";
      }, () => ({ startable: idsOf(a.startable) }));
    // LEDGER DIRECTION — a broken dispatch ledger makes the gate refuse EVERY id, so a per-task cause computed as
    // if the ledger were healthy publishes a cause the gate would not give. A query that answered `deps` here
    // while `--start` on that same id answered with the ledger refusal would be two callers of one predicate disagreeing
    // on one folder, which is precisely the invariant the whole design rests on.
    check("T2 (R4, refuse): with the dispatch ledger broken, every cause the query publishes is the one `--start` actually gives for that id — the ledger outranks the per-task causes in the answer exactly as it does in the gate",
      () => {
        const copy = tmp("next-ledger");
        fs.cpSync(src, copy, { recursive: true });
        // Close a still-open task with no dispatch record: that is what the ledger audit fails on, and every task
        // still open is then refused by the gate for the ledger rather than for its own cause.
        editFrontMatter(copy, a.startable[0].id, "status", "done");
        const led = answerOf(copy);
        if (led.verdict !== NEXT_LEDGER || !led.withheld.length) { fs.rmSync(copy, { recursive: true, force: true }); return false; }
        const ok = led.withheld.every((w) => {
          const one = tmp("next-ledger-one");
          fs.cpSync(copy, one, { recursive: true });
          const res = startTask(one, w.task.id, RUN, OPTS, null, AT(40));
          fs.rmSync(one, { recursive: true, force: true });
          if (res.started) return false;
          if (w.cause === HOLD_UNREAD) return !!res.unread;
          if (w.cause === HOLD_STATUS) return !!res.blockedByStatus;
          // everything else must carry the ledger cause, and the gate must answer with the ledger refusal
          return w.cause === HOLD_LEDGER && res.blockedByDispatch?.failing.length > 0;
        });
        fs.rmSync(copy, { recursive: true, force: true });
        return ok;
      },
      () => "the query must not publish a per-task cause the gate would not give while the ledger is failing");
    // …and the more specific truth is not thrown away, only demoted: it is what will hold the task once the
    // books are repaired, which is the next thing the reader needs.
    check("T2 (R4): the relabelled entry keeps what will hold the task AFTER the ledger is repaired, as `underlying` — demoted, never discarded",
      () => {
        const copy = tmp("next-ledger-underlying");
        fs.cpSync(src, copy, { recursive: true });
        editFrontMatter(copy, a.startable[0].id, "status", "done");
        const led = answerOf(copy);
        const relabelled = led.withheld.filter((w) => w.cause === HOLD_LEDGER);
        fs.rmSync(copy, { recursive: true, force: true });
        return relabelled.length > 0 && relabelled.every((w) => HOLD_CAUSES.includes(w.underlying) && w.underlying !== HOLD_LEDGER);
      }, () => "every ledger-relabelled entry carries its original cause under `underlying`");
    fs.rmSync(src, { recursive: true, force: true });
  }

  // ---- the fourth per-task cause (R4) — a file the engine could not read ------------------------
  // `--start` refuses it rather than rewriting it, so the query must withhold it for the same reason: advertising
  // it would send a sub-agent at a file whose `## Notes` are the only record of work already done on a stand.
  {
    const d = tmp("next-unread");
    const set0 = syncTaskDir(d, RUN, OPTS);
    const victim = set0.tasks.find((t) => t.order === 1);
    // Unterminated front matter — the same corruption the `--start` refusal is asserted over.
    fs.writeFileSync(path.join(d, victim.file), `---\nid: ${victim.id}\nstatus: todo\n\n## Notes\nwork already done on the stand\n`);
    const set = syncTaskDir(d, RUN, OPTS);
    const a = startableTasks(set, d);
    check("R4 fixture (anti-vacuity): the folder really holds a task the engine REFUSED to read — else the withholding below is asserted over a file it could parse perfectly well",
      () => set.tasks.some((t) => t.id === victim.id && t.unread),
      () => set.tasks.filter((t) => t.unread).map((t) => t.id));
    check("R4 (unread): the query withholds an unreadable task with cause `unread` and names the file — the same refusal `--start` makes, out of the same predicate, so nothing is advertised that the gate would then refuse",
      () => {
        const w = a.withheld.find((x) => x.task.id === victim.id);
        const res = startTask(d, victim.id, RUN, OPTS, null, AT(0));
        return w?.cause === HOLD_UNREAD && w.file === victim.file && res.started === null && res.unread === victim.file;
      }, () => a.withheld.map((w) => ({ id: w.task.id, cause: w.cause, file: w.file })));
    // …and the VERDICT the corrupted head produces, which the assertions above never reached. Corrupting the one
    // task with no dependencies withholds every other task behind it, so nothing is startable and nothing is in
    // flight — the definition of a run that cannot move itself. Raised on the pull request: asserting the
    // per-task cause while leaving the verdict and the exit code unchecked tests half the answer.
    check("R4 (unread): the corrupted head leaves the run STUCK — nothing startable, nothing in flight — and the CLI says so with a non-zero exit, not just a withheld entry",
      () => a.verdict === NEXT_STUCK && a.startable.length === 0 && a.inFlight.length === 0,
      () => ({ verdict: a.verdict, startable: idsOf(a.startable), inFlight: idsOf(a.inFlight) }));
    // (No CLI leg here: this folder is cut with the test budget, and the CLI re-slices with the DEFAULT one, so a
    // spawned run reads a differently-shaped folder and would assert about a state this block never built. The
    // stuck verdict's CLI exit code is covered where the folder IS cut by the CLI — see T4.)
    fs.rmSync(d, { recursive: true, force: true });
  }

  // ---- T4 (R6) — a clock is NOT work in flight --------------------------------------------------
  // The defect this pins: a task recorded `blocked` KEEPS its clock (only a settled
  // task's clock is closed), so a mode that reads the raw clock reports a halted run as `waiting` — at a passing
  // exit code, forever. That is precisely the silent stall this feature exists to remove.
  {
    const d = tmp("next-blocked");
    syncTaskDir(d, RUN, OPTS);
    startTask(d, HEAD, RUN, { ...OPTS, dispatchToken: "tok-head" }, null, AT(0));
    editFrontMatter(d, HEAD, "status", "blocked");
    const set = syncTaskDir(d, RUN, OPTS, null);
    const a = startableTasks(set, d);
    check("T4 fixture (anti-vacuity): the blocked task's clock really is STILL OPEN and its status really is `blocked` — the whole point is that those two facts disagree, and a mode reading the clock alone cannot tell",
      () => !!readTimingsFile(d).running[HEAD] && set.tasks.find((t) => t.id === HEAD).status === "blocked",
      () => ({ running: readTimingsFile(d).running, status: set.tasks.find((t) => t.id === HEAD)?.status }));
    check("T4 (R6): a `blocked` task with an open clock is NOT work in flight — the answer is the failing not-in-flight verdict, so an orchestrator is never left polling a run that cannot change",
      () => a.verdict === NEXT_STUCK && a.inFlight.length === 0,
      () => ({ verdict: a.verdict, inFlight: idsOf(a.inFlight), startable: idsOf(a.startable) }));
    check("T4 (R6): the verdict names what holds the run — the blocked task is reported as HELD by its status, and every other task by the dependency it waits on",
      () => a.held.some((h) => h.task.id === HEAD && h.cause === HOLD_STATUS) && a.withheld.length > 0,
      () => ({ held: a.held.map((h) => ({ id: h.task.id, cause: h.cause })), withheld: a.withheld.length }));
    fs.rmSync(d, { recursive: true, force: true });
  }

  // ---- T5 (R3) — the four empty answers are distinguishable -------------------------------------
  {
    // FINISHED — every task settled, nothing left to hand out.
    const dFin = folderAt(SET.tasks.length);
    const aFin = startableTasks(syncTaskDir(dFin, RUN, OPTS), dFin);
    check("T5 fixture (anti-vacuity): the finished folder really has every task SETTLED and a dispatch record for each — else `finished` would be indistinguishable from a ledger failure",
      () => {
        const set = syncTaskDir(dFin, RUN, OPTS);
        return set.tasks.every((t) => t.status === "done") && set.dispatch.failing.length === 0;
      }, () => syncTaskDir(dFin, RUN, OPTS).tasks.map((t) => t.status));
    check("T5 (R3, finished): a folder whose every task has settled answers `finished` with an empty set and nothing withheld — the run is over, and that is not a failure",
      () => aFin.verdict === NEXT_FINISHED && aFin.startable.length === 0 && aFin.withheld.length === 0 && aFin.held.length === 0,
      () => ({ verdict: aFin.verdict, startable: idsOf(aFin.startable), withheld: aFin.withheld.length, held: aFin.held.length }));
    fs.rmSync(dFin, { recursive: true, force: true });

    // WAITING — work dispatched, the rest behind it. The commonest empty answer, and NOT an error.
    const dW = folderAt(1);
    const scaffold = SET.tasks.find((t) => t.order === 2).id;
    startTask(dW, scaffold, RUN, { ...OPTS, dispatchToken: "tok-scaffold" }, null, AT(20));
    const aW = startableTasks(syncTaskDir(dW, RUN, OPTS), dW);
    check("T5 (R3, waiting): with a task in flight and every remaining task behind it, the answer is `waiting` — an orchestrator polls, and the run does NOT fail",
      () => aW.verdict === NEXT_WAITING && aW.startable.length === 0 && aW.inFlight.map((t) => t.id).join(",") === scaffold,
      () => ({ verdict: aW.verdict, startable: idsOf(aW.startable), inFlight: idsOf(aW.inFlight) }));
    fs.rmSync(dW, { recursive: true, force: true });

    // LEDGER — a closure nobody was dispatched for. Answered ONCE for the folder, not once per task.
    const dL = folderAt(0);
    const victim = SET.tasks.find((t) => t.order === 3).id;
    editFrontMatter(dL, victim, "status", "done");
    const setL = syncTaskDir(dL, RUN, OPTS);
    const aL = startableTasks(setL, dL);
    check("T5 fixture (anti-vacuity): the ledger folder really holds a closed task with NO dispatch record, and more than one task is otherwise open — so 'answered once for the folder' is a claim about a real choice",
      () => setL.dispatch.failing.length > 0 && setL.tasks.filter((t) => t.status === "todo").length > 1,
      () => ({ failing: setL.dispatch.failing.map((t) => t.id), todo: setL.tasks.filter((t) => t.status === "todo").length }));
    check("T5 (R3, ledger): a failing dispatch ledger is answered ONCE for the whole folder — the verdict is `ledger`, the set is empty and no task is named startable while the books are broken, exactly as `--start` refuses",
      () => aL.verdict === NEXT_LEDGER && aL.startable.length === 0 && aL.dispatch.failing.length > 0,
      () => ({ verdict: aL.verdict, startable: idsOf(aL.startable), failing: aL.dispatch.failing.map((t) => t.id) }));
    fs.rmSync(dL, { recursive: true, force: true });
  }
}


console.log("\n===== migrate.mjs --tasks <dir> --next (CLI) =====");
{
  // The CLI has no `run: 0` to hand it, so it slices this fixture with the REAL default budget — which collapses
  // it to one build task plus one review. That is the right shape for this block: the build is startable, the
  // review waits on it, so both directions of the answer exist at the smallest size the engine produces.
  const base = tmp("cli-next");
  // A directory and a manifest whose names carry a SPACE and shell metacharacters, on purpose: the printed command
  // is the deliverable, and a wrapper that fires only on whitespace would hand `&` or `$` straight to the shell —
  // which is a command-injection surface, not a quoting nit, because this block then runs the string through one.
  const dir = path.join(base, "build & tasks");
  const manifestPath = path.join(base, "the $manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(MANIFEST));
  const cliFile = (...args) => cliFileApproved(manifestPath, ...args);
  cliFile("--tasks", dir);

  const fresh = cliFile("--tasks", dir, "--next");
  const cmdLines = (out) => (out || "").split("\n").map((l) => l.trim()).filter((l) => l.includes("--start "));
  check("--next (anti-vacuity): the folder the CLI cut really holds MORE THAN ONE task, one of which waits on another — else 'names the startable one and withholds the rest' is a claim about a one-task folder",
    () => {
      const set = readTaskDir(dir);
      return set.length > 1 && set.some((t) => t.dependsOn.length > 0);
    }, () => readTaskDir(dir).map((t) => ({ id: t.id, dep: t.dependsOn })));
  check("--next: a folder with work to hand out exits 0 and NAMES the startable task(s) — the orchestrator asks the engine instead of re-deriving the schedule off a derived report",
    () => fresh.status === 0 && /task\(s\) STARTABLE NOW/.test(fresh.stdout || "") && cmdLines(fresh.stdout).length >= 1,
    () => ({ status: fresh.status, stdout: fresh.stdout, stderr: fresh.stderr }));
  check("--next (R7): the answer does NOT also tell the caller to hand tasks out in the order the index lists — two answers to one question on one stream is the contradiction this mode exists to end",
    () => !/`Step` order/.test(fresh.stdout || "") && !/Hand ONE task file at a time/.test(fresh.stdout || ""),
    () => fresh.stdout);
  check("--next (R3): every task it withholds is named WITH the cause that holds it — an empty-looking queue with no reason is exactly what sends a caller back to reading index.md",
    () => /WITHHELD/.test(fresh.stdout || "") && /waits on \d+ task\(s\)/.test(fresh.stdout || ""),
    () => fresh.stdout);

  // R5 — the printed command is the deliverable: run it verbatim, through a shell, and it must start that task.
  {
    const cmd = cmdLines(fresh.stdout)[0];
    // The id goes through the same encoder as every other element — it is front matter, not a value the engine
    // necessarily minted — so the golden unwraps it rather than assuming it was printed bare.
    const startedId = cmd.split("--start ")[1].trim().replace(/^["']|["']$/g, "");
    const ran = spawnSync(cmd, { shell: true, encoding: "utf8" });
    check("--next (R5): the command printed beside a task is directly RUNNABLE as printed — quoted paths and all, on a folder and a manifest whose names contain spaces — and it starts exactly that task",
      () => ran.status === 0 && new RegExp(`DISPATCH TOKEN for \`${startedId}\``).test(ran.stdout || "")
        && readTaskDir(dir).find((t) => t.id === startedId)?.status === "in-progress",
      () => ({ cmd, status: ran.status, stdout: (ran.stdout || "").slice(0, 400), stderr: (ran.stderr || "").slice(0, 400) }));
    // …and with that task in flight and the rest behind it, the answer is `waiting` and the run does NOT fail.
    const waiting = cliFile("--tasks", dir, "--next");
    check("--next (R3): with work in flight and everything else behind it the answer is NOTHING STARTABLE YET and the exit code is 0 — waiting is the commonest empty answer and it is not an error",
      () => waiting.status === 0 && /NOTHING STARTABLE YET/.test(waiting.stdout || "") && /IN FLIGHT:/.test(waiting.stdout || ""),
      () => ({ status: waiting.status, stdout: waiting.stdout, stderr: waiting.stderr }));

    // F2 — waiting is not a reason to stop naming a decision. With one task in flight and another recorded
    // `blocked`, the held task must still be named, and the printed figures must add up to `total`.
    {
      const copy = tmp("cli-next-held");
      fs.cpSync(dir, copy, { recursive: true });
      const other = readTaskDir(copy).find((t) => t.id !== startedId && t.status === "todo");
      editFrontMatter(copy, other.id, "status", "blocked");
      const cliCopy = spawnSync(process.execPath, [MIGRATE, manifestPath, "--tasks", copy, "--next"], { encoding: "utf8" });
      check("--next (R3): a task held for a DECISION is named on the waiting verdict too — something else being in flight does not make it stop needing one, and leaving it out is the halted task reading as normal waiting, one task smaller",
        () => /NOTHING STARTABLE YET/.test(cliCopy.stdout || "")
          && /HELD — somebody has to decide/.test(cliCopy.stdout || "")
          && cliCopy.stdout.includes(other.id)
          && / 1 task\(s\) in flight and 1 behind them /.test(cliCopy.stdout || ""),
        () => ({ status: cliCopy.status, held: other.id, stdout: cliCopy.stdout }));
      fs.rmSync(copy, { recursive: true, force: true });
    }

    // R6 — the same folder, with that in-flight task recorded `blocked`. Its clock is still open.
    editFrontMatter(dir, startedId, "status", "blocked");
    const stuck = cliFile("--tasks", dir, "--next");
    check("--next (R6): a task recorded `blocked` with its clock still OPEN is not reported as in flight — the CLI does NOT exit clean on that folder, because an orchestrator reading a passing code here would poll a run that can never change",
      () => stuck.status === 2 && /NOTHING STARTABLE AND NOTHING IN FLIGHT/.test(stuck.stdout || "")
        && /RUN HALTED/.test(stuck.stderr || "") && !!readTimingsFile(dir).running[startedId],
      () => ({ status: stuck.status, stdout: stuck.stdout, stderr: stuck.stderr, running: readTimingsFile(dir).running }));
    check("--next (R6): the halted answer names the blocked task as a DECISION rather than a schedule, and says why a clock alone is not work in flight",
      () => /HELD — somebody has to decide/.test(stuck.stdout || "") && /KEEPS its clock/.test(stuck.stdout || ""),
      () => stuck.stdout);
  }
  // F4 — a refusal prints NOTHING WRITTEN and names no task, so it must not exit like an answer. Every other
  // `--next` non-answer exits 2; a frozen cut the plan cannot resolve must not exit 0 beside that banner.
  {
    fs.writeFileSync(path.join(dir, SPLIT_FILE), JSON.stringify({ planVersion: "nope", items: "not a list" }));
    const refused = spawnSync(process.execPath, [MIGRATE, manifestPath, "--tasks", dir, "--next"], { encoding: "utf8" });
    check("--next (R3): a frozen split the plan cannot resolve is a REFUSAL, not an answer — it prints NOTHING WRITTEN and exits non-zero, like every other --next non-answer",
      () => refused.status !== 0 && /NOTHING WRITTEN/.test(refused.stdout || ""),
      () => ({ status: refused.status, stdout: refused.stdout, stderr: refused.stderr }));
  }
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // The FINISHED answer, end to end: a folder whose every task has settled with a dispatch record for each.
  const base = tmp("cli-next-done");
  const dir = path.join(base, "build-tasks");
  const manifestPath = path.join(base, "m.json");
  fs.writeFileSync(manifestPath, JSON.stringify(MANIFEST));
  const cliFile = (...args) => cliFileApproved(manifestPath, ...args);
  cliFile("--tasks", dir);
  const CLI_OPTS = checklistOpts(MANIFEST);
  for (const t of [...buildTaskSet(RUN, CLI_OPTS).tasks].sort((a, b) => a.order - b.order)) {
    runTask(dir, t.id, RUN, CLI_OPTS, t.order * 2);
  }
  const done = cliFile("--tasks", dir, "--next");
  check("--next (anti-vacuity): the folder really is fully settled with a clean dispatch ledger — else `finished` would be indistinguishable from the ledger verdict below",
    () => readTaskDir(dir).every((t) => t.status === "done") && dispatchAudit(readTaskDir(dir), dir).failing.length === 0,
    () => readTaskDir(dir).map((t) => t.status));
  check("--next (R3): a fully settled folder exits 0 and says the build is FINISHED, pointing at the migration result report rather than at another task",
    () => done.status === 0 && /all \d+ task\(s\) have settled/.test(done.stdout || "") && /--verify --tasks/.test(done.stdout || ""),
    () => ({ status: done.status, stdout: done.stdout }));

  // …and the LEDGER verdict: one closure nobody was dispatched for, answered ONCE for the folder.
  const victim = readTaskDir(dir)[0];
  fs.rmSync(path.join(dir, TIMINGS_FILE), { force: true });
  const ledger = cliFile("--tasks", dir, "--next");
  check("--next (R3): a broken dispatch ledger is answered ONCE for the whole folder, not once per task — it exits 2 and advertises NO id, because `--start` would refuse every one of them",
    () => ledger.status === 2 && /closed task\(s\) have no/.test(ledger.stdout || "")
      && !/STARTABLE NOW/.test(ledger.stdout || "") && /DISPATCH GATE/.test(ledger.stderr || ""),
    () => ({ status: ledger.status, stdout: (ledger.stdout || "").slice(0, 600), stderr: (ledger.stderr || "").slice(0, 300) }));
  check("--next (R3): the failing files are named ONCE, on stderr, by the same writer every other mode's dispatch gate uses — the answer points at them instead of printing a second copy a reader could take for a second finding",
    () => (ledger.stderr || "").includes(victim.file) && !(ledger.stdout || "").includes(victim.file)
      && /on stderr/.test(ledger.stdout || ""),
    () => ({ stdoutHasFile: (ledger.stdout || "").includes(victim.file), stderr: (ledger.stderr || "").slice(0, 400) }));
  // F5 — the stdin note qualifies PRINTED COMMANDS, so it must follow the commands and not a substring of the
  // prose. The ledger answer's own text names `--start` while dispatching nothing; a note about "each command
  // above" under it describes none.
  {
    const ledgerStdin = cliTasks(["--tasks", dir, "--next"], MANIFEST);
    check("--next: the stdin advisory follows the printed COMMANDS, not the word `--start` in the prose — under a verdict that dispatches nothing there are no commands for it to qualify",
      () => !/read the manifest from stdin/.test(ledgerStdin.stdout || "") && !/STARTABLE NOW/.test(ledgerStdin.stdout || ""),
      () => ({ status: ledgerStdin.status, stdout: (ledgerStdin.stdout || "").slice(0, 600) }));
  }
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // THE FLAG REFUSALS. Each of these WRITES the folder before the answer would be printed, so a single call would
  // describe a state the reader cannot identify — before the write or after it.
  const base = tmp("cli-next-flags");
  const dir = path.join(base, "build-tasks");
  cliTasks(["--tasks", dir], MANIFEST);
  const someId = readTaskDir(dir)[0].id;
  const splitPath = path.join(base, "split.json");
  fs.writeFileSync(splitPath, JSON.stringify({ planVersion: RUN.planVersion, items: FULL_SPLIT.items }, null, 2));
  for (const [label, args] of [["--start", ["--start", someId]], ["--route", ["--route"]],
    ["--verify", ["--verify", "--built", "nope.json"]], ["--split", ["--split", splitPath]]]) {
    const res = cliTasks(["--tasks", dir, "--next", ...args], MANIFEST);
    check(`--next + ${label}: exit 1 with an actionable message and NO answer printed — the other flag moves the folder, so one call could only describe a state the reader cannot place`,
      () => res.status === 1 && /--next/.test(res.stderr || "") && (res.stdout || "").trim() === "",
      () => ({ label, status: res.status, stdout: res.stdout, stderr: res.stderr }));
  }
  const alone = spawnSync(process.execPath, [MIGRATE, "-", "--next"], { cwd: DIR, input: JSON.stringify(MANIFEST), encoding: "utf8" });
  check("--next without --tasks: exit 1 — it answers a question about a task FOLDER, and without one there is nothing to answer about",
    () => alone.status === 1 && /--tasks/.test(alone.stderr || ""),
    () => ({ status: alone.status, stderr: alone.stderr }));
  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n===== the hand-off readers: planApprovalLine / worklogRoute =====");
{
  // The two facts a hand-off refuses on are read from files a PERSON writes, so the readers are pinned on the
  // shapes those files take and on the near-misses that must not pass.
  const V = "plan-4f9c2ab17e03";
  check("planApprovalLine: a `Plan version:` line naming the version is the approval, returned without its list marker",
    () => planApprovalLine(`# Decisions\n- Approved by: user\n- Plan version: \`${V}\`\n`, V) === `Plan version: \`${V}\``);
  const BY = "- Approved by: user\n";
  check("planApprovalLine: the version must be the WHOLE `Plan version:` value — a prefix or an extension of it is a different plan",
    () => planApprovalLine(`${BY}- Plan version: \`plan-4f9c\``, V) === null && planApprovalLine(`${BY}- Plan version: \`${V}0\``, V) === null
      && planApprovalLine(`${BY}- Plan version: \`plan-4f9c2ab17e03-b\``, V) === null);
  check("planApprovalLine: the version on a line that is not a `Plan version:` field is not an approval",
    () => planApprovalLine(`${BY}- Rationale: supersedes ${V}`, V) === null && planApprovalLine("", V) === null
      && planApprovalLine(`${BY}Plan version ${V} rejected`, V) === null && planApprovalLine(`${BY}- Plan version: ${V}`, null) === null);
  check("planApprovalLine: an entry that names the version with no (or an empty) `Approved by:` is not an approval — a scope change records the new version before it is approved",
    () => planApprovalLine(`## 2026-09-30 — Scope change\n- Decision: drop a page\n- Plan version: \`${V}\`\n`, V) === null
      && planApprovalLine(`## Scope change\n- Approved by:\n- Plan version: ${V}\n`, V) === null);
  check("planApprovalLine: `Approved by:` and `Plan version:` must be in the SAME `## ` entry",
    () => planApprovalLine(`## Earlier\n${BY}- Plan version: plan-000000000000\n## Scope change\n- Plan version: ${V}\n`, V) === null);
  check("planApprovalLine: the full template entry passes, bold field names too, and its `Plan version` line is returned",
    () => planApprovalLine(`## Scope change\n- Plan version: ${V}\n## 2026-09-30 — Plan approved\n- Decision: build\n- Rationale: ok\n${BY}- Plan version: \`${V}\`\n- Affects: all\n`, V) === `Plan version: \`${V}\``
      && planApprovalLine(`## Plan approved\n- **Approved by:** user\n- **Plan version:** \`${V}\`\n`, V) === `**Plan version:** \`${V}\``);
  check("worklogRoute: a plain, bold or listed `Route:` line is read, and the LAST one wins",
    () => worklogRoute("Route: agent") === "Route: agent" && worklogRoute("- **Route:** `inline`") === "Route: inline"
      && worklogRoute("Route: agent\n## later\nRoute: codex\n") === "Route: codex",
    () => [worklogRoute("Route: agent"), worklogRoute("- **Route:** `inline`"), worklogRoute("Route: agent\nRoute: codex")]);
  check("worklogRoute: a line that only mentions a route, or an empty `Route:`, is not the route",
    () => worklogRoute("- the Route: line is written in 7.0") === null && worklogRoute("Route:") === null
      && worklogRoute("") === null && RESUME_FILE === "resume.md");
  check("worklogRoute: only a 7.0 route is a route — each of agent · codex · copilot · inline is read, a trailing note is kept",
    () => DISPATCH_ROUTES.every((r) => worklogRoute(`Route: ${r}`) === `Route: ${r}`)
      && worklogRoute("- **Route:** `inline` (the host has no sub-agents)") === "Route: inline (the host has no sub-agents)",
    () => DISPATCH_ROUTES.map((r) => worklogRoute(`Route: ${r}`)));
  check("browserAnswerOf: the value of a `Browser:` line, read by the rule the gate reads it — with or without the space, a trailing quote ignored — and null for no line",
    () => browserAnswerOf("Browser: none (user: \"no\")") === "none" && browserAnswerOf(worklogBrowser("Browser:none")) === "none"
      && browserAnswerOf(worklogBrowser("- **Browser:** `page-smoke`")) === "page-smoke" && browserAnswerOf(null) === null,
    () => [browserAnswerOf("Browser: none"), browserAnswerOf(worklogBrowser("Browser:none")), worklogBrowser("- **Browser:** `page-smoke`")]);
  check("worklogBrowser: each of page-smoke · surface · none is an answer, a plain, bold or listed line is read, a trailing quote is kept, and the LAST one wins",
    () => BROWSER_ANSWERS.every((a) => worklogBrowser(`Browser: ${a}`) === `Browser: ${a}`)
      && worklogBrowser("- **Browser:** `page-smoke` (user: \"yes, use Chrome\")") === "Browser: page-smoke (user: \"yes, use Chrome\")"
      && worklogBrowser("Browser: none\n## later\nBrowser: page-smoke\n") === "Browser: page-smoke",
    () => BROWSER_ANSWERS.map((a) => worklogBrowser(`Browser: ${a}`)));
  check("worklogBrowser: no line, an empty line, a mention in prose or an answer outside the three is NO answer — and a later such line is not saved by an earlier valid one",
    () => worklogBrowser("") === null && worklogBrowser("Browser:") === null
      && worklogBrowser("- the Browser: line is written in 7.0b") === null && worklogBrowser("Browser: manual") === null
      && worklogBrowser("Browser: Page-smoke") === null && worklogBrowser("Browser: page-smoke\nBrowser: TBD\n") === null,
    () => [worklogBrowser("Browser: manual"), worklogBrowser("Browser: page-smoke\nBrowser: TBD")]);
  check("writesPage: a page body (`page:<id>`) and the whole-run build write a page; the reference cache, the scaffold, child wiring and a review do not",
    () => writesPage("page:main") && writesPage(ARTIFACT_WHOLE) && !writesPage(ARTIFACT_REFS) && !writesPage(ARTIFACT_SCAFFOLD)
      && !writesPage("wiring:main") && !writesPage("") && !writesPage(undefined));
  check("worklogRoute: `Route: TBD`, a misspelt or a re-cased route is NO route — and a later such line is not saved by an earlier valid one",
    () => worklogRoute("Route: TBD") === null && worklogRoute("Route: agents") === null && worklogRoute("Route: Agent") === null
      && worklogRoute("Route: agent\n## later\nRoute: TBD\n") === null,
    () => [worklogRoute("Route: TBD"), worklogRoute("Route: agents"), worklogRoute("Route: agent\nRoute: TBD")]);
  {
    // THE BROWSER GATE ON `--start`. A builder cannot reach the user, so the post-save check it owes a page runs only
    // if the orchestrator asked the browser question first. `startTask` refuses a page-writing task under a gate with
    // no answer and opens no clock; a task that writes no page is not held by it.
    const d = path.join(tmp("browser-gate"), "build-tasks");
    syncTaskDir(d, RUN, OPTS);
    const tasks = readTaskDir(d);
    const page = tasks.find((t) => writesPage(t.writesTo));
    const cache = tasks.find((t) => !writesPage(t.writesTo) && !(t.dependsOn || []).length);
    const noAnswer = startTask(d, page.id, RUN, { ...OPTS, browserGate: { answer: null } }, null, AT(1));
    check("browser gate: `startTask` with a gate and no answer REFUSES a page-writing task, names its artifact and opens NO clock",
      () => noAnswer.started === null && noAnswer.blockedByBrowser === page.writesTo && !readTimingsFile(d).running[page.id],
      () => ({ started: noAnswer.started, blockedByBrowser: noAnswer.blockedByBrowser, running: readTimingsFile(d).running }));
    const cacheStart = startTask(d, cache.id, RUN, { ...OPTS, browserGate: { answer: null } }, null, AT(3));
    check("browser gate: a task that writes no page (the reference cache) starts with no answer recorded",
      () => !cacheStart.blockedByBrowser && cacheStart.started?.id === cache.id,
      () => ({ blockedByBrowser: cacheStart.blockedByBrowser, started: cacheStart.started?.id }));
    // A folder of its own for the answered start, with the page task's dependencies closed the way a run closes them.
    const da = path.join(tmp("browser-gate-answered"), "build-tasks");
    syncTaskDir(da, RUN, OPTS);
    clearDepsOf(da, page.id, RUN, OPTS, 2);
    const answered = startTask(da, page.id, RUN, { ...OPTS, browserGate: { answer: "Browser: none" } }, null, AT(40));
    check("browser gate: with an answer recorded — `none` included — the same task starts and opens its clock",
      () => !answered.blockedByBrowser && answered.started?.id === page.id && !!readTimingsFile(da).running[page.id],
      () => ({ blockedByBrowser: answered.blockedByBrowser, started: answered.started?.id, running: readTimingsFile(da).running }));
    // A folder whose page work began before it had a `Browser:` line: the gate has nothing left to hold.
    const inFlight = readTaskDir(da);
    const otherPage = inFlight.find((t) => writesPage(t.writesTo) && t.writesTo !== page.writesTo && t.status === "todo");
    check("browser gate: once a page task is in progress or built, a missing `Browser:` line holds no task of ANOTHER page either — the lift is folder-wide, so a folder mid-build keeps building",
      () => pageWorkBegun(inFlight) && !browserAnswerOwed(inFlight) && !!otherPage
        && startBlocker(otherPage, inFlight, {}, { browserGate: { answer: null } })?.cause !== HOLD_BROWSER,
      () => ({ begun: pageWorkBegun(inFlight), other: otherPage?.id, blocker: otherPage && startBlocker(otherPage, inFlight, {}, { browserGate: { answer: null } }) }));
    check("browserAnswerUngated: true once page work has begun with a page task still open, false on a fresh folder and on one whose page tasks are all closed",
      () => browserAnswerUngated(inFlight) && !browserAnswerUngated(readTaskDir(d))
        && !browserAnswerUngated(inFlight.map((t) => (writesPage(t.writesTo) && ["todo", "in-progress"].includes(t.status) ? { ...t, status: "done" } : t))),
      () => ({ inFlight: browserAnswerUngated(inFlight), fresh: browserAnswerUngated(readTaskDir(d)) }));
    const fresh = readTaskDir(d);
    const closedPages = fresh.map((t) => (writesPage(t.writesTo) ? { ...t, status: "wont-do" } : t));
    check("browserAnswerOwed: a fresh folder with page tasks owes the answer; one whose page tasks are all closed without building, or that has no page task, does not",
      () => browserAnswerOwed(fresh) && !pageWorkBegun(fresh) && !browserAnswerOwed(closedPages)
        && !browserAnswerOwed(fresh.filter((t) => !writesPage(t.writesTo))),
      () => ({ fresh: browserAnswerOwed(fresh), closed: browserAnswerOwed(closedPages) }));

    // The same gate through the CLI: `worklog.md` of the migration folder is what the engine reads.
    const cd = path.join(tmp("browser-gate-cli"), "build-tasks");
    cliApproved(["--tasks", cd], MANIFEST);
    const pageId = readTaskDir(cd).find((t) => writesPage(t.writesTo)).id;
    approve(cd);
    const refused = cliUnapproved(["--tasks", cd, "--start", pageId], MANIFEST);
    const said = `${refused.stdout || ""}${refused.stderr || ""}`;
    check("browser gate (CLI): `--start` of a page-writing task with no `Browser:` line in worklog.md exits 2, names the line and step 7.0b, and opens no clock",
      () => refused.status === 2 && /NOTHING WAS STARTED/.test(said) && /`Browser:`/.test(said) && /7\.0b/.test(said)
        && !readTimingsFile(cd).running[pageId],
      () => ({ status: refused.status, said: said.slice(0, 600) }));
    const nextHeld = cliUnapproved(["--tasks", cd, "--next"], MANIFEST);
    check("browser gate (CLI): `--next` withholds that task for the same reason `--start` refuses it — one predicate behind both",
      () => new RegExp(`\\[${pageId}\\] — writes .*no \`Browser:\` line yet`).test(nextHeld.stdout || "")
        && !new RegExp(`--start "?${pageId}`).test(nextHeld.stdout || ""),
      () => (nextHeld.stdout || "").slice(0, 1200));
    fs.writeFileSync(path.join(path.dirname(cd), "worklog.md"), "# Worklog\n\nRoute: agent\n");
    const hoManifest = path.join(path.dirname(cd), "manifest.json");
    fs.writeFileSync(hoManifest, JSON.stringify(MANIFEST));
    const handoffHeld = cliFileApproved(hoManifest, "--tasks", cd, "--handoff");
    check("browser gate (CLI): `--handoff` of a folder with a page-writing task refuses by name while worklog.md has no `Browser:` line — exit 2, step 7.0b, nothing written",
      () => handoffHeld.status === 2 && /NOTHING WRITTEN/.test(handoffHeld.stdout || "")
        && /no `Browser:` line naming one of page-smoke · surface · none/.test(handoffHeld.stdout || "")
        && /7\.0b/.test(handoffHeld.stdout || "") && !fs.existsSync(path.join(path.dirname(cd), "resume.md")),
      () => ({ status: handoffHeld.status, out: (handoffHeld.stdout || "").slice(0, 1200) }));
    recordBrowserAnswer(cd, "page-smoke");
    clearDepsOf(cd, pageId, RUN, OPTS, 50);
    const passed = cliUnapproved(["--tasks", cd, "--start", pageId], MANIFEST);
    check("browser gate (CLI): with `Browser: page-smoke` recorded in worklog.md and its dependencies closed, `--start` exits 0 and opens the task's clock",
      () => passed.status === 0 && /DISPATCH TOKEN/.test(passed.stdout || "") && !!readTimingsFile(cd).running[pageId],
      () => `${passed.stdout || ""}${passed.stderr || ""}`.slice(0, 600));
  }
  {
    // The decisions.md TEMPLATE in migration-documentation.md, filled in the obvious way, must pass the gate the
    // hand-off applies — a template whose value line carries its own explanation fails the exact version match.
    const doc = fs.readFileSync(path.join(ENGINE_DIR, "..", "references", "migration-documentation.md"), "utf8");
    const fence = "```markdown\n";
    const open = doc.indexOf(fence, doc.indexOf("### decisions.md\n"));
    const block = open < 0 ? "" : doc.slice(open + fence.length, doc.indexOf("```", open + fence.length));
    // Every remaining `<placeholder>` on a line becomes `x`; a linear scan, so no regex can backtrack.
    const fillPlaceholders = (line) => {
      let out = "";
      let at = 0;
      for (let lt = line.indexOf("<"); lt >= 0; lt = line.indexOf("<", at)) {
        const gt = line.indexOf(">", lt);
        if (gt < 0) break;
        out += line.slice(at, lt) + "x";
        at = gt + 1;
      }
      return out + line.slice(at);
    };
    const filled = block.replace("<user>", "Kamil").replaceAll("plan-<hash>", V).split("\n").map(fillPlaceholders).join("\n");
    check("planApprovalLine: the decisions.md TEMPLATE entry, filled in, is an approval of that version",
      () => block.includes("Plan version:") && planApprovalLine(filled, V) === `Plan version: ${V}`,
      () => ({ block, filled, got: planApprovalLine(filled, V) }));
  }
}

console.log("\n===== migrate.mjs --tasks <dir> --handoff (CLI) =====");
{
  // THE HAND-OFF TO A FRESH SESSION. A driver that plans and builds in one session carries the discovery and
  // planning into every build turn. `--handoff` writes the one file a fresh session resumes from, and every value
  // in it is computed here — none is typed by the driver, because a hand-written note is a prose-only rule.
  //
  // The layout is the real one on purpose: the manifest sits OUTSIDE the migration folder (a session scratchpad),
  // and both paths carry a space, since the resume prompt must name them verbatim.
  const base = tmp("cli-handoff");
  const folder = path.join(base, "mig folder");
  const dir = path.join(folder, "build-tasks");
  const manifestPath = path.join(base, "scratch pad", "manifest.json");
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(MANIFEST));
  const cliFile = (m, ...args) => spawnSync(process.execPath, [MIGRATE, m, ...args], { encoding: "utf8" });
  const APPROVAL = `- Plan version: \`${RUN.planVersion}\``;
  const decisionsOk = `# Decisions And Approvals\n\n## 2026-09-30 — Plan approved\n- Decision: build the plan\n- Approved by: user\n${APPROVAL}\n`;
  const worklogOk = "# Worklog\n\n## 2026-09-30 — plan approved, build sliced\n- Scope: slicing\nRoute: agent\nBrowser: page-smoke\n";
  // Recorded BEFORE the cut: `--tasks` slices only a plan whose version decisions.md approves.
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "decisions.md"), decisionsOk);
  fs.writeFileSync(path.join(folder, "worklog.md"), worklogOk);
  cliFile(manifestPath, "--tasks", dir);
  const RESUME = path.join(folder, "resume.md");
  const COPY = path.join(folder, RESUME_MANIFEST_FILE);
  const snapOf = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true }).sort()
    .filter((f) => fs.statSync(path.join(d, f)).isFile()).map((f) => [f, fs.readFileSync(path.join(d, f), "utf8")]) : null);

  const next = cliFile(manifestPath, "--tasks", dir, "--next");
  const nextId = ((next.stdout || "").split("\n").find((l) => l.includes("--start ")) || "")
    .split("--start ")[1]?.trim().replace(/^["']|["']$/g, "");
  check("--handoff (anti-vacuity): the sliced fixture has a startable task for the resume to name — else 'names the next task' would be a claim about an empty answer",
    () => next.status === 0 && !!nextId, () => ({ status: next.status, stdout: next.stdout }));

  const ok = cliFile(manifestPath, "--tasks", dir, "--handoff");
  const resume = fs.existsSync(RESUME) ? fs.readFileSync(RESUME, "utf8") : "";
  check("--handoff (R1): on an approved, sliced folder it exits 0 and WRITES <migration-folder>/resume.md",
    () => ok.status === 0 && resume.length > 0, () => ({ status: ok.status, stdout: ok.stdout, stderr: ok.stderr }));
  check("--handoff (R1): resume.md records the ABSOLUTE manifest path, the migration folder and the environment the plan names",
    () => resume.includes(`**Manifest:** \`${COPY}\``) && resume.includes(path.resolve(folder))
      && /\*\*Environment:\*\* `test`/.test(resume),
    () => resume);
  check("--handoff (R8): the manifest is COPIED into the migration folder, byte for byte, and resume.md names the copy — never the temporary original",
    () => fs.existsSync(COPY) && fs.readFileSync(COPY, "utf8") === fs.readFileSync(manifestPath, "utf8")
      && !resume.includes(path.resolve(manifestPath)),
    () => ({ copy: fs.existsSync(COPY), resume }));
  check("--handoff (R1): resume.md records the APPROVED plan version and the approval line it was read from in decisions.md",
    () => resume.includes(`**Approved plan version:** \`${RUN.planVersion}\``) && resume.includes(APPROVAL.replace(/^- /, "")),
    () => resume);
  check("--handoff (R1): resume.md records the `Route:` line from worklog.md verbatim",
    () => /\*\*Route:\*\* `Route: agent`/.test(resume), () => resume);
  check("--handoff (R1): resume.md records the `Browser:` line from worklog.md verbatim, so the resuming session never asks the question again",
    () => /\*\*Browser:\*\* `Browser: page-smoke`.*never ask it again/.test(resume), () => resume);
  check("--handoff (R1): resume.md carries the engine's `--- progress ---` block, as `--tasks` prints it",
    () => resume.includes("--- progress ---") && /done \d+ · running \d+ · todo \d+/.test(resume) && /dispatched \d+ of \d+/.test(resume),
    () => resume);
  check("--handoff (R1): resume.md names the next startable task — the same one `--next` names first",
    () => resume.includes(`**Next startable task:** \`${nextId}\``), () => ({ nextId, resume }));
  const promptBlock = (resume.split("## Resume prompt")[1] || "");
  check("--handoff (R1): the ONE copyable resume prompt names the migration folder and the manifest path verbatim, and the `--next` it continues with",
    () => promptBlock.includes(path.resolve(folder)) && promptBlock.includes(COPY)
      && promptBlock.includes("--next") && (promptBlock.match(/```/g) || []).length === 2,
    () => promptBlock);
  check("--handoff (R4): the stdout note names resume.md and the manifest copy, gives the prompt to paste into a fresh session, and sends the choice to the 7.1b question",
    () => (ok.stdout || "").includes(RESUME) && /fresh session/i.test(ok.stdout || "") && (ok.stdout || "").includes(COPY)
      && (ok.stdout || "").includes("7.1b") && (ok.stdout || "").includes("`Build session:`"),
    () => ok.stdout);
  check("--handoff (R4): the stdout note has no unconditional STOP — whether the build leaves this session is the user's 7.1b answer, not the tool's",
    () => !/\bSTOP\b/.test(ok.stdout || ""), () => ok.stdout);
  {
    // THE NOTE AND 7.1b NAME THE SAME ANSWERS. Each side had its own test, so they drifted apart once; this reads the
    // option labels from 7.1b itself and requires every one of them in the tool output.
    const doc = fs.readFileSync(path.join(ENGINE_DIR, "..", "references", "orchestrate-build.md"), "utf8");
    const gate = doc.slice(doc.indexOf("**7.1b "), doc.indexOf("**7.2 "));
    const labels = [...gate.matchAll(/^\d+\. \*\*([^*]+?)(?: \(Recommended\))?\*\*/gm)].map((m) => m[1]);
    check("--handoff (R4): every 7.1b answer is named in the stdout note, so the tool output and the question cannot disagree",
      () => labels.length === 3 && labels.every((l) => (ok.stdout || "").includes(`- ${l}:`)),
      () => ({ labels, stdout: ok.stdout }));
  }
  check("--handoff: it reads the task folder, it does not move it — no task started, no token issued",
    () => readTaskDir(dir).every((t) => t.status === "todo") && !/DISPATCH TOKEN/.test(ok.stdout || ""),
    () => readTaskDir(dir).map((t) => t.status));

  // R2 — the four refusals. Each exits 2, names the cause AND the fix, and writes nothing: no resume.md where
  // there was none, the previous one byte-identical where there was, and the task folder untouched.
  const refusalCase = (label, arrange, args, cause, fix) => {
    const copy = path.join(tmp(`cli-handoff-${label}`), "mig folder");
    fs.cpSync(folder, copy, { recursive: true });
    const hadResume = label === "no-route";   // one case keeps the earlier resume.md, to pin "unchanged"
    if (!hadResume) fs.rmSync(path.join(copy, "resume.md"), { force: true });
    if (!hadResume) fs.rmSync(path.join(copy, RESUME_MANIFEST_FILE), { force: true });
    arrange(copy);
    const before = snapOf(copy);
    const res = cliFile(args.manifest || manifestPath, "--tasks", path.join(copy, "build-tasks"), "--handoff");
    const after = snapOf(copy);
    check(`--handoff (R2) ${label}: exit 2, NOTHING WRITTEN, the cause and the fix named, ${hadResume ? "the earlier resume.md unchanged" : "no resume.md"} and the folder byte-identical`,
      () => res.status === 2 && /NOTHING WRITTEN/.test(res.stdout || "") && cause.test(res.stdout || "") && fix.test(res.stdout || "")
        && (hadResume ? fs.readFileSync(path.join(copy, "resume.md"), "utf8") === resume : !fs.existsSync(path.join(copy, "resume.md")))
        && (hadResume || !fs.existsSync(path.join(copy, RESUME_MANIFEST_FILE)))
        && JSON.stringify(before) === JSON.stringify(after),
      () => ({ status: res.status, stdout: res.stdout, stderr: res.stderr }));
    fs.rmSync(path.dirname(copy), { recursive: true, force: true });
  };
  refusalCase("no-approval", (c) => fs.writeFileSync(path.join(c, "decisions.md"),
    decisionsOk.replace(RUN.planVersion, "plan-000000000000")), {},
  /no approval of plan version/, /Record the approval/);
  refusalCase("unsliced", (c) => fs.rmSync(path.join(c, "build-tasks"), { recursive: true, force: true }), {},
    /not sliced/, /--tasks .*build-tasks/);
  refusalCase("no-manifest", () => {}, { manifest: path.join(base, "scratch pad", "gone.json") },
    /manifest .*does not exist/, /reruns step 4.*hands off/);
  refusalCase("no-route", (c) => fs.writeFileSync(path.join(c, "worklog.md"), worklogOk.replace("Route: agent\n", "")), {},
    /no `Route:` line/, /7\.0/);
  refusalCase("no-browser", (c) => fs.writeFileSync(path.join(c, "worklog.md"), worklogOk.replace("Browser: page-smoke\n", "")), {},
    /no `Browser:` line naming one of page-smoke · surface · none/, /7\.0b/);
  {
    // A folder sliced before it had a `Browser:` line, whose page work has already begun: the hand-off goes through.
    const copy = path.join(tmp("cli-handoff-in-flight"), "mig folder");
    fs.cpSync(folder, copy, { recursive: true });
    fs.rmSync(path.join(copy, "resume.md"), { force: true });
    fs.writeFileSync(path.join(copy, "worklog.md"), worklogOk.replace("Browser: page-smoke\n", ""));
    const cdir = path.join(copy, "build-tasks");
    const begun = readTaskDir(cdir).find((t) => writesPage(t.writesTo));
    // Its page task's clock is running, recorded in the plain shape a folder from an earlier engine carries.
    fs.writeFileSync(path.join(cdir, TIMINGS_FILE), JSON.stringify({ samples: [], running: { [begun.id]: AT(90) } }));
    const res = cliFile(manifestPath, "--tasks", cdir, "--handoff");
    check("--handoff: a folder whose page work began before it had a `Browser:` line is not refused for it — resume.md is written",
      () => res.status === 0 && !/`Browser:`/.test(res.stdout || "") && fs.existsSync(path.join(copy, "resume.md")),
      () => ({ running: readTimingsFile(cdir).running, status: res.status, out: (res.stdout || "").slice(0, 600) }));
    // The lift refuses nothing, so the answer still owed is said where a fresh context reads its next command.
    const resume = fs.readFileSync(path.join(copy, "resume.md"), "utf8");
    const owedNext = cliFile(manifestPath, "--tasks", cdir, "--next");
    check("--handoff / --next: in that folder resume.md and `--next` say the browser answer is still owed and name step 7.0b",
      () => /^- \*\*Browser:\*\* not answered — .*7\.0b/m.test(resume)
        && /BROWSER ANSWER STILL OWED — .*7\.0b/.test(owedNext.stdout || ""),
      () => ({ resume: resume.split("\n").find((l) => l.includes("Browser")), next: (owedNext.stdout || "").slice(-600) }));
    fs.appendFileSync(path.join(copy, "worklog.md"), "Browser: page-smoke\n");
    const answeredNext = cliFile(manifestPath, "--tasks", cdir, "--next");
    check("--next: once worklog.md records a `Browser:` line, the still-owed reminder is gone",
      () => !/BROWSER ANSWER STILL OWED/.test(answeredNext.stdout || ""),
      () => (answeredNext.stdout || "").slice(-600));
  }
  refusalCase("route-tbd", (c) => fs.writeFileSync(path.join(c, "worklog.md"), worklogOk.replace("Route: agent", "Route: TBD")), {},
    /no `Route:` line naming one of agent · codex · copilot · inline/, /7\.0/);
  {
    // A plan with a plan-level gap is refused on the terms every task-folder mode refuses it on.
    const gapManifest = path.join(base, "scratch pad", "gap.json");
    fs.writeFileSync(gapManifest, JSON.stringify({ ...MANIFEST, seed: [{ pkg: "BaseModulePageV2", body: 'define("BaseModulePageV2",[],function(){return{diff:[{operation:"insert",name:"ProfileContainer",values:{itemType:15}},{operation:"insert",name:"Tabs",values:{itemType:15}}],methods:{init:function(){return 1;}}};});' }] }));
    refusalCase("plan-gap", () => {}, { manifest: gapManifest }, /no task folder for a plan with gaps/, /re-run `--plan`/);
  }
  {
    // TWO causes at once: each is named, so one run shows the whole fix rather than the first half of it.
    const copy = path.join(tmp("cli-handoff-multi"), "mig folder");
    fs.cpSync(folder, copy, { recursive: true });
    fs.rmSync(path.join(copy, "resume.md"), { force: true });
    fs.rmSync(path.join(copy, RESUME_MANIFEST_FILE), { force: true });
    fs.writeFileSync(path.join(copy, "decisions.md"), decisionsOk.replace(RUN.planVersion, "plan-000000000000"));
    fs.writeFileSync(path.join(copy, "worklog.md"), worklogOk.replace("Route: agent\n", ""));
    const res = cliFile(manifestPath, "--tasks", path.join(copy, "build-tasks"), "--handoff");
    const causeLines = (res.stdout || "").split("\n").filter((l) => l.startsWith("  — "));
    check("--handoff (R2): two causes in one folder are BOTH named, one line each, in one refusal — exit 2, nothing written",
      () => res.status === 2 && causeLines.length === 2 && /no approval of plan version/.test(causeLines[0])
        && /no `Route:` line/.test(causeLines[1]) && !fs.existsSync(path.join(copy, "resume.md"))
        && !fs.existsSync(path.join(copy, RESUME_MANIFEST_FILE)),
      () => ({ status: res.status, stdout: res.stdout }));
    fs.rmSync(path.dirname(copy), { recursive: true, force: true });
  }
  {
    // A `--next` that exits 2 is no place to resume from. A STUCK folder: its one build task recorded `blocked`,
    // nothing in flight, the review behind it.
    const copy = path.join(tmp("cli-handoff-stuck"), "mig folder");
    fs.cpSync(folder, copy, { recursive: true });
    fs.rmSync(path.join(copy, "resume.md"), { force: true });
    fs.rmSync(path.join(copy, RESUME_MANIFEST_FILE), { force: true });
    const cdir = path.join(copy, "build-tasks");
    editFrontMatter(cdir, nextId, "status", "blocked");
    const asked = cliFile(manifestPath, "--tasks", cdir, "--next");
    const res = cliFile(manifestPath, "--tasks", cdir, "--handoff");
    check("--handoff (R9): a folder `--next` answers `stuck` for (exit 2) is refused — exit 2, NOTHING WRITTEN, no resume.md and no manifest copy, with `--next`'s own answer and fix",
      () => asked.status === 2 && res.status === 2 && /NOTHING WRITTEN/.test(res.stdout || "") && /answers `stuck`/.test(res.stdout || "")
        && /NOTHING STARTABLE AND NOTHING IN FLIGHT/.test(res.stdout || "") && /HELD — somebody has to decide/.test(res.stdout || "")
        && !fs.existsSync(path.join(copy, "resume.md")) && !fs.existsSync(path.join(copy, RESUME_MANIFEST_FILE)),
      () => ({ nextStatus: asked.status, status: res.status, stdout: res.stdout, stderr: res.stderr }));
    fs.rmSync(path.dirname(copy), { recursive: true, force: true });
  }
  refusalCase("scope-change-only", (c) => fs.writeFileSync(path.join(c, "decisions.md"),
    `# Decisions And Approvals\n\n## 2026-09-30 — Scope change\n- Decision: drop a page\n- Rationale: out of scope\n${APPROVAL}\n`), {},
  /no approval of plan version/, /Approved by:/);
  // Before the first dispatch `--next` refuses a folder whose decisions.md holds a D<N> nothing cites, so the
  // hand-off refuses it too: the fresh session's first `--next` would be refused.
  refusalCase("uncited-decision", (c) => fs.appendFileSync(path.join(c, "decisions.md"), "\n## D9 — an uncited decision\n"), {},
    /D9 — an uncited decision/, /decisionsWithoutDeliverable/);
  {
    // An unsliced folder is refused WITHOUT being created: the refresh `--tasks` modes run creates the folder.
    const copy = path.join(tmp("cli-handoff-uncut"), "mig folder");
    fs.mkdirSync(copy, { recursive: true });
    fs.writeFileSync(path.join(copy, "decisions.md"), decisionsOk);
    fs.writeFileSync(path.join(copy, "worklog.md"), worklogOk);
    const res = cliFile(manifestPath, "--tasks", path.join(copy, "build-tasks"), "--handoff");
    check("--handoff (R2): a folder never sliced is refused and NOT created — a hand-off must not cut the folder it reports on",
      () => res.status === 2 && !fs.existsSync(path.join(copy, "build-tasks")) && !fs.existsSync(path.join(copy, "resume.md")),
      () => ({ status: res.status, stdout: res.stdout }));
    fs.rmSync(path.dirname(copy), { recursive: true, force: true });
  }
  {
    // A manifest on stdin has no path, so the fresh session would have nothing to re-open.
    fs.rmSync(RESUME, { force: true });
    const res = cliTasks(["--tasks", dir, "--handoff"], MANIFEST);
    check("--handoff (R2): a manifest piped on stdin is refused — exit 2, nothing written — because the resume must name a path",
      () => res.status === 2 && /NOTHING WRITTEN/.test(res.stdout || "") && /stdin/.test(res.stdout || "") && !fs.existsSync(RESUME),
      () => ({ status: res.status, stdout: res.stdout }));
  }
  {
    const alone = cliFile(manifestPath, "--handoff");
    check("--handoff without --tasks: exit 1 — it hands off a task FOLDER, and without one there is nothing to hand off",
      () => alone.status === 1 && /--tasks/.test(alone.stderr || ""), () => ({ status: alone.status, stderr: alone.stderr }));
    for (const [label, args] of [["--next", ["--next"]], ["--start", ["--start", nextId]], ["--route", ["--route"]],
      ["--verify", ["--verify", "--built", "nope.json"]], ["--split", ["--split", path.join(base, "split.json")]],
      ["--add", ["--add", path.join(base, "add.json")]], ["--revoke", ["--revoke", "D1"]]]) {
      const res = cliFile(manifestPath, "--tasks", dir, "--handoff", ...args);
      check(`--handoff + ${label}: exit 1 and nothing printed on stdout — the resume must describe ONE folder state`,
        () => res.status === 1 && /--handoff/.test(res.stderr || "") && (res.stdout || "").trim() === "" && !fs.existsSync(RESUME),
        () => ({ label, status: res.status, stdout: res.stdout, stderr: res.stderr }));
    }
    // `--build` is an answer to `--decide`, so it reaches `--handoff` only through `--decide` — both shapes refuse.
    for (const [label, args, names] of [["--build", ["--build"], /--build/],
      ["--decide D1 --build", ["--decide", "D1", "--build", "--task", nextId], /--handoff/]]) {
      const res = cliFile(manifestPath, "--tasks", dir, "--handoff", ...args);
      check(`--handoff + ${label}: exit 1, nothing printed on stdout and no resume.md — a build answer and a hand-off are separate calls`,
        () => res.status === 1 && names.test(res.stderr || "") && (res.stdout || "").trim() === "" && !fs.existsSync(RESUME),
        () => ({ label, status: res.status, stdout: res.stdout, stderr: res.stderr }));
    }
  }
  {
    // R8 — THE FRESH SESSION OUTLIVES THE SCRATCHPAD. The original manifest is deleted, as a cleaned temporary
    // input folder deletes it; the `--next` command resume.md ends on must still run, because it names the copy.
    const ok2 = cliFile(manifestPath, "--tasks", dir, "--handoff");
    const text = fs.readFileSync(RESUME, "utf8");
    const cmd = (/continue step 7 with: (.*)$/m.exec(text) || [])[1] || "";
    fs.rmSync(manifestPath, { force: true });
    const ran = spawnSync(cmd, { shell: true, encoding: "utf8" });
    check("--handoff (R8): with the original manifest DELETED, the `--next` command resume.md names still answers — it reads the copy beside resume.md",
      () => ok2.status === 0 && !fs.existsSync(manifestPath) && cmd.includes(RESUME_MANIFEST_FILE)
        && ran.status === 0 && (ran.stdout || "").includes(nextId),
      () => ({ cmd, status: ran.status, stdout: (ran.stdout || "").slice(0, 400), stderr: (ran.stderr || "").slice(0, 400) }));
    // A resumed session hands off again from the copy itself: the copy is kept as it is and resume.md still names it.
    const before = fs.existsSync(COPY) ? fs.readFileSync(COPY, "utf8") : null;
    const again = cliFile(COPY, "--tasks", dir, "--handoff");
    check("--handoff (R8): a hand-off run FROM the copy (a resumed session handing off again) exits 0, leaves the copy byte-identical and names it",
      () => again.status === 0 && before !== null && fs.readFileSync(COPY, "utf8") === before
        && fs.readFileSync(RESUME, "utf8").includes(`**Manifest:** \`${COPY}\``),
      () => ({ status: again.status, stdout: again.stdout, stderr: again.stderr }));
  }
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // THE SECOND HAND-OFF POINT: after a `--verify --tasks` that opened repair tasks. The folder has been dispatched
  // (every plan task started, built and closed), so the before-first-dispatch refusals do not apply, and the resume
  // must name the repair task `--next` names.
  const base = tmp("cli-handoff-repair");
  const folder = path.join(base, "mig folder");
  const dir = path.join(folder, "build-tasks");
  const manifestPath = path.join(base, "scratch pad", "manifest.json");
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(MANIFEST));
  const cliFile = (m, ...args) => spawnSync(process.execPath, [MIGRATE, m, ...args], { encoding: "utf8" });
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "decisions.md"),
    `# Decisions And Approvals\n\n## 2026-09-30 — Plan approved\n- Approved by: user\n- Plan version: ${RUN.planVersion}\n`);
  fs.writeFileSync(path.join(folder, "worklog.md"), "# Worklog\n\nRoute: agent\nBrowser: page-smoke\n");
  cliFile(manifestPath, "--tasks", dir);
  for (let moved = true; moved;) {
    moved = false;
    for (const t of readTaskDir(dir).filter((x) => x.status === "todo")) {
      const tok = /DISPATCH TOKEN for `[^`]+`: (\S+)/.exec(cliFile(manifestPath, "--tasks", dir, "--start", t.id).stdout || "")?.[1];
      if (!tok) continue;
      const fp = path.join(dir, t.file);
      fs.writeFileSync(fp, allBuilt(fs.readFileSync(fp, "utf8")).replace(/^agentNonce:.*$/m, `agentNonce: ${tok}`));
      cliFile(manifestPath, "--tasks", dir);
      moved = true;
    }
  }
  const planDone = readTaskDir(dir).length;
  const builtFile = path.join(base, "built.json");
  fs.writeFileSync(builtFile, JSON.stringify({ pages: { main: false } }));
  const verify = cliFile(manifestPath, "--verify", "--built", builtFile, "--tasks", dir);
  const repairs = readTaskDir(dir).filter((t) => t.file.startsWith("task-repair-"));
  const next = cliFile(manifestPath, "--tasks", dir, "--next");
  const nextId = ((next.stdout || "").split("\n").find((l) => l.includes("--start ")) || "")
    .split("--start ")[1]?.trim().replace(/^["']|["']$/g, "");
  check("--handoff after --verify (anti-vacuity): every plan task closed, the verify run opened repair tasks, and `--next` names one of them",
    () => planDone > 0 && readTaskDir(dir).filter((t) => !t.file.startsWith("task-repair-")).every((t) => t.status === "done")
      && /wrote \d+ repair task\(s\) \(round 1\)/.test(verify.stdout || "") && repairs.length > 0
      && next.status === 0 && repairs.some((t) => t.id === nextId),
    () => ({ verify: (verify.stdout || "").slice(-400), repairs: repairs.map((t) => t.id), next: next.stdout }));
  const res = cliFile(manifestPath, "--tasks", dir, "--handoff");
  const resume = fs.existsSync(path.join(folder, "resume.md")) ? fs.readFileSync(path.join(folder, "resume.md"), "utf8") : "";
  const counts = /done (\d+) · running \d+ · todo (\d+)/.exec(resume) || [];
  check("--handoff (R9): after a --verify that opened repair tasks it exits 0, names the repair task `--next` names, and its progress block counts the closed plan tasks as done and the repairs as todo",
    () => res.status === 0 && resume.includes(`**Next startable task:** \`${nextId}\``)
      && Number(counts[1]) === planDone && Number(counts[2]) === repairs.length,
    () => ({ status: res.status, stdout: res.stdout, stderr: res.stderr, nextId, planDone, repairs: repairs.length, resume }));
  fs.rmSync(base, { recursive: true, force: true });
}
{
{
  /* ==============================================================================================
     `--add` AT THE ARGV LEVEL. The mint path is unit-tested above against `addTasks`; these are the
     things only the CLI decides — which flag combinations it refuses, that a refusal writes nothing,
     and that the success line names the file the caller now has to fill.
     ============================================================================================== */
  const base = tmp("cli-add");
  const dir = path.join(base, "build-tasks");
  cliTasks(["--tasks", dir], MANIFEST);
  const before = fs.readdirSync(dir).length;
  const declFile = (decl, name) => {
    const f = path.join(base, name + ".json");
    fs.writeFileSync(f, JSON.stringify(decl));
    return f;
  };
  // The declaration resolves against the PLAN, not against the folder's task set — the CLI slices with the real
  // default budget, which collapses this fixture into whole-run tasks that carry no page key of their own.
  const GOOD = { ...DECL, id: "cli-orch-add", order: 9, deliverables: ["A minimal page proven to render"] };

  const lone = cliTasks(["--add", declFile(GOOD, "lone")], MANIFEST);
  check("CLI `--add`: without `--tasks <dir>` it exits 1 naming the flag it needs — it adds a task TO a folder, and there is no folder to add to",
    () => lone.status === 1 && /only means something with `--tasks <dir>`/.test(lone.stderr || ""),
    () => ({ status: lone.status, stderr: lone.stderr }));

  const withVerify = cliTasks(["--tasks", dir, "--add", declFile(GOOD, "wv"), "--verify", "--built", path.join(base, "none.json")], MANIFEST);
  check("CLI `--add` + `--verify`: exit 1 — one writes a task and the other judges the folder, so a single call would verify a folder it changed in the same breath",
    () => withVerify.status === 1 && /Run them as separate commands/.test(withVerify.stderr || ""),
    () => ({ status: withVerify.status, stderr: withVerify.stderr }));

  const noJson = path.join(base, "not-json.json");
  fs.writeFileSync(noJson, "{ this is not json");
  const bad = cliTasks(["--tasks", dir, "--add", noJson], MANIFEST);
  check("CLI `--add`: an unparseable declaration exits 1, prints the expected shape, and leaves the folder exactly as it was",
    () => bad.status === 1 && /not valid JSON/.test(bad.stderr || "") && /pageKey/.test(bad.stderr || "")
      && fs.readdirSync(dir).length === before,
    () => ({ status: bad.status, stderr: (bad.stderr || "").slice(0, 300), files: fs.readdirSync(dir).length, before }));

  const unresolved = cliTasks(["--tasks", dir, "--add", declFile({ ...GOOD, pageKey: "child:NOPE" }, "nopage")], MANIFEST);
  check("CLI `--add`: a declaration that does not resolve against the plan exits 1, lists every problem, and writes NOTHING — a partially filed task is a task the folder cannot account for",
    () => unresolved.status === 1 && /does not resolve against this plan/.test(unresolved.stderr || "")
      && fs.readdirSync(dir).length === before,
    () => ({ status: unresolved.status, stderr: (unresolved.stderr || "").slice(0, 400), files: fs.readdirSync(dir).length, before }));

  // A folder whose frozen split falls short of the plan refuses on every other command. `--add` mints files, so
  // it is the one leg that could leave a declared task on disk beside an index nothing regenerated.
  {
    const baseA = tmp("cli-add-drift-base");
    const dirA = path.join(baseA, "build-tasks");
    const splitA = path.join(baseA, "split.json");
    fs.writeFileSync(splitA, JSON.stringify(FULL_SPLIT, null, 2));
    cliTasks(["--tasks", dirA, "--split", splitA], MANIFEST);
    const beforeA = fs.readdirSync(dirA).sort();
    const drifted = cliTasks(["--tasks", dirA, "--add", declFile({ ...GOOD, id: "cli-add-drift" }, "drift")], MANIFEST5);
    check("CLI `--add` on a folder whose cut falls short of the plan writes NOTHING and exits non-zero — every other command refuses that folder, and minting a file here would leave it beside an index nothing regenerated",
      () => drifted.status !== 0
        && /wrote nothing/.test(drifted.stderr || "")
        && /does not cover this plan|no longer covers this plan/.test(drifted.stderr || "")
        && JSON.stringify(fs.readdirSync(dirA).sort()) === JSON.stringify(beforeA),
      () => ({ status: drifted.status, stderr: (drifted.stderr || "").slice(0, 400),
        before: beforeA, after: fs.readdirSync(dirA).sort() }));
    fs.rmSync(baseA, { recursive: true, force: true });
  }

  {
    // `--add` writes task files and the index, so it is gated like `--tasks`: no approval of this plan version in
    // decisions.md means no folder, no index and no declared task.
    const baseN = tmp("cli-add-unapproved");
    const dirN = path.join(baseN, "build-tasks");
    const refused = cliUnapproved(["--tasks", dirN, "--add", declFile({ ...GOOD, id: "cli-add-unapproved" }, "unapproved")], MANIFEST);
    check("approval gate (R1): `--tasks <fresh dir> --add` with no decisions.md exits 2, names the plan version it expects, and creates no folder and no index",
      () => refused.status === 2 && /NOTHING WRITTEN — no declared task for a plan that is not approved/.test(refused.stdout || "")
        && (refused.stdout || "").includes(`\`${RUN.planVersion}\``) && !fs.existsSync(dirN),
      () => ({ status: refused.status, stdout: (refused.stdout || "").slice(0, 600), stderr: (refused.stderr || "").slice(0, 300), exists: fs.existsSync(dirN) }));
    fs.rmSync(baseN, { recursive: true, force: true });
  }

  const ok = cliTasks(["--tasks", dir, "--add", declFile(GOOD, "good")], MANIFEST);
  check("CLI `--add`: a resolving declaration exits 0, and the answer names the file the engine wrote and how many deliverables it carries — the caller's next move is to fill that file's `Outcome` column",
    () => ok.status === 0 && /wrote 1 declared task\(s\)/.test(ok.stdout || "")
      && /1 deliverable\(s\)/.test(ok.stdout || "") && fs.readdirSync(dir).length === before + 1,
    () => ({ status: ok.status, stdout: ok.stdout, stderr: ok.stderr, files: fs.readdirSync(dir).length, before }));
  check("CLI `--add`: the file it wrote is a task the derivation can read — engine-authored table, declared rows, no outcome yet, so it reads `todo` like any freshly cut task",
    () => {
      const added = readTaskDir(dir).find((t) => t.id === GOOD.id);
      return !!added && added.rows.length === 1 && added.status === "todo"
        && added.rows[0].label === GOOD.deliverables[0] && added.origin === "orchestrator";
    }, () => { const a = readTaskDir(dir).find((t) => t.id === GOOD.id);
      return a ? { rows: a.rows.length, status: a.status, origin: a.origin, label: a.rows[0]?.label } : "not found"; });
  fs.rmSync(base, { recursive: true, force: true });
}

  // A plan-level gap: `--next` refuses on exactly the terms every other task-folder mode refuses on.
  const skeletal = { ...MANIFEST, seed: [{ pkg: "BaseModulePageV2", body: 'define("BaseModulePageV2",[],function(){return{diff:[{operation:"insert",name:"ProfileContainer",values:{itemType:15}},{operation:"insert",name:"Tabs",values:{itemType:15}}],methods:{init:function(){return 1;}}};});' }] };
  const base = tmp("cli-next-gap");
  const dir = path.join(base, "build-tasks");
  const res = cliTasks(["--tasks", dir, "--next"], skeletal);
  check("--next: a plan-level gap answers with the same refusal every other task-folder mode gives and creates NOTHING — a scheduling answer over a plan that is not buildable-out-of would schedule work against deliverables the plan cannot state",
    () => res.status === 2 && /NOTHING WRITTEN — no task folder for a plan with gaps/.test(res.stdout || "")
      && !fs.existsSync(dir),
    () => ({ status: res.status, stdout: res.stdout, exists: fs.existsSync(dir) }));
  fs.rmSync(base, { recursive: true, force: true });
}

// ============================================================================================================
// the NEW scope-decision vocabulary. `--decide D<N>` writes wont-do / postponed cells under a
// recorded decision; `--revoke D<N>` reverses them; the cascade reaches repair tasks; the verdict is three-
// coloured; and a folder still carrying the retired `n/a` reads as unrecognised and lands on Attention.
// ============================================================================================================
console.log("\n===== --decide / --revoke and the three-colour verdict =====");
// The blocks below repeated two fixture shapes verbatim — a fresh folder plus the first plan task that suits the
// block — which is also what the duplication gate reports over this file's new code. The PREDICATES are carried
// across unchanged on purpose: they decide which task a block runs against, so tightening or merging them here
// would quietly re-point assertions at a different task.
const decideFixtureA = (label, minRows = 1) => {
  const base = tmp(label);
  const dir = path.join(base, "build-tasks");
  const set = syncTaskDir(dir, RUN, OPTS);
  const t = set.tasks.find((x) => x.rows && x.rows.length >= minRows && !x.unread
    && x.origin === "engine" && x.kind !== "repair" && !x.rows.some((r) => r.na));
  return { base, dir, set, t };
};
// The first engine-authored plan task with real, non-boundary rows — the target every decide/revoke
// fixture needs. `allowRun` keeps a collapsed whole-run task (pageKey "run") in scope, which the CLI's
// default budget produces and a `--task` addressing accepts.
const planTaskOf = (tasks, { allowRun = false, minRows = 1 } = {}) =>
  (tasks || []).find((x) => x.origin === "engine" && x.kind !== "repair" && x.artifact !== ARTIFACT_REFS
    && (allowRun || x.pageKey !== "run") && (x.rows || []).length >= minRows && !(x.rows || []).some((r) => r.na));
// The cascade fixtures need a task on `main` specifically (a repair task mirrors one of its rows on the
// same page), and one with two rows to prove the OTHER row stays untouched.
const mainPlanTaskOf = (tasks, minRows = 1) =>
  (tasks || []).find((x) => x.origin === "engine" && x.kind !== "repair" && x.pageKey === "main"
    && x.artifact !== ARTIFACT_REFS && (x.rows || []).length >= minRows && !(x.rows || []).some((r) => r.na));
// A folder with a plan task on `main` and a repair task mirroring that task's first row on the same page —
// the two-task join the cascade acts on, plus a `decisions.md` the decide can resolve. `minRows` forces a
// task with a second row where the fixture needs to prove that row stays untouched.
const repairMirrorFixture = (label, decision, title, minRows = 1) => {
  const base = tmp(label);
  const dir = path.join(base, "build-tasks");
  fs.writeFileSync(path.join(base, "decisions.md"), `## ${decision} — ${title}\n`);
  const set = syncTaskDir(dir, RUN, OPTS);
  const src = mainPlanTaskOf(set.tasks, minRows);
  const shared = src?.rows?.[0]?.label;
  const rep = src ? syncRepairDir(dir, RUN, { main: { missing: 1, complete: false, openRows: [openRow(1, shared)] } }, OPTS)
    .written.find((t) => t.cause) : null;
  return { base, dir, set, decisions: new Map([[decision, title]]), src, shared, rep };
};
const decideFixtureB = (label, md = null) => {
  const base = tmp(label);
  const dir = path.join(base, "build-tasks");
  if (md) fs.writeFileSync(path.join(base, "decisions.md"), md);
  const set = syncTaskDir(dir, RUN, OPTS);
  return { base, dir, set, t: planTaskOf(set.tasks) };
};

{
  const decisionsMap = () => new Map([["D13", "descope the typed forms — Marharyta 2026-09-21"],
    ["D19", "defer dashboards to the next phase — Kateryna 2026-09-22"]]);

  // ---- --decide refuses when D<N> does not resolve ---------------------------------------------------------
  {
    const base = tmp("decide-refuse");
    const dir = path.join(base, "build-tasks");
    syncTaskDir(dir, RUN, OPTS);
    const bad = applyDecision(dir, RUN, { ...OPTS, decision: "D999", mode: "wont-do",
      pages: ["main"], decisions: decisionsMap() });
    check("-decide refuses when D<N> is not in the decisions map — nothing is written; the caller must add the decision first",
      () => bad.refused && bad.problems?.some((p) => /D999.*does not resolve/.test(p)),
      () => ({ refused: bad.refused, problems: bad.problems }));
    fs.rmSync(base, { recursive: true, force: true });
  }

  // ---- --decide --postponed refuses without --to -----------------------------------------------------------
  {
    const base = tmp("decide-postponed-no-to");
    const dir = path.join(base, "build-tasks");
    syncTaskDir(dir, RUN, OPTS);
    const bad = applyDecision(dir, RUN, { ...OPTS, decision: "D19", mode: "postponed",
      pages: ["main"], decisions: decisionsMap() });
    check("-decide --postponed refuses without a destination — an issue key or free text; \"later\" is not an answer",
      () => bad.refused && bad.problems?.some((p) => /postponed.*--to/.test(p)),
      () => ({ refused: bad.refused, problems: bad.problems }));
    fs.rmSync(base, { recursive: true, force: true });
  }

  // ---- --decide addresses one row inside a task; every other row of that task is untouched -----------------
  {
    const base = tmp("decide-row");
    const dir = path.join(base, "build-tasks");
    const set = syncTaskDir(dir, RUN, OPTS);
    const t = set.tasks.find((x) => x.rows && x.rows.length >= 2 && !x.unread
      && x.origin === "engine" && x.kind !== "repair");
    if (t) {
      const res = applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "wont-do",
        rowRef: { taskId: t.id, n: "1" }, decisions: decisionsMap() });
      const frac = (() => { try { return applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "wont-do",
        rowRef: { taskId: t.id, n: "2.5" }, decisions: decisionsMap() }); } catch (e) { return { threw: e.message }; } })();
      check("-decide --row <task>:2.5 is refused as out of range, not a crash — a fractional row passes `Number.isFinite` and reached the cell writer",
        () => frac.refused === true && frac.problems.some((x) => /row 2\.5 out of range/.test(x)),
        () => frac);
      const rr = readTaskDir(dir).find((x) => x.id === t.id);
      check("-decide --row <task>:<n> fills exactly ONE Outcome cell and leaves the other rows of that task untouched",
        () => !res.refused && res.touched?.length >= 1 && rr?.rows?.[0]?.outcomeKind === "wont-do"
          && rr?.rows?.[1]?.outcome === "" && rr?.rows?.[1]?.outcomeKind === null,
        () => ({ touched: res.touched?.length, row0: rr?.rows?.[0]?.outcome, row1: rr?.rows?.[1]?.outcome }));
      // AC 5's second half — "the task's status recomputes on its own" — asserted as the exact word `partial`,
      // not as a negative list that also passes for `todo`, `in-progress` and `blocked`. It is asserted on a
      // FULLY ACCOUNTED task on purpose: while any cell is still blank `computeStatus` returns the CARRIED
      // word, so that a fresh task cannot read `partial` off one filled cell. A half-filled fixture would
      // therefore assert the carried word rather than the recomputed one, which is the same class of mistake
      // as the negative list it replaces.
      const fpRow = path.join(dir, t.file);
      let rowTxt = fs.readFileSync(fpRow, "utf8");
      for (let i = 2; i <= t.rows.length; i++) {
        rowTxt = setOutcome(rowTxt, i, i === t.rows.length ? "not-built — blocked" : "built");
      }
      fs.writeFileSync(fpRow, rowTxt);
      const rrFull = readTaskDir(dir).find((x) => x.id === t.id);
      check("AC 5: with every other row accounted for, the one decided row leaves the task `partial` — a single decision does not close a task that still owes work",
        () => rrFull?.status === "partial" && rrFull?.rows?.[0]?.outcomeKind === "wont-do",
        () => ({ status: rrFull?.status, kinds: rrFull?.rows?.map((r) => r.outcomeKind) }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }

  // ---- --decide --task closes every row of a task; the task computes wont-do -------------------------------
  {
    const { base, dir, t } = decideFixtureA("decide-task");
    if (t) {
      const res = applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "wont-do",
        taskId: t.id, decisions: decisionsMap() });
      const rr = readTaskDir(dir).find((x) => x.id === t.id);
      check("-decide --task fills every Outcome cell of the addressed task; the task's status computes to `wont-do`",
        () => !res.refused && rr?.status === "wont-do"
          && rr.rows.every((r) => r.outcomeKind === "wont-do"),
        () => ({ status: rr?.status, kinds: rr?.rows?.map((r) => r.outcomeKind) }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }

  // ---- --decide --postponed writes the destination into the cell -------------------------------------------
  {
    const { base, dir, t } = decideFixtureA("decide-postponed");
    if (t) {
      const res = applyDecision(dir, RUN, { ...OPTS, decision: "D19", mode: "postponed",
        destination: "ENG-12345", taskId: t.id, decisions: decisionsMap() });
      const rr = readTaskDir(dir).find((x) => x.id === t.id);
      const c = rr?.rows?.[0]?.outcome || "";
      check("-decide --postponed writes `postponed — <reason> (D<N>) → <destination>` into the cell, and the task computes `partial` (postponed is a DEBT, not a closure)",
        () => !res.refused && /^postponed — .* \(D19\) → ENG-12345$/.test(c)
          && rr?.status === "partial",
        () => ({ cell: c, status: rr?.status }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }

  // ---- --revoke undoes exactly the cells that D<N> wrote ---------------------------------------------------
  {
    const { base, dir, t } = decideFixtureA("revoke");
    if (t) {
      applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "wont-do",
        taskId: t.id, decisions: decisionsMap() });
      const rev = revokeDecision(dir, RUN, { ...OPTS, decision: "D13" });
      const rr = readTaskDir(dir).find((x) => x.id === t.id);
      check("-revoke D<N> clears every cell that decision wrote; the task's rows re-enter the verification list",
        () => !rev.refused && rev.cleared.length >= 1
          && rr.rows.every((r) => !r.outcomeKind || r.na)
          && rr.status !== "wont-do",
        () => ({ cleared: rev.cleared.length, status: rr?.status, kinds: rr?.rows?.map((r) => r.outcomeKind) }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }

  // Three DISTINGUISHABLE rows in one task — row 1 under D13, row 2 under D19, row 3 the agent's own `built` —
  // because the check above cannot tell selective clearing from blanket clearing: `cleared.length >= 1` plus
  // "every row is blank" both hold for an implementation that blanks the whole folder, which is the very
  // failure the `decisions:` provenance map exists to prevent.
  {
    const { base, dir, set, t } = decideFixtureA("revoke-identity", 3);
    // Without this, a finder that stops resolving turns every assertion below into a silent skip and the suite
    // still reports green.
    check("fixture: a task with three or more rows was found to revoke against",
      () => !!t, () => ({ sizes: set.tasks.map((x) => (x.rows || []).length) }));
    if (t) {
      applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "wont-do",
        rowRef: { taskId: t.id, n: 1 }, decisions: decisionsMap() });
      applyDecision(dir, RUN, { ...OPTS, decision: "D19", mode: "postponed", destination: "ENG-12345",
        rowRef: { taskId: t.id, n: 2 }, decisions: decisionsMap() });
      // Row 3 is the agent's own record — the one mark this codebase treats as unrecoverable.
      const fp = path.join(dir, t.file);
      fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 3, "built"));
      const before = readTaskDir(dir).find((x) => x.id === t.id);
      const rev = revokeDecision(dir, RUN, { ...OPTS, decision: "D13" });
      const after = readTaskDir(dir).find((x) => x.id === t.id);
      const fm = fs.readFileSync(fp, "utf8");
      check("AC 7: --revoke D13 clears EXACTLY the cell D13 wrote — the D19 row keeps its cell byte-for-byte and the agent's own `built` row is untouched",
        () => !rev.refused && rev.cleared.length === 1 && rev.cleared[0].n === 1
          && !after?.rows?.[0]?.outcomeKind
          && after?.rows?.[1]?.outcomeKind === "postponed"
          && after?.rows?.[1]?.outcome === before?.rows?.[1]?.outcome
          && after?.rows?.[2]?.outcomeKind === "built",
        () => ({ cleared: rev.cleared.map((c) => c.n), kinds: after?.rows?.slice(0, 3).map((r) => r.outcomeKind),
          row2Before: before?.rows?.[1]?.outcome, row2After: after?.rows?.[1]?.outcome }));
      check("AC 7: the `decisions:` front matter keeps D19's pairing and loses only D13's — the map is the provenance stamp, so a revoke that reached the wrong cell shows up here",
        () => /^decisions:.*\b2:D19\b/m.test(fm) && !/\b1:D13\b/.test(fm),
        () => ({ decisionsLine: fm.split("\n").find((l) => l.startsWith("decisions:")) }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }

  // The case position keying actually loses: the map says D13 wrote row 1, the cell says the AGENT built it.
  // `carryOver` copies `decisions:` verbatim onto rows re-sliced from the current plan while re-attaching every
  // other mark by label, so one inserted or dropped row upstream is all it takes to produce this state — and a
  // revoke that trusted the number would destroy a `built` record to undo a decision that never wrote it.
  {
    const { base, dir, set, t } = decideFixtureA("revoke-stale-map", 2);
    check("fixture: a task with two or more rows was found for the stale-map check",
      () => !!t, () => ({ sizes: set.tasks.map((x) => (x.rows || []).length) }));
    if (t) {
      applyDecision(dir, RUN, { ...OPTS, decision: "D19", mode: "postponed", destination: "ENG-12345",
        rowRef: { taskId: t.id, n: 2 }, decisions: decisionsMap() });
      const fp = path.join(dir, t.file);
      let text = setOutcome(fs.readFileSync(fp, "utf8"), 1, "built");
      text = text.replace(/^decisions:.*$/m, "decisions: 1:D13 2:D19");
      fs.writeFileSync(fp, text);
      const rev = revokeDecision(dir, RUN, { ...OPTS, decision: "D13" });
      const after = readTaskDir(dir).find((x) => x.id === t.id);
      check("AC 7: a STALE `decisions:` entry pointing at an agent's `built` cell is refused, not blanked — --revoke proves the cell is the one that decision wrote before it touches anything, and says which entries it skipped",
        () => !rev.refused && rev.cleared.length === 0
          && (rev.skipped || []).some((s) => s.n === 1)
          && after?.rows?.[0]?.outcomeKind === "built"
          && after?.rows?.[1]?.outcomeKind === "postponed",
        () => ({ cleared: rev.cleared?.map((c) => c.n), skipped: (rev.skipped || []).map((s) => `${s.n}: ${s.why}`),
          kinds: after?.rows?.slice(0, 2).map((r) => r.outcomeKind) }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }

  {
    const base = tmp("legacy-na");
    const dir = path.join(base, "build-tasks");
    syncTaskDir(dir, RUN, OPTS);
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".md") && f !== TASK_INDEX_FILE);
    check("AC 16: fixture: a task file was found to plant the retired token in",
      () => files.length > 0, () => ({ files: files.length }));
    if (files.length) {
      // `status:`, not `declared:`. The engine's loud path is `taskAttention`'s "unrecognised status" line and it
      // fires on `status:` — the replaced check edited `declared:`, so it could not reach the behaviour AC 16
      // names. It then asserted `!TASK_STATUSES.includes("n/a")`, which is a statement about an imported constant
      // array that holds no matter what the engine does to the folder, plus the ABSENCE of a string, which passes
      // equally if the value was reported, coerced, or silently dropped. Neither could fail for the reason the AC
      // cares about. All three positive facts are asserted here instead.
      const f = path.join(dir, files[0]);
      fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/^status:.*$/m, "status: n/a"));
      syncTaskDir(dir, RUN, OPTS);
      const idx = fs.readFileSync(path.join(dir, TASK_INDEX_FILE), "utf8");
      const onDisk = fs.readFileSync(f, "utf8");
      check("AC 16: a folder still carrying `status: n/a` FAILS LOUDLY — the index names the file under Attention with `unrecognised status `n/a``, prints the vocabulary it must use instead, and the word is left on disk verbatim rather than coerced to anything the engine would act on",
        () => /## Attention/.test(idx)
          && idx.includes("unrecognised status `n/a`")
          && idx.includes(TASK_STATUSES.join(" / "))
          && /^status: n\/a$/m.test(onDisk),
        () => ({ attention: /## Attention/.test(idx), named: idx.includes("unrecognised status `n/a`"),
          verbatim: /^status: n\/a$/m.test(onDisk),
          attentionBlock: idx.split("## Attention")[1]?.slice(0, 300) }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }

  // The ROW-level half of AC 16: `parseOutcome` does not recognise `n-a`, so such a cell reads as
  // cell must read as UNACCOUNTED — it cannot close its row, and the task cannot compute a closed word over it.
  // "Unaccounted" and "loudly rejected" look identical to a reader of a green suite unless this is pinned.
  {
    const { base, dir, set, t } = decideFixtureA("legacy-na-row", 1);
    check("AC 16: fixture: a plan task was found to plant the retired row token in",
      () => !!t, () => ({ tasks: set.tasks.length }));
    if (t) {
      const fp = path.join(dir, t.file);
      fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 1, "n-a — the old token"));
      const rr = readTaskDir(dir).find((x) => x.id === t.id);
      check("AC 16: an Outcome cell still reading `n-a — <reason>` parses as UNACCOUNTED, never as a settled outcome — the retired token cannot close a row, and the task cannot read `done` or `not-applicable` over it",
        () => !rr?.rows?.[0]?.outcomeKind
          && !["done", "not-applicable", "wont-do"].includes(rr?.status),
        () => ({ kind: rr?.rows?.[0]?.outcomeKind, cell: rr?.rows?.[0]?.outcome, status: rr?.status }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }

  // ---- three-colour verdict: 🟡 when every remaining reason is a postponed row -----------------------------
  // Synthetic set: one closed task + one task with a postponed row. Every other verdict input is clean
  // (no gate blocks, no machine misses, no unbacked boundaries), so the only reason the run is not 🟢 is
  // the debt on that one row.
  {
    // AC 13 requires the decision to RESOLVE, not merely to appear in the cell, so the fixture is a real
    // migration folder: `decisions.md` beside a `build-tasks/` dir, which is the shape
    // `readDecisions(path.join(dir, ".."))` reads. A bare `tmp()` dir would put decisions.md in the shared
    // system temp root and resolve nothing — and 🟡 granted over a decision that resolves nowhere is exactly
    // the defect AC 13 names.
    const vbase = tmp("verdict-yellow");
    const vdir = path.join(vbase, "build-tasks");
    fs.mkdirSync(vdir, { recursive: true });
    fs.writeFileSync(path.join(vbase, "decisions.md"), "## D19 — defer to backlog\n");
    const setWith = (outcome) => ({ planVersion: RUN.planVersion, tasks: [
      { id: "closed-a", file: "a.md", group: "Custom methods", pageKey: "main", status: "done",
        origin: "engine", notes: "", rows: [
          { label: "Handler — `built`", outcomeKind: "built", outcome: "built", outcomeReason: "" },
        ], dispatched: "yes", agentNonce: "tok-a" },
      { id: "postpone-b", file: "b.md", group: "Business rules", pageKey: "main", status: "partial",
        origin: "engine", notes: "", rows: [
          { label: "Rule — `Deferred`", outcomeKind: "postponed", outcome,
            outcomeReason: outcome.replace("postponed — ", "") },
        ], dispatched: "yes", agentNonce: "tok-b" },
    ] });
    const reportFor = (outcome) => renderFinalReport({ result: RUN, verifyRes: { rows: [], complete: true },
      set: setWith(outcome), dir: vdir, built: {}, repair: null });
    const verdictLine = (r) => r.markdown.split("\n").find((l) => l.startsWith("**Verdict:**")) || "";
    const rep = reportFor("postponed — deferred, per decision (D19) → ENG-99999");
    check("AC 13: three-colour verdict — a postponed row with a D<N> and a destination renders 🟡 COMPLETE FOR THIS PHASE, not 🔴 or 🟢",
      () => /🟡 \*\*COMPLETE FOR THIS PHASE\*\*/.test(rep.markdown)
        && rep.verdictColour === "yellow"
        && rep.counts.postponed >= 1,
      () => ({ colour: rep.verdictColour, postponed: rep.counts.postponed, headSnippet: verdictLine(rep) }));
    check("AC 14: the report carries a row-level Carry-over section for postponed items with the decision + destination",
      () => /## Carry-over — postponed items/.test(rep.markdown)
        && /\*\*D19\*\*/.test(rep.markdown)
        && /ENG-99999/.test(rep.markdown),
      () => rep.markdown.split("## Carry-over")[1]?.slice(0, 500));
  // The two shapes that must compute RED rather than 🟡. Both are reachable without a
    // hand edit: `D999` is a decision deleted or renamed in decisions.md AFTER the cell was written, and the
    // destination-less cell is what `--to "   "` leaves behind (the CLI guard tests truthiness, so a
    // whitespace-only value passes it and `decideCellText` then trims it away).
    const repUnresolvable = reportFor("postponed — deferred, per decision (D999) → ENG-99999");
    check("AC 13: a postponed row whose `(D<N>)` does NOT resolve in decisions.md computes RED — a token pointing at nothing is not a person's answer, and 🟡 over it would hide a shortfall behind it",
      () => repUnresolvable.verdictColour === "red"
        && /⛔ \*\*NOT COMPLETE\*\*/.test(repUnresolvable.markdown)
        && /resolvable/.test(repUnresolvable.markdown)
        && !/COMPLETE FOR THIS PHASE/.test(verdictLine(repUnresolvable)),
      () => ({ colour: repUnresolvable.verdictColour, headSnippet: verdictLine(repUnresolvable) }));
    const repNoDest = reportFor("postponed — deferred, per decision (D19)");
    check("AC 13: a postponed row carrying NO destination computes RED, and the headline can never interpolate a literal `null` — AC 13 requires a destination, because a debt with nowhere to go is not a carry-over",
      () => repNoDest.verdictColour === "red" && !/null/.test(verdictLine(repNoDest)),
      () => ({ colour: repNoDest.verdictColour, headSnippet: verdictLine(repNoDest) }));
    fs.rmSync(vbase, { recursive: true, force: true });
  }

  // ---- hand-typed wont-do/postponed cells bypass the --decide gate — the two guards -------------------
  // parseOutcome downgrades a cell WITHOUT `(D<N>)` to `not-built — needs-decision` (the row stays open,
  // visibly). A cell WITH a `(D<N>)` marker but whose row index is not in the task's `decisions:` map
  // (the engine's own provenance stamp) is caught by Attention via `undecidedDecisionCells`, and
  // `decidedRowKeys` refuses to hide it from `--verify`.
  {
    // Guard A: a plain "wont-do — I don't feel like building this" cell (no parens, no D<N>).
    // parseOutcome must downgrade it to `not-built — needs-decision`, keeping the row open.
    const { base, dir, t } = decideFixtureB("m1-handtyped-bare");
    if (t) {
      const fp = path.join(dir, t.file);
      // Hand-edit: put an unauthorised closure in row 1's Outcome cell (no D<N> marker).
      fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 1, "wont-do — I skipped this row"));
      const rr = readTaskDir(dir).find((x) => x.id === t.id);
      check("hand-typed: a `wont-do — <reason>` cell WITHOUT a `(D<N>)` marker is downgraded to `not-built — needs-decision` by parseOutcome — the row stays open, visibly, and no closure sneaks through the gate `--decide` was built to police",
        () => rr?.rows?.[0]?.outcomeKind === "not-built"
          && rr?.rows?.[0]?.outcomeCause === "needs-decision"
          && rr?.rows?.[0]?.naNoReason === true
          && rr?.status !== "wont-do" && rr?.status !== "done",
        () => ({ kind: rr?.rows?.[0]?.outcomeKind, cause: rr?.rows?.[0]?.outcomeCause,
          status: rr?.status, cell: rr?.rows?.[0]?.outcome }));
      // The row must ALSO stay in --verify's list (registry says the row is still owed).
      const preMerged = readMergedTaskDir(dir, RUN, OPTS);
      const decKeys = decidedRowKeys(preMerged);
      check("hand-typed: the downgraded row stays in `--verify`'s list — decidedRowKeys does not hide a row parseOutcome refused to close",
        () => decKeys.size === 0,
        () => ({ decKeys: decKeys.size }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // Guard B: a spoofed cell WITH a fake `(D<N>)` marker but no matching `decisions:` map entry (the
    // engine writes both together through `--decide`, so the missing map entry is the tell). parseOutcome
    // accepts it as `wont-do`, but the Attention pass names the file and decidedRowKeys keeps the row in
    // the verify list — the second guard behind the first.
    const { base, dir, t } = decideFixtureB("m1-handtyped-spoof");
    if (t) {
      const fp = path.join(dir, t.file);
      // Hand-edit: write a plausible closure with fake D<N> — but never run --decide, so `decisions:` stays empty.
      fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 1, "wont-do — I made this up (D99)"));
      syncTaskDir(dir, RUN, OPTS);
      const idx = fs.readFileSync(path.join(dir, TASK_INDEX_FILE), "utf8");
      const preMerged = readMergedTaskDir(dir, RUN, OPTS);
      const decKeys = decidedRowKeys(preMerged);
      check("spoofed marker: a hand-typed `wont-do` cell WITH a `(D<N>)` marker but WITHOUT a matching `decisions:` map entry is named on Attention — the map is the engine's provenance stamp (only `--decide` writes both together), so a cell present without its entry is a hand edit",
        () => /but the row is NOT in this task's `decisions:` map/.test(idx),
        () => idx.split("## Attention")[1]?.slice(0, 400));
      check("spoofed marker: the spoofed row is NOT hidden from `--verify` — decidedRowKeys requires the same provenance stamp Attention checks, so the two guards agree",
        () => decKeys.size === 0,
        () => ({ decKeys: decKeys.size }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // Guard C: `not-applicable` is the PLAN's word. An agent typing `not-applicable — <reason>` onto a
    // row the plan did NOT mark as a boundary (`!r.na`) must NOT hide the row from `--verify` — otherwise a
    // MISSING row drops out of the gate with no builder and no plan authority, the same shape already guarded for
    // `wont-do` / `postponed`. A resolvable citation makes the leak worse: the report would file the row
    // under boundaries-with-a-decision. `decidedRowKeys` keys the not-applicable exemption on `r.na`, so an
    // agent-asserted one stays measured (and is named on Attention by assertedBoundaryRows).
    const { base, dir, t } = decideFixtureB("m2-na-agent-row", "## D4 — an unrelated heading\n");
    if (t) {
      const fp = path.join(dir, t.file);
      fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 1, "not-applicable — covered elsewhere per D4"));
      syncTaskDir(dir, RUN, OPTS);
      const preMerged = readMergedTaskDir(dir, RUN, OPTS);
      const at = preMerged.tasks.find((x) => x.id === t.id);
      const decKeys = decidedRowKeys(preMerged);
      check("asserted boundary: an agent-typed `not-applicable` on a row the plan did NOT mark as a boundary (`!r.na`) does NOT hide the row from `--verify` — the not-applicable exemption is keyed on `r.na`, so an agent cannot assert the plan's own word to drop a row out of the gate",
        () => at?.rows?.[0]?.outcomeKind === "not-applicable" && !at?.rows?.[0]?.na
          && decKeys.size === 0,
        () => ({ kind: at?.rows?.[0]?.outcomeKind, na: at?.rows?.[0]?.na, decKeys: decKeys.size }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }

  // ---- (AC 12) --verify sources rows from the task registry ------------------------------------------------
  // A row the registry has closed by decision must not appear in --verify's table, its verdict, or its
  // pages map — even if the built payload is empty (so the plan walk alone would report it MISSING).
  {
    const { base, dir, t } = decideFixtureB("verify-from-registry");
    if (t) {
      const closedLabel = t.rows[0].label;
      const decisions = new Map([["D42", "descoped for AC 12 test"]]);
      const res = applyDecision(dir, RUN, { ...OPTS, decision: "D42", mode: "wont-do",
        taskId: t.id, decisions });
      const preMerged = readMergedTaskDir(dir, RUN, OPTS);
      const decKeys = decidedRowKeys(preMerged);
      const withoutFilter = renderVerify(RUN, OPTS, {});
      const withFilter = renderVerify(RUN, OPTS, {}, decKeys);
      const decidedLabels = new Set((res.touched || []).map((x) => x.task.rows[x.n - 1].label));
      check("AC 12: a row closed by decision drops out of `--verify`'s row list — decidedKeys filters the plan walk, so the deliverable is not in the rendered table",
        () => !res.refused && decKeys.size >= 1
          && withoutFilter.rows.some((r) => r.deliverable === closedLabel)
          && !withFilter.rows.some((r) => r.deliverable === closedLabel)
          && withFilter.decided?.some((r) => r.deliverable === closedLabel)
          // Membership, not arithmetic: the replaced conjunct equated a PLAN-walk row count with a TASK row
          // count, which diverge as soon as two tasks cover one deliverable or the cascade touches a row the
          // plan lists once — a drift that would fail while saying nothing about the filter. What the filter
          // promises is that it removes the DECIDED deliverables (this block closes the whole task, so there
          // are several) and leaves every other row of the walk exactly where it was.
          && withoutFilter.rows.every((r) => decidedLabels.has(r.deliverable)
            || withFilter.rows.some((w) => w.deliverable === r.deliverable && w.pageKey === r.pageKey)),
        () => ({ touched: res.touched?.length, decKeys: decKeys.size,
          before: withoutFilter.rows.length, after: withFilter.rows.length,
          decided: withFilter.decided?.length, closedLabel }));
      check("AC 12: the verify markdown carries a banner naming the decided rows kept out of the table — nothing is dropped in silence",
        () => /plan row\(s\) closed by a recorded decision are OUT of this table/.test(withFilter.markdown)
          && !/plan row\(s\) closed by a recorded decision/.test(withoutFilter.markdown),
        () => withFilter.markdown.split("###")[0]);
    }
    fs.rmSync(base, { recursive: true, force: true });
  }
}

// ============================================================================================================
// Coverage gaps: the red/green verdict branches, `--pages` addressing and its refusal, the free-text
// destination with an escaped pipe, and the parseDecisionsMap / renderDecisionsMap direct invariants.
// Each closes a gap where a one-character change would slip through unnoticed.
// ============================================================================================================
console.log("\n===== coverage gaps =====");
{
  // Three-colour verdict, GREEN branch. A synthetic set with nothing open and nothing postponed must
  // render 🟢 (not 🟡 or 🔴) and NOT emit a Carry-over section.
  const set = { planVersion: RUN.planVersion, tasks: [
    { id: "done-only", file: "d.md", group: "Custom methods", pageKey: "main", status: "done",
      origin: "engine", notes: "", rows: [
        { label: "Handler — `built`", outcomeKind: "built", outcome: "built", outcomeReason: "" },
      ], dispatched: "yes", agentNonce: "tok-d" },
  ] };
  const rep = renderFinalReport({ result: RUN, verifyRes: { rows: [], complete: true },
    set, dir: tmp("verdict-green"), built: {}, repair: null });
  check("verdict: three-colour — GREEN: nothing open, nothing postponed renders 🟢 COMPLETE and no Carry-over section",
    () => rep.verdictColour === "green"
      && /🟢 \*\*COMPLETE\*\*/.test(rep.markdown)
      && !/🟡/.test(rep.markdown) && !/🔴/.test(rep.markdown)
      && !/## Carry-over/.test(rep.markdown),
    () => ({ colour: rep.verdictColour, head: rep.markdown.split("\n").find((l) => l.startsWith("**Verdict:**")) }));
}
{
  // Three-colour verdict, RED branch. A synthetic set with one not-built row (no postponed) must
  // render 🔴, carry non-empty reasons, and NOT display the 🟡 wording.
  const set = { planVersion: RUN.planVersion, tasks: [
    { id: "notbuilt-only", file: "nb.md", group: "Custom methods", pageKey: "main", status: "partial",
      origin: "engine", notes: "", rows: [
        { label: "Handler — `blocked`", outcomeKind: "not-built", outcome: "not-built — needs-decision",
          outcomeCause: "needs-decision", outcomeReason: "" },
      ], dispatched: "yes", agentNonce: "tok-nb" },
  ] };
  const rep = renderFinalReport({ result: RUN, verifyRes: { rows: [], complete: true },
    set, dir: tmp("verdict-red"), built: {}, repair: null });
  check("verdict: three-colour — RED: a not-built row with no postponed items renders 🔴 NOT COMPLETE, reasons non-empty, no 🟡 wording",
    () => rep.verdictColour === "red"
      && /⛔ \*\*NOT COMPLETE\*\*/.test(rep.markdown)
      && rep.reasons.length >= 1
      && !/🟡/.test(rep.markdown) && !/COMPLETE FOR THIS PHASE/.test(rep.markdown),
    () => ({ colour: rep.verdictColour, reasons: rep.reasons,
      head: rep.markdown.split("\n").find((l) => l.startsWith("**Verdict:**")) }));
}
{
  // `--pages` addressing. Close every task on ONE page; assert every task on that page gets touched
  // and no task on OTHER pages does.
  const base = tmp("m7-pages");
  const migrationDir = base;
  const dir = path.join(base, "build-tasks");
  fs.writeFileSync(path.join(migrationDir, "decisions.md"), "## D13 — descope for --pages test\n");
  const decisions = new Map([["D13", "descope for --pages test"]]);
  const set = syncTaskDir(dir, RUN, OPTS);
  // Pick a pageKey that has at least one plan task with rows, then pick a DIFFERENT pageKey as the control.
  const targetPage = set.tasks.find((x) => x.origin === "engine" && x.kind !== "repair"
    && x.artifact !== ARTIFACT_REFS && x.pageKey !== "run"
    && (x.rows || []).length >= 1 && !(x.rows || []).some((r) => r.na))?.pageKey;
  const controlPage = targetPage && set.tasks.find((x) => x.origin === "engine" && x.kind !== "repair"
    && x.artifact !== ARTIFACT_REFS && x.pageKey !== "run" && x.pageKey !== targetPage
    && (x.rows || []).length >= 1)?.pageKey;
  if (targetPage) {
    const res = applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "wont-do",
      pages: [targetPage], decisions });
    const rr = readMergedTaskDir(dir, RUN, OPTS);
    const touchedIds = new Set(res.touched.map((x) => x.task.id));
    const targetTasks = rr.tasks.filter((t) => t.pageKey === targetPage && t.origin === "engine"
      && t.kind !== "repair" && t.artifact !== ARTIFACT_REFS && (t.rows || []).length);
    const controlTasks = controlPage ? rr.tasks.filter((t) => t.pageKey === controlPage) : [];
    check("--pages: --decide closes every task on the addressed pageKey — the ticket's headline case (D13 descoping the typed forms)",
      () => !res.refused && targetTasks.length >= 1
        && targetTasks.every((t) => t.rows.every((r) => r.outcomeKind === "wont-do" || r.na)),
      () => ({ target: targetPage, touched: res.touched?.length,
        targetTaskKinds: targetTasks.map((t) => t.rows.map((r) => r.outcomeKind)) }));
    if (controlTasks.length) {
      check("--pages: --decide touches NO task on a different pageKey — the addressing is pageKey-scoped, not global",
        () => controlTasks.every((t) => (t.rows || []).every((r) => !r.outcomeKind || r.outcomeKind === "not-applicable" || r.na))
          && controlTasks.every((t) => !touchedIds.has(t.id)),
        () => ({ control: controlPage, kinds: controlTasks.map((t) => t.rows.map((r) => r.outcomeKind)) }));
    }
  }
  // Refusal on a nonexistent pageKey: --decide names nothing and writes nothing.
  const bad = applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "wont-do",
    pages: ["totally-not-a-page-key-9999"], decisions });
  check("--pages: --decide with a nonexistent pageKey is refused — nothing to write, and the problem names the missing key",
    () => bad.refused && bad.problems?.some((p) => /totally-not-a-page-key-9999/.test(p)),
    () => ({ refused: bad.refused, problems: bad.problems }));
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // renderDestination free-text branch. A destination that is NOT a Jira issue key (like a plain
  // sentence with a pipe) must render as escaped text — no Jira link, and the pipe escaped inside the
  // Carry-over table cell (otherwise the table breaks).
  const { base, dir, t } = decideFixtureB("m8-freetext", "## D19 — defer to backlog\n");
  const decisions = new Map([["D19", "defer to backlog"]]);
  if (t) {
    applyDecision(dir, RUN, { ...OPTS, decision: "D19", mode: "postponed",
      destination: "Q4 2026 | backlog", taskId: t.id, decisions });
    const rr = readMergedTaskDir(dir, RUN, OPTS);
    const rep = renderFinalReport({ result: RUN, verifyRes: { rows: [], complete: true },
      set: rr, dir, built: {}, repair: null });
    const carry = rep.markdown.split("## Carry-over")[1] || "";
    check("destination: a free-text destination that is NOT an issue-key shape renders as escaped text, not as a Jira link — ISSUE_KEY_RE gates the linkification",
      () => /Q4 2026/.test(carry) && !/https:\/\/creatio\.atlassian\.net\/browse\/Q4/.test(carry),
      () => carry.slice(0, 600));
    check("destination: a raw `|` in a free-text destination is escaped inside the Carry-over table cell — otherwise the pipe would shift every column after it",
      () => /Q4 2026 \\\| backlog/.test(carry),
      () => carry.slice(0, 600));
  }
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // renderDecisionsMap emits pairs sorted by numeric key — a stable diff invariant. Feed unsorted
  // input and assert the output is sorted 1, 2, 10 (not lexicographic 1, 10, 2).
  const m = new Map([[10, "D42"], [1, "D7"], [2, "D3"]]);
  check("decisions-map: renderDecisionsMap sorts entries by NUMERIC row key — lexicographic sort would put 10 before 2 and break stable diffs",
    () => renderDecisionsMap(m) === "1:D7 2:D3 10:D42",
    () => renderDecisionsMap(m));
  // `--revoke` over a file with one valid + one malformed entry must not crash — the malformed entry
  // is dropped by parseDecisionsMap, and the valid one is cleared normally.
  const { base, dir, t } = decideFixtureB("m9-revoke-malformed", "## D13 — legit\n");
  const decisions = new Map([["D13", "legit"]]);
  if (t) {
    applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "wont-do", taskId: t.id, decisions });
    // Corrupt the decisions: line: keep the valid entry, add a malformed one.
    const fp = path.join(dir, t.file);
    fs.writeFileSync(fp, fs.readFileSync(fp, "utf8").replace(/^decisions: .*$/m, (line) => `${line} x:junk 2:D-1`));
    // --revoke must not crash on the malformed tail; the valid entry still clears.
    let rev;
    try { rev = revokeDecision(dir, RUN, { ...OPTS, decision: "D13" }); }
    catch (e) { rev = { threw: e.message }; }
    check("decisions-map: --revoke over a decisions: map with malformed entries (`x:junk 2:D-1`) does NOT crash — parseDecisionsMap silently drops them, revoke clears the valid ones",
      () => !rev.threw && !rev.refused && rev.cleared?.length >= 1,
      () => rev);
  }
  fs.rmSync(base, { recursive: true, force: true });
}

// ============================================================================================================
// Round-trip edge cases: title-less parens, non-integer row keys, and last-arrow anchoring.
// ============================================================================================================
console.log("\n===== cell round-trip edge cases =====");
{
  // A title-less D<N> (a heading like `## D13` with no title) must round-trip through parsePostponedCell.
  const { base, dir, t } = decideFixtureB("m3-titleless-dn", "## D13\n");
  const decisions = new Map([["D13", ""]]);   // title-less
  if (t) {
    const res = applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "postponed",
      destination: "ENG-9999", taskId: t.id, decisions });
    const rr = readTaskDir(dir).find((x) => x.id === t.id);
    check("title-less: a decision without a title still writes a cell that carries `(D<N>)` — the round-trip needs it, parsePostponedCell reads only the parenthesised shape",
      () => !res.refused && /\(D13\)/.test(rr?.rows?.[0]?.outcome || ""),
      () => rr?.rows?.[0]?.outcome);
    // And the report renders **D13** (not the ⚠-fallback) — the round-trip is the whole point.
    const set2 = readMergedTaskDir(dir, RUN, OPTS);
    const rep = renderFinalReport({ result: RUN, verifyRes: { rows: [], complete: true },
      set: set2, dir, built: {}, repair: null });
    check("title-less: the Carry-over section renders **D13** — the round-trip is complete, no `⚠ no D<N>` fallback fires",
      () => /\*\*D13\*\*/.test(rep.markdown) && !/⚠ no D<N> found in the cell/.test(rep.markdown),
      () => rep.markdown.split("## Carry-over")[1]?.slice(0, 500));
  }
  fs.rmSync(base, { recursive: true, force: true });
}
// parseDecisionsMap rejects `3.5:D13`, `x:D3`, `2:E3`, `2:D`, `2:D-1`.
check("decisions-map: parseDecisionsMap drops non-integer row keys (Number.isInteger, not Number.isFinite): `3.5:D13` is dropped, so it never becomes a live entry --revoke cannot reach",
  () => !parseDecisionsMap("3.5:D13").has(3.5) && parseDecisionsMap("3.5:D13").size === 0,
  () => JSON.stringify([...parseDecisionsMap("3.5:D13").entries()]));
check("decisions-map: parseDecisionsMap drops every malformed entry (`x:D3` non-numeric, `2:E3` wrong prefix, `2:D` no number, `2:D-1` negative) and keeps the valid `4:D42`",
  () => {
    const m = parseDecisionsMap("x:D3 2:E3 2:D 2:D-1 4:D42");
    return m.size === 1 && m.get(4) === "D42";
  },
  () => JSON.stringify([...parseDecisionsMap("x:D3 2:E3 2:D 2:D-1 4:D42").entries()]));
{
  // A decision title containing `→` must not leak into the destination. parsePostponedCell is
  // module-internal, so assert through the report — the observable end-state.
  const set = { planVersion: RUN.planVersion, tasks: [
    { id: "postpone-title-arrow", file: "p.md", group: "Business rules", pageKey: "main", status: "partial",
      origin: "engine", notes: "", rows: [
        { label: "Rule — `Cross-ref`", outcomeKind: "postponed",
          // The title itself contains `→` — a reference like "see D3 → D4". The parser MUST anchor on the
          // LAST arrow, or the destination becomes garbage and the Jira link is lost.
          outcome: "postponed — see D3 → D4, defer (D19) → ENG-12345",
          outcomeReason: "see D3 → D4, defer (D19) → ENG-12345" },
      ], dispatched: "yes", agentNonce: "tok" },
  ] };
  const rep = renderFinalReport({ result: RUN, verifyRes: { rows: [], complete: true },
    set, dir: tmp("m11-title-arrow"), built: {}, repair: null });
  check("arrow-title: a decision title containing `→` (e.g. `see D3 → D4`) does not leak into the destination — the parser anchors on the LAST arrow, the Jira link renders on the real key",
    () => /ENG-12345/.test(rep.markdown)
      && /https:\/\/creatio\.atlassian\.net\/browse\/ENG-12345/.test(rep.markdown)
      && !/browse\/D4/.test(rep.markdown),
    () => rep.markdown.split("## Carry-over")[1]?.slice(0, 500));
}

// ============================================================================================================
// spawnSync coverage for the --decide / --revoke CLI parser. Every other CLI mode
// (--next, --verify, --start, --split, --add) is exercised through spawnSync; this one was going through
// applyDecision / revokeDecision directly and left the parser silent. Fixing that here.
// ============================================================================================================
console.log("\n===== --decide / --revoke CLI parser (spawnSync) =====");
{
  const setup = (label) => {
    const base = tmp(label);
    const migrationDir = base;   // manifest baseDir = folder we call from
    const dir = path.join(base, "build-tasks");
    // A live `decisions.md` under the parent so --decide can resolve D13. `readDecisions` reads from
    // path.join(dir, "..") which is `migrationDir`.
    fs.writeFileSync(path.join(migrationDir, "decisions.md"),
      "## D13 — descope the typed forms (CLI test)\n\nDetails go here.\n");
    return { base, migrationDir, dir };
  };
  // A CLI-sliced folder (default budget collapses this fixture into whole-run tasks, so `allowRun`) plus the
  // `--task` target resolved off it. `checklistOpts(MANIFEST)` matches the slice the CLI wrote so the ids agree.
  const cliDecideFixture = (label) => {
    const { base, dir } = setup(label);
    cliTasks(["--tasks", dir], MANIFEST);
    const t = planTaskOf(readMergedTaskDir(dir, RUN, checklistOpts(MANIFEST)).tasks, { allowRun: true });
    return { base, dir, t };
  };

  // --- refusal shapes: every combination the parser rejects, asserted through the CLI ---------------------
  {
    // No --tasks: --decide needs a folder to write into.
    const { base } = setup("cli-decide-no-tasks");
    const r = cliTasks(["--decide", "D13", "--wont-do", "--pages", "main"], MANIFEST);
    check("cli: --decide without --tasks exits 1 and names the missing flag",
      () => r.status === 1 && /`--decide`.*only means something with `--tasks/.test(r.stderr || ""),
      () => ({ status: r.status, stderr: r.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // Bad D<N> shape.
    const { base, dir } = setup("cli-decide-bad-dn");
    const r = cliTasks(["--tasks", dir, "--decide", "d13", "--wont-do", "--pages", "main"], MANIFEST);
    check("cli: --decide with a lower-case `d13` (bad shape) exits 1 and prints the expected D<N> shape",
      () => r.status === 1 && /needs a decision id shaped D<N>/.test(r.stderr || ""),
      () => ({ status: r.status, stderr: r.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // --decide + --revoke: two opposite operations, mutually exclusive.
    const { base, dir } = setup("cli-decide-revoke-mutex");
    const r = cliTasks(["--tasks", dir, "--decide", "D13", "--revoke", "D13", "--wont-do", "--pages", "main"], MANIFEST);
    check("cli: --decide and --revoke together exit 1 — opposite operations, run them as separate commands",
      () => r.status === 1 && /`--decide`.*`--revoke`.*opposite operations/.test(r.stderr || ""),
      () => ({ status: r.status, stderr: r.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // --decide + --verify: cross-mode refusal — verify writes/moves the folder, so both together would
    // describe a state the reader cannot identify.
    const { base, dir, migrationDir } = setup("cli-decide-verify-cross");
    const builtFile = path.join(migrationDir, "built.json");
    fs.writeFileSync(builtFile, "{}");
    const r = cliTasks(["--tasks", dir, "--decide", "D13", "--wont-do", "--pages", "main",
      "--verify", "--built", builtFile], MANIFEST);
    check("cli: --decide + --verify exit 1 — the two write / move the folder in different ways; cannot combine",
      () => r.status === 1 && /`--decide`.*writes into the folder/.test(r.stderr || ""),
      () => ({ status: r.status, stderr: r.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // --wont-do + --postponed: two answers to one question, pick one.
    const { base, dir } = setup("cli-wontdo-postponed-mutex");
    const r = cliTasks(["--tasks", dir, "--decide", "D13", "--wont-do", "--postponed",
      "--to", "ENG-1", "--pages", "main"], MANIFEST);
    check("cli: --wont-do and --postponed together exit 1 — two answers to one question",
      () => r.status === 1 && /`--wont-do`.*`--postponed`.*two answers to one question/.test(r.stderr || ""),
      () => ({ status: r.status, stderr: r.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // --postponed requires --to.
    const { base, dir } = setup("cli-postponed-no-to");
    const r = cliTasks(["--tasks", dir, "--decide", "D13", "--postponed", "--pages", "main"], MANIFEST);
    check("cli: --postponed without --to exits 1 and names the destination requirement",
      () => r.status === 1 && /`--postponed`.*`--to <destination>`/.test(r.stderr || ""),
      () => ({ status: r.status, stderr: r.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // --wont-do refuses --to (a decision that closes the debt goes nowhere).
    const { base, dir } = setup("cli-wontdo-with-to");
    const r = cliTasks(["--tasks", dir, "--decide", "D13", "--wont-do", "--to", "ENG-1", "--pages", "main"], MANIFEST);
    check("cli: --wont-do + --to exit 1 — a closure has no destination",
      () => r.status === 1 && /`--to` only means something with `--postponed`/.test(r.stderr || ""),
      () => ({ status: r.status, stderr: r.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // No addressing at all.
    const { base, dir } = setup("cli-decide-no-addr");
    const r = cliTasks(["--tasks", dir, "--decide", "D13", "--wont-do"], MANIFEST);
    check("cli: --decide with no addressing exits 1 — needs one of --pages / --task / --row",
      () => r.status === 1 && /--decide.*needs one of/.test(r.stderr || "")
        && /--pages/.test(r.stderr || "") && /--task/.test(r.stderr || "") && /--row/.test(r.stderr || ""),
      () => ({ status: r.status, stderr: r.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // Two addressings at once.
    const { base, dir } = setup("cli-decide-two-addr");
    const r = cliTasks(["--tasks", dir, "--decide", "D13", "--wont-do",
      "--pages", "main", "--task", "some-id"], MANIFEST);
    check("cli: --decide with two addressings (--pages + --task) exits 1 — pick one",
      () => r.status === 1 && /three addressings for ONE decision — pick one/.test(r.stderr || ""),
      () => ({ status: r.status, stderr: r.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // --revoke refuses addressing / value flags — the subject is the decision, not what it touched.
    const { base, dir } = setup("cli-revoke-with-addr");
    const r = cliTasks(["--tasks", dir, "--revoke", "D13", "--pages", "main"], MANIFEST);
    check("cli: --revoke with an addressing flag exits 1 — the subject is the decision; no addressing to give",
      () => r.status === 1 && /`--pages` does not go with `--revoke`/.test(r.stderr || ""),
      () => ({ status: r.status, stderr: r.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // Missing D<N> in decisions.md: the refusal is the safeguard the ticket names.
    const { base, dir } = setup("cli-decide-missing-dn");
    cliTasks(["--tasks", dir], MANIFEST);   // slice the folder so --decide has something to look at
    const r = cliTasks(["--tasks", dir, "--decide", "D999", "--wont-do", "--pages", "main"], MANIFEST);
    check("cli: --decide with a D<N> not in decisions.md exits 1 and prints how to add it — the safeguard AC 3 names",
      () => r.status === 1 && /D999.*does not resolve/.test(r.stdout || "" + (r.stderr || "")),
      () => ({ status: r.status, stdout: r.stdout, stderr: r.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // Happy path: --decide --wont-do --task <id>, then --revoke. `--task` addressing avoids the pageKey
    // guessing --pages needs (the fixture's exact page keys are an implementation detail; the CLI
    // contract is what this test asserts).
    const { base, dir, t } = cliDecideFixture("cli-decide-happy");
    check("cli fixture: the CLI happy-path target task was found — without this the two checks below are a silent skip",
      () => !!t, () => ({ found: !!t }));
    if (t) {
      const decide = cliTasks(["--tasks", dir, "--decide", "D13", "--wont-do", "--task", t.id], MANIFEST);
      check("cli happy path: --decide --wont-do --task <id> exits 0 and prints the touched-row list",
        () => decide.status === 0 && /wont-do \d+ row\(s\) under D13/.test(decide.stdout || ""),
        () => ({ status: decide.status, stdout: decide.stdout, stderr: decide.stderr }));
      const revoke = cliTasks(["--tasks", dir, "--revoke", "D13"], MANIFEST);
      check("cli happy path: --revoke D13 exits 0 and prints the cleared-cell count",
        () => revoke.status === 0 && /revoked D13 — cleared \d+ cell\(s\)/.test(revoke.stdout || ""),
        () => ({ status: revoke.status, stdout: revoke.stdout, stderr: revoke.stderr }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }

  // A whole-task descope closes through the engine: a task nobody started, closed by `--decide`, must not
  // fail the dispatch gate. The gate demands a dispatch record for a closed task; a person's descope was
  // never a build the engine dispatched, so it is exempt — proven by the `decisions:` map, not the status.
  {
    const { base, dir, t } = cliDecideFixture("cli-descope-exit0");
    check("descope: fixture: the descope target task was found — without it the check below is a silent skip",
      () => !!t, () => ({ found: !!t }));
    if (t) {
      const decide = cliTasks(["--tasks", dir, "--decide", "D13", "--wont-do", "--task", t.id], MANIFEST);
      // The re-run is a plain `--tasks` audit pass: it re-slices and reports the dispatch gate. A descoped
      // task nobody dispatched must NOT make it exit 2.
      const audit = cliTasks(["--tasks", dir], MANIFEST);
      check("descope: a task descoped by `--decide` (nobody dispatched) does NOT fail the dispatch gate — a re-run of `--tasks` exits 0, not 2, and does not tell the operator to build the descoped task",
        () => decide.status === 0 && audit.status === 0
          && !/DISPATCH GATE/.test(audit.stdout || "") && !/DISPATCH GATE/.test(audit.stderr || "")
          && !/never STARTED/.test(audit.stdout || ""),
        () => ({ decideStatus: decide.status, auditStatus: audit.status,
          auditStdout: (audit.stdout || "").slice(0, 400), auditStderr: (audit.stderr || "").slice(0, 400) }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }

  // In-process anti-vacuity: the exemption is keyed on the decisions MAP, so a task computing `wont-do`
  // from a hand-typed cell with a fake `(D<N>)` and NO map entry is still held to the dispatch record.
  {
    const base = tmp("descope-fake-marker");
    const dir = path.join(base, "build-tasks");
    const set = syncTaskDir(dir, RUN, OPTS);
    const t = planTaskOf(set.tasks);
    if (t) {
      // Hand-type a fake closure into EVERY row: no --decide ran, so `decisions:` stays empty.
      let fp = path.join(dir, t.file);
      let text = fs.readFileSync(fp, "utf8");
      for (let i = 1; i <= t.rows.length; i++) text = setOutcome(text, i, `wont-do — made up (D99)`);
      fs.writeFileSync(fp, text);
      const audit = readMergedTaskDir(dir, RUN, OPTS);
      const at = audit.tasks.find((x) => x.id === t.id);
      check("descope (anti-vacuity): a task whose every row is a hand-typed `wont-do` with a fake `(D<N>)` and NO `decisions:` map entry is NOT exempt — the dispatch gate still holds it, because the exemption is keyed on the provenance map, not the status word",
        () => audit.dispatch?.never?.some((x) => x.id === t.id)
          && audit.dispatch?.failing?.some((x) => x.id === t.id),
        () => ({ never: audit.dispatch?.never?.map((x) => x.id), status: at?.status,
          kinds: at?.rows?.map((r) => r.outcomeKind) }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }
  // A BUILT row disqualifies the descope exemption: a builder that ran leaves a clock, so a task with a
  // built row and no dispatch record is what the gate exists to catch — one row's decision must not clear
  // the failure the built rows raised.
  {
    const base = tmp("descope-built-plus-decided");
    const dir = path.join(base, "build-tasks");
    fs.writeFileSync(path.join(base, "decisions.md"), "## D13 — descope one row\n");
    const decisions = new Map([["D13", "descope one row"]]);
    const set = syncTaskDir(dir, RUN, OPTS);
    const t = planTaskOf(set.tasks, { minRows: 3 });
    if (t) {
      // Rows 1-2 hand-typed `built` (a builder's mark) with NO dispatch record; row 3 `not-built` so the
      // task is `partial` (settled) and the dispatch gate audits it — the state Marharyta reproduced.
      const fp = path.join(dir, t.file);
      let text = fs.readFileSync(fp, "utf8");
      text = setOutcome(setOutcome(setOutcome(text, 1, "built"), 2, "built"), 3, "not-built — needs-decision");
      fs.writeFileSync(fp, text);
      const before = readMergedTaskDir(dir, RUN, OPTS);
      const failedBefore = before.dispatch?.failing?.some((x) => x.id === t.id);
      // Decide ONLY row 3. Its map entry must not turn the whole task into a descope while rows 1-2 are built.
      applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "wont-do", rowRef: { taskId: t.id, n: 3 }, decisions });
      const after = readMergedTaskDir(dir, RUN, OPTS);
      check("descope: a decision on ONE row does NOT switch off the dispatch gate for hand-written `built` rows on the same task — a built row means a builder ran, so the task still owes a dispatch record",
        () => failedBefore && after.dispatch?.failing?.some((x) => x.id === t.id),
        () => ({ failedBefore, failedAfter: after.dispatch?.failing?.some((x) => x.id === t.id),
          kinds: after.tasks.find((x) => x.id === t.id)?.rows?.map((r) => r.outcomeKind) }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }
}


console.log("\n===== the cascade and the adopted-body writer (repair tasks) =====");
// Every block above filters `kind !== "repair"`, so none of them reaches `setAdoptedRowOutcomes` —
// the in-place cell writer a decision uses on a body the engine must keep byte-for-byte. AC 9, AC 10 and AC 11
// are all about that path, and it had no coverage at all.
{
  const base = tmp("rc9-repair");
  const dir = path.join(base, "build-tasks");
  fs.writeFileSync(path.join(base, "decisions.md"), "## D13 — descope the handlers\n## D19 — defer to next phase\n");
  const decisions = new Map([["D13", "descope the handlers"], ["D19", "defer to next phase"]]);
  syncTaskDir(dir, RUN, OPTS);
  const round1 = syncRepairDir(dir, RUN, VERIFY_PAGES, OPTS);
  const handlers = round1.written.find((t) => t.cause === "missing:handlers");
  check("fixture: a real repair task was written, so the adopted-body path below is actually exercised",
    () => !!handlers && handlers.rows.length > 1,
    () => ({ written: round1.written.map((t) => `${t.cause}:${t.rows.length}`) }));
  if (handlers) {
    const fp = path.join(dir, handlers.file);
    let before = fs.readFileSync(fp, "utf8").split("\n");

    const res = applyDecision(dir, RUN, { ...OPTS, decision: "D19", mode: "postponed",
      destination: "ENG-1", taskId: handlers.id, decisions });
    let after = fs.readFileSync(fp, "utf8").split("\n");
    const rr = readTaskDir(dir).find((x) => x.id === handlers.id);
    check("AC 11: a repair task can be decided `postponed` on its own — every Outcome cell is written in place through the adopted-body writer, and the task computes `partial` because a postponed row is a DEBT, not a closure",
      () => !res.refused && (res.unplaced || []).length === 0
        && res.touched.length === handlers.rows.length
        && (rr?.rows || []).every((r) => r.outcomeKind === "postponed")
        && (rr?.rows?.[0]?.outcome || "").endsWith("→ ENG-1")
        && rr?.status === "partial",
      () => ({ refused: res.refused, unplaced: res.unplaced?.length, touched: res.touched?.length,
        status: rr?.status, cell0: rr?.rows?.[0]?.outcome }));

    // An adopted body is the orchestrator's and is never re-authored: only the Outcome cells, the three
    // front-matter fields the engine owns and the engine-derived task card may differ. Anything else means the
    // writer rewrote a file it was supposed to edit in place.
    const cardFree = (lines) => lines.join("\n").replace(/\n## Task card\n[\s\S]*?(?=\n\n## Deliverables)/, "").split("\n");
    [before, after] = [cardFree(before), cardFree(after)];
    const strayEdits = [];
    for (let i = 0; i < Math.max(before.length, after.length); i++) {
      if (before[i] === after[i]) continue;
      const line = after[i] ?? "";
      if (/^\s*\|/.test(line)) continue;
      if (/^(status|statusFrom|decisions):/.test(line)) continue;
      strayEdits.push(`${i}: ${before[i]} -> ${line}`);
    }
    check("AC 9: the decision edits ONLY the Outcome cells and the engine's own front-matter fields — the rest of an adopted body stays byte-identical, which is the guarantee that makes a repair body safe to decide over",
      () => strayEdits.length === 0 && before.length === after.length,
      () => ({ strayEdits: strayEdits.slice(0, 5), beforeLines: before.length, afterLines: after.length }));
  }
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // The writer walks the table with the parser's own split, so a cell already holding a RAW `|` — a shape
  // explicitly supports, since it rejoins everything from the Outcome column to the trailing cell — stopped the
  // walk at that pipe, left the old text in place and still reported success. The decision was then recorded in
  // `decisions:` for a cell the body never received.
  const base = tmp("rc9-rawpipe");
  const dir = path.join(base, "build-tasks");
  fs.writeFileSync(path.join(base, "decisions.md"), "## D13 — descope\n");
  const decisions = new Map([["D13", "descope"]]);
  syncTaskDir(dir, RUN, OPTS);
  const written = syncRepairDir(dir, RUN, VERIFY_PAGES, OPTS).written;
  const target = written.find((t) => t.cause === "missing:handlers");
  check("fixture: a repair task was found to plant the raw-pipe cell in",
    () => !!target, () => ({ written: written.map((t) => t.cause) }));
  if (target) {
    const fp = path.join(dir, target.file);
    const RAW = "not-built — blocked by a|b pipe";
    const planted = fs.readFileSync(fp, "utf8").split("\n").map((l) => {
      if (!/^\s*\|\s*1\s*\|/.test(l)) return l;
      const cells = l.split(/(?<!\\)\|/);
      return `${cells.slice(0, -2).join("|")}| ${RAW} |`;
    });
    fs.writeFileSync(fp, planted.join("\n"));
    const parsedBefore = readTaskDir(dir).find((x) => x.id === target.id);
    const res = applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "wont-do",
      taskId: target.id, decisions });
    const rr = readTaskDir(dir).find((x) => x.id === target.id);
    const fm = fs.readFileSync(fp, "utf8");
    check("a decision lands on a cell that already held a RAW `|` — the writer rebuilds the row through the same split the parser uses, so the cell really changes and can never be recorded as written while the body still holds the old text",
      // The planted cell must really carry the raw pipe, or this check pins nothing: the parser rejoins
      // everything from the Outcome column, so `a|b` surviving the read is what proves the shape.
      () => (parsedBefore?.rows?.[0]?.outcome || "").startsWith("not-built")
        && /a\|b/.test(parsedBefore?.rows?.[0]?.outcome || "")
        && !res.refused && (res.unplaced || []).length === 0
        && rr?.rows?.[0]?.outcomeKind === "wont-do"
        && /\(D13\)/.test(rr?.rows?.[0]?.outcome || "")
        && /^decisions:.*\b1:D13\b/m.test(fm),
      () => ({ plantedCell: parsedBefore?.rows?.[0]?.outcome, unplaced: res.unplaced?.length,
        afterKind: rr?.rows?.[0]?.outcomeKind, afterCell: rr?.rows?.[0]?.outcome,
        decisionsLine: fm.split("\n").find((l) => l.startsWith("decisions:")) }));
  }
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // AC 10 is observable only in this shape: a cause whose rows are ALL closed never asks for another round, so
  // the cap and the round NUMBER are both invisible until the page reports a NEW gap of the same kind.
  const base = tmp("cap-after-decision");
  const dir = path.join(base, "build-tasks");
  fs.writeFileSync(path.join(base, "decisions.md"), "## D13 — descope the handlers\n");
  const decisions = new Map([["D13", "descope the handlers"]]);
  syncTaskDir(dir, RUN, OPTS);
  const first = syncRepairDir(dir, RUN, VERIFY_PAGES, OPTS).written.find((t) => t.cause === "missing:handlers");
  check("AC 10 fixture: round 1 exists for the handlers cause, so the round below is a SECOND one",
    () => first?.repairRound === 1, () => ({ round: first?.repairRound, id: first?.id }));
  if (first) {
    applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "wont-do", taskId: first.id, decisions });
    const widened = { main: { ...VERIFY_PAGES.main,
      openRows: [...VERIFY_PAGES.main.openRows, openRow(20, "Handler — `onBrandNew`")] } };
    const next = syncRepairDir(dir, RUN, widened, OPTS).written.find((t) => t.cause === "missing:handlers");
    const onDisk = fs.readdirSync(dir).filter((f) => f.includes("missing-handlers"));
    // The round NUMBER has to advance even though the cap was not spent: a repair task's id is derived from
    // (page, cause, round, chunk) and not from its rows, so re-issuing round 1 would mint the id of the file
    // already on disk, `syncRepairDir` would skip the write, and the open rows would never be routed again.
    check("AC 10: a round closed by a DECISION does not spend one of the three attempts, and the next genuine gap still opens a NEW round with a file of its own — the cap counts attempts, the number keeps counting rounds",
      () => next?.repairRound === 2 && next.id !== first.id && onDisk.length === 2,
      () => ({ nextRound: next?.repairRound, firstId: first.id, nextId: next?.id, onDisk }));
  }
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // The cascade is what AC 9 is about, and it only shows on a deliverable TWO tasks carry: a plan task owns the
  // row, a repair task covers the same label on the same page. The verify fixture is built from a real plan row
  // so the two sides share a label, which is the join the cascade makes.
  const { base, dir, set, decisions, src, shared, rep } = repairMirrorFixture("cascade-cross-task", "D13", "descope", 2);
  check("AC 9 fixture: a plan task on `main` was found whose first row can be mirrored into a repair task",
    () => !!src, () => ({ tasks: set.tasks.map((x) => `${x.id}:${x.pageKey}:${(x.rows || []).length}`).slice(0, 6) }));
  if (src) {
    check("AC 9 fixture: the repair task really carries the SAME deliverable as the plan row, so the cascade has something to join on",
      () => !!rep && (rep.rows || []).some((r) => r.label === shared),
      () => ({ repair: rep?.id, rows: (rep?.rows || []).map((r) => r.label) }));
    if (rep) {
      const res = applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "wont-do",
        rowRef: { taskId: src.id, n: 1 }, decisions });
      const repAfter = readTaskDir(dir).find((x) => x.id === rep.id);
      const srcAfter = readTaskDir(dir).find((x) => x.id === src.id);
      check("AC 9: deciding ONE row of a plan task cascades the same outcome into the row a DIFFERENT task covers — the closure is reported on `cascaded`, the repair row carries the decision, and the plan task's other rows stay untouched",
        () => !res.refused
          && (res.cascaded || []).some((c) => c.task.id === rep.id)
          && repAfter?.rows?.some((r) => r.label === shared && r.outcomeKind === "wont-do")
          && srcAfter?.rows?.[0]?.outcomeKind === "wont-do"
          && !srcAfter?.rows?.[1]?.outcomeKind,
        () => ({ cascaded: (res.cascaded || []).map((c) => `${c.task.id}:${c.n}`),
          repairKinds: (repAfter?.rows || []).map((r) => r.outcomeKind),
          srcKinds: (srcAfter?.rows || []).map((r) => r.outcomeKind) }));
      // Direction §3: `--revoke` reverses the decision a person addressed directly, but a repair task the
      // cascade closed is NOT revived — the next `--verify` measures the page as it then stands. The
      // cascade cell carries a `+` marker in the `decisions:` map, so revoke skips it while clearing the
      // source row.
      const rev = revokeDecision(dir, RUN, { ...OPTS, decision: "D13" });
      const repRevoked = readTaskDir(dir).find((x) => x.id === rep.id);
      const srcRevoked = readTaskDir(dir).find((x) => x.id === src.id);
      check("§3: --revoke clears the DIRECTLY-decided source row but does NOT revive the repair task the cascade closed — the cascade cell is skipped, named on `skipped`, and its Outcome stays `wont-do`",
        () => !rev.refused
          && rev.cleared?.some((c) => c.task.id === src.id)
          && !rev.cleared?.some((c) => c.task.id === rep.id)
          && rev.skipped?.some((s) => s.task.id === rep.id && /cascade/.test(s.why))
          && !srcRevoked?.rows?.[0]?.outcomeKind
          && repRevoked?.rows?.some((r) => r.label === shared && r.outcomeKind === "wont-do"),
        () => ({ cleared: (rev.cleared || []).map((c) => `${c.task.id}:${c.n}`),
          skipped: (rev.skipped || []).map((s) => `${s.task.id}:${s.n} ${s.why}`).slice(0, 4),
          repairKinds: (repRevoked?.rows || []).map((r) => r.outcomeKind),
          srcKinds: (srcRevoked?.rows || []).map((r) => r.outcomeKind) }));
      // AC 7: the revoked deliverable must go BACK into the verification list. The cascade repair row keeps
      // its `wont-do` (§3), but a cascade-marked entry must NOT contribute the row's hide-key — otherwise
      // the source row, cleared by revoke, stays hidden under the repair row's key. So after revoke the
      // shared key is gone from `decidedRowKeys` and `renderVerify` measures the row again.
      const mergedRevoked = readMergedTaskDir(dir, RUN, OPTS);
      const keysRevoked = decidedRowKeys(mergedRevoked);
      const sharedKey = verifyRowKey("main", shared);
      const measuredAgain = renderVerify(RUN, OPTS, {}, keysRevoked).rows.some((r) => r.deliverable === shared);
      check("§3 / AC 7: after --revoke the cascade repair row keeps `wont-do`, but its cascade-marked key is NOT in `decidedRowKeys`, so the revoked deliverable re-enters the verification list and `renderVerify` measures it again",
        () => !keysRevoked.has(sharedKey) && measuredAgain,
        () => ({ sharedKey, hasKey: keysRevoked.has(sharedKey), measuredAgain,
          keys: [...keysRevoked].slice(0, 6) }));
    }
  }
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // A repair task decided `postponed` on its OWN (a direct `--decide --task <repair-id>`), not by cascade,
  // must stay revokable — its map entry carries no cascade marker. This is the case the plain skip-repair-
  // tasks approach would have broken.
  const { base, dir, decisions, rep } = repairMirrorFixture("revoke-standalone-repair", "D19", "defer");
  if (rep) {
    // Decide the repair task DIRECTLY (not via a plan-row cascade): its entry has no `+` marker.
    const dec = applyDecision(dir, RUN, { ...OPTS, decision: "D19", mode: "postponed",
      destination: "ENG-42", taskId: rep.id, decisions });
    const rev = revokeDecision(dir, RUN, { ...OPTS, decision: "D19" });
    const repRevoked = readTaskDir(dir).find((x) => x.id === rep.id);
    check("§3: a repair task decided `postponed` DIRECTLY (not by cascade) stays revokable — --revoke clears it, because only cascade-written cells carry the marker",
      () => !dec.refused
        && rev.cleared?.some((c) => c.task.id === rep.id)
        && (repRevoked?.rows || []).every((r) => !r.outcomeKind),
      () => ({ decided: dec.touched?.map((t) => `${t.task.id}:${t.n}`),
        cleared: (rev.cleared || []).map((c) => `${c.task.id}:${c.n}`),
        repairKinds: (repRevoked?.rows || []).map((r) => r.outcomeKind) }));
  }
  fs.rmSync(base, { recursive: true, force: true });
}

// ============================================================================================================
// ONE DELIVERABLE, ONE SUB-AGENT: the automatic cut keeps a fold chain and the rows citing one card in one task,
// and dispatch skips a task with nothing left to build.
// ============================================================================================================
console.log("\n===== one deliverable, one sub-agent =====");
const claimsAll = (tasks, groups) => {
  const u = unclaimedPlanRows(tasks, groups);
  return u.unplaced.length === 0 && u.surplus.length === 0;
};
// Hand-built cut fixtures: a handler row, a cut under a `chunk` budget, and each task's row names.
const cardLabel = (m) => `Handler — \`${m}\``;
const handler = (method, extra = {}) => ({ label: cardLabel(method),
  vk: { type: "handler", method, parent: extra.parent || null, triggers: [], category: null },
  ...(extra.card ? { card: extra.card } : {}) });
const budgetOf = (chunk) => ({ ...OPTS, taskBudget: { run: 0, chunk } });
const TIGHT = budgetOf(8);
const cutOf = (groups, chunk = 8) => buildTaskSet(RUN, budgetOf(chunk), groups).tasks.filter((t) => t.artifact !== ARTIFACT_REFS);
const names = (t) => t.rows.map((r) => /`([^`]+)`/.exec(r.label)?.[1] || r.label.split(" ").pop());
const shape = (tasks) => tasks.map((t) => names(t).join(",")).join(" | ");
// A split of a card fixture: the `waiting` row alone in `other`, the rest of `main` in `<prefix>-source`, the review
// rows in `<prefix>-review`, and one item per other page, which on the waiting row's page follows `other`. The
// default fixture is the card fixture, where `onBulk0` and `onBulk5` share card C7.
function cardSplit(prefix, other, { run = CARD_RUN, groups = CARD_GROUPS, waiting = cardLabel("onBulk5") } = {}) {
  const rowsOf = (k, keep = () => true) => groups.filter((g) => g.pageKey === k && keep(g))
    .flatMap((g) => g.rows.map((r) => r.label)).filter((l) => l !== waiting);
  const isReview = (g) => g.baseTitle === "Quality gates";
  // The wiring rows bind `main`'s related lists to the child pages, so they go in an item after every child page;
  // the rest of `main` keeps its place ahead of them.
  const isWiring = (g) => g.baseTitle === "Child page wiring";
  const waitPage = groups.find((g) => g.rows.some((r) => r.label === waiting))?.pageKey;
  const waitItem = (k) => (k === waitPage ? [splitItem(other, k, k, [waiting])] : []);
  const itemsOf = (k) => (k === "main"
    ? [splitItem(`${prefix}-source`, k, k, rowsOf(k, (g) => !isReview(g) && !isWiring(g))), ...waitItem(k)]
    : [...waitItem(k), splitItem(`${prefix}-${slugKey(k)}`, k, k, rowsOf(k))]);
  const wiring = rowsOf("main", isWiring);
  // `main`'s review judges the finished page, so it follows the wiring item as well.
  const tail = [...(wiring.length ? [splitItem(`${prefix}-wiring`, "main", "main", wiring)] : []),
    splitItem(`${prefix}-review`, "main", "main", rowsOf("main", isReview))];
  // A child page wires its own children's lists too, so the child pages follow the engine's leaf-first queue.
  const keys = [...new Set(groups.map((g) => g.pageKey))];
  const children = bodyOrder(buildTaskSet(run, CARD_OPTS, groups)).filter((k) => k.startsWith("child:"));
  const ordered = [...keys.filter((k) => !k.startsWith("child:")), ...children];
  return { planVersion: run.planVersion, items: [...ordered.flatMap(itemsOf), ...tail] };
}

{
  const logicGroup = (rows) => [{ pageKey: "main", baseTitle: "Form — Custom methods", title: "Form — Custom methods", rows }];
  const taskOfMethod = (tasks, m) => tasks.find((t) => names(t).includes(m))?.id;

  const straddle = logicGroup([handler("h0"), handler("caller"), handler("helper", { parent: "caller" })]);
  const straddleCut = cutOf(straddle);
  check("cut: a fold chain that straddles the budget stays in one task",
    () => taskOfMethod(straddleCut, "caller") === taskOfMethod(straddleCut, "helper"), () => shape(straddleCut));

  const heavy = logicGroup([handler("h0"), handler("caller"), handler("helper", { parent: "caller" }),
    handler("deeper", { parent: "helper" }), handler("h1")]);
  const heavyCut = cutOf(heavy);
  const chainTask = heavyCut.find((t) => names(t).includes("caller"));
  check("cut: a fold chain heavier than the budget gets a task of its own, holding the whole chain and nothing else",
    () => names(chainTask).join(",") === "caller,helper,deeper", () => shape(heavyCut));

  const sameCard = logicGroup([handler("h0", { card: "C06" }), handler("h1"), handler("h2"), handler("h3", { card: "C06" })]);
  const sameCardCut = cutOf(sameCard);
  check("cut: rows citing one card land in one task",
    () => taskOfMethod(sameCardCut, "h0") === taskOfMethod(sameCardCut, "h3"), () => shape(sameCardCut));
  check("cut: a unit sits at the position of its first member",
    () => shape(sameCardCut) === "h0,h3 | h1,h2", () => shape(sameCardCut));

  const joined = logicGroup([handler("a", { card: "C1" }), handler("b"), handler("c", { parent: "a" }),
    handler("d", { card: "C1" }), handler("e")]);
  const joinedCut = cutOf(joined, 4);
  check("cut: a fold chain and a card joined by one row form one unit",
    () => new Set(["a", "c", "d"].map((m) => taskOfMethod(joinedCut, m))).size === 1, () => shape(joinedCut));

  const roomy = cutOf(sameCard, 100);
  check("cut: a bucket under the budget keeps the plan's row order",
    () => roomy.length === 1 && names(roomy[0]).join(",") === "h0,h1,h2,h3", () => shape(roomy));

  check("cut: every plan row is claimed by exactly one task after the unit cut",
    () => [straddle, heavy, sameCard, joined].every((g) => claimsAll(buildTaskSet(RUN, TIGHT, g).tasks, g)),
    () => [straddle, heavy, sameCard, joined].map((g) => unclaimedPlanRows(buildTaskSet(RUN, TIGHT, g).tasks, g)));
  check("cut: every plan row of the fixture is claimed by exactly one task under a tight budget",
    () => claimsAll(buildTaskSet(RUN, TIGHT, GROUPS).tasks, GROUPS),
    () => unclaimedPlanRows(buildTaskSet(RUN, TIGHT, GROUPS).tasks, GROUPS));
}

// The real pipeline: two handlers described by one card, cut on a budget that would otherwise separate them.
const CARD_MANIFEST = { ...manifestOf({ bulk: 2 }), behaviourIndex: {
  onBulk0: { card: "C7", ac: ["AC-1"] }, onBulk5: { card: "C7", ac: ["AC-2"] } } };
const CARD_OPTS = { ...optsOf(CARD_MANIFEST), taskBudget: { run: 0, chunk: 8 } };
const CARD_RUN = runMigration(CARD_MANIFEST);
const CARD_GROUPS = checklistGroups(CARD_RUN, CARD_OPTS);
{
  const set = buildTaskSet(CARD_RUN, CARD_OPTS, CARD_GROUPS);
  const owner = (m) => set.tasks.find((t) => t.rows.some((r) => r.label === `Handler — \`${m}\``))?.id;
  check("cut (pipeline): the fixture carries the card on both described handler rows",
    () => CARD_GROUPS.flatMap((g) => g.rows).filter((r) => r.card === "C7").length === 2);
  check("cut (pipeline): two handlers described by one card land in one task",
    () => owner("onBulk0") && owner("onBulk0") === owner("onBulk5"),
    () => set.tasks.map((t) => `${t.id}: ${t.rows.map((r) => r.label).join(" · ")}`));
  check("cut (pipeline): every plan row is claimed by exactly one task",
    () => claimsAll(set.tasks, CARD_GROUPS), () => unclaimedPlanRows(set.tasks, CARD_GROUPS));
}

// Two handlers citing one body card and no primary card, cut on the same budget: they form no unit and share no
// decision subject.
{
  const manifest = { ...manifestOf({ bulk: 2 }), behaviourIndex: {
    onBulk0: { bodyCard: "shared/C9", ac: ["AC-1"] }, onBulk5: { bodyCard: "shared/C9", ac: ["AC-2"] } } };
  const opts = { ...optsOf(manifest), taskBudget: { run: 0, chunk: 8 } };
  const run = runMigration(manifest);
  const groups = checklistGroups(run, opts);
  const set = buildTaskSet(run, opts, groups);
  const placed = (m) => set.tasks.flatMap((t) => t.rows.map((r) => ({ id: t.id, label: r.label, subject: r.subject })))
    .find((x) => x.label === cardLabel(m));
  const a = placed("onBulk0");
  const b = placed("onBulk5");
  check("cut (pipeline): two handlers citing only one body card are not joined into one task",
    () => a && b && a.id !== b.id, () => ({ a, b }));
  check("cut (pipeline): two handlers citing only one body card share no decision subject",
    () => a && b && a.subject !== b.subject && ![a.subject, b.subject].some((x) => String(x).startsWith("card:")),
    () => ({ a, b }));
  check("cut (pipeline): every plan row is claimed by exactly one task when rows cite only a body card",
    () => claimsAll(set.tasks, groups), () => unclaimedPlanRows(set.tasks, groups));
}

// A task every row of which was `--decide`d settles, so `--next` never offers it.
{
  const { base, dir, t } = decideFixtureA("decided-not-offered");
  if (t) {
    const before = startableTasks(syncTaskDir(dir, RUN, OPTS), dir);
    const res = applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "wont-do", taskId: t.id,
      decisions: new Map([["D13", "descoped before dispatch"]]) });
    const after = startableTasks(syncTaskDir(dir, RUN, OPTS), dir);
    const named = (a) => [...a.startable, ...a.withheld.map((w) => w.task), ...a.held.map((h) => h.task)].map((x) => x.id);
    check("--next: a task every row of which was decided before dispatch is not offered, and the ledger holds",
      () => named(before).includes(t.id) && !res.refused && !named(after).includes(t.id) && after.verdict !== NEXT_LEDGER,
      () => ({ before: named(before), after: named(after), verdict: after.verdict }));
  }
  fs.rmSync(base, { recursive: true, force: true });
}

// A task whose open rows all wait on a decision another task raised is held until that decision is recorded.
{
  const split = cardSplit("dec", "dec-waiting");
  const base = tmp("decision-hold");
  const dir = path.join(base, "build-tasks");
  freezeSplit(dir, JSON.stringify(split));
  const opts = optsOf(CARD_MANIFEST);
  const first = syncTaskDir(dir, CARD_RUN, opts);
  const src = first.tasks.find((t) => t.id === "dec-source");
  const n = src ? src.rows.findIndex((r) => r.label === cardLabel("onBulk0")) + 1 : 0;
  let min = clearDepsOf(dir, "dec-source", CARD_RUN, opts);
  startTask(dir, "dec-source", CARD_RUN, { ...opts, dispatchToken: "tok-dec-source" }, null, AT(min));
  closeCells(dir, "dec-source", (i) => (i === n ? "not-built — needs-decision" : "built"));
  editFrontMatter(dir, "dec-source", "agentNonce", "tok-dec-source");
  min += 1;
  const heldSet = syncTaskDir(dir, CARD_RUN, { ...opts, now: AT(min) });
  const held = startableTasks(heldSet, dir);
  const hold = held.withheld.find((w) => w.task.id === "dec-waiting");
  check("--next: a task whose open rows all wait on a decision another task raised is withheld as a decision hold",
    () => first.tasks.length > 0 && n > 0 && hold?.cause === HOLD_DECISION && hold.tasks.some((x) => x.id === "dec-source"),
    () => ({ tasks: first.tasks.map((t) => t.id), n, verdict: held.verdict,
      withheld: held.withheld.map((w) => `${w.task.id}:${w.cause}`),
      status: heldSet.tasks.find((t) => t.id === "dec-source")?.status }));
  check("--next: the hold names the source row that raised the decision",
    () => hold?.rows?.some((r) => r.task.id === "dec-source" && r.n === n), () => hold?.rows);
  const copy = tmp("decision-hold-start");
  fs.cpSync(dir, copy, { recursive: true });
  const refused = startTask(copy, "dec-waiting", CARD_RUN, opts, null, AT(min + 1));
  fs.rmSync(copy, { recursive: true, force: true });
  check("--start: refuses the held task with the same cause `--next` gives",
    () => !refused.started && refused.blockedByDecision?.cause === HOLD_DECISION,
    () => ({ started: refused.started?.id, keys: Object.keys(refused).filter((k) => k.startsWith("blocked")) }));
  const manifestPath = path.join(base, "manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(CARD_MANIFEST));
  const cliCopy = path.join(tmp("decision-hold-cli"), "build-tasks");
  fs.cpSync(dir, cliCopy, { recursive: true });
  const cli = (...args) => cliFileApproved(manifestPath, "--tasks", cliCopy, ...args);
  const nextCli = cli("--next");
  const nextOut = nextCli.stdout || "";
  const startCli = cli("--start", "dec-waiting");
  fs.rmSync(path.dirname(cliCopy), { recursive: true, force: true });
  check("--next (CLI): the decision hold names the source task and row",
    () => /\[dec-waiting\] — every open row waits on a decision/.test(nextOut) && new RegExp(`dec-source row ${n}:`).test(nextOut),
    () => nextOut);
  check("--next (CLI): a decision hold beside a startable task answers `startable` and exits 0",
    () => held.verdict === NEXT_STARTABLE && nextCli.status === 0,
    () => ({ verdict: held.verdict, status: nextCli.status, stderr: nextCli.stderr }));
  check("--start (CLI): the decision hold refuses with exit 2 and names the source row",
    () => startCli.status === 2 && /waits on an open decision on a subject another task shares/.test(startCli.stdout || "")
      && new RegExp(`dec-source row ${n}:`).test(startCli.stdout || ""),
    () => ({ status: startCli.status, stdout: startCli.stdout, stderr: startCli.stderr }));
  check("--next and --start (CLI): the decision hold names `--decide D<N> --build` on the source row as the way to build it — no task file is edited",
    () => /--decide D<N> --build/.test(nextOut) && /--decide D<N> --build --row/.test(startCli.stdout || ""),
    () => ({ next: nextOut, start: startCli.stdout }));
  const reopened = tmp("decision-hold-reopen");
  fs.cpSync(dir, reopened, { recursive: true });
  const srcFile = taskFilePath(reopened, "dec-source");
  fs.writeFileSync(srcFile, setOutcome(fs.readFileSync(srcFile, "utf8"), n, ""));
  editFrontMatter(reopened, "dec-source", "status", "todo");
  const afterReopen = startableTasks(syncTaskDir(reopened, CARD_RUN, { ...opts, now: AT(min + 1) }), reopened);
  const restarted = startTask(reopened, "dec-source", CARD_RUN, { ...opts, dispatchToken: "tok-dec-source-2" }, null, AT(min + 2));
  fs.rmSync(reopened, { recursive: true, force: true });
  check("re-opening the source row releases the decision hold; the task then waits on the source task as a dependency",
    () => afterReopen.withheld.find((w) => w.task.id === "dec-waiting")?.cause === HOLD_DEPS,
    () => afterReopen.withheld.map((w) => `${w.task.id}:${w.cause}`));
  check("a re-opened source task is startable again",
    () => afterReopen.startable.some((t) => t.id === "dec-source") && restarted.started
      && !Object.keys(restarted).some((k) => k.startsWith("blockedBy") && restarted[k]),
    () => ({ startable: afterReopen.startable.map((t) => t.id), started: restarted.started?.id ?? restarted.started,
      blocked: Object.keys(restarted).filter((k) => k.startsWith("blockedBy") && restarted[k]) }));
  const dec = applyDecision(dir, CARD_RUN, { ...opts, decision: "D4", mode: "wont-do",
    rowRef: { taskId: "dec-source", n: String(n) }, decisions: new Map([["D4", "handled elsewhere"]]) });
  const released = startableTasks(syncTaskDir(dir, CARD_RUN, { ...opts, now: AT(min + 2) }), dir);
  check("--decide on the source row releases the held task",
    () => !dec.refused && released.startable.some((t) => t.id === "dec-waiting"),
    () => ({ refused: dec.problems, verdict: released.verdict, startable: released.startable.map((t) => t.id),
      withheld: released.withheld.map((w) => `${w.task.id}:${w.cause}`) }));
  fs.rmSync(base, { recursive: true, force: true });
}

// The decision-hold rules on hand-built tasks: which rows open a subject, and which open rows wait on one.
{
  const NEEDS = { outcome: "not-built — needs-decision", outcomeKind: "not-built", outcomeCause: "needs-decision" };
  const task = (id, rows, extra = {}) => ({ id, status: "todo", dependsOn: [], rows, ...extra });
  const source = (extra = {}, rowExtra = {}) =>
    task("src", [{ label: "A", subject: "card:C1", ...NEEDS, ...rowExtra }], { status: "partial", ...extra });
  const waiting = task("wait", [{ label: "B", subject: "card:C1" }]);
  const cause = (t, tasks) => startBlocker(t, tasks)?.cause ?? null;
  check("decision hold: a task whose only open row shares the subject of another task's undecided row is held",
    () => cause(waiting, [source(), waiting]) === HOLD_DECISION, () => startBlocker(waiting, [source(), waiting]));
  check("decision hold: one open row with no subject keeps the task startable",
    () => {
      const mixed = task("wait", [{ label: "B", subject: "card:C1" }, { label: "C" }]);
      return cause(mixed, [source(), mixed]) === null;
    });
  check("decision hold: a plan-boundary row with no subject leaves a task whose other open rows all wait held",
    () => {
      const bounded = task("wait", [{ label: "B", subject: "card:C1" }, { label: "N", na: "outside this plan" }]);
      return cause(bounded, [source(), bounded]) === HOLD_DECISION;
    });
  check("decision hold: a task's own needs-decision row on a subject no other task cites never holds that task",
    () => {
      const own = task("own", [{ label: "A", subject: "card:C1", ...NEEDS }, { label: "B", subject: "card:C1" }]);
      return cause(own, [own]) === null;
    });
  check("decision hold: a source row with a decisions entry opens no subject",
    () => cause(waiting, [source({ decisions: new Map([[1, "D4"]]) }), waiting]) === null,
    () => startBlocker(waiting, [source({ decisions: new Map([[1, "D4"]]) }), waiting]));
  check("decision hold: a source row a repair round built opens no subject",
    () => cause(waiting, [source({}, { residual: "closed" }), waiting]) === null,
    () => startBlocker(waiting, [source({}, { residual: "closed" }), waiting]));
  check("decision hold: a source row whose repair round is still open keeps the hold",
    () => cause(waiting, [source({}, { residual: "open" }), waiting]) === HOLD_DECISION);

  // A row `--decide` wrote: a `wont-do` cell and a `decisions:` entry, its subject unchanged.
  const DECIDED = { outcome: "wont-do — handled elsewhere (D4)", outcomeKind: "wont-do", outcomeCause: null };
  const decidedSource = () => task("src", [{ label: "A", subject: "card:C1", ...DECIDED }],
    { status: "partial", decisions: new Map([[1, "D4"]]) });
  const ownUndecided = () => task("wait", [{ label: "B", subject: "card:C1", ...NEEDS }, { label: "C", subject: "card:C1" }]);
  check("decision hold: deciding another task's row on a shared subject keeps a task whose own row on it is undecided",
    () => {
      const wait = ownUndecided();
      const hold = startBlocker(wait, [decidedSource(), wait]);
      return hold?.cause === HOLD_DECISION && hold.rows.some((r) => r.task.id === "wait" && r.n === 1);
    },
    () => { const wait = ownUndecided(); return startBlocker(wait, [decidedSource(), wait]); });
  check("decision hold: two todo tasks on one subject stay held until each one's own row is decided",
    () => {
      const x = task("x", [{ label: "A", subject: "card:C1", ...DECIDED }, { label: "B", subject: "card:C1" }],
        { decisions: new Map([[1, "D4"]]) });
      const y = task("y", [{ label: "C", subject: "card:C1", ...NEEDS }, { label: "D", subject: "card:C1" }]);
      const yDecided = task("y", [{ label: "C", subject: "card:C1", ...DECIDED }, { label: "D", subject: "card:C1" }],
        { decisions: new Map([[1, "D4"]]) });
      return cause(x, [x, y]) === HOLD_DECISION && cause(y, [x, y]) === HOLD_DECISION
        && cause(x, [x, yDecided]) === null && cause(yDecided, [x, yDecided]) === null;
    });

  // One task, two hold causes: `startBlocker` reports the first in its order, deps → decision → overlap.
  check("decision hold: a held task with an open dependency reports `deps`",
    () => {
      const dep = task("dep", [{ label: "D" }]);
      const wait = task("wait", [{ label: "B", subject: "card:C1" }], { dependsOn: ["dep"] });
      return cause(wait, [source(), dep, wait]) === HOLD_DEPS;
    });
  check("decision hold: a held task whose artifact another dispatched task writes reports `decision`",
    () => {
      const busy = task("busy", [{ label: "D" }], { status: "in-progress", writesTo: "page:main" });
      const wait = task("wait", [{ label: "B", subject: "card:C1" }], { writesTo: "page:main" });
      const all = [source(), busy, wait];
      return startBlocker(wait, all, { busy: { startedAt: "t" } })?.cause === HOLD_DECISION
        && startBlocker(task("free", [{ label: "E" }], { writesTo: "page:main" }), all, { busy: { startedAt: "t" } })?.cause === HOLD_OVERLAP;
    });
}

// A card cited on two pages: the repair round on the source page is sequenced behind that page only, so it can
// build the source row while the other page's task is still held.
{
  const childWithHandler = { ...C1_BUNDLE, schemas: [{ pkg: "P", body: C1_BUNDLE.schemas[0].body
    .replace("]};});", '],methods:{onChildC7:function(){return this.get("x");}}};});') }] };
  const manifest = { ...manifestOf({ bulk: 2 }), childPageSchemas: { C1Page: childWithHandler },
    behaviourIndex: { onBulk0: { card: "C7", ac: ["AC-1"] }, "C1Page::onChildC7": { card: "C7", ac: ["AC-2"] } } };
  const opts = { ...optsOf(manifest), taskBudget: { run: 0, chunk: 8 } };
  const run = runMigration(manifest);
  const groups = checklistGroups(run, opts);
  const waitLabel = groups.flatMap((g) => g.rows).find((r) => r.card === "C7" && /onChildC7/.test(r.label))?.label;
  const childKey = groups.find((g) => g.rows.some((r) => r.label === waitLabel))?.pageKey;
  const split = cardSplit("x", "x-waiting", { run, groups, waiting: waitLabel });
  const base = tmp("decision-hold-cross-page");
  const dir = path.join(base, "build-tasks");
  freezeSplit(dir, JSON.stringify(split));
  const first = syncTaskDir(dir, run, opts);
  const n = (first.tasks.find((t) => t.id === "x-source")?.rows || []).findIndex((r) => r.label === cardLabel("onBulk0")) + 1;
  let min = clearDepsOf(dir, "x-source", run, opts);
  startTask(dir, "x-source", run, { ...opts, dispatchToken: "tok-x-source" }, null, AT(min));
  closeCells(dir, "x-source", (i) => (i === n ? "not-built — needs-decision" : "built"));
  editFrontMatter(dir, "x-source", "agentNonce", "tok-x-source");
  min += 1;
  const withheldAs = (set) => startableTasks(set, dir).withheld.find((w) => w.task.id === "x-waiting")?.cause ?? null;
  const heldBefore = withheldAs(syncTaskDir(dir, run, { ...opts, now: AT(min) }));
  min += 2;
  runTask(dir, "x-review", run, opts, min);
  const miss = { main: { missing: 1, unverified: 0, complete: false, openRows: [openRow(1, cardLabel("onBulk0"))] } };
  const round = syncRepairDir(dir, run, miss, opts);
  for (const t of round.written) {
    min += 2;
    runTask(dir, t.id, run, opts, min);
  }
  const after = syncTaskDir(dir, run, { ...opts, now: AT(min + 2) });
  const srcRow = after.tasks.find((t) => t.id === "x-source")?.rows[n - 1];
  const released = startableTasks(after, dir);
  check("decision hold (pipeline): a source row a repair round built releases the held task on another page",
    () => waitLabel && n > 0 && heldBefore === HOLD_DECISION && round.written.length > 0
      && srcRow?.outcomeCause === "needs-decision" && srcRow?.residual === "closed"
      && released.startable.some((t) => t.id === "x-waiting"),
    () => ({ waitLabel, childKey, n, heldBefore, repairs: round.written.map((t) => t.id), residual: srcRow?.residual,
      startable: released.startable.map((t) => t.id), withheld: released.withheld.map((w) => `${w.task.id}:${w.cause}`) }));
  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n===== an UNCHANGED row opens no new round: disputed when it closed built, stalled when it closed not-built =====");
{
  // Ten rows of one cause and two of others on one page; re-verifying hands back the same cells.
  const TEN = Array.from({ length: 10 }, (_, i) => openRow(i + 1, `Handler — \`onThing${i}\``, "missing",
    "❌ MISSING", `handler \`onThing${i}\` | not among the 4 handlers on the built page`));
  const TWO = [openRow(11, "Business rules × 2", "missing", "❌ MISSING", "0 of 2 rule identities on the built page"),
    openRow(12, "Card action — `Print`", "missing", "❌ MISSING", "no `crt.Button` named `Print` on the built page")];
  const pagesOf = (rows) => ({ "child:G1": { missing: rows.length, unverified: 0, complete: false, openRows: rows } });
  const SAME = pagesOf([...TEN, ...TWO]);
  const isHandler = (h) => h.row.deliverable.startsWith("Handler —");
  // Round 1 written from the verify run, dispatched, and closed with `mark` on every row, through real files.
  const closedRound1 = (name, mark, pages = SAME) => {
    const d = tmp(name);
    syncTaskDir(d, RUN, OPTS);
    const first = syncRepairDir(d, RUN, pages, OPTS);
    // In queue order: the rounds share the page's write chain, and clearing one's dependencies must not close
    // another round with a mark this fixture did not choose.
    const queued = syncTaskDir(d, RUN, OPTS).tasks.filter((t) => t.kind === "repair").map((t) => t.id);
    for (const id of queued) { repairMin = clearDepsOf(d, id, RUN, OPTS, nextMin()); runRepair(d, id, mark); }
    return { d, first };
  };
  const rowsOf = (held) => (held || []).map((h) => h.row.deliverable).sort();
  {
    const { d, first } = closedRound1("unchanged-built", "built");
    const again = syncRepairDir(d, RUN, SAME, OPTS);
    const r2 = repairFiles(d).filter((f) => f.startsWith("task-repair-round2-"));
    check("repair: rows a round closed `built` whose recorded and evidence cells come back identical open NO round 2 — they are reported DISPUTED and not dispatched",
      () => first.written.length >= 2 && again.written.length === 0 && r2.length === 0
        && again.disputed.filter(isHandler).length === 10 && again.stalled.length === 0,
      () => ({ first: first.written.map((t) => t.file), again: again.written.map((t) => t.file), r2,
        disputed: rowsOf(again.disputed), stalled: rowsOf(again.stalled) }));
    check("repair: unchanged rows of every cause on the page are held, not only the largest one",
      () => again.disputed.filter((h) => !isHandler(h)).length === 2 && !again.written.some((t) => t.repairRound === 2),
      () => rowsOf(again.disputed));
    check("repair: a held row spends no attempt, leaves nothing pending, and names the round that last closed it",
      () => again.parked.length === 0 && again.pending.length === 0
        && again.disputed.every((h) => h.task.file.startsWith("task-repair-round1-")),
      () => ({ parked: again.parked, pending: again.pending, files: (again.disputed || []).map((h) => h.task.file) }));
    const lines = repairRoundLines(again, d, "verify");
    check("repair: the round report names the disputed rows on their OWN line and never says the run left no row open",
      () => lines.some((l) => /DISPUTED check — 12 row\(s\)/.test(l) && l.includes("Handler — `onThing0`"))
        && !lines.some((l) => /left no row open|STALLED/.test(l)),
      () => lines);
    const third = syncRepairDir(d, RUN, SAME, OPTS);
    check("repair: re-verifying the same page again still opens nothing and names the same rows",
      () => third.written.length === 0 && third.disputed.length === 12,
      () => ({ written: third.written.length, disputed: (third.disputed || []).length }));
    fs.rmSync(d, { recursive: true, force: true });
  }
  {
    const { d } = closedRound1("unchanged-one-changed", "built");
    const moved = pagesOf([...TEN.map((r, i) => (i === 3 ? { ...r, evidence: "handler `onThing3` | found under another name" } : r)), ...TWO]);
    const again = syncRepairDir(d, RUN, moved, OPTS);
    check("repair: a row whose evidence CHANGED opens round 2 with that row only; the unchanged rows are disputed",
      () => again.written.length === 1 && again.written[0].repairRound === 2
        && again.written[0].rows.length === 1 && again.written[0].rows[0].label === "Handler — `onThing3`"
        && again.disputed.length === 11,
      () => ({ written: again.written.map((t) => ({ round: t.repairRound, rows: t.rows.map((r) => r.label) })), disputed: (again.disputed || []).length }));
    fs.rmSync(d, { recursive: true, force: true });
  }
  {
    // ONE cause: a round closed `not-built` stays `partial`, and a later round in the same write chain cannot be
    // dispatched behind it.
    const { d } = closedRound1("unchanged-not-built", NOT_BUILT_BLOCKED, pagesOf(TEN));
    const again = syncRepairDir(d, RUN, pagesOf(TEN), OPTS);
    check("repair: rows a round closed `not-built` that come back on identical cells are STALLED and not dispatched — the verifier's row is compared, not the residual row that points at the newest file",
      () => again.written.length === 0 && again.stalled.length === 10 && again.disputed.length === 0,
      () => ({ written: again.written.map((t) => `${t.cause} r${t.repairRound}`), stalled: (again.stalled || []).length, disputed: (again.disputed || []).length }));
    check("repair: verifier rows held as STALLED read unrouted too — the not-built gate keeps failing on them",
      () => notBuiltOpenItems(again.set.tasks).filter((it) => !it.residual).length === 10,
      () => notBuiltOpenItems(again.set.tasks).map((it) => [it.row.label, it.residual]));
    const lines = repairRoundLines(again, d, "verify");
    check("repair: the round report names the stalled rows on their OWN line",
      () => lines.some((l) => /STALLED — 10 row\(s\)/.test(l)) && !lines.some((l) => /DISPUTED|left no row open/.test(l)),
      () => lines);
    fs.rmSync(d, { recursive: true, force: true });
  }
  {
    const { d, first } = closedRound1("unchanged-no-table", "built");
    // The round's body lost its table: the status word is the only record, so nothing says the rows are unchanged.
    for (const f of repairFiles(d)) {
      const fp = path.join(d, f);
      const text = fs.readFileSync(fp, "utf8").split("\n").filter((l) => !l.startsWith("|")).join("\n");
      fs.writeFileSync(fp, text.replace(/^status: .*$/m, "status: done"));
    }
    const again = syncRepairDir(d, RUN, SAME, OPTS);
    check("repair: a prior round whose file carries NO table opens round 2 — an unreadable round is not evidence of an unchanged row",
      () => again.written.length === first.written.length && again.written.every((t) => t.repairRound === 2)
        && again.disputed.length === 0 && again.stalled.length === 0,
      () => ({ written: again.written.map((t) => `${t.cause} r${t.repairRound}`), disputed: (again.disputed || []).length }));
    fs.rmSync(d, { recursive: true, force: true });
  }
  {
    const { d } = partialFolder("residual-unchanged");
    const first = syncRepairDir(d, RUN, {}, OPTS);
    runRepairs(d, NOT_BUILT_BLOCKED);
    const r1 = first.written[0];
    const r1Evidence = parseTaskFile(fs.readFileSync(path.join(d, r1.file), "utf8")).table[0].evidence;
    const again = syncRepairDir(d, RUN, {}, OPTS);
    check("repair (--route): a round closed `not-built` whose record comes back the same opens no new round — the row is STALLED, not dispatched, and spends no attempt",
      () => first.written.length === 1 && again.written.length === 0 && again.pending.length === 0 && again.parked.length === 0
        && again.stalled.length === 1 && again.disputed.length === 0
        && !repairFiles(d).some((f) => f.startsWith("task-repair-round2-")),
      () => ({ written: again.written.map((t) => `${t.cause} r${t.repairRound}`), stalled: (again.stalled || []).length }));
    check("repair (--route): the pointer to the file that recorded the row is not a change — the next round's evidence would name the round-1 file, round 1's names the source task, and the row still reads unchanged",
      () => r1Evidence.startsWith("recorded on ") && !r1Evidence.includes(r1.file)
        && again.stalled[0]?.row.evidence.includes(r1.file) && again.stalled[0]?.row.evidence !== r1Evidence,
      () => ({ r1Evidence, now: again.stalled?.[0]?.row.evidence }));
    check("repair: a STALLED row is not scheduled work — it reads unrouted, so the not-built gate keeps failing on it",
      () => notBuiltOpenItems(again.set.tasks).filter((it) => !it.residual).length === 1,
      () => notBuiltOpenItems(again.set.tasks).map((it) => [it.row.label, it.residual]));
    const lines = repairRoundLines(again, d, "route");
    check("repair (--route): the routed round's report names the stalled row on its own line",
      () => lines.some((l) => /STALLED — 1 row\(s\)/.test(l)) && !lines.some((l) => /nothing there is waiting/.test(l)), () => lines);
    fs.rmSync(d, { recursive: true, force: true });
  }
  {
    // A residual row a round closed `not-built`, then another task on the same page dispatched and closed.
    const pageMoved = (name, otherAt) => {
      const { d } = partialFolder(name, [1], ["main", "Page build"]);
      syncRepairDir(d, RUN, {}, OPTS);
      runRepairs(d, NOT_BUILT_BLOCKED);
      const held = syncRepairDir(d, RUN, {}, OPTS);
      const other = taskAt(held.set, ...otherAt);
      clearDepsOf(d, other.id, RUN, OPTS, nextMin());
      runTask(d, other.id, RUN, OPTS, nextMin());
      return { d, held, other, again: syncRepairDir(d, RUN, {}, OPTS) };
    };
    const { d, held, other, again } = pageMoved("residual-page-moved", ["main", "Quality gates"]);
    check("repair: a STALLED row opens the next round once another task on its page was dispatched and closed after the round that last closed it",
      () => held.stalled.length === 1 && !!other && again.stalled.length === 0
        && again.written.length === 1 && again.written[0].repairRound === 2,
      () => ({ other: other?.id, held: held.stalled.length, written: again.written.map((t) => `${t.cause} r${t.repairRound}`), stalled: (again.stalled || []).length }));
    fs.rmSync(d, { recursive: true, force: true });
    // Round 1 splits the page's rows by cause; the round for one cause closes `not-built`, another closes after it.
    const siblings = (name, laterCause) => {
      const f = partialFolder(name, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], ["main", "Page build"]).d;
      const round1 = syncRepairDir(f, RUN, {}, OPTS).written;
      const first = round1.find((t) => t.cause === "not-built:other");
      const rest = round1.filter((t) => t !== first);
      const later = rest.filter((t) => t.cause === laterCause);
      for (const t of round1) clearDepsOf(f, t.id, RUN, OPTS, nextMin());
      for (const t of rest.filter((x) => !later.includes(x))) runRepair(f, t.id, "built");
      runRepair(f, first.id, NOT_BUILT_BLOCKED);
      for (const t of later) runRepair(f, t.id, "built");
      return { f, again: syncRepairDir(f, RUN, {}, OPTS) };
    };
    const sib = siblings("residual-sibling-later", "not-built:fields");
    const sibNone = siblings("residual-sibling-none", null);
    check("repair: a repair task of the SAME round closing after the one that left a row not-built also reopens that row; with nothing closed after it the row stays STALLED",
      () => sib.again.stalled.length === 0 && sib.again.written.some((t) => t.cause === "not-built:other" && t.repairRound === 2)
        && sibNone.again.stalled.length > 0 && !sibNone.again.written.some((t) => t.cause === "not-built:other"),
      () => ({ later: sib.again.written.map((t) => `${t.cause} r${t.repairRound}`), none: sibNone.again.written.map((t) => `${t.cause} r${t.repairRound}`), stalled: [sib.again.stalled.length, sibNone.again.stalled.length] }));
    fs.rmSync(sib.f, { recursive: true, force: true });
    fs.rmSync(sibNone.f, { recursive: true, force: true });
    const elsewhere = pageMoved("residual-page-elsewhere", ["list", "Page build"]);
    check("repair (guard): a task closed on ANOTHER page after the round does not reopen a STALLED row",
      () => elsewhere.held.stalled.length === 1 && elsewhere.again.stalled.length === 1 && elsewhere.again.written.length === 0,
      () => ({ written: elsewhere.again.written.map((t) => `${t.cause} r${t.repairRound}`), stalled: (elsewhere.again.stalled || []).length }));
    fs.rmSync(elsewhere.d, { recursive: true, force: true });
  }
  {
    const { d } = partialFolder("residual-changed");
    syncRepairDir(d, RUN, {}, OPTS);
    runRepairs(d, NOT_BUILT_BLOCKED_ALT);
    const again = syncRepairDir(d, RUN, {}, OPTS);
    check("repair (--route): a residual row whose recorded text changed opens the next round",
      () => again.written.length === 1 && again.written[0].repairRound === 2 && again.stalled.length === 0,
      () => ({ written: again.written.map((t) => `${t.cause} r${t.repairRound}`), stalled: (again.stalled || []).length }));
    fs.rmSync(d, { recursive: true, force: true });
  }
  {
    // An undispatched closure is not credited anywhere else, so it cannot hold a row back here either.
    const d = tmp("unchanged-undispatched");
    syncTaskDir(d, RUN, OPTS);
    const first = syncRepairDir(d, RUN, SAME, OPTS);
    for (const id of repairIds(d)) closeCells(d, id, "built");
    const again = syncRepairDir(d, RUN, SAME, OPTS);
    check("repair: a round closed `built` with no dispatch record holds nothing back — its rows open round 2",
      () => again.disputed.length === 0 && again.written.length === first.written.length,
      () => ({ written: again.written.length, disputed: (again.disputed || []).length }));
    fs.rmSync(d, { recursive: true, force: true });
  }
  {
    // Verifier rows a round closed with `mark`, re-verified on identical cells after another task on the same page
    // closed; `close` is how that task is closed.
    const ROWS = TEN.slice(0, 2);
    const MAIN = { main: { missing: ROWS.length, unverified: 0, complete: false, openRows: ROWS } };
    const verifierPageMoved = (name, mark, close) => {
      const { d } = closedRound1(name, mark, MAIN);
      const held = syncRepairDir(d, RUN, MAIN, OPTS);
      const other = taskAt(held.set, "main", "Quality gates");
      const before = other?.status;
      clearDepsOf(d, other.id, RUN, OPTS, nextMin());
      close(d, other.id);
      return { d, held, before, again: syncRepairDir(d, RUN, MAIN, OPTS) };
    };
    const dispatched = (d, id) => runTask(d, id, RUN, OPTS, nextMin());
    const stalledV = verifierPageMoved("verifier-page-moved", NOT_BUILT_BLOCKED, dispatched);
    check("repair: a STALLED verifier row opens the next round once another task on its page was dispatched and closed after the round that last closed it, though its own cells are unchanged",
      () => stalledV.before === "todo" && stalledV.held.stalled.length === ROWS.length
        && stalledV.again.stalled.length === 0 && stalledV.again.written.some((t) => t.repairRound === 2),
      () => ({ before: stalledV.before, held: stalledV.held.stalled.length, stalled: stalledV.again.stalled.length,
        written: stalledV.again.written.map((t) => `${t.cause} r${t.repairRound}`) }));
    fs.rmSync(stalledV.d, { recursive: true, force: true });
    const disputedV = verifierPageMoved("verifier-page-moved-disputed", "built", dispatched);
    check("repair (guard): a DISPUTED verifier row stays disputed after another task on its page closes — the check is in question, not the page",
      () => disputedV.held.disputed.length === ROWS.length && disputedV.again.disputed.length === ROWS.length
        && disputedV.again.written.length === 0,
      () => ({ held: disputedV.held.disputed.length, disputed: disputedV.again.disputed.length,
        written: disputedV.again.written.map((t) => `${t.cause} r${t.repairRound}`) }));
    fs.rmSync(disputedV.d, { recursive: true, force: true });
    const undispatchedV = verifierPageMoved("verifier-page-undispatched", NOT_BUILT_BLOCKED, (d, id) => closeCells(d, id, "built"));
    check("repair (guard): a task on the page closed with no dispatch record does not reopen a STALLED row",
      () => undispatchedV.held.stalled.length === ROWS.length && undispatchedV.again.stalled.length === ROWS.length
        && undispatchedV.again.written.length === 0,
      () => ({ stalled: undispatchedV.again.stalled.length, written: undispatchedV.again.written.map((t) => `${t.cause} r${t.repairRound}`) }));
    fs.rmSync(undispatchedV.d, { recursive: true, force: true });
  }
}

/* ================================================================================================
   A HANDLER IS NEVER DISPATCHED BEFORE THE ROW THAT DECLARES THE ATTRIBUTE IT WRITES.
   A form page cut into several tasks must put its `[attribute-virtual]` declarations in a task at or before
   every task holding a `Handler —` row: a handler that writes an undeclared attribute is inert, so a handler
   task dispatched first can only record its rows blocked. The fixture goes through the real engine — two
   handlers, the virtual attributes they set, an attribute dependency that triggers one of them — on the form
   page AND on the list page, with a chunk budget small enough that those rows land in different tasks.
   ================================================================================================ */
console.log("\n===== build order: virtual attributes are declared before the handlers that write them =====");
{
  const attrBody = 'define("MPage",[],function(){return{entitySchemaName:"M",'
    + 'attributes:{"LegalEntity":{dataValueType:Terrasoft.DataValueType.LOOKUP,type:Terrasoft.ViewModelColumnType.VIRTUAL_COLUMN},'
    + '"IsSignVisible":{dataValueType:Terrasoft.DataValueType.BOOLEAN,value:false},'
    + '"Amount":{dependencies:[{columns:["Price"],methodName:"setLegalEntity"}]}},'
    + 'diff:[{operation:"insert",name:"MainF",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"MainF"}}],'
    + 'methods:{setLegalEntity:function(){this.set("LegalEntity",null);},setSignAttrs:function(){this.set("IsSignVisible",true);}}};});';
  const attrSection = 'define("MSection",[],function(){return{entitySchemaName:"M",'
    + 'attributes:{"IsListFlag":{dataValueType:Terrasoft.DataValueType.BOOLEAN,value:false}},'
    + 'methods:{setListFlag:function(){this.set("IsListFlag",true);},refreshFlag:function(){this.set("IsListFlag",false);}}};});';
  const attrManifest = {
    entity: "M", seed: SEED, schemas: [{ pkg: "P", body: attrBody }], addRecordMiniPage: false,
    section: { schemas: [{ pkg: "P", body: attrSection }],
      listColumns: { success: true, sectionSchema: "MSection", entity: "M", source: "schema-default", columns: [{ name: "Name" }] } },
    planMeta: PLAN_META,
    signals: { dcm: RESOLVED, processes: RESOLVED, printables: RESOLVED, deduplication: RESOLVED },
  };
  const attrRun = runMigration(attrManifest);
  // `chunk: 6` holds about one handler per task, so the page is cut between its handlers and its attributes.
  // `run: 0` keeps the per-artifact cut, since a collapsed run has only one build task.
  const attrOpts = { ...checklistOpts(attrManifest), taskBudget: { run: 0, chunk: 6 } };
  const attrSet = buildTaskSet(attrRun, attrOpts);
  // The page's rows in DISPATCH order: tasks by `order`, rows in the order the task file lists them.
  const rowsInOrder = (set, pageKey) => [...set.tasks].sort((a, b) => a.order - b.order)
    .flatMap((t) => t.rows.filter((r) => (r.pageKey || t.pageKey) === pageKey).map((r) => ({ ...r, order: t.order })));
  const firstIndex = (rows, pred) => rows.findIndex((r) => pred(r));
  const lastIndex = (rows, pred) => rows.map((r) => pred(r)).lastIndexOf(true);
  const isVmattr = (r) => r.vk === "vmattr";
  const isHandler = (r) => r.vk === "handler";
  const isDependency = (r) => r.label.startsWith("[attribute-dependency]");
  const summary = (set, pageKey) => rowsInOrder(set, pageKey).map((r) => `${r.order}:${r.vk || "-"}:${r.label.slice(0, 40)}`);

  check("build order fixture (anti-vacuity): the form page carries virtual-attribute rows AND handler rows, cut across MORE THAN ONE task — the order between tasks is what dispatch follows, and a fixture that folds everything into one task cannot show it",
    () => {
      const rows = rowsInOrder(attrSet, "main");
      const tasksWith = (pred) => new Set(rows.filter((r) => pred(r)).map((r) => r.order));
      const all = new Set([...tasksWith(isVmattr), ...tasksWith(isHandler)]);
      return rows.filter(isVmattr).length >= 2 && rows.filter(isHandler).length >= 2 && all.size >= 2;
    }, () => summary(attrSet, "main"));
  check("build order (form page): every `[attribute-virtual]` row is dispatched before every `Handler —` row — the declaring task is ordered at or before the handler's, so a handler agent never finds its target attribute missing",
    () => {
      const rows = rowsInOrder(attrSet, "main");
      return lastIndex(rows, isVmattr) < firstIndex(rows, isHandler);
    }, () => summary(attrSet, "main"));
  check("build order (list page): the same holds for the list page's own logic — `List — Other declared logic worklist`'s virtual attributes precede `List — Custom methods`",
    () => {
      const rows = rowsInOrder(attrSet, LIST_PAGE_KEY);
      return rows.some(isVmattr) && rows.some(isHandler) && lastIndex(rows, isVmattr) < firstIndex(rows, isHandler);
    }, () => summary(attrSet, LIST_PAGE_KEY));
  check("build order: an `[attribute-dependency]` row follows the handlers — it wires an attribute to the method it triggers, so it needs that method ported first, and only the virtual attributes move ahead of the handlers",
    () => {
      const rows = rowsInOrder(attrSet, "main");
      return rows.some(isDependency) && firstIndex(rows, isDependency) > lastIndex(rows, isHandler);
    }, () => summary(attrSet, "main"));
  check("build order: every `dependsOn` id names a task EARLIER in the queue — ordering is enough to sequence one page's chunks, and a forward edge is a deadlock the orchestrator cannot walk out of",
    () => {
      const orderById = new Map(attrSet.tasks.map((t) => [t.id, t.order]));
      return attrSet.tasks.every((t) => t.dependsOn.every((d) => orderById.get(d) < t.order));
    }, () => attrSet.tasks.map((t) => `${t.order}<-${t.dependsOn.map((d) => attrSet.tasks.find((x) => x.id === d)?.order).join(",")}`));
  check("build order: a collapsed run (default budget, one build task) lists the virtual attributes before the handlers too — its single task walks the same phase order, so a lone builder reading top-down reaches the declaration first",
    () => {
      const collapsed = buildTaskSet(attrRun, checklistOpts(attrManifest));
      const whole = collapsed.tasks.find((t) => t.artifact === ARTIFACT_WHOLE);
      const rows = (whole?.rows || []).filter((r) => r.pageKey === "main");
      return !!whole && rows.some(isVmattr) && lastIndex(rows, isVmattr) < firstIndex(rows, isHandler);
    }, () => buildTaskSet(attrRun, checklistOpts(attrManifest)).tasks.map((t) => t.artifact));

  // A phase keyed by a title designspec does not emit is a phase that silently does not apply. The emitted titles
  // are read off designspec's SOURCE rather than off one fixture's output, because a group no fixture happens to
  // produce would otherwise make a mismatched key look fine.
  const designspecSrc = fs.readFileSync(path.join(ENGINE_DIR, "designspec.mjs"), "utf8");
  const emittedTitles = new Set([...designspecSrc.matchAll(/(?:\bG\(|\bpageGroup\([A-Za-z_.]+,\s*)"([^"]+)"/g)].map((m) => m[1]));
  const phaseKeys = [...(TASKS_MODULE.GROUP_PHASE?.keys() || []), ...(TASKS_MODULE.VIRTUAL_ATTRIBUTE_PHASE?.keys() || [])];
  check("build phases (anti-vacuity): the source scan finds every group title the fixtures actually emit — so a title it misses cannot pass the guard below by omission",
    () => {
      const seen = [...GROUPS, ...checklistGroups(attrRun, attrOpts)].map((g) => g.baseTitle);
      return seen.length > 0 && seen.every((t) => emittedTitles.has(t)) && emittedTitles.has("Form — Custom methods")
        && emittedTitles.has("⚠ Other declared logic worklist");
    }, () => ({ missing: [...GROUPS, ...checklistGroups(attrRun, attrOpts)].map((g) => g.baseTitle).filter((t) => !emittedTitles.has(t)) }));
  check("build phases: every title the phase tables are keyed by is a group title designspec emits — a key nothing emits leaves its group in the default phase, ordered only by emission, without a word",
    () => phaseKeys.length > 0 && phaseKeys.every((k) => emittedTitles.has(k)),
    () => ({ exported: phaseKeys.length, unmatched: phaseKeys.filter((k) => !emittedTitles.has(k)) }));
  {
    // A handler row its task recorded blocked, routed, and closed blocked again by its repair round, then the rest
    // of the page dispatched: its rows and the rows of the page's other tasks, in queue order. A repair round writes
    // the page, so it follows every build task of that page; those are dispatched before it, and the page's
    // remaining tasks (its review) after.
    const d = tmp("vmattr-stalled-handler");
    const ordered = () => [...syncTaskDir(d, attrRun, attrOpts).tasks].sort((x, y) => x.order - y.order);
    const handlerTask = ordered().findLast((t) => t.pageKey === "main" && t.rows.some((r) => r.vk === "handler"));
    const handlerRows = handlerTask.rows.map((r, i) => (r.vk === "handler" ? i + 1 : 0)).filter(Boolean);
    // Dispatched, every row closed with `mark` (a value or a function of the row number), signed and closed.
    const dispatch = (t, mark) => {
      const tok = `tok-${t.id}`;
      startTask(d, t.id, attrRun, { ...attrOpts, dispatchToken: tok }, null, AT(nextMin()));
      const f = taskFilePath(d, t.id);
      let text = fs.readFileSync(f, "utf8");
      for (let i = 1; i <= rowCount(text); i++) text = setOutcome(text, i, typeof mark === "function" ? mark(i) : mark);
      fs.writeFileSync(f, text.replace(/^agentNonce:.*$/m, `agentNonce: ${tok}`));
      syncTaskDir(d, attrRun, { ...attrOpts, now: AT(nextMin()) });
    };
    const sent = new Set();
    for (const t of ordered().filter((x) => x.order <= handlerTask.order || (x.kind !== "repair" && x.writesTo === handlerTask.writesTo))) {
      dispatch(t, t.id === handlerTask.id ? (n) => (handlerRows.includes(n) ? NOT_BUILT_BLOCKED : "built") : "built");
      sent.add(t.id);
    }
    const round1 = syncRepairDir(d, attrRun, {}, attrOpts).written;
    for (const t of round1) dispatch(t, NOT_BUILT_BLOCKED);
    const held = syncRepairDir(d, attrRun, {}, attrOpts);
    for (const t of ordered().filter((x) => x.kind !== "repair" && !sent.has(x.id) && x.pageKey === "main")) dispatch(t, "built");
    const again = syncRepairDir(d, attrRun, {}, attrOpts);
    const labels = (xs) => xs.map((h) => h.row.deliverable).sort();
    const handlerLabels = handlerRows.map((n) => handlerTask.rows[n - 1].label).sort();
    const round2 = again.written.flatMap((t) => t.rows.map((r) => r.label)).sort();
    check("build order + repair: a handler row closed blocked by its round is STALLED once, and the page's later tasks closing after that round reopen it in exactly one round-2 row",
      () => handlerLabels.length > 0 && round1.length === 1
        && JSON.stringify(labels(held.stalled)) === JSON.stringify(handlerLabels)
        && again.stalled.length === 0 && JSON.stringify(round2) === JSON.stringify(handlerLabels)
        && again.written.every((t) => t.repairRound === 2),
      () => ({ handlerLabels, round1: round1.map((t) => t.file), held: labels(held.stalled), stalled: labels(again.stalled), round2 }));
    fs.rmSync(d, { recursive: true, force: true });

    // The repair round of that handler row is routed while a LATER build task of the same page is still open. The
    // round writes the page too, so it is not startable until that build task is done, and is startable after.
    const d2 = tmp("vmattr-stalled-handler-order");
    const ordered2 = () => [...syncTaskDir(d2, attrRun, attrOpts).tasks].sort((x, y) => x.order - y.order);
    const dispatch2 = (t, mark) => {
      const tok = `tok-${t.id}`;
      startTask(d2, t.id, attrRun, { ...attrOpts, dispatchToken: tok }, null, AT(nextMin()));
      const f = taskFilePath(d2, t.id);
      let text = fs.readFileSync(f, "utf8");
      for (let i = 1; i <= rowCount(text); i++) text = setOutcome(text, i, typeof mark === "function" ? mark(i) : mark);
      fs.writeFileSync(f, text.replace(/^agentNonce:.*$/m, `agentNonce: ${tok}`));
      syncTaskDir(d2, attrRun, { ...attrOpts, now: AT(nextMin()) });
    };
    const handler2 = ordered2().find((t) => t.id === handlerTask.id);
    const handlerMark = (n) => (handlerRows.includes(n) ? NOT_BUILT_BLOCKED : "built");
    for (const t of ordered2().filter((x) => x.order <= handler2.order)) dispatch2(t, t.id === handler2.id ? handlerMark : "built");
    const laterBuilds = ordered2().filter((x) => x.kind !== "repair" && x.writesTo === handler2.writesTo && x.order > handler2.order);
    const round = syncRepairDir(d2, attrRun, {}, attrOpts).written;
    const startableIds = () => startableTasks(syncTaskDir(d2, attrRun, attrOpts), d2).startable.map((t) => t.id);
    const before = startableIds();
    for (const t of laterBuilds) dispatch2(t, "built");
    const after = startableIds();
    check("build order + repair: the handler's repair round is NOT startable while a later build task of its page is open, and IS startable once that task is done",
      () => laterBuilds.length > 0 && round.length === 1 && !before.includes(round[0].id) && after.includes(round[0].id),
      () => ({ laterBuilds: laterBuilds.map((t) => t.id), round: round.map((t) => t.id), before, after }));
    fs.rmSync(d2, { recursive: true, force: true });
  }
}

/* ================================================================================================
   A SPLIT MAY NOT PUT A VIRTUAL ATTRIBUTE AFTER A HANDLER THAT WRITES IT.
   A split file decides the seams itself, so the engine's own phase order does not reach it. A handler row
   records the attributes its method sets (`writesAttrs`), and `resolveSplit` refuses a split that places a
   page's `[attribute-virtual] X` row in a LATER item than a handler row on that page writing X. The rule is
   matched on recorded writes, never on "every handler of the page": an earlier item holding a handler that
   writes no virtual attribute is a correct split and resolves.
   ================================================================================================ */
console.log("\n===== split: a virtual attribute is never placed after a handler that writes it =====");
{
  const WRITE_GROUPS = [
    { pageKey: "main", baseTitle: "Form — Custom methods", rows: [
      { label: "Handler — `setLegalEntity`", vk: { type: "handler", method: "setLegalEntity" }, writesAttrs: ["LegalEntity"] },
      { label: "Handler — `getEmailFilter`", vk: { type: "handler", method: "getEmailFilter" } },
    ] },
    { pageKey: "main", baseTitle: "⚠ Other declared logic worklist", rows: [
      { label: "[attribute-virtual] LegalEntity", vk: { type: "vmattr", name: "LegalEntity" } },
    ] },
    // A second page writing an attribute of the SAME name: the rule is scoped to one page's view model.
    { pageKey: "list", baseTitle: "List — Custom methods", rows: [
      { label: "Handler — `setListEntity`", vk: { type: "handler", method: "setListEntity" }, writesAttrs: ["LegalEntity"] },
    ] },
  ];
  const writeSplit = (items) => resolveSplit({ items }, WRITE_GROUPS, new Map());
  const item = (id, pageKey, rows) => ({ id, title: id, pageKey, writesTo: pageKey, rows });
  const WRITER = "Handler — `setLegalEntity`";
  const OTHER = "Handler — `getEmailFilter`";
  const ATTR = "[attribute-virtual] LegalEntity";
  const LIST_WRITER = item("list-logic", "list", ["Handler — `setListEntity`"]);
  const refused = [item("handlers", "main", [WRITER, OTHER]), item("attrs", "main", [ATTR]), LIST_WRITER];
  check("split: an `[attribute-virtual]` row in a LATER item than a handler that writes it is REFUSED, and the message names the attribute, the handler and both items",
    () => {
      const r = writeSplit(refused);
      return r.errors.length === 1 && r.errors[0].includes("LegalEntity") && r.errors[0].includes("setLegalEntity")
        && r.errors[0].includes("`handlers`") && r.errors[0].includes("`attrs`") && /Move the attribute row/.test(r.errors[0]);
    }, () => writeSplit(refused).errors);
  const sameItem = [item("together", "main", [WRITER, OTHER, ATTR]), LIST_WRITER];
  check("split: the attribute and the handler writing it in ONE item resolve — the sub-agent declares and writes it in the same task",
    () => writeSplit(sameItem).errors.length === 0, () => writeSplit(sameItem).errors);
  const attrFirst = [item("attrs", "main", [ATTR]), item("handlers", "main", [WRITER, OTHER]), LIST_WRITER];
  check("split: the attribute in an EARLIER item than the handler writing it resolves",
    () => writeSplit(attrFirst).errors.length === 0, () => writeSplit(attrFirst).errors);
  const unrelatedFirst = [item("main-layout", "main", [OTHER]), item("main-logic", "main", [ATTR, WRITER]), LIST_WRITER];
  check("split: an earlier item holding a handler that writes NO virtual attribute resolves — the rule follows recorded writes, not every handler of the page",
    () => writeSplit(unrelatedFirst).errors.length === 0, () => writeSplit(unrelatedFirst).errors);
  const otherPageFirst = [LIST_WRITER, item("attrs", "main", [ATTR]), item("handlers", "main", [WRITER, OTHER])];
  check("split: a handler on ANOTHER page writing an attribute of the same name does not refuse — each page declares its own view-model attributes",
    () => writeSplit(otherPageFirst).errors.length === 0, () => writeSplit(otherPageFirst).errors);

  // TWO writers of one attribute. The attribute has to precede the EARLIEST of them: a later writer sitting after
  // the attribute is fine, an earlier one is not, whatever else writes it further down.
  const SECOND_WRITER = "Handler — `setLegalEntityAgain`";
  const TWO_WRITER_GROUPS = WRITE_GROUPS.map((g) => (g.pageKey === "main" && g.baseTitle === "Form — Custom methods"
    ? { ...g, rows: [...g.rows, { label: SECOND_WRITER, vk: { type: "handler", method: "setLegalEntityAgain" }, writesAttrs: ["LegalEntity"] }] }
    : g));
  const twoWriterSplit = (items) => resolveSplit({ items }, TWO_WRITER_GROUPS, new Map());
  const writerBetween = [item("writer-a", "main", [WRITER, OTHER]), item("attrs", "main", [ATTR]),
    item("writer-b", "main", [SECOND_WRITER]), LIST_WRITER];
  check("split: with two writers of one attribute, an attribute placed after the FIRST writer is refused once, naming that writer and its item — a later writer does not hide it",
    () => {
      const r = twoWriterSplit(writerBetween);
      return r.errors.length === 1 && r.errors[0].includes("`setLegalEntity`") && r.errors[0].includes("`writer-a`")
        && !r.errors[0].includes("setLegalEntityAgain") && !r.errors[0].includes("`writer-b`");
    }, () => twoWriterSplit(writerBetween).errors);
  const attrWithFirstWriter = [item("writer-a", "main", [WRITER, OTHER, ATTR]), item("writer-b", "main", [SECOND_WRITER]), LIST_WRITER];
  check("split: with two writers of one attribute, the attribute in the FIRST writer's item resolves even though a second writer comes later",
    () => twoWriterSplit(attrWithFirstWriter).errors.length === 0, () => twoWriterSplit(attrWithFirstWriter).errors);

  // The same rule through the real engine: the handler row gets its write targets from the method's own body.
  const wBody = 'define("MPage",[],function(){return{entitySchemaName:"M",'
    + 'attributes:{"LegalEntity":{dataValueType:Terrasoft.DataValueType.LOOKUP,type:Terrasoft.ViewModelColumnType.VIRTUAL_COLUMN},'
    + '"IsSignVisible":{dataValueType:Terrasoft.DataValueType.BOOLEAN,value:false}},'
    + 'diff:[{operation:"insert",name:"MainF",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"MainF"}}],'
    + 'methods:{setLegalEntity:function(){this.set("LegalEntity",null);},getEmailFilter:function(){return this.get("Id");}}};});';
  const wManifest = {
    entity: "M", seed: SEED, schemas: [{ pkg: "P", body: wBody }], addRecordMiniPage: false,
    section: { schemas: [], listColumns: { success: true, sectionSchema: "MSection", entity: "M", source: "schema-default", columns: [{ name: "Name" }] } },
    planMeta: PLAN_META,
    signals: { dcm: RESOLVED, processes: RESOLVED, printables: RESOLVED, deduplication: RESOLVED },
  };
  const wRun = runMigration(wManifest);
  const wOpts = checklistOpts(wManifest);
  const wRows = checklistGroups(wRun, wOpts).flatMap((g) => g.rows);
  const rowNamed = (label) => wRows.find((r) => r.label === label);
  check("handler rows: a handler row carries the attributes its method sets, and a handler setting none carries no write list",
    () => JSON.stringify(rowNamed(WRITER)?.writesAttrs) === JSON.stringify(["LegalEntity"])
      && rowNamed(OTHER) && rowNamed(OTHER).writesAttrs === undefined && rowNamed(ATTR)?.vk?.type === "vmattr",
    () => ({ writer: rowNamed(WRITER), other: rowNamed(OTHER), attr: rowNamed(ATTR) }));
  check("handler rows: the write list sits BESIDE the verifier payload, not inside it — the handler `vk` is exactly what the row digest reads, so every recorded digest stays valid",
    () => {
      const w = rowNamed(WRITER);
      return !!w && !("writesAttrs" in w.vk)
        && TASKS_MODULE.rowsDigest([w]) === TASKS_MODULE.rowsDigest([{ ...w, writesAttrs: undefined }]);
    }, () => rowNamed(WRITER));
  // Digests of this plan's handler tasks under a per-artifact cut, pinned as literals. A handler row's write list
  // never reaches its digest, so a folder recorded against these must not read as "deliverables changed".
  // `3ea0cd8a` also carries the page's `Page code` row, which no digest reads.
  const PINNED_HANDLER_DIGESTS = { "77da7908": "ef8fd090", "3ea0cd8a": "ce526a7f" };
  const chunked = buildTaskSet(wRun, { ...wOpts, taskBudget: { run: 0, chunk: 6 } });
  check("row digest: the handler tasks of an existing plan keep their recorded digest",
    () => Object.entries(PINNED_HANDLER_DIGESTS).every(([id, digest]) => chunked.tasks.find((t) => t.id === id)?.rowsDigest === digest),
    () => chunked.tasks.filter((t) => t.rows.some((r) => r.vk === "handler")).map((t) => `${t.id}:${t.rowsDigest}`));

  // A split of the real plan: every row placed, the review last, the list page in its own item. Each page's last
  // writer takes the filed gate row — the first row of its `Quality gates` group, so `[1]` claims it — and the
  // review takes the rest of the group.
  const withFiledGate = (it) => ({ ...it, rows: [...it.rows, "@Quality gates[1]"] });
  const planSplit = (mainItems) => ({ planVersion: wRun.planVersion, items: [
    ...mainItems.slice(0, -1), withFiledGate(mainItems.at(-1)),
    withFiledGate({ id: "list-page", title: "list", pageKey: "list", writesTo: "list", rows: ["@List page", "@⚠ Confirm worklist"] }),
    { id: "review", title: "review", pageKey: "main", writesTo: "", rows: ["@Quality gates", "list::@Quality gates"] },
  ] });
  const MAIN_BASE = ["@Pages", "@Form — Layout (by tab/region)", "@Form — Coverage (verified)", "@⚠ Confirm worklist"];
  const badSplit = planSplit([
    { id: "main-build", title: "b", pageKey: "main", writesTo: "main", rows: [...MAIN_BASE, WRITER, OTHER] },
    { id: "main-attrs", title: "a", pageKey: "main", writesTo: "main", rows: ["@⚠ Other declared logic worklist"] },
  ]);
  const goodSplit = planSplit([
    { id: "main-layout", title: "l", pageKey: "main", writesTo: "main", rows: [...MAIN_BASE, OTHER] },
    { id: "main-logic", title: "g", pageKey: "main", writesTo: "main", rows: ["@⚠ Other declared logic worklist", WRITER] },
  ]);
  check("split: a split that never names the `Page code` row still resolves — the row rides with the last item writing its page, the split's cards carry the decisions, and the row moves no digest",
    () => {
      const good = buildTaskSetFromSplit(wRun, goodSplit, { ...wOpts, decisions: new Map([["D1", "Keep the layout"]]) });
      const logic = good.tasks?.find((t) => t.id === "main-logic");
      const card = logic && renderTaskFile(logic, good);
      const digestWithout = TASKS_MODULE.rowsDigest(checklistGroups(wRun, wOpts).flatMap((g) => g.rows).filter((r) => r.vk?.type !== "pagecode" && r.pageKey === "main"));
      const digestWith = TASKS_MODULE.rowsDigest(checklistGroups(wRun, wOpts).flatMap((g) => g.rows).filter((r) => r.pageKey === "main"));
      return !good.refused && logic.rows.some((r) => r.vk === "pagecode") && good.cardDecisions instanceof Map
        && card.includes("- `D1` — Keep the layout") && digestWith === digestWithout;
    }, () => buildTaskSetFromSplit(wRun, goodSplit, wOpts).problems);
  check("split: a split that NAMES the `Page code` row keeps the item it chose",
    () => {
      const named = planSplit([
        { id: "main-layout", title: "l", pageKey: "main", writesTo: "main", rows: [...MAIN_BASE, OTHER, "@Page code"] },
        { id: "main-logic", title: "g", pageKey: "main", writesTo: "main", rows: ["@⚠ Other declared logic worklist", WRITER] },
      ]);
      const set = buildTaskSetFromSplit(wRun, named, wOpts);
      return !set.refused && set.tasks.find((t) => t.id === "main-layout").rows.some((r) => r.vk === "pagecode")
        && !set.tasks.find((t) => t.id === "main-logic").rows.some((r) => r.vk === "pagecode");
    }, () => buildTaskSetFromSplit(wRun, planSplit([]), wOpts).problems);
  check("split (real plan): the attribute placed after the handler that sets it is refused; the same plan split with only an unrelated handler earlier is cut",
    () => {
      const bad = buildTaskSetFromSplit(wRun, badSplit, wOpts);
      const good = buildTaskSetFromSplit(wRun, goodSplit, wOpts);
      return bad.refused && bad.problems.length === 1 && bad.problems[0].includes("setLegalEntity")
        && !good.refused && good.tasks.some((t) => t.id === "main-logic");
    }, () => ({ bad: buildTaskSetFromSplit(wRun, badSplit, wOpts).problems, good: buildTaskSetFromSplit(wRun, goodSplit, wOpts).problems }));
  {
    const base = tmp("split-attr-after-writer");
    const dir = path.join(base, "build-tasks");
    const splitPath = path.join(base, "split.json");
    fs.writeFileSync(splitPath, JSON.stringify(badSplit, null, 2));
    const run = cliTasks(["--tasks", dir, "--split", splitPath], wManifest);
    check("migrate.mjs --tasks --split: that split exits 2, names the attribute and the handler, and writes NOTHING",
      () => run.status === 2 && /⛔ NOTHING WRITTEN/.test(run.stdout || "")
        && (run.stdout || "").includes("LegalEntity") && (run.stdout || "").includes("setLegalEntity")
        && !fs.existsSync(dir),
      () => ({ status: run.status, stdout: (run.stdout || "").slice(0, 1600), stderr: (run.stderr || "").slice(0, 600) }));
    fs.rmSync(base, { recursive: true, force: true });
  }
}

/* ================================================================================================
   THE INDEX AND THE MIGRATION RESULT REPORT READ ONE TASK SET.
   A row one task recorded `not-built — blocked` can be recorded `built` later, on the same row, by the task
   that built it. The final `--verify --tasks` renders the report from the folder as it stands; when its repair
   round is refused that path writes no task file, and `build-tasks/index.md` must still describe the same set
   the report does, or the index names NOT BUILT a deliverable the report calls built.
   ================================================================================================ */
console.log("\n===== --verify --tasks: the index and the migration result report read one task set =====");
{
  const base = tmp("index-report-agree");
  const dir = path.join(base, "build-tasks");
  cliTasks(["--tasks", dir], MANIFEST);
  const analysing = readTaskDir(dir).find((t) => t.writesTo && t.rows.length >= 2);
  const analysingPath = path.join(dir, analysing.file);
  // The analysing task: row 1 recorded blocked, the rest built — a `partial`, closed without a dispatch record,
  // which is what sends the final verify down the read-only (dispatch-gate refusal) path.
  const text = allBuilt(fs.readFileSync(analysingPath, "utf8"));
  fs.writeFileSync(analysingPath, setOutcome(text, 1, NOT_BUILT_BLOCKED));
  cliTasks(["--tasks", dir], MANIFEST);
  const notBuiltLine = `\`${analysing.file}\` row 1 — **not built**`;
  const builtFile = path.join(base, "built.json");
  fs.writeFileSync(builtFile, JSON.stringify({ pages: { main: false } }));
  const reportNamesRow = (md) => md.includes(`(${analysing.file}), row 1`);
  const before = cliTasks(["--verify", "--built", builtFile, "--tasks", dir], MANIFEST).stdout || "";
  check("index vs report (anti-vacuity): while the row stands blocked, the index AND the report both name it not built — so the checks below can tell agreement from a surface that never mentions the row",
    () => readIndex(dir).includes(notBuiltLine) && reportNamesRow(before),
    () => ({ index: readIndex(dir).slice(-900), report: before.slice(0, 1200) }));
  // A LATER task builds the deliverable and records it on the analysing task's row.
  fs.writeFileSync(analysingPath, setOutcome(fs.readFileSync(analysingPath, "utf8"), 1, "built"));
  const run = cliTasks(["--verify", "--built", builtFile, "--tasks", dir], MANIFEST);
  const report = run.stdout || "";
  check("index vs report (anti-vacuity): the final verify took the read-only path — the dispatch gate refused the repair round — and the report reads the row as built",
    () => /NO REPAIR TASKS WRITTEN/.test(report) && report.startsWith("# Migration result") && !reportNamesRow(report),
    () => report.slice(0, 1200));
  check("index vs report: the index agrees with the report on a refused round — the row the report reads as built is not listed NOT BUILT, and its task is not counted partial",
    () => !readIndex(dir).includes(notBuiltLine) && !/\*\*⚠ Partial:\*\*/.test(readIndex(dir)),
    () => readIndex(dir).slice(0, 1600));
  fs.rmSync(base, { recursive: true, force: true });
}

/* ================================================================================================
   A REFUSED ROUND NEVER INDEXES FILES THE FOLDER DOES NOT HOLD.
   The report-agreement refresh above re-derives the index from a FRESH slice merged with the folder. When the
   plan has changed since the folder was written, that slice names task files nobody wrote, and a refused round
   writes no task file to back them. The index must then stay exactly as the last full slice left it.
   ================================================================================================ */
console.log("\n===== --verify --tasks: a refused round under a changed plan leaves the index untouched =====");
{
  const base = tmp("index-drift");
  const dir = path.join(base, "build-tasks");
  cliTasks(["--tasks", dir], MANIFEST);
  // A closure nobody was dispatched for, on a task the CHANGED plan still queues: an orchestrator task is adopted
  // under any cut. A plan task the change retires is an orphan, which is not the run's work and refuses nothing.
  const added = addTasks(dir, RUN, { id: "orch-undispatched", pageKey: "main", group: "Extra", order: 3, readOnly: true,
    deliverables: ["One thing", "Another thing"] }, checklistOpts(MANIFEST));
  closeCells(dir, "orch-undispatched");
  cliTasks(["--tasks", dir], MANIFEST);
  const indexBefore = readIndex(dir);
  const onDisk = new Set(fs.readdirSync(dir));
  // What the CHANGED plan would slice to, cut into a folder of its own so the one under test is never touched.
  const probe = path.join(base, "probe");
  cliTasks(["--tasks", probe], MANIFEST5);
  const unwritten = readTaskDir(probe).filter((t) => !onDisk.has(t.file)).map((t) => t.file);
  const builtFile = path.join(base, "built.json");
  fs.writeFileSync(builtFile, JSON.stringify({ pages: { main: false } }));
  const run = cliTasks(["--verify", "--built", builtFile, "--tasks", dir], MANIFEST5);
  const report = run.stdout || "";
  check("index drift (anti-vacuity): the changed plan slices to task files the folder does not hold, and the verify under it refused its repair round",
    () => !(added.problems || []).length && unwritten.length > 0 && /NO REPAIR TASKS WRITTEN/.test(report),
    () => ({ added: added.problems, unwritten, status: run.status, report: report.slice(0, 1200), stderr: (run.stderr || "").slice(0, 600) }));
  check("index drift: the refused round leaves index.md byte-identical and names none of the unwritten task files",
    () => readIndex(dir) === indexBefore && unwritten.every((f) => !readIndex(dir).includes(f)),
    () => ({ unwritten, index: readIndex(dir).slice(0, 1600) }));
  fs.rmSync(base, { recursive: true, force: true });
}

// A packing unit holding a handler is placed after the bucket's standalone virtual attributes: those of units with
// no handler. The unit stays whole and its own attributes precede its handlers.
console.log("\n===== build order: a unit holding a handler follows the standalone virtual attributes =====");
{
  const attr = (name, card) => ({ label: `[attribute-virtual] ${name}`, vk: { type: "vmattr", name }, ...(card ? { card } : {}) });
  const confirm = (item, card) => ({ label: `[x] ${item}`, id: `main#confirm:x:${item}`, confirm: { kind: "x", item },
    ...(card ? { card } : {}) });
  const group = (title, rows) => ({ pageKey: "main", baseTitle: title, title, rows });
  const at = (tasks, n) => tasks.findIndex((t) => names(t).includes(n));
  const inOrder = (tasks, a, b) => {
    const ta = at(tasks, a), tb = at(tasks, b);
    return ta >= 0 && (ta < tb || (ta === tb && names(tasks[ta]).indexOf(a) < names(tasks[ta]).indexOf(b)));
  };

  const one = [group("⚠ Confirm worklist", [confirm("q", "C")]),
    group("⚠ Other declared logic worklist", [attr("V1"), attr("V2"), attr("V3")]),
    group("Form — Custom methods", [handler("H", { card: "C" }), handler("H2"), handler("H3")])];
  const oneCut = cutOf(one, 4);
  check("cut: a Confirm row sharing a card with a handler rides with it, after every standalone virtual attribute",
    () => oneCut.length > 1 && at(oneCut, "q") === at(oneCut, "H")
      && ["V1", "V2", "V3"].every((v) => at(oneCut, v) <= at(oneCut, "H")),
    () => shape(oneCut));
  check("cut: every plan row is claimed once when a handler unit moves after the standalone attributes",
    () => claimsAll(buildTaskSet(RUN, budgetOf(4), one).tasks, one),
    () => unclaimedPlanRows(buildTaskSet(RUN, budgetOf(4), one).tasks, one));

  const two = [group("⚠ Other declared logic worklist", [attr("V1", "C"), attr("V2"), attr("V3"), attr("V4")]),
    group("Form — Custom methods", [handler("H1", { card: "C" }), handler("H2"), handler("H3")])];
  const twoCut = cutOf(two, 4);
  check("cut: a unit of an attribute and its handler stays whole, after the other standalone attributes, attribute first",
    () => twoCut.length > 1 && at(twoCut, "V1") === at(twoCut, "H1") && inOrder(twoCut, "V1", "H1")
      && ["V2", "V3", "V4"].every((v) => at(twoCut, v) <= at(twoCut, "V1")),
    () => shape(twoCut));

  const noHandler = [group("⚠ Confirm worklist", [confirm("q", "C")]),
    group("⚠ Other declared logic worklist", [attr("V1"), attr("V2"), attr("V3", "C")]),
    group("Form — Custom methods", [handler("H1"), handler("H2")])];
  const noHandlerCut = cutOf(noHandler, 4);
  check("cut: a unit holding no handler sits at its first member's position",
    () => noHandlerCut.length > 1 && at(noHandlerCut, "q") === 0 && at(noHandlerCut, "V3") === 0
      && at(noHandlerCut, "V1") > 0,
    () => shape(noHandlerCut));

  const mixed = [group("⚠ Other declared logic worklist", [attr("A1", "CA"), attr("B1", "CB"), attr("S1")]),
    group("Form — Custom methods", [handler("HA", { card: "CA" }), handler("HB", { card: "CB" }), handler("H9")])];
  const mixedCut = cutOf(mixed, 4);
  check("cut: two units each holding an attribute and a handler stay whole, each attribute before its own handler",
    () => mixedCut.length > 1 && at(mixedCut, "A1") === at(mixedCut, "HA") && inOrder(mixedCut, "A1", "HA")
      && at(mixedCut, "B1") === at(mixedCut, "HB") && inOrder(mixedCut, "B1", "HB"),
    () => shape(mixedCut));
}

console.log("\n===== review follow-ups: stop-gate, one-line cells, boundary drift, adopted-file writes, mode exclusion =====");
{
  // `stopGate` travels from the split into the task file and the index — the orchestrator reads it before it
  // dispatches, so a flag that stops at the split is a flag nothing acts on.
  const d = tmp("stopgate");
  const set = syncTaskDir(d, RUN, OPTS, mapMain((i) => ({ ...i, stopGate: true })));
  const main = set.tasks.find((t) => t.pageKey === "main" && t.origin !== "orchestrator");
  const others = set.tasks.filter((t) => t.pageKey !== "main");
  const fm = (t) => parseTaskFile(fs.readFileSync(path.join(d, t.file), "utf8")).meta.stopGate;
  const row = (t) => readIndex(d).split("\n").find((l) => l.includes(`](${t.file})`)) || "";
  check("stopGate: a split item marked `stopGate: true` writes `stopGate: true` into its task file and shows `⏸ stop-gate` on its index row",
    () => !set.refused && fm(main) === "true" && row(main).includes("⏸ stop-gate"),
    () => ({ refused: set.refused, fm: main && fm(main), row: main && row(main) }));
  check("stopGate: an item without the flag writes `stopGate: false` and carries no badge — the badge is the flag, not decoration",
    () => others.length > 0 && others.every((t) => fm(t) === "false" && !row(t).includes("stop-gate")),
    () => others.map((t) => ({ file: t.file, fm: fm(t), row: row(t) })));
  fs.rmSync(d, { recursive: true, force: true });
}
{
  // A Classic caption is plan-derived text: a `|` or a line break in it must not change the table a sub-agent reads.
  const t = SET.tasks[0];
  const odd = { ...t, group: "Contacts | Accounts\nline two", pageKey: t.pageKey };
  const file = renderTaskFile(odd, SET);
  const idx = renderTaskIndex({ ...SET, tasks: [odd, ...SET.tasks.slice(1)] });
  const fmLines = file.split("\n").slice(0, file.split("\n").indexOf("---", 1) + 1);
  const idxRow = idx.split("\n").find((l) => l.includes(`](${t.file})`)) || "";
  check("cells: a line break in a plan-derived value is folded to a space in the front matter — one key, one line",
    () => fmLines.includes("group: Contacts | Accounts line two") && parseTaskFile(file).meta.group === "Contacts | Accounts line two",
    () => fmLines);
  check("cells: a `|` in the group name is escaped on the index row, so the row keeps its column count",
    () => idxRow.includes(String.raw`Contacts \| Accounts line two`) && !idxRow.includes("Contacts | Accounts"),
    () => idxRow);
}
{
  // A row flipping between "build it" and "plan boundary" changes how it is closed while its label stays put.
  const t = SET.tasks.find((x) => (x.rows || []).some((r) => !r.na));
  const at = t.rows.findIndex((r) => !r.na);
  const flipped = t.rows.map((r, j) => (j === at ? { ...r, na: "the plan drops it" } : r));
  check("rowsDigest: flipping one row to a plan boundary with its label unchanged moves the digest — otherwise a `done` task is never flagged as drifted when how that row is closed changed",
    () => TASKS_MODULE.rowsDigest(flipped) !== TASKS_MODULE.rowsDigest(t.rows),
    () => ({ label: t.rows[at].label, before: TASKS_MODULE.rowsDigest(t.rows), after: TASKS_MODULE.rowsDigest(flipped) }));
  check("rowsDigest: the boundary marker is appended only when set, so a boundary's reason wording is not drift and a row that never was one digests as before",
    () => TASKS_MODULE.rowsDigest(flipped) === TASKS_MODULE.rowsDigest(flipped.map((r, j) => (j === at ? { ...r, na: "reworded" } : r))));
}
{
  // Order-less orchestrator tasks all sort at the same slot; the file name breaks the tie, not `readdir` order.
  const orchAt = (file, id) => ({ file, notes: "", malformed: null,
    meta: { id, status: "todo", origin: "orchestrator", pageKey: "main", group: `Orchestrator ${id}` } });
  const a = orchAt("task-orch-a.md", "orcha001"), b = orchAt("task-orch-b.md", "orchb001");
  const steps = (xs) => mergeTaskSet(SET, xs).tasks.filter((t) => t.origin === "orchestrator").map((t) => `${t.step}:${t.file}`);
  check("origin: orchestrator: two tasks with no `order` get the same steps whichever order the folder lists them in — the file name breaks the tie",
    () => JSON.stringify(steps([a, b])) === JSON.stringify(steps([b, a])) && steps([b, a])[0].endsWith("task-orch-a.md"),
    () => ({ ab: steps([a, b]), ba: steps([b, a]) }));
}
{
  // An adopted file is updated one line at a time; `--start` must not open a clock over a file it cannot update.
  const orchFile = (fm) => ["---", "id: orchs001", "origin: orchestrator", "pageKey: main", "group: Deploy the package",
    "order: 99", ...fm, "---", "", "## Notes", "", "package pushed to the stand", ""].join("\n");
  {
    const d = tmp("start-no-status");
    syncTaskDir(d, RUN, OPTS);
    fs.writeFileSync(path.join(d, "task-orch-deploy.md"), orchFile([]));
    const res = startTask(d, "orchs001", RUN, OPTS, null, "2026-01-01T00:00:00.000Z");
    const raw = fs.readFileSync(path.join(d, "task-orch-deploy.md"), "utf8");
    const row = readIndex(d).split("\n").find((l) => l.includes("task-orch-deploy.md")) || "";
    check("start: an orchestrator-authored file with no `status:` line is REFUSED — no clock opens and the index does not read `in-progress` while the file records nothing",
      () => res.started === null && res.statusUnwritable === "task-orch-deploy.md"
        && !readTimingsFile(d).running.orchs001 && !/in-progress/.test(row) && !/status:/.test(raw),
      () => ({ started: res.started?.id, statusUnwritable: res.statusUnwritable, running: readTimingsFile(d).running, row }));
    fs.rmSync(d, { recursive: true, force: true });
  }
  {
    const d = tmp("start-indented-status");
    syncTaskDir(d, RUN, OPTS);
    fs.writeFileSync(path.join(d, "task-orch-deploy.md"), orchFile(["  status: todo"]));
    clearDepsOf(d, "orchs001", RUN, OPTS);
    const res = startTask(d, "orchs001", RUN, OPTS, null, "2026-01-01T00:00:00.000Z");
    const raw = fs.readFileSync(path.join(d, "task-orch-deploy.md"), "utf8");
    check("start: an INDENTED `status:` key — which the parser reads — is the line the write updates, indentation kept, so the file and the index agree",
      () => res.started?.id === "orchs001" && raw.includes("\n  status: in-progress\n") && !raw.includes("status: todo"),
      () => ({ started: res.started?.id, statusUnwritable: res.statusUnwritable, fm: raw.split("---")[1] }));
    fs.rmSync(d, { recursive: true, force: true });
  }
}
{
  // The stdout note counts by the rules that fill `## Attention`, owned by `tasks.mjs`.
  const t = taskAt(SET, "main", DRIFT_GROUP);
  const merged = mergeTaskSet(SET, [withNonce(t, "")]);
  const sum = TASKS_MODULE.attentionSummary(merged);
  check("attention: a folder finding that names no drifted or unrecognised task still counts — the stdout note cannot read clean while `## Attention` lists something",
    () => sum.tasks === 0 && sum.lines > 0 && /## Attention/.test(renderTaskIndex(merged)),
    () => sum);
}
for (const flag of ["--plan", "--spec", "--checklist", "--stubs"]) {
  // `--tasks` WRITES a folder; every other mode prints. Both at once would silently skip one of them.
  const d = tmp(`cli-tasks-mutex${flag.replaceAll("-", "_")}`);
  const r = cliUnapproved(["--tasks", d, flag], MANIFEST);
  check(`cli: \`--tasks\` with \`${flag}\` exits 1 and names the flag — one of the two would otherwise silently not happen`,
    () => r.status === 1 && (r.stderr || "").includes(`\`--tasks\` cannot be combined with ${flag}`)
      && !fs.existsSync(path.join(d, TASK_INDEX_FILE)),
    () => ({ status: r.status, stderr: r.stderr }));
  fs.rmSync(d, { recursive: true, force: true });
}

/* ---- The identity each row kind is matched by, stated on the row that depends on it --------------
   Five vk kinds are closed by identity, and each verifier reads a DIFFERENT thing — a field or rule by element name
   or `$` binding, a list column by its exact `PDS_*` code only, a quick filter or table element by exact name plus
   component type. The task file IS the prompt the building sub-agent reads, so each row must state its own rule:
   one sentence for every kind is true for some and sends a builder to change what the verifier never reads. */
const OWN_RULE = {
  fields: /`ContactField`\) and bind it to that column \(`\$PDS_Contact`\) — either one closes the row/,
  rule: /target the field ELEMENT .* the caption is never read/,
  listcolumns: /EXACTLY the `PDS_<Column>` code the plan names — only the code is matched, never an element name or a `\$` binding, and a missing code is ❌ MISSING/,
  listfilter: /EXACTLY the name the plan gives it and is a `crt\.QuickFilter`/,
  element: /EXACTLY the name the plan gives it and the plan's component type/,
};
const IDENTITY_KINDS = Object.keys(OWN_RULE);
// A rule that belongs to one kind only, so its presence on another kind's row is the bug this block guards.
const BINDING_LEG = /`\$PDS_Contact`|bind it to that column|follows that element's binding/;
const cellOf = (text, label) => text.split("\n").find((l) => l.includes("| " + label + " |")) || "";
// One task per kind is rendered from the standard run's own task, only its rows swapped, so every kind is covered
// even though the standard fixture plans no rule, quick filter or table element.
const renderWithRow = (vk) => renderTaskFile({ ...SAMPLE, rows: [{ label: `probe-${vk}`, group: "Probe", vk }] }, SET);

check("identity: every identity-matched row kind states ITS OWN rule in the `Closed by` cell — `fields`, `rule`,"
  + " `listcolumns`, `listfilter` and `element` each render the sentence for what their verifier actually reads",
  () => IDENTITY_KINDS.every((vk) => OWN_RULE[vk].test(cellOf(renderWithRow(vk), `probe-${vk}`))),
  () => IDENTITY_KINDS.map((vk) => [vk, cellOf(renderWithRow(vk), `probe-${vk}`).slice(0, 140)]));

check("identity: no row kind carries ANOTHER kind's rule — a `listcolumns`, `listfilter` or `element` row never"
  + " tells the builder to bind anything (their verifiers read no binding), and only a `fields` row names `$PDS_Contact`",
  () => IDENTITY_KINDS.every((vk) => {
    const cell = cellOf(renderWithRow(vk), `probe-${vk}`);
    const others = IDENTITY_KINDS.filter((k) => k !== vk);
    const bindingOk = ["listcolumns", "listfilter", "element"].includes(vk) ? !BINDING_LEG.test(cell) : true;
    return bindingOk && others.every((k) => !OWN_RULE[k].test(cell));
  }),
  () => IDENTITY_KINDS.map((vk) => [vk, cellOf(renderWithRow(vk), `probe-${vk}`).slice(0, 140)]));

check("identity: on the standard run's REAL task files, the `fields` and `listcolumns` rows carry their own rule —"
  + " the plumbing holds on a planned task set, not only on a synthesized row",
  () => {
    const seen = new Set();
    for (const t of SET.tasks) {
      const text = renderTaskFile(t, SET);
      for (const r of t.rows.filter((x) => x.vk === "fields" || x.vk === "listcolumns")) {
        if (!OWN_RULE[r.vk].test(cellOf(text, r.label))) return false;
        seen.add(r.vk);
      }
    }
    return seen.has("fields") && seen.has("listcolumns");
  });

check("identity: every other machine-checked row keeps the plain `--verify (<kind>)` cell — no identity sentence"
  + " on a `template`, `formpage`, `details` or evidence row",
  () => SET.tasks.every((t) => {
    const text = renderTaskFile(t, SET);
    return t.rows.filter((r) => r.vk && !IDENTITY_KINDS.includes(r.vk))
      .every((r) => IDENTITY_KINDS.every((k) => !OWN_RULE[k].test(cellOf(text, r.label))));
  }));

// RISK1 — the digest guard. `closedByOf` renders the cell; `rowsDigest` hashes the SOURCE rows. A `done` task
// that reads as drifted is RE-DISPATCHED into a live migration, so improving a cell's wording must never move it.
// The values are PINNED literals. They move only when a task's own rows change — a row added, dropped or moved
// between tasks — never when a cell's wording does. Recomputing the set twice inside one
// run would be trivially equal and prove nothing; a literal is what actually catches a future edit that lets the
// rendered cell leak into the digest.
const ROWS_DIGESTS_BASE = JSON.parse(fs.readFileSync(path.join(DIR, "fixtures", "applicants-recorded", "rows-digests.base.json"), "utf8"));
check("identity digest guard: rendering the identity condition does NOT move any task's `rowsDigest` — the digest reads"
  + " the SOURCE rows, so a `done` task cannot read as drifted (and be re-dispatched into a live migration)"
  + " because a cell's wording improved. Pinned as literals.",
  () => {
    const now = SET.tasks.map((t) => `${t.id}:${t.rowsDigest}`);
    return now.length === ROWS_DIGESTS_BASE.length && now.every((d, i) => d === ROWS_DIGESTS_BASE[i]);
  },
  () => {
    const now = SET.tasks.map((t) => `${t.id}:${t.rowsDigest}`);
    return { count: [now.length, ROWS_DIGESTS_BASE.length],
      moved: now.map((d, i) => [i, d, ROWS_DIGESTS_BASE[i]]).filter(([, d, p]) => d !== p) };
  });

// The RelatedPage add-on is per object, so every wiring row says so and that an existing entry moves only on the
// user's answer — the builder reads the row, not the reference, at the moment it writes the add-on.
check("child page wiring: every binding row states that the add-on is object-wide and moves an existing entry only on the user's answer",
  () => {
    const rows = SET.tasks.filter((t) => t.title === "Child page wiring").flatMap((t) => t.rows).filter((r) => !r.na);
    return rows.length > 0 && rows.every((r) => /The add-on is object-wide/.test(r.label) && /only on the user's answer/.test(r.label));
  },
  () => SET.tasks.filter((t) => t.title === "Child page wiring").flatMap((t) => t.rows).map((r) => r.label));
// The wiring step reads the edit cards through a named call and the fields it acts on, so a builder can run it as
// written instead of inventing a lookup into a system table.
check("child page wiring: build-page.md names the call, argument and fields of the SysModuleEdit read",
  () => {
    const doc = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)),
      "../../skills/classic-to-freedom-migration/references/build-page.md"), "utf8");
    const step = doc.slice(doc.indexOf("read the entity's `SysModuleEdit` cards"), doc.indexOf("is not an answer."));
    return step.length > 0 && /`list-entity-client-schemas` with `entity-name`/.test(step)
      && /`editPages\[\]`/.test(step) && /`cardSchema`/.test(step) && /`kind: classic`/.test(step)
      && /never write `SysModuleEdit`/.test(step);
  });
// The field the wiring step reads must be the one the skill's canonical description of the tool response names, so
// a rename in one place fails here instead of leaving the builder reading an undefined property.
check("child page wiring: the `editPages[]` page field the wiring step reads is the one SKILL.md's Arg-facts names",
  () => {
    const skill = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)),
      "../../skills/classic-to-freedom-migration/SKILL.md"), "utf8");
    const argFacts = skill.split("\n").find((l) => l.startsWith("> Arg-facts:") && l.includes("list-entity-client-schemas")) || "";
    return /`editPages` \(each with the page it opens in `cardSchema`/.test(argFacts);
  });

// Child page wiring: a page's binding rows are a task of their own that writes the child entities' RelatedPage
// add-ons (`wiring:<page>`), not the page body. It waits on the LAST task writing each child page it binds and on the
// LAST task writing the page that holds the list, and nothing that writes the page body waits on it.
{
  const wiringTasks = SET.tasks.filter((t) => t.rows.some((r) => r.group === "Child page wiring"));
  const lastWriterOf = (key) => SET.tasks.filter((t) => t.pageKey === key && t.writesTo?.startsWith("page:"))
    .sort((a, b) => b.order - a.order)[0];
  const wiringOf = (holder) => wiringTasks.find((t) => t.pageKey === holder);
  check("child page wiring: each page holding a related list to a rebuilt child gets ONE wiring task writing `wiring:<page>` — `child:C1` bound from `main`, the grandchild `child:G1` from `child:C1`",
    () => wiringTasks.length === 2 && wiringOf("main")?.writesTo === "wiring:main"
      && wiringOf("child:C1")?.writesTo === "wiring:child::C1Page"
      && wiringOf("main").rows.every((r) => r.group === "Child page wiring") && wiringOf("main").rows.some((r) => r.label.includes("`child:C1`"))
      && wiringOf("child:C1").rows.some((r) => r.label.includes("`child:G1`")) && wiringOf("main").group === "Child page wiring",
    () => wiringTasks.map((t) => ({ task: t.id, page: t.pageKey, writes: t.writesTo, group: t.group, rows: t.rows.map((r) => r.label.slice(0, 60)) })));
  check("child page wiring: the wiring task waits on the LAST writer of the child page it binds and of the page holding the list",
    () => wiringOf("main").dependsOn.includes(lastWriterOf("child:C1").id) && wiringOf("main").dependsOn.includes(lastWriterOf("main").id)
      && wiringOf("child:C1").dependsOn.includes(lastWriterOf("child:G1").id) && wiringOf("child:C1").dependsOn.includes(lastWriterOf("child:C1").id),
    () => wiringTasks.map((t) => ({ task: t.id, deps: t.dependsOn })));
  check("child page wiring: no task writing a page body, and no review, waits on a wiring task — the page's later work is not held behind the child pages",
    () => SET.tasks.filter((t) => !t.writesTo?.startsWith("wiring:"))
      .every((t) => wiringTasks.every((w) => !(t.dependsOn || []).includes(w.id)))
      && !lastWriterOf("main").dependsOn.includes(lastWriterOf("child:C1").id),
    () => SET.tasks.map((t) => ({ task: t.id, writes: t.writesTo, deps: t.dependsOn })));
  // The written folder carries the same dependencies: `--start` refuses a task whose `dependsOn` is open, and that
  // field is what the folder publishes.
  const d = tmp("wiring-deps");
  const folder = syncTaskDir(d, RUN, OPTS);
  const written = folder.tasks.find((t) => t.id === wiringOf("main").id);
  check("child page wiring: the synced task folder keeps the wiring task's waits",
    () => (written?.dependsOn || []).includes(lastWriterOf("child:C1").id) && written?.writesTo === "wiring:main",
    () => written);
  fs.rmSync(d, { recursive: true, force: true });
}

// A split carrying the binding rows in an item of their own gives that item the same waits the budget cut does.
{
  const wiringRows = GROUPS.filter((g) => g.pageKey === "main" && g.baseTitle === "Child page wiring").flatMap((g) => g.rows.map((r) => r.label));
  const items = FULL_SPLIT.items.map((it) => (it.pageKey === "main" ? { ...it, rows: it.rows.filter((r) => !wiringRows.includes(r)) } : it));
  const at = items.findIndex((it) => it.pageKey === "main");
  items.splice(at + 1, 0, splitItem("main-wiring", "main", "main", wiringRows));
  const set = buildTaskSetFromSplit(RUN, { ...FULL_SPLIT, items }, OPTS);
  const wiring = set.tasks.find((t) => t.id === "main-wiring");
  const writerOf = (key) => set.tasks.filter((t) => t.writesTo === key).sort((a, b) => b.order - a.order)[0]?.id;
  check("split: a binding-only item writes `wiring:main` and waits on the last writer of the child page it binds and of `main`",
    () => !set.refused && wiringRows.length > 0 && wiring?.writesTo === "wiring:main"
      && wiring.dependsOn.includes(writerOf("page:child::C1Page")) && wiring.dependsOn.includes(writerOf("page:main")),
    () => ({ refused: set.refused, problems: set.problems, wiring: wiring && { w: wiring.writesTo, deps: wiring.dependsOn } }));
}
// The split's waits come from queue order (the last writer seen so far), so they must hold whichever of the two
// pages the binding rows join is written last: `main`'s writers before `child:C1`'s, or after them.
{
  const wiringRows = GROUPS.filter((g) => g.pageKey === "main" && g.baseTitle === "Child page wiring").flatMap((g) => g.rows.map((r) => r.label));
  const base = FULL_SPLIT.items.map((it) => (it.pageKey === "main" ? { ...it, rows: it.rows.filter((r) => !wiringRows.includes(r)) } : it));
  const isMainWriter = (it) => it.pageKey === "main" && it.writesTo === "main";
  const isC1Writer = (it) => it.pageKey === "child:C1" && it.writesTo === "child:C1";
  // Moves every `main` writer to just before (or just after) the `child:C1` writers; the wiring item goes after both.
  const ordered = (mainFirst) => {
    const mains = base.filter(isMainWriter);
    const rest = base.filter((it) => !isMainWriter(it));
    const at = mainFirst ? rest.findIndex(isC1Writer) : rest.findLastIndex(isC1Writer) + 1;
    const items = [...rest.slice(0, at), ...mains, ...rest.slice(at)];
    const last = Math.max(items.findLastIndex(isMainWriter), items.findLastIndex(isC1Writer));
    items.splice(last + 1, 0, splitItem("main-wiring", "main", "main", wiringRows));
    return buildTaskSetFromSplit(RUN, { ...FULL_SPLIT, items }, OPTS);
  };
  const waits = (set) => {
    const wiring = set.tasks.find((t) => t.id === "main-wiring");
    const writerOf = (key) => set.tasks.filter((t) => t.writesTo === key).sort((a, b) => b.order - a.order)[0];
    const c1 = writerOf("page:child::C1Page");
    const main = writerOf("page:main");
    return { refused: set.refused, problems: set.problems, wiring: wiring && { order: wiring.order, deps: wiring.dependsOn },
      c1: c1 && { id: c1.id, order: c1.order }, main: main && { id: main.id, order: main.order } };
  };
  const holds = (w) => !w.refused && !!w.wiring && !!w.c1 && !!w.main
    && w.wiring.deps.includes(w.c1.id) && w.wiring.deps.includes(w.main.id)
    && w.wiring.order > w.c1.order && w.wiring.order > w.main.order;
  check("split: the binding-only item waits on BOTH last writers and ranks after both, whether `main` is written before `child:C1` or after it",
    () => {
      const before = waits(ordered(true));
      const after = waits(ordered(false));
      return wiringRows.length > 0 && holds(before) && holds(after)
        && before.main.order < before.c1.order && after.main.order > after.c1.order;
    },
    () => ({ mainFirst: waits(ordered(true)), mainLast: waits(ordered(false)) }));
}
// A page whose only related list to a rebuilt child is an inline grid binds nothing, so it gets no wiring task: the
// grid's no-page row stays with the page build.
{
  const gridChild = { entity: "C1", seed: SEED, schemas: [{ pkg: "P", body: 'define("C1Page",[],function(){return{entitySchemaName:"C1",methods:{getFilter:function(){return 1;}},diff:[]};});' }] };
  const m = { ...manifestOf(), childPageSchemas: { C1Page: gridChild } };
  const set = buildTaskSet(runMigration(m), optsOf(m));
  const naTask = set.tasks.find((t) => t.rows.some((r) => r.group === "Child page wiring"));
  check("child page wiring: an inline grid alone makes no `wiring:` task — its no-page row is carried by the page's own build task",
    () => !set.tasks.some((t) => t.writesTo?.startsWith("wiring:")) && naTask?.writesTo === "page:main"
      && naTask.rows.filter((r) => r.group === "Child page wiring").every((r) => r.na),
    () => set.tasks.map((t) => ({ id: t.id, w: t.writesTo, rows: t.rows.filter((r) => r.group === "Child page wiring").map((r) => [r.label.slice(0, 40), r.na]) })));
}
// A child page shared by two parents (a diamond) is reached once by the leaf-first walk, so one of its parents can
// rank ahead of it. That parent's wiring task still has to wait for the shared page.
{
  const parentBody = (page, entity) => `define("${page}",[],function(){return{entitySchemaName:"${entity}",details:{S:{schemaName:"SD${entity}",entitySchemaName:"S1",filter:{detailColumn:"p",masterColumn:"Id"}}},diff:[{operation:"insert",name:"ST",parentName:"Tabs",values:{itemType:15,isTab:true}},{operation:"insert",name:"S",parentName:"ST",values:{itemType:2}},{operation:"insert",name:"${entity}F",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"${entity}F"}}]};});`;
  const parent = (page, entity) => ({ entity, seed: SEED, schemas: [{ pkg: "P", body: parentBody(page, entity) }],
    detailSchemas: { [`SD${entity}`]: { entity: "S1", columns: ["Number"], editPage: "S1Page" } },
    childPageSchemas: { S1Page: leafBundle("S1", "S1Page") } });
  const base = manifestOf({ extraChild: true });
  const m = { ...base, childPageSchemas: { C1Page: parent("C1Page", "C1"), C2Page: parent("C2Page", "C2") } };
  const set = buildTaskSet(runMigration(m), optsOf(m));
  const sharedKey = set.tasks.find((t) => t.pageKey.startsWith("child:S1") && t.writesTo?.startsWith("page:"))?.pageKey;
  const lastShared = set.tasks.filter((t) => t.pageKey === sharedKey && t.writesTo?.startsWith("page:")).sort((a, b) => b.order - a.order)[0];
  const wiresShared = set.tasks.filter((t) => t.writesTo?.startsWith("wiring:") && t.rows.some((r) => r.label.includes("`" + sharedKey + "`")));
  check("child page wiring (diamond): BOTH parents of a shared child page wire it, and each wiring task is queued after the shared page and waits on its last writer",
    () => !!lastShared && wiresShared.length === 2
      && wiresShared.every((w) => w.order > lastShared.order && w.dependsOn.includes(lastShared.id)),
    () => ({ sharedKey, last: lastShared?.id, wiring: wiresShared.map((w) => ({ id: w.id, page: w.pageKey, order: w.order, deps: w.dependsOn })) }));
}

// ============================================================================================================
// `--decide D<N> --build`: a person's "build it" answer to a needs-decision row reaches the folder through the
// engine (no file is hand-edited), and `--route` says when rows wait on a decision rather than on a repair round.
// ============================================================================================================
console.log("\n===== --decide --build and the decision-waiting --route report =====");
{
  const BUILD_DECISIONS = new Map([["D5", "build the typed forms"]]);
  // The decisions are part of the options, as the CLI passes them on every mode: the task card lists them, so a
  // sync and a decide that read different decisions would rewrite every card between them.
  const BO = { ...checklistOpts(MANIFEST), decisions: BUILD_DECISIONS };
  const NEEDS_DECISION = "not-built — needs-decision";
  const MANIFEST_FILE = (base) => { const f = path.join(base, "m.json"); fs.writeFileSync(f, JSON.stringify(MANIFEST)); return f; };
  const cliB = (base, ...args) => cliFileApproved(MANIFEST_FILE(base), ...args);
  const closeEverything = (dir) => {
    for (const t of [...buildTaskSet(RUN, BO).tasks].sort((a, b) => a.order - b.order)) runTask(dir, t.id, RUN, BO, t.order * 2);
  };
  // A folder every task of which was dispatched, signed and closed `built`, then one row of one task recorded
  // `not-built — needs-decision` — the state a build agent leaves when it raises a scope question.
  const buildItFixture = (label) => {
    const base = tmp(label);
    const dir = path.join(base, "build-tasks");
    fs.writeFileSync(path.join(base, "decisions.md"), "## D5 — build the typed forms\n");
    syncTaskDir(dir, RUN, BO);
    closeEverything(dir);
    const t = readTaskDir(dir).find((x) => x.rows.length >= 2 && x.origin === "engine" && x.kind !== "repair"
      && !x.rows.some((r) => r.na));
    const fp = taskFilePath(dir, t.id);
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 1, NEEDS_DECISION));
    syncTaskDir(dir, RUN, { ...BO, now: AT(900) });
    return { base, dir, t, fp };
  };
  const rowOf = (dir, id, n) => readTaskDir(dir).find((x) => x.id === id).rows[n - 1];
  const build = (dir, opts) => applyDecision(dir, RUN, { ...BO, decision: "D5", mode: "build", decisions: BUILD_DECISIONS, ...opts });
  const waits = (out) => /wait(s)? on a decision/.test(out || "");

  // ---- --route ---------------------------------------------------------------------------------
  {
    const { base, dir, t } = buildItFixture("build-route");
    const route = cliB(base, "--tasks", dir, "--route");
    check("--route: with only needs-decision rows open it NAMES them as waiting on a decision — task, row and label — and never claims a repair task exists",
      () => waits(route.stdout) && (route.stdout || "").includes(t.file)
        && (route.stdout || "").includes(t.rows[0].label.slice(0, 40))
        && !/nothing there is waiting to be routed/.test(route.stdout || "")
        && !/already has a repair task/.test(route.stdout || ""),
      () => route.stdout);
    check("--route: the decision-waiting report names the command that answers it, `--decide D<N> --build`",
      () => /--decide D<N> --build/.test(route.stdout || ""), () => route.stdout);
    check("--route: no repair task file is written for a needs-decision row",
      () => readTaskDir(dir).some((x) => x.kind === "repair") === false, () => readTaskDir(dir).map((x) => x.file));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const base = tmp("build-route-clean");
    const dir = path.join(base, "build-tasks");
    syncTaskDir(dir, RUN, BO);
    closeEverything(dir);
    const route = cliB(base, "--tasks", dir, "--route");
    check("--route: a folder with nothing open and nothing waiting on a decision reports that nothing is waiting to be routed",
      () => /nothing there is waiting to be routed/.test(route.stdout || "") && !waits(route.stdout),
      () => route.stdout);
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const { base, dir } = buildItFixture("build-route-repair");
    const other = readTaskDir(dir).find((x) => x.rows.length >= 2 && x.rows.every((r) => r.outcomeKind === "built"));
    const fpB = other ? taskFilePath(dir, other.id) : null;
    if (fpB) fs.writeFileSync(fpB, setOutcome(fs.readFileSync(fpB, "utf8"), 2, NOT_BUILT_BLOCKED));
    const route = cliB(base, "--tasks", dir, "--route");
    check("--route: a folder that HAS a repairable row writes its repair task and reports it — the decision-waiting rows do not replace that report",
      () => !!fpB && /wrote \d+ repair task\(s\)/.test(route.stdout || "") && !/nothing there is waiting to be routed/.test(route.stdout || ""),
      () => route.stdout);
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const { base, dir } = buildItFixture("build-route-mixed");
    const other = readTaskDir(dir).find((x) => x.rows.length >= 2 && x.rows.every((r) => r.outcomeKind === "built"));
    const fpB = other ? taskFilePath(dir, other.id) : null;
    if (fpB) fs.writeFileSync(fpB, setOutcome(fs.readFileSync(fpB, "utf8"), 2, NOT_BUILT_BLOCKED));
    const first = cliB(base, "--tasks", dir, "--route");
    const second = cliB(base, "--tasks", dir, "--route");
    for (const [what, out, re] of [["writes a repair task", first, /wrote \d+ repair task\(s\)/], ["holds one already open", second, /already have an OPEN repair task/]]) {
      check(`--route: a run that ${what} beside a needs-decision row keeps the repair report, never claims nothing is waiting, and the progress block still points the decision row at \`--decide D<N>\``,
        () => !!fpB && re.test(out.stdout || "") && !/nothing there is waiting to be routed/.test(out.stdout || "")
          && /--decide D<N>/.test(out.stdout || ""),
        () => out.stdout);
    }
    fs.rmSync(base, { recursive: true, force: true });
  }

  // ---- --decide --build reopens the row -------------------------------------------------------------
  {
    const { base, dir, t, fp } = buildItFixture("build-reopen");
    check("fixture (--build): the row is recorded needs-decision and its task computes partial",
      () => rowOf(dir, t.id, 1).outcomeCause === "needs-decision" && readTaskDir(dir).find((x) => x.id === t.id).status === "partial");
    const res = build(dir, { rowRef: { taskId: t.id, n: "1" } });
    const back = readTaskDir(dir).find((x) => x.id === t.id);
    const meta = parseTaskFile(fs.readFileSync(fp, "utf8")).meta;
    check("--decide --build: reopens the addressed row — Outcome cleared, `decisions:` names D5 against it, status recomputed off the cells, nothing else in the task touched",
      () => !res.refused && res.touched?.length === 1 && back.rows[0].outcomeKind === null && back.rows[0].outcome === ""
        && String(meta.decisions).trim() === "1:D5!" && back.status === "todo"
        && back.rows.slice(1).every((r) => r.outcomeKind === "built"),
      () => ({ res: { refused: res.refused, problems: res.problems }, status: back.status, decisions: meta.decisions, kinds: back.rows.map((r) => r.outcomeKind) }));
    const idx = readIndex(dir);
    check("--decide --build: no hand-edit / drift warning is raised for the reopened task — the engine wrote every field it reads",
      () => !back.statusEdited && !/edited after the engine wrote it/.test(idx) && !/OLDER set of deliverables/.test(idx)
        && !/have CHANGED since/.test(idx) && meta.declared === "",
      () => idx.slice(idx.indexOf("## Attention")).split("\n").slice(0, 8));
    const next = cliB(base, "--tasks", dir, "--next");
    check("--next: offers the reopened task, exit 0, with no edited-by-hand or drift line",
      () => next.status === 0 && /STARTABLE NOW/.test(next.stdout || "") && (next.stdout || "").includes(t.id)
        && !/edited by hand|edited after|OLDER set|CHANGED since|drift/i.test(`${next.stdout}${next.stderr}`),
      () => ({ status: next.status, stdout: next.stdout, stderr: next.stderr }));
    const closedUnder = readTimingsFile(dir).samples.find((x) => x.id === t.id)?.token;
    const started = startTask(dir, t.id, RUN, { ...BO, dispatchToken: "tok-again" }, null, AT(901));
    check("--start: the reopened task is dispatched under the new token (not the one it closed under), is `in-progress`, and its earlier signature is not overwritten — no dispatch-gate block and no filled-cell refusal",
      () => !!started.started && !started.blockedByDispatch && !started.filledCells
        && readTaskDir(dir).find((x) => x.id === t.id).status === "in-progress"
        && !!closedUnder && closedUnder !== "tok-again" && readTimingsFile(dir).running[t.id]?.token === "tok-again"
        && readTaskDir(dir).find((x) => x.id === t.id).agentNonce === closedUnder,
      () => ({ keys: Object.keys(started), running: readTimingsFile(dir).running[t.id], status: readTaskDir(dir).find((x) => x.id === t.id).status }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const { base, dir, t, fp } = buildItFixture("build-declared");
    fs.writeFileSync(fp, fs.readFileSync(fp, "utf8").replace(/^declared:.*$/m, "declared: blocked"));
    const routeBlocked = cliB(base, "--tasks", dir, "--route");
    check("--route: a needs-decision row on a task that declares `blocked` is still named as waiting on a decision — the halt IS the question",
      () => waits(routeBlocked.stdout) && !/nothing there is waiting to be routed/.test(routeBlocked.stdout || ""),
      () => routeBlocked.stdout);
    build(dir, { rowRef: { taskId: t.id, n: "1" } });
    const back = readTaskDir(dir).find((x) => x.id === t.id);
    check("--decide --build: a `declared: blocked` that raised the question is retired with the answer, so the task reads `todo`, not halted",
      () => back.declared === "" && back.status === "todo", () => ({ declared: back.declared, status: back.status }));
    fs.rmSync(base, { recursive: true, force: true });
  }

  {
    const { base, dir, t, fp } = buildItFixture("build-declared-notes");
    fs.writeFileSync(fp, fs.readFileSync(fp, "utf8").replace(/^declared:.*$/m, "declared: blocked").trimEnd() + "\n\nstand outage: the stand was unreachable\n");
    const cli = cliB(base, "--tasks", dir, "--decide", "D5", "--build", "--row", `${t.id}:1`);
    check("CLI `--decide --build`: a `declared: blocked` whose cause is recorded only in `## Notes` is cleared with a message that points at the Notes instead of claiming the halt was this question",
      () => cli.status === 0 && /retired the `declared: blocked` of/.test(cli.stdout || "") && /check the task's `## Notes`/.test(cli.stdout || "")
        && !/the halt was this question/.test(cli.stdout || ""),
      () => ({ status: cli.status, stdout: cli.stdout, stderr: cli.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const { base, dir, t, fp } = buildItFixture("build-declared-kept");
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 2, NOT_BUILT_BLOCKED).replace(/^declared:.*$/m, "declared: blocked"));
    const cli = cliB(base, "--tasks", dir, "--decide", "D5", "--build", "--row", `${t.id}:1`);
    const res = { keptHalts: [t.file], clearedHalts: [] };
    const back = readTaskDir(dir).find((x) => x.id === t.id);
    check("CLI `--decide --build`: a kept halt is REPORTED — the output names the `declared: blocked` it kept",
      () => cli.status === 0 && (cli.stdout || "").includes("kept the `declared: blocked` of") && (cli.stdout || "").includes(t.file)
        && !/retired the `declared: blocked`/.test(cli.stdout || ""),
      () => ({ status: cli.status, stdout: cli.stdout, stderr: cli.stderr }));
    check("--decide --build: a `declared: blocked` that another row of the task still backs is KEPT — the reopen answers one row's question, not the task's halt",
      () => back.declared === "blocked" && back.status === "blocked"
        && (res.keptHalts || []).includes(t.file) && !(res.clearedHalts || []).length,
      () => ({ declared: back.declared, status: back.status }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const { base, dir, t } = buildItFixture("build-drift-said");
    const fpD = taskFilePath(dir, t.id);
    fs.writeFileSync(fpD, fs.readFileSync(fpD, "utf8").replace(/^rowsDigest:.*$/m, "rowsDigest: stale0000"));
    const cli = cliB(base, "--tasks", dir, "--decide", "D5", "--build", "--row", `${t.id}:1`);
    check("CLI `--decide --build`: a drift warning the reopen clears is REPORTED, not dropped silently",
      () => cli.status === 0 && /cleared .*drift warning/.test(cli.stdout || "") && (cli.stdout || "").includes(t.file),
      () => ({ status: cli.status, stdout: cli.stdout, stderr: cli.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }

  // ---- refusals and skips ---------------------------------------------------------------------------
  {
    const { base, dir, t, fp } = buildItFixture("build-guard");
    const before = fs.readFileSync(fp, "utf8");
    const bad = build(dir, { decision: "D999", rowRef: { taskId: t.id, n: "1" } });
    check("--decide D999 --build: an unknown D<N> is refused with the same message as --decide and the folder is unchanged",
      () => bad.refused && bad.problems?.some((p) => /D999.*does not resolve/.test(p)) && fs.readFileSync(fp, "utf8") === before,
      () => bad);
    const built = build(dir, { rowRef: { taskId: t.id, n: "2" } });
    check("--decide --build: a built row is skipped with a reason, and a call that touches nothing is refused",
      () => built.refused && built.skipped?.some((s) => s.n === 2 && /already built/.test(s.why)),
      () => built);
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 2, NOT_BUILT_BLOCKED));
    const blocked = build(dir, { rowRef: { taskId: t.id, n: "2" } });
    check("--decide --build: a `not-built — blocked` row is skipped — only a needs-decision row is a question a build-it answer can settle",
      () => blocked.refused && blocked.skipped?.some((s) => s.n === 2 && /needs-decision/.test(s.why)), () => blocked);
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 2, "built"));
    applyDecision(dir, RUN, { ...BO, decision: "D5", mode: "wont-do", decisions: BUILD_DECISIONS, rowRef: { taskId: t.id, n: "1" } });
    const decided = build(dir, { rowRef: { taskId: t.id, n: "1" } });
    check("--decide --build: a row already decided (wont-do) is skipped with a reason and left as decided",
      () => decided.refused && decided.skipped?.some((s) => s.n === 1 && /already decided/.test(s.why))
        && rowOf(dir, t.id, 1).outcomeKind === "wont-do",
      () => decided);
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const { base, dir, t } = buildItFixture("build-task");
    const all = build(dir, { taskId: t.id });
    const back = readTaskDir(dir).find((x) => x.id === t.id);
    check("--decide --build --task: reopens only the needs-decision row of the task and reports the built ones as skipped",
      () => !all.refused && all.touched.length === 1 && all.skipped.length === t.rows.length - 1
        && back.rows[0].outcomeKind === null && back.rows.slice(1).every((r) => r.outcomeKind === "built"),
      () => ({ touched: all.touched?.length, skipped: all.skipped?.length, problems: all.problems }));
    fs.rmSync(base, { recursive: true, force: true });
  }

  {
    const { base, dir, t, fp } = buildItFixture("build-bypass");
    build(dir, { rowRef: { taskId: t.id, n: "1" } });
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 1, "wont-do — x (D5)"));
    const set = syncTaskDir(dir, RUN, { ...BO, now: AT(902) });
    const key = verifyRowKey(t.pageKey, t.rows[0].label);
    check("a build-it entry is not a closure: a `wont-do` typed by hand into the re-opened cell is named on Attention and does not hide the row from `--verify`",
      () => /but the row is NOT in/.test(readIndex(dir))
        && !decidedRowKeys(set).has(key),
      () => readIndex(dir).slice(readIndex(dir).indexOf("## Attention")).split("\n").slice(0, 8));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // A build-it entry writes no closure: a `wont-do` typed by hand into the reopened cell leaves the task
    // outside the decided-descope exemption, so the dispatch audit still asks for a builder's record.
    const descopeFixture = (label, rowOneDecision) => {
      const base = tmp(label);
      const dir = path.join(base, "build-tasks");
      fs.writeFileSync(path.join(base, "decisions.md"), "## D5 — build the typed forms\n## D6 — drop the rest\n");
      const decisions = new Map([["D5", "build the typed forms"], ["D6", "drop the rest"]]);
      syncTaskDir(dir, RUN, BO);
      const t = readTaskDir(dir).filter((x) => x.rows.length >= 2 && x.origin === "engine" && x.kind !== "repair"
        && !x.rows.some((r) => r.na) && !(x.dependsOn || []).length).sort((a, b) => a.order - b.order)[0];
      const fp = taskFilePath(dir, t.id);
      let txt = fs.readFileSync(fp, "utf8");
      for (let i = 1; i <= t.rows.length; i++) txt = setOutcome(txt, i, NEEDS_DECISION);
      fs.writeFileSync(fp, txt);
      syncTaskDir(dir, RUN, { ...BO, now: AT(900) });
      const answer = (n, mode, decision) => applyDecision(dir, RUN, { ...BO, decision, mode, decisions, rowRef: { taskId: t.id, n: String(n) } });
      answer(1, rowOneDecision, "D5");
      for (let i = 2; i <= t.rows.length; i++) answer(i, "wont-do", "D6");
      fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 1, "wont-do — x (D5)"));
      syncTaskDir(dir, RUN, { ...BO, now: AT(902) });
      return { base, dir, t };
    };
    const decided = descopeFixture("build-descope-decided", "wont-do");
    check("a task whose every row a person closed with `--decide wont-do` is decided descope: the dispatch audit asks for no builder record",
      () => !dispatchAudit(readTaskDir(decided.dir), decided.dir).never.some((x) => x.id === decided.t.id),
      () => dispatchAudit(readTaskDir(decided.dir), decided.dir).never.map((x) => x.id));
    fs.rmSync(decided.base, { recursive: true, force: true });
    const viaBuild = descopeFixture("build-descope-build", "build");
    check("a build-it entry is no closure for the task: with every cell `wont-do` and row 1 typed by hand over a `--decide --build` entry, the dispatch audit still flags the task as never dispatched",
      () => dispatchAudit(readTaskDir(viaBuild.dir), viaBuild.dir).never.some((x) => x.id === viaBuild.t.id),
      () => dispatchAudit(readTaskDir(viaBuild.dir), viaBuild.dir).never.map((x) => x.id));
    fs.rmSync(viaBuild.base, { recursive: true, force: true });
  }
  {
    // A repair round whose every cell reads `wont-do` is a decided round, and spends no attempt, only when each
    // cell is closed by a `--decide` entry. A build-it entry with a hand-typed cell is an attempt.
    const capFixture = (label, mode) => {
      const base = tmp(label);
      const dir = path.join(base, "build-tasks");
      fs.writeFileSync(path.join(base, "decisions.md"), "## D13 — descope the handlers\n");
      const decisions = new Map([["D13", "descope the handlers"]]);
      syncTaskDir(dir, RUN, OPTS);
      let res = null;
      for (let r = 1; r <= REPAIR_ROUND_CAP + 1; r++) {
        res = syncRepairDir(dir, RUN, VERIFY_PAGES, OPTS);
        const rt = res.written.find((x) => x.cause === "missing:handlers");
        if (!rt || r > REPAIR_ROUND_CAP) break;
        const fpR = taskFilePath(dir, rt.id);
        const rows = readTaskDir(dir).find((x) => x.id === rt.id).rows.length;
        const fill = (word) => {
          let txt = fs.readFileSync(fpR, "utf8");
          for (let i = 1; i <= rows; i++) txt = setOutcome(txt, i, word);
          fs.writeFileSync(fpR, txt);
        };
        if (mode === "build") {
          fill(NEEDS_DECISION);
          applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "build", decisions, taskId: rt.id });
          fill("wont-do — x (D13)");
        } else {
          applyDecision(dir, RUN, { ...OPTS, decision: "D13", mode: "wont-do", decisions, taskId: rt.id });
        }
      }
      fs.rmSync(base, { recursive: true, force: true });
      return res;
    };
    const byDecision = capFixture("build-cap-decided", "wont-do");
    check(`${REPAIR_ROUND_CAP} repair rounds closed by \`--decide wont-do\` spend no attempt: the next round for the cause is still written`,
      () => byDecision.written.some((x) => x.cause === "missing:handlers") && !byDecision.parked.some((p) => p.cause === "missing:handlers"),
      () => ({ written: byDecision.written.map((x) => x.cause), parked: byDecision.parked.map((p) => p.cause) }));
    const byBuild = capFixture("build-cap-build", "build");
    check(`${REPAIR_ROUND_CAP} repair rounds each reopened through \`--decide --build\` and typed \`wont-do\` by hand are attempts: the cause is parked and no further round is written`,
      () => byBuild.parked.some((p) => p.cause === "missing:handlers") && !byBuild.written.some((x) => x.cause === "missing:handlers"),
      () => ({ written: byBuild.written.map((x) => x.cause), parked: byBuild.parked.map((p) => p.cause) }));
  }
  {
    // An adopted body (a repair task) is written in place, not re-rendered.
    const { base, dir, rep } = repairMirrorFixture("build-adopted", "D5", "build the typed forms");
    const fpR = taskFilePath(dir, rep.id);
    fs.writeFileSync(fpR, setOutcome(fs.readFileSync(fpR, "utf8"), 1, NEEDS_DECISION));
    const res = build(dir, { taskBudget: OPTS.taskBudget, rowRef: { taskId: rep.id, n: "1" } });
    const back = readTaskDir(dir).find((x) => x.id === rep.id);
    const meta = parseTaskFile(fs.readFileSync(fpR, "utf8")).meta;
    check("--decide --build: a repair task's needs-decision row is re-opened in place — cell cleared, `decisions:` written, task back to `todo`",
      () => !res.refused && back.rows[0].outcomeKind === null && String(meta.decisions).trim() === "1:D5!" && back.status === "todo",
      () => ({ res: res.problems, kinds: back.rows.map((r) => r.outcomeKind), decisions: meta.decisions, status: back.status }));
    const rev = revokeDecision(dir, RUN, { ...OPTS, decision: "D5" });
    const again = readTaskDir(dir).find((x) => x.id === rep.id);
    check("--revoke D5: withdrawing a build-it entry on a repair task puts the question back in place and drops the entry",
      () => !rev.refused && again.rows[0].outcomeCause === "needs-decision"
        && String(parseTaskFile(fs.readFileSync(fpR, "utf8")).meta.decisions || "").trim() === "",
      () => ({ rev: rev.problems, cell: again.rows[0].outcome }));
    fs.rmSync(base, { recursive: true, force: true });
  }

  // ---- --revoke -------------------------------------------------------------------------------------
  {
    const { base, dir, t, fp } = buildItFixture("build-revoke");
    build(dir, { rowRef: { taskId: t.id, n: "1" } });
    const snapshot = () => Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith(".md") && f !== TASK_INDEX_FILE && f !== path.basename(fp))
      .map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8")]));
    const othersBefore = snapshot();
    const rev = revokeDecision(dir, RUN, { ...BO, decision: "D5" });
    const othersAfter = snapshot();
    const back = readTaskDir(dir).find((x) => x.id === t.id);
    const meta = parseTaskFile(fs.readFileSync(fp, "utf8")).meta;
    check("--revoke D5: every other task file is byte-for-byte unchanged",
      () => Object.keys(othersBefore).length > 0 && JSON.stringify(othersBefore) === JSON.stringify(othersAfter),
      () => Object.keys(othersBefore).filter((f) => othersBefore[f] !== othersAfter[f]));
    check("--revoke D5: a build-it entry is withdrawn — the row is a question again, the entry is gone, the task computes partial and no warning is raised",
      () => !rev.refused && rev.cleared.length === 1 && back.rows[0].outcomeCause === "needs-decision"
        && String(meta.decisions || "").trim() === "" && back.status === "partial" && !back.statusEdited
        && !/edited after the engine wrote it/.test(readIndex(dir)),
      () => ({ rev: { cleared: rev.cleared?.length, skipped: rev.skipped }, kinds: back.rows.map((r) => r.outcome), decisions: meta.decisions, status: back.status }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const { base, dir, t, fp } = buildItFixture("build-revoke-started");
    build(dir, { rowRef: { taskId: t.id, n: "1" } });
    startTask(dir, t.id, RUN, { ...BO, dispatchToken: "tok-started" }, null, AT(902));
    const mid = readTaskDir(dir).find((x) => x.id === t.id);
    const rev = revokeDecision(dir, RUN, { ...BO, decision: "D5" });
    const back = readTaskDir(dir).find((x) => x.id === t.id);
    check("--revoke D5: withdrawing a build-it entry on a task a builder is running drops only the entry — the cell stays blank for the builder, the task stays in-progress, the live clock is kept, and the withdrawal is reported with its reason",
      () => mid.status === "in-progress" && !rev.refused && rev.cleared.length === 0
        && rev.skipped.some((x) => x.withdrawn && x.n === 1 && /in-progress/.test(x.why))
        && back.rows[0].outcomeKind === null && back.rows[0].outcome === "" && back.status === "in-progress" && !back.statusEdited
        && readTimingsFile(dir).running[t.id]?.token === "tok-started"
        && String(parseTaskFile(fs.readFileSync(fp, "utf8")).meta.decisions || "").trim() === ""
        && !/edited after the engine wrote it|OLDER set|CHANGED since/.test(readIndex(dir)),
      () => ({ mid: mid.status, rev: rev.refused ? rev.problems : rev.cleared?.length, skipped: rev.skipped?.map((x) => x.why), back: back.status, cell: back.rows[0].outcome }));
    const cliStarted = (() => {
      const f = buildItFixture("build-revoke-started-cli");
      build(f.dir, { rowRef: { taskId: f.t.id, n: "1" } });
      startTask(f.dir, f.t.id, RUN, { ...BO, dispatchToken: "tok-started" }, null, AT(902));
      const out = cliB(f.base, "--tasks", f.dir, "--revoke", "D5");
      fs.rmSync(f.base, { recursive: true, force: true });
      return out;
    })();
    check("CLI `--revoke D5` over a build-it entry of a running task: exits 0 and opens with `withdrew 1 build-it entry`, naming the task as in-progress",
      () => cliStarted.status === 0 && (cliStarted.stdout || "").startsWith("migrate.mjs: withdrew 1 build-it entry under D5") && /in-progress/.test(cliStarted.stdout || ""),
      () => ({ status: cliStarted.status, stdout: cliStarted.stdout, stderr: cliStarted.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const { base, dir, t, fp } = buildItFixture("build-revoke-built-cli");
    build(dir, { rowRef: { taskId: t.id, n: "1" } });
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 1, "built"));
    const cli = cliB(base, "--tasks", dir, "--revoke", "D5");
    check("CLI `--revoke D5`: over a build-it entry whose row a builder has since built, exits 0 and opens with `withdrew 1 build-it entry`, never with the no-op text",
      () => cli.status === 0 && (cli.stdout || "").startsWith("migrate.mjs: withdrew 1 build-it entry under D5") && !/nothing to revoke/.test(cli.stdout || ""),
      () => ({ status: cli.status, stdout: cli.stdout, stderr: cli.stderr }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const { base, dir, t, fp } = buildItFixture("build-revoke-built");
    build(dir, { rowRef: { taskId: t.id, n: "1" } });
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 1, "built"));
    const rev = revokeDecision(dir, RUN, { ...BO, decision: "D5" });
    const back = readTaskDir(dir).find((x) => x.id === t.id);
    check("--revoke D5: once a builder has built the reopened row, revoking drops the entry and leaves the builder's `built` record alone",
      () => !rev.refused && back.rows[0].outcomeKind === "built"
        && String(parseTaskFile(fs.readFileSync(fp, "utf8")).meta.decisions || "").trim() === "",
      () => ({ rev: { cleared: rev.cleared?.length, skipped: rev.skipped }, kinds: back.rows.map((r) => r.outcomeKind) }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const { base, dir, t, fp } = buildItFixture("build-reraised");
    build(dir, { rowRef: { taskId: t.id, n: "1" } });
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 1, NEEDS_DECISION));
    const route = cliB(base, "--tasks", dir, "--route");
    check("a build-it row the builder raises again as needs-decision is an open question again — `--route` names it rather than reading the old entry as an answer",
      () => waits(route.stdout) && (route.stdout || "").includes(t.file), () => route.stdout);
    fs.rmSync(base, { recursive: true, force: true });
  }

  {
    // A row a builder recorded while its task is still running is not reopened: the reopen resets the task to
    // `todo`, and `--start` could then dispatch a second agent onto the page the first one is writing.
    const base = tmp("build-inflight");
    const dir = path.join(base, "build-tasks");
    syncTaskDir(dir, RUN, BO);
    const t = readTaskDir(dir).filter((x) => x.rows.length >= 2 && x.origin === "engine" && x.kind !== "repair"
      && !x.rows.some((r) => r.na) && !(x.dependsOn || []).length).sort((a, b) => a.order - b.order)[0];
    const fp = taskFilePath(dir, t.id);
    const live = startTask(dir, t.id, RUN, { ...BO, dispatchToken: "tok-live" }, null, AT(800));
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 1, NEEDS_DECISION));
    syncTaskDir(dir, RUN, { ...BO, now: AT(801) });
    const before = fs.readFileSync(fp, "utf8");
    check("fixture (--build): the task is in-progress and one of its rows is recorded needs-decision",
      () => !!live.started && readTaskDir(dir).find((x) => x.id === t.id).status === "in-progress"
        && rowOf(dir, t.id, 1).outcomeCause === "needs-decision",
      () => ({ started: Object.keys(live), status: readTaskDir(dir).find((x) => x.id === t.id).status }));
    const res = build(dir, { rowRef: { taskId: t.id, n: "1" } });
    check("--decide --build: a needs-decision row of a task that is still in-progress is skipped with the reason, the task stays in-progress and its file is byte-identical",
      () => res.refused && res.skipped?.some((x) => x.n === 1 && /in-progress/.test(x.why) && /second agent/.test(x.why))
        && readTaskDir(dir).find((x) => x.id === t.id).status === "in-progress" && fs.readFileSync(fp, "utf8") === before,
      () => ({ refused: res.refused, skipped: res.skipped?.map((x) => x.why), status: readTaskDir(dir).find((x) => x.id === t.id).status }));
    const route = cliB(base, "--tasks", dir, "--route");
    const routeHead = (route.stdout || "").split("--- progress")[0];
    check("--route: a needs-decision row of a task that is still in-progress is named as a question on a task that has not closed, with its status; no repair task is claimed and none is written",
      () => (route.stdout || "").includes(t.file) && routeHead.includes(`(${t.id}:1)`) && /has not closed yet/.test(routeHead)
        && routeHead.includes("(task in-progress)") && !/already has a repair task/.test(routeHead)
        && !/nothing there is waiting to be routed/.test(routeHead) && !waits(routeHead) && !/wrote \d+ repair task/.test(routeHead)
        && readTaskDir(dir).some((x) => x.kind === "repair") === false,
      () => route.stdout);
    const offered = startableTasks(syncTaskDir(dir, RUN, { ...BO, now: AT(802) }), dir).startable.map((x) => x.id);
    check("--next: the skipped task is not offered for dispatch while it is still in-progress",
      () => !offered.includes(t.id), () => offered);
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // A needs-decision row on a task nobody has dispatched is a question on a task that has not closed.
    const base = tmp("build-inflight-todo");
    const dir = path.join(base, "build-tasks");
    syncTaskDir(dir, RUN, BO);
    const t = readTaskDir(dir).filter((x) => x.rows.length >= 2 && x.origin === "engine" && x.kind !== "repair"
      && !x.rows.some((r) => r.na) && !(x.dependsOn || []).length).sort((a, b) => a.order - b.order)[0];
    const fp = taskFilePath(dir, t.id);
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 1, NEEDS_DECISION));
    syncTaskDir(dir, RUN, { ...BO, now: AT(801) });
    const status = readTaskDir(dir).find((x) => x.id === t.id).status;
    const route = cliB(base, "--tasks", dir, "--route");
    const routeHead = (route.stdout || "").split("--- progress")[0];
    check("--route: a needs-decision row of a task that is not closed (todo or in-progress) is named as a question on a task that has not closed and never as having a repair task",
      () => ["todo", "in-progress"].includes(status) && routeHead.includes(`(${t.id}:1)`) && /has not closed yet/.test(routeHead)
        && routeHead.includes(`(task ${status})`) && !/already has a repair task/.test(routeHead) && !/nothing there is waiting to be routed/.test(routeHead),
      () => ({ status, head: routeHead }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // `--pages` addresses every task of the page: each needs-decision row on it reopens and resets its task,
    // and a task on another page is not touched.
    const base = tmp("build-pages");
    const dir = path.join(base, "build-tasks");
    syncTaskDir(dir, RUN5, OPTS5);
    for (const t of [...buildTaskSet(RUN5, OPTS5).tasks].sort((x, y) => x.order - y.order)) runTask(dir, t.id, RUN5, OPTS5, t.order * 2);
    const eligible = readTaskDir(dir).filter((x) => x.rows.length >= 2 && !x.rows.some((r) => r.na));
    const onPage = eligible.filter((x) => x.pageKey === "main").slice(0, 2);
    const other = eligible.find((x) => x.pageKey === "child:C1");
    for (const x of [...onPage, other]) {
      const f = taskFilePath(dir, x.id);
      fs.writeFileSync(f, setOutcome(fs.readFileSync(f, "utf8"), 1, NEEDS_DECISION));
    }
    syncTaskDir(dir, RUN5, { ...OPTS5, decisions: BUILD_DECISIONS, now: AT(903) });
    const otherPath = taskFilePath(dir, other.id);
    const otherBefore = fs.readFileSync(otherPath, "utf8");
    const res = applyDecision(dir, RUN5, { ...OPTS5, decision: "D5", mode: "build", decisions: BUILD_DECISIONS, pages: ["main"] });
    const after = (x) => readTaskDir(dir).find((y) => y.id === x.id);
    check("--decide --build --pages: every needs-decision row on the page reopens, each of its tasks is `todo`, and a task on another page is byte-identical",
      () => onPage.length === 2 && !res.refused && res.touched.length === 2
        && onPage.every((x) => after(x).rows[0].outcomeKind === null && after(x).status === "todo"
          && after(x).rows.slice(1).every((r) => r.outcomeKind === "built"))
        && fs.readFileSync(otherPath, "utf8") === otherBefore && after(other).rows[0].outcomeCause === "needs-decision",
      () => ({ onPage: onPage.map((x) => x.id), other: other.id, refused: res.refused, problems: res.problems, touched: res.touched?.length }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // One D<N> holding a build-it entry and a decided row: revoking withdraws the entry and clears the cell.
    const { base, dir, t, fp } = buildItFixture("build-revoke-mixed");
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 2, NEEDS_DECISION));
    build(dir, { rowRef: { taskId: t.id, n: "1" } });
    applyDecision(dir, RUN, { ...BO, decision: "D5", mode: "wont-do", decisions: BUILD_DECISIONS, rowRef: { taskId: t.id, n: "2" } });
    const mid = parseTaskFile(fs.readFileSync(fp, "utf8")).meta;
    const rev = revokeDecision(dir, RUN, { ...BO, decision: "D5" });
    const back = readTaskDir(dir).find((x) => x.id === t.id);
    check("--revoke D5: one D<N> holding a build-it entry and a wont-do row drops both `decisions:` entries, puts the reopened row back as a question and clears the decided cell",
      () => /1:D5!/.test(String(mid.decisions)) && /2:D5/.test(String(mid.decisions)) && !rev.refused
        && String(parseTaskFile(fs.readFileSync(fp, "utf8")).meta.decisions || "").trim() === ""
        && back.rows[0].outcomeCause === "needs-decision" && back.rows[1].outcomeKind === null && !back.statusEdited,
      () => ({ mid: mid.decisions, cleared: rev.cleared?.length, skipped: rev.skipped, cells: back.rows.map((r) => r.outcome) }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // A withdrawn build-it entry and a decided cell that stays in force under one D<N>: the withdrawal is
    // persisted and reported as such, and only the cell still in force fails the run.
    const { base, dir, t, fp } = buildItFixture("build-revoke-mixed-cli");
    fs.writeFileSync(fp, setOutcome(fs.readFileSync(fp, "utf8"), 2, NEEDS_DECISION));
    build(dir, { rowRef: { taskId: t.id, n: "1" } });
    applyDecision(dir, RUN, { ...BO, decision: "D5", mode: "wont-do", decisions: BUILD_DECISIONS, rowRef: { taskId: t.id, n: "2" } });
    fs.writeFileSync(fp, setOutcome(setOutcome(fs.readFileSync(fp, "utf8"), 1, "built"), 2, "built"));
    const cli = cliB(base, "--tasks", dir, "--revoke", "D5");
    const left = String(parseTaskFile(fs.readFileSync(fp, "utf8")).meta.decisions || "").trim();
    check("CLI `--revoke D5` over a withdrawn build-it entry and a cell still in force: exits 1, opens by reporting the withdrawal rather than `nothing revoked`, lists the withdrawn entry and the skipped cell separately, and the folder keeps only the entry still in force",
      () => cli.status === 1 && (cli.stderr || "").startsWith("migrate.mjs: withdrew 1 build-it entry under D5") && !/nothing revoked/.test(cli.stderr || "")
        && /withdrawn .* row 1/.test(cli.stderr || "")
        && /skipped .* row 2/.test(cli.stderr || "") && left === "2:D5",
      () => ({ status: cli.status, stderr: cli.stderr, left }));
    fs.rmSync(base, { recursive: true, force: true });
  }

  // ---- CLI wiring ---------------------------------------------------------------------------------------
  {
    const { base, dir, t } = buildItFixture("build-cli");
    const ok = cliB(base, "--tasks", dir, "--decide", "D5", "--build", "--row", `${t.id}:1`);
    check("CLI `--decide D5 --build --row <task>:<n>`: exits 0, says which row it reopened, and reads back as a startable task",
      () => ok.status === 0 && /reopened 1 row/.test(ok.stdout || "") && readTaskDir(dir).find((x) => x.id === t.id).status === "todo",
      () => ({ status: ok.status, stdout: ok.stdout, stderr: ok.stderr }));
    const noRows = cliB(base, "--tasks", dir, "--decide", "D5", "--build", "--row", `${t.id}:1`);
    check("CLI `--decide --build` over a row with nothing to reopen exits 1 and names why",
      () => noRows.status === 1 && /reopened no rows/.test(noRows.stderr || "") && /not a `needs-decision` row/.test(noRows.stderr || ""),
      () => ({ status: noRows.status, stderr: noRows.stderr }));
    for (const [why, args] of [
      ["`--build` names no D<N>", ["--build", "--row", `${t.id}:1`]],
      ["`--build` and `--wont-do` are two answers to one question", ["--decide", "D5", "--build", "--wont-do", "--row", `${t.id}:1`]],
      ["`--build` and `--postponed` are two answers to one question", ["--decide", "D5", "--build", "--postponed", "--to", "ENG-1", "--row", `${t.id}:1`]],
      ["`--build` reopens rows, it does not go anywhere", ["--decide", "D5", "--build", "--to", "ENG-1", "--row", `${t.id}:1`]],
      ["`--build` does not go with `--revoke`", ["--revoke", "D5", "--build"]],
    ]) {
      const r = cliB(base, "--tasks", dir, ...args);
      check(`CLI: \`--build\` is REFUSED, not ignored — ${why}`, () => r.status === 1 && /--build/.test(r.stderr || ""),
        () => ({ status: r.status, stderr: (r.stderr || "").slice(0, 300) }));
    }
    fs.rmSync(base, { recursive: true, force: true });
  }
  check("prompts: no engine text tells the reader to edit a task file to build a needs-decision row",
    () => !/re-open it: clear its `Outcome` cell/.test(fs.readFileSync(MIGRATE, "utf8"))
      && !/re-opening it to build it/.test(fs.readFileSync(MIGRATE, "utf8")));
  check("prompts: no progress or Attention text tells the reader to route a needs-decision row once a decision exists",
    () => !/route it once that decision exists/.test(fs.readFileSync(path.join(path.dirname(MIGRATE), "tasks.mjs"), "utf8"))
      && !/route it once that decision exists/.test(fs.readFileSync(MIGRATE, "utf8")));
}

// Per-item field / related-list rows weigh nothing: the Layout row that places an item carries its build weight.
{
  const isFieldRow = (r) => r.label.startsWith("Field `");
  const itemTasks = (set) => set.tasks.filter((t) => t.rows.some(isFieldRow) && t.pageKey === "main");
  const fieldRows = (set) => itemTasks(set).flatMap((t) => t.rows.filter(isFieldRow));
  check("weight: a page's per-field rows pack as the one aggregate row did — the bulk page's field rows sit in ONE task, and one more field adds no task",
    () => fieldRows(SET5).length >= 40 && itemTasks(SET5).length === 1 && SET5.tasks.length === SET6.tasks.length,
    () => ({ fieldRows: fieldRows(SET5).length, tasks: itemTasks(SET5).map((t) => [t.id, t.rows.length]), set5: SET5.tasks.length, set6: SET6.tasks.length }));
  check("weight (anti-vacuity): the bulk fixture really carries 40+ per-field rows, each with an item check, in the plan and in the cut",
    () => SET5.tasks.flatMap((t) => t.rows).filter(isFieldRow).length >= 40
      && checklistGroups(RUN5, OPTS5).flatMap((g) => g.rows).filter((r) => r.vk?.item).length >= 40);
}

console.log("\n===== deliverable status: a planning decision closes its row before dispatch =====");
// The task row carrying `label` in the folder, with its `decisions:` entry; null when no task holds it.
const locateRow = (dir, label) => {
  for (const t of readTaskDir(dir)) {
    const i = t.rows.findIndex((r) => r.label === label);
    if (i >= 0) return { t, i, r: t.rows[i], d: (t.decisions instanceof Map ? t.decisions : parseDecisionsMap(t.decisions)).get(i + 1) ?? null };
  }
  return null;
};
{
  const stBody = `define("MPage",[],function(){return{entitySchemaName:"M",attributes:{"Dept":{dataValueType:Terrasoft.DataValueType.LOOKUP,type:Terrasoft.ViewModelColumnType.VIRTUAL_COLUMN}},details:{R1:{schemaName:"R1D",entitySchemaName:"C1",filter:{detailColumn:"m",masterColumn:"Id"}},R2:{schemaName:"R2D",entitySchemaName:"C2",filter:{detailColumn:"m",masterColumn:"Id"}}},diff:[{operation:"insert",name:"T",parentName:"Tabs",values:{itemType:15,isTab:true}},{operation:"insert",name:"R1",parentName:"T",values:{itemType:2}},{operation:"insert",name:"R2",parentName:"T",values:{itemType:2}},{operation:"insert",name:"MainF",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"MainF"}},{operation:"insert",name:"MainG",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"MainG"}},{operation:"insert",name:"PrintButton",parentName:"ProfileContainer",propertyName:"items",values:{}},{operation:"insert",name:"ProcessButton",parentName:"ProfileContainer",propertyName:"items",values:{}}],methods:{onA:function(){return this.get("x");},onB:function(){return this.get("y");}}};});`;
  const PRINTABLE = { resolved: true, present: true, names: ["Invoice"] };
  const stManifest = (deliverableStatus, extra = {}) => ({ ...manifestOf(), schemas: [{ pkg: "P", body: stBody }],
    detailSchemas: { R1D: { entity: "C1", columns: ["Number"], editPage: false }, R2D: { entity: "C2", columns: ["Number"], editPage: false } }, childPageSchemas: {},
    signals: { ...manifestOf().signals, printables: PRINTABLE }, deliverableStatus, ...extra });
  const DEC = new Map([["D3", "not carried over"], ["D6", "replaced by the portal"]]);
  const DEC_MD = "## D3 — not carried over\n\n## D6 — replaced by the portal\n";
  const WONT = (d) => ({ status: "wont-do", decision: d });
  const T1_STATUS = { "main#field:MainG": WONT("D3"), "main#related-list:R2D": WONT("D3"), "main#method:onB": WONT("D6"), "main#card-action:Print": WONT("D6") };
  const LABELS = { "main#field:MainG": "Field `MainG`", "main#related-list:R2D": "Related list `R2D`",
    "main#method:onB": "Handler — `onB`", "main#card-action:Print": "Card action — Print" };
  const M1 = stManifest(T1_STATUS);
  const RUN_ST = runMigration(M1, { decisions: DEC });
  const OPTS_ST = { ...optsOf(M1), decisions: DEC };
  const cut = (label, run, opts, split = null) => {
    const base = tmp(label);
    const dir = path.join(base, "build-tasks");
    const set = syncTaskDir(dir, run, opts, split);
    return { base, dir, set };
  };
  {
    const { base, dir, set } = cut("status-cut", RUN_ST, OPTS_ST);
    const disk = readTaskDir(dir);
    const find = (label) => { for (const t of disk) { const i = t.rows.findIndex((r) => r.label === label && t.pageKey === "main"); if (i >= 0) return { t, i, r: t.rows[i] }; } return null; };
    const mapOf = (x) => (x?.t?.decisions instanceof Map ? x.t.decisions : parseDecisionsMap(x?.t?.decisions));
    const got = Object.entries(T1_STATUS).map(([k, st]) => ({ k, st, x: find(LABELS[k]) }));
    check("T1: a manifest status closes a field, a related-list, a method and a card-action row at the cut — `wont-do — <title> (D<N>)` with its `decisions:` entry marked `D<N>=`",
      () => RUN_ST.statusIssues.length === 0 && !set.refused && got.every(({ st, x }) => x?.r.outcomeKind === "wont-do"
        && x.r.outcome === `wont-do — ${DEC.get(st.decision)} (${st.decision})` && mapOf(x).get(x.i + 1) === `${st.decision}=`),
      () => ({ issues: RUN_ST.statusIssues, refused: set.problems, got: got.map(({ k, x }) => [k, x?.r?.outcome, x && mapOf(x).get(x.i + 1)]) }));
    const onA = find("Handler — `onA`"), proc = find("Card action — Process");
    const mainF = find("Field `MainF`"), r1 = find("Related list `R1D`");
    check("T1: the dropped field's and related list's siblings stay open, as does an unaddressed method; the Process row the stand check found nothing behind arrives `not-applicable`",
      () => onA && !onA.r.outcomeKind && mainF && !mainF.r.outcomeKind && r1 && !r1.r.outcomeKind && proc?.r.outcomeKind === "not-applicable",
      () => ({ onA: onA?.r, mainF: mainF?.r, r1: r1?.r, proc: proc?.r }));
    const snap = () => fs.readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => fs.readFileSync(path.join(dir, f), "utf8"));
    const first = snap();
    syncTaskDir(dir, RUN_ST, OPTS_ST);
    check("T1: a second cut over the same folder writes nothing new", () => JSON.stringify(first) === JSON.stringify(snap()));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // The cut reconciles the cells it wrote: a removed entry or `build` reopens the row, another D<N> rewrites it,
    // and a `--decide` cell or an unmarked entry is never touched.
    // The two handlers get a task of their own, so a cleared cell has a closed task to reopen.
    const handlers = new Set(["Handler — `onA`", "Handler — `onB`"]);
    const groupEntry = (g) => (g.pageKey === "main" ? "" : `${g.pageKey}::`) + `@${g.baseTitle}`;
    const split = parseSplit(JSON.stringify({ items: [
      { id: "methods", title: "methods", pageKey: "main", writesTo: "main", rows: [...handlers] },
      { id: "page", title: "Page", pageKey: "main", writesTo: "main",
        rows: checklistGroups(RUN_ST, OPTS_ST).filter((g) => !(g.pageKey === "main" && g.rows.every((r) => handlers.has(r.label)))).map(groupEntry) },
    ] })).split;
    const { base, dir } = cut("status-reconcile", RUN_ST, OPTS_ST, split);
    const locate = (label) => locateRow(dir, label);
    const onA = locate("Handler — `onA`");
    const manual = applyDecision(dir, RUN_ST, { ...OPTS_ST, split, decision: "D3", mode: "wont-do", rowRef: { taskId: onA.t.id, n: String(onA.i + 1) } });
    const before = Object.fromEntries(Object.keys(LABELS).map((k) => [k, locate(LABELS[k])]));
    const recut = (status) => { const m = stManifest(status); return syncTaskDir(dir, runMigration(m, { decisions: DEC }), { ...optsOf(m), decisions: DEC }, split); };
    const next = { "main#related-list:R2D": { status: "build" }, "main#card-action:Print": WONT("D3") };
    const resynced = recut(next);
    const at = Object.fromEntries(Object.keys(LABELS).map((k) => [k, locate(LABELS[k])]));
    const methodTask = () => locate("Handler — `onB`")?.t;
    check("reconcile (anti-vacuity): before the re-cut every status cell carries `D<N>=` and the manual `--decide` on `onA` wrote a plain `D3`, in the task that holds `onB`",
      () => !manual.refused && Object.values(before).every((x) => /^D\d+=$/.test(x?.d || "")) && before["main#method:onB"].t.id === onA.t.id
        && before["main#method:onB"].t.status === "wont-do",
      () => ({ manual: manual.problems, before: Object.values(before).map((x) => [x?.r.label, x?.d, x?.t.status]),
      }));
    check("reconcile: a removed entry reopens its row and drops its `decisions:` entry, for a field and for a method",
      () => ["main#field:MainG", "main#method:onB"].every((k) => at[k] && !at[k].r.outcomeKind && at[k].r.outcome === "" && at[k].d === null),
      () => ["main#field:MainG", "main#method:onB"].map((k) => [k, at[k]?.r.outcome, at[k]?.d]));
    check("reconcile: an entry switched to `build` reopens its row",
      () => !at["main#related-list:R2D"].r.outcomeKind && at["main#related-list:R2D"].d === null,
      () => [at["main#related-list:R2D"]?.r.outcome, at["main#related-list:R2D"]?.d]);
    check("reconcile: an entry switched to another D<N> is rewritten under it, still marked `D<N>=`",
      () => at["main#card-action:Print"].r.outcome === "wont-do — not carried over (D3)" && at["main#card-action:Print"].d === "D3=",
      () => [at["main#card-action:Print"]?.r.outcome, at["main#card-action:Print"]?.d]);
    check("reconcile: the manual `--decide` cell survives the re-cut, and the task the cleared cell reopened is `todo` again",
      () => locate("Handler — `onA`")?.r.outcome === "wont-do — not carried over (D3)" && locate("Handler — `onA`")?.d === "D3"
        && methodTask()?.status === "todo" && resynced.tasks.find((t) => t.id === onA.t.id)?.status === "todo",
      () => ({ onA: locate("Handler — `onA`")?.r.outcome, status: methodTask()?.status }));
    const snap = () => fs.readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => fs.readFileSync(path.join(dir, f), "utf8"));
    const settled = snap();
    recut(next);
    check("reconcile: a second re-cut with the same statuses writes nothing new", () => JSON.stringify(settled) === JSON.stringify(snap()));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const { base, dir } = cut("status-reconcile-unmarked", RUN_ST, OPTS_ST);
    for (const f of fs.readdirSync(dir).filter((x) => x.startsWith("task-"))) {
      const file = path.join(dir, f);
      fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/^decisions: .*$/m, (l) => l.replaceAll("=", "")));
    }
    const m = stManifest(undefined);
    syncTaskDir(dir, runMigration(m, { decisions: DEC }), { ...optsOf(m), decisions: DEC });
    const rows = readTaskDir(dir).flatMap((t) => t.rows.map((r, i) => ({ r, d: (t.decisions instanceof Map ? t.decisions : parseDecisionsMap(t.decisions)).get(i + 1) ?? null })));
    const kept = Object.values(LABELS).map((l) => rows.find((x) => x.r.label === l));
    check("reconcile: a folder whose status cells carry no `=` mark keeps them when the entries are removed",
      () => kept.every((x) => x?.r.outcomeKind === "wont-do" && /^D\d+$/.test(x.d || "")),
      () => kept.map((x) => [x?.r.label, x?.r.outcome, x?.d]));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // `--verify --built --tasks` over per-item rows: a row closed by `--decide` leaves the page-level field match and
    // related-list count, so one built field and one grid close the remaining field and list. Section 3 of the
    // report lists every row the machine could not confirm.
    const m = stManifest(undefined);
    const verifyItems = (decide) => {
      const base = tmp("status-verify-items");
      const dir = path.join(base, "build-tasks");
      fs.writeFileSync(path.join(base, "manifest.json"), JSON.stringify(m));
      fs.writeFileSync(path.join(base, "built.json"), JSON.stringify({ pages: { main: { schemaUId: "0b6f86b8-8f5e-4770-9462-b75ee2394b81",
        viewConfig: [{ name: "MainF", type: "crt.Input", control: "$MainF" }, { name: "G1", type: "crt.DataGrid" }] } } }));
      const cli = (...args) => cliFileApproved(path.join(base, "manifest.json"), ...args);
      // Recorded after the cut: before the first dispatch a cut refuses decisions no deliverable accounts for.
      const cutRun = cli("--tasks", dir);
      fs.writeFileSync(path.join(base, "decisions.md"), DEC_MD);
      const rowRef = (label) => { for (const t of readTaskDir(dir)) { const i = t.rows.findIndex((r) => r.label === label); if (i >= 0) return `${t.id}:${i + 1}`; } return null; };
      const decided = decide ? ["Field `MainG`", "Related list `R2D`"].map((l) => cli("--tasks", dir, "--decide", "D3", "--wont-do", "--row", rowRef(l)).status) : [];
      const out = cli("--verify", "--built", path.join(base, "built.json"), "--tasks", dir).stdout.replaceAll("ˋ", "`");
      fs.rmSync(base, { recursive: true, force: true });
      const from = out.indexOf("## 3. The machine could not confirm");
      const open = from < 0 ? "" : out.slice(from).split("\n## ")[0];
      const lineFor = (label) => open.split("\n").find((l) => l.includes(`| ${label} |`)) || "";
      return { cut: cutRun.status, decided, lineFor, open };
    };
    const withDecision = verifyItems(true), without = verifyItems(false);
    const ITEMS = ["Field `MainF`", "Field `MainG`", "Related list `R1D`", "Related list `R2D`"];
    check("per-item verify with recorded decisions: `--decide` on one of two Field rows and one of two Related list rows closes every field and related-list row of the page",
      () => withDecision.cut === 0 && withDecision.decided.length === 2 && withDecision.decided.every((s) => s === 0)
        && !!withDecision.open && ITEMS.every((l) => !withDecision.lineFor(l)),
      () => ({ cut: withDecision.cut, decided: withDecision.decided, open: withDecision.open.slice(0, 2000) }));
    check("per-item verify without the decisions: the second field is not found and one grid for two lists leaves both list rows open",
      () => without.cut === 0 && !without.lineFor("Field `MainF`") && /⚠ verify.*missing: MainG/.test(without.lineFor("Field `MainG`"))
        && ["Related list `R1D`", "Related list `R2D`"].every((l) => /⚠ verify/.test(without.lineFor(l))),
      () => ITEMS.map((l) => without.lineFor(l)));
  }
  {
    const issuesOf = (manifest, decisions = DEC) => runMigration(manifest, decisions ? { decisions } : {}).statusIssues || [];
    // `helper` is called only by `onA`, so the plan folds it under `onA` and both share `onA`'s fold-chain subject.
    const foldBody = stBody.replace('onA:function(){return this.get("x");}', 'onA:function(){this.helper();return this.get("x");},helper:function(){return this.get("z");}');
    const foldManifest = (status) => ({ ...stManifest(status), schemas: [{ pkg: "P", body: foldBody }] });
    const helperRow = checklistGroups(runMigration(foldManifest(undefined)), optsOf(foldManifest(undefined))).flatMap((g) => g.rows).find((r) => r.deliverableId === "method:helper");
    const helperOnly = issuesOf(foldManifest({ "main#method:helper": WONT("D3") }));
    const callerAnswered = issuesOf(foldManifest({ "main#method:helper": WONT("D3"), "main#method:onA": { status: "build" } }));
    check("T5 (anti-vacuity): the fixture folds `helper` under `onA`",
      () => helperRow?.vk?.parent === "onA", () => helperRow?.vk);
    check("T5: a wont-do on a folded helper whose caller has no status is refused, naming the caller's key; a status on the caller clears it",
      () => helperOnly.length === 1 && helperOnly[0].key === "main#method:helper" && /fold:/.test(helperOnly[0].problem)
        && JSON.stringify(helperOnly[0].valid) === JSON.stringify(["main#method:onA"]) && callerAnswered.length === 0,
      () => ({ helperOnly, callerAnswered }));
    // A `confirm:<kind>:<item>` subject carries the item's own evidence id, which no other deliverable shares.
    const confirmRows = checklistGroups(RUN_ST, OPTS_ST).flatMap((g) => g.rows.map((r) => ({ ...r, pageKey: g.pageKey, groupTitle: g.baseTitle })));
    const subjects = TASKS_MODULE.rowSubjects(confirmRows);
    const at = confirmRows.findIndex((r) => r.pageKey === "main" && r.deliverableId?.startsWith("confirm:"));
    const confirmKey = at >= 0 ? `main#${confirmRows[at].deliverableId}` : null;
    const confirmOnly = confirmKey ? issuesOf(stManifest({ [confirmKey]: WONT("D3") })) : null;
    check("T5: a wont-do on a `confirm:<kind>:<item>` deliverable is accepted — its subject is that item's own `confirm:` id, which no other deliverable shares",
      () => at >= 0 && subjects[at]?.startsWith("confirm:") && subjects.filter((s) => s === subjects[at]).length === 1 && confirmOnly?.length === 0,
      () => ({ confirmKey, subject: subjects[at], confirmOnly }));
  }
  {
    const issuesOf = (status) => runMigration(stManifest(status), { decisions: DEC }).statusIssues || [];
    const badStatus = issuesOf({ "main#method:onB": { status: "wontdo", decision: "D3" } });
    const noDecision = issuesOf({ "main#method:onB": { status: "wont-do" } });
    const badDecision = issuesOf({ "main#method:onB": WONT("6") });
    check("T5: a status other than `wont-do` / `build` is refused, naming the value it got",
      () => badStatus.length === 1 && /`wontdo`/.test(badStatus[0].problem) && badStatus[0].kind === "status", () => badStatus);
    check("T5: a `wont-do` with no decision, or with a decision not shaped D<N>, is refused",
      () => [noDecision, badDecision].every((x) => x.length === 1 && /needs its own `decision`/.test(x[0].problem) && x[0].kind === "decision"),
      () => ({ noDecision, badDecision }));
    const base = tmp("status-optional-decisions");
    fs.writeFileSync(path.join(base, "decisions.md"), "## D3 — not carried over\n");
    fs.writeFileSync(path.join(base, "manifest.json"), JSON.stringify(stManifest({ "main#method:onB": WONT("D9") })));
    fs.writeFileSync(path.join(base, "built.json"), JSON.stringify({ pages: {} }));
    const verified = spawnSync(process.execPath, [MIGRATE, path.join(base, "manifest.json"), "--verify", "--built", path.join(base, "built.json"), "--out", path.join(base, "report.md")], { encoding: "utf8" });
    const report = fs.existsSync(path.join(base, "report.md")) ? fs.readFileSync(path.join(base, "report.md"), "utf8") : "";
    check("T5: a mode that reads decisions.md optionally still checks a D<N> when it reads one — `--verify --built --out` beside a decisions.md without D9 raises deliverableStatus INVALID",
      () => verified.status === 2 && /deliverableStatus INVALID[^\n]*D9/.test(verified.stdout + verified.stderr + report),
      () => ({ status: verified.status, out: (verified.stdout + verified.stderr).slice(0, 600) }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const plan = RUN_ST.plan;
    const lineOf = (re) => plan.split("\n").find((l) => re.test(l)) || "";
    const end = plan.slice(plan.indexOf("### Won't do"));
    check("T4: the status is printed on the deliverable's own plan line — the method row and the card-action Layout row read `**Won't do** — D6: <title>`",
      () => /\*\*Won't do\*\* — D6: replaced by the portal/.test(lineOf(/^\| onB \|/)) && /\*\*Won't do\*\* — D6: replaced by the portal/.test(lineOf(/^\| Card actions \| Print \|/))
        && /\*\*Won't do\*\* — no process connected/.test(lineOf(/^\| Card actions \| Process \|/)) && !/Won't do/.test(lineOf(/^\| onA \|/)),
      () => [lineOf(/^\| onB \|/), lineOf(/^\| Card actions \| Print \|/), lineOf(/^\| Card actions \| Process \|/)]);
    check("T4: a closed deliverable with no line of its own is listed under `### Won't do` at the end of the plan; one printed on its line is not repeated",
      () => plan.includes("### Won't do") && end.includes("`main#field:MainG`") && end.includes("`main#related-list:R2D`") && !end.includes("`main#field:MainF`")
        && !end.includes("`main#method:onB`") && !end.includes("`main#card-action:Print`"),
      () => end.slice(0, 900));
  }
  {
    const issueOf = (status, extra = {}, decisions = DEC) => runMigration(stManifest(status, extra), decisions ? { decisions } : {}).statusIssues || [];
    const unknownId = issueOf({ "main#field:Nope": WONT("D3") });
    check("T5: an unknown id is refused, listing the valid ids for that page",
      () => /names no deliverable/.test(unknownId[0]?.problem || "") && unknownId[0].valid.includes("main#method:onA") && unknownId[0].valid.includes("main#field:MainF"),
      () => unknownId);
    const unknownD = issueOf({ "main#method:onB": WONT("D9") });
    const noFile = issueOf({ "main#method:onB": WONT("D6") }, {}, null);
    check("T5: a D<N> decisions.md does not hold is refused, and so is any wont-do when no decisions.md was read",
      () => /D9.*does not resolve/.test(unknownD[0]?.problem || "") && /no decisions\.md was read/.test(noFile[0]?.problem || ""),
      () => ({ unknownD, noFile }));
    const engineClosed = issueOf({ "main#card-action:Process": WONT("D6") });
    check("T5: a status on a deliverable the engine already closed is refused, naming the engine's reason",
      () => /already closed by the engine: no process connected/.test(engineClosed[0]?.problem || ""), () => engineClosed);
    const CARD = { behaviourIndex: { "attribute-virtual:Dept": { card: "C7" }, onA: { card: "C7" } } };
    const related = issueOf({ "main#attribute-virtual:Dept": WONT("D3") }, CARD);
    const answered = issueOf({ "main#attribute-virtual:Dept": WONT("D3"), "main#method:onA": { status: "build" } }, CARD);
    check("T5: a wont-do whose behaviour card an unanswered deliverable shares is refused, naming that deliverable; an explicit `build` answers it",
      () => /card:C7/.test(related[0]?.problem || "") && related[0].valid.includes("main#method:onA") && !related[0].valid.includes("main#method:onB")
        && answered.length === 0,
      () => ({ related, answered }));
    const gapRun = runMigration(stManifest({ "main#field:Nope": WONT("D3") }), { decisions: DEC });
    check("T5: the refusal is a plan gap naming the key and the valid ids",
      () => planGaps(gapRun).some((g) => /deliverableStatus INVALID/.test(g) && g.includes("main#field:Nope") && g.includes("main#method:onA")),
      () => planGaps(gapRun));
    const base = tmp("status-cli");
    fs.writeFileSync(path.join(base, "decisions.md"), DEC_MD);
    fs.writeFileSync(path.join(base, "manifest.json"), JSON.stringify(M1));
    const plan = spawnSync(process.execPath, [MIGRATE, path.join(base, "manifest.json"), "--plan", "--out", path.join(base, "plan.md")], { encoding: "utf8" });
    const planText = fs.existsSync(path.join(base, "plan.md")) ? fs.readFileSync(path.join(base, "plan.md"), "utf8") : "";
    fs.writeFileSync(path.join(base, "manifest.json"), JSON.stringify(stManifest({ "main#method:onB": WONT("D9") })));
    const refused = spawnSync(process.execPath, [MIGRATE, path.join(base, "manifest.json"), "--tasks", path.join(base, "build-tasks")], { encoding: "utf8" });
    check("T5: `--plan --out` resolves D<N> against the decisions.md beside the plan; `--tasks` refuses an unresolved one and writes nothing",
      () => !/deliverableStatus INVALID/.test(plan.stdout + plan.stderr + planText) && /D6: replaced by the portal/.test(planText) && refused.status === 2
        && /NOTHING WRITTEN/.test(refused.stdout) && /D9/.test(refused.stdout) && !fs.existsSync(path.join(base, "build-tasks")),
      () => ({ plan: plan.status, planErr: plan.stderr.slice(0, 300), refused: refused.status, out: refused.stdout.slice(0, 400) }));
    // Each mode runs twice from a folder with no decisions.md: once with the statuses, once with none.
    const cliRuns = (status) => {
      const dir = tmp("status-cli-no-decisions");
      const m = stManifest(status);
      fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ ...m, signals: { ...m.signals, dashboards: manifestOf().signals.dcm } }));
      fs.writeFileSync(path.join(dir, "built.json"), JSON.stringify({ pages: {} }));
      const cliOf = (...args) => cliFileApproved(path.join(dir, "manifest.json"), ...args);
      const runs = { reads: cliOf("--reads", dir), verify: cliOf("--verify", "--built", path.join(dir, "built.json")), checklist: cliOf("--checklist"), plan: cliOf("--plan") };
      fs.rmSync(dir, { recursive: true, force: true });
      return runs;
    };
    const withStatus = cliRuns(T1_STATUS), without = cliRuns(undefined);
    const statusGap = (r) => /deliverableStatus INVALID|no decisions\.md was read/.test(r.stdout + r.stderr);
    const READ_ONLY = ["reads", "verify", "checklist"];
    check("`--reads`, `--verify --built` and `--checklist` exit as they do without statuses and raise no deliverable-status gap when no decisions.md is read; `--plan` still raises it",
      () => READ_ONLY.every((k) => !statusGap(withStatus[k]) && withStatus[k].status === without[k].status)
        && withStatus.plan.status === 2 && statusGap(withStatus.plan) && !statusGap(without.plan),
      () => Object.fromEntries(Object.keys(withStatus).map((k) => [k, { status: withStatus[k].status, baseline: without[k].status, gap: statusGap(withStatus[k]), err: withStatus[k].stderr.slice(0, 300) }])));
    {
      const a = tmp("status-one-decisions-a"), b = tmp("status-one-decisions-b");
      fs.writeFileSync(path.join(a, "decisions.md"), DEC_MD);
      fs.writeFileSync(path.join(a, "manifest.json"), JSON.stringify(M1));
      fs.writeFileSync(path.join(a, "built.json"), JSON.stringify({ pages: {} }));
      const cliA = (...args) => cliFileApproved(path.join(a, "manifest.json"), ...args);
      const cutA = cliA("--tasks", path.join(a, "build-tasks"));
      const verified = cliA("--verify", "--built", path.join(a, "built.json"), "--tasks", path.join(a, "build-tasks"), "--out", path.join(b, "report.md"));
      const report = fs.existsSync(path.join(b, "report.md")) ? fs.readFileSync(path.join(b, "report.md"), "utf8") : "";
      check("one decisions.md per run: with `--tasks` and `--out` in different folders, the plan check and the cut both read the one above the task folder",
        () => cutA.status === 0 && !!report && !/deliverableStatus INVALID|does not resolve/.test(verified.stdout + verified.stderr + report),
        () => ({ cut: cutA.status, verify: verified.status, out: (verified.stdout + verified.stderr).slice(0, 500) }));
      fs.rmSync(a, { recursive: true, force: true });
      fs.rmSync(b, { recursive: true, force: true });
    }
    const stale = cut("status-cut-unknown", RUN_ST, { ...optsOf(M1), decisions: new Map([["D3", "not carried over"]]) });
    check("T5: a cut against a decisions.md that lacks a status's D<N> is refused and writes nothing",
      () => stale.set.refused && stale.set.refusal === "deliverable-status" && stale.set.problems.some((p) => /D6/.test(p)) && !fs.existsSync(stale.dir),
      () => stale.set.problems);
    fs.rmSync(stale.base, { recursive: true, force: true });
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // An existing folder re-cut with one resolvable and one unresolvable D<N>: nothing is written, the resolvable
    // cell included.
    const m0 = stManifest(undefined);
    const { base, dir } = cut("status-existing-refusal", runMigration(m0, { decisions: DEC }), { ...optsOf(m0), decisions: DEC });
    const snap = () => fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort((a, b) => a.localeCompare(b))
      .map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8")]);
    const before = snap();
    const ONLY_D3 = new Map([["D3", DEC.get("D3")]]);
    const mixed = stManifest({ "main#field:MainG": WONT("D3"), "main#method:onB": WONT("D6") });
    const refused = syncTaskDir(dir, runMigration(mixed, { decisions: DEC }), { ...optsOf(mixed), decisions: ONLY_D3 });
    check("existing folder: a re-cut whose statuses cite one resolvable and one unresolvable D<N> is refused `deliverable-status`, naming the row and the D<N>",
      () => refused.refused && refused.refusal === "deliverable-status" && refused.problems.length === 1
        && refused.problems[0].includes(LABELS["main#method:onB"]) && /`D6`/.test(refused.problems[0]),
      () => ({ refusal: refused.refusal, problems: refused.problems }));
    check("existing folder: the refused re-cut leaves every file byte-identical — the resolvable D3 cell is not written either",
      () => JSON.stringify(snap()) === JSON.stringify(before), () => snap().map(([f]) => f));
    fs.writeFileSync(path.join(base, "decisions.md"), "## D3 — not carried over\n");
    fs.writeFileSync(path.join(base, "manifest.json"), JSON.stringify(mixed));
    const cli = spawnSync(process.execPath, [MIGRATE, path.join(base, "manifest.json"), "--tasks", dir], { encoding: "utf8" });
    check("existing folder: `--tasks` over the same statuses exits 2 with NOTHING WRITTEN, names D6, prints its remedy and leaves every file as it was",
      () => cli.status === 2 && /NOTHING WRITTEN/.test(cli.stdout) && /D6/.test(cli.stdout) && /fix the manifest \/ the stand, re-run `--plan`/.test(cli.stdout)
        && JSON.stringify(snap()) === JSON.stringify(before),
      () => ({ status: cli.status, out: cli.stdout.slice(0, 900), err: cli.stderr.slice(0, 300) }));
    const resolvable = stManifest({ "main#field:MainG": WONT("D3") });
    syncTaskDir(dir, runMigration(resolvable, { decisions: ONLY_D3 }), { ...optsOf(resolvable), decisions: ONLY_D3 });
    const mainG = readTaskDir(dir).flatMap((t) => t.rows).find((r) => r.label === LABELS["main#field:MainG"]);
    check("existing folder (anti-vacuity): the same re-cut with only the resolvable status writes its cell",
      () => mainG?.outcome === "wont-do — not carried over (D3)", () => mainG);
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // A row recorded `built` keeps its cell when a `wont-do` status arrives for it.
    const m0 = stManifest(undefined);
    const { base, dir } = cut("status-after-built", runMigration(m0, { decisions: DEC }), { ...optsOf(m0), decisions: DEC });
    const label = LABELS["main#method:onB"];
    const locate = () => locateRow(dir, label);
    const at = locate();
    const file = path.join(dir, at.t.file);
    fs.writeFileSync(file, setOutcome(fs.readFileSync(file, "utf8"), at.i + 1, "built"));
    const built = fs.readFileSync(file, "utf8");
    // The status changes the plan, so `planVersion:` moves; every other byte of the task file stays.
    const samePastPlanVersion = (a, b) => a.replace(/^planVersion: .*$/m, "") === b.replace(/^planVersion: .*$/m, "");
    const m = stManifest({ "main#method:onB": WONT("D6") });
    const resynced = syncTaskDir(dir, runMigration(m, { decisions: DEC }), { ...optsOf(m), decisions: DEC });
    const after = locate();
    check("a row recorded `built` stays `built` when its deliverable later gets a `wont-do` status — no cell rewrite, no `decisions:` entry",
      () => locate() && !resynced.refused && after.r.outcomeKind === "built" && after.r.outcome === "built" && after.d === null
        && samePastPlanVersion(fs.readFileSync(file, "utf8"), built),
      () => ({ refused: resynced.problems, outcome: after?.r.outcome, decision: after?.d }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const status = { "main#card-action:Print": WONT("D6"), "main#method:onA": WONT("D3"), "main#method:onB": WONT("D3") };
    const m = stManifest(status);
    const run = runMigration(m, { decisions: DEC });
    const opts = { ...optsOf(m), decisions: DEC };
    const groups = checklistGroups(run, opts);
    // One all-closed task per computed word: wont-do + not-applicable, wont-do alone, not-applicable alone.
    const CLOSED = { mixed: ["Card action — Print", "Card action — Process"], wontdo: ["Handler — `onA`", "Handler — `onB`"],
      na: ["C1 — separate page?", "C2 — separate page?"] };
    const WORD = { mixed: "done", wontdo: "wont-do", na: "not-applicable" };
    const claimed = new Set(Object.values(CLOSED).flat());
    const entry = (g) => (g.pageKey === "main" ? "" : `${g.pageKey}::`) + `@${g.baseTitle}`;
    const split = parseSplit(JSON.stringify({ items: [
      ...Object.entries(CLOSED).map(([id, rows]) => ({ id, title: id, pageKey: "main", writesTo: "main", rows })),
      { id: "page", title: "Page", pageKey: "main", writesTo: "main",
        rows: groups.filter((g) => !(g.pageKey === "main" && g.rows.every((r) => claimed.has(r.label)))).map(entry) },
    ] })).split;
    const { base, dir, set } = cut("status-closed-task", run, opts, split);
    const fileOf = (id) => path.join(dir, set.tasks.find((t) => t.id === id).file);
    const metaOf = (id, key) => new RegExp(`^${key}: (.*)$`, "m").exec(fs.readFileSync(fileOf(id), "utf8"))?.[1]?.trim() ?? null;
    const indexRow = (id) => readIndex(dir).split("\n").find((l) => l.includes(path.basename(fileOf(id)))) || "";
    const pinned = () => Object.entries(WORD).map(([id, w]) => [id, metaOf(id, "status"), indexRow(id).includes(`| ${TASKS_MODULE.statusMark(w)} |`)]);
    const pinnedOk = () => pinned().every(([id, st, inIndex]) => st === WORD[id] && inIndex);
    const offered = (answer) => answer.startable.some((t) => Object.hasOwn(CLOSED, t.id));
    const answer = set.refused ? null : startableTasks(set, dir);
    const naTask = set.tasks?.find((t) => t.id === "na");
    check("T6: all-closed tasks compute their word on the pass that cuts them — wont-do + not-applicable reads `done`, wont-do alone `wont-do`, not-applicable alone `not-applicable`, in the task file and in index.md",
      () => !set.refused && pinnedOk(), () => ({ refused: set.problems, pinned: pinned() }));
    check("T6: a task whose rows are all engine-closed and that carries no `decisions:` entry is a decided descope — `--next` does not offer it and the dispatch audit fails none",
      () => naTask.rows.every((r) => r.na) && metaOf("na", "decisions") === "" && answer.verdict !== NEXT_LEDGER
        && !offered(answer) && answer.dispatch.failing.length === 0,
      () => ({ rows: naTask?.rows?.map((r) => [r.label, r.outcomeKind, r.na]), decisions: metaOf("na", "decisions"),
        verdict: answer?.verdict, failing: answer?.dispatch?.failing?.map((t) => t.id) }));
    const again = syncTaskDir(dir, run, opts, split);
    const answer2 = startableTasks(again, dir);
    check("T6: a second sync keeps every word and offers none of them",
      () => pinnedOk() && answer2.verdict !== NEXT_LEDGER && !offered(answer2) && answer2.dispatch.failing.length === 0,
      () => ({ pinned: pinned(), verdict: answer2.verdict, failing: answer2.dispatch.failing.map((t) => t.id) }));
    const cleared = fs.readFileSync(fileOf("na"), "utf8").split("\n")
      .map((l) => (/^\|\s*\d+\s*\|/.test(l) ? l.replace(/\|[^|]*\|$/, "| |") : l)).join("\n");
    fs.writeFileSync(fileOf("na"), cleared.replace(/^status: .*$/m, "status: todo").replace(/^statusFrom: .*$/m, "statusFrom: "));
    const resynced = syncTaskDir(dir, run, opts, split);
    const snap = () => fs.readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => fs.readFileSync(path.join(dir, f), "utf8"));
    const settledSnap = snap();
    syncTaskDir(dir, run, opts, split);
    check("T6: a folder whose engine-closed rows have no Outcome yet settles `not-applicable` on re-sync, is not offered, and a second sync writes nothing",
      () => !resynced.refused && metaOf("na", "status") === "not-applicable" && !offered(startableTasks(resynced, dir))
        && JSON.stringify(settledSnap) === JSON.stringify(snap()),
      () => ({ status: metaOf("na", "status"), offered: startableTasks(resynced, dir).startable.map((t) => t.id),
        same: JSON.stringify(settledSnap) === JSON.stringify(snap()) }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // A row the cut closed (a manifest status, or a plan boundary) is not a question: a build-it answer skips it
    // with the reason and leaves the cell as it is.
    const { base, dir } = cut("status-build", RUN_ST, OPTS_ST);
    const statusRow = locateRow(dir, LABELS["main#method:onB"]);
    const boundaryRow = locateRow(dir, "Card action — Process");
    const before = fs.readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => fs.readFileSync(path.join(dir, f), "utf8"));
    const via = (x) => applyDecision(dir, RUN_ST, { ...OPTS_ST, decision: "D6", mode: "build", rowRef: { taskId: x.t.id, n: String(x.i + 1) } });
    const onStatus = via(statusRow), onBoundary = via(boundaryRow);
    check("`--decide --build` on a row the cut closed from `manifest.deliverableStatus`, or a plan-boundary row, reopens nothing: it is refused with the row's reason and the folder is byte-identical",
      () => onStatus.refused && onStatus.skipped.length === 1 && onStatus.skipped[0].why.includes("manifest.deliverableStatus")
        && onBoundary.refused && onBoundary.skipped.length === 1 && onBoundary.skipped[0].why.includes("plan-boundary")
        && JSON.stringify(before) === JSON.stringify(fs.readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => fs.readFileSync(path.join(dir, f), "utf8"))),
      () => ({ status: onStatus.skipped?.map((x) => x.why), boundary: onBoundary.skipped?.map((x) => x.why), problems: [onStatus.problems, onBoundary.problems] }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // A build-it entry withdrawn beside a cell whose `manifest.deliverableStatus` entry still cites the same D<N>.
    // The CLI slices with its own opts, so the folder is cut with them.
    const cliOpts = { ...checklistOpts(M1), decisions: DEC };
    const { base, dir, set } = cut("status-revoke-mixed", RUN_ST, cliOpts);
    const open = locateRow(dir, "Handler — `onA`");
    const fpOpen = path.join(dir, open.t.file);
    fs.writeFileSync(path.join(base, "decisions.md"), DEC_MD);
    fs.writeFileSync(path.join(base, "manifest.json"), JSON.stringify(M1));
    // Every open row of the task is built but the one asked about, so the task is settled and awaits the answer.
    open.t.rows.forEach((r, i) => {
      if (!r.outcomeKind) fs.writeFileSync(fpOpen, setOutcome(fs.readFileSync(fpOpen, "utf8"), i + 1, i === open.i ? "not-built — needs-decision" : "built"));
    });
    syncTaskDir(dir, RUN_ST, { ...cliOpts, now: AT(910) });
    const cliS = (...args) => cliFileApproved(path.join(base, "manifest.json"), "--tasks", dir, ...args);
    const decided = cliS("--decide", "D6", "--build", "--row", `${open.t.id}:${open.i + 1}`);
    fs.writeFileSync(fpOpen, setOutcome(fs.readFileSync(fpOpen, "utf8"), open.i + 1, "built"));
    const cli = cliS("--revoke", "D6");
    const entriesOf = (x) => [...(x.t.decisions instanceof Map ? x.t.decisions : parseDecisionsMap(x.t.decisions)).entries()].map(([n, d]) => `${n}:${d}`);
    const onA = locateRow(dir, "Handler — `onA`");
    const onB = locateRow(dir, LABELS["main#method:onB"]);
    check("CLI `--decide D6 --build` then `--revoke D6` where a `deliverableStatus` entry still cites D6: exits 1, the head line reports the withdrawal (not `nothing revoked`), the status cell is listed as skipped, and `decisions:` on disk drops the build-it entry and keeps the status cell's",
      () => !set.refused && decided.status === 0 && cli.status === 1 && (cli.stderr || "").startsWith("migrate.mjs: withdrew 1 build-it entry under D6")
        && !/nothing revoked/.test(cli.stderr || "") && /skipped .*manifest\.deliverableStatus/.test(cli.stderr || "")
        && !entriesOf(onA).some((e) => /D6!/.test(e)) && onB.r.outcomeKind === "wont-do" && entriesOf(onB).some((e) => e.startsWith(`${onB.i + 1}:D6`)),
      () => ({ decided: [decided.status, decided.stderr], status: cli.status, stderr: cli.stderr, onA: entriesOf(onA), onB: entriesOf(onB) }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const { base, dir } = cut("status-revoke", RUN_ST, OPTS_ST);
    const rev = revokeDecision(dir, RUN_ST, { ...OPTS_ST, decision: "D6" });
    syncTaskDir(dir, RUN_ST, OPTS_ST);
    const rowOf = (label) => readTaskDir(dir).flatMap((t) => t.rows).find((r) => r.label === label);
    const bornKeys = ["main#method:onB", "main#card-action:Print"];
    check("`--revoke` skips a row whose manifest status cites that D<N>, naming the `manifest.deliverableStatus` entry to remove; the next cut leaves it as it was",
      () => !rev.refused && rev.cleared.length === 0 && rev.skipped.length === 2
        && bornKeys.every((k) => rev.skipped.some((s) => s.why.includes(`\`${k}\``) && s.why.includes("manifest.deliverableStatus")))
        && bornKeys.every((k) => rowOf(LABELS[k])?.outcomeKind === "wont-do"),
      () => ({ cleared: rev.cleared?.map((c) => [c.task.file, c.n]), skipped: rev.skipped?.map((s) => s.why), rows: bornKeys.map((k) => rowOf(LABELS[k])?.outcome) }));
    fs.rmSync(base, { recursive: true, force: true });
    // The CLI slices with the default budget, so its folder is cut with the CLI's own opts.
    const onCli = cut("status-revoke-cli", RUN_ST, { ...checklistOpts(M1), decisions: DEC });
    fs.writeFileSync(path.join(onCli.base, "decisions.md"), DEC_MD);
    fs.writeFileSync(path.join(onCli.base, "manifest.json"), JSON.stringify(M1));
    const cli = spawnSync(process.execPath, [MIGRATE, path.join(onCli.base, "manifest.json"), "--tasks", onCli.dir, "--revoke", "D6"], { encoding: "utf8" });
    check("`--revoke` of a D<N> only manifest statuses cite revokes nothing, exits 1 and prints each skipped row with the entry to remove",
      () => cli.status === 1 && /nothing revoked/.test(cli.stderr) && bornKeys.every((k) => cli.stderr.includes(`\`${k}\``)) && /skipped/.test(cli.stderr),
      () => ({ status: cli.status, out: cli.stdout.slice(0, 900), err: cli.stderr.slice(0, 300) }));
    fs.rmSync(onCli.base, { recursive: true, force: true });
  }
  {
    const plain = checklistGroups(runMigration(stManifest(undefined)), optsOf(stManifest(undefined))).flatMap((g) => g.rows.map((r) => ({ ...r, page: g.pageKey })));
    const withSt = checklistGroups(RUN_ST, OPTS_ST).flatMap((g) => g.rows.map((r) => ({ ...r, page: g.pageKey })));
    const shape = (r) => JSON.stringify([r.page, r.label, r.vk ?? null, r.na ?? null, r.deliverableId]);
    const untouched = withSt.filter((r) => !r.status);
    check("T7: rows without a status are unchanged by the statuses of others — same labels, verifiers, boundaries and ids",
      () => plain.length === withSt.length && untouched.every((r) => plain.some((p) => shape(p) === shape(r))) && withSt.filter((r) => r.status).length === 4,
      () => ({ plain: plain.length, withSt: withSt.length, changed: untouched.filter((r) => !plain.some((p) => shape(p) === shape(r))).map(shape) }));
    const { base, set } = cut("status-one-task", RUN_ST, OPTS_ST);
    const planRows = withSt.map((r) => `${r.page} ${r.label}`).sort((a, b) => a.localeCompare(b));
    const taskRows = set.tasks.filter((t) => t.artifact !== ARTIFACT_REFS).flatMap((t) => t.rows.map((r) => `${r.pageKey || t.pageKey} ${r.label}`)).sort((a, b) => a.localeCompare(b));
    check("T7: every deliverable, closed or not, still lands in exactly one task",
      () => JSON.stringify(planRows) === JSON.stringify(taskRows), () => ({ plan: planRows.length, tasks: taskRows.length }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const pages = [...new Set(checklistGroups(RUN, OPTS).map((g) => g.pageKey))];
    const grand = pages.find((k) => /G1/.test(k));
    const m = { ...manifestOf(), deliverableStatus: { [`${grand}#page:form`]: WONT("D3") } };
    const run = runMigration(m, { decisions: DEC });
    const row = checklistGroups(run, optsOf(m)).find((g) => g.pageKey === grand)?.rows.find((r) => r.deliverableId === "page:form");
    check("status reaches a grandchild page: a status on a depth-2 page's row is applied there",
      () => !!grand && row?.status?.kind === "wont-do" && row.status.decision === "D3" && (run.statusIssues || []).length === 0,
      () => ({ pages, row, issues: run.statusIssues }));
  }
  {
    // Planning decisions before the first dispatch: every D<N> in decisions.md is cited by a status, a task
    // `decisions:` entry, or `manifest.decisionsWithoutDeliverable`.
    const appBody = stBody.replace("onB:function", "init:function");
    const APP_MD = ["## D1 — list columns kept", "## D2 — no mobile page", "## D3 — not carried over", "## D4 — portal stays classic",
      "## D5 — Init handler not carried over", "## D6 — replaced by the portal", ""].join("\n\n");
    const OTHERS = ["D1", "D2", "D3", "D4", "D6"];
    const appManifest = (extra = {}) => ({ ...stManifest(undefined), schemas: [{ pkg: "P", body: appBody }], ...extra });
    const folder = (label, manifest, md = APP_MD) => {
      const base = tmp(label);
      fs.writeFileSync(path.join(base, "decisions.md"), md);
      fs.writeFileSync(path.join(base, "manifest.json"), JSON.stringify(manifest));
      const dir = path.join(base, "build-tasks");
      const cli = (...args) => cliFileApproved(path.join(base, "manifest.json"), "--tasks", dir, ...args);
      return { base, dir, cli };
    };
    const snapDir = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort((a, b) => a.localeCompare(b)).map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8")]) : null);
    {
      const f = folder("decisions-unaccounted", appManifest({ decisionsWithoutDeliverable: OTHERS }));
      const r = f.cli();
      const out = r.stdout + r.stderr;
      check("T1: a decision in decisions.md that no status, task or marker cites refuses the first cut — exit 2, NOTHING WRITTEN, no folder",
        () => r.status === 2 && /NOTHING WRITTEN/.test(r.stdout) && !fs.existsSync(f.dir),
        () => ({ status: r.status, out: out.slice(0, 900) }));
      check("T1: the refusal names the D<N> and its title, a valid `<page>#<id>`, the `deliverableStatus` entry shape and the `decisionsWithoutDeliverable` marker",
        () => /D5 — Init handler not carried over/.test(r.stdout) && r.stdout.includes("main#method:init")
          && /manifest\.deliverableStatus/.test(r.stdout) && /"status": "wont-do", "decision": "D<N>"/.test(r.stdout)
          && /manifest\.decisionsWithoutDeliverable/.test(r.stdout) && !OTHERS.some((d) => new RegExp(String.raw`\b${d} — `).test(r.stdout)),
        () => r.stdout.slice(0, 1500));
      fs.rmSync(f.base, { recursive: true, force: true });
    }
    {
      const m = appManifest({ decisionsWithoutDeliverable: OTHERS, deliverableStatus: { "main#method:init": WONT("D5") } });
      const f = folder("decisions-status", m);
      // The split puts the `init` row alone in its task, so the status closes that whole task.
      const INIT = "Handler — `init`";
      const entry = (g) => (g.pageKey === "main" ? "" : `${g.pageKey}::`) + `@${g.baseTitle}`;
      const groups = checklistGroups(runMigration(appManifest({ decisionsWithoutDeliverable: OTHERS })), optsOf(m));
      const splitPath = path.join(f.base, "split.json");
      fs.writeFileSync(splitPath, JSON.stringify({ items: [
        { id: "init", title: "init", pageKey: "main", writesTo: "main", rows: [INIT] },
        { id: "page", title: "Page", pageKey: "main", writesTo: "main", rows: groups.flatMap((g) => (g.pageKey === "main" && g.rows.some((x) => x.label === INIT)
          ? g.rows.filter((x) => x.label !== INIT).map((x) => x.label) : [entry(g)])) },
      ] }));
      const r = f.cli("--split", splitPath);
      const init = locateRow(f.dir, INIT);
      const next = f.cli("--next");
      check("T2: the same decision cited by a `wont-do` status cuts — the row arrives `wont-do — <title> (D5)` marked `D5=`",
        () => r.status === 0 && init?.r.outcomeKind === "wont-do" && init.r.outcome === "wont-do — Init handler not carried over (D5)" && init.d === "D5=",
        () => ({ status: r.status, out: (r.stdout + r.stderr).slice(0, 600), init: init?.r, d: init?.d }));
      const closed = readTaskDir(f.dir).filter((t) => t.rows.every((r2) => r2.outcomeKind));
      check("T2: `--next` answers over that folder and does not offer the task the status closed (anti-vacuity: that task is closed and in the checked list)",
        () => next.status === 0 && !/NOTHING WRITTEN/.test(next.stdout) && init?.t.rows.length === 1
          && closed.some((t) => t.id === init.t.id) && closed.every((t) => !next.stdout.includes(`[${t.id}]`)),
        () => ({ status: next.status, out: next.stdout.slice(0, 900), initTask: init?.t.rows.map((x) => [x.label, x.outcomeKind]), closed: closed.map((t) => t.id) }));
      fs.rmSync(f.base, { recursive: true, force: true });
    }
    {
      const f = folder("decisions-marker", appManifest({ decisionsWithoutDeliverable: [...OTHERS, "D5"] }));
      const r = f.cli();
      const init = locateRow(f.dir, "Handler — `init`");
      check("T3: decisions listed in `decisionsWithoutDeliverable` pass the check — the cut writes and the listed decision closes no row",
        () => r.status === 0 && !!init && !init.r.outcomeKind && init.d === null,
        () => ({ status: r.status, out: (r.stdout + r.stderr).slice(0, 600), init: init?.r }));
      fs.rmSync(f.base, { recursive: true, force: true });
    }
    {
      // A clean cut, then D7 is appended to decisions.md: before any dispatch every task-folder run refuses and
      // changes nothing; `--decide` and `--revoke` are not refused.
      const m = appManifest({ decisionsWithoutDeliverable: [...OTHERS, "D5"] });
      const f = folder("decisions-pre-dispatch", m);
      const cut0 = f.cli();
      fs.appendFileSync(path.join(f.base, "decisions.md"), "\n## D7 — added after the cut\n");
      const before = snapDir(f.dir);
      const id = readTaskDir(f.dir).map((t) => t.id).sort((a, b) => a.localeCompare(b))[0];
      const resync = f.cli(), next = f.cli("--next"), start = f.cli("--start", id);
      check("T1: before the first dispatch a decision added after the cut refuses the re-sync, `--next` and `--start` — each exits 2 with NOTHING WRITTEN naming D7",
        () => cut0.status === 0 && [resync, next, start].every((x) => x.status === 2 && /NOTHING WRITTEN/.test(x.stdout) && /D7 — added after the cut/.test(x.stdout)),
        () => ({ cut: cut0.status, runs: [resync, next, start].map((x) => [x.status, x.stdout.slice(0, 300)]) }));
      check("T1: the refused runs leave the folder byte-identical and open no clock",
        () => JSON.stringify(snapDir(f.dir)) === JSON.stringify(before) && !fs.existsSync(path.join(f.dir, TASKS_MODULE.TIMINGS_FILE)),
        () => snapDir(f.dir)?.map(([n]) => n));
      const row = readTaskDir(f.dir).flatMap((t) => t.rows.map((r2, i) => ({ t, i, r2 }))).find((x) => x.r2.label === "Handler — `init`");
      const decided = f.cli("--decide", "D7", "--wont-do", "--row", `${row.t.id}:${row.i + 1}`);
      const afterDecide = f.cli();
      const revoked = f.cli("--revoke", "D7");
      check("T4: `--decide` and `--revoke` are never refused by the check — `--decide D7` writes, the re-sync then passes, and `--revoke D7` clears it",
        () => decided.status === 0 && afterDecide.status === 0 && revoked.status === 0 && !/NOTHING WRITTEN/.test(decided.stdout + revoked.stdout),
        () => ({ decided: [decided.status, (decided.stdout + decided.stderr).slice(0, 400)], afterDecide: [afterDecide.status, afterDecide.stdout.slice(0, 300)], revoked: [revoked.status, (revoked.stdout + revoked.stderr).slice(0, 300)] }));
      fs.rmSync(f.base, { recursive: true, force: true });
    }
    {
      const m = appManifest({ decisionsWithoutDeliverable: [...OTHERS, "D5"] });
      const f = folder("decisions-post-dispatch", m);
      const cut0 = f.cli();
      const answer = f.cli("--next");
      const cmd = /--start\s+(\S+)/.exec(answer.stdout)?.[1]?.replace(/^['"]|['"]$/g, "");
      const started = cmd ? f.cli("--start", cmd) : { status: -1, stdout: "" };
      fs.appendFileSync(path.join(f.base, "decisions.md"), "\n## D7 — added after the first dispatch\n");
      const resync = f.cli(), next = f.cli("--next");
      check("T4: after the first dispatch a decision no row cites triggers no refusal — the re-sync and `--next` answer as before",
        () => cut0.status === 0 && started.status === 0 && [resync, next].every((x) => !/NOTHING WRITTEN/.test(x.stdout) && !/D7/.test(x.stdout)) && resync.status === 0,
        () => ({ cut: cut0.status, cmd, started: [started.status, started.stdout.slice(0, 300)], resync: [resync.status, resync.stdout.slice(0, 300)], next: [next.status, next.stdout.slice(0, 300)] }));
      fs.rmSync(f.base, { recursive: true, force: true });
    }
    {
      // The open-ids list names each page once and leaves out the plan's `na` rows and rows a status closed.
      const m = appManifest({ decisionsWithoutDeliverable: OTHERS.filter((d) => d !== "D1"), deliverableStatus: { "main#method:onA": WONT("D1") } });
      const f = folder("decisions-open-ids", m);
      const r = f.cli();
      const decMap = new Map(APP_MD.split("\n").map((l) => /^## (D\d+) — (.*)$/.exec(l)).filter(Boolean).map((x) => [x[1], x[2]]));
      const groups = checklistGroups(runMigration(m, { decisions: decMap }), optsOf(m));
      const naKeys = groups.flatMap((g) => g.rows.filter((row) => row.na && row.deliverableId).map((row) => `${g.pageKey}#${row.deliverableId}`));
      const openPages = [...new Set(groups.filter((g) => g.rows.some((row) => row.deliverableId && !row.na && !row.status)).map((g) => g.pageKey))];
      const lines = r.stdout.slice(r.stdout.indexOf("Open deliverable ids:")).split("\n").slice(1).filter((l) => l.startsWith("  · "));
      const listedPages = lines.map((l) => l.slice(4, l.indexOf(": ")));
      const listed = new Set(lines.flatMap((l) => l.slice(l.indexOf(": ") + 2).split(", ")));
      check("T1: the open deliverable ids leave out the plan's `na` rows and a row a `wont-do` status closed, and name each page with an open row on one line",
        () => r.status === 2 && naKeys.length > 0 && listed.size > 0 && !naKeys.some((k) => listed.has(k)) && !listed.has("main#method:onA")
          && listedPages.length === new Set(listedPages).size && openPages.length > 1
          && JSON.stringify([...listedPages].sort((a, b) => a.localeCompare(b))) === JSON.stringify([...openPages].sort((a, b) => a.localeCompare(b))),
        () => ({ status: r.status, naKeys, listedPages, openPages, onA: listed.has("main#method:onA") }));
      fs.rmSync(f.base, { recursive: true, force: true });
    }
    {
      // `--route`, `--add` and `--verify --tasks` never run the check: each is run over a pre-dispatch folder a
      // plain re-sync refuses on D7.
      const m = appManifest({ decisionsWithoutDeliverable: [...OTHERS, "D5"] });
      const preDispatch = (label) => {
        const f = folder(label, m);
        const cut0 = f.cli();
        fs.appendFileSync(path.join(f.base, "decisions.md"), "\n## D7 — added after the cut\n");
        const refused = f.cli();
        return { ...f, ready: cut0.status === 0 && refused.status === 2 && /D7 — added after the cut/.test(refused.stdout) };
      };
      const outOf = (x) => (x.stdout || "") + (x.stderr || "");
      const notChecked = (x) => !/no deliverable accounts for|D7 — added after the cut/.test(outOf(x));
      const fr = preDispatch("decisions-route");
      const route = fr.cli("--route");
      const fa = preDispatch("decisions-add");
      const declPath = path.join(fa.base, "decl.json");
      const mainBuild = taskAt(buildTaskSet(runMigration(m, { decisions: new Map([...OTHERS, "D5"].map((d) => [d, d])) }), optsOf(m)), "main", "Page build");
      fs.writeFileSync(declPath, JSON.stringify({ ...DECL, id: "pre-dispatch-add", pageKey: "main", writesTo: mainBuild?.writesTo }));
      const add = fa.cli("--add", declPath);
      const fv = preDispatch("decisions-verify");
      const builtPath = path.join(fv.base, "built.json");
      fs.writeFileSync(builtPath, JSON.stringify({ pages: { main: false } }));
      const verify = fv.cli("--verify", "--built", builtPath);
      check("T4: `--route`, `--add` and `--verify --tasks` are never refused by the check — each answers over a pre-dispatch folder with D7 unaccounted",
        () => [fr, fa, fv].every((x) => x.ready) && [route, add, verify].every(notChecked)
          && route.status === 0 && add.status === 0 && /wrote 1 declared task/.test(add.stdout)
          && (verify.stdout || "").startsWith("# Migration result") && /repair task\(s\)/.test(verify.stdout),
        () => ({ ready: [fr, fa, fv].map((x) => x.ready), route: [route.status, outOf(route).slice(0, 300)], add: [add.status, outOf(add).slice(0, 300)], verify: [verify.status, (verify.stdout || "").slice(-300)] }));
      for (const x of [fr, fa, fv]) fs.rmSync(x.base, { recursive: true, force: true });
    }
    {
      const tasksOf = (entries) => [{ id: "a", decisions: new Map(entries) }];
      const DECS = new Map([["D1", "one"], ["D2", "two"], ["D3", "three"], ["D4", "four"], ["Adjustment 1", "adj"]]);
      const open = TASKS_MODULE.unaccountedDecisions(DECS, { tasks: tasksOf([[1, "D1"], [2, "D2="]]), deliverableStatus: { "main#x": WONT("D3") }, withoutDeliverable: [] });
      check("T1 (unit): a D<N> is accounted by a task `decisions:` entry (plain or `=`-marked), a status or the marker; `Adjustment N` is never returned",
        () => JSON.stringify(open) === JSON.stringify([{ id: "D4", title: "four" }])
          && TASKS_MODULE.unaccountedDecisions(DECS, { tasks: tasksOf([[1, "D1"], [2, "D2="]]), deliverableStatus: { "main#x": WONT("D3") }, withoutDeliverable: ["D4"] }).length === 0,
        () => open);
      const buildOf = (entry) => TASKS_MODULE.unaccountedDecisions(DECS, { tasks: tasksOf([[1, "D1"], [2, "D2="]]), deliverableStatus: { "main#x": WONT("D3"), "main#y": entry }, withoutDeliverable: [] });
      const buildCites = buildOf({ status: "build", decision: "D4" });
      const buildBare = buildOf({ status: "build" });
      check("T1 (unit): a `build` status that carries a `decision` accounts for that D<N>; one without a `decision` accounts for none",
        () => buildCites.length === 0 && JSON.stringify(buildBare) === JSON.stringify([{ id: "D4", title: "four" }]),
        () => ({ buildCites, buildBare }));
      const bare = tmp("decisions-first-dispatch");
      const pendingBare = TASKS_MODULE.firstDispatchPending(bare, [{ agentNonce: "", rows: [] }]);
      const nonce = TASKS_MODULE.firstDispatchPending(bare, [{ agentNonce: "abc", rows: [] }]);
      const withRow = (row) => TASKS_MODULE.firstDispatchPending(bare, [{ agentNonce: "", rows: [row] }]);
      const built = withRow({ outcomeKind: "built" });
      const notBuilt = withRow({ outcomeKind: "not-built" });
      const asserted = withRow({ outcomeKind: "not-applicable" });
      const boundary = withRow({ outcomeKind: "not-applicable", na: "other section" });
      const decided = withRow({ outcomeKind: "wont-do" });
      const handTyped = withRow({ outcomeKind: "not-built", naNoReason: true });
      const timingsOnly = (state) => {
        const d = tmp("decisions-timings");
        fs.writeFileSync(path.join(d, TASKS_MODULE.TIMINGS_FILE), JSON.stringify(state));
        const pending = TASKS_MODULE.firstDispatchPending(d, []);
        fs.rmSync(d, { recursive: true, force: true });
        return pending;
      };
      const noRecord = timingsOnly({ samples: [], running: {} });
      const samplesOnly = timingsOnly({ samples: [{ id: "a", weight: 1, minutes: 5 }] });
      const runningOnly = timingsOnly({ running: { a: { startedAt: "2026-09-30T00:00:00Z", token: "t" } } });
      check("T4 (unit): a well-formed timings file with no record leaves the folder pre-dispatch; one holding only a sample, or only a running clock, counts as a dispatch",
        () => noRecord === true && samplesOnly === false && runningOnly === false,
        () => ({ noRecord, samplesOnly, runningOnly }));
      fs.writeFileSync(path.join(bare, TASKS_MODULE.TIMINGS_FILE), "{ not json");
      const malformed = TASKS_MODULE.firstDispatchPending(bare, []);
      check("T4 (unit): the folder is pre-dispatch only with no nonce, no sub-agent outcome and no timings record; an unparseable timings file counts as a dispatch",
        () => pendingBare === true && nonce === false && malformed === false,
        () => ({ pendingBare, nonce, malformed }));
      check("T4 (unit): `built`, `not-built` and a `not-applicable` on a row the plan did not mark are sub-agent outcomes; the plan's boundary `not-applicable`, a `--decide` cell and a hand-typed word are not",
        () => built === false && notBuilt === false && asserted === false && boundary === true && decided === true && handTyped === true,
        () => ({ built, notBuilt, asserted, boundary, decided, handTyped }));
      fs.rmSync(bare, { recursive: true, force: true });
    }
    {
      const issuesOf = (extra, decisions = DEC) => runMigration(stManifest(extra.deliverableStatus, { decisionsWithoutDeliverable: extra.list }), decisions ? { decisions } : {}).noDeliverableIssues || [];
      const unknown = issuesOf({ list: ["D9"] });
      const clash = issuesOf({ list: ["D6"], deliverableStatus: { "main#method:onB": WONT("D6") } });
      const shape = issuesOf({ list: ["6"] });
      const notArray = issuesOf({ list: "D3" });
      const ok = issuesOf({ list: ["D3"] });
      check("T5: a marker item decisions.md does not hold, one a `wont-do` status also cites, one not shaped D<N>, and a non-array value are each refused; a resolvable D<N> is not",
        () => /does not resolve/.test(unknown[0]?.problem || "") && /wont-do/.test(clash[0]?.problem || "") && /D<N>/.test(shape[0]?.problem || "")
          && notArray.length === 1 && ok.length === 0,
        () => ({ unknown, clash, shape, notArray, ok }));
      const gapRun = runMigration(stManifest(undefined, { decisionsWithoutDeliverable: ["D9"] }), { decisions: DEC });
      check("T5: an invalid marker is a plan gap naming the item",
        () => planGaps(gapRun).some((g) => /decisionsWithoutDeliverable INVALID/.test(g) && g.includes("D9")) && /decisionsWithoutDeliverable/.test(gapRun.plan),
        () => planGaps(gapRun));
      const noFile = issuesOf({ list: ["D3"] }, null);
      const optional = runMigration(stManifest(undefined, { decisionsWithoutDeliverable: ["D3"] }), { decisionsOptional: true }).noDeliverableIssues || [];
      check("T5: with no decisions.md read the marker is refused, unless the mode reads decisions.md optionally",
        () => /no decisions\.md was read/.test(noFile[0]?.problem || "") && optional.length === 0, () => ({ noFile, optional }));
      const f = folder("decisions-marker-invalid", stManifest(undefined, { decisionsWithoutDeliverable: ["D9"] }), DEC_MD);
      const r = f.cli();
      check("T5: `--tasks` with an invalid marker exits 2 with NOTHING WRITTEN",
        () => r.status === 2 && /NOTHING WRITTEN/.test(r.stdout) && /D9/.test(r.stdout) && !fs.existsSync(f.dir),
        () => ({ status: r.status, out: r.stdout.slice(0, 500) }));
      fs.rmSync(f.base, { recursive: true, force: true });
    }
    {
      const withList = runMigration(stManifest(T1_STATUS, { decisionsWithoutDeliverable: ["D7"] }), { decisions: new Map([...DEC, ["D7", "kept as is"]]) });
      const empty = runMigration(stManifest(T1_STATUS, { decisionsWithoutDeliverable: [] }), { decisions: DEC });
      const end = withList.plan.slice(withList.plan.indexOf("### Won't do"));
      check("T6: the plan lists each decision in `decisionsWithoutDeliverable` with its title under `### Won't do`",
        () => withList.noDeliverableIssues.length === 0 && /manifest\.decisionsWithoutDeliverable/.test(end) && /- D7 — kept as is/.test(end),
        () => end.slice(0, 900));
      const noMarkerPlan = (run) => run.plan.replace(/\*\*Plan version:\*\* `plan-[0-9a-f]+`/, "");
      check("T6: an empty or absent `decisionsWithoutDeliverable` prints no line — the plan reads as without the key",
        () => !/decisionsWithoutDeliverable/.test(empty.plan) && noMarkerPlan(empty) === noMarkerPlan(RUN_ST),
        () => ({ has: /decisionsWithoutDeliverable/.test(empty.plan) }));
    }
  }
}

console.log("\n===== a withheld feature: its decision lives in `manifest.deliverableStatus` =====");
// "Connected to" with no registry evidence: the cut builds nothing for it until a status answers it, and a `build`
// answer is a build row like any feature's.
{
  const connBody = `define("MPage",[],function(){return{entitySchemaName:"M",details:{EntityConnections:{schemaName:"EntityConnectionsDetailV2",entitySchemaName:"EntityConnection",filter:{masterColumn:"Id",detailColumn:"SysModuleEntity"}}},diff:[{operation:"insert",name:"T",parentName:"Tabs",values:{itemType:15,isTab:true}},{operation:"insert",name:"EntityConnections",parentName:"T",values:{itemType:2}},{operation:"insert",name:"MainF",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"MainF"}}]};});`;
  const DEC = new Map([["D6", "Connections block on"], ["D7", "Connected to is not carried over"]]);
  const CONFIRM = "confirm:feature-component-unavailable:EntityConnectionsDetailV2";
  const LABEL = { [CONFIRM]: "[feature-component-unavailable] EntityConnectionsDetailV2", "feature:Connections": "Connections (`crt.Connections`)" };
  const cutConn = (label, deliverableStatus) => {
    const m = { ...manifestOf(), schemas: [{ pkg: "P", body: connBody }], detailSchemas: {}, childPageSchemas: {}, deliverableStatus };
    const run = runMigration(m, { decisions: DEC });
    const base = tmp(label);
    const dir = path.join(base, "build-tasks");
    const set = syncTaskDir(dir, run, { ...optsOf(m), decisions: DEC });
    const rows = readTaskDir(dir).flatMap((t) => t.rows.map((r) => ({ ...r, task: t })));
    fs.rmSync(base, { recursive: true, force: true });
    return { run, set, byId: (id) => rows.find((r) => r.task.pageKey === "main" && r.label.startsWith(LABEL[id])) };
  };
  const open = cutConn("withheld-open", undefined);
  check("withheld feature: with no status the cut holds no `feature:Connections` build row, and its confirm row stays open",
    () => !open.set.refused && !open.byId("feature:Connections") && open.byId(CONFIRM) && !open.byId(CONFIRM).outcomeKind,
    () => ({ refused: open.set.problems, confirm: open.byId(CONFIRM) }));
  for (const [n, id] of ["feature:Connections", CONFIRM].entries()) {
    const built = cutConn(`withheld-build-${n}`, { [`main#${id}`]: { status: "build", decision: "D6" } });
    check(`withheld feature: \`build\` with a D<N> on \`${id}\` cuts an open build row gated on \`crt.Connections\``,
      () => built.run.statusIssues.length === 0 && !built.set.refused && built.byId("feature:Connections")
        && !built.byId("feature:Connections").outcomeKind && /crt\.Connections/.test(built.byId("feature:Connections").label),
      () => ({ issues: built.run.statusIssues, refused: built.set.problems, row: built.byId("feature:Connections") }));
    const dropped = cutConn(`withheld-wontdo-${n}`, { [`main#${id}`]: { status: "wont-do", decision: "D7" } });
    check(`withheld feature: \`wont-do\` on \`${id}\` closes its confirm row at the cut with the decision — no build row`,
      () => dropped.run.statusIssues.length === 0 && !dropped.set.refused && !dropped.byId("feature:Connections")
        && dropped.byId(CONFIRM)?.outcomeKind === "wont-do" && dropped.byId(CONFIRM).outcome === "wont-do — Connected to is not carried over (D7)",
      () => ({ issues: dropped.run.statusIssues, refused: dropped.set.problems, confirm: dropped.byId(CONFIRM) }));
  }
}

console.log("\n===== a folder cut with one aggregate Fields / Related lists row =====");
{
  const FIX = path.join(DIR, "fixtures", "tasks-aggregate-rows");
  const m = JSON.parse(fs.readFileSync(path.join(FIX, "manifest.json"), "utf8"));
  const copy = (label) => { const base = tmp(label); fs.cpSync(FIX, base, { recursive: true }); return { base, dir: path.join(base, "build-tasks") }; };
  const cliIn = (base, ...args) => cliFileApproved(path.join(base, "manifest.json"), "--tasks", path.join(base, "build-tasks"), ...args);
  const snapOf = (dir) => fs.readdirSync(dir).sort().map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8")]);
  const FILE = "task-run-whole-migration-89143b68.md";
  const edit = (dir, fn) => { const f = path.join(dir, FILE); fs.writeFileSync(f, fn(fs.readFileSync(f, "utf8"))); };
  const blankAggregates = (text) => setOutcome(setOutcome(text, 35, "—"), 36, "—").replace(/^decisions: .*$/m, "decisions: ");
  {
    const { base, dir } = copy("aggregate-recorded");
    const before = snapOf(dir);
    const r = cliIn(base);
    const set = syncTaskDir(dir, runMigration(m), { ...checklistOpts(m), decisions: new Map([["D3", "not carried over"]]) });
    check("aggregate rows: a recorded `built` on `Fields — N expected` and a decided `Related lists — N expected` refuse the sync — exit 2, NOTHING WRITTEN, both rows named, the folder byte-identical",
      () => r.status === 2 && /NOTHING WRITTEN/.test(r.stdout) && r.stdout.includes(`${FILE} row 35 (Fields — 2 expected)`)
        && r.stdout.includes(`${FILE} row 36 (Related lists — 2 expected)`) && set.refused && set.refusal === TASKS_MODULE.REFUSED_RETIRED
        && JSON.stringify(snapOf(dir)) === JSON.stringify(before),
      () => ({ status: r.status, out: r.stdout.slice(0, 700), refusal: set.refusal }));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    const { base, dir } = copy("aggregate-remedy");
    edit(dir, blankAggregates);
    // With the recorded cells emptied nothing in the folder shows a dispatch, so D3, cited by no row any more,
    // refuses the sync before the first dispatch; the refusal lists the related-list ids its status remedy takes.
    const blanked = snapOf(dir);
    const chained = cliIn(base);
    const chainedSet = syncTaskDir(dir, runMigration(m), { ...checklistOpts(m), decisions: new Map([["D3", "not carried over"]]), refuseUnaccounted: true });
    const listIds = ["main#related-list:R1D", "main#related-list:R2D"];
    check("aggregate rows: with the aggregate cells and their `decisions:` entry emptied on a folder with no dispatch, the next sync refuses on the decision no row cites — exit 2, NOTHING WRITTEN, D3 and both related-list ids named, the folder byte-identical",
      () => chained.status === 2 && /NOTHING WRITTEN/.test(chained.stdout) && /D3 — not carried over/.test(chained.stdout)
        && listIds.every((k) => chained.stdout.includes(k))
        && chainedSet.refused && chainedSet.refusal === TASKS_MODULE.REFUSED_DECISIONS && JSON.stringify(snapOf(dir)) === JSON.stringify(blanked),
      () => ({ status: chained.status, out: chained.stdout.slice(0, 700), refusal: chainedSet.refusal }));
    const statuses = Object.fromEntries(listIds.map((k) => [k, { status: "wont-do", decision: "D3" }]));
    fs.writeFileSync(path.join(base, "manifest.json"), JSON.stringify({ ...m, deliverableStatus: statuses }));
    const remedied = cliIn(base);
    const closed = readTaskDir(dir).find((t) => t.file === FILE);
    const closedLists = (closed?.rows || []).map((r, i) => [r.label, i + 1]).filter(([l]) => /^Related list `R[12]D`$/.test(l));
    const closedMap = closed?.decisions instanceof Map ? closed.decisions : parseDecisionsMap(closed?.decisions);
    const closedSnap = snapOf(dir);
    cliIn(base);
    check("aggregate rows: with decisions.md in place and D3 recorded as a status on each related list, the folder syncs onto per-item rows that arrive `wont-do (D3)`, and a further sync writes nothing",
      () => remedied.status === 0 && closedLists.length === 2
        && closedLists.every(([, n]) => closed.rows[n - 1].outcome === "wont-do — not carried over (D3)" && closedMap.get(n) === "D3=")
        && JSON.stringify(snapOf(dir)) === JSON.stringify(closedSnap),
      () => ({ status: remedied.status, out: remedied.stdout.slice(0, 400), rows: closedLists.map(([, n]) => [closed?.rows[n - 1]?.outcome, closedMap.get(n)]) }));
    const written = fs.readFileSync(path.join(dir, FILE), "utf8");
    check("task card: a folder synced by the CLI with decisions.md in place writes the decisions in force into the task file — the writer does not re-read decisions.md",
      () => written.includes(TASK_CARD_HEADING) && written.includes("- `D3` — not carried over"),
      () => written.slice(written.indexOf(TASK_CARD_HEADING), written.indexOf("## Deliverables")));
    fs.rmSync(base, { recursive: true, force: true });
  }
  {
    // A folder with a dispatch record takes the remedy as written: the sync passes and each related list takes its
    // own `--decide`.
    const { base, dir } = copy("aggregate-remedy-dispatched");
    edit(dir, blankAggregates);
    const taskId = readTaskDir(dir).find((t) => t.file === FILE).id;
    fs.writeFileSync(path.join(dir, TASKS_MODULE.TIMINGS_FILE), JSON.stringify({ samples: [{ id: taskId, weight: 1, minutes: 5 }], running: {} }));
    const synced = cliIn(base);
    const task = readTaskDir(dir).find((t) => t.file === FILE);
    const lists = (task?.rows || []).map((r, i) => [r.label, i + 1]).filter(([l]) => /^Related list `R[12]D`$/.test(l));
    const decided = lists.map(([, n]) => cliIn(base, "--decide", "D3", "--wont-do", "--row", `${task.id}:${n}`).status);
    cliIn(base);
    const after = readTaskDir(dir).find((t) => t.file === FILE);
    const map = after.decisions instanceof Map ? after.decisions : parseDecisionsMap(after.decisions);
    const settled = snapOf(dir);
    cliIn(base);
    check("aggregate rows: with the aggregate cells emptied on a dispatched folder the sync writes per-item rows, each related list takes its own `--decide`, and a further sync writes nothing",
      () => synced.status === 0 && lists.length === 2 && decided.every((s) => s === 0)
        && lists.every(([, n]) => after.rows[n - 1].outcomeKind === "wont-do" && map.get(n) === "D3")
        && JSON.stringify(snapOf(dir)) === JSON.stringify(settled),
      () => ({ synced: synced.status, err: synced.stdout.slice(0, 400), lists, decided, rows: lists.map(([, n]) => [after.rows[n - 1]?.outcome, map.get(n)]) }));
    fs.rmSync(base, { recursive: true, force: true });
  }
}

console.log("\n===== the record files exist from slicing on, and a re-slice merges into them =====");
// A builder files its evidence record during the build, so `evidence.json` / `judge.json` / `recorded.json` must
// already exist when the first build task starts — not only after the `--reads` step that runs once every build
// task is done. Every task-folder mode writes them into the MIGRATION folder (the parent of the task folder), and
// writing into an existing file only ever ADDS a missing id.
{
  const RECORD_FILES = ["evidence.json", "judge.json", "recorded.json"];
  const PLAN = readPlan(RUN, checklistOpts(MANIFEST));
  const PLAN2 = readPlan(RUN2, checklistOpts(MANIFEST2));
  const readJson = (base, f) => (fs.existsSync(path.join(base, f)) ? JSON.parse(fs.readFileSync(path.join(base, f), "utf8")) : {});
  const recordState = (base) => Object.fromEntries(RECORD_FILES.map((f) => [f, fs.existsSync(path.join(base, f))
    ? fs.readFileSync(path.join(base, f), "utf8").slice(0, 120) : null]));
  check("record files (anti-vacuity): the fixture publishes evidence ids, and the grown plan publishes one the first does not",
    () => PLAN.evidenceIds.length > 0 && PLAN2.evidenceIds.some((id) => !PLAN.evidenceIds.includes(id)),
    () => ({ a: PLAN.evidenceIds, b: PLAN2.evidenceIds }));

  const base = tmp("records");
  const dir = path.join(base, "build-tasks");
  const run = cliTasks(["--tasks", dir], MANIFEST);
  check("record files: `--tasks` on a fresh folder writes `evidence.json` and `judge.json` beside the task folder with EVERY published id already a key — the first builder files into a file that exists",
    () => run.status === 0 && ["evidence.json", "judge.json"].every((f) => {
      const doc = readJson(base, f);
      return PLAN.evidenceIds.every((id) => Object.hasOwn(doc, id));
    }),
    () => ({ status: run.status, stderr: run.stderr, files: fs.readdirSync(base), state: recordState(base) }));
  check("record files: the empty value beside each id is the one `--reads` writes — both findings lists scaffolded on an evidence record, `convincing: null` on a verdict",
    () => {
      const ev = readJson(base, "evidence.json"), ju = readJson(base, "judge.json");
      return PLAN.evidenceIds.every((id) => Array.isArray(ev[id].findings) && Array.isArray(ev[id].findingsRaised)
        && ev[id].referencePage === "" && ju[id].convincing === null);
    }, () => recordState(base));
  check("record files: `recorded.json` follows the plan — written with every builder-recorded key when the plan has any, absent when it has none",
    () => PLAN.builderRecorded.length
      ? PLAN.builderRecorded.every((b) => readJson(base, "recorded.json")[b.reachabilityKey] === null)
      : !fs.existsSync(path.join(base, "recorded.json")),
    () => ({ builderRecorded: PLAN.builderRecorded, state: recordState(base) }));

  // A filed value, an id the plan does not publish, and a verdict — all three must come back untouched.
  const ownId = PLAN.evidenceIds[0];
  const filed = { referencePage: "Contacts_FormPage", components: ["crt.Input", "crt.ComboBox"], findings: ["kept"], findingsRaised: [], note: "ünïcode · `tick`" };
  const ev = readJson(base, "evidence.json");
  ev[ownId] = filed;
  ev["gone#quality-gates"] = { referencePage: "Old" };
  fs.writeFileSync(path.join(base, "evidence.json"), JSON.stringify(ev, null, 2) + "\n");
  const ju = readJson(base, "judge.json");
  ju[ownId] = { convincing: true, why: "names the page and the components" };
  fs.writeFileSync(path.join(base, "judge.json"), JSON.stringify(ju, null, 2) + "\n");
  const grown = cliTasks(["--tasks", dir], MANIFEST2);
  const ev2 = readJson(base, "evidence.json"), ju2 = readJson(base, "judge.json");
  const added = PLAN2.evidenceIds.filter((id) => !PLAN.evidenceIds.includes(id));
  check("record files: a re-slice after the plan GAINS an evidence id inserts that id into both files — a page added to the plan gets a slot without anyone retyping its id",
    () => grown.status === 0 && added.length > 0 && added.every((id) => id in ev2 && id in ju2)
      && PLAN2.evidenceIds.every((id) => id in ev2 && id in ju2),
    () => ({ status: grown.status, stderr: grown.stderr, added, keys: Object.keys(ev2) }));
  check("record files: …and a value already filed is kept BYTE-IDENTICAL, in both files — the merge adds keys, it never rewrites an answer",
    () => JSON.stringify(ev2[ownId]) === JSON.stringify(filed)
      && JSON.stringify(ju2[ownId]) === JSON.stringify({ convincing: true, why: "names the page and the components" }),
    () => ({ evidence: ev2[ownId], judge: ju2[ownId] }));
  check("record files: …and a key the plan does not publish is KEPT — dropping it would delete a record somebody filed",
    () => JSON.stringify(ev2["gone#quality-gates"]) === JSON.stringify({ referencePage: "Old" }),
    () => Object.keys(ev2));
  const before = fs.readFileSync(path.join(base, "evidence.json"), "utf8");
  cliTasks(["--tasks", dir], MANIFEST2);
  check("record files: a re-slice with nothing to add leaves the file's bytes exactly as they were",
    () => fs.readFileSync(path.join(base, "evidence.json"), "utf8") === before,
    () => fs.readFileSync(path.join(base, "evidence.json"), "utf8").slice(0, 200));

  // An unparseable file is somebody's record the engine cannot read. Reported, never replaced.
  const broken = "{ \"main#quality-gates\": { \"referencePage\": \"half-writ";
  fs.writeFileSync(path.join(base, "judge.json"), broken);
  const reported = cliTasks(["--tasks", dir], MANIFEST2);
  check("record files: an UNPARSEABLE existing file is reported by name on stdout and left byte for byte as it was — the engine cannot tell what it holds, so it never overwrites it",
    () => reported.status === 0 && fs.readFileSync(path.join(base, "judge.json"), "utf8") === broken
      && /judge\.json/.test(reported.stdout || "") && /not overwritten|left as it is|NOT (READ|WRITTEN)/i.test(reported.stdout || ""),
    () => ({ status: reported.status, stdout: (reported.stdout || "").slice(-600), back: fs.readFileSync(path.join(base, "judge.json"), "utf8") }));
  fs.writeFileSync(path.join(base, "judge.json"), JSON.stringify(ju2, null, 2) + "\n");

  // `--next` and `--start` read the cut, so they keep the files current the same way.
  for (const f of RECORD_FILES) fs.rmSync(path.join(base, f), { force: true });
  const next = cliTasks(["--tasks", dir, "--next"], MANIFEST2);
  check("record files: `--next` writes them too — a folder whose record files went missing gets them back from the mode the orchestrator runs most",
    () => [0, 2].includes(next.status) && PLAN2.evidenceIds.every((id) => id in readJson(base, "evidence.json")),
    () => ({ status: next.status, stderr: next.stderr, state: recordState(base) }));
  // `--start` on a PAGE BUILD task: the page it builds files its own records, the `Quality gates` one included.
  // The CLI's own budget keeps this small plan in one Whole-migration task, so the folder is cut by a split that
  // gives every page its own build item.
  const startBase = tmp("records-start");
  const startDir = path.join(startBase, "build-tasks");
  const startSplit = path.join(startBase, "split.json");
  fs.writeFileSync(startSplit, JSON.stringify({ planVersion: RUN.planVersion, items: FULL_SPLIT.items }, null, 2));
  const cutStart = cliTasks(["--tasks", startDir, "--split", startSplit], MANIFEST);
  // The page's dependencies are dispatched and closed first, so `--start` opens the page task itself.
  const pageTask = syncTaskDir(startDir, RUN, checklistOpts(MANIFEST)).tasks.find((t) => t.artifact === "page:main");
  check("record files (anti-vacuity): the per-page cut holds a page build task to start",
    () => pageTask != null, () => ({ cut: [cutStart.status, (cutStart.stdout || "").slice(0, 300)] }));
  clearDepsOf(startDir, pageTask.id, RUN, checklistOpts(MANIFEST));
  const startable = startableTasks(syncTaskDir(startDir, RUN, checklistOpts(MANIFEST)), startDir).startable;
  const startedPage = pageTask.artifact.slice("page:".length);
  const pageIds = PLAN.evidenceIds.filter((id) => id.startsWith(`${startedPage}#`));
  check("record files (anti-vacuity): that page publishes evidence ids, its `#quality-gates` record among them, and its task is startable once its dependencies closed",
    () => pageIds.length > 0 && pageIds.includes(`${startedPage}#quality-gates`) && startable.some((t) => t.id === pageTask.id),
    () => ({ pageIds, startable: startable.map((t) => [t.id, t.artifact]) }));
  for (const f of RECORD_FILES) fs.rmSync(path.join(startBase, f), { force: true });
  const started = cliTasks(["--tasks", startDir, "--start", pageTask.id], MANIFEST);
  check("record files: `--start` on the page build task marks it in-progress and hands back its dispatch token",
    () => started.status === 0 && readTaskDir(startDir).find((t) => t.id === pageTask.id)?.status === "in-progress"
      && (started.stdout || "").includes(`DISPATCH TOKEN for \`${pageTask.id}\``),
    () => ({ status: started.status, stdout: (started.stdout || "").slice(0, 400), stderr: started.stderr }));
  check("record files: `--start` on a page build task writes them too — `evidence.json` and `judge.json` hold every evidence id of THAT page, its `#quality-gates` record included",
    () => ["evidence.json", "judge.json"].every((f) => pageIds.every((id) => Object.hasOwn(readJson(startBase, f), id))),
    () => ({ task: [pageTask.id, pageTask.artifact], pageIds, state: recordState(startBase) }));
  fs.rmSync(startBase, { recursive: true, force: true });

  // `--handoff` keeps them current too: the fresh session resumes into a folder whose record files exist.
  const hoBase = tmp("records-handoff");
  const hoDir = path.join(hoBase, "mig", "build-tasks");
  const hoManifest = path.join(hoBase, "scratch", "manifest.json");
  fs.mkdirSync(path.dirname(hoManifest), { recursive: true });
  fs.writeFileSync(hoManifest, JSON.stringify(MANIFEST));
  const cliHo = (...args) => spawnSync(process.execPath, [MIGRATE, hoManifest, ...args], { encoding: "utf8" });
  const hoFolder = path.dirname(hoDir);
  fs.mkdirSync(hoFolder, { recursive: true });
  fs.writeFileSync(path.join(hoFolder, "decisions.md"), "# Decisions And Approvals\n\n## 2026-09-30 — Plan approved\n"
    + `- Decision: build the plan\n- Approved by: user\n- Plan version: \`${RUN.planVersion}\`\n`);
  fs.writeFileSync(path.join(hoFolder, "worklog.md"), "# Worklog\n\n## 2026-09-30 — plan approved, build sliced\n- Scope: slicing\nRoute: agent\nBrowser: page-smoke\n");
  cliHo("--tasks", hoDir);
  for (const f of RECORD_FILES) fs.rmSync(path.join(hoFolder, f), { force: true });
  const handedOff = cliHo("--tasks", hoDir, "--handoff");
  check("record files: `--handoff` recreates deleted record files with EVERY published id — the fresh session's first builder files into a file that exists",
    () => handedOff.status === 0 && fs.existsSync(path.join(hoFolder, "resume.md"))
      && ["evidence.json", "judge.json"].every((f) => PLAN.evidenceIds.every((id) => Object.hasOwn(readJson(hoFolder, f), id)))
      && PLAN.builderRecorded.every((b) => Object.hasOwn(readJson(hoFolder, "recorded.json"), b.reachabilityKey)),
    () => ({ status: handedOff.status, stdout: (handedOff.stdout || "").slice(0, 600), stderr: handedOff.stderr, state: recordState(hoFolder) }));
  fs.rmSync(hoBase, { recursive: true, force: true });

  // A record file that parses as JSON but not as an OBJECT — `[]` or `null` — is as unreadable as broken JSON.
  for (const [label, text] of [["an array", "[]\n"], ["null", "null\n"]]) {
    const seededBase = tmp("records-non-object");
    const seededDir = path.join(seededBase, "build-tasks");
    fs.mkdirSync(seededBase, { recursive: true });
    fs.writeFileSync(path.join(seededBase, "evidence.json"), text);
    const seeded = cliTasks(["--tasks", seededDir], MANIFEST);
    check(`record files: \`evidence.json\` holding ${label} stays BYTE-IDENTICAL after \`--tasks\`, and the run names it as unreadable`,
      () => seeded.status === 0 && fs.readFileSync(path.join(seededBase, "evidence.json"), "utf8") === text
        && /`evidence\.json`[^\n]*could not be read as a JSON object/.test(seeded.stdout || ""),
      () => ({ status: seeded.status, back: fs.readFileSync(path.join(seededBase, "evidence.json"), "utf8"), stdout: (seeded.stdout || "").slice(-500) }));
    fs.rmSync(seededBase, { recursive: true, force: true });
  }

  // `--reads` runs the same merge: it adds an id the file lacks and keeps every filed value.
  const filedAgain = readJson(base, "evidence.json");
  filedAgain[ownId] = filed;
  delete filedAgain[added[0]];
  fs.writeFileSync(path.join(base, "evidence.json"), JSON.stringify(filedAgain, null, 2) + "\n");
  const reads = cliTasks(["--reads", base], MANIFEST2);
  const ev3 = readJson(base, "evidence.json");
  check("record files: `--reads` merges the same way — the missing id is added and the filed value survives",
    () => reads.status === 0 && added[0] in ev3 && JSON.stringify(ev3[ownId]) === JSON.stringify(filed),
    () => ({ status: reads.status, stderr: reads.stderr, keys: Object.keys(ev3) }));

  // A record file the process cannot read or write at all — here a DIRECTORY where `evidence.json` belongs — is
  // a warning on the mode's answer, never a crash of the mode.
  const blockedBase = tmp("records-blocked");
  const blockedDir = path.join(blockedBase, "build-tasks");
  fs.mkdirSync(path.join(blockedBase, "evidence.json"));
  const blockedTasks = cliTasks(["--tasks", blockedDir], MANIFEST2);
  const blockedNext = cliTasks(["--tasks", blockedDir, "--next"], MANIFEST2);
  const failureWarned = (r) => /NOT brought up to date/.test(r.stdout || "") && (r.stdout || "").includes(blockedBase);
  check("record files: a record file the engine cannot touch (a directory named `evidence.json`) makes `--tasks` print the failure as a warning and exit normally",
    () => blockedTasks.status === 0 && failureWarned(blockedTasks) && /--- progress ---/.test(blockedTasks.stdout),
    () => ({ status: blockedTasks.status, stdout: (blockedTasks.stdout || "").slice(-600), stderr: (blockedTasks.stderr || "").slice(0, 600) }));
  check("record files: …and `--next` still names the startable task with its `--start` command, the warning beside it",
    () => [0, 2].includes(blockedNext.status) && failureWarned(blockedNext) && /--start /.test(blockedNext.stdout),
    () => ({ status: blockedNext.status, stdout: (blockedNext.stdout || "").slice(-600), stderr: (blockedNext.stderr || "").slice(0, 600) }));
  fs.rmSync(blockedBase, { recursive: true, force: true });
  fs.rmSync(base, { recursive: true, force: true });

  // A builder filing a record WHILE a mode merges. The racer writes the builder's value into `evidence.json` each
  // time the merge reads that file, up to `fires` times — between the merge's read and its replace.
  const raceBase = tmp("records-race");
  const evFile = path.join(raceBase, "evidence.json");
  const [builderId, missingId] = [PLAN.evidenceIds[0], PLAN.evidenceIds.at(-1)];
  const seedRace = () => {
    for (const f of fs.readdirSync(raceBase)) fs.rmSync(path.join(raceBase, f), { force: true });
    const seed = Object.fromEntries(PLAN.evidenceIds.filter((id) => id !== missingId).map((id) => [id, { referencePage: "" }]));
    fs.writeFileSync(evFile, JSON.stringify(seed, null, 2) + "\n");
  };
  const withRacer = (fires, fn) => {
    const realRead = fs.readFileSync;
    let fired = 0;
    fs.readFileSync = (p, ...rest) => {
      const out = realRead(p, ...rest);
      if (path.resolve(String(p)) === path.resolve(evFile) && fired < fires) {
        fired += 1;
        const doc = JSON.parse(realRead(evFile, "utf8"));
        doc[builderId] = { referencePage: "Raced_FormPage", components: ["crt.Input"], findings: ["mine"], findingsRaised: [], n: fired };
        fs.writeFileSync(evFile, JSON.stringify(doc, null, 2) + "\n");
      }
      return out;
    };
    try { return fn(); } finally { fs.readFileSync = realRead; }
  };
  const tempsLeft = () => fs.readdirSync(raceBase).filter((f) => f.endsWith(".tmp"));
  check("record files (anti-vacuity): the plan publishes at least two evidence ids, so one can be filed and another missing",
    () => builderId && missingId && builderId !== missingId, () => PLAN.evidenceIds);
  seedRace();
  const raced = withRacer(1, () => ensureRecordFiles(raceBase, PLAN));
  const racedDoc = JSON.parse(fs.readFileSync(evFile, "utf8"));
  check("record files: a builder that files a record between the merge's read and its replace KEEPS that record — the merge re-reads the fresh file and adds only the id still missing",
    () => raced.written.includes("evidence.json") && racedDoc[builderId]?.referencePage === "Raced_FormPage"
      && racedDoc[builderId]?.n === 1 && Object.hasOwn(racedDoc, missingId) && tempsLeft().length === 0,
    () => ({ raced, builder: racedDoc[builderId], missing: Object.hasOwn(racedDoc, missingId), temps: tempsLeft() }));
  seedRace();
  const contended = withRacer(Infinity, () => ensureRecordFiles(raceBase, PLAN));
  const contendedDoc = JSON.parse(fs.readFileSync(evFile, "utf8"));
  check("record files: a file that changes under EVERY merge attempt is left to the other writer and reported as contended — its latest record stands and no temp file is left behind",
    () => contended.contended.includes("evidence.json") && !contended.written.includes("evidence.json")
      && contendedDoc[builderId]?.n >= MERGE_ATTEMPTS && !Object.hasOwn(contendedDoc, missingId) && tempsLeft().length === 0
      && /was busy/.test(recordFilesWarning(raceBase, contended) || ""),
    () => ({ contended, builder: contendedDoc[builderId], temps: tempsLeft() }));

  // A rename the OS refuses while another process holds the file (EPERM / EBUSY / EACCES on Windows) is retried,
  // then the file is reported as contended; any other rename error is not a busy file.
  const lockError = (code) => Object.assign(new Error(`${code}: operation not permitted, rename`), { code });
  const withLockedRename = (failures, code, fn) => {
    const realRename = fs.renameSync;
    let calls = 0;
    fs.renameSync = (...args) => {
      calls += 1;
      if (calls <= failures) throw lockError(code);
      return realRename(...args);
    };
    try { return { result: fn(), calls }; } finally { fs.renameSync = realRename; }
  };
  check("record files: `isRenameLockError` classifies EPERM, EBUSY and EACCES as a busy file, and nothing else",
    () => ["EPERM", "EBUSY", "EACCES"].every((c) => isRenameLockError(lockError(c)))
      && !["ENOSPC", "EISDIR", "ENOENT"].some((c) => isRenameLockError(lockError(c))) && !isRenameLockError(null),
    () => "classification");
  seedRace();
  const brief = withLockedRename(RENAME_ATTEMPTS - 1, "EPERM", () => ensureRecordFiles(raceBase, PLAN));
  check("record files: a rename refused fewer times than the retry budget succeeds on a later try — the file is written with the missing id",
    () => brief.result.written.includes("evidence.json") && Object.hasOwn(JSON.parse(fs.readFileSync(evFile, "utf8")), missingId)
      && tempsLeft().length === 0,
    () => ({ result: brief.result, calls: brief.calls, temps: tempsLeft() }));
  seedRace();
  const seededBytes = fs.readFileSync(evFile, "utf8");
  const held = withLockedRename(Infinity, "EBUSY", () => ensureRecordFiles(raceBase, PLAN));
  check("record files: a rename refused on every try reports the file as contended — the file keeps its bytes, no temp file is left, and nothing throws",
    () => held.result.contended.includes("evidence.json") && fs.readFileSync(evFile, "utf8") === seededBytes && tempsLeft().length === 0,
    () => ({ result: held.result, calls: held.calls, temps: tempsLeft() }));
  check("record files: the merge keeps its own short budget — RENAME_ATTEMPTS renames per contended file, not the ledger's longer LEDGER_RENAME",
    () => held.result.contended.length > 0 && held.calls === RENAME_ATTEMPTS * held.result.contended.length,
    () => ({ calls: held.calls, contended: held.result.contended }));
  // The rename stub patches this process's `fs`, so the merge runs in-process through `ensureRecordFiles`, the call
  // every mode makes, `--reads` included.
  check("record files: …and that contended result renders the warning line every mode prints, `--reads` included, rather than an exception",
    () => /was busy/.test(recordFilesWarning(raceBase, held.result) || ""), () => held.result);

  // A file that does not parse on the first read because a builder is mid-write, and parses on the second: the
  // merge treats it as raced and retries, so it is merged rather than reported as unreadable.
  seedRace();
  const halfWritten = Buffer.from("{ \"half\": ");
  const realRead = fs.readFileSync;
  let midReads = 0;
  fs.readFileSync = (p, ...rest) => {
    if (path.resolve(String(p)) !== path.resolve(evFile)) return realRead(p, ...rest);
    midReads += 1;
    return midReads === 1 ? halfWritten : realRead(p, ...rest);
  };
  let midWrite;
  try { midWrite = ensureRecordFiles(raceBase, PLAN); } finally { fs.readFileSync = realRead; }
  check("record files: a file unparseable on the first read and whole on the second is MERGED, not reported unreadable — only bytes that stay unparseable are",
    () => midWrite.written.includes("evidence.json") && !midWrite.unreadable.includes("evidence.json")
      && Object.hasOwn(JSON.parse(fs.readFileSync(evFile, "utf8")), missingId),
    () => ({ midWrite, reads: midReads }));
  fs.rmSync(raceBase, { recursive: true, force: true });
}

console.log("\n===== the filed half of a page's quality gate belongs to the page's LAST build task =====");
// The `quality:ran` row says the design pass ran and its record was filed. Filing is the builder's act and the
// review only judges it, so the row goes to the build task that finishes the page and the review keeps the judged
// row alone.
{
  const FILED = "quality:ran", JUDGED = "quality:judged";
  const hasRow = (t, id) => t.rows.some((r) => r.deliverableId === id);
  const writersOf = (set, artifact) => set.tasks.filter((t) => t.artifact === artifact).sort((a, b) => a.order - b.order);
  const mainWriters = writersOf(SET5, "page:main");
  check("filed gate (anti-vacuity): the bulk fixture really cuts `page:main` into several build tasks",
    () => mainWriters.length > 1, () => SET5.tasks.map((t) => `${t.order}:${t.artifact}·${t.group}`));
  check("filed gate: a page cut into several build tasks carries `quality:ran` in its LAST build task only",
    () => hasRow(mainWriters.at(-1), FILED) && mainWriters.slice(0, -1).every((t) => !hasRow(t, FILED)),
    () => mainWriters.map((t) => ({ order: t.order, rows: t.rows.map((r) => r.deliverableId || "—") })));
  check("filed gate: …and it is that task's LAST row — the design pass looks at the page every other row of the task built",
    () => mainWriters.at(-1).rows.at(-1).deliverableId === FILED,
    () => mainWriters.at(-1).rows.map((r) => r.deliverableId || r.label.slice(0, 30)));
  check("filed gate: the page's review task carries the judged row and nothing else of the gate",
    () => {
      const review = SET5.tasks.find((t) => t.artifact === "review:main");
      return review && hasRow(review, JUDGED) && !hasRow(review, FILED) && review.writesTo === "";
    }, () => SET5.tasks.find((t) => t.artifact === "review:main")?.rows.map((r) => r.deliverableId));
  check("filed gate: the review still waits on EVERY build task of the page it judges, the one that files the record included",
    () => {
      const review = SET5.tasks.find((t) => t.artifact === "review:main");
      return mainWriters.every((w) => review.dependsOn.includes(w.id));
    }, () => ({ deps: SET5.tasks.find((t) => t.artifact === "review:main")?.dependsOn, writers: mainWriters.map((t) => t.id) }));
  check("filed gate: on every page of the per-artifact cut exactly ONE task owns `quality:ran`, and it is that page's last writer",
    () => ["main", "child:C1", "child:G1", LIST_PAGE_KEY].every((k) => {
      const owners = SET.tasks.filter((t) => t.rows.some((r) => r.deliverableId === FILED && r.pageKey === k));
      // A wiring task writes the child entities' add-ons, not this page, so it is not one of the page's writers.
      const writers = SET.tasks.filter((t) => t.writesTo && !t.writesTo.startsWith("wiring:") && t.rows.some((r) => r.pageKey === k));
      const last = writers.sort((a, b) => a.order - b.order).at(-1);
      return owners.length === 1 && owners[0] === last;
    }), () => SET.tasks.map((t) => `${t.order}:${t.artifact}[${t.rows.map((r) => r.deliverableId || "·").join(",")}]`));
  const collapsed = buildTaskSet(RUN, checklistOpts(MANIFEST));
  const whole = collapsed.tasks.find((t) => t.artifact === ARTIFACT_WHOLE);
  const wholeReview = collapsed.tasks.find((t) => t.artifact === "review:whole");
  check("filed gate: in a COLLAPSED run the Whole-migration task owns every page's `quality:ran` and the review owns only the judged rows",
    () => whole && wholeReview
      && ["main", "child:C1", "child:G1", LIST_PAGE_KEY].every((k) => whole.rows.some((r) => r.deliverableId === FILED && r.pageKey === k))
      && !hasRow(wholeReview, FILED) && hasRow(wholeReview, JUDGED),
    () => collapsed.tasks.map((t) => `${t.artifact}[${t.rows.map((r) => r.deliverableId || "·").join(",")}]`));
  check("filed gate: the row text is unchanged by the move — it is the plan's row, so `--verify` resolves it as before",
    () => {
      const plan = GROUPS.find((g) => g.pageKey === "main" && g.baseTitle === "Quality gates").rows.find((r) => r.deliverableId === FILED);
      return SET.tasks.some((t) => t.writesTo && t.rows.some((r) => r.label === plan.label && r.group === "Quality gates"));
    }, () => "the filed row by label");

  // A folder whose review task holds the filed row with an Outcome on it: re-slicing moves the row to the page's
  // last build task, and the Outcome moves with it.
  const d = path.join(tmp("filed-carry"), "build-tasks");
  const first = syncTaskDir(d, RUN5, OPTS5);
  const lastBuild = writersOf(first, "page:main").at(-1);
  const review = first.tasks.find((t) => t.artifact === "review:main");
  const filedRow = lastBuild.rows.find((r) => r.deliverableId === FILED);
  let carried = null;
  if (filedRow && review) {
    // The filed row in the review task, and absent from the build task.
    const oldReview = { ...review, rows: [filedRow, ...review.rows] };
    const oldBuild = { ...lastBuild, rows: lastBuild.rows.filter((r) => r !== filedRow) };
    fs.writeFileSync(path.join(d, oldBuild.file), renderTaskFile(oldBuild, first));
    fs.writeFileSync(path.join(d, oldReview.file), setOutcome(renderTaskFile(oldReview, first), 1, "built"));
    syncTaskDir(d, RUN5, OPTS5);
    const after = readTaskDir(d).find((t) => t.id === lastBuild.id);
    carried = after?.rows.find((r) => r.label === filedRow.label);
  }
  check("filed gate: re-slicing a folder whose REVIEW task recorded an Outcome on the filed row carries that Outcome to the build task that now owns the row",
    () => carried?.outcomeKind === "built",
    () => ({ filedRow: !!filedRow, review: !!review, carried }));
  fs.rmSync(path.dirname(d), { recursive: true, force: true });

  // A RETIRED file still listing the filed row: its task id is not in the current plan, so the file is reported
  // stale and never rewritten, and its mark stays in the folder while another task owns the row.
  const filedAt = (t) => t.rows.findIndex((r) => r.deliverableId === FILED) + 1;
  const retire = (dir, set, task, id, mark) => {
    const file = `task-${id}.md`;
    fs.writeFileSync(path.join(dir, file), setOutcome(renderTaskFile({ ...task, id, file }, set), filedAt(task), mark));
  };
  const filedOf = (dir, id) => readTaskDir(dir).find((t) => t.id === id)?.rows.find((r) => r.deliverableId === FILED || r.label === filedRow?.label);
  const editOwn = (dir, task, mark) => {
    const f = path.join(dir, readTaskDir(dir).find((t) => t.id === task.id).file);
    fs.writeFileSync(f, setOutcome(fs.readFileSync(f, "utf8"), filedAt(task), mark));
  };

  // The owner's Outcome cleared by hand stays cleared: the owner's own file lists the row, so nothing is carried in.
  const dc = path.join(tmp("filed-cleared"), "build-tasks");
  const setC = syncTaskDir(dc, RUN5, OPTS5);
  const ownerC = writersOf(setC, "page:main").at(-1);
  retire(dc, setC, ownerC, "retiredfiled01", "built");
  editOwn(dc, ownerC, "built");
  syncTaskDir(dc, RUN5, OPTS5);
  editOwn(dc, ownerC, "");
  syncTaskDir(dc, RUN5, OPTS5);
  const clearedOnce = filedOf(dc, ownerC.id);
  syncTaskDir(dc, RUN5, OPTS5);
  const clearedTwice = filedOf(dc, ownerC.id);
  check("filed gate: an Outcome CLEARED on the row's current owner stays cleared across two syncs — a retired file that still lists the row with a mark is not carried back in",
    () => clearedOnce && clearedTwice && !clearedOnce.outcomeKind && !clearedTwice.outcomeKind,
    () => ({ once: clearedOnce?.outcome, twice: clearedTwice?.outcome }));

  // The owner's own mark wins over a retired file's.
  editOwn(dc, ownerC, NOT_BUILT_BLOCKED);
  syncTaskDir(dc, RUN5, OPTS5);
  check("filed gate: the owner's OWN mark on the filed row wins over a retired file's mark for the same row",
    () => filedOf(dc, ownerC.id)?.outcomeKind === "not-built", () => filedOf(dc, ownerC.id));
  fs.rmSync(path.dirname(dc), { recursive: true, force: true });

  // The row moved into a task with no file yet (a new task id after a re-slice): the previous owner is the retired
  // file, and its outcome and reason carry over, onto the filed row only.
  const dn = path.join(tmp("filed-new-id"), "build-tasks");
  const setN = syncTaskDir(dn, RUN5, OPTS5);
  const ownerN = writersOf(setN, "page:main").at(-1);
  retire(dn, setN, ownerN, "retiredfiled02", NOT_BUILT_BLOCKED);
  fs.rmSync(path.join(dn, ownerN.file));
  syncTaskDir(dn, RUN5, OPTS5);
  const fresh = readTaskDir(dn).find((t) => t.id === ownerN.id);
  const carriedNew = fresh?.rows.find((r) => r.label === ownerN.rows[filedAt(ownerN) - 1].label);
  const freshText = fresh ? fs.readFileSync(path.join(dn, fresh.file), "utf8") : "";
  check("filed gate: a filed row that moved into a NEW task id carries its previous owner's outcome and reason, on that row only and listed once",
    () => carriedNew?.outcomeKind === "not-built" && carriedNew.outcome === NOT_BUILT_BLOCKED
      && fresh.rows.filter((r) => r.outcome === NOT_BUILT_BLOCKED).length === 1
      && freshText.split(carriedNew.label).length === 2,
    () => ({ carried: carriedNew, marked: fresh?.rows.filter((r) => r.outcome).map((r) => [r.label.slice(0, 40), r.outcome]) }));
  fs.rmSync(path.dirname(dn), { recursive: true, force: true });
}

console.log("\n===== a split must give the filed gate row to the page's last writer =====");
{
  const rows = allRows("main");
  const gates = GROUPS.find((g) => g.pageKey === "main" && g.baseTitle === "Quality gates").rows;
  const filedRow = gates.find((r) => r.deliverableId === "quality:ran").label;
  const judgedRow = gates.find((r) => r.deliverableId === "quality:judged").label;
  const rest = rows.filter((r) => r !== filedRow && r !== judgedRow);
  const others = FULL_SPLIT.items.filter((i) => i.pageKey !== "main");
  const refused = (items) => buildTaskSetFromSplit(RUN, { ...FULL_SPLIT, items }, OPTS);
  const readOnly = refused([splitItem("the-build", "main", "main", rest), ...others,
    splitItem("the-review", "main", "", [filedRow, judgedRow])]);
  check("split: the filed `quality:ran` row claimed by a READ-ONLY item is refused, naming the row, its page and the item to move it into",
    () => readOnly.refused && readOnly.problems.some((p) => /quality:ran/.test(p) && p.includes("the-review")
      && p.includes("`main`") && p.includes("the-build")),
    () => readOnly.problems);
  const half = Math.ceil(rest.length / 2);
  const early = refused([splitItem("first-half", "main", "main", [...rest.slice(0, half), filedRow]),
    splitItem("second-half", "main", "main", rest.slice(half)), ...others,
    splitItem("the-review", "main", "", [judgedRow])]);
  check("split: the filed row in a writer that a LATER item still writes after is refused, naming that later item as the owner",
    () => early.refused && early.problems.some((p) => /quality:ran/.test(p) && p.includes("first-half") && p.includes("second-half")),
    () => early.problems);
  // The child pages come first: `main` carries the rows that wire its related lists to them.
  const right = refused([...others, splitItem("first-half", "main", "main", rest.slice(0, half)),
    splitItem("second-half", "main", "main", [...rest.slice(half), filedRow]),
    splitItem("the-review", "main", "", [judgedRow])]);
  check("split: the filed row in the page's last writer and the judged row in a later read-only review is accepted — and the writer is not mistaken for a review",
    () => {
      if (right.refused) return false;
      const set = mergeTaskSet(right, []);
      const owner = set.tasks.find((t) => t.id === "second-half");
      const rev = set.tasks.find((t) => t.id === "the-review");
      return !(owner.reviewsArtifacts || []).length && rev.dependsOn.includes("second-half") && rev.dependsOn.includes("first-half");
    }, () => right.problems || mergeTaskSet(right, []).tasks.map((t) => `${t.id}→${t.dependsOn.join(",")}`));

  // An item that writes ANOTHER page is never the home of this page's filed row.
  const otherWriter = others.find((i) => i.writesTo && i.writesTo !== "main");
  const onMain = (label) => `main::${label}`;
  const filedMentions = (problems) => problems.filter((p) => /quality:ran/.test(p) && p.includes("of `main`"));
  const crossed = refused([splitItem("the-build", "main", "main", rest),
    ...others.map((i) => (i === otherWriter ? { ...i, rows: [...i.rows, onMain(filedRow)] } : i)),
    splitItem("the-review", "main", "", [judgedRow])]);
  check("split (anti-vacuity): the fixture has a writer of a page other than `main` to misplace the filed row into",
    () => !!otherWriter, () => others.map((i) => [i.id, i.writesTo]));
  check("split: `main`'s filed row in an item writing ANOTHER page, beside a real `main` writer, is refused — the message names that item, the page it writes, and the `main` writer to move it into",
    () => crossed.refused && filedMentions(crossed.problems).some((p) => p.includes(`\`${otherWriter.id}\``)
      && p.includes(`writes \`${otherWriter.writesTo}\``) && p.includes("`the-build`, the last item that writes `main`")),
    () => crossed.problems);
  // No item declares `writesTo: main`: main's rows ride in writers of other pages. The last WRITING item that
  // carries main's rows finishes the page, so it holds the filed row; an earlier carrier is refused, and the
  // refusal never says that either item writes `main`.
  const carriers = others.filter((i) => i.writesTo && i.writesTo !== "main");
  const [firstCarrier, lastCarrier] = [carriers[0], carriers.at(-1)];
  const restHalf = Math.ceil(rest.length / 2);
  const carrying = (filedIn) => refused([
    ...others.map((i) => {
      if (i === firstCarrier) return { ...i, rows: [...i.rows, ...rest.slice(0, restHalf).map(onMain), ...(filedIn === i ? [onMain(filedRow)] : [])] };
      if (i === lastCarrier) return { ...i, rows: [...i.rows, ...rest.slice(restHalf).map(onMain), ...(filedIn === i ? [onMain(filedRow)] : [])] };
      return i;
    }),
    splitItem("the-review", "main", "", [judgedRow])]);
  check("split (anti-vacuity): the fixture has two writers of pages other than `main` to carry main's rows",
    () => carriers.length >= 2 && firstCarrier !== lastCarrier, () => others.map((i) => [i.id, i.writesTo]));
  const inLastCarrier = carrying(lastCarrier);
  check("split: when NO item declares `writesTo: main`, `main`'s filed row in the LAST writing item that carries `main` rows is accepted, even though that item writes another page",
    () => !inLastCarrier.refused, () => inLastCarrier.problems);
  const inFirstCarrier = carrying(firstCarrier);
  const firstFiled = filedMentions(inFirstCarrier.problems || []);
  check("split: …and in an EARLIER carrier it is refused, naming the last carrier as \"the last item that carries `main` rows\" — never claiming either item writes `main`",
    () => inFirstCarrier.refused && firstFiled.length === 1 && firstFiled[0].includes(`\`${firstCarrier.id}\``)
      && firstFiled[0].includes(`\`${lastCarrier.id}\`, the last item that carries \`main\` rows`)
      && !/writes `main`/.test(firstFiled[0]),
    () => inFirstCarrier.problems);
  // No item declares `writesTo: main` and no WRITING item carries any `main` row: every one sits in a read-only
  // item. There is no item to move the filed row into, so the remedy is to declare the writer.
  const readOnlyMain = refused([...others, splitItem("main-read-only", "main", "", [...rest, filedRow, judgedRow])]);
  const readOnlyFiled = filedMentions(readOnlyMain.problems || []);
  check("split: when no WRITING item carries `main` rows at all, the filed row is refused naming the row, its page and the item, with the remedy to give the item that builds that page `writesTo: main`",
    () => readOnlyMain.refused && readOnlyFiled.length === 1 && /quality:ran/.test(readOnlyFiled[0])
      && readOnlyFiled[0].includes("of `main`") && readOnlyFiled[0].includes("`main-read-only`")
      && readOnlyFiled[0].includes("give the item that builds that page `writesTo: main`"),
    () => readOnlyMain.problems);
  // The same seam on the list page: two writers, the filed row in the first.
  const listGates = GROUPS.find((g) => g.pageKey === LIST_PAGE_KEY && g.baseTitle === "Quality gates").rows;
  const listFiled = listGates.find((r) => r.deliverableId === "quality:ran").label;
  const listJudged = listGates.find((r) => r.deliverableId === "quality:judged").label;
  const listRest = allRows(LIST_PAGE_KEY).filter((r) => r !== listFiled && r !== listJudged);
  const listHalf = Math.ceil(listRest.length / 2);
  const notList = FULL_SPLIT.items.filter((i) => i.pageKey !== LIST_PAGE_KEY);
  const listEarly = refused([...notList,
    splitItem("list-first", LIST_PAGE_KEY, LIST_PAGE_KEY, [...listRest.slice(0, listHalf), listFiled]),
    splitItem("list-second", LIST_PAGE_KEY, LIST_PAGE_KEY, listRest.slice(listHalf)),
    splitItem("list-review", LIST_PAGE_KEY, "", [listJudged])]);
  check("split: the list page's filed row in a list writer that a LATER list writer follows is refused, naming the later writer as the owner",
    () => listRest.length > 1 && listEarly.refused && listEarly.problems.some((p) => /quality:ran/.test(p)
      && p.includes(`of \`${LIST_PAGE_KEY}\``) && p.includes("list-first") && p.includes(`\`list-second\`, the last item that writes \`${LIST_PAGE_KEY}\``)),
    () => ({ rest: listRest.length, problems: listEarly.problems }));
}

/* ================================================================================================
   LEDGER DURABILITY. Every ledger file is replaced through a temp file and a rename, so a write killed
   halfway leaves the previous file whole; and every read-modify-write of `timings.json` holds an
   exclusive lock, so two engine processes cannot each write the clocks THEY read and drop the other's.
   ================================================================================================ */
console.log("\n===== ledger durability: atomic writes and the clock lock =====");
{
  const tempsIn = (d) => fs.readdirSync(d).filter((f) => f.endsWith(".tmp"));
  const busy = (code) => Object.assign(new Error(`${code}: simulated`), { code });
  // Swaps one `fs` function for the duration of `fn`. The engine and this runner share the one `node:fs` object, so
  // the stub reaches every call the engine makes.
  const withStub = (name, stub, fn) => {
    const real = fs[name];
    fs[name] = (...args) => stub(real, ...args);
    try { return fn(); } finally { fs[name] = real; }
  };
  const attempt = (fn) => { try { return { value: fn() }; } catch (e) { return { error: e }; } };
  const lockOf = (d) => path.join(d, TIMINGS_LOCK_FILE);
  // The file's bytes, or null when there is none: a folder nobody dispatched from yet has no `timings.json`.
  const bytesOf = (f) => (fs.existsSync(f) ? fs.readFileSync(f) : null);
  const sameAs = (f, b) => { const now = bytesOf(f); return now === null || b === null ? now === b : now.equals(b); };
  const QUICK = { waitMs: 120, staleMs: 30000 };

  // T1 — the primitive itself.
  {
    const d = tmp("atomic");
    const f = path.join(d, "ledger.md");
    fs.writeFileSync(f, "previous ✓ bytes\n");
    const before = fs.readFileSync(f);
    const failed = withStub("renameSync", () => { throw busy("ENOSPC"); }, () => attempt(() => writeFileAtomic(f, "next\n")));
    check("atomic (T1): a rename that fails with a non-retryable error throws, leaves the previous file byte-identical and leaves no temp file in the folder",
      () => failed.error?.code === "ENOSPC" && fs.readFileSync(f).equals(before) && tempsIn(d).length === 0,
      () => ({ error: failed.error?.message, temps: tempsIn(d), now: fs.readFileSync(f, "utf8") }));
    const held = withStub("renameSync", () => { throw busy("EBUSY"); }, () => attempt(() => writeFileAtomic(f, "next\n")));
    check("atomic (T1): a target kept busy through every retry throws rather than returning as if written, and the previous file and the folder are unchanged",
      () => held.error?.code === "EBUSY" && fs.readFileSync(f).equals(before) && tempsIn(d).length === 0,
      () => ({ error: held.error?.message, temps: tempsIn(d) }));
    let renames = 0;
    const brief = withStub("renameSync", (real, ...args) => {
      renames += 1;
      if (renames < RENAME_ATTEMPTS) { throw busy("EPERM"); }
      return real(...args);
    },
      () => attempt(() => writeFileAtomic(f, "next ✓\n")));
    const plain = path.join(d, "plain.md");
    fs.writeFileSync(plain, "next ✓\n");
    check("atomic (T1): a rename refused fewer times than the retry budget succeeds, and the file holds exactly the bytes a plain write of the same text holds",
      () => !brief.error && renames === RENAME_ATTEMPTS && fs.readFileSync(f).equals(fs.readFileSync(plain)) && tempsIn(d).length === 0,
      () => ({ error: brief.error?.message, renames, now: fs.readFileSync(f, "utf8") }));
    fs.rmSync(d, { recursive: true, force: true });
  }

  // T2 — a ledger write killed mid-way. The stub writes half the bytes and throws, the way a killed process leaves a
  // file; written straight to `index.md` that half would BE the index.
  {
    const d = path.join(tmp("torn"), "build-tasks");
    syncTaskDir(d, RUN, OPTS);
    const idx = path.join(d, TASK_INDEX_FILE);
    fs.writeFileSync(idx, readIndex(d) + "\nhand-edited, so the next sync rewrites it\n");
    const before = fs.readFileSync(idx);
    let halfWritten = false;
    const torn = withStub("writeFileSync", (real, p, data, ...rest) => {
      if (String(p).includes(TASK_INDEX_FILE)) {
        real(p, String(data).slice(0, 20), ...rest);
        halfWritten = true;
        throw busy("EIO");
      }
      return real(p, data, ...rest);
    }, () => attempt(() => syncTaskDir(d, RUN, OPTS)));
    check("atomic (T2): a sync whose `index.md` write dies halfway leaves the previous `index.md` byte-identical, not a fragment, and no temp file behind",
      () => halfWritten && torn.error?.code === "EIO" && fs.readFileSync(idx).equals(before) && tempsIn(d).length === 0,
      () => ({ halfWritten, error: torn.error?.message, head: fs.readFileSync(idx, "utf8").slice(0, 80), temps: tempsIn(d) }));
    check("atomic (T2): …and the next sync, with nothing failing, regenerates it",
      () => { syncTaskDir(d, RUN, OPTS); return !fs.readFileSync(idx).equals(before) && !/hand-edited/.test(readIndex(d)); });
    fs.rmSync(path.dirname(d), { recursive: true, force: true });
  }

  check("atomic: no bare `fs.writeFileSync` remains in tasks.mjs — every ledger file it writes goes through `writeFileAtomic`",
    () => !/fs\.writeFileSync\(/.test(fs.readFileSync(path.join(ENGINE_DIR, "tasks.mjs"), "utf8")));

  // T3 — a lock another process holds.
  {
    const at = (min) => new Date(Date.UTC(2026, 0, 1, 12, min)).toISOString();
    const d = path.join(tmp("locked"), "build-tasks");
    const id = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.artifact === ARTIFACT_SCAFFOLD).id;
    clearDepsOf(d, id, RUN, OPTS);
    const timings = path.join(d, TIMINGS_FILE);
    const before = bytesOf(timings);
    fs.writeFileSync(lockOf(d), "another-holder");
    const t0 = Date.now();
    const synced = syncTaskDir(d, RUN, { ...OPTS, timingsLock: QUICK });
    const waited = Date.now() - t0;
    const started = startTask(d, id, RUN, { ...OPTS, timingsLock: QUICK }, null, at(50));
    check("lock (T3): while another process holds `timings.json.lock`, a sync WAITS the bounded time and then refuses as `timings-locked`, naming the lock — and `timings.json` is byte-identical",
      () => synced.refused === true && synced.refusal === REFUSED_TIMINGS_LOCKED && waited >= QUICK.waitMs
        && synced.problems.some((p) => p.includes(TIMINGS_LOCK_FILE)) && sameAs(timings, before),
      () => ({ refusal: synced.refusal, problems: synced.problems, waited }));
    check("lock (T3): `--start` under the same held lock opens no clock and leaves `timings.json` byte-identical",
      () => started.started === null && started.refused === true && !readTimingsFile(d).running[id] && sameAs(timings, before),
      () => ({ started: started.started?.id, refusal: started.refusal, running: Object.keys(readTimingsFile(d).running) }));
    check("lock (T3): the holder's lock file is left alone — only its owner removes it",
      () => fs.readFileSync(lockOf(d), "utf8") === "another-holder");
    const cli = cliTasksEarly(["--tasks", d, "--start", id], MANIFEST);
    check("lock (T3): the CLI answers the held lock with exit 2 and NOTHING WRITTEN, naming the lock file and the wait remedy",
      () => cli.status === 2 && /NOTHING WRITTEN/.test(cli.stdout + cli.stderr) && (cli.stdout + cli.stderr).includes(TIMINGS_LOCK_FILE)
        && /another engine process/.test(cli.stdout + cli.stderr) && sameAs(timings, before),
      () => ({ status: cli.status, out: (cli.stdout + cli.stderr).slice(0, 600) }));
    // The lock taken AFTER `--start`'s sync and before its own clock write: the refusal is `--start`'s own shape.
    fs.rmSync(lockOf(d));
    let lockOpens = 0;
    const late = withStub("openSync", (real, p, ...rest) => {
      if (String(p).endsWith(TIMINGS_LOCK_FILE) && rest[0] === "wx" && ++lockOpens === 2) {
        const fd = real(p, "wx");
        fs.writeSync(fd, "late-holder");
        fs.closeSync(fd);
      }
      return real(p, ...rest);
    }, () => startTask(d, id, RUN, { ...OPTS, timingsLock: QUICK }, null, at(51)));
    check("lock (T3): a lock taken between `--start`'s sync and its clock write refuses as `timingsLocked`, naming the lock, with no clock opened",
      () => lockOpens >= 2 && late.started === null && late.timingsLocked === lockOf(d) && !readTimingsFile(d).running[id],
      () => ({ lockOpens, timingsLocked: late.timingsLocked, started: late.started?.id }));
    fs.rmSync(path.dirname(d), { recursive: true, force: true });
  }

  // T3b — the same late lock through the CLI, which renders `--start`'s own refusal rather than the sync's. The
  // folder is sliced by the CLI so the id is one the CLI's own build holds. A preload in the child process takes the
  // lock on the second `wx` create: the first is the sync's `closeClocks`, the second is `--start`'s clock write.
  {
    const d = path.join(tmp("late-cli"), "build-tasks");
    cliTasksEarly(["--tasks", d], MANIFEST);
    const tasks = readTaskDir(d);
    const id = tasks.find((t) => t.status === "todo" && !(t.dependsOn || []).length)?.id;
    const preload = path.join(path.dirname(d), "late-lock-preload.mjs");
    fs.writeFileSync(preload, [
      'import fs from "node:fs";',
      "const real = fs.openSync;",
      "let opens = 0;",
      "fs.openSync = (p, ...rest) => {",
      `  if (String(p).endsWith(${JSON.stringify(TIMINGS_LOCK_FILE)}) && rest[0] === "wx" && ++opens === 2) {`,
      '    const fd = real(p, "wx");',
      '    fs.writeSync(fd, "late-holder-cli");',
      "    fs.closeSync(fd);",
      "  }",
      "  return real(p, ...rest);",
      "};",
      "",
    ].join("\n"));
    const timings = path.join(d, TIMINGS_FILE);
    const before = bytesOf(timings);
    const lateCli = spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, MIGRATE, "-", "--tasks", d, "--start", id],
      { cwd: DIR, input: JSON.stringify(MANIFEST), encoding: "utf8" });
    const lateOut = (lateCli.stdout || "") + (lateCli.stderr || "");
    check("lock (T3b): the CLI answers a lock taken after `--start`'s sync with exit 2 and NOTHING WAS STARTED, not the sync's NOTHING WRITTEN, naming the lock file and another engine process, with no clock opened",
      () => !!id && lateCli.status === 2 && /NOTHING WAS STARTED/.test(lateOut) && !/NOTHING WRITTEN/.test(lateOut)
        && lateOut.includes(lockOf(d)) && /another engine process/.test(lateOut)
        && fs.readFileSync(lockOf(d), "utf8") === "late-holder-cli" && !readTimingsFile(d).running[id] && sameAs(timings, before)
        && readTaskDir(d).find((t) => t.id === id)?.status === "todo",
      () => ({ id, status: lateCli.status, out: lateOut.slice(0, 600), running: Object.keys(readTimingsFile(d).running) }));
    fs.rmSync(lockOf(d));
    const control = cliTasksEarly(["--tasks", d, "--start", id], MANIFEST);
    check("lock (T3b, control): with no lock taken, the same `--start` opens the clock — the refusal above is the lock's, not the id's",
      () => control.status === 0 && !!readTimingsFile(d).running[id],
      () => ({ status: control.status, out: (control.stdout + control.stderr).slice(0, 600) }));
    fs.rmSync(path.dirname(d), { recursive: true, force: true });
  }

  // T3c — EPERM/EACCES from the `wx` create with NO lock file is the folder refusing the write, not a holder.
  {
    const d = path.join(tmp("denied"), "build-tasks");
    syncTaskDir(d, RUN, OPTS);
    const deny = (code) => (real, p, ...rest) => {
      if (String(p).endsWith(TIMINGS_LOCK_FILE) && rest[0] === "wx") throw busy(code);
      return real(p, ...rest);
    };
    for (const code of ["EPERM", "EACCES"]) {
      const t0 = Date.now();
      const direct = withStub("openSync", deny(code), () => attempt(() => withTimingsLock(d, () => "ran", QUICK)));
      const waited = Date.now() - t0;
      const synced = withStub("openSync", deny(code), () => attempt(() => syncTaskDir(d, RUN, { ...OPTS, timingsLock: QUICK })));
      check(`lock (T3c): ${code} from the lock create with no lock file rethrows the real ${code} at once — no \`timings-locked\` refusal, no wait, nothing run under the lock`,
        () => direct.error?.code === code && direct.value === undefined && waited < QUICK.waitMs
          && synced.error?.code === code && !fs.existsSync(lockOf(d)),
        () => ({ direct: direct.error?.code ?? direct.value, waited, synced: synced.error?.code ?? synced.value?.refusal }));
    }
    fs.writeFileSync(lockOf(d), "another-holder");
    const held = withStub("openSync", deny("EPERM"), () => attempt(() => withTimingsLock(d, () => "ran", QUICK)));
    check("lock (T3c): EPERM while the lock file exists is still a held lock — the bounded wait ends in `TimingsLockedError` naming it",
      () => held.error?.lockFile === lockOf(d) && held.error?.code === undefined,
      () => ({ error: held.error?.message, code: held.error?.code }));
    fs.rmSync(lockOf(d));
    let denials = 0;
    const once = withStub("openSync", (real, p, ...rest) => {
      if (String(p).endsWith(TIMINGS_LOCK_FILE) && rest[0] === "wx" && ++denials === 1) throw busy("EPERM");
      return real(p, ...rest);
    }, () => attempt(() => withTimingsLock(d, () => "ran", QUICK)));
    check("lock (T3c): a single EPERM with no lock file (a holder's delete finishing) is retried once and the lock is then taken",
      () => once.value === "ran" && denials === 2 && !fs.existsSync(lockOf(d)),
      () => ({ value: once.value, error: once.error?.message, denials }));
    fs.rmSync(path.dirname(d), { recursive: true, force: true });
  }

  // T4 — a lock left behind by a killed process, and release on every path.
  {
    const at = (min) => new Date(Date.UTC(2026, 0, 1, 12, min)).toISOString();
    const d = path.join(tmp("stale"), "build-tasks");
    const id = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.artifact === ARTIFACT_SCAFFOLD).id;
    clearDepsOf(d, id, RUN, OPTS);
    fs.writeFileSync(lockOf(d), "killed-holder");
    const old = new Date(Date.now() - (TIMINGS_LOCK.staleMs + 5000));
    fs.utimesSync(lockOf(d), old, old);
    const started = startTask(d, id, RUN, OPTS, null, at(60));
    check("lock (T4): a lock older than the stale threshold is taken over — the start succeeds, its clock is written, and no lock file is left",
      () => started.started?.id === id && readTimingsFile(d).running[id]?.startedAt === at(60) && !fs.existsSync(lockOf(d))
        && tempsIn(d).length === 0,
      () => ({ started: started.started?.id, refusal: started.refusal, lock: fs.existsSync(lockOf(d)), temps: tempsIn(d) }));
    const thrown = attempt(() => withTimingsLock(d, () => { throw new Error("inside the lock"); }));
    check("lock (T4): the lock is released when the work under it throws, and the error reaches the caller",
      () => thrown.error?.message === "inside the lock" && !fs.existsSync(lockOf(d)));
    withTimingsLock(d, () => fs.writeFileSync(lockOf(d), "taken-over-by-another"));
    check("lock (T4): a holder whose lock was taken over does not remove the new holder's lock on release",
      () => fs.readFileSync(lockOf(d), "utf8") === "taken-over-by-another");
    fs.rmSync(path.dirname(d), { recursive: true, force: true });
  }

  // T5 — the race the lock closes. A clock for the engine's `page:main` writer is opened by "another process" at the
  // last moment before `--start` takes the lock for an orchestrator task that writes the same page. The overlap check
  // has to read that clock, and the write has to keep it.
  {
    const at = (min) => new Date(Date.UTC(2026, 0, 1, 12, min)).toISOString();
    const d = path.join(tmp("race"), "build-tasks");
    const writer = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.writesTo === "page:main");
    fs.writeFileSync(path.join(d, "zz-orchestrator-main.md"),
      "---\nid: orch0005\nstatus: todo\norigin: orchestrator\npageKey: main\ngroup: Extra main work\norder: 0\nwritesTo: page:main\n---\n\n## Notes\nAdded by the orchestrator.\n");
    const orch = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.id === "orch0005");
    check("race (T5, anti-vacuity): the orchestrator task writes the same artifact as the engine's writer and does not wait on it — otherwise `deps` would answer before the overlap check",
      () => !!writer && !!orch && orch.writesTo === writer.writesTo && !(orch.dependsOn || []).includes(writer.id),
      () => ({ writer: writer?.id, orch: orch && { writesTo: orch.writesTo, dependsOn: orch.dependsOn } }));
    let lockOpens = 0;
    const res = withStub("openSync", (real, p, ...rest) => {
      if (String(p).endsWith(TIMINGS_LOCK_FILE) && rest[0] === "wx" && ++lockOpens === 2) {
        const f = path.join(d, TIMINGS_FILE);
        const doc = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : { version: 1, samples: [], running: {} };
        doc.running = { ...doc.running, [writer.id]: { startedAt: at(70), token: "tok-other-process" } };
        fs.writeFileSync(f, JSON.stringify(doc, null, 2) + "\n");
      }
      return real(p, ...rest);
    }, () => startTask(d, "orch0005", RUN, OPTS, null, at(71)));
    const running = readTimingsFile(d).running;
    check("race (T5): a clock opened between `--start`'s sync and its lock is seen under the lock — the overlapping task is refused with `blockedByOverlap` naming the writer, and the other process's clock survives",
      () => lockOpens >= 2 && res.started === null && (res.blockedByOverlap || []).some((x) => x.id === writer.id)
        && running[writer.id]?.token === "tok-other-process" && !running.orch0005,
      () => ({ lockOpens, started: res.started?.id, overlap: (res.blockedByOverlap || []).map((x) => x.id), running }));
    fs.rmSync(path.dirname(d), { recursive: true, force: true });
  }

  // T6 — a repair task in a FRESH folder (not a pre-gate one) is held to a dispatch record like any other task.
  {
    const at = (min) => new Date(Date.UTC(2026, 0, 1, 12, min)).toISOString();
    const d = path.join(tmp("repair-gate"), "build-tasks");
    syncTaskDir(d, RUN, OPTS);
    const rep = syncRepairDir(d, RUN, VERIFY_PAGES, OPTS).written[0];
    closeCells(d, rep.id);
    const set = syncTaskDir(d, RUN, { ...OPTS, now: at(80) });
    const other = set.tasks.find((t) => t.status === "todo" && t.id !== rep.id);
    const res = other && startTask(d, other.id, RUN, OPTS, null, at(81));
    check("gate (T6): a repair task written by `syncRepairDir` into a fresh folder and closed with no clock is in `dispatch.failing`, and `--start` then refuses with `blockedByDispatch`",
      () => !!rep && set.dispatch.failing.some((t) => t.id === rep.id) && res?.started === null
        && res.blockedByDispatch?.failing.some((t) => t.id === rep.id) && !readTimingsFile(d).running[other.id],
      () => ({ rep: rep?.id, failing: set.dispatch.failing.map((t) => t.id), refused: res && Object.keys(res).filter((k) => k.startsWith("blocked")) }));
    fs.rmSync(path.dirname(d), { recursive: true, force: true });
  }
  // T1, ledger budget — the ledger's own busy budget. A ledger write has no fallback the way the record-file merge has, so it
  // waits much longer for a file an antivirus scan or an editor holds, and its final refusal names the file.
  {
    const d = tmp("ledger-busy");
    const f = path.join(d, TASK_INDEX_FILE);
    fs.writeFileSync(f, "previous\n");
    const before = fs.readFileSync(f);
    let renames = 0;
    const t0 = Date.now();
    const held = withStub("renameSync", () => {
      renames += 1;
      throw busy("EBUSY");
    }, () => attempt(() => writeFileAtomic(f, "next\n")));
    const waited = Date.now() - t0;
    check("atomic (T1, ledger budget): a ledger file busy on every rename is tried LEDGER_RENAME.attempts times over at least 1 s — far past the merge's RENAME_ATTEMPTS — and then refused as `FileBusyError` naming the file and the re-run, the file unchanged",
      () => held.error instanceof FileBusyError && held.error.code === "EBUSY" && held.error.file === f
        && held.error.message === `rename refused (EBUSY) after ${LEDGER_RENAME.attempts} attempts replacing ${f}; re-run`
        && LEDGER_RENAME.attempts > RENAME_ATTEMPTS && renames === LEDGER_RENAME.attempts && waited >= 1000
        && fs.readFileSync(f).equals(before) && tempsIn(d).length === 0,
      () => ({ error: held.error?.message, renames, waited, temps: tempsIn(d) }));
    // A target the OS refuses for good (read-only, no delete right) raises the same codes a busy file does. The
    // error has to carry the code the OS gave, not a synthetic EBUSY, and the LAST attempt's error as its cause.
    for (const code of ["EPERM", "EACCES"]) {
      const raised = [];
      const refused = withStub("renameSync", () => {
        const e = busy(code);
        raised.push(e);
        throw e;
      }, () => attempt(() => writeFileAtomic(f, "next\n")));
      check(`atomic (T1, real code): a rename refused with ${code} on every attempt throws \`FileBusyError\` keeping ${code} as its code and the last rename error as its cause, its message naming the code, the attempts, the file and the re-run`,
        () => refused.error instanceof FileBusyError && refused.error.code === code && refused.error.cause === raised.at(-1)
          && raised.length === LEDGER_RENAME.attempts
          && refused.error.message === `rename refused (${code}) after ${LEDGER_RENAME.attempts} attempts replacing ${f}; re-run`
          && fs.readFileSync(f).equals(before) && tempsIn(d).length === 0,
        () => ({ error: refused.error?.message, code: refused.error?.code, raised: raised.length, temps: tempsIn(d) }));
    }
    let tries = 0;
    const longer = withStub("renameSync", (real, ...args) => {
      tries += 1;
      if (tries <= RENAME_ATTEMPTS + 1) {
        throw busy("EPERM");
      }
      return real(...args);
    }, () => attempt(() => writeFileAtomic(f, "next\n")));
    check("atomic (T1, ledger budget): a file held for longer than the merge budget but within the ledger budget is written — the in-place write this replaced would have succeeded there too",
      () => !longer.error && tries === RENAME_ATTEMPTS + 2 && fs.readFileSync(f, "utf8") === "next\n" && tempsIn(d).length === 0,
      () => ({ error: longer.error?.message, tries }));
    fs.rmSync(d, { recursive: true, force: true });
  }

  // T7 — a ledger file kept busy past the budget, through every caller that writes the folder. The stub refuses
  // only the rename onto one named file, so everything else in the call behaves as it does for real.
  {
    const at = (min) => new Date(Date.UTC(2026, 0, 1, 12, min)).toISOString();
    const busyOnto = (name) => (real, from, to, ...rest) => {
      if (String(to).endsWith(name)) {
        throw busy("EBUSY");
      }
      return real(from, to, ...rest);
    };
    const d = path.join(tmp("busy-ledger"), "build-tasks");
    const id = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.artifact === ARTIFACT_SCAFFOLD).id;
    clearDepsOf(d, id, RUN, OPTS);
    const idx = path.join(d, TASK_INDEX_FILE);
    fs.writeFileSync(idx, readIndex(d) + "\nhand-edited, so the next sync rewrites it\n");
    const idxBefore = fs.readFileSync(idx);
    const synced = withStub("renameSync", busyOnto(TASK_INDEX_FILE), () => attempt(() => syncTaskDir(d, RUN, OPTS)));
    check("busy (T7): a sync whose `index.md` stays busy returns the named `ledger-busy` refusal instead of throwing, naming the file — and `index.md` keeps its previous bytes",
      () => !synced.error && synced.value?.refused === true && synced.value.refusal === REFUSED_LEDGER_BUSY
        && synced.value.busyFile === idx && synced.value.problems.some((p) => p.includes(idx) && p.includes("re-run"))
        && fs.readFileSync(idx).equals(idxBefore) && tempsIn(d).length === 0,
      () => ({ error: synced.error?.message, refusal: synced.value?.refusal, busyFile: synced.value?.busyFile, problems: synced.value?.problems }));
    check("busy (T7): …and the re-run with the file released finishes the write",
      () => { const again = syncTaskDir(d, RUN, OPTS); return !again.refused && !/hand-edited/.test(readIndex(d)); });
    const timings = path.join(d, TIMINGS_FILE);
    const timingsBefore = bytesOf(timings);
    const started = withStub("renameSync", busyOnto(TIMINGS_FILE), () => attempt(() => startTask(d, id, RUN, OPTS, null, at(40))));
    check("busy (T7): `--start` whose clock write finds `timings.json` busy returns the `ledger-busy` refusal with nothing started — no clock, `timings.json` unchanged, the task still `todo`",
      () => !started.error && started.value?.refusal === REFUSED_LEDGER_BUSY && started.value.started === null
        && started.value.busyFile === timings && !readTimingsFile(d).running[id] && sameAs(timings, timingsBefore)
        && readTaskDir(d).find((t) => t.id === id)?.status === "todo",
      () => ({ error: started.error?.message, refusal: started.value?.refusal, running: Object.keys(readTimingsFile(d).running) }));
    const cliDir = path.join(path.dirname(d), "cli-tasks");
    cliTasksEarly(["--tasks", cliDir], MANIFEST);
    const cliIdx = path.join(cliDir, TASK_INDEX_FILE);
    fs.writeFileSync(cliIdx, readIndex(cliDir) + "\nhand-edited, so the next sync rewrites it\n");
    const cliBefore = fs.readFileSync(cliIdx);
    const preload = path.join(path.dirname(d), "busy-index-preload.mjs");
    fs.writeFileSync(preload, [
      'import fs from "node:fs";',
      "const real = fs.renameSync;",
      "fs.renameSync = (from, to, ...rest) => {",
      `  if (String(to).endsWith(${JSON.stringify(TASK_INDEX_FILE)})) {`,
      '    throw Object.assign(new Error("EBUSY: simulated"), { code: "EBUSY" });',
      "  }",
      "  return real(from, to, ...rest);",
      "};",
      "",
    ].join("\n"));
    const cli = spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, MIGRATE, "-", "--tasks", cliDir],
      { cwd: DIR, input: JSON.stringify(MANIFEST), encoding: "utf8" });
    const cliOut = (cli.stdout || "") + (cli.stderr || "");
    check("busy (T7): the CLI answers a busy `index.md` with exit 2 and the named refusal — not fully written, which file another process holds, and the re-run — rather than a stack trace or a NOTHING WRITTEN it cannot claim",
      () => cli.status === 2 && /THE TASK FOLDER WAS NOT FULLY WRITTEN/.test(cliOut) && !/NOTHING WRITTEN/.test(cliOut)
        && cliOut.includes(`another process holds ${cliIdx}`) && /re-run the same command/.test(cliOut)
        && fs.readFileSync(cliIdx).equals(cliBefore),
      () => ({ status: cli.status, out: cliOut.slice(0, 800) }));
    fs.rmSync(path.dirname(d), { recursive: true, force: true });
  }

  // T8 — the held lock through the callers of `syncTaskDir` other than `--start`: `addTasks` (`--add`) and `--next`.
  {
    const d = path.join(tmp("add-locked"), "build-tasks");
    syncTaskDir(d, RUN, OPTS);
    const listing = () => fs.readdirSync(d).filter((f) => f !== TIMINGS_LOCK_FILE).sort();
    const filesBefore = listing();
    const idxBefore = fs.readFileSync(path.join(d, TASK_INDEX_FILE));
    fs.writeFileSync(lockOf(d), "another-holder");
    const added = addTasks(d, RUN, DECL, { ...OPTS, timingsLock: QUICK });
    check("lock (T8): `addTasks` under a held lock refuses as `timings-locked` naming the lock, reports nothing written, and leaves no minted file behind — the folder listing and `index.md` are as they were",
      () => added.refused === true && added.refusal === REFUSED_TIMINGS_LOCKED && added.lockFile === lockOf(d)
        && added.written.length === 0 && JSON.stringify(listing()) === JSON.stringify(filesBefore)
        && fs.readFileSync(path.join(d, TASK_INDEX_FILE)).equals(idxBefore) && !readTaskDir(d).some((t) => t.id === DECL.id)
        && fs.readFileSync(lockOf(d), "utf8") === "another-holder",
      () => ({ refusal: added.refusal, written: added.written.map((t) => t.file), extra: listing().filter((f) => !filesBefore.includes(f)) }));
    fs.rmSync(lockOf(d));
    const again = addTasks(d, RUN, DECL, OPTS);
    check("lock (T8): …and the same declaration, re-run once the lock is gone, is minted and indexed — the refusal freed the id it claimed",
      () => !again.refused && again.written[0]?.id === DECL.id && fs.existsSync(path.join(d, again.written[0].file))
        && readIndex(d).includes(again.written[0].file),
      () => ({ refused: again.refused, problems: again.problems, written: again.written.map((t) => t.file) }));

    const cliDir = path.join(path.dirname(d), "cli-tasks");
    cliTasksEarly(["--tasks", cliDir], MANIFEST);
    const decl = path.join(path.dirname(d), "add.json");
    fs.writeFileSync(decl, JSON.stringify({ ...DECL, id: "cli-orch-locked", order: 9, deliverables: ["A minimal page proven to render"] }));
    const cliListing = () => fs.readdirSync(cliDir).filter((f) => f !== TIMINGS_LOCK_FILE).sort();
    const cliBefore = cliListing();
    const cliIdxBefore = fs.readFileSync(path.join(cliDir, TASK_INDEX_FILE));
    fs.writeFileSync(lockOf(cliDir), "another-holder");
    const cliAdd = cliTasksEarly(["--tasks", cliDir, "--add", decl], MANIFEST);
    const cliNext = cliTasksEarly(["--tasks", cliDir, "--next"], MANIFEST);
    check("lock (T8): `--add` under a held lock exits 1 with `--add wrote nothing`, naming another engine process and the lock file, and no minted file stays in the folder",
      () => cliAdd.status === 1 && /--add wrote nothing/.test(cliAdd.stderr) && /another engine process/.test(cliAdd.stderr)
        && cliAdd.stderr.includes(lockOf(cliDir)) && JSON.stringify(cliListing()) === JSON.stringify(cliBefore)
        && fs.readFileSync(path.join(cliDir, TASK_INDEX_FILE)).equals(cliIdxBefore),
      () => ({ status: cliAdd.status, err: (cliAdd.stderr || "").slice(0, 600), extra: cliListing().filter((f) => !cliBefore.includes(f)) }));
    check("lock (T8): `--next` under a held lock exits 2 with NOTHING WRITTEN naming the lock file and names no task to start — `index.md` unchanged",
      () => cliNext.status === 2 && /NOTHING WRITTEN/.test(cliNext.stdout + cliNext.stderr)
        && (cliNext.stdout + cliNext.stderr).includes(lockOf(cliDir)) && !/--start/.test(cliNext.stdout)
        && fs.readFileSync(path.join(cliDir, TASK_INDEX_FILE)).equals(cliIdxBefore),
      () => ({ status: cliNext.status, out: (cliNext.stdout + cliNext.stderr).slice(0, 600) }));
    fs.rmSync(lockOf(cliDir));
    const cliControl = cliTasksEarly(["--tasks", cliDir, "--add", decl], MANIFEST);
    check("lock (T8, control): with the lock gone the same `--add` exits 0 — the refusal above was the lock's, not the declaration's",
      () => cliControl.status === 0 && readTaskDir(cliDir).some((t) => t.id === "cli-orch-locked"),
      () => ({ status: cliControl.status, err: (cliControl.stderr || "").slice(0, 600) }));
    fs.rmSync(path.dirname(d), { recursive: true, force: true });
  }

  // T5b — `closeClocks` against a concurrent `--start`. Another process opens a clock at the last moment before this
  // sync takes the lock to close a finished task's clock. The close reads the clocks under the lock, so the clock the
  // other process wrote is in the state it rewrites, and survives it.
  {
    const at = (min) => new Date(Date.UTC(2026, 0, 1, 12, min)).toISOString();
    const d = path.join(tmp("close-race"), "build-tasks");
    const id = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.artifact === ARTIFACT_SCAFFOLD).id;
    const m = clearDepsOf(d, id, RUN, OPTS);
    const started = startTask(d, id, RUN, OPTS, null, at(m + 10));
    closeCells(d, id);
    const other = readTaskDir(d).find((t) => t.id !== id && t.status === "todo");
    const samplesBefore = readTimingsFile(d).samples.length;
    let lockOpens = 0;
    const synced = withStub("openSync", (real, p, ...rest) => {
      if (String(p).endsWith(TIMINGS_LOCK_FILE) && rest[0] === "wx" && ++lockOpens === 1) {
        const f = path.join(d, TIMINGS_FILE);
        const doc = JSON.parse(fs.readFileSync(f, "utf8"));
        doc.running = { ...doc.running, [other.id]: { startedAt: at(m + 11), token: "tok-concurrent-start" } };
        fs.writeFileSync(f, JSON.stringify(doc, null, 2) + "\n");
      }
      return real(p, ...rest);
    }, () => syncTaskDir(d, RUN, { ...OPTS, now: at(m + 15) }));
    const after = readTimingsFile(d);
    check("race (T5b): a clock another process opens just before a sync's `closeClocks` takes the lock survives the close — the finished task's clock is closed into a sample beside it",
      () => started.started?.id === id && !!other && lockOpens >= 1 && !synced.refused
        && after.running[other.id]?.token === "tok-concurrent-start" && !after.running[id]
        && after.samples.length === samplesBefore + 1 && after.samples.at(-1).id === id,
      () => ({ started: started.started?.id, other: other?.id, lockOpens, running: after.running, samples: after.samples.map((s) => s.id) }));
    fs.rmSync(path.dirname(d), { recursive: true, force: true });
  }

  // T5c — `closeClocks` decides from task files read BEFORE it takes the lock. A task this sync read as finished can
  // be re-opened and re-started by another process between that read and the lock (its cells cleared, then
  // `--start`). That clock is not the one the finished file answers for, so the close must leave it running; the
  // clock of a task that genuinely finished while it ran is still closed into a sample.
  {
    const at = (min) => new Date(Date.UTC(2026, 0, 1, 12, min)).toISOString();
    const d = path.join(tmp("close-stale-read"), "build-tasks");
    const id = syncTaskDir(d, RUN, OPTS).tasks.find((t) => t.artifact === ARTIFACT_SCAFFOLD).id;
    const m = clearDepsOf(d, id, RUN, OPTS);
    const started = startTask(d, id, RUN, OPTS, null, at(m + 10));
    closeCells(d, id);
    const reopened = readTaskDir(d).find((t) => t.id !== id && t.status === "todo");
    closeCells(d, reopened.id);
    const samplesBefore = readTimingsFile(d).samples.length;
    let lockOpens = 0;
    const synced = withStub("openSync", (real, p, ...rest) => {
      if (String(p).endsWith(TIMINGS_LOCK_FILE) && rest[0] === "wx" && ++lockOpens === 1) {
        const f = path.join(d, TIMINGS_FILE);
        const doc = JSON.parse(fs.readFileSync(f, "utf8"));
        doc.running = { ...doc.running, [reopened.id]: { startedAt: at(m + 12), token: "tok-reopened-start" } };
        fs.writeFileSync(f, JSON.stringify(doc, null, 2) + "\n");
      }
      return real(p, ...rest);
    }, () => syncTaskDir(d, RUN, { ...OPTS, now: at(m + 15) }));
    const after = readTimingsFile(d);
    check("race (T5c, anti-vacuity): the sync read the re-opened task as finished — the clock below is one a stale read would close",
      () => synced.tasks?.find((t) => t.id === reopened.id)?.status === "done",
      () => ({ status: synced.tasks?.find((t) => t.id === reopened.id)?.status, refusal: synced.refusal }));
    check("race (T5c): a clock another process opens after the sync read the task files, before `closeClocks` takes the lock, survives the close although the sync read that task as finished — and the genuinely finished task's clock is still closed into a sample",
      () => started.started?.id === id && lockOpens >= 1 && !synced.refused
        && after.running[reopened.id]?.token === "tok-reopened-start" && !after.samples.some((x) => x.id === reopened.id)
        && !after.running[id] && after.samples.length === samplesBefore + 1 && after.samples.at(-1).id === id,
      () => ({ lockOpens, running: after.running, samples: after.samples.map((x) => x.id) }));
    fs.rmSync(path.dirname(d), { recursive: true, force: true });
  }

  // T4b — the token write fails after the lock was created. The lock this process just made must not outlive the
  // failure: left behind, it reads as another process's lock for the whole stale threshold, and every run in that
  // window waits and refuses, this one included.
  {
    const d = path.join(tmp("token-write"), "build-tasks");
    syncTaskDir(d, RUN, OPTS);
    for (const code of ["EPERM", "ENOSPC"]) {
      let writes = 0;
      const t0 = Date.now();
      const failed = withStub("writeSync", () => {
        writes += 1;
        throw busy(code);
      }, () => attempt(() => withTimingsLock(d, () => "ran", QUICK)));
      const waited = Date.now() - t0;
      check(`lock (T4b): a token write that fails with ${code} after the lock create rethrows the real ${code} at once — not a \`timings-locked\` refusal, nothing run under the lock — and removes the lock it created`,
        () => failed.error?.code === code && failed.error.lockFile === undefined && failed.value === undefined
          && writes === 1 && waited < QUICK.waitMs && !fs.existsSync(lockOf(d)),
        () => ({ error: failed.error?.message, writes, waited, lock: fs.existsSync(lockOf(d)) }));
    }
    const t1 = Date.now();
    const next = attempt(() => withTimingsLock(d, () => "ran", QUICK));
    check("lock (T4b): the next run takes the lock at once — no orphaned lock to wait out",
      () => next.value === "ran" && Date.now() - t1 < QUICK.waitMs && !fs.existsSync(lockOf(d)),
      () => ({ error: next.error?.message }));
    fs.rmSync(path.dirname(d), { recursive: true, force: true });
  }
}

console.log("\n===== project conventions: every writer of a task file carries the block =====");

// The plan cut, the split cut, a repair round and a minted task are four different writers; each must hand the
// run's conventions to `renderTaskFile`, or a builder that reads only its own task never sees the namespace.
{
  const CONV = { requestPrefix: "ab", validatorPrefix: "ab", converterPrefix: "ab", helperModules: ["AbClientHelperModule"],
    constantsModules: ["AbConstants"], source: "freedom-pages", evidence: "ab. on 7 requests", confirmedBy: "plan", conflict: null, previous: null };
  const RUN_C = { ...RUN, projectConventions: CONV };
  const carries = (text) => /## Project conventions/.test(text) && /the `ab\.` namespace/.test(text) && /`ab\.<Element>Clicked`/.test(text) && /`AbConstants`/.test(text)
    && text.indexOf("## Project conventions") < text.indexOf("## Deliverables");
  const taskFiles = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith(".md") && f !== TASK_INDEX_FILE).map((f) => fs.readFileSync(path.join(dir, f), "utf8"));
  check("conventions: the split cut carries the run's conventions into every task file it renders",
    () => { const set = buildTaskSetFromSplit(RUN_C, FULL_SPLIT, OPTS); return set.projectConventions === CONV && set.tasks.every((t) => carries(renderTaskFile(t, set))); });
  check("conventions: a repair round's task files carry the block (syncRepairDir)",
    () => {
      const dir = tmp("conv-repair");
      try {
        syncTaskDir(dir, RUN_C, OPTS);
        const res = syncRepairDir(dir, RUN_C, VERIFY_PAGES, OPTS);
        const repairs = res.written.map((t) => fs.readFileSync(path.join(dir, t.file), "utf8"));
        return repairs.length > 0 && repairs.every(carries) && taskFiles(dir).every(carries);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    });
  check("conventions: a minted (orchestrator-declared) task file carries the block (addTasks)",
    () => {
      const dir = tmp("conv-mint");
      try {
        syncTaskDir(dir, RUN_C, OPTS);
        const res = addTasks(dir, RUN_C, DECL, OPTS);
        return !(res.problems || []).length && taskFiles(dir).some((t) => /orch-render-blocker/.test(t)) && taskFiles(dir).every(carries);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    });
  check("conventions: the block sits above the task card, so a sync that re-renders a repair file's card (from its heading to the deliverables) keeps the conventions",
    () => {
      const dir = tmp("conv-card");
      try {
        const d1 = { ...OPTS, decisions: new Map([["D1", "First decision"]]) };
        syncTaskDir(dir, RUN_C, d1);
        const res = syncRepairDir(dir, RUN_C, VERIFY_PAGES, d1);
        syncTaskDir(dir, RUN_C, { ...OPTS, decisions: new Map([["D1", "First decision"], ["D2", "Later decision"]]) });
        const repairs = res.written.map((t) => fs.readFileSync(path.join(dir, t.file), "utf8")).filter((t) => t.includes(TASK_CARD_HEADING));
        const ordered = (t) => t.indexOf("## Project conventions") < t.indexOf(TASK_CARD_HEADING) && t.indexOf(TASK_CARD_HEADING) < t.indexOf("## Deliverables");
        return repairs.length > 0 && repairs.every((t) => carries(t) && ordered(t) && t.includes("`D2` — Later decision"));
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    });
}

/* ================================================================================================
   USER DIRECTIVES AND DECISION PROVENANCE. A `## D<N>` entry in decisions.md may carry `Kind:`,
   `Decided by:`, `Quote:`, `Asked:`, `Scope:` and `Expectation:` lines. A directive becomes a filed +
   judged evidence pair on every page it names, reaches every builder of those pages through the task
   file, counts as cited for the unaccounted-decisions gate, and closes only on a filed record AND a
   convincing verdict. Entries decided by the orchestrator are listed in the final report.
   ================================================================================================ */
{
  console.log("\n[user directives and decision provenance]");
  const SUMMARIES = [
    "# Decisions And Approvals",
    "",
    "## D1 — Product summaries use the Summaries component",
    "- Kind: directive",
    "- Decided by: user",
    "- Quote: \"use the Summaries component\"",
    "- Scope: main",
    "- Expectation: the page shows its totals in a crt.Summaries component, not in labels",
    "",
    "## D2 — Amount stays a decimal",
    "- **Kind:** answer",
    "- **Decided by:** User",
    "- **Quote:** «zostaw to pole jako liczbę dziesiętną»",
    "- **Asked:** How should the multi-currency amount look?",
    "",
    "## D3 — No PrimaryAmount recalculation",
    "- Decided by: orchestrator",
    "- Rationale: follows from D2",
    "",
    "## D4 — Plan approved",
    "- Approved by: test",
    "",
  ].join("\n");
  const records = parseDecisionRecords(SUMMARIES);
  const byId = new Map(records.map((r) => [r.id, r]));

  check("directives (parse): heading entries are read in order with their provenance fields; quote marks and bold labels are formatting",
    () => records.map((r) => r.id).join() === "D1,D2,D3,D4"
      && byId.get("D1").fields.kind === "directive" && byId.get("D1").fields.quote === "use the Summaries component"
      && byId.get("D2").fields.decidedBy === "user" && byId.get("D2").fields.quote === "zostaw to pole jako liczbę dziesiętną"
      && byId.get("D2").fields.asked === "How should the multi-currency amount look?"
      && byId.get("D3").fields.decidedBy === "orchestrator" && !("quote" in byId.get("D3").fields),
    () => records);
  check("directives (parse): an entry with no provenance lines is a plain decision, and a later non-D heading ends the entry",
    () => {
      const r = parseDecisionRecords("## D9 — Legacy\n- Decision: keep it\n## Notes\n- Quote: not D9's");
      return r.length === 1 && Object.keys(r[0].fields).length === 0;
    });
  check("directives (parse): only ONE wrapping pair of quote marks is removed, so a quotation ending in a quoted word stays verbatim",
    () => {
      const [r] = parseDecisionRecords("## D1 — t\n- Quote: \"label it 'Total'\"\n");
      const [s] = parseDecisionRecords("## D2 — t\n- Quote: 'Total' stays\n");
      return r.fields.quote === "label it 'Total'" && s.fields.quote === "'Total' stays";
    });
  check("directives (parse): a long field line with no colon is read in linear time and yields no field",
    () => {
      const t0 = Date.now();
      const [r] = parseDecisionRecords("## D1 — t\n- " + "a ".repeat(50000) + "\n");
      return Object.keys(r.fields).length === 0 && Date.now() - t0 < 2000;
    });
  check("directives (parse): `Scope:` takes comma-separated page keys, backticks stripped",
    () => scopeKeys("`main`, typed:Product ,list").join("|") === "main|typed:Product|list");
  check("directives (provenance): a complete directive, a quoted answer, an orchestrator decision and a legacy entry raise no issue",
    () => provenanceIssues(records, ["main", "list"]).length === 0,
    () => provenanceIssues(records, ["main", "list"]));
  {
    const bad = parseDecisionRecords([
      "## D1 — directive with nothing", "- Kind: directive", "- Decided by: user",
      "## D2 — directive the orchestrator owns", "- Kind: directive", "- Decided by: orchestrator",
      "- Quote: x", "- Scope: main", "- Expectation: y",
      "## D3 — answer with no question", "- Kind: answer", "- Decided by: user", "- Quote: yes",
      "## D4 — a user decision with no words", "- Decided by: user",
      "## D5 — a directive for a page the plan does not have", "- Kind: directive", "- Decided by: user",
      "- Quote: x", "- Scope: typed:Nope", "- Expectation: y",
      "## D6 — typo in the values", "- Kind: directiv", "- Decided by: agent",
    ].join("\n"));
    const issues = provenanceIssues(bad, ["main", "list"]);
    const of = (id) => issues.filter((i) => i.key === id).map((i) => i.problem).join(" / ");
    check("directives (provenance): a directive needs a quote, an expectation and a scope",
      () => /Quote/.test(of("D1")) && /Expectation/.test(of("D1")) && /Scope/.test(of("D1")), () => of("D1"));
    check("directives (provenance): a directive or an answer recorded as the orchestrator's is refused — they are the user's own words",
      () => /Decided by: user/.test(of("D2")), () => of("D2"));
    check("directives (provenance): an answer needs the question it replies to",
      () => /Asked/.test(of("D3")) && !/Quote/.test(of("D3")), () => of("D3"));
    check("directives (provenance): `Decided by: user` with no quote is refused — a decision the user did not state is the orchestrator's",
      () => /Quote/.test(of("D4")), () => of("D4"));
    check("directives (provenance): a scope naming a page the plan does not publish is named, with the published keys",
      () => /typed:Nope/.test(of("D5")) && /`main`/.test(of("D5")), () => of("D5"));
    check("directives (provenance): an unknown `Kind:` or `Decided by:` value is named rather than read as a plain decision",
      () => /directiv/.test(of("D6")) && /agent/.test(of("D6")), () => of("D6"));
  }
  check("directives (provenance): orchestratorDecisions lists only the entries the orchestrator decided",
    () => orchestratorDecisions(records).map((d) => d.id).join() === "D3");

  // A first message that named one component for the main page: one directive scoped to `main`.
  const runD = runMigration(MANIFEST, { decisionRecords: records });
  const groupsD = checklistGroups(runD, OPTS);
  const dRows = groupsD.flatMap((g) => g.rows.map((r) => ({ ...r, pageKey: g.pageKey, group: g.baseTitle || g.title })))
    .filter((r) => r.directive?.id === "D1");
  check("directives (plan): a directive scoped to `main` publishes ONE evidence id with a filed and a judged row, in main's `Quality gates`, and on no other page",
    () => dRows.length === 2 && dRows.every((r) => r.pageKey === "main" && r.group === "Quality gates" && r.id === "main#directive:D1")
      && dRows.filter((r) => r.vk.part === "filed").length === 1 && dRows.filter((r) => r.vk.part === "judged").length === 1
      && dRows.every((r) => r.vk.requires.join() === "howFollowed,components")
      && dRows.filter(isFiledGateRow).length === 1,
    () => dRows.map((r) => ({ id: r.id, page: r.pageKey, group: r.group, part: r.vk?.part })));
  {
    const gate = groupsD.find((g) => g.pageKey === "main" && (g.baseTitle || g.title) === "Quality gates");
    const parts = gate.rows.map((r) => r.deliverableId);
    check("directives (plan): main's `Quality gates` lists every filed row before every judged row, so `@Quality gates[2]` claims exactly the two filed rows",
      () => parts.join() === "quality:ran,directive:D1:filed,quality:judged,directive:D1:judged", () => parts);
  }
  check("directives (plan): the plan shows the user's words, the expectation and the pages in a `### User directives` table",
    () => /### User directives/.test(runD.plan) && runD.plan.includes("“use the Summaries component”")
      && runD.plan.includes("crt.Summaries component") && planGaps(runD).length === 0,
    () => planGaps(runD));
  check("directives (plan): a run without directives renders no section and no directive row",
    () => !/### User directives/.test(RUN.plan) && !GROUPS.some((g) => g.rows.some((r) => r.directive)));
  const everyPage = parseDecisionRecords("## D1 — t\n- Kind: directive\n- Decided by: user\n- Quote: q\n- Scope: run\n- Expectation: e");
  {
    const g = checklistGroups(runMigration(MANIFEST, { decisionRecords: everyPage }), OPTS);
    const ids = new Set(g.flatMap((x) => x.rows.filter((r) => r.directive).map((r) => r.id)));
    const keys = new Set(g.map((x) => x.pageKey));
    check("directives (plan): `Scope: run` puts the pair on every page the plan publishes",
      () => ids.size === keys.size && [...keys].every((k) => ids.has(`${k}#directive:D1`)), () => ({ ids: [...ids], keys: [...keys] }));
  }
  {
    // Sub-page groups are the objects the result tree keeps, so a second render must not see the first one's pairs.
    const run = runMigration(MANIFEST2, { decisionRecords: everyPage });
    const pairsPerPage = (groups) => {
      const by = new Map(groups.map((g) => [g.pageKey, []]));
      for (const g of groups) for (const r of g.rows) if (r.directive) by.get(g.pageKey).push(r.vk.part);
      return by;
    };
    const renders = [1, 2, 3].map(() => pairsPerPage(checklistGroups(run, OPTS2)));
    const children = [...renders[0].keys()].filter((k) => k.startsWith("child:"));
    check("directives (plan): rendering the checklist again keeps ONE filed and ONE judged directive row on every page, child pages included",
      () => children.length >= 2 && renders.every((by) => [...by.values()].every((parts) => parts.sort((a, b) => a.localeCompare(b)).join() === "filed,judged")),
      () => renders.map((by) => Object.fromEntries(by)));
  }
  {
    const lost = parseDecisionRecords("## D1 — t\n- Kind: directive\n- Decided by: user\n- Quote: q\n- Scope: typed:Missing\n- Expectation: e");
    const r = runMigration(MANIFEST, { decisionRecords: lost });
    check("directives (plan): a directive whose scope names no published page is a plan gap — the plan says so and `--tasks` refuses",
      () => planGaps(r).some((x) => /provenance INVALID/.test(x) && /typed:Missing/.test(x)) && /PLAN INCOMPLETE/.test(r.plan),
      () => planGaps(r));
  }

  {
    const versionOf = (text) => runMigration(MANIFEST, { decisionRecords: parseDecisionRecords(text) }).planVersion;
    const D1 = "## D1 — t\n- Kind: directive\n- Decided by: user\n- Quote: q\n- Scope: main\n- Expectation: e\n";
    check("directives (plan version): a plan with no directive keeps the manifest's version; adding one, or rewriting its expectation or scope, moves it",
      () => versionOf("## D9 — Legacy\n- Decision: keep it\n") === RUN.planVersion
        && versionOf(D1) !== RUN.planVersion
        && versionOf(D1.replace("Expectation: e", "Expectation: e, widened")) !== versionOf(D1)
        && versionOf(D1.replace("Scope: main", "Scope: run")) !== versionOf(D1));
    check("directives (plan version): who recorded an entry, an orchestrator entry and the approval entry do not move it",
      () => versionOf(D1 + "## D2 — mine\n- Decided by: orchestrator\n## Plan approved\n- Approved by: test\n") === versionOf(D1));
    check("directives (provenance): an older entry with a free-text `Decided by:` and no other provenance line is a plain decision, not a refusal",
      () => provenanceIssues(parseDecisionRecords("## D3 — Old\n- Decided by: Jane Doe\n- Rationale: x\n"), ["main"]).length === 0
        && provenanceIssues(parseDecisionRecords("## D3 — New\n- Kind: answer\n- Decided by: Jane Doe\n- Quote: x\n- Asked: y\n"), ["main"]).length > 0);
    check("directives (plan): a sub-scope run carries no directive — the root owns them",
      () => runMigration(MANIFEST, { decisionRecords: parseDecisionRecords(D1), scopeSchema: "MPage" }).directives.length === 0);
  }

  // Delivery: the builder of every task on `main` reads the directive; the filed row goes to a build task and the
  // judged row to the review.
  const setD = buildTaskSet(runD, OPTS);
  const withRow = (id) => setD.tasks.filter((t) => t.rows.some((r) => r.deliverableId === id));
  const filedIn = withRow("directive:D1:filed");
  const judgedIn = withRow("directive:D1:judged");
  check("directives (cut): the filed row lands in a build task of `main`, the judged row in the read-only review",
    () => filedIn.length === 1 && filedIn[0].writesTo && !filedIn[0].writesTo.startsWith("review:")
      && judgedIn.length === 1 && !judgedIn[0].writesTo,
    () => ({ filed: filedIn.map((t) => [t.id, t.writesTo]), judged: judgedIn.map((t) => [t.id, t.writesTo]) }));
  const mainTasks = setD.tasks.filter((t) => t.pageKey === "main" || t.rows.some((r) => r.pageKey === "main"));
  const otherTasks = setD.tasks.filter((t) => !mainTasks.includes(t));
  check("directives (cut): every task on `main` carries the directive in its file — the user's words and the expectation — and no task of another page does",
    () => mainTasks.length > 0 && mainTasks.every((t) => {
      const text = renderTaskFile(t, setD);
      return text.includes("User directives") && text.includes("“use the Summaries component”") && text.includes("crt.Summaries component");
    }) && otherTasks.every((t) => !renderTaskFile(t, setD).includes("User directives")),
    () => ({ main: mainTasks.map((t) => t.id), other: otherTasks.map((t) => t.id) }));
  check("directives (cut): a directive delivered to a task is cited — the unaccounted-decisions gate does not hold it",
    () => {
      const decisions = new Map([["D1", "Product summaries use the Summaries component"]]);
      const delivered = TASKS_MODULE.unaccountedDecisions(decisions, { tasks: setD.tasks });
      const notDelivered = TASKS_MODULE.unaccountedDecisions(decisions, { tasks: SET.tasks });
      return delivered.length === 0 && notDelivered.map((d) => d.id).join() === "D1";
    });

  // A split cuts a directive page with group claims: the page's last writer claims the filed rows, which open the
  // `Quality gates` group, and the review claims the rest.
  {
    const keys = bodyOrder(setD);
    const rowsOf = (k) => groupsD.filter((g) => g.pageKey === k && (g.baseTitle || g.title) !== "Quality gates")
      .flatMap((g) => g.rows.map((r) => r.label));
    const filedOf = (k) => groupsD.filter((g) => g.pageKey === k && (g.baseTitle || g.title) === "Quality gates")
      .flatMap((g) => g.rows).filter(isFiledGateRow).length;
    const splitWith = (mainClaim) => ({ planVersion: runD.planVersion, items: [
      ...keys.map((k) => splitItem(`build-${slugKey(k)}`, k, k, [...rowsOf(k), k === "main" ? mainClaim : `@Quality gates[${filedOf(k)}]`])),
      splitItem("review", "main", "", keys.map((k) => (k === "main" ? "@Quality gates" : `${k}::@Quality gates`))),
    ] });
    const good = buildTaskSetFromSplit(runD, splitWith("@Quality gates[2]"), OPTS);
    const bad = buildTaskSetFromSplit(runD, splitWith("@Quality gates[1]"), OPTS);
    const holder = (set, id) => set.tasks?.find((t) => t.rows.some((r) => r.deliverableId === id))?.id;
    check("directives (split): `@Quality gates[2]` in main's writer and `@Quality gates` in the review cut a directive page — the filed row to the writer, the judged row to the review",
      () => !good.refused && holder(good, "directive:D1:filed") === "build-main" && holder(good, "directive:D1:judged") === "review",
      () => ({ problems: good.problems, filed: holder(good, "directive:D1:filed"), judged: holder(good, "directive:D1:judged") }));
    check("directives (split): a split that leaves the directive's filed row to the review is refused, and the refusal names the claim that cuts it",
      () => bad.refused && bad.problems.some((p) => p.includes("directive:D1:filed") && p.includes("`@Quality gates[2]`")),
      () => bad.problems);
    check("directives (split): both the writer and the review cut from a split carry the directive in their files",
      () => ["build-main", "review"].every((id) => renderTaskFile(good.tasks.find((t) => t.id === id), good).includes("“use the Summaries component”")));
  }

  // Repair rounds and declared tasks are task files of the page too, so they carry the directive.
  {
    const dir = tmp("directives-repair");
    syncTaskDir(dir, runD, OPTS);
    const repair = syncRepairDir(dir, runD, VERIFY_PAGES, OPTS);
    const repairTexts = (repair.written || []).map((w) => fs.readFileSync(path.join(dir, w.file || w), "utf8"));
    check("directives (repair): a repair task of `main` carries the directive",
      () => repairTexts.length > 0 && repairTexts.every((t) => t.includes("“use the Summaries component”")),
      () => ({ written: repair.written }));
    const declared = addTasks(dir, runD, { ...DECL, id: "orch-main-extra", pageKey: "main", writesTo: "page:main" }, OPTS);
    const declaredText = declared.refused ? "" : fs.readFileSync(path.join(dir, declared.written[0].file), "utf8");
    check("directives (declared): a task the orchestrator declares on `main` carries the directive",
      () => declaredText.includes("“use the Summaries component”"), () => declared.problems || declaredText.slice(0, 600));
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // The CLI reads decisions.md from the migration folder: no orchestrator pastes the directive anywhere.
  {
    const folder = tmp("directives-cli");
    const dir = path.join(folder, "build-tasks");
    const D1_ONLY = SUMMARIES.split("\n## D2")[0] + "\n";
    fs.writeFileSync(path.join(folder, "decisions.md"), D1_ONLY);
    const plan = cliUnapproved(["--plan", "--out", path.join(folder, "plan.md")], MANIFEST);
    // The approval names the version that covers the directive, which is not the manifest-only version.
    const withD1 = runMigration(MANIFEST, { baseDir: DIR, decisionRecords: parseDecisionRecords(D1_ONLY) });
    approvePlan(dir, withD1.planVersion);
    const cut = cliUnapproved(["--tasks", dir], MANIFEST);
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".md") && f !== TASK_INDEX_FILE) : [];
    const withBlock = files.filter((f) => fs.readFileSync(path.join(dir, f), "utf8").includes("“use the Summaries component”"));
    const touchesMain = buildTaskSet(withD1, checklistOpts(MANIFEST)).tasks
      .filter((t) => t.pageKey === "main" || t.rows.some((r) => r.pageKey === "main")).length;
    check("directives (CLI): every task file that touches `main` carries the directive",
      () => touchesMain > 0 && withBlock.length === touchesMain, () => ({ touchesMain, withBlock, files }));
    // The fixture's plan carries unrelated planning gaps (exit 2); the file it writes is what is checked here.
    const planText = fs.existsSync(path.join(folder, "plan.md")) ? fs.readFileSync(path.join(folder, "plan.md"), "utf8") : "";
    check("directives (CLI): `--plan --out` reads decisions.md beside the plan and writes the `### User directives` table",
      () => planText.includes("### User directives") && planText.includes("“use the Summaries component”") && !/provenance problem/.test(planText),
      () => ({ status: plan.status, stderr: (plan.stderr || "").slice(0, 600) }));
    check("directives (CLI): `--tasks` writes the directive into main's task files from decisions.md alone",
      () => cut.status === 0 && withBlock.length > 0,
      () => ({ status: cut.status, stdout: (cut.stdout || "").slice(0, 800), files, withBlock }));
    const builtPath = path.join(folder, "built.json");
    fs.writeFileSync(builtPath, JSON.stringify({ pages: { main: false } }));
    const verified = cliUnapproved(["--verify", "--built", builtPath], MANIFEST);
    const elsewhere = tmp("directives-cli-built-alone");
    fs.writeFileSync(path.join(elsewhere, "built.json"), JSON.stringify({ pages: { main: false } }));
    const alone = cliUnapproved(["--verify", "--built", path.join(elsewhere, "built.json")], MANIFEST);
    check("directives (CLI): a per-page `--verify --built` reads the decisions.md beside the built file, so the directive's rows are checked; a built file with none beside it carries no directive row",
      () => (verified.stdout || "").includes("main#directive:D1") && !(alone.stdout || "").includes("#directive:"),
      () => ({ status: verified.status, stdout: (verified.stdout || "").slice(0, 400), stderr: (verified.stderr || "").slice(0, 400) }));
    fs.rmSync(elsewhere, { recursive: true, force: true });
    // `--reads <migration-folder>` reads that folder's decisions.md and seeds each directive id with the fields its
    // record needs, not the design pass's.
    const readsRun = cliUnapproved(["--reads", folder], MANIFEST);
    const evidence = (() => { try { return JSON.parse(fs.readFileSync(path.join(folder, "evidence.json"), "utf8")); } catch { return {}; } })();
    check("directives (CLI): `--reads <folder>` reads its decisions.md and seeds `main#directive:D1` in evidence.json as { howFollowed, components }",
      () => Object.keys(evidence["main#directive:D1"] || {}).sort((a, b) => a.localeCompare(b)).join() === "components,howFollowed"
        && "referencePage" in (evidence["main#quality-gates"] || {}),
      () => ({ status: readsRun.status, stderr: (readsRun.stderr || "").slice(0, 400), keys: Object.keys(evidence) }));
    // An approval of the manifest-only version does not authorise a plan that carries a directive.
    const stale = tmp("directives-cli-stale");
    const dir3 = path.join(stale, "build-tasks");
    fs.writeFileSync(path.join(stale, "decisions.md"), D1_ONLY);
    approvePlan(dir3, RUN.planVersion);
    const staleCut = cliUnapproved(["--tasks", dir3], MANIFEST);
    check("directives (CLI): an approval recorded before a directive was added does not authorise the cut — the directive moved the plan version",
      () => staleCut.status === 2 && !fs.existsSync(path.join(dir3, TASK_INDEX_FILE)),
      () => ({ status: staleCut.status, stdout: (staleCut.stdout || "").slice(0, 500) }));
    fs.rmSync(stale, { recursive: true, force: true });
    // A decisions.md that exists but cannot be read stops the run with a message naming it, not a stack trace.
    const broken = tmp("directives-cli-unreadable");
    fs.mkdirSync(path.join(broken, "decisions.md"));
    const unreadable = cliUnapproved(["--plan", "--out", path.join(broken, "plan.md")], MANIFEST);
    check("directives (CLI): an unreadable decisions.md (a directory here) exits with a message naming decisions.md, not an uncaught exception",
      () => unreadable.status !== 0 && (unreadable.stderr || "").includes("decisions.md")
        && !(unreadable.stderr || "").includes("    at "),
      () => ({ status: unreadable.status, stderr: (unreadable.stderr || "").slice(0, 500) }));
    const repBroken = renderFinalReport({ result: RUN, verifyRes: renderVerify(RUN, OPTS, {}), set: { tasks: [], planVersion: RUN.planVersion }, dir: path.join(broken, "build-tasks") }).markdown;
    check("directives (report): an unreadable decisions.md leaves the report standing and says the section could not be listed",
      () => /## Decided without you/.test(repBroken) && /could not be read/.test(repBroken));
    fs.rmSync(broken, { recursive: true, force: true });
    fs.rmSync(folder, { recursive: true, force: true });

    const refused = tmp("directives-cli-refused");
    const dir2 = path.join(refused, "build-tasks");
    fs.writeFileSync(path.join(refused, "decisions.md"), "## D1 — Hide the Add button\n- Decided by: user\n");
    const run = cliTasks(["--tasks", dir2], MANIFEST);
    check("directives (CLI): a `Decided by: user` entry with no quote makes `--tasks` exit 2 and write nothing",
      () => run.status === 2 && !fs.existsSync(dir2) && /provenance INVALID/.test(run.stdout || ""),
      () => ({ status: run.status, stdout: (run.stdout || "").slice(0, 800), wrote: fs.existsSync(dir2) }));
    fs.rmSync(refused, { recursive: true, force: true });
  }

  // Verification: the pair closes on a filed record AND a convincing verdict, and a rejected record stays open.
  {
    const id = "main#directive:D1";
    const rowsFor = (built) => renderVerify(runD, OPTS, built).rows.filter((r) => r.id === id);
    const rec = { howFollowed: "the products detail totals are a crt.Summaries with two items", components: ["ProductSummaries"] };
    const none = rowsFor({});
    const filedOnly = rowsFor({ evidence: { [id]: rec } });
    const judged = rowsFor({ evidence: { [id]: rec }, judge: { [id]: { convincing: true, why: "crt.Summaries ProductSummaries is on the page" } } });
    const rejected = rowsFor({ evidence: { [id]: rec }, judge: { [id]: { convincing: false, why: "the totals are eight labels" } } });
    const labelsOnly = rowsFor({ evidence: { [id]: { components: ["Label1"] } } });
    check("directives (verify): with no record both rows are open",
      () => none.length === 2 && none.every((r) => r.outcome !== "ok"), () => none);
    const filedRow = (rows) => rows.find((r) => r.deliverable.includes("the builder FOLLOWED it"));
    const judgedRow = (rows) => rows.find((r) => r.deliverable.includes("INDEPENDENTLY JUDGED"));
    check("directives (verify): a filed record closes the filed row; the judged row waits for a verdict",
      () => filedRow(filedOnly)?.outcome === "ok" && judgedRow(filedOnly)?.outcome === "unverified", () => filedOnly);
    check("directives (verify): a convincing verdict on a complete record closes both rows",
      () => judged.length === 2 && judged.every((r) => r.outcome === "ok"), () => judged);
    check("directives (verify): a rejected record keeps the filed row closed and leaves the judged row MISSING with the judge's reason",
      () => filedRow(rejected)?.outcome === "ok" && judgedRow(rejected)?.outcome === "missing"
        && /eight labels/.test(judgedRow(rejected).evidence), () => rejected);
    check("directives (verify): a record that does not say how the directive was followed is incomplete",
      () => labelsOnly.every((r) => r.outcome !== "ok"), () => labelsOnly);
  }

  // The final report names every choice the orchestrator made on its own.
  {
    const folder = tmp("directives-report");
    const dir = path.join(folder, "build-tasks");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(folder, "decisions.md"), SUMMARIES);
    const rep = renderFinalReport({ result: runD, verifyRes: renderVerify(runD, OPTS, {}), set: { tasks: [], planVersion: runD.planVersion }, dir }).markdown;
    check("directives (report): `## Decided without you` lists each `Decided by: orchestrator` entry and nothing the user decided",
      () => /## Decided without you \(1\)/.test(rep) && rep.includes("**D3** — No PrimaryAmount recalculation") && !rep.includes("**D1**"),
      () => rep.split("\n").filter((l) => /Decided without|\*\*D\d/.test(l)));
    const plain = tmp("directives-report-plain");
    const dir2 = path.join(plain, "build-tasks");
    fs.mkdirSync(dir2, { recursive: true });
    fs.writeFileSync(path.join(plain, "decisions.md"), "## D1 — Legacy\n- Decision: keep it\n");
    const rep2 = renderFinalReport({ result: RUN, verifyRes: renderVerify(RUN, OPTS, {}), set: { tasks: [], planVersion: RUN.planVersion }, dir: dir2 }).markdown;
    check("directives (report): a decisions.md with no orchestrator entries adds no section",
      () => !/Decided without you/.test(rep2));
    fs.rmSync(folder, { recursive: true, force: true });
    fs.rmSync(plain, { recursive: true, force: true });
  }
  check("directives (directivesOf): only `Kind: directive` entries are directives",
    () => directivesOf(records).map((d) => d.id).join() === "D1");
}

// `Ported as (row N): <symbol>` lines reach `--verify` keyed by the plan row they were cut from.
{
  const { portedRowSymbols, portedSymbols, PORTED_MARKER } = TASKS_MODULE;
  check("ported as (parse): code spans are the symbols; without them the first word is, so prose after it is never a claim",
    () => portedSymbols("`usr.SetCanEditRequest`, `Helpers.format` — sends it on save").join() === "usr.SetCanEditRequest,Helpers.format"
      && portedSymbols("applyRights — called from the init handler").join() === "applyRights"
      && portedSymbols("`applyRights()`; and `Helpers.format();`").join() === "applyRights,Helpers.format"
      && portedSymbols("`a( )`, `b.`, `c(x)`, `d();:`").join() === "a,b,c(x),d"
      && portedSymbols("`not a symbol`").join() === "not a symbol",
    () => [portedSymbols("`usr.SetCanEditRequest`, `Helpers.format` — sends it on save"), portedSymbols("applyRights — called from the init handler")]);
  check("ported as (marker): the line shape matches `Check on stand` — a list bullet and bold are allowed", () =>
    PORTED_MARKER.test("- **Ported as (row 2):** `usr.X`") && !PORTED_MARKER.test("Ported as row 2: usr.X"));
  const set = { tasks: [
    { pageKey: "main", rows: [{ label: "Handler — `setCanEditFieldsRaw`" }, { label: "Handler — `onSaved`", pageKey: "child:Visa" }],
      notes: "## Notes\nPorted as (row 1): `usr.SetCanEditFieldsRequest`\n- Ported as (row 2): onVisaSaved — after save\nPorted as (row 1): `applyRights`\nPorted as (row 9): `ghost`" },
    { unread: true, pageKey: "main", rows: [{ label: "x" }], notes: "Ported as (row 1): `nope`" },
  ] };
  const m = portedRowSymbols(set);
  check("ported as (rows): each record lands on its row's verify key (the row's own page, else the task's), a later line for a row replaces an earlier one, and a row number outside the task or an unread task adds nothing",
    () => m.size === 2 && m.get(verifyRowKey("main", "Handler — `setCanEditFieldsRaw`")).join() === "applyRights"
      && m.get(verifyRowKey("child:Visa", "Handler — `onSaved`")).join() === "onVisaSaved",
    () => [...m]);
  const label = "Handler — `setCanEditFieldsRaw`";
  const repaired = portedRowSymbols({ tasks: [
    { pageKey: "main", repairRound: "1", rows: [{ label }], notes: "Ported as (row 1): `usr.RealRequest`" },
    { pageKey: "main", rows: [{ label }], notes: "Ported as (row 1): `usr.WrongRequest`" },
  ] });
  check("ported as (rows): a repair round's record replaces the plan task's, whichever task the folder lists first",
    () => repaired.get(verifyRowKey("main", label)).join() === "usr.RealRequest", () => [...repaired]);
}

console.log("\n===== judging: every evidence record reaches a judge =====");
{
  // Evidence rows sit in the page's BUILD task; only the review knows to rule on them when its file lists them.
  const set = buildTaskSet(RUN, OPTS);
  const reviews = set.tasks.filter((t) => String(t.artifact).startsWith("review:"));
  const published = readPlan(RUN, OPTS).evidenceIds;
  const pageOf = (id) => id.slice(0, id.indexOf("#"));
  const listedOnOwnPage = (id) => reviews.some((t) => (t.judgedRecords || []).includes(id)
    && [t.pageKey, ...t.rows.map((r) => r.pageKey)].includes(pageOf(id)));
  check("judging (anti-vacuity): the fixture publishes evidence ids whose rows are NOT the review's own rows",
    () => published.length > reviews.length && reviews.length > 0, () => [published.length, reviews.length]);
  check("judging: every evidence id the plan publishes is listed on the review task of its own page",
    () => published.every(listedOnOwnPage), () => published.filter((id) => !listedOnOwnPage(id)));
  const file = renderTaskFile(reviews[0], set);
  check("judging: the review's file names each record it rules on, by the id its verdict is filed under",
    () => file.includes("**Records you rule on") && reviews[0].judgedRecords.every((id) => file.includes(`\`${id}\``)),
    () => file.split("\n").filter((l) => l.includes("rule on")));
  check("judging: a task that writes a page carries no record list",
    () => set.tasks.filter((t) => t.writesTo).every((t) => !t.judgedRecords), () => set.tasks.filter((t) => t.writesTo && t.judgedRecords).map((t) => t.id));

  // A frozen split has no `review:` artifact: an item judges the pages whose review rows it carries.
  const splitSet = buildTaskSetFromSplit(RUN, FULL_SPLIT, OPTS);
  const judgesRows = (t) => t.rows.some((r) => /Quality gates/.test(r.group || ""));
  check("judging (split): every evidence id the plan publishes is listed on a split item that carries its page's review rows",
    () => !splitSet.refused && published.every((id) => splitSet.tasks.some((t) => (t.judgedRecords || []).includes(id))),
    () => published.filter((id) => !splitSet.tasks.some((t) => (t.judgedRecords || []).includes(id))));
  check("judging (split): an item carrying no review rows lists no records",
    () => splitSet.tasks.filter((t) => !judgesRows(t)).every((t) => !t.judgedRecords),
    () => splitSet.tasks.filter((t) => !judgesRows(t) && t.judgedRecords).map((t) => t.id));
  check("judging (split, anti-vacuity): the split really has items with review rows",
    () => splitSet.tasks.some(judgesRows) && splitSet.tasks.some((t) => !judgesRows(t)),
    () => splitSet.tasks.map((t) => [t.id, [...new Set(t.rows.map((r) => r.group))]]));

  // A run small enough to collapse has ONE review, and it rules on every page's records.
  const collapsed = buildTaskSet(RUN, checklistOpts(MANIFEST));
  const whole = collapsed.tasks.filter((t) => String(t.artifact).startsWith("review:"));
  check("judging (collapsed run): the single review lists every published evidence id, and its file carries each one verbatim — an id holding backticks or `<` included",
    () => whole.length === 1 && whole[0].reviewsArtifacts && published.every((id) => whole[0].judgedRecords.includes(id))
      && published.some((id) => /[`<>|]/.test(id))
      && published.every((id) => renderTaskFile(whole[0], collapsed).includes(id)),
    () => whole.map((t) => [t.id, published.filter((id) => !renderTaskFile(t, collapsed).includes(id))]));

  // A record filed and left unjudged is repaired by a judge, read-only, never by a builder of that page.
  const unjudged = (n, id) => ({ ...openRow(n, `Command-bar action — \`a${n}\``, "unverified", "⚠ verify",
    `evidence filed under \`${id}\` but NOT judged — a record nobody reviewed is not a closed row`), owner: "verifier", unjudgedRecord: id });
  const pages = { list: { openRows: [unjudged(1, "list#listpage:action:a1"), unjudged(2, "list#confirm:list-columns:set"),
    openRow(3, "Command-bar action — `a3`", "unverified", "⚠ verify", "no complete evidence record under `list#listpage:action:a3`")] } };
  const { tasks } = buildRepairTasks(RUN, pages, OPTS, []);
  const judge = tasks.find((t) => t.cause === "unverified:unjudged");
  check("judging: rows filed but NOT judged become one read-only judge round on the page's review artifact, listing their record ids",
    () => judge?.writesTo === "" && judge.artifact.startsWith("review:") && judge.rows.length === 2
      && JSON.stringify(judge.judgedRecords) === JSON.stringify(["list#listpage:action:a1", "list#confirm:list-columns:set"]),
    () => tasks.map((t) => [t.cause, t.artifact, t.writesTo, t.judgedRecords]));
  check("judging: a record that was never filed stays builder work — only a missing verdict goes to a judge",
    () => tasks.some((t) => t.cause === "unverified:other" && t.writesTo.startsWith("page:") && t.rows.length === 1),
    () => tasks.map((t) => [t.cause, t.writesTo, t.rows.length]));
  const judgeFile = renderTaskFile(judge, { planVersion: "plan-x" });
  check("judging: the judge round's file tells a judge to rule and build nothing, and names `cause: unverified:unjudged` for the brief table",
    () => /^> JUDGE — round 1/m.test(judgeFile) && /Build nothing/.test(judgeFile) && /^cause: unverified:unjudged$/m.test(judgeFile)
      && /^writesTo: $/m.test(judgeFile) && judgeFile.includes("`list#listpage:action:a1`"),
    () => judgeFile.split("\n").slice(0, 30));
}

console.log("\n===== a decision closing a rule attribute is not drift =====");
{
  // The rule row's `decided` attributes are closed by a person's answer, so recording one after the task closed
  // must leave the task's digest, and its settled status, as they were. A changed rule set still moves it.
  const { rowsDigest } = TASKS_MODULE;
  const rule = { label: "Business rules × 2", vk: { type: "rule", n: 2, names: ["Account", "EndDate"] } };
  const decided = { ...rule, vk: { ...rule.vk, decided: { Account: { decision: "D9", quote: "fine as code" } } } };
  const renamed = { ...rule, vk: { ...rule.vk, names: ["Account", "StartDate"] } };
  check("decided: a rule row's `decided` attributes leave its task's rowsDigest unchanged, while a changed rule set moves it",
    () => rowsDigest([rule]) === rowsDigest([decided]) && rowsDigest([rule]) !== rowsDigest([renamed]),
    () => [rowsDigest([rule]), rowsDigest([decided]), rowsDigest([renamed])]);
  // Where a rule row's rules are read says how it is verified, not what is built: a task cut before the row named
  // its read slot must not read as drifted. Another vk's `entity` is what it checks, so it still moves the digest.
  const onObject = { ...rule, vk: { ...rule.vk, slot: "entityBusinessRules", entity: "MbContract" } };
  const related = { label: "Related list Items", vk: { type: "relatedpage", entity: "Item", evidence: "relatedPage:Item" } };
  const relatedElsewhere = { ...related, vk: { ...related.vk, entity: "OtherItem" } };
  check("decided: a rule row's read slot and object leave its rowsDigest unchanged; a RelatedPage row's entity still moves it",
    () => rowsDigest([rule]) === rowsDigest([onObject]) && rowsDigest([related]) !== rowsDigest([relatedElsewhere]),
    () => [rowsDigest([rule]), rowsDigest([onObject]), rowsDigest([related]), rowsDigest([relatedElsewhere])]);
}

console.log("\n===== object-wide changes: asked before the build, flagged when unapproved, listed in the result =====");
{
  // A child page whose Classic edit page carries two lookup filters, rebuilt and wired from its parent's related
  // list. The object's rules read back hold the two planned lookup filters and three a builder added on its own: a
  // filter on another lookup, a required rule, and a read-only rule on a lookup the plan filters.
  const FIX = path.join(DIR, "fixtures", "object-wide-retest");
  const m = JSON.parse(fs.readFileSync(path.join(FIX, "manifest.json"), "utf8"));
  const built = JSON.parse(fs.readFileSync(path.join(FIX, "built.json"), "utf8"));
  const decisionsText = fs.readFileSync(path.join(FIX, "decisions.md"), "utf8");
  const RUN = runMigration(m, { baseDir: FIX });
  const groups = checklistGroups(RUN, checklistOpts(m));
  const rows = groups.flatMap((g) => g.rows.map((r) => ({ ...r, pageKey: r.pageKey || g.pageKey })));
  const mixed = rows.find((r) => r.confirm?.kind === "mixed-navigation");
  check("object-wide: a child rebuilt from a Classic edit page and wired from a related list puts ONE mixed-navigation question in ⚠ Confirm before the build, on the page holding the list",
    () => mixed?.pageKey === "main" && mixed.confirm.item === "DemoLine"
      && rows.filter((r) => r.confirm?.kind === "mixed-navigation").length === 1
      && /\*\*\[mixed-navigation\]\*\* DemoLine — DemoLine's edit card in SysModuleEdit stays the Classic DemoLinePage/.test(RUN.plan)
      && /Approves: mixed-navigation:DemoLine/.test(RUN.plan) && /recorded not built, needs-decision/.test(RUN.plan),
    () => ({ mixed, plan: RUN.plan.split("\n").filter((l) => /mixed-navigation/.test(l)) }));

  // Only a wired child rebuilt from a Classic page owes the question, once per object.
  {
    const wired = (entity, extra = {}) => ({ entity, via: `${entity}Detail`, pageKey: `child:${entity}`, pageRows: [{}], spec: "x", resolvedFrom: `${entity}Page`, ...extra });
    const items = (childs) => mixedNavigationDecisions(childs).map((d) => d.item);
    check("object-wide: no mixed-navigation question for an inline grid, a reused Freedom page, a cross-section boundary, or a child with no Classic page",
      () => items([wired("A", { formless: "inline-grid" })]).length === 0
        && items([wired("A", { reuseFreedomPage: "UsrA_FormPage" })]).length === 0
        && items([wired("A", { opensClassicPage: "APage" })]).length === 0
        && items([wired("A", { resolvedFrom: undefined, editPage: false })]).length === 0
        && items([wired("A", { pageRows: undefined })]).length === 0);
    check("object-wide: two related lists opening one object ask about it once; two objects ask twice",
      () => items([wired("A"), wired("A", { via: "OtherADetail", pageKey: "child:A2" }), wired("B")]).join() === "A,B");
    check("object-wide: a wired child with a Classic edit page but no lookup filter still owes the question — the edit card stays Classic either way",
      () => items([{ ...wired("A"), resolvedFrom: undefined, editPage: "APage" }]).join() === "A");
  }

  const withRecords = (text) => checklistOpts(m, { decisionRecords: parseDecisionRecords(text) });
  const v = renderVerify(RUN, withRecords(decisionsText), built);
  const unplanned = v.objectWide.unplanned;
  check("object-wide: verify flags every rule the plan does not list — the filter on another lookup, the required rule and the read-only rule on a filtered lookup — and the run is not complete",
    () => unplanned.map((u) => u.name).join() === "BusinessRule_b1,BusinessRule_b2,BusinessRule_b3"
      && unplanned.every((u) => !u.approvedBy && u.entity === "DemoLine") && v.complete === false
      && /⛔ \*\*3 entity rule\(s\) on the object that the plan does not list and no decision approves\*\*/.test(v.markdown)
      && /`BusinessRule_b3` on `DemoLine`/.test(v.markdown),
    () => ({ unplanned, complete: v.complete }));
  check("object-wide: verify lists the plan's own object-wide rows — the entity rules, the add-on binding and the mixed-navigation question",
    () => ["entity-rules", "related-page", "mixed-navigation"].every((k) => v.objectWide.rows.some((r) => r.kind === k && r.entity === "DemoLine"))
      && v.objectWide.rows.find((r) => r.kind === "entity-rules").attributes.join() === "Order,Product",
    () => v.objectWide.rows);
  {
    const md = { ...m, deliverableStatus: { "child:DemoLine#entity-rules": { status: "wont-do", decision: "D13" } } };
    const declined = renderVerify(runMigration(md, { baseDir: FIX }), checklistOpts(md, { decisionRecords: parseDecisionRecords(decisionsText) }), built);
    check("object-wide: when the user declines the entity rules, the planned filters themselves are unplanned rules on the object",
      () => declined.objectWide.unplanned.map((u) => u.name).join() === "BusinessRule_a1,BusinessRule_a2,BusinessRule_b1,BusinessRule_b2,BusinessRule_b3",
      () => declined.objectWide.unplanned.map((u) => u.name));
  }

  const approving = `${decisionsText}\n## D48 — Keep the three extra rules on DemoLine\n- Kind: answer\n- Decided by: user\n`
    + "- Asked: Three entity rules on DemoLine are not in the plan (InternalRequest filter, Customer required, Order read-only). Keep them?\n"
    + "- Quote: \"keep all three\"\n- Approves: `entity-rule:DemoLine.InternalRequest`, `entity-rule:DemoLine.Customer`, `entity-rule:DemoLine.Order`\n"
    + "\n## D49 — DemoLine keeps its Classic edit card\n- Kind: answer\n- Decided by: user\n"
    + "- Asked: The related list will open the rebuilt DemoLine page while other entry points open the Classic card. Keep that?\n"
    + "- Quote: \"keep it, we switch later\"\n- Approves: `mixed-navigation:DemoLine`\n"
    + "\n## D50 — Account made read-only on DemoLine\n- Kind: answer\n- Decided by: orchestrator\n- Asked: none\n";
  const approvedRecords = parseDecisionRecords(approving);
  const va = renderVerify(RUN, withRecords(approving), built);
  check("object-wide: a user's `Approves:` answer naming the object and the attribute a rule acts on accepts it — listed with its decision, no banner",
    () => JSON.stringify(approvedObjectWide(approvedRecords)) === JSON.stringify({ "entity-rule:DemoLine.InternalRequest": "D48",
      "entity-rule:DemoLine.Customer": "D48", "entity-rule:DemoLine.Order": "D48", "mixed-navigation:DemoLine": "D49" })
      && va.objectWide.unplanned.every((u) => u.approvedBy === "D48") && !/that the plan does not list and no decision approves/.test(va.markdown),
    () => va.objectWide.unplanned);
  check("object-wide: `Approves:` counts only on the user's own answer and only for `entity-rule:<Entity>.<Attribute>` or `mixed-navigation:<Entity>`",
    () => {
      const orch = parseDecisionRecords("## D49 — x\n- Kind: answer\n- Decided by: orchestrator\n- Asked: q\n- Approves: `entity-rule:DemoLine.Customer`\n");
      const bad = parseDecisionRecords("## D50 — y\n- Kind: answer\n- Decided by: user\n- Asked: q\n- Quote: \"ok\"\n- Approves: `rule:Customer`\n");
      return Object.keys(approvedObjectWide(orch)).length === 0 && Object.keys(approvedObjectWide(bad)).length === 0
        && provenanceIssues(orch).some((p) => /`Approves:` approves an object-wide change only on the user's own answer/.test(p.problem))
        && provenanceIssues(bad).some((p) => /names `rule:Customer`, which is not an object-wide change/.test(p.problem));
    });

  // The result report, from a task folder whose builder recorded the entity rules per D13, closed the
  // mixed-navigation question by citing the unrelated D33, and wrote two `Object-wide` lines — one citing the user's
  // answer D33, one citing nothing.
  const base = tmp("object-wide-report");
  fs.writeFileSync(path.join(base, "decisions.md"), decisionsText);
  const dir = path.join(base, "build-tasks");
  const label = (k) => v.objectWide.rows.find((r) => r.kind === k).deliverable;
  const task = (id, pageKey, rs, notes = "") => ({ id, file: `${id}.md`, group: id, pageKey, status: "done", kind: "build", notes,
    rows: rs.map(([l, reason]) => ({ label: l, outcomeKind: "built", outcome: `built — ${reason}`, outcomeReason: reason, na: null })) });
  const rep = renderFinalReport({ result: RUN, verifyRes: v, dir, built, set: { planVersion: RUN.planVersion, tasks: [
    task("t-child", "child:DemoLine", [[label("entity-rules"), "two entity rules per D13"]],
      "- Object-wide (row 1): DemoLine.ProductType shows as a dropdown on every page (column setting) — D33\n"
        + "- Object-wide (row 1): DemoLine.Account made read-only on the object, as on the Classic page\n"),
    task("t-wiring", "main", [[label("related-page"), "add-on written, empty before"], [label("mixed-navigation"), "user keeps the Classic card, D33"]]),
  ] } });
  const section = rep.markdown.slice(rep.markdown.indexOf("## Object-wide changes"));
  const body = section.slice(0, section.indexOf("\n## ", 3) > 0 ? section.indexOf("\n## ", 3) : undefined);
  check("object-wide: the result has an Object-wide changes section listing every change made beyond the page, each with what approved it",
    () => /^## Object-wide changes \(8\)$/m.test(body)
      && /Entity business rules on `DemoLine`: Order, Product .*\| \*\*D13\*\* — Lookup filters become entity rules/.test(body)
      && /RelatedPage add-on for `DemoLine` .*\| the approved plan \|/.test(body)
      && /Entity rule `BusinessRule_b3` on `DemoLine` — NOT in the plan .*\| ⚠ no decision approves it \|/.test(body)
      && /DemoLine\.ProductType shows as a dropdown .*\| \*\*D33\*\* — Product type lookups/.test(body)
      && /DemoLine\.Account made read-only on the object.*\| ⚠ no answer of the user's cited \|/.test(body),
    () => body);
  check("object-wide: a decision merely cited in the row's text does not answer the mixed-navigation question — citing D33 leaves it open",
    () => /Edit card of `DemoLine` stays Classic .*\| ⚠ no recorded answer \|/.test(body), () => body);
  check("object-wide: an unanswered mixed-navigation question, unapproved rules and a builder's line without the user's answer leave the run NOT COMPLETE and say why",
    () => rep.complete === false && rep.reasons.some((r) => /^5 object-wide changes without a recorded decision — see Object-wide changes$/.test(r)),
    () => rep.reasons);

  fs.writeFileSync(path.join(base, "decisions.md"), approving);
  const repOk = renderFinalReport({ result: RUN, verifyRes: va, dir, built, set: { planVersion: RUN.planVersion, tasks: [
    task("t-child", "child:DemoLine", [[label("entity-rules"), "two entity rules per D13"]],
      "- Object-wide (row 1): DemoLine.ProductType shows as a dropdown on every page (column setting) — D33\n"),
    task("t-wiring", "main", [[label("related-page"), "add-on written, empty before"], [label("mixed-navigation"), "user keeps the Classic card, D49"]]),
  ] } });
  check("object-wide: with every change approved by the user's own answer the section stays, and adds no reason to the verdict",
    () => /## Object-wide changes \(7\)/.test(repOk.markdown) && /stays Classic .*\| \*\*D49\*\* — DemoLine keeps its Classic edit card \|/.test(repOk.markdown)
      && !repOk.reasons.some((r) => /object-wide/.test(r)),
    () => repOk.reasons);
  const repOrch = renderFinalReport({ result: RUN, verifyRes: va, dir, built, set: { planVersion: RUN.planVersion, tasks: [
    task("t-child", "child:DemoLine", [[label("entity-rules"), "two entity rules per D13"]],
      "- Object-wide (row 1): DemoLine.Account made read-only on the object — D50\n"),
  ] } });
  check("object-wide: a builder's line citing a decision the orchestrator made alone is not approved",
    () => /DemoLine\.Account made read-only on the object — D50 .*\| ⚠ no answer of the user's cited \|/.test(repOrch.markdown),
    () => repOrch.markdown.split("\n").filter((l) => /Account made read-only/.test(l)));
  fs.rmSync(base, { recursive: true, force: true });
}

runPartialVerdictChecks({ check, tmp, RUN });

console.log(`\n=================\nTASK-SLICING GOLDEN: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
