// Offline checks for the build loop's BOOKKEEPING: the ledger moves a confirmed run reaches only through the engine
// — `--decide`, `--tasks`, `--verify`, a plan change — close it and never re-open it. Each block below is one such
// move, on a small inline fixture (no stand-sourced page body is copied into the repo). Zero dependencies (node
// built-ins only).
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { runMigration, checklistOpts } from "../../skills/classic-to-freedom-migration/engine/migrate.mjs";
import { buildTaskSet, syncTaskDir, startTask, readTaskDir, renderProgress, renderResume, buildRepairTasks, REPAIR_ROUND_CAP,
  readMergedTaskDir, dispatchAudit, TASK_INDEX_FILE }
  from "../../skills/classic-to-freedom-migration/engine/tasks.mjs";
import { renderFinalReport, readDecisions } from "../../skills/classic-to-freedom-migration/engine/report.mjs";
import { assembleBuilt } from "../../skills/classic-to-freedom-migration/engine/assemble.mjs";
import { READS_DIR, READS_INDEX_FILE } from "../../skills/classic-to-freedom-migration/engine/reads.mjs";
import { approvePlan, recordBrowserAnswer, checker, setOutcome } from "./_testkit.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const MIGRATE = path.join(DIR, "..", "..", "skills", "classic-to-freedom-migration", "engine", "migrate.mjs");

const { check, counts } = checker();

/* ---- the fixture: a main page with a detail whose child page has a grandchild, and a list page ---------------- */
const SEED_METHODS = ["init", "getActions", "onSaved", "setColumns", "loadValues", "onRender", "onEntry", "onExit"]
  .map((m, i) => `${m}:function(){return ${i + 1};}`).join(",");
const SEED = [{ pkg: "BaseModulePageV2", body: `define("BaseModulePageV2",[],function(){return{diff:[{operation:"insert",name:"ProfileContainer",values:{itemType:15}},{operation:"insert",name:"Tabs",values:{itemType:15}}],methods:{${SEED_METHODS}}};});` }];
const leafBundle = (entity, page) => ({ entity, seed: SEED,
  schemas: [{ pkg: "P", body: `define("${page}",[],function(){return{entitySchemaName:"${entity}",diff:[{operation:"insert",name:"${entity}F",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"${entity}F"}}]};});` }] });
// `boundaryDetail` adds a detail whose list keeps opening its Classic card: the plan closes its rows as a
// cross-section boundary (`na`). `handlers` sets the page's handler count; 12 is enough for the default budget to
// cut a task per page instead of one task for the whole run.
const mainBody = ({ extraField, extraHandler, boundaryDetail, handlers } = {}) => {
  const items = ['{operation:"insert",name:"R1",parentName:"T",values:{itemType:2}}',
    '{operation:"insert",name:"MainF",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"MainF"}}',
    '{operation:"insert",name:"MainG",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"MainG"}}'];
  const details = ['R1:{schemaName:"R1D",entitySchemaName:"C1",filter:{detailColumn:"m",masterColumn:"Id"}}'];
  if (boundaryDetail) {
    items.splice(1, 0, '{operation:"insert",name:"R2",parentName:"T",values:{itemType:2}}');
    details.push('R2:{schemaName:"R2D",entitySchemaName:"C2",filter:{detailColumn:"m",masterColumn:"Id"}}');
  }
  if (extraField) items.push('{operation:"insert",name:"MainH",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"MainH"}}');
  const methods = ",methods:{" + Array.from({ length: handlers ?? (extraHandler ? 5 : 4) }, (_, i) => `onAct${i}:function(){return this.get("x");}`).join(",") + "}";
  return `define("MPage",[],function(){return{entitySchemaName:"M",details:{${details.join(",")}},diff:[{operation:"insert",name:"T",parentName:"Tabs",values:{itemType:15,isTab:true}},${items.join(",")}]${methods}};});`;
};
const RESOLVED = { resolved: true, present: false };
const manifestOf = (edit = {}) => ({
  entity: "M", seed: SEED,
  schemas: [{ pkg: "P", body: mainBody(edit) }],
  detailSchemas: { R1D: { entity: "C1", columns: ["Number"], editPage: "C1Page" },
    ...(edit.boundaryDetail ? { R2D: { entity: "C2", columns: ["Number"], editPage: "C2Page", opensClassicPage: "C2Page" } } : {}) },
  childPageSchemas: { C1Page: leafBundle("C1", "C1Page") },
  addRecordMiniPage: false,
  section: { schemas: [], listColumns: { success: true, sectionSchema: "MSection", entity: "M", source: "schema-default", columns: [{ name: "Name" }] } },
  planMeta: { scope: "single-section", environment: "test", package: "P → UsrM", approach: "Parallel rebuild",
    whatItDoes: "M register.", sectionSchema: "MSection", listTemplate: "ListPageV3", formTemplate: "FormPageTemplate" },
  signals: { dcm: RESOLVED, processes: RESOLVED, printables: RESOLVED, deduplication: RESOLVED },
});
const MANIFEST = manifestOf();
const RUN = runMigration(MANIFEST);
const DECS = new Map([["D5", "build the typed forms"], ["D6", "drop the typed forms"]]);
const OPTS = { ...checklistOpts(MANIFEST), decisions: DECS };   // the default budget, as the CLI cuts it

/* ---- folder helpers ------------------------------------------------------------------------------------------ */
const AT = (min) => new Date(Date.UTC(2026, 0, 1, 12, min)).toISOString();
const tmp = (label) => fs.mkdtempSync(path.join(os.tmpdir(), `c2f_books_${label}_`));
const taskFilePath = (dir, id) => path.join(dir, fs.readdirSync(dir).find((x) => x.endsWith(".md")
  && x !== TASK_INDEX_FILE && new RegExp(String.raw`^id: ${id}\s*$`, "m").test(fs.readFileSync(path.join(dir, x), "utf8"))));
