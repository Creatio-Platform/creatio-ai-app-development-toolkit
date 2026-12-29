// OPEN EDIT PAGE STEPS. The page such a step shows is chosen by the object's own page settings when the step opens, so
// a Freedom section switches every step of the object at once. These checks hold which page each record type opens, the
// questions and the consent before anything is created, the rollback text, and the `--verify` rows for the settings, the
// Save button and the stand check.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openEditPageInfo } from "../engine/open-edit-page.mjs";
import { checklistGroups } from "../engine/designspec.mjs";
import { assembleBuilt, PROCESS_FILE } from "../engine/assemble.mjs";

export function runOpenEditPageChecks({ check, runMigration, runMigrate, renderVerify, checklistOpts, CLEAN_SEED, FULL_PLANMETA, FULL_SIGNALS, FULL_PLACEMENT, FULL_CONVENTIONS }) {
  const PAGE = 'define("UsrClaimPage",[],function(){return{entitySchemaName:"UsrClaim",diff:[{operation:"insert",name:"UsrName",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"UsrName"}}]};});';
  const STEPS = [{ kind: "process", name: "UsrClaimProcess", element: "EditClaim", mode: "edit" }, { kind: "case", name: "UsrClaimCase", element: "AddClaim", mode: "add" }];
  const TYPES = [{ name: "Damage", freedomPage: "UsrDamage_FormPage", audience: "employees", classicPage: "UsrDamagePage" }, { name: "Loss", classicPage: "UsrLossPage" }];
  const OBJECT = { uiType: "freedom", defaultPage: "UsrClaim_FormPage", typeColumn: { classic: "UsrType", freedom: "UsrType" }, types: TYPES };
  const facts = (over = {}, object = {}) => ({ resolved: true, evidence: "every process was searched", search: { complete: true, unreadable: 0 }, steps: STEPS,
    object: { ...OBJECT, ...object }, relatedPagesBefore: "empty", consent: "approved", ...over });
  const manifest = (openEditPage) => ({ entity: "UsrClaim", seed: CLEAN_SEED, schemas: [{ pkg: "UsrClaims", body: PAGE }], ...(openEditPage ? { openEditPage } : {}) });
  const run = (over, object) => runMigration(manifest(facts(over, object)));
  const info = (over, object) => openEditPageInfo(manifest(facts(over, object)), "UsrClaim");
  const opens = (i) => i.opens.map((o) => `${o.type}:${o.opens?.page || "-"}`).join();
  const good = run();

  check("open edit page: a run that recorded nothing has no section and no rows",
    () => { const r = runMigration(manifest(null)); return r.openEditPage === null && !/open edit page/i.test(r.checklist) && r.openEditPageBlockers.length === 0; });
  check("open edit page: with the same type column a type without a Freedom page keeps its Classic page",
    () => opens(info()) === "Damage:UsrDamage_FormPage,Loss:UsrLossPage" && info().issues.length === 0, () => info());
  const other = info({}, { typeColumn: { classic: "UsrType", freedom: "UsrKind" } });
  check("open edit page: with another type column every type opens the default page, and the plan warns",
    () => opens(other) === "Damage:UsrClaim_FormPage,Loss:UsrClaim_FormPage" && /goes out of use/.test(other.warnings.join()), () => other);
  const oneSided = info({}, { typeColumn: { classic: "UsrType", freedom: null } });
  check("open edit page: a type column that Freedom does not have is another column, and the plan warns",
    () => opens(oneSided) === "Damage:UsrClaim_FormPage,Loss:UsrClaim_FormPage" && /Freedom has no type column.*goes out of use/.test(oneSided.warnings.join()), () => oneSided);
  check("open edit page: record types without a type column on either side block the plan",
    () => /typeColumn not recorded/.test(info({}, { typeColumn: undefined }).issues.join()));
  const external = info({}, { types: [{ ...TYPES[0], audience: "external", classicPage: null }] });
  check("open edit page: a page registered for external users is not what an employee opens",
    () => opens(external) === "Damage:UsrClaim_FormPage" && /registered only for external users/.test(external.warnings.join()), () => external);
  check("open edit page: a type with no page at all blocks the plan",
    () => /records of type "Loss" have no page at all/.test(info({}, { defaultPage: null, types: [{ name: "Loss" }] }).issues.join()));
  check("open edit page: a UI type that stays Classic, an unread one and a missing default page block the plan",
    () => /stays Classic/.test(info({}, { uiType: "classic" }).issues.join()) && /uiType not recorded/.test(info({}, { uiType: undefined }).issues.join())
      && /names no default page/.test(info({}, { types: [], defaultPage: null }).issues.join())
      && /names no default page/.test(info({}, { defaultPage: null }).issues.join()));
  check("open edit page: the advice for a Classic UI type never names the user's refusal", () => !/declined/.test(info({}, { uiType: "classic" }).issues.join()));
  check("open edit page: a search that stopped early or could not read a process blocks the plan",
    () => /continue-from/.test(info({ search: { complete: false } }).issues.join()) && /could not be read/.test(info({ search: { complete: true, unreadable: 1 } }).issues.join()));
  check("open edit page: tasks and the new shell are warned about",
    () => /records of Activity/.test(openEditPageInfo(manifest(facts()), "Activity").warnings.join()) && /new shell is on/.test(info({}, { newShell: true }).warnings.join()));
  check("open edit page: an object no step opens asks for nothing",
    () => { const r = run({ steps: [] }, { uiType: "classic" }); return r.openEditPageBlockers.length === 0 && /None found \(every process was searched\)/.test(r.plan) && !/\[open edit page\]/.test(r.checklist); });

  check("open edit page: the plan lists every step, the page of each type and the rollback",
    () => /`UsrClaimProcess` \| `EditClaim` \| an existing record/.test(good.plan) && /`UsrClaimCase` \(case\) \| `AddClaim` \| a new record/.test(good.plan)
      && /\| Loss \| `UsrLossPage` \(Classic page, kept\)/.test(good.plan) && /Rollback: set the object's UI type back to Classic/.test(good.plan),
    () => good.plan.split("\n").filter((l) => /Claim|Rollback/.test(l)));
  check("open edit page: restoring the page registrations is offered only for a set that can be written back",
    () => /remove the page registrations/.test(good.plan) && /restore the page registrations/.test(run({ relatedPagesBefore: "with-default" }).plan)
      && !/(?:remove|restore) the page registrations/.test(run({ relatedPagesBefore: "without-default" }).plan));
  const pending = run({ consent: "pending" });
  check("open edit page: the consent is asked before anything is created, and giving it keeps the plan version",
    () => /Ask before anything is created/.test(pending.plan) && pending.planVersion === good.planVersion, () => [pending.planVersion, good.planVersion]);
  check("open edit page: an open question makes the plan incomplete",
    () => /PLAN INCOMPLETE — steps that open a record of this object not settled/.test(run({}, { uiType: "classic" }).plan));

  const declinedRun = run({ consent: "declined" }, { uiType: "classic" });
  check("open edit page: a declined object blocks nothing, and the plan says nothing is created for it",
    () => declinedRun.openEditPageBlockers.length === 0 && /nothing is created for this object/.test(declinedRun.plan) && !/Rollback: set the object's UI type/.test(declinedRun.plan)
      && !/\[open edit page\] (?:Save|Stand check)/.test(declinedRun.checklist), () => declinedRun.openEditPageBlockers);
  // The section and its pages are what switches the steps, so a refusal leaves none of them in any artifact of the run.
  const placement = (mode, more = {}) => ({ sectionHost: { resolved: true, mode, ...more } });
  const refusedManifest = (more) => ({ ...manifest(facts({ consent: "declined" })), planMeta: FULL_PLANMETA, ...more });
  const REFUSED = { "new section": { placement: FULL_PLACEMENT }, "reused card": { placement: placement("section-host", { formPage: "UsrClaim_FormPage", listPage: "UsrClaim_ListPage" }) },
    "typed forms": { placement: FULL_PLACEMENT, typedPages: [{ type: "Damage", schema: "UsrDamagePage" }], typedPageSchemas: { UsrDamagePage: { entity: "UsrClaim", seed: CLEAN_SEED, schemas: [{ pkg: "UsrClaims", body: PAGE.replace("UsrClaimPage", "UsrDamagePage") }] } } } };
  const rowsOf = (m) => checklistGroups(runMigration(m), checklistOpts(m)).flatMap((g) => g.rows.map((x) => x.deliverableId));
  const refusedRows = (more) => rowsOf(refusedManifest(more));
  check("open edit page: after a refusal the only deliverable is that the object stays as it is, whatever the plan would have built",
    () => Object.values(REFUSED).every((more) => refusedRows(more).join() === "open-edit-page:object" && rowsOf({ ...refusedManifest(more), openEditPage: facts() }).length > 3), () => Object.values(REFUSED).map(refusedRows));
  check("open edit page: the plan of a refused object names no page, no section and no registration, and keeps its version",
    () => { const refused = runMigration(refusedManifest(REFUSED["new section"])), agreed = runMigration({ ...refusedManifest(REFUSED["new section"]), openEditPage: facts() });
      const built = /### (?:Main scope|List page|.*form page)|#### Layout|_FormPage|ListPageV3/;
      return built.test(agreed.plan) && !built.test(refused.plan) && /`UsrClaimProcess` \| `EditClaim`/.test(refused.plan) && refused.planVersion === agreed.planVersion && refused.plan.includes(refused.planVersion)
        && refused.statusIssues.length === 0 && /registered in exactly ONE workplace/.test(agreed.checklist) && !/registered in exactly ONE workplace/.test(refused.checklist); });
  const verified = (state) => { const m = refusedManifest(REFUSED["new section"]); return renderVerify(runMigration(m), checklistOpts(m), { pages: {}, openEditPage: state }); };
  check("open edit page: a refused object is verified once its UI type is read as Classic, with no page to read",
    () => verified({ uiType: "classic" }).complete && !verified(undefined).complete && verified({ uiType: "freedom" }).missing === 1,
    () => [verified({ uiType: "classic" }).markdown]);
  const refusedDir = fs.mkdtempSync(path.join(os.tmpdir(), "open-edit-refused-"));
  const readyManifest = (consent) => ({ ...manifest(facts({ consent })), targetPackage: "UsrSU", planMeta: FULL_PLANMETA, signals: FULL_SIGNALS, placement: FULL_PLACEMENT, projectConventions: FULL_CONVENTIONS });
  const cut = (consent) => {
    const input = readyManifest(consent);
    const { planVersion } = runMigration(input);
    fs.writeFileSync(path.join(refusedDir, "decisions.md"), `# Decisions\n\n## Plan approved\n- Approved by: user\n- Plan version: \`${planVersion}\`\n`);
    const out = runMigrate(["-", "--tasks", path.join(refusedDir, consent)], { encoding: "utf8", input: JSON.stringify(input) });
    return { status: out.status, text: `${out.stdout}${out.stderr}`, written: fs.existsSync(path.join(refusedDir, consent)) };
  };
  const [cutRefused, cutAgreed] = [cut("declined"), cut("approved")];
  // The user may refuse after the cut: the folder of the agreed plan stays as it is, and no mode goes on with it.
  const agreedTasks = path.join(refusedDir, "approved");
  fs.writeFileSync(path.join(refusedDir, "worklog.md"), "# Worklog\n\nRoute: agent\nBrowser: none\n");
  const manifestFile = path.join(refusedDir, "manifest.json"), builtFile = path.join(refusedDir, "built.json");
  fs.writeFileSync(builtFile, JSON.stringify({ pages: {}, openEditPage: { uiType: "freedom" } }));
  const folderText = () => fs.readdirSync(agreedTasks).sort((a, b) => a.localeCompare(b)).map((f) => f + fs.readFileSync(path.join(agreedTasks, f), "utf8")).join("\n");
  const cutText = folderText();
  const goOn = (consent, ...mode) => {
    fs.writeFileSync(manifestFile, JSON.stringify(readyManifest(consent)));
    const out = runMigrate([manifestFile, "--tasks", agreedTasks, ...mode], { encoding: "utf8" });
    return { status: out.status, text: `${out.stdout}${out.stderr}`, kept: folderText() === cutText, resume: fs.existsSync(path.join(refusedDir, "resume.md")) };
  };
  const goneOn = [["--next"], ["--handoff"], ["--verify", "--built", builtFile]].map((mode) => goOn("declined", ...mode));
  const agreedNext = goOn("approved", "--next");
  fs.rmSync(refusedDir, { recursive: true, force: true });
  check("open edit page (CLI): --tasks cuts no build for a refused object, also under a recorded plan approval",
    () => cutRefused.status === 2 && /the user declined/.test(cutRefused.text) && !cutRefused.written && cutAgreed.written && !/the user declined/.test(cutAgreed.text),
    () => [cutRefused, { ...cutAgreed, text: cutAgreed.text.slice(0, 400) }]);
  check("open edit page (CLI): tasks cut before the refusal are not continued, handed off or repaired, and the folder stays as it was",
    () => goneOn.every((r) => r.status === 2 && /the user declined/.test(r.text) && r.kept && !r.resume) && agreedNext.status === 0 && /STARTABLE NOW/.test(agreedNext.text),
    () => [...goneOn, agreedNext].map((r) => ({ ...r, text: r.text.slice(0, 300) })));
  const planOf = (openEditPage) => runMigrate(["-", "--plan"], { encoding: "utf8", input: JSON.stringify(manifest(openEditPage)) });
  const [refusedEarly, agreedEarly, refusedUnread] = [facts({ consent: "declined" }), facts(), facts({ consent: "declined", search: { complete: false, unreadable: 0 } })].map(planOf);
  check("open edit page (CLI): a refusal needs none of the facts a build would, so its plan is complete; an unfinished search still is not",
    () => refusedEarly.status === 0 && !/INCOMPLETE/.test(refusedEarly.stdout + refusedEarly.stderr) && agreedEarly.status === 2 && /placement not settled/.test(agreedEarly.stderr)
      && refusedUnread.status === 2 && /not settled/.test(refusedUnread.stderr), () => [refusedEarly, agreedEarly, refusedUnread].map((r) => [r.status, r.stderr.slice(0, 400)]));
  // The CLI exit code: a run that creates the section has to record the search and settle what it found.
  const cli = (extra) => runMigrate(["-", "--plan"], { encoding: "utf8", input: JSON.stringify({ ...manifest(null), targetPackage: "UsrSU", planMeta: FULL_PLANMETA, signals: FULL_SIGNALS,
    placement: FULL_PLACEMENT, projectConventions: FULL_CONVENTIONS, ...extra }) });
  const stops = (r, why) => r.status === 2 && /steps that open a record of this object not settled/.test(r.stderr) && why.test(r.stderr);
  const [settledCli, openCli, skippedCli, unreadCli] = [cli({ openEditPage: facts() }), cli({ openEditPage: facts({}, { uiType: "classic" }) }), cli({}), cli({ openEditPage: true })];
  check("open edit page (CLI): --plan exits 2 and names the open point, and 0 once it is settled",
    () => settledCli.status === 0 && stops(openCli, /stays Classic/), () => [settledCli.status, settledCli.stderr, openCli.status, openCli.stderr]);
  check("open edit page (CLI): a run that creates a section and records no search exits 2",
    () => stops(skippedCli, /openEditPage\.resolved not recorded/), () => [skippedCli.status, skippedCli.stderr]);
  check("open edit page (CLI): a value that is not the recorded facts is no search, so the plan exits 2",
    () => stops(unreadCli, /openEditPage\.resolved not recorded/), () => [unreadCli.status, unreadCli.stderr]);

  // A record page a step opens keeps its section, so the search is asked of it too; a page only a step opens has none.
  const placed = (extra) => runMigration({ ...manifest(null), placement: { sectionHost: { mode: "existing-app" } }, ...extra }).openEditPageBlockers;
  const step = { stepsResolved: true, steps: [{ process: "UsrClaimProcess", element: "ReviewClaim" }] };
  const seedOf = (name) => [...CLEAN_SEED, { pkg: "CrtWizards7x", body: `define("${name}", [], function() { return { methods: {}, diff: [] }; });` }];
  check("open edit page: a record page a process step opens is asked for the search as well; a page only a step opens is not",
    () => /openEditPage\.resolved not recorded/.test(placed({ processPage: step }).join()) && /openEditPage\.resolved not recorded/.test(placed({}).join())
      && placed({ processPage: step, seed: seedOf("BasePageProcessTemplate") }).length === 0, () => [placed({ processPage: step }), placed({ processPage: step, seed: seedOf("BasePageProcessTemplate") })]);
  const NOT_SEARCHED = /openEditPage\.resolved not recorded/;
  const inMode = (mode, extra) => placed({ placement: { sectionHost: { mode } }, ...extra });
  check("open edit page: every placement that creates a section asks for the search, one that creates none does not",
    () => ["existing-app", "new-app", "section-host"].every((mode) => NOT_SEARCHED.test(inMode(mode).join())) && inMode("pages-only-no-menu").length === 0,
    () => ["existing-app", "new-app", "section-host", "pages-only-no-menu"].map((mode) => inMode(mode)));
  check("open edit page: a value the engine cannot read is no search in any placement",
    () => [true, "none found", 1, []].every((openEditPage) => ["existing-app", "pages-only-no-menu"].every((mode) => NOT_SEARCHED.test(inMode(mode, { openEditPage }).join()))),
    () => [true, "none found", 1, []].map((openEditPage) => inMode("pages-only-no-menu", { openEditPage })));
  const nested = (flag, openEditPage) => runMigration({ ...manifest(openEditPage), placement: { sectionHost: { mode: "existing-app" } } }, { [flag]: true });
  check("open edit page: a page the run folds in never asks for the search again",
    () => ["isMiniPage", "isChildPage", "formOnly"].every((flag) => [null, true, facts()].every((v) => { const r = nested(flag, v); return r.openEditPage === null && r.openEditPageBlockers.length === 0; })),
    () => ["isMiniPage", "isChildPage", "formOnly"].map((flag) => nested(flag, true).openEditPageBlockers));
  check("open edit page: a search with no count of the unread processes is not settled",
    () => /openEditPage\.search\.unreadable is not recorded/.test(info({ search: { complete: true } }).issues.join()));

  // ---- `--verify` ----
  const save = (clicked, name = "SaveButton", type = "crt.Button") => [{ name, type, clicked }];
  const SAVE = { request: "crt.SaveRecordRequest" };
  const opened = [{ mode: "edit", page: "UsrDamage_FormPage", completed: true }, { mode: "add", page: "UsrClaim_FormPage", completed: true }];
  const BUILT = { ...OBJECT, opened };
  const verify = (viewConfig, state = BUILT, r = good, m = manifest(facts())) => renderVerify(r, checklistOpts(m),
    { pages: { main: { viewConfig } }, ...(state ? { openEditPage: state } : {}) }).markdown;
  const row = (md, label) => md.split("\n").find((l) => l.includes(label)) || "";
  const SAVE_ROW = "[open edit page] Save", OBJ = "opens the planned page in every process step", KEPT = "keeps its Classic page in every process step", STAND = "[open edit page] Stand check";
  const done = verify(save(SAVE));
  check("open edit page: verify closes the settings, Save and stand rows", () => [SAVE_ROW, OBJ, STAND].every((l) => /✅ Done/.test(row(done, l))), () => done.split("\n").filter((l) => /open edit|every process step/.test(l)));
  check("open edit page: a Save that sends a list of requests is ❌, even a list of one",
    () => [[SAVE, { request: "crt.ClosePageRequest" }], [SAVE]].every((c) => /❌ MISSING.*keeps waiting/.test(row(verify(save(c)), SAVE_ROW))), () => row(verify(save([SAVE])), SAVE_ROW));
  check("open edit page: a Save with a request of its own, a menu item and a page with no Save are ❌",
    () => /❌ MISSING/.test(row(verify(save({ request: "usr.SaveClicked" })), SAVE_ROW)) && /❌ MISSING.*crt.MenuItem/.test(row(verify(save(SAVE, "SaveItem", "crt.MenuItem")), SAVE_ROW))
      && /❌ MISSING/.test(row(verify([{ name: "Other", type: "crt.Input" }]), SAVE_ROW)));
  check("open edit page: a Save under another name is told that a rule may hide it", () => /✅ Done.*no rule hides .UsrSave./.test(row(verify(save(SAVE, "UsrSave")), SAVE_ROW)));
  check("open edit page: a type that opens another page than planned is ❌; unread settings stay open",
    () => /❌ MISSING.*type Loss opens .UsrClaim_FormPage./.test(row(verify(save(SAVE), { ...OBJECT, types: [TYPES[0], { name: "Loss" }], opened }), OBJ)) && /⚠ verify/.test(row(verify(save(SAVE), null), OBJ)));
  check("open edit page: a step that did not end is ❌; a mode nobody opened stays open",
    () => /❌ MISSING.*did not end/.test(row(verify(save(SAVE), { ...OBJECT, opened: [{ mode: "add", completed: false }] }), STAND))
      && /⚠ verify.*a step that adds a record/.test(row(verify(save(SAVE), { ...OBJECT, opened: [opened[0]] }), STAND)));
  check("open edit page: a change made without the consent is ❌; a declined one must leave the object Classic",
    () => /❌ MISSING.*without the user's consent/.test(row(verify(save(SAVE), undefined, pending, manifest(facts({ consent: "pending" }))), OBJ))
      && /❌ MISSING.*declined/.test(row(verify(save(SAVE), undefined, run({ consent: "declined" }), manifest(facts({ consent: "declined" }))), KEPT))
      && /✅ Done/.test(row(verify(save(SAVE), { uiType: "classic" }, run({ consent: "declined" }), manifest(facts({ consent: "declined" }))), KEPT)));
  check("open edit page: an object that waits for the consent and is still Classic is open work, not a change nobody agreed to",
    () => /⚠ verify.*waits for the user's consent/.test(row(verify(save(SAVE), { uiType: "classic" }, pending, manifest(facts({ consent: "pending" }))), OBJ)),
    () => row(verify(save(SAVE), { uiType: "classic" }, pending, manifest(facts({ consent: "pending" }))), OBJ));
  check("open edit page: a declined object whose settings or UI type nobody read stays open",
    () => [null, { defaultPage: "UsrClaim_FormPage" }].every((state) => /⚠ verify/.test(row(verify(save(SAVE), state, run({ consent: "declined" }), manifest(facts({ consent: "declined" }))), KEPT))));
  check("open edit page: a SaveButton that names no request is ❌",
    () => /❌ MISSING.*names no request/.test(row(verify([{ name: "SaveButton", type: "crt.Button" }]), SAVE_ROW)));
  const rawVerify = (ops) => row(renderVerify(good, checklistOpts(manifest(facts())), { pages: { main: { ops } }, openEditPage: BUILT }).markdown, SAVE_ROW);
  const rawSave = (clicked) => [{ operation: "merge", name: "SaveButton", values: { type: "crt.Button", ...(clicked ? { clicked } : {}) } }];
  check("open edit page: a page read as raw operations is judged by the same rules",
    () => /✅ Done/.test(rawVerify(rawSave(SAVE))) && /❌ MISSING.*keeps waiting/.test(rawVerify(rawSave([SAVE]))) && /❌ MISSING.*names no request/.test(rawVerify(rawSave())));
  // The template's element and the page's own change of it can both be read under one name: the one that says what it sends counts.
  const bare = { name: "SaveButton", type: "crt.Button" };
  check("open edit page: of several elements named SaveButton the one that sends a request is judged, wherever it stands",
    () => [[bare, ...save(SAVE)], [...save(SAVE), bare]].every((els) => /✅ Done/.test(row(verify(els), SAVE_ROW)))
      && /❌ MISSING.*keeps waiting/.test(row(verify([bare, ...save([SAVE])]), SAVE_ROW)) && /❌ MISSING.*names no request/.test(row(verify([bare, bare]), SAVE_ROW)),
    () => [row(verify([bare, ...save(SAVE)]), SAVE_ROW), row(verify([bare, ...save([SAVE])]), SAVE_ROW)]);
  check("open edit page: without a SaveButton a visible button is preferred, and a hidden one alone is ❌",
    () => /✅ Done.*UsrSave/.test(row(verify([...save(SAVE, "SaveItem", "crt.MenuItem"), { ...save(SAVE, "UsrHidden")[0], visible: false }, ...save(SAVE, "UsrSave")]), SAVE_ROW))
      && /❌ MISSING.*is hidden/.test(row(verify([{ ...save(SAVE, "UsrHidden")[0], visible: false }]), SAVE_ROW)));
  check("open edit page: a record type the plan does not have, or another default page, is ❌",
    () => /❌ MISSING.*type Theft opens .UsrTheft_FormPage./.test(row(verify(save(SAVE), { ...BUILT, types: [...TYPES, { name: "Theft", freedomPage: "UsrTheft_FormPage" }] }), OBJ))
      && /❌ MISSING.*the default page is .UsrOther_FormPage./.test(row(verify(save(SAVE), { ...BUILT, defaultPage: "UsrOther_FormPage" }), OBJ)));
  check("open edit page: a planned record type the built settings lack is ❌, and the row names the default page it opens instead",
    () => /❌ MISSING.*type Damage opens .UsrClaim_FormPage., the plan has .UsrDamage_FormPage./.test(row(verify(save(SAVE), { ...BUILT, types: [TYPES[1]] }), OBJ)),
    () => row(verify(save(SAVE), { ...BUILT, types: [TYPES[1]] }), OBJ));
  const untyped = facts({}, { types: [], typeColumn: undefined });
  const untypedRow = (state) => row(verify(save(SAVE), { ...untyped.object, ...state }, runMigration(manifest(untyped)), manifest(untyped)), OBJ);
  check("open edit page: an object planned with one page for every record is ❌ once a type has its own",
    () => /✅ Done.*every record opens .UsrClaim_FormPage./.test(untypedRow({}))
      && /❌ MISSING.*type Damage opens .UsrDamage_FormPage./.test(untypedRow({ typeColumn: OBJECT.typeColumn, types: [TYPES[0]] })), () => untypedRow({}));
  const stand = (entries) => row(verify(save(SAVE), { ...BUILT, opened: entries }), STAND);
  check("open edit page: a step that showed another page than planned is ❌, and an entry without a page proves nothing",
    () => /❌ MISSING.*UsrDamagePage/.test(stand([{ ...opened[0], page: "UsrDamagePage" }, opened[1]]))
      && /❌ MISSING.*UsrClaim_FormPage/.test(stand([{ ...opened[0], type: "Damage", page: "UsrClaim_FormPage" }, opened[1]]))
      && /⚠ verify.*a step that edits a record/.test(stand([{ mode: "edit", completed: true }, opened[1]])));
  // Which forms carry the Save row: every per-type form, and the main form once a type opens the default page.
  const typedRun = (object, extra = {}) => {
    const schemas = ["UsrDamagePage", "UsrLossPage"];
    return runMigration({ ...manifest(facts({}, object)), typedPages: schemas.map((schema) => ({ schema, typeName: schema.slice(3, -4), ...extra[schema] })),
      typedPageSchemas: Object.fromEntries(schemas.map((schema) => [schema, { entity: "UsrClaim", schemas: [{ pkg: "UsrClaims", body: PAGE.replace("UsrClaimPage", schema) }] }])) });
  };
  const saveKeys = (r) => checklistGroups(r, {}).filter((g) => g.rows.some((x) => x.vk?.type === "openeditsave")).map((g) => g.pageKey).sort((a, b) => a.localeCompare(b)).join();
  const BOTH = [TYPES[0], { ...TYPES[1], freedomPage: "UsrLoss_FormPage" }];
  const typed = typedRun({ types: BOTH });
  check("open edit page: each per-type form carries its own Save row, and the main form none when no step opens it",
    () => saveKeys(typed) === typed.typedPages.map((t) => t.pageKey).sort((a, b) => a.localeCompare(b)).join() && typed.typedPages.length === 2, () => saveKeys(typed));
  check("open edit page: the main form carries the Save row once a type opens the default page or shares the main form",
    () => saveKeys(typedRun({ types: [TYPES[0], { name: "Loss" }] })).split(",").includes("main")
      && saveKeys(typedRun({ types: BOTH }, { UsrLossPage: { bindOnly: true } })).split(",").includes("main"), () => saveKeys(typedRun({ types: [TYPES[0], { name: "Loss" }] })));
  // ---- the type of a record a step adds ----
  const fillsOf = (i) => i.typeFills.fills.map((f) => `${f.page}:${f.type}`).join();
  const adding = (type) => [STEPS[0], { ...STEPS[1], ...(type ? { type } : {}) }];
  check("open edit page: a page a step adds a record with fills its own type; without a stored type every per-type page does",
    () => fillsOf(info({ steps: adding("Loss") }, { types: BOTH })) === "UsrLoss_FormPage:Loss" && fillsOf(info({}, { types: BOTH })) === "UsrDamage_FormPage:Damage,UsrLoss_FormPage:Loss",
    () => info({ steps: adding("Loss") }, { types: BOTH }).typeFills);
  check("open edit page: nothing fills a type when no step adds a record, the type opens its Classic page, or Freedom has no type column",
    () => [info({ steps: [STEPS[0]] }, { types: BOTH }), info({ steps: adding("Loss") }), oneSided].every((i) => fillsOf(i) === "" && !/leaves/.test(i.warnings.join())));
  const shared = info({ steps: adding("Loss") }, { types: [TYPES[0], { ...TYPES[1], freedomPage: "UsrDamage_FormPage" }] });
  const unlisted = info({ steps: adding("Theft") }, { types: BOTH });
  check("open edit page: a page that serves several types cannot fill one, so the plan keeps the field editable",
    () => [{ run: shared, type: "Loss" }, { run: unlisted, type: "Theft" }].every(({ run: i, type }) => fillsOf(i) === "" && i.warnings.some((w) => w.includes(`type "${type}" opens a page that serves several types and leaves "UsrType" empty`))), () => [shared.warnings, unlisted.warnings]);
  const typedAdd = typedRun({ types: BOTH });
  check("open edit page: the plan names the page and its type, and the type stored in the step",
    () => /does not fill `UsrType`, so each of these pages .*`UsrDamage_FormPage` — Damage; `UsrLoss_FormPage` — Loss/.test(typedAdd.plan) && /follows the type stored in the step/.test(typedAdd.plan)
      && /`AddClaim` \| a new record, type Loss \|/.test(run({ steps: adding("Loss") }).plan), () => typedAdd.plan.split("\n").filter((l) => /UsrType|AddClaim/.test(l)));
  const typeKeys = (r) => checklistGroups(r, {}).flatMap((g) => g.rows.filter((x) => x.vk?.type === "openedittype").map((x) => `${g.pageKey}=${x.vk.recordType}`)).sort((a, b) => a.localeCompare(b)).join();
  const keyOf = (r, schema) => r.typedPages.find((t) => t.schema === schema).pageKey;
  check("open edit page: each per-type form carries the row of its own type, a type that shares the main form carries it there",
    () => typeKeys(typedAdd) === [`${keyOf(typedAdd, "UsrDamagePage")}=Damage`, `${keyOf(typedAdd, "UsrLossPage")}=Loss`].sort((a, b) => a.localeCompare(b)).join()
      && typeKeys(typedRun({ types: BOTH }, { UsrLossPage: { bindOnly: true } })).includes("main=Loss"), () => [typeKeys(typedAdd), typeKeys(typedRun({ types: BOTH }, { UsrLossPage: { bindOnly: true } }))]);
  const lossKey = keyOf(typedAdd, "UsrLossPage");
  const typeRow = (page, opened = []) => row(renderVerify(typedAdd, checklistOpts(manifest(facts({}, { types: BOTH }))),
    { pages: { [lossKey]: { viewConfig: save(SAVE), ...page } }, openEditPage: { ...BUILT, types: BOTH, opened } }).markdown, "gets the type Loss");
  const fills = (code) => ({ handlers: `[{ request: "crt.HandleViewModelInitRequest", handler: async (request, next) => { const { $context } = request; ${code}\n } }]` });
  check("open edit page: a page whose code fills the type column is ✅, by any way to write an attribute",
    () => ['await $context.set("PDS_UsrType", v);', '$context["PDS_UsrType_ab12cd3"] = v;', "$context.UsrType = v;"].every((c) => /✅ Done/.test(typeRow(fills(c)))), () => typeRow(fills('await $context.set("PDS_UsrType", v);')));
  check("open edit page: a page that only reads the type, names it in a comment or fills another column is ❌; unread handlers stay open",
    () => ['if ($context["PDS_UsrType"] === v) { next(); }', '// $context.set("PDS_UsrType", v)', 'await $context.set("PDS_UsrTypeNote", v);'].every((c) => /❌ MISSING.*leaves it empty/.test(typeRow(fills(c))))
      && /⚠ verify.*handlers were not read/.test(typeRow({})), () => [typeRow(fills("")), typeRow({})]);
  const BY_ALIAS = ['const ctx = request.$context; await ctx.set("PDS_UsrType", v);', 'const { $context: page } = request; page["PDS_UsrType"] = v;', 'await request.$context\n.set("PDS_UsrType", v);', 'await request.$context?.set("PDS_UsrType", v);',
    'const fill = async (target, value) => { await target.set("PDS_UsrType", value); }; await fill(request.$context, v);', 'const own = { fill(target) { target.UsrType = v; } }; own.fill($context);',
    'let ctx; if (v) { ctx = await request.$context; } ctx.set("PDS_UsrType", v);', 'const first = 1, ctx = request["$context"] || {}, other = ctx; other.set("PDS_UsrType", v);', 'const NAME = "PDS_UsrType"; $context.set(NAME, v);'];
  const NOT_CONTEXT = ['cache.set("PDS_UsrType", v);', 'this.set("PDS_UsrType", v);', 'new Map().set("PDS_UsrType", v);', 'const id = request.$context.Id; id.set("PDS_UsrType", v);',
    'const ctx = request.$context; other.ctx.set("PDS_UsrType", v);', 'await request.$context.executeRequest({ $context: request.$context }); request.set("PDS_UsrType", v);',
    'const fill = (target) => target.set("PDS_UsrType", v); fill(new Map());', 'const ctx = request.$context; { const ctx = new Map(); ctx.set("PDS_UsrType", v); }', 'let a = b, b = a; a.set("PDS_UsrType", v);'];
  const LONG_CHAIN = Array.from({ length: 40 }, (_, i) => `let a${i + 1} = a${i} || a${i};`).join(" ");
  // The origin of the value is out of sight: nobody calls the function here, or the platform does.
  const NOT_SHOWN = ['window.fill = null; function fill(target) { target.set("PDS_UsrType", v); }', '[$context].forEach((target) => target.set("PDS_UsrType", v));', 'const { target } = await load(); target.set("PDS_UsrType", v);', 'await (;',
    `let a0 = new Map(); ${LONG_CHAIN} a40.set("PDS_UsrType", v);`];
  check("open edit page: the page's context counts under the name the code gives it; a `set` of anything else fills no type",
    () => BY_ALIAS.every((c) => /✅ Done/.test(typeRow(fills(c)))) && NOT_CONTEXT.every((c) => /❌ MISSING.*leaves it empty/.test(typeRow(fills(c)))),
    () => [...BY_ALIAS, ...NOT_CONTEXT].map((c) => `${c} → ${typeRow(fills(c)).slice(0, 160)}`));
  check("open edit page: a type written on an object of unknown origin, or in code that cannot be read, is open until a saved record shows it",
    () => NOT_SHOWN.every((c) => /⚠ verify.*pass the type it was saved with/.test(typeRow(fills(c)))), () => NOT_SHOWN.map((c) => `${c} → ${typeRow(fills(c)).slice(0, 200)}`));
  const added = (savedType) => [{ mode: "add", type: "Loss", page: "UsrLoss_FormPage", completed: true, savedType }];
  check("open edit page: the type read from the record a step added decides over the code",
    () => /✅ Done.*saved with the type Loss/.test(typeRow(fills(""), added("Loss"))) && /❌ MISSING.*saved with the type Damage/.test(typeRow(fills('await $context.set("PDS_UsrType", v);'), added("Damage"))));
  const outside = manifest(facts());
  const FILLED = 'await $context.set("PDS_UsrType", v);';
  check("open edit page: a saved record of another type, or one with no type recorded, says nothing about this type: the page's code decides",
    () => [{ type: "Damage" }, { type: undefined }].every((over) => { const entry = [{ ...added("Damage")[0], ...over }];
      return /✅ Done.*the page's code fills/.test(typeRow(fills(FILLED), entry)) && /❌ MISSING.*leaves it empty/.test(typeRow(fills(""), entry)); }));
  const outsideRow = (opened) => row(renderVerify(runMigration(outside), checklistOpts(outside), { pages: { main: { viewConfig: save(SAVE), handlers: '$context.set("PDS_UsrType", v)' } }, openEditPage: { ...BUILT, opened } }).markdown, "gets the type Damage");
  check("open edit page: the type of a page that is no form of the run is never dropped: only a saved record settles it, not the code of another page",
    () => /⚠ verify.*UsrDamage_FormPage.* is not a form of this run/.test(outsideRow([]))
      && /✅ Done.*saved with the type Damage/.test(outsideRow([{ mode: "add", type: "Damage", page: "UsrDamage_FormPage", completed: true, savedType: "Damage" }])), () => outsideRow([]));

  // A section over a reused card: the card has no rows of its own, and the new section still switches the steps.
  const hosted = (sectionHost) => { const m = { ...manifest(facts()), placement: { sectionHost: { resolved: true, mode: "section-host", formPage: "UsrClaim_FormPage", listPage: "UsrClaim_ListPage", ...sectionHost } } };
    return checklistGroups(runMigration(m), checklistOpts(m)).flatMap((g) => g.rows.filter((x) => x.vk?.type?.startsWith("openedit")).map((x) => `${g.pageKey}:${x.vk.type}`)).join(); };
  check("open edit page: a section over a reused card keeps the settings, stand and type rows; a rebuilt card has the Save row too",
    () => hosted({}) === "section:openeditobject,section:openeditstand,section:openedittype" && hosted({ rebuildCard: true }) === "main:openeditobject,main:openeditstand,main:openedittype,main:openeditsave", () => [hosted({}), hosted({ rebuildCard: true })]);
  // `--verify --from` composes the payload from the migration folder: the settings read after the change come from process.json.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "open-edit-page-"));
  try {
    fs.mkdirSync(path.join(folder, "reads"));
    fs.writeFileSync(path.join(folder, "reads", "index.json"), JSON.stringify({ reads: [] }));
    fs.writeFileSync(path.join(folder, PROCESS_FILE), JSON.stringify({ openEditPage: BUILT }));
    const composed = assembleBuilt(folder).built;
    check("open edit page: the composed --from payload carries the settings and the opened steps from process.json",
      () => composed.openEditPage?.uiType === "freedom" && composed.openEditPage.opened.length === 2, () => composed);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}
