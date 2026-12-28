// OPEN EDIT PAGE STEPS. The page such a step shows is chosen by the object's own page settings when the step opens, so
// a Freedom section switches every step of the object at once. These checks hold which page each record type opens, the
// questions and the consent before anything is created, the rollback text, and the `--verify` rows for the settings, the
// Save button and the stand check.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import { openEditPageInfo } from "../engine/open-edit-page.mjs";

export function runOpenEditPageChecks({ check, runMigration, renderVerify, checklistOpts, CLEAN_SEED }) {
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
  const external = info({}, { types: [{ ...TYPES[0], audience: "external", classicPage: null }] });
  check("open edit page: a page registered for external users is not what an employee opens",
    () => opens(external) === "Damage:UsrClaim_FormPage" && /registered only for external users/.test(external.warnings.join()), () => external);
  check("open edit page: a type with no page at all blocks the plan",
    () => /records of type "Loss" have no page at all/.test(info({}, { defaultPage: null, types: [{ name: "Loss" }] }).issues.join()));
  check("open edit page: a UI type that stays Classic, an unread one and a missing default page block the plan",
    () => /stays Classic/.test(info({}, { uiType: "classic" }).issues.join()) && /uiType not recorded/.test(info({}, { uiType: undefined }).issues.join())
      && /names no default page/.test(info({}, { types: [], defaultPage: null }).issues.join()));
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

  // ---- `--verify` ----
  const save = (clicked, name = "SaveButton", type = "crt.Button") => [{ name, type, clicked }];
  const SAVE = { request: "crt.SaveRecordRequest" };
  const opened = [{ mode: "edit", page: "UsrDamage_FormPage", completed: true }, { mode: "add", page: "UsrClaim_FormPage", completed: true }];
  const BUILT = { ...OBJECT, opened };
  const verify = (viewConfig, state = BUILT, r = good, m = manifest(facts())) => renderVerify(r, checklistOpts(m),
    { pages: { main: { viewConfig } }, ...(state ? { openEditPage: state } : {}) }).markdown;
  const row = (md, label) => md.split("\n").find((l) => l.includes(label)) || "";
  const SAVE_ROW = "[open edit page] Save", OBJ = "opens the planned page in every process step", STAND = "[open edit page] Stand check";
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
      && /❌ MISSING.*declined/.test(row(verify(save(SAVE), undefined, run({ consent: "declined" }), manifest(facts({ consent: "declined" }))), OBJ))
      && /✅ Done/.test(row(verify(save(SAVE), null, run({ consent: "declined" }), manifest(facts({ consent: "declined" }))), OBJ)));
  const typed = runMigration({ ...manifest(facts()), typedPages: [{ schema: "UsrDamagePage", typeName: "Damage" }], typedPageSchemas: { UsrDamagePage: { entity: "UsrClaim", schemas: [{ pkg: "UsrClaims", body: PAGE.replace("UsrClaimPage", "UsrDamagePage") }] } } });
  check("open edit page: every per-type form carries its own Save row", () => (typed.checklist.match(/\[open edit page\] Save/g) || []).length === typed.typedPages.length && typed.typedPages.length === 1,
    () => typed.checklist.split("\n").filter((l) => /open edit page/.test(l)));
}
