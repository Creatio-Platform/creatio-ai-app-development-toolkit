// PROCESSES A PAGE STARTS. A button or request that starts a business process reaches the process's user-task pages,
// which are not in the migrated page's chain. These checks hold the plan to following each started process: a
// blocker until it is recorded, a decision row for every Classic user-task page, a recorded boundary, and the
// `Connected processes` line naming what the code starts. The fixtures are the `MbMigrationBench` benchmark
// package's contract page, its base page, its section and the process page its Start approval process opens.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assembleBuilt, PROCESS_FILE } from "../engine/assemble.mjs";
import { launchedProcessesInfo, LAUNCHED_DECISION } from "../engine/launched-processes.mjs";

export function runLaunchedProcessesChecks({ check, runMigration, runMigrate, renderVerify, checklistOpts, CLEAN_SEED, FULL_PLANMETA, FULL_SIGNALS,
  FULL_PLACEMENT, FULL_CONVENTIONS, FIX }) {
  const dir = path.join(FIX, "launched-processes");
  const body = (f) => fs.readFileSync(path.join(dir, f), "utf8");
  const BASE = body("MbBaseDocumentPage.js"), CONTRACT = body("MbContractPage.js"), SECTION = body("MbContractSection.js");
  const PROCESS = "MbApproveContractProcess";
  const PAGE = "MbApproveContractProcessPage";
  const TASK = { element: "ApproveContractPageUserTask", page: PAGE, ui: "classic" };
  const manifest = (launchedProcesses) => ({
    entity: "MbContract", seed: [...CLEAN_SEED, { pkg: "MbMigrationBench", body: BASE }],
    schemas: [{ pkg: "MbMigrationBench", body: CONTRACT }],
    section: [{ pkg: "MbMigrationBench", body: SECTION }],
    ...(launchedProcesses ? { launchedProcesses } : {}),
  });
  const followed = (task = TASK, extra = {}) => ({ resolved: true, processes: [{ name: PROCESS, caption: "Approve contract", userTasks: [task], ...extra }] });
  const rowOf = (md, label) => md.split("\n").find((l) => l.includes(label)) || "";
  // One migration per record; each verify case re-renders it against its own payload.
  const verifierFor = (lp) => { const m = manifest(lp), r = runMigration(m), o = checklistOpts(m);
    return (built = {}) => rowOf(renderVerify(r, o, built).markdown, "[process user task]"); };
  const info = (rec, sources = [{ from: "page MbContractPage", launch: true, names: [PROCESS] }]) =>
    launchedProcessesInfo({ sources, manifest: { launchedProcesses: rec } });

  // The benchmark contract page starts the approval process from its Start approval button.
  const unrecorded = runMigration(manifest());
  check("started processes: the benchmark contract page is found to start MbApproveContractProcess",
    () => unrecorded.launchedProcesses?.processes.some((p) => p.name === PROCESS && p.from.includes("page MbContractPage")), () => unrecorded.launchedProcesses);
  check("started processes: a started process not followed leaves the plan incomplete, with the banner naming it",
    () => unrecorded.launchedProcessesBlockers.length === 1 && /MbApproveContractProcess/.test(unrecorded.launchedProcessesBlockers[0])
      && /PLAN INCOMPLETE — started processes not followed/.test(unrecorded.plan) && /⚠ not followed/.test(unrecorded.plan),
    () => unrecorded.launchedProcessesBlockers);
  const withMenuNone = runMigration({ ...manifest(followed()), signals: { processes: { resolved: true, present: false } } });
  check("started processes: the Connected processes line names what the code starts even when the section's process menu is empty",
    () => /\*\*Connected processes:\*\* none in the section process menu; the code starts `MbApproveContractProcess` — see \*\*Processes this page starts\*\*/.test(withMenuNone.plan)
      && !/Connected processes:\*\* none \(checked on-stand/.test(withMenuNone.plan),
    () => withMenuNone.plan.split("\n").filter((l) => /Connected processes/.test(l)));

  check("started processes: the process-launch decision keeps a button whose process the code names, placed as a menu item on the Classic button's surface",
    () => (unrecorded.changeSet.needsDecision || []).some((n) => n.kind === "process-launch"
      && /The drop rule does NOT apply to a process the code names \(MbApproveContractProcess\).*place it as a MENU ITEM in the Actions button of the surface the Classic button is on/.test(n.reason)
      && !/keep the action where the Classic button is/.test(n.reason)));
  // A dotted resource key that only looks like a process name is not a started process, and no consumer names it:
  // the started-process list and the process-launch decision read the same names.
  const RESOURCE_KEY = "Resources.Strings.MbStartApprovalProcessCaption";
  const noisy = CONTRACT.replace('ProcessModuleUtilities.executeProcess({',
    `this.get("${RESOURCE_KEY}");\n\t\t\t\tProcessModuleUtilities.executeProcess({`);
  const noisyRun = runMigration({ ...manifest(), schemas: [{ pkg: "MbMigrationBench", body: noisy }] });
  const noisyLaunch = (noisyRun.changeSet.needsDecision || []).find((n) => n.kind === "process-launch");
  check("started processes: a resource key named like a process is neither a started process nor named by the process-launch decision",
    () => noisy !== CONTRACT && noisyRun.launchedProcesses.processes.map((p) => p.name).join() === PROCESS && noisyRun.launchedProcessesBlockers.length === 1
      && noisyLaunch?.item === PROCESS && !noisyLaunch.reason.includes(RESOURCE_KEY)
      && /does NOT apply to a process the code names \(MbApproveContractProcess\)/.test(noisyLaunch.reason),
    () => [noisyRun.launchedProcesses.processes.map((p) => p.name), noisyLaunch?.item]);

  const sigOf = (processes) => runMigration({ ...manifest(followed()), signals: { processes } }).plan.split("\n").find((l) => /Connected processes/.test(l)) || "";
  check("started processes: with the section process menu not resolved, the line says so and still names what the code starts",
    () => /⚠ section process menu not resolved — run the on-stand check; the code starts `MbApproveContractProcess`/.test(sigOf({ resolved: false })), () => sigOf({ resolved: false }));
  check("started processes: with processes in the section menu, the line keeps the menu's list and adds what the code starts",
    () => /present — Approve deal → build it; the code starts `MbApproveContractProcess`/.test(sigOf({ resolved: true, present: true, names: ["Approve deal"] })),
    () => sigOf({ resolved: true, present: true, names: ["Approve deal"] }));
  // A process the section starts is followed like one the page starts.
  const SECTION_START = 'define("MbContractSection",[],function(){return{entitySchemaName:"MbContract",methods:{mbRun:function(){ProcessModuleUtilities.executeProcess({sysProcessName:"MbSectionProcess"});}},diff:[]};});';
  const sectionRun = runMigration({ ...manifest(followed()), section: [{ pkg: "MbMigrationBench", body: SECTION_START }] });
  check("started processes: a process the section starts is listed from the section and blocks until followed",
    () => sectionRun.launchedProcesses.processes.some((p) => p.name === "MbSectionProcess" && p.from.join() === "section")
      && sectionRun.launchedProcessesBlockers.some((i) => /MbSectionProcess, which the section starts/.test(i)),
    () => [sectionRun.launchedProcesses.processes, sectionRun.launchedProcessesBlockers]);

  // A followed process: each Classic user-task page is a decision.
  const pending = runMigration(manifest(followed()));
  check("started processes: a followed process clears the blocker and lists its Classic user-task page as a decision",
    () => pending.launchedProcessesBlockers.length === 0 && !/PLAN INCOMPLETE — started processes/.test(pending.plan)
      && /\| `MbApproveContractProcess` \| `ApproveContractPageUserTask` \| `MbApproveContractProcessPage` \| Classic \| ⚠ decide with the user: migrate it with the process-page profile, or keep it Classic \|/.test(pending.plan),
    () => pending.plan.split("\n").filter((l) => /MbApproveContractProcess/.test(l)));
  check("started processes: the Plan-vs-Done list carries a row for the Classic user-task page",
    () => /\[process user task\] `MbApproveContractProcessPage` — opened by `MbApproveContractProcess`/.test(pending.checklist),
    () => pending.checklist.split("\n").filter((l) => /process user task/.test(l)));
  check("started processes: an undecided user-task page keeps its verify row open",
    () => /⚠ verify.*decide with the user/.test(verifierFor(followed())()));
  check("started processes: a user-task page the user keeps Classic closes its row",
    () => /✅ Done.*kept Classic/.test(verifierFor(followed({ ...TASK, decision: LAUNCHED_DECISION.KEEP_CLASSIC }))()));
  const migrateRow = verifierFor(followed({ ...TASK, decision: LAUNCHED_DECISION.MIGRATE }));
  const migrated = { processPagesMigrated: [{ page: PAGE, freedomPage: "MbApproveContractProcessPageFreedom" }] };
  check("started processes: a user-task page to migrate stays open until its own run is recorded, then names its Freedom page",
    () => /⚠ verify.*migrate .MbApproveContractProcessPage. as its own run/.test(migrateRow())
      && /✅ Done.*migrated as .MbApproveContractProcessPageFreedom./.test(migrateRow(migrated)),
    () => [migrateRow(), migrateRow(migrated)]);
  check("started processes: a user-task page recorded as migrated with no Freedom page is ❌",
    () => /❌ MISSING.*names no Freedom page/.test(migrateRow({ processPagesMigrated: [{ page: PAGE }] })));
  check("started processes: a Freedom user-task page needs no decision and gets no row",
    () => { const r = runMigration(manifest(followed({ ...TASK, ui: "freedom" })));
      return /\| Freedom \| nothing to migrate \|/.test(r.plan) && !/\[process user task\]/.test(r.checklist); });

  // `--verify --from` composes the payload from the migration folder: the migrated user-task pages come from process.json.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "launched-processes-"));
  try {
    fs.mkdirSync(path.join(folder, "reads"));
    fs.writeFileSync(path.join(folder, "reads", "index.json"), JSON.stringify({ reads: [] }));
    fs.writeFileSync(path.join(folder, PROCESS_FILE), JSON.stringify({ processPagesMigrated: [{ page: PAGE, freedomPage: "MbApproveContractProcessPageFreedom" }] }));
    const composed = assembleBuilt(folder).built;
    check("started processes: the composed --from payload carries the migrated user-task pages from process.json",
      () => composed.processPagesMigrated?.[0]?.freedomPage === "MbApproveContractProcessPageFreedom", () => composed);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }

  // Boundaries and the incomplete records.
  const bounded = runMigration(manifest({ resolved: true, processes: [{ name: PROCESS, boundary: "approval stays in the Classic workspace this release" }] }));
  check("started processes: a recorded boundary is stated in the plan and needs no user-task list",
    () => bounded.launchedProcessesBlockers.length === 0 && /boundary: approval stays in the Classic workspace this release/.test(bounded.plan));
  check("started processes: a process with no user-task page is recorded with an empty list",
    () => { const r = runMigration(manifest({ resolved: true, processes: [{ name: PROCESS, userTasks: [] }] }));
      return r.launchedProcessesBlockers.length === 0 && /no user-task page/.test(r.plan); });
  check("started processes: an entry with neither user-task pages nor a boundary is a blocker",
    () => /records neither its user-task pages nor a boundary/.test(info({ resolved: true, processes: [{ name: PROCESS }] }).issues.join()));
  check("started processes: resolved with no entry for the started process names the process",
    () => /names no entry for MbApproveContractProcess, which the page MbContractPage starts/.test(info({ resolved: true, processes: [] }).issues.join()));
  check("started processes: a user task that names no page, or no UI, is a blocker",
    () => /names no page/.test(info(followed({ element: "X", ui: "classic" })).issues.join())
      && /names no .ui./.test(info(followed({ element: "X", page: PAGE })).issues.join()));

  // A process named at runtime: the record names it, or says why it cannot be named.
  check("started processes: a start whose process is named at runtime is a blocker until a process or the evidence is recorded",
    () => { const at = (rec) => info(rec, [{ from: "page X", launch: true, names: [] }]).issues;
      return /names at runtime/.test(at({ resolved: true, processes: [] }).join())
        && at({ resolved: true, processes: [{ name: "MbOtherProcess", userTasks: [] }] }).length === 0
        && at({ resolved: true, evidence: "the process name comes from a system setting the user named", processes: [] }).length === 0; });
  // Each runtime start is resolved on its own: a recorded process or reason names the start it accounts for
  // (`startedFrom`, or an `evidence` keyed by the start), so accounting for one start leaves the others open.
  const twoRuntime = [{ from: "page MbContractPage", launch: true, names: [] }, { from: "section", launch: true, names: [] }];
  const runtimeIssuesOf = (rec) => info({ resolved: true, ...rec }, twoRuntime).issues.filter((i) => /names at runtime/.test(i));
  const cardOnly = runtimeIssuesOf({ processes: [{ name: "MbCardFlow", userTasks: [], startedFrom: "page MbContractPage" }] });
  const unattributed = runtimeIssuesOf({ processes: [{ name: "MbCardFlow", userTasks: [] }] });
  const sharedReason = runtimeIssuesOf({ evidence: "named by a system setting", processes: [] });
  const both = runtimeIssuesOf({ processes: [{ name: "MbCardFlow", userTasks: [], startedFrom: "page MbContractPage" }],
    evidence: { section: "the section reads the name from the MbSectionFlow system setting" } });
  check("started processes: with runtime starts on a card and on its section, the card's process accounts for the card only — the section's start stays a blocker",
    () => cardOnly.length === 1 && /the section starts a business process it names at runtime/.test(cardOnly[0]) && !/MbContractPage/.test(cardOnly[0]),
    () => cardOnly);
  check("started processes: with two runtime starts, a process or a reason that names no start accounts for neither",
    () => [unattributed, sharedReason].every((x) => x.length === 1 && /page MbContractPage and section/.test(x[0])),
    () => ({ unattributed, sharedReason }));
  check("started processes: both runtime starts clear once each is accounted for — a process from the card, a reason for the section",
    () => both.length === 0, () => both);
  // Two runtime launch calls on one page are two launch sites, each with its own id (the page and the method that makes
  // the call), and each is accounted for on its own.
  const twoSites = [{ from: "page MbContractPage", launch: true, names: [], runtime: ["method mbStartApproval", "method mbStartReview"] }];
  const siteIssuesOf = (rec) => info({ resolved: true, ...rec }, twoSites).issues.filter((i) => /names at runtime/.test(i));
  const firstSite = siteIssuesOf({ processes: [{ name: "MbFirstFlow", userTasks: [], startedFrom: "page MbContractPage: method mbStartApproval" }] });
  const pageOnly = siteIssuesOf({ processes: [{ name: "MbFirstFlow", userTasks: [], startedFrom: "page MbContractPage" }] });
  const bothSites = siteIssuesOf({ processes: [{ name: "MbFirstFlow", userTasks: [], startedFrom: "page MbContractPage: method mbStartApproval" },
    { name: "MbSecondFlow", userTasks: [], startedFrom: "page MbContractPage: method mbStartReview" }] });
  check("started processes: two runtime launches on one page are two sites — recording the first one's process leaves the second a blocker",
    () => info({ resolved: true }, twoSites).unnamedFrom.join() === "page MbContractPage: method mbStartApproval,page MbContractPage: method mbStartReview"
      && firstSite.length === 1 && /page MbContractPage: method mbStartReview starts/.test(firstSite[0]) && !/mbStartApproval/.test(firstSite[0]),
    () => firstSite);
  check("started processes: a process recorded for the page as a whole accounts for neither of its two runtime launches; one per site clears both",
    () => pageOnly.length === 1 && /mbStartApproval and page MbContractPage: method mbStartReview/.test(pageOnly[0]) && bothSites.length === 0,
    () => ({ pageOnly, bothSites }));
  const TWO_RUNTIME = CONTRACT.replace("mbStartApproval: function() {",
    'mbStartReview: function() {\n\t\t\t\tProcessModuleUtilities.executeProcess({ sysProcessName: this.get("MbReviewFlowName") });\n\t\t\t},\n\n\t\t\tmbStartApproval: function() {\n\t\t\t\tProcessModuleUtilities.executeProcess({ sysProcessName: this.get("MbApprovalFlowName") });');
  const twoRun = runMigration({ ...manifest(followed()), schemas: [{ pkg: "MbMigrationBench", body: TWO_RUNTIME }] });
  check("started processes: the parser gives each runtime launch call on the page its own site, named by the method that makes it",
    () => TWO_RUNTIME !== CONTRACT && twoRun.launchedProcesses.unnamedFrom.join() === "page MbContractPage: method mbStartReview,page MbContractPage: method mbStartApproval",
    () => twoRun.launchedProcesses?.unnamedFrom);
  // The process a call starts is read from its target (`sysProcessName`, `processName`, `schemaName`, or the first
  // argument): a literal is a known start, anything else a runtime site — a string inside it (`this.get("…Name")`)
  // names a value, not a process — and a branch that stays unresolved keeps the runtime site beside a literal one.
  const targetRun = (target) => runMigration({ ...manifest(followed()), schemas: [{ pkg: "MbMigrationBench",
    body: CONTRACT.replace('sysProcessName: "MbApproveContractProcess"', `sysProcessName: ${target}`) }] });
  const fromValue = targetRun('this.get("ApprovalProcessName")');
  const branchy = targetRun('this.isNewMode() ? "MbApproveContractProcess" : this.get("MbOtherFlowName")');
  check("started processes: `sysProcessName: this.get(\"ApprovalProcessName\")` is a runtime site, not a known start of ApprovalProcessName",
    () => fromValue.launchedProcesses.unnamedFrom.join() === "page MbContractPage"
      && !fromValue.launchedProcesses.processes.some((p) => p.name === "ApprovalProcessName"),
    () => fromValue.launchedProcesses);
  check("started processes: a target with one literal branch and one runtime branch is a known start of the literal AND a runtime site",
    () => branchy.launchedProcesses.unnamedFrom.join() === "page MbContractPage"
      && branchy.launchedProcesses.processes.some((p) => p.name === PROCESS && p.from.includes("page MbContractPage")),
    () => branchy.launchedProcesses);
  // A choice between two named processes starts either, however it is written (grouped, commented, a template
  // literal, a comma inside a comment, a `")"` string in its condition, a short-circuit `&&`): the call and its target
  // are read from the schema's JavaScript AST and each literal branch is a known start, so following only one of them
  // leaves the other blocking, and no runtime site stands in for them.
  const CHOICE = 'this.isNewMode() ? "MbApproveContractProcess" : "MbRejectContractProcess"';
  for (const [label, target] of [["a choice", CHOICE], ["a parenthesised choice", `(${CHOICE})`], ["a doubly grouped choice", `((${CHOICE}))`],
    ["a commented choice with a template literal", "/* chosen */ (this.isNewMode() ? `MbApproveContractProcess` : \"MbRejectContractProcess\")"],
    ["a choice behind a comment holding a comma", `/* new mode, or not */ ${CHOICE}`],
    ["a choice whose condition compares to the string \")\"", 'this.get("MbMode") === ")" ? "MbApproveContractProcess" : "MbRejectContractProcess"'],
    ["a short-circuit choice", '(this.isNewMode() && "MbRejectContractProcess") || "MbApproveContractProcess"']]) {
    const run = targetRun(target);
    check(`started processes: ${label} between two named processes starts both — following one leaves the other blocking`,
      () => run.launchedProcesses.unnamedFrom.length === 0
        && run.launchedProcessesBlockers.some((i) => /MbRejectContractProcess/.test(i))
        && !run.launchedProcessesBlockers.some((i) => /names at runtime/.test(i)),
      () => ({ lp: run.launchedProcesses, blockers: run.launchedProcessesBlockers }));
  }
  // The options object is read in JavaScript's order: a later property, a spread object literal or a computed literal
  // key overrides an earlier target, and a later spread or key the engine cannot read may override it at runtime.
  const APPROVE = 'sysProcessName: "MbApproveContractProcess"';
  const overrideRun = (options) => runMigration({ ...manifest(followed()), schemas: [{ pkg: "MbMigrationBench",
    body: CONTRACT.replace(APPROVE, options) }] });
  for (const [label, options] of [
    ["a spread object literal", `${APPROVE}, ...{ sysProcessName: "MbRejectContractProcess" }`],
    ["a computed literal key", `${APPROVE}, ["sysProcessName"]: "MbRejectContractProcess"`],
    ["a later property", `${APPROVE}, sysProcessName: "MbRejectContractProcess"`]]) {
    const run = overrideRun(options);
    check(`started processes: a target overridden by ${label} starts the overriding process — following the overridden one leaves it blocking`,
      () => run.launchedProcesses.unnamedFrom.length === 0
        && run.launchedProcessesBlockers.some((i) => /MbRejectContractProcess/.test(i))
        && !run.launchedProcesses.processes.some((p) => p.name === PROCESS && p.from.includes("page MbContractPage")),
      () => ({ lp: run.launchedProcesses, blockers: run.launchedProcessesBlockers }));
  }
  for (const [label, options] of [
    ["a runtime spread after the target", `${APPROVE}, ...this.get("MbLaunchOptions")`],
    ["a runtime computed key after the target", `${APPROVE}, [this.get("MbTargetKey")]: "MbRejectContractProcess"`]]) {
    const run = overrideRun(options);
    check(`started processes: ${label} may override it — the call keeps its known start and is a runtime site`,
      () => run.launchedProcesses.unnamedFrom.join() === "page MbContractPage"
        && run.launchedProcesses.processes.some((p) => p.name === PROCESS && p.from.includes("page MbContractPage")),
      () => run.launchedProcesses);
  }
  // A spread whose object depends on a condition sets the target in one branch and leaves it in the other: the call
  // starts either process, each a known start.
  for (const [label, options] of [
    ["a conditional spread", `${APPROVE}, ...(this.isNewMode() ? { sysProcessName: "MbRejectContractProcess" } : {})`],
    ["a short-circuit spread", `${APPROVE}, ...(this.isNewMode() && { sysProcessName: "MbRejectContractProcess" })`]]) {
    const run = overrideRun(options);
    check(`started processes: ${label} that may override the target starts either process — following only the first leaves the second blocking`,
      () => run.launchedProcesses.unnamedFrom.length === 0
        && run.launchedProcessesBlockers.some((i) => /MbRejectContractProcess/.test(i))
        && run.launchedProcesses.processes.some((p) => p.name === PROCESS && p.from.includes("page MbContractPage")),
      () => ({ lp: run.launchedProcesses, blockers: run.launchedProcessesBlockers }));
  }
  const spreadFirst = overrideRun(`...this.get("MbLaunchOptions"), ${APPROVE}`);
  check("started processes (anti-vacuity): a runtime spread BEFORE the target is overridden by it — a known start, no runtime site",
    () => spreadFirst.launchedProcesses.unnamedFrom.length === 0
      && spreadFirst.launchedProcesses.processes.some((p) => p.name === PROCESS && p.from.includes("page MbContractPage")),
    () => spreadFirst.launchedProcesses);
  // A process the code starts by name may also be what a runtime site starts: its `startedFrom` resolves that site.
  const knownAtRuntime = info({ resolved: true, processes: [{ name: PROCESS, userTasks: [TASK], startedFrom: "page MbContractPage" }] },
    [{ from: "page MbContractPage", launch: true, names: [PROCESS], runtime: ["method mbStartFromList"] }]);
  check("started processes: a process both started by name and recorded with `startedFrom` for the page's runtime site resolves that site",
    () => !knownAtRuntime.issues.some((i) => /names at runtime/.test(i)), () => knownAtRuntime.issues);
  // Each launch call is read on its own: a call whose arguments name the process is a known start, and a call that
  // takes the name from a value is a start named at runtime, even on a page whose other call names its process.
  const BOTH = CONTRACT.replace('ProcessModuleUtilities.executeProcess({',
    'ProcessModuleUtilities.executeProcess({\n\t\t\t\t\tsysProcessName: this.get("MbSelectedFlowName")\n\t\t\t\t});\n\t\t\t\tProcessModuleUtilities.executeProcess({');
  const bothRun = runMigration({ ...manifest(followed()), schemas: [{ pkg: "MbMigrationBench", body: BOTH }] });
  check("started processes: a page with a known start and a start named at runtime keeps the runtime blocker after the known process is followed",
    () => BOTH !== CONTRACT && bothRun.launchedProcesses.unnamedFrom.join() === "page MbContractPage"
      && bothRun.launchedProcessesBlockers.some((i) => /page MbContractPage starts a business process it names at runtime/.test(i))
      && /also starts a process it names at runtime/.test(bothRun.plan),
    () => [bothRun.launchedProcesses?.unnamedFrom, bothRun.launchedProcessesBlockers]);
  const bothBounded = runMigration({ ...manifest({ ...followed(), evidence: "the process name comes from the MbApprovalProcess system setting" }),
    schemas: [{ pkg: "MbMigrationBench", body: BOTH }] });
  check("started processes: the runtime start on that page clears once the record says why its process cannot be named, and the known process stays followed",
    () => bothBounded.launchedProcessesBlockers.length === 0 && /\| `MbApproveContractProcess` \| `ApproveContractPageUserTask` \|/.test(bothBounded.plan),
    () => bothBounded.launchedProcessesBlockers);
  check("started processes: a page whose every start names its process is no runtime start",
    () => pending.launchedProcesses.unnamedFrom.length === 0, () => pending.launchedProcesses.unnamedFrom);
  check("started processes: a page that starts no process gets no section and no blocker",
    () => launchedProcessesInfo({ sources: [{ from: "page X", launch: false, names: [] }, { from: "section" }], manifest: {} }) === null);
  const child = { from: "page MbChildPage", launch: true, names: [PROCESS], runtime: [], guards: [] };
  const twice = info(followed(), [child, { ...child }]);
  check("started processes: a child page two lists open is one start", () => twice.starts.length === 1, () => twice.starts);
  // A folded sub-page that starts a process is followed by the root run too: here the add-record mini page.
  const MINI = 'define("MbContractMiniPage",[],function(){return{entitySchemaName:"MbContract",methods:{mbStart:function(){ProcessModuleUtilities.executeProcess({sysProcessName:"MbMiniProcess"});}},diff:[]};});';
  const withMini = runMigration({ ...manifest(followed()), addRecordMiniPage: { schema: "MbContractMiniPage" },
    miniPageSchemas: { MbContractMiniPage: { schemas: [{ pkg: "MbMigrationBench", body: MINI }], seed: CLEAN_SEED } } });
  check("started processes: the process a folded sub-page starts reaches the root run's list and blocker",
    () => withMini.launchedProcesses?.processes.some((p) => p.name === "MbMiniProcess" && p.from.includes("page MbContractMiniPage"))
      && withMini.launchedProcessesBlockers.some((i) => /MbMiniProcess, which the page MbContractMiniPage starts/.test(i)),
    () => [withMini.miniPage?.processStarts, withMini.launchedProcessesBlockers]);

  // The user-task page itself is a process page: it is migrated with the process-page profile.
  const processSeed = [...CLEAN_SEED, { pkg: "CrtUIPlatform7x", body: fs.readFileSync(path.join(FIX, "process-page", "BasePageV2_skeleton.js"), "utf8") },
    { pkg: "CrtWizards7x", body: fs.readFileSync(path.join(FIX, "process-page", "BasePageProcessTemplate.js"), "utf8") }];
  const taskPage = runMigration({ entity: "", seed: processSeed, schemas: [{ pkg: "MbMigrationBench", body: body(`${PAGE}.js`) }],
    processPage: { stepsResolved: true, evidence: "the user named the approval process", steps: [{ process: PROCESS, element: TASK.element, consent: "pending" }] } });
  check("started processes: the benchmark user-task page is recognised as a process page and keeps its ContractId parameter",
    () => taskPage.processPage?.template === "BasePageProcessTemplate" && taskPage.processPage.pageName === PAGE && /ContractId/.test(taskPage.plan),
    () => taskPage.processPage);

  // `--plan` from the CLI on a page whose only open item is the started process: exit 2 until it is followed, 0 after.
  const STARTER = 'define("UsrStartPage",[],function(){return{entitySchemaName:"UsrStart",methods:{usrStart:function(){ProcessModuleUtilities.executeProcess({sysProcessName:"MbApproveContractProcess"});}},diff:[{operation:"insert",name:"F",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"Name"}}]};});';
  const settled = (lp) => JSON.stringify({ entity: "UsrStart", seed: CLEAN_SEED, schemas: [{ pkg: "UsrStart", body: STARTER }], targetPackage: "UsrSU",
    entityColumns: { Name: { type: "Text", title: "Name" } },
    planMeta: FULL_PLANMETA, signals: FULL_SIGNALS, openEditPage: { resolved: true, steps: [] }, placement: FULL_PLACEMENT, projectConventions: FULL_CONVENTIONS, ...(lp ? { launchedProcesses: lp } : {}) });
  const cliOpen = runMigrate(["-", "--plan"], { input: settled(), cwd: dir });
  const cliFollowed = runMigrate(["-", "--plan"], { input: settled(followed()), cwd: dir });
  check("started processes (CLI): --plan exits 2 when the started process is the only open item, and 0 once it is followed",
    () => cliOpen.status === 2 && /PLAN INCOMPLETE — started processes not followed: .*MbApproveContractProcess/.test(cliOpen.stderr || "")
      && cliFollowed.status === 0 && !/PLAN INCOMPLETE/.test(cliFollowed.stdout || ""),
    () => ({ open: [cliOpen.status, (cliOpen.stderr || "").slice(0, 300)], followed: [cliFollowed.status, (cliFollowed.stderr || "").slice(0, 400)] }));
}