const closeCells = (dir, id) => {
  const f = taskFilePath(dir, id);
  let text = fs.readFileSync(f, "utf8");
  const n = (text.match(/^\|\s*\d+\s*\|/gm) || []).length;
  for (let i = 1; i <= n; i++) text = setOutcome(text, i, "built");
  fs.writeFileSync(f, text);
};
const editFrontMatter = (dir, id, key, value) => {
  const f = taskFilePath(dir, id);
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(new RegExp(`^${key}:.*$`, "m"), `${key}: ${value}`));
};
// Dispatch, sign and close one task the way the orchestrator does.
function runTask(dir, id, min, run = RUN, opts = OPTS) {
  const token = `tok-${id}`;
  startTask(dir, id, run, { ...opts, dispatchToken: token }, null, AT(min));
  closeCells(dir, id);
  editFrontMatter(dir, id, "agentNonce", token);
  syncTaskDir(dir, run, { ...opts, now: AT(min + 1) });
}
// A migration folder with an approved plan, every task of which was dispatched and closed `built`.
// What a CLI run printed, both streams.
const outOf = (r) => (r.stdout || "") + (r.stderr || "");
// `--plan --out <base>/plan.md` over `manifest`: the run and the plan file it wrote.
function planCli(base, manifest) {
  const f = path.join(base, "m.json");
  const plan = path.join(base, "plan.md");
  fs.writeFileSync(f, JSON.stringify(manifest));
  const r = spawnSync(process.execPath, [MIGRATE, f, "--plan", "--out", plan], { encoding: "utf8" });
  return { ...r, plan, text: outOf(r) + (fs.existsSync(plan) ? fs.readFileSync(plan, "utf8") : "") };
}
// A migration folder whose plan the user approved: decisions.md, the approval, the browser answer and the manifest
// the CLI reads. Nothing is cut yet.
function planFolder(label, { manifest, run, decisionsMd }) {
  const base = tmp(label);
  const dir = path.join(base, "build-tasks");
  fs.writeFileSync(path.join(base, "decisions.md"), decisionsMd);
  approvePlan(dir, run.planVersion);
  recordBrowserAnswer(dir);
  const manifestFile = path.join(base, "m.json");
  fs.writeFileSync(manifestFile, JSON.stringify(manifest));
  const cli = (...args) => spawnSync(process.execPath, [MIGRATE, manifestFile, ...args], { encoding: "utf8" });
  return { base, dir, cli };
}
function closedFolder(label) {
  const f = planFolder(label, { manifest: MANIFEST, run: RUN,
    decisionsMd: "## D5 — build the typed forms\n\n## D6 — drop the typed forms\n" });
  syncTaskDir(f.dir, RUN, OPTS);
  for (const t of [...buildTaskSet(RUN, OPTS).tasks].sort((a, b) => a.order - b.order)) runTask(f.dir, t.id, t.order * 2);
  return f;
}
const rowsOf = (dir, id) => readTaskDir(dir).find((x) => x.id === id).rows;
const NEEDS = "not-built — needs-decision";
// `closedFolder` with rows 1 and 2 of one settled task recorded as waiting on a decision.
function twoQuestions(label) {
  const f = closedFolder(label);
  const t = readTaskDir(f.dir).find((x) => x.rows.length >= 3 && x.origin === "engine" && x.kind !== "repair" && !x.rows.some((r) => r.na));
  const fp = taskFilePath(f.dir, t.id);
  fs.writeFileSync(fp, setOutcome(setOutcome(fs.readFileSync(fp, "utf8"), 1, NEEDS), 2, NEEDS));
  syncTaskDir(f.dir, RUN, { ...OPTS, now: AT(900) });
  return { ...f, t, fp };
}

// The ids the folder's index lists in its queue, in queue order.
const indexIds = (dir) => [...fs.readFileSync(path.join(dir, TASK_INDEX_FILE), "utf8").matchAll(/^\| \d+ \|.*\[(task-[^\]]+\.md)\]/gm)]
  .map((m) => m[1]).sort((a, b) => a.localeCompare(b));
// An orphan: a task file under an id the current plan does not produce (a copy of a settled task), closed `built`,
// with no dispatch record of its own.
function plantOrphan(dir, from) {
  const text = fs.readFileSync(taskFilePath(dir, from.id), "utf8").replace(/^id: .*$/m, "id: orphan0001");
  const file = "task-main-page-build-from-user-d-orphan0001.md";
  fs.writeFileSync(path.join(dir, file), text);
  return file;
}

console.log("\n===== E7, E8: `--tasks` and `--verify` read ONE task set =====");
{
  const { base, dir, cli } = closedFolder("e7");
  const settled = readTaskDir(dir).find((x) => x.origin === "engine" && x.kind !== "repair" && x.rows.length);
  const orphan = plantOrphan(dir, settled);
  const builtFile = path.join(base, "built.json");
  fs.writeFileSync(builtFile, JSON.stringify({ pages: { main: false } }));
  const first = cli("--verify", "--built", builtFile, "--tasks", dir);
  const repaired = readTaskDir(dir).filter((x) => x.kind === "repair");
  const tasks = cli("--tasks", dir);
  const afterTasks = indexIds(dir);
  const verify = cli("--verify", "--built", builtFile, "--tasks", dir);
  const afterVerify = indexIds(dir);
  check("an orphan task from an earlier cut does not trip `--verify`'s dispatch gate — it is not the plan's work, as `--tasks` already says",
    () => !/DISPATCH GATE|fails the dispatch gate/.test(first.stdout + first.stderr) && repaired.length > 0,
    () => ({ first: (first.stdout + first.stderr).split("\n").filter((l) => /⛔/.test(l)).slice(0, 4), repaired: repaired.length }));
  check("`--tasks` and `--verify` write the SAME queue — the repair round in it, the orphan out of it",
    () => tasks.status !== 1 && verify.status !== 1 && afterTasks.length > 0 && JSON.stringify(afterTasks) === JSON.stringify(afterVerify)
      && !afterTasks.includes(orphan) && repaired.every((r) => afterTasks.includes(r.file)),
    () => ({ onlyTasks: afterTasks.filter((f) => !afterVerify.includes(f)), onlyVerify: afterVerify.filter((f) => !afterTasks.includes(f)),
      orphanQueued: afterTasks.includes(orphan) }));
  check("the orphan stays on disk and the index names it outside the queue",
    () => fs.existsSync(path.join(dir, orphan)) && fs.readFileSync(path.join(dir, TASK_INDEX_FILE), "utf8").includes(`\`${orphan}\``));
  // A repair task's place in the queue, wherever it is printed: never its sort-key order.
  const next = cli("--tasks", dir, "--next");
  const surfaces = [fs.readFileSync(path.join(dir, TASK_INDEX_FILE), "utf8"), next.stdout || "",
    ...repaired.map((r) => fs.readFileSync(path.join(dir, r.file), "utf8"))];
  // The front matter's `order:` is the sort key, data and not a printed step, so it is left out.
  const printed = (x) => x.split("\n").filter((l) => !l.startsWith("order: ") && /9007199254740/.test(l));
  check("the index, `--next` and the repair task files print a repair task's step, never the sentinel order it sorts on",
    () => repaired.length > 0 && surfaces.every((x) => !printed(x).length) && /\[task-repair-/.test(surfaces[0]),
    () => surfaces.map((x) => printed(x).slice(0, 2)));
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // The control: a closure of a task the plan DOES derive, with no dispatch record, still fails the gate.
  const base = tmp("e7-control");
  const dir = path.join(base, "build-tasks");
  fs.writeFileSync(path.join(base, "decisions.md"), "## D5 — build the typed forms\n");
  approvePlan(dir, RUN.planVersion);
  recordBrowserAnswer(dir);
  syncTaskDir(dir, RUN, OPTS);
  const t = readTaskDir(dir).find((x) => x.origin === "engine" && x.kind !== "repair" && x.rows.length);
  closeCells(dir, t.id);
  const manifestFile = path.join(base, "m.json");
  fs.writeFileSync(manifestFile, JSON.stringify(MANIFEST));
  const builtFile = path.join(base, "built.json");
  fs.writeFileSync(builtFile, JSON.stringify({ pages: { main: false } }));
  const run = spawnSync(process.execPath, [MIGRATE, manifestFile, "--verify", "--built", builtFile, "--tasks", dir], { encoding: "utf8" });
  check("control: a plan task closed with no dispatch record still fails `--verify`'s dispatch gate, and no repair task is written",
    () => run.status === 2 && /DISPATCH GATE/.test(run.stderr || "") && !readTaskDir(dir).some((x) => x.kind === "repair"),
    () => ({ status: run.status, stderr: (run.stderr || "").slice(0, 400) }));
  // A folder whose frozen split cannot be read has no merged queue; the gate audits its raw files instead.
  fs.writeFileSync(path.join(dir, "split.json"), "{ not json");
  const routed = spawnSync(process.execPath, [MIGRATE, manifestFile, "--tasks", dir, "--route"], { encoding: "utf8" });
  check("control: with an unreadable frozen split, `--route` still refuses that undispatched closure at the dispatch gate",
    () => routed.status !== 0 && /dispatch gate/i.test((routed.stdout || "") + (routed.stderr || "")) && !readTaskDir(dir).some((x) => x.kind === "repair"),
    () => ({ status: routed.status, out: ((routed.stdout || "") + (routed.stderr || "")).slice(0, 500) }));
  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n===== E5: a plan change keeps what it did not touch, and the round cap is spent per row =====");
{
  const { base, dir } = closedFolder("e5-drift");
  const GROWN = manifestOf({ extraHandler: true });
  const grownRun = runMigration(GROWN);
  const grownOpts = { ...checklistOpts(GROWN), decisions: DECS };
  approvePlan(dir, grownRun.planVersion);
  const before = new Map(readTaskDir(dir).map((t) => [t.id, t.rows.map((r) => r.outcome)]));
  const set = syncTaskDir(dir, grownRun, grownOpts);
  const grown = set.tasks.find((t) => before.has(t.id) && t.rows.length > before.get(t.id).length);
  const keptMarks = grown && grown.rows.filter((r) => r.outcomeKind === "built").length === before.get(grown.id).length;
  check("adding a handler to the plan adds its row to the settled page task, keeps every recorded outcome there, and leaves the new row open",
    () => grown && keptMarks && grown.rows.some((r) => /onAct4/.test(r.label) && !r.outcome) && grown.status === "partial",
    () => (grown ? grown.rows.map((r) => `${r.label.slice(0, 40)} = ${r.outcome}`) : set.tasks.map((t) => `${t.id}:${t.rows.length}`)));
  check("that task is NOT flagged as drifted — the rows its cells were recorded on did not change",
    () => grown?.drifted === false && !/deliverables CHANGED/.test(fs.readFileSync(path.join(dir, TASK_INDEX_FILE), "utf8")),
    () => ({ drifted: grown?.drifted, recorded: grown?.recordedDigest, now: grown?.rowsDigest }));
  const RENAMED = { ...GROWN, schemas: [{ pkg: "P", body: mainBody({ extraHandler: true }).replaceAll('"MainG"', '"MainZ"') }] };
  const renamedRun = runMigration(RENAMED);
  approvePlan(dir, renamedRun.planVersion);
  const after = syncTaskDir(dir, renamedRun, { ...checklistOpts(RENAMED), decisions: DECS }).tasks.find((t) => t.id === grown?.id);
  check("a change that DOES touch a recorded row still raises the drift warning",
    () => after?.drifted === true, () => ({ drifted: after?.drifted, rows: after?.rows.map((r) => r.label.slice(0, 50)) }));
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // A settled task whose file lists one row twice, its recorded digest covering both copies; the plan derives the
  // row once.
  const { base, dir } = closedFolder("e5-dup");
  const t = buildTaskSet(RUN, OPTS).tasks.reduce((a, x) => (x.rows.length > a.rows.length ? x : a));
  const j = t.rows.findIndex((r) => r.vk !== "pagecode" && t.rows.filter((o) => o.label === r.label).length === 1);
  const fp = taskFilePath(dir, t.id);
  const lines = fs.readFileSync(fp, "utf8").split("\n");
  const at = lines.findIndex((l) => /^\|\s*1\s*\|/.test(l));
  const copy = lines[at + j].replace(/^\|\s*\d+\s*\|/, `| ${t.rows.length + 1} |`);
  const inputs = [...t.rows.filter((r) => r.vk !== "pagecode").map((r) => r.digestInput), t.rows[j].digestInput];
  const digest = createHash("sha256").update(inputs.join(" "), "utf8").digest("hex").slice(0, 8);
  lines.splice(at + t.rows.length, 0, copy);
  fs.writeFileSync(fp, lines.join("\n").replace(/^rowsDigest: .*$/m, `rowsDigest: ${digest}`));
  const after = syncTaskDir(dir, RUN, { ...OPTS, now: AT(990) }).tasks.find((x) => x.id === t.id);
  check("a settled task an older engine listed a row twice in reads as unchanged once the row is listed once — its cells stand, no drift",
    () => j >= 0 && after.rows.length === t.rows.length && after.drifted === false && after.status === "done"
      && fs.readFileSync(fp, "utf8").includes(`rowsDigest: ${t.rowsDigest}`),
    () => ({ rows: after.rows.length, drifted: after.drifted, status: after.status }));
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // Three attempted rounds over one row of a page; then the plan adds another row of the same kind
  // (`not-built:other`), which no round has covered.
  const open = (n, deliverable) => ({ n, deliverable, status: "❌ NOT BUILT", evidence: "recorded by the build agent", outcome: "not-built", owner: "builder" });
  const old = open(1, "User directive D1 — summaries as labels");
  const fresh = open(2, "[module-dep] WorkConstants — project constants module");
  const first = buildRepairTasks(RUN, { main: { openRows: [old] } }, OPTS, []).tasks[0];
  const prior = Array.from({ length: REPAIR_ROUND_CAP }, (_, i) => ({ file: `task-repair-round${i + 1}-main-x.md`, notes: "", malformed: null,
    meta: { id: `r${i + 1}`, status: "done", origin: "engine", pageKey: "main", kind: "repair", cause: first.cause,
      repairRound: String(i + 1), covers: first.covers.join(" ") } }));
  const { tasks, parked } = buildRepairTasks(RUN, { main: { openRows: [old, fresh] } }, OPTS, prior);
  check("rows no round has covered get a round of their own; only the rows three rounds already covered are parked",
    () => tasks.length === 1 && tasks[0].rows.length === 1 && /WorkConstants/.test(tasks[0].rows[0].label)
      && tasks[0].repairRound === REPAIR_ROUND_CAP + 1 && parked.length === 1 && parked[0].rows === 1,
    () => ({ tasks: tasks.map((t) => `r${t.repairRound}:${t.rows.map((r) => r.label).join(",")}`), parked }));
  const legacy = prior.map((e) => ({ ...e, meta: { ...e.meta, covers: undefined } }));
  const again = buildRepairTasks(RUN, { main: { openRows: [old, fresh] } }, OPTS, legacy);
  check("a round file with no `covers` record counts against every row of its kind",
    () => again.tasks.length === 0 && again.parked[0]?.rows === 2, () => again);
}

console.log("\n===== E2: `--decide` applies every `--row` =====");
{
  const { base, dir, t, cli } = twoQuestions("e2-wontdo");
  const r = cli("--tasks", dir, "--decide", "D6", "--wont-do", "--row", `${t.id}:1`, "--row", `${t.id}:2`);
  const rows = rowsOf(dir, t.id);
  check("`--decide D6 --wont-do` with two `--row` flags closes BOTH rows and counts both",
    () => r.status === 0 && rows[0].outcomeKind === "wont-do" && rows[1].outcomeKind === "wont-do" && /wont-do 2 row\(s\)/.test(r.stdout || ""),
    () => ({ status: r.status, out: r.stdout, err: r.stderr, rows: rows.slice(0, 3).map((x) => x.outcome) }));
  fs.rmSync(base, { recursive: true, force: true });
}
{
  const { base, dir, t, cli } = twoQuestions("e2-build");
  const r = cli("--tasks", dir, "--decide", "D5", "--build", "--row", `${t.id}:1`, "--row", `${t.id}:2`);
  const rows = rowsOf(dir, t.id);
  check("`--decide D5 --build` with two `--row` flags re-opens BOTH rows",
    () => r.status === 0 && /reopened 2 row\(s\)/.test(r.stdout || "") && rows[0].outcome === "" && rows[1].outcome === "",
    () => ({ status: r.status, out: r.stdout, err: r.stderr, rows: rows.slice(0, 3).map((x) => x.outcome) }));
  fs.rmSync(base, { recursive: true, force: true });
}
{
  const { base, dir, t, fp, cli } = twoQuestions("e2-bad-second");
  const before = fs.readFileSync(fp, "utf8");
  const r = cli("--tasks", dir, "--decide", "D6", "--wont-do", "--row", `${t.id}:1`, "--row", `${t.id}:99`);
  check("a `--row` out of range among several refuses the whole call and writes nothing",
    () => r.status === 1 && /row 99 out of range/.test(r.stderr || "") && fs.readFileSync(fp, "utf8") === before,
    () => ({ status: r.status, err: r.stderr }));
  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n===== E3: `--decide --build` re-opens only the decided rows =====");
{
  const { base, dir, t, cli } = twoQuestions("e3");
  const first = cli("--tasks", dir, "--decide", "D5", "--build", "--row", `${t.id}:1`);
  const second = cli("--tasks", dir, "--decide", "D6", "--wont-do", "--row", `${t.id}:2`);
  const rows = rowsOf(dir, t.id);
  check("after `--decide --build` on row 1, the task's other needs-decision row is still answered by `--decide --wont-do`",
    () => first.status === 0 && second.status === 0 && rows[0].outcome === "" && rows[1].outcomeKind === "wont-do",
    () => ({ first: first.stdout + first.stderr, second: second.stdout + second.stderr, rows: rows.map((x) => x.outcome) }));
  check("the rows nobody decided keep their recorded `built` outcome",
    () => rows.slice(2).every((x) => x.outcomeKind === "built"), () => rows.map((x) => x.outcome));
  fs.rmSync(base, { recursive: true, force: true });
}
{
  const { base, dir, t, cli } = twoQuestions("e3-build-build");
  const first = cli("--tasks", dir, "--decide", "D5", "--build", "--row", `${t.id}:1`);
  const second = cli("--tasks", dir, "--decide", "D5", "--build", "--row", `${t.id}:2`);
  const rows = rowsOf(dir, t.id);
  check("two build-it answers given one after the other both land, and the task is offered as `todo`",
    () => first.status === 0 && second.status === 0 && rows[0].outcome === "" && rows[1].outcome === ""
      && readTaskDir(dir).find((x) => x.id === t.id).status === "todo",
    () => ({ first: first.stdout + first.stderr, second: second.stdout + second.stderr, rows: rows.map((x) => x.outcome) }));
  fs.rmSync(base, { recursive: true, force: true });
}

{
  // Where that state ends: a builder dispatched onto the task owns its rows, and `--decide` writes none of them.
  const { base, dir, t, fp, cli } = twoQuestions("e3-dispatched");
  cli("--tasks", dir, "--decide", "D5", "--build", "--row", `${t.id}:1`);
  startTask(dir, t.id, RUN, { ...OPTS, dispatchToken: "tok-builder" }, null, AT(920));
  const before = fs.readFileSync(fp, "utf8");
  const refused = cli("--tasks", dir, "--decide", "D6", "--wont-do", "--row", `${t.id}:2`);
  check("once a builder is dispatched onto the re-opened task, `--decide` on its other rows is refused and the file is unchanged",
    () => refused.status === 1 && fs.readFileSync(fp, "utf8") === before, () => refused.stdout + refused.stderr);
  fs.rmSync(base, { recursive: true, force: true });
}
{
  // `--revoke` of the build-it answer puts row 1's question back; the task's questions are answerable again.
  const { base, dir, t, cli } = twoQuestions("e3-revoked");
  cli("--tasks", dir, "--decide", "D5", "--build", "--row", `${t.id}:1`);
  const revoked = cli("--tasks", dir, "--revoke", "D5");
  const answered = cli("--tasks", dir, "--decide", "D6", "--wont-do", "--row", `${t.id}:1`, "--row", `${t.id}:2`);
  const rows = rowsOf(dir, t.id);
  check("after `--revoke` of the build-it answer, both questions are answerable again and one `--decide` closes them",
    () => revoked.status === 0 && answered.status === 0 && rows[0].outcomeKind === "wont-do" && rows[1].outcomeKind === "wont-do",
    () => ({ revoked: revoked.stdout + revoked.stderr, answered: answered.stdout + answered.stderr, rows: rows.slice(0, 3).map((x) => x.outcome) }));
  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n===== E4: regenerating the plan keeps its Adjustments =====");
{
  const base = tmp("e4");
  const plan = path.join(base, "plan.md");
  const write = (manifest) => planCli(base, manifest);
  // The fixture plan carries ⛔ banners (exit 2, still WRITTEN): what is under test is the file, not the verdict.
  const first = write(MANIFEST);
  const fresh = fs.readFileSync(plan, "utf8");
  const TECH = "### Technical details";
  check("a plan with no Adjustments ends with its `### Technical details` section, and nothing before it holds the conventions",
    () => fresh.includes(TECH) && !fresh.slice(fresh.indexOf(TECH) + TECH.length).includes("\n### ")
      && fresh.indexOf("#### Project conventions") > fresh.indexOf(TECH),
    () => fresh.slice(-300));
  const ADJ = "## Adjustments\n\n### Decisions taken with the plan\n\n1. **Keep the Notes tab** — the user asked for it.";
  fs.appendFileSync(plan, "\n" + ADJ + "\n");
  const again = write(manifestOf({ extraField: true }));
  const text = fs.readFileSync(plan, "utf8");
  check("`--plan --out` over a plan the agent appended Adjustments to writes the new plan AND keeps that section verbatim, right before `### Technical details`",
    () => fs.existsSync(plan) && first.status !== 1 && again.status !== 1 && text.includes("MainH")
      && text.includes(`${ADJ}\n\n${TECH}\n`) && text.split("## Adjustments").length === 2 && text.split(TECH).length === 2,
    () => ({ status: [first.status, again.status], out: again.stdout.slice(0, 300), mainH: text.includes("MainH"), tail: text.slice(-400) }));
  write(manifestOf({ extraField: true }));
  check("a second regeneration still carries ONE copy of it", () => fs.readFileSync(plan, "utf8") === text);
  // An agent that wrote its Adjustments where the plan now keeps them, before Technical details, keeps them there.
  const edited = text.replace(ADJ, `${ADJ}\n2. **Drop the Fax field** — not used.`);
  fs.writeFileSync(plan, edited);
  write(manifestOf({ extraField: true }));
  check("Adjustments the agent wrote right before `### Technical details` stay there, verbatim, after a regeneration",
    () => fs.readFileSync(plan, "utf8") === edited, () => fs.readFileSync(plan, "utf8").slice(-500));
  check("the plan's Adjustment titles are read from the Adjustments section only, never from the Technical details after it",
    () => { const t = readDecisions(base); return t.get("Adjustment 1") === "Keep the Notes tab" && t.get("Adjustment 2") === "Drop the Fax field" && t.size === 2; },
    () => [...readDecisions(base)]);
  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n===== E11: an Outcome written after a stray empty column =====");
{
  const { base, dir } = closedFolder("e11");
  const t = readTaskDir(dir).find((x) => x.rows.length >= 2 && x.origin === "engine" && x.kind !== "repair" && !x.rows.some((r) => r.na));
  const fp = taskFilePath(dir, t.id);
  // Row 1 with one empty cell before its mark.
  const stray = setOutcome(fs.readFileSync(fp, "utf8"), 1, "").replace(/^(\|\s*1\s*\|.*\|) {2}\|$/m, "$1 || not-built — blocked |");
  fs.writeFileSync(fp, stray);
  const rows = rowsOf(dir, t.id);
  check("a mark written one cell late (`|| not-built — blocked`) is read as that mark, not as no outcome",
    () => /\|\| not-built — blocked \|$/m.test(stray) && rows[0].outcomeKind === "not-built" && rows[0].outcomeCause === "blocked",
    () => ({ row: stray.split("\n").find((l) => /^\|\s*1\s*\|/.test(l)), parsed: rows[0] }));
  check("the rows around it keep their own marks", () => rows.slice(1).every((r) => r.outcomeKind === "built"), () => rows.map((r) => r.outcome));
  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n===== the final report over a decision record that cannot be read =====");
// Planning and task writes stop on an unreadable record; the final report keeps the run's result, names the file,
// keeps what the other record holds, fails the verification and writes no repair round from incomplete evidence.
for (const file of ["decisions.md", "plan.md"]) {
  const { base, dir, cli } = closedFolder(`unread-${file.replace(".", "-")}`);
  const builtFile = path.join(base, "built.json");
  fs.writeFileSync(builtFile, JSON.stringify({ pages: { main: false } }));
  const target = path.join(base, file);
  const other = file === "decisions.md" ? "plan.md" : "decisions.md";
  fs.rmSync(target, { force: true });
  fs.mkdirSync(target);
  const repairs = () => readTaskDir(dir).filter((t) => t.kind === "repair").length;
  const before = repairs();
  const run = cli("--verify", "--built", builtFile, "--tasks", dir);
  const stdout = run.stdout || "";
  const warnings = stdout.split("\n").filter((l) => l.startsWith("> ⚠ cannot read"));
  check(`\`--verify --tasks\` over an unreadable ${file}: the migration result is printed, its one ⚠ line names ${file} and not ${other}, the run exits 2 naming the file on stderr, and no repair round is written`,
    () => run.status === 2 && /^# Migration result/m.test(stdout) && warnings.length === 1 && warnings[0].includes(target)
      && !warnings[0].includes(other) && (run.stderr || "").includes(`COULD NOT READ 1 decision record`)
      && (run.stderr || "").includes(target) && /NO REPAIR TASKS WRITTEN/.test(outOf(run)) && repairs() === before
      && !(run.stderr || "").includes("    at "),
    () => ({ status: run.status, warnings, stderr: (run.stderr || "").slice(0, 800), repairs: repairs(), before }));
  if (file === "plan.md") {
    check("`--verify --tasks` over an unreadable plan.md keeps the readable decisions.md: its D<N> titles still resolve in the report",
      () => !/D5.*reads as not found|every D<N> decision/.test(stdout), () => warnings);
    const relative = spawnSync(process.execPath, [MIGRATE, path.join(base, "m.json"), "--verify", "--built", builtFile, "--tasks", "build-tasks"],
      { cwd: base, encoding: "utf8" });
    check("`--verify --tasks build-tasks` (a relative folder) over an unreadable plan.md reports it once, not once per spelling of its path",
      () => relative.status === 2 && (relative.stderr || "").includes("COULD NOT READ 1 decision record"),
      () => ({ status: relative.status, stderr: (relative.stderr || "").slice(0, 800) }));
  }
  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n===== E12, E13a: the report title and the progress counters =====");
{
  const base = tmp("e12");
  const dir = path.join(base, "build-tasks");
  fs.mkdirSync(dir, { recursive: true });
  const asProcessPage = { ...RUN, entity: "OrderLine", processPage: { pageName: "ReviewOrderPage" } };
  const title = (result) => renderFinalReport({ result, verifyRes: null, set: { tasks: [], planVersion: RUN.planVersion }, dir }).markdown.split("\n")[0];
  check("a process page's report is titled by the page, as its plan is — not by the entity its first detail lists",
    () => title(asProcessPage) === "# Migration result — ReviewOrderPage (process page)", () => title(asProcessPage));
  check("a section's report is still titled by its entity", () => title(RUN) === "# Migration result — M", () => title(RUN));
  const decisionsPath = path.join(base, "decisions.md");
  fs.mkdirSync(decisionsPath);
  const unreadable = renderFinalReport({ result: RUN, verifyRes: null, set: { tasks: [], planVersion: RUN.planVersion }, dir }).markdown;
  check("a decisions.md that exists but cannot be read does not stop the report: a ⚠ line names it",
    () => unreadable.split("\n").some((l) => l.startsWith("> ⚠ cannot read") && l.includes("decisions.md")), () => unreadable.slice(0, 600));
  fs.rmSync(decisionsPath, { recursive: true, force: true });
  fs.writeFileSync(decisionsPath, "## D1 — Field order\n- Kind: answer\n");
  const planPath = path.join(base, "plan.md");
  fs.mkdirSync(planPath);
  const planUnread = renderFinalReport({ result: RUN, verifyRes: null, set: { tasks: [], planVersion: RUN.planVersion }, dir }).markdown;
  const warnings = planUnread.split("\n").filter((l) => l.startsWith("> ⚠ cannot read"));
  check("a plan.md that cannot be read beside a readable decisions.md: the one ⚠ line names plan.md and its Adjustments, not decisions.md",
    () => warnings.length === 1 && warnings[0].includes("plan.md") && warnings[0].includes("Adjustment") && !warnings[0].includes("decisions.md"),
    () => warnings);
  fs.rmSync(planPath, { recursive: true, force: true });
  fs.rmSync(decisionsPath);
  // With otherwise passing evidence the verdict is COMPLETE; an unreadable record turns it, naming the file.
  const passing = { markdown: "", missing: 0, unverified: 0, complete: true, pages: {}, rows: [] };
  const verdictOf = () => renderFinalReport({ result: RUN, verifyRes: passing, set: { tasks: [], planVersion: RUN.planVersion }, dir });
  const control = verdictOf();
  check("control: with no decision record and passing evidence the final report is COMPLETE",
    () => control.complete === true, () => ({ complete: control.complete, reasons: control.reasons }));
  for (const file of ["decisions.md", "plan.md"]) {
    const target = path.join(base, file);
    fs.mkdirSync(target);
    const blocked = verdictOf();
    check(`an unreadable ${file} with otherwise passing evidence: the report is NOT complete, a blocking reason names the file, and the verdict is not the COMPLETE one`,
      () => blocked.complete === false && blocked.reasons.some((r) => r.includes(target))
        && blocked.verdictColour !== control.verdictColour,
      () => ({ complete: blocked.complete, reasons: blocked.reasons, head: blocked.markdown.slice(0, 400) }));
    fs.rmSync(target, { recursive: true, force: true });
  }
  const repair = { id: "r1", order: Number.MAX_SAFE_INTEGER - 1, step: 3, status: "in-progress", group: "Repair round 1 — other",
    pageKey: "main", weight: 1, rows: [] };
  const built = (id, order) => ({ id, order, step: order, status: "done", group: "Page build", pageKey: "main", weight: 1, rows: [] });
  const progress = renderProgress({ tasks: [built("a", 1), built("b", 2), repair] }, dir, AT(0));
  check("a running repair task's counter is its position in the run, never the sentinel order repair tasks sort on",
    () => /^\[3\/3\] RUNNING {2}Repair round 1/m.test(progress) && !/9007199254740/.test(progress), () => progress);
  const resume = renderResume({ next: repair, verdict: "startable", migrationDir: base, environment: "test",
    manifestPath: path.join(base, "m.json"), nextCommand: "x", route: "agent", browser: "page-smoke", tasksDir: dir,
    now: AT(0), planVersion: RUN.planVersion, approvalLine: "approved", progress });
  check("the hand-off names a repair task's step by its position, not by its sentinel order",
    () => /\(step 3 · main · Repair round 1/.test(resume.text || resume) && !/9007199254740/.test(resume.text || resume),
    () => (resume.text || resume).split("\n").filter((l) => /step/.test(l)));
  fs.rmSync(base, { recursive: true, force: true });
}

/* ---- the shape of the final retest: a planning decision drops a whole page, whose tasks also hold boundary rows -- */
const D12_TITLE = "The record page is not rebuilt by this migration";
const D12_DECS = new Map([["D12", D12_TITLE]]);
const BOUNDARY_MANIFEST = manifestOf({ boundaryDetail: true, handlers: 12 });
const BOUNDARY_RUN = runMigration(BOUNDARY_MANIFEST);
// Every main-page deliverable of its Scaffolding and Page build tasks that is not a plan boundary, closed `wont-do`
// under D12 — so each of those two tasks holds D12 rows AND a boundary row, as the retest's did.
function d12Status() {
  const keys = buildTaskSet(BOUNDARY_RUN, checklistOpts(BOUNDARY_MANIFEST)).tasks
    .filter((t) => t.pageKey === "main" && /^(Scaffolding|Page build)/.test(t.group))
    .flatMap((t) => t.rows.filter((r) => !r.na && r.deliverableId).map((r) => `main#${r.deliverableId}`));
  return Object.fromEntries(keys.map((k) => [k, { status: "wont-do", decision: "D12" }]));
}
const D12_MANIFEST = { ...BOUNDARY_MANIFEST, deliverableStatus: d12Status() };
const D12_RUN = runMigration(D12_MANIFEST, { decisions: D12_DECS });
const D12_OPTS = { ...checklistOpts(D12_MANIFEST), decisions: D12_DECS };
// A migration folder over that plan, approved and cut through the CLI; nothing dispatched yet.
function d12Folder(label) {
  const f = planFolder(label, { manifest: D12_MANIFEST, run: D12_RUN, decisionsMd: `## D12 — ${D12_TITLE}\n` });
  return { ...f, cut: f.cli("--tasks", f.dir) };
}
const closedByD12 = (tasks) => tasks.filter((t) => t.pageKey === "main" && (t.rows || []).some((r) => r.outcomeKind === "wont-do"));

console.log("\n===== E19, E18: a task the engine closed by a planning decision needs no dispatch, and its boundary rows are not owed =====");
{
  const { base, dir, cli, cut } = d12Folder("e19");
  const cutOut = outOf(cut);
  const closed = closedByD12(readTaskDir(dir));
  check("fixture (anti-vacuity): the cut closed two main-page tasks under D12, and each also holds a plan-boundary row",
    () => cut.status === 0 && closed.length === 2 && closed.every((t) => t.status === "done"
      && t.rows.some((r) => r.outcomeKind === "not-applicable") && t.rows.some((r) => r.outcomeKind === "wont-do")),
    () => ({ status: cut.status, out: cutOut.slice(0, 600), closed: closed.map((t) => `${t.id}:${t.status}`) }));
  check("E18: the cut's progress lists no plan-boundary row of those tasks as unaccounted (NOT BUILT)",
    () => !/unaccounted|NOT BUILT/.test(cutOut), () => cutOut.split("\n").filter((l) => /unaccounted|NOT BUILT/.test(l)).slice(0, 4));
  // A decision recorded after the cut that nothing cites: `--plan` names it until the first dispatch, and only it.
  fs.appendFileSync(path.join(base, "decisions.md"), "\n## D13 — Nothing in this plan cites this decision\n");
  const preDispatch = planCli(base, D12_MANIFEST);
  check("E17: before the first dispatch, `--plan` names the decision nothing cites (D13) and not the one the cut's cells cite (D12)",
    () => preDispatch.status === 2 && preDispatch.text.includes("UNACCOUNTED DECISIONS — D13 —")
      && !preDispatch.text.includes("> - D12 —"),
    () => ({ status: preDispatch.status, lines: preDispatch.text.split("\n").filter((l) => /UNACCOUNTED|> - D1/.test(l)) }));
  // Every other task is dispatched and built the usual way, in the cut's own order.
  const settled = new Set(closed.map((t) => t.id));
  const open = [...buildTaskSet(D12_RUN, D12_OPTS).tasks].sort((a, b) => a.order - b.order).filter((t) => !settled.has(t.id));
  open.forEach((t, i) => runTask(dir, t.id, 10 + i * 2, D12_RUN, D12_OPTS));
  const raw = dispatchAudit(readTaskDir(dir), dir);
  check("E19: read straight off the files, the D12 tasks fail no dispatch audit — their boundary rows read as the plan's, not as an agent's",
    () => open.length > 0 && raw.failing.length === 0, () => ({ failing: raw.failing.map((t) => t.id), open: open.length }));
  {
    const one = closed[0];
    const f = taskFilePath(dir, one.id);
    const kept = fs.readFileSync(f, "utf8");
    const n = one.rows.findIndex((r) => r.outcomeKind === "wont-do") + 1;
    fs.writeFileSync(f, setOutcome(kept, n, "not-applicable — the agent's own call"));
    check("E19 (control): a `not-applicable` typed on a row the plan did not mark as its boundary still fails the raw audit",
      () => n > 0 && dispatchAudit(readTaskDir(dir), dir).failing.some((t) => t.id === one.id));
    fs.writeFileSync(f, kept);
    // The same file filed by the orchestrator: its `boundary:` line is not the plan's, so no row of it reads as one.
    const copy = path.join(dir, "task-main-orchestrator-copy-b0b0b0b0.md");
    fs.writeFileSync(copy, kept.replace(/^id: .*$/m, "id: b0b0b0b0").replace(/^origin: .*$/m, "origin: orchestrator"));
    const orch = readTaskDir(dir).find((t) => t.id === "b0b0b0b0");
    check("E19 (control): an orchestrator file carrying a `boundary:` line gets no plan-boundary row from it",
      () => /^boundary: \d/m.test(kept) && orch?.origin === "orchestrator" && orch.rows.every((r) => !r.na),
      () => ({ origin: orch?.origin, na: orch?.rows.filter((r) => r.na).length }));
    fs.rmSync(copy);
  }
  {
    const midBuild = planCli(base, D12_MANIFEST);
    check("E17: once a task is dispatched, `--plan` skips the decision coverage check — D13 is not named, and the plan is written",
      () => !/UNACCOUNTED DECISIONS/.test(midBuild.text) && fs.existsSync(midBuild.plan) && midBuild.status !== 1,
      () => ({ status: midBuild.status, lines: midBuild.text.split("\n").filter((l) => /UNACCOUNTED/.test(l)) }));
  }
  const set = readMergedTaskDir(dir, D12_RUN, D12_OPTS);
  const green = { markdown: "", missing: 0, unverified: 0, complete: true, pages: {}, rows: [] };
  const report = renderFinalReport({ result: D12_RUN, verifyRes: green, set, dir });
  check("E19 golden: with every plan item confirmed, a run whose record page D12 dropped ends COMPLETE",
    () => set.dispatch.failing.length === 0 && report.complete === true && report.reasons.length === 0,
    () => ({ failing: set.dispatch.failing.map((t) => t.id), complete: report.complete, reasons: report.reasons }));
  // A page found short on the stand opens a repair round over it; the D12 tasks do not stand in its way.
  const builtFile = path.join(base, "built.json");
  fs.writeFileSync(builtFile, JSON.stringify({ pages: { list: false } }));
  const verify = cli("--verify", "--built", builtFile, "--tasks", dir);
  const verifyOut = outOf(verify);
  check("E19 golden: `--verify` over a short list page writes a repair round and does not stop at the dispatch gate",
    () => !/DISPATCH GATE|dispatch gate/i.test(verifyOut) && readTaskDir(dir).some((t) => t.kind === "repair"),
    () => ({ status: verify.status, out: verifyOut.split("\n").filter((l) => /⛔/.test(l)).slice(0, 5) }));
  // With the frozen split unreadable there is no merged queue, and `--route` audits the raw files.
  fs.writeFileSync(path.join(dir, "split.json"), "{ not json");
  const routed = cli("--tasks", dir, "--route");
  check("E19: when only the raw files can be audited, `--route` refuses on the unreadable split, not at the dispatch gate",
    () => routed.status === 2 && /split\.json/.test(outOf(routed)) && !/dispatch gate/i.test(outOf(routed)),
    () => ({ status: routed.status, out: outOf(routed).slice(0, 500) }));
  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n===== E17: decision coverage is checked before approval; a dropped deliverable stays in the plan version =====");
{
  const plain = BOUNDARY_MANIFEST;
  check("E17: listing a recorded decision that closes nothing (`decisionsWithoutDeliverable`) leaves the plan version as it was",
    () => runMigration({ ...plain, decisionsWithoutDeliverable: ["D12"] }, { decisions: D12_DECS }).planVersion === BOUNDARY_RUN.planVersion);
  const versionWith = (deliverableStatus) => runMigration({ ...plain, deliverableStatus }, { decisions: D12_DECS }).planVersion;
  check("E17: a `wont-do` status recorded after the approval moves the version, even when it cites a recorded decision",
    () => D12_RUN.planVersion !== BOUNDARY_RUN.planVersion, () => [D12_RUN.planVersion, BOUNDARY_RUN.planVersion]);
  check("E17: a closure under a recorded decision that is not about that deliverable moves the version too — the deliverable and its D<N> are hashed as a pair",
    () => versionWith({ ...D12_MANIFEST.deliverableStatus, "child:C1#field:C1F": { status: "wont-do", decision: "D12" } }) !== D12_RUN.planVersion
      && versionWith({ "main#method:onAct0": { status: "wont-do", decision: "D12" } }) !== versionWith({ "main#method:onAct1": { status: "wont-do", decision: "D12" } }));
  check("E17: a `built-elsewhere` status recorded after the approval moves the version",
    () => versionWith({ "main#business-rule:MainF": { status: "built-elsewhere", decision: "D12" } }) !== BOUNDARY_RUN.planVersion);
  check("E17 (control): a `build` status adds work to the plan, so it moves the version",
    () => versionWith({ "main#method:onAct0": { status: "build" } }) !== BOUNDARY_RUN.planVersion);
  {
    // A plan approved under the previous scheme, which hashed `decisionsWithoutDeliverable` in: the cut accepts it.
    const md = `## D12 — ${D12_TITLE}\n\n## D13 — Kept as Classic, nothing to build\n`;
    const listed = { ...D12_MANIFEST, decisionsWithoutDeliverable: ["D13"] };
    const listedRun = runMigration(listed, { decisions: new Map([...D12_DECS, ["D13", "Kept as Classic, nothing to build"]]) });
    const legacy = listedRun.legacyPlanVersion;
    const f = planFolder("e17-legacy", { manifest: listed, run: { planVersion: legacy }, decisionsMd: md });
    const cut = f.cli("--tasks", f.dir);
    check("E17: a plan approved under the previous version scheme still cuts — an engine update asks for no re-approval",
      () => !!legacy && legacy !== listedRun.planVersion && cut.status === 0 && !/not approved|changed after it was approved/.test(outOf(cut)),
      () => ({ legacy, current: listedRun.planVersion, status: cut.status, out: outOf(cut).slice(0, 400) }));
    fs.appendFileSync(path.join(f.base, "worklog.md"), "\nRoute: agent\n");
    const handoff = f.cli("--tasks", f.dir, "--handoff");
    check("E17: `--handoff` reads the previous scheme's approval as the plan's approval",
      () => handoff.status === 0 && fs.readFileSync(path.join(f.base, "resume.md"), "utf8").includes(legacy),
      () => ({ status: handoff.status, out: outOf(handoff).slice(0, 700) }));
    const stamp = (planVersion) => {
      const dir = tmp("e17-reads");
      fs.mkdirSync(path.join(dir, READS_DIR));
      fs.writeFileSync(path.join(dir, READS_DIR, READS_INDEX_FILE), JSON.stringify({ version: 1, planVersion, reads: [] }));
      const stale = assembleBuilt(dir, { planVersion: listedRun.planVersion, legacyPlanVersion: legacy, reads: [] })
        .problems.some((x) => /was cut against plan/.test(x.why || ""));
      fs.rmSync(dir, { recursive: true, force: true });
      return stale;
    };
    check("E17: a read plan cut under the previous version scheme is current for `--verify --from`; one cut against another plan is stale",
      () => !stamp(legacy) && stamp("plan-000000000000"));
    fs.rmSync(f.base, { recursive: true, force: true });
  }
  const base = tmp("e17");
  fs.writeFileSync(path.join(base, "decisions.md"), `## D12 — ${D12_TITLE}\n`);
  const uncited = planCli(base, plain);
  check("E17: `--plan` names a decision nothing cites before the plan is approved, and the plan is not approvable",
    () => uncited.status === 2 && uncited.text.includes(`UNACCOUNTED DECISIONS — D12 — ${D12_TITLE}`)
      && uncited.text.includes(`> - D12 — ${D12_TITLE}`),
    () => ({ status: uncited.status, lines: uncited.text.split("\n").filter((l) => /D12|UNACCOUNTED/.test(l)).slice(0, 4) }));
  const cited = planCli(base, D12_MANIFEST);
  check("E17: once a status cites it, `--plan` raises nothing about it",
    () => !/UNACCOUNTED DECISIONS/.test(cited.text), () => cited.text.split("\n").filter((l) => /UNACCOUNTED/.test(l)));
  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n===== AC-6: a ledger through every bookkeeping move ends COMPLETE once every plan item is confirmed =====");
{
  // In this order: every task built and dispatched; an orphan task file; a plan change that adds a row to a settled
  // page task; two questions answered in ONE `--decide`; the added row recorded one cell late. Every plan item is
  // then confirmed on the stand — the machine table is green — and the ledger closes with it.
  const { base, dir, cli } = closedFolder("ac6");
  const settled = readTaskDir(dir).find((x) => x.origin === "engine" && x.kind !== "repair" && x.rows.length >= 3 && !x.rows.some((r) => r.na));
  plantOrphan(dir, settled);
  const GROWN = manifestOf({ extraHandler: true });
  const grownRun = runMigration(GROWN);
  const grownOpts = { ...checklistOpts(GROWN), decisions: DECS };
  approvePlan(dir, grownRun.planVersion);
  fs.writeFileSync(path.join(base, "m.json"), JSON.stringify(GROWN));
  const grownSet = syncTaskDir(dir, grownRun, grownOpts);
  const grown = grownSet.tasks.find((t) => t.rows.some((r) => /onAct4/.test(r.label)));
  // Two questions raised on another settled task, answered together.
  const asked = grownSet.tasks.find((x) => x.id !== grown.id && x.origin === "engine" && x.kind !== "repair" && x.rows.length >= 3 && !x.rows.some((r) => r.na));
  const askedPath = taskFilePath(dir, asked.id);
  fs.writeFileSync(askedPath, setOutcome(setOutcome(fs.readFileSync(askedPath, "utf8"), 1, NEEDS), 2, NEEDS));
  syncTaskDir(dir, grownRun, { ...grownOpts, now: AT(950) });
  const decided = cli("--tasks", dir, "--decide", "D6", "--wont-do", "--row", `${asked.id}:1`, "--row", `${asked.id}:2`);
  // The added row, built by a sub-agent dispatched for it, its mark one cell late.
  const token = "tok-again";
  startTask(dir, grown.id, grownRun, { ...grownOpts, dispatchToken: token }, null, AT(960));
  const gp = taskFilePath(dir, grown.id);
  const n = readTaskDir(dir).find((x) => x.id === grown.id).rows.findIndex((r) => /onAct4/.test(r.label)) + 1;
  fs.writeFileSync(gp, setOutcome(fs.readFileSync(gp, "utf8"), n, "").replace(new RegExp(String.raw`^(\|\s*${n}\s*\|.*\|) {2}\|$`, "m"), "$1 || built |"));
  editFrontMatter(dir, grown.id, "agentNonce", token);
  syncTaskDir(dir, grownRun, { ...grownOpts, now: AT(961) });
  const green = { markdown: "", missing: 0, unverified: 0, complete: true, pages: {}, rows: [] };
  const set = readMergedTaskDir(dir, grownRun, grownOpts);
  const report = renderFinalReport({ result: grownRun, verifyRes: green, set, dir });
  // `complete` is the ledger-and-machine verdict; the fixture opens no browser, so the report adds its separate
  // 🟠 "built, not exercised" note, which is not a bookkeeping reason.
  check("AC-6: with every plan item confirmed, the replayed ledger closes — the report is complete, with no reason left open",
    () => decided.status === 0 && report.complete === true && report.reasons.length === 0 && !/NOT COMPLETE/.test(report.markdown.split("\n")[2]),
    () => ({ decided: decided.status, complete: report.complete, verdict: report.markdown.split("\n")[2], reasons: report.reasons, statuses: set.tasks.map((t) => `${t.id}:${t.status}${t.drifted ? ":drifted" : ""}`) }));
  const noted = (line) => renderFinalReport({ result: grownRun, verifyRes: green, dir,
    set: { ...set, tasks: set.tasks.map((t) => (t.id === asked.id ? { ...t, notes: `${t.notes || ""}\n${line}\n` } : t)) } });
  const restating = noted("- **Row 3 built.** Rows 1 and 2 stay won't-do (D6).");
  const dropping = noted("- Row 3 was dropped.");
  check("AC-6: a builder note that only restates the rows the person closed leaves the run complete; one that drops a built row does not",
    () => restating.complete === true && restating.reasons.length === 0 && dropping.complete === false
      && dropping.reasons.some((x) => /builder dropped a Classic feature/.test(x)),
    () => ({ restating: restating.reasons, dropping: dropping.reasons }));
  check("AC-6: every task of the queue is settled and none is flagged as changed under its record",
    () => set.tasks.every((t) => ["done", "not-applicable", "wont-do"].includes(t.status) && !t.drifted)
      && set.tasks.find((t) => t.id === grown.id)?.status === "done",
    () => set.tasks.map((t) => `${t.id}:${t.status}${t.drifted ? ":drifted" : ""}`));
  fs.rmSync(base, { recursive: true, force: true });
}

console.log(`\n=================\nBOOKKEEPING GOLDEN: ${counts.pass} passed, ${counts.fail} failed`);
process.exit(counts.fail ? 1 : 0);
