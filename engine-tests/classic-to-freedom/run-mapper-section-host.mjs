// SECTION RUNS. A Classic section whose object already has a Freedom record page is migrated as a section host: the
// list page is new, the existing record page is the section card, and the section registration is a deliverable and a
// task of its own. The fixtures under `fixtures/section-host/` model such a section (names anonymised):
//   - the section declares no action of its own, while packages that replace `BaseSectionV2` / `BaseDataView` add a
//     group-edit menu item, a reload button and a folder restriction, and one more only handles phone links;
//   - the object has an existing section record owned by another package, which must not be taken over;
//   - the behaviour index names the record page's method with the root page's prefix.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inheritedSectionActions } from "../../skills/classic-to-freedom-migration/engine/migrate.mjs";
import { parseSchema } from "../../skills/classic-to-freedom-migration/engine/engine.mjs";
import { checklistGroups, SECTION_KEY } from "../../skills/classic-to-freedom-migration/engine/designspec.mjs";
import { LIST_DECISION_KIND } from "../../skills/classic-to-freedom-migration/engine/mapper.mjs";
import { sectionRecordQuestion, PLAN_QUESTION_KINDS } from "../../skills/classic-to-freedom-migration/engine/plan-questions.mjs";
import { buildTaskSet } from "../../skills/classic-to-freedom-migration/engine/tasks.mjs";

const RECORD_ID = "7d0c1b2e-4a35-4f6b-9a1e-2c3d4e5f6a7b";
const SEED = [["CrtUIPlatform7x", "BaseDataView.js"], ["AcmeOverride", "BaseDataView_Folders.js"], ["CrtUIPlatform7x", "BaseSectionV2.js"],
  ["Vendor.GroupEdit", "BaseSectionV2_GroupEdit.js"], ["Vendor.Reload", "BaseSectionV2_Reload.js"], ["Vendor.Phone", "BaseSectionV2_Phone.js"]];

export function runSectionHostChecks({ check, runMigration, runMigrate, checklistOpts, CLEAN_SEED, FULL_SIGNALS, FULL_CONVENTIONS, FIX }) {
  const dir = path.join(FIX, "section-host");
  const read = (f) => fs.readFileSync(path.join(dir, f), "utf8");
  const host = (extra = {}) => ({ resolved: true, mode: "section-host", formPage: "UsrMembership_FormPage", listPage: "UsrMembership_ListPage",
    code: "Membership", sectionRecords: [{ id: RECORD_ID, code: "Membership", package: "AcmeMembership", listPage: "Membership_ListPage", formPage: "Membership_FormPage" }], ...extra });
  const manifest = ({ sectionHost = host(), seed = SEED, behaviourIndex, planQuestions = [{ id: `section-record:${RECORD_ID}`, answer: "D1" }] } = {}) => ({
    entity: "Membership", targetPackage: "AcmeWork", seed: CLEAN_SEED, addRecordMiniPage: false,
    schemas: [{ pkg: "AcmeMembership", body: read("MembershipPage.js") }],
    entityColumns: { Number: { type: "Text", title: "Number" }, RenewalDate: { type: "Date", title: "Renewal date" } },
    section: { schemas: [{ pkg: "AcmeMembership", body: read("MembershipSection.js") }],
      seed: seed.map(([pkg, f]) => ({ pkg, body: read(f) })),
      listColumns: { success: true, sectionSchema: "MembershipSection", entity: "Membership", source: "schema-default",
        columns: [{ name: "Number", caption: "Number" }, { name: "RenewalDate", caption: "Renewal date" }], notes: [] } },
    planMeta: { scope: "Single section — Memberships", environment: "test", package: "AcmeMembership → AcmeWork", approach: "Section over the existing card",
      whatItDoes: "Membership register.", sectionSchema: "MembershipSection", listTemplate: "ListPageV3Template", formTemplate: "PageWithTabsFreedomTemplate", freedomExists: true },
    signals: FULL_SIGNALS, projectConventions: FULL_CONVENTIONS,
    placement: { targetPackageEditable: { resolved: true, value: true, evidence: "InstallType 0" }, sectionHost },
    ...(behaviourIndex ? { behaviourIndex } : {}),
    ...(planQuestions ? { planQuestions } : {}),
  });

  // AC-1 — section actions from the replacing layers of the section base schemas.
  const layers = inheritedSectionActions(SEED.map(([pkg, f]) => parseSchema(read(f), pkg)));
  const byPkg = (p) => layers.find((l) => l.package === p);
  check("section host (actions): the first layer of each base schema is the platform's and is not read; every later layer is",
    () => layers.map((l) => `${l.package}:${l.schema}`).join() === "AcmeOverride:BaseDataView,Vendor.GroupEdit:BaseSectionV2,Vendor.Reload:BaseSectionV2,Vendor.Phone:BaseSectionV2",
    () => layers);
  check("section host (actions): a replacing layer's menu item, inserted button, changed element and visibility member are read as its actions",
    () => byPkg("Vendor.GroupEdit").actions.map((a) => `${a.kind}:${a.name}:${a.caption}:${a.condition}`).join() === "menu item:$editSelectedRecords:EditSelectedRecordsCaption:$isAnySelected"
      && byPkg("Vendor.Reload").actions.map((a) => `${a.kind}:${a.name}:${a.parent}`).join() === "button:ReloadDataButton:ReloadDataContainer"
      && byPkg("AcmeOverride").actions.map((a) => `${a.kind}:${a.name}`).join() === "changed element:AddFolderButton,menu or visibility member:getIsFoldersVisible",
    () => layers);
  check("section host (actions): a layer that only handles events changes no action and is marked so",
    () => byPkg("Vendor.Phone").unchanged === true && byPkg("Vendor.Phone").actions.length === 0, () => byPkg("Vendor.Phone"));

  const r = runMigration(manifest());
  const opts = checklistOpts(manifest());
  const groups = checklistGroups(r, opts);
  const listConfirm = groups.filter((g) => g.pageKey === "list" && g.title.endsWith("⚠ Confirm worklist")).flatMap((g) => g.rows);
  const inheritedRows = listConfirm.filter((x) => x.confirm?.kind === LIST_DECISION_KIND.inheritedAction);
  check("section host (actions): each replacing layer that changes an action is one list-page ⚠ Confirm row, and the quiet layer is none",
    () => inheritedRows.map((x) => x.confirm.item).join() === "AcmeOverride · BaseDataView,Vendor.GroupEdit · BaseSectionV2,Vendor.Reload · BaseSectionV2"
      && inheritedRows.every((x) => x.vk?.type === "evidence"),
    () => listConfirm.map((x) => x.confirm));
  check("section host (actions): the plan lists the actions as rows and does not say the section has none",
    () => /- \*\*Command-bar actions:\*\* none declared by the section itself; 4 more from replacing layers/.test(r.plan)
      && /\| Vendor\.GroupEdit \| BaseSectionV2 \| menu item `editSelectedRecords` \(caption `EditSelectedRecordsCaption` · enabled by `isAnySelected`\) \| ⚠ decide in ⚠ Confirm `\[list-inherited-action\] Vendor\.GroupEdit · BaseSectionV2` \|/.test(r.plan)
      && /- \*\*Replacing layers that change no action:\*\* Vendor\.Phone \(BaseSectionV2\)/.test(r.plan)
      && !/⚠ \*\*none found\*\*/.test(r.plan),
    () => r.plan.slice(r.plan.indexOf("### List page"), r.plan.indexOf("### List page") + 2500));
  const bare = runMigration(manifest({ seed: SEED.filter(([pkg]) => pkg === "CrtUIPlatform7x") }));
  check("section host (actions, anti-vacuity): with only the platform base layers the section has no inherited action and the plan says none was found",
    () => (bare.section.inheritedActions || []).length === 0 && /⚠ \*\*none found\*\*/.test(bare.plan),
    () => bare.section.inheritedActions);

  // AC-2 — the existing record page is reused as the section card.
  check("section host (card): Main scope creates the list page, reuses the card and registers the section in a row of its own",
    () => /\| MembershipSection \(list page\) \| `UsrMembership_ListPage` on ListPageV3Template \| Create \|/.test(r.plan)
      && /\| Membership form page \| `UsrMembership_FormPage` \(existing — the section card\) \| Reuse \(section card\) \|/.test(r.plan)
      && /\| Section registration \| a NEW section record in `AcmeWork` \| Register \(own task\) \|/.test(r.plan)
      && !/Update \(reconcile\)/.test(r.plan),
    () => r.plan.slice(r.plan.indexOf("### Main scope"), r.plan.indexOf("### Main scope") + 1500));
  check("section host (card): the reused card publishes no deliverable — no group on `main`, and no record-page layout in the plan",
    () => !groups.some((g) => g.pageKey === "main") && /### Membership form page — reused/.test(r.plan) && !/#### Layout/.test(r.plan),
    () => groups.map((g) => `${g.pageKey}|${g.title}`));
  const rebuilt = runMigration(manifest({ sectionHost: host({ rebuildCard: true }) }));
  const rebuiltGroups = checklistGroups(rebuilt, checklistOpts(manifest({ sectionHost: host({ rebuildCard: true }) })));
  check("section host (card, anti-vacuity): asked to rebuild the card, the plan reconciles it and its deliverables come back",
    () => /\| Membership form page \| `UsrMembership_FormPage` \(existing — the section card\) \| Update \(reconcile\) \|/.test(rebuilt.plan)
      && rebuiltGroups.some((g) => g.pageKey === "main" && /Layout/.test(g.title)),
    () => rebuiltGroups.map((g) => `${g.pageKey}|${g.title}`));

  // AC-3 — the registration is its own deliverable on its own page key.
  const registration = groups.filter((g) => g.pageKey === SECTION_KEY);
  check("section host (registration): the section record, its data binding and the card it opens are three rows on the `section` key, each read on the stand",
    () => registration.length === 1 && registration[0].title.endsWith("Section registration")
      && registration[0].rows.map((x) => `${x.deliverableId}:${x.vk?.type}`).join() === "section:record:onstand,section:binding:onstand,section:card:onstand"
      && /A NEW section record \(SysModule, Code `Membership`\) opens the new list page `UsrMembership_ListPage` and the record page `UsrMembership_FormPage`; `7d0c1b2e-4a35-4f6b-9a1e-2c3d4e5f6a7b` \(package AcmeMembership\) keep their pages and their package/.test(registration[0].rows[0].label),
    () => registration);

  // AC-4 — an existing section record is a plan question naming its owner package and pages; the default is a new one.
  const q = sectionRecordQuestion({ id: RECORD_ID, code: "Membership", package: "AcmeMembership", listPage: "Membership_ListPage", formPage: "Membership_FormPage" },
    { listPage: "UsrMembership_ListPage", formPage: "UsrMembership_FormPage", targetPackage: "AcmeWork" });
  check("section host (record): the question names the record, its owner package, the pages it opens now and the pages it would open",
    () => q.id === `section-record:${RECORD_ID}` && q.kind === "section-record" && PLAN_QUESTION_KINDS[q.kind] === "Existing section record"
      && /belongs to the package AcmeMembership and opens Membership_ListPage and Membership_FormPage\. Re-point it to UsrMembership_ListPage and UsrMembership_FormPage from the package AcmeWork/.test(q.question)
      && /register a new section record \(the default\)/.test(q.question),
    () => q);
  const unasked = runMigration(manifest({ planQuestions: null }));
  check("section host (record): unanswered, the question keeps the plan from approval",
    () => unasked.planQuestions.open.join() === `section-record:${RECORD_ID}`, () => unasked.planQuestions);
  const unknown = runMigration(manifest({ planQuestions: [{ id: "section-record:00000000-0000-0000-0000-000000000000", answer: "D1" }] }));
  check("section host (record): an answer to a record the plan does not list is refused — only the engine raises these questions",
    () => unknown.planQuestions.issues.some((x) => /no section record in `placement\.sectionHost\.sectionRecords`/.test(x.problem)),
    () => unknown.planQuestions.issues);
  const reuseUnlisted = runMigration(manifest({ sectionHost: host({ reuseSectionRecord: "11111111-2222-3333-4444-555555555555" }) }));
  check("section host (record): re-pointing a record the plan does not list is a placement issue",
    () => (reuseUnlisted.placementIssues || reuseUnlisted.planGaps || []).some?.((x) => /reuseSectionRecord .* is not one of sectionHost\.sectionRecords/.test(String(x)))
      || /reuseSectionRecord '11111111-2222-3333-4444-555555555555' is not one of sectionHost\.sectionRecords/.test(reuseUnlisted.plan),
    () => reuseUnlisted.plan.slice(0, 1500));
  const reused = runMigration(manifest({ sectionHost: host({ reuseSectionRecord: RECORD_ID }) }));
  const reusedRows = checklistGroups(reused, checklistOpts(manifest({ sectionHost: host({ reuseSectionRecord: RECORD_ID }) })))
    .filter((g) => g.pageKey === SECTION_KEY).flatMap((g) => g.rows);
  check("section host (record): re-pointing a listed record is said in the plan and the registration row, with the question that allows it",
    () => /\| Section registration \| the existing section record `7d0c1b2e-4a35-4f6b-9a1e-2c3d4e5f6a7b` \(package AcmeMembership\) re-pointed — the user's answer to `section-record:7d0c1b2e-4a35-4f6b-9a1e-2c3d4e5f6a7b` \|/.test(reused.plan)
      && /^The existing section record .* — the user's answer to `section-record:/.test(reusedRows[0]?.label || ""),
    () => reusedRows);
  const noRecords = runMigration(manifest({ sectionHost: host({ sectionRecords: undefined }) }));
  check("section host (record): the read of the object's section records is required — an empty list is an answer, a missing one is not",
    () => /sectionHost\.sectionRecords is not a list/.test(noRecords.plan)
      && !/sectionHost\.sectionRecords is not a list/.test(runMigration(manifest({ sectionHost: host({ sectionRecords: [] }), planQuestions: null })).plan),
    () => noRecords.plan.slice(0, 1500));

  // AC-5 — a behaviour-index key resolves with or without the root page's prefix.
  const prefixed = runMigration(manifest({ behaviourIndex: { "MembershipPage::onRenewClick": { trigger: "click", from: "RenewButton", card: "C1", ac: ["AC-1"] } } }));
  const plain = runMigration(manifest({ behaviourIndex: { onRenewClick: { trigger: "click", from: "RenewButton", card: "C1", ac: ["AC-1"] } } }));
  const other = runMigration(manifest({ behaviourIndex: { "OtherPage::onRenewClick": { card: "C1", ac: ["AC-1"] } } }));
  check("section host (behaviour index): a key with the root page's prefix fills the root row exactly as the bare key does",
    () => prefixed.behaviourIndex.described.join() === "onRenewClick" && prefixed.behaviourIndex.unmatched.length === 0
      && plain.behaviourIndex.described.join() === "onRenewClick" && plain.behaviourIndex.unmatched.length === 0,
    () => [prefixed.behaviourIndex, plain.behaviourIndex]);
  check("section host (behaviour index, anti-vacuity): another schema's prefix does not reach the root row and is reported as matching nothing",
    () => other.behaviourIndex.described.length === 0 && other.behaviourIndex.unmatched.join() === "OtherPage::onRenewClick",
    () => other.behaviourIndex);

  // AC-3 — the task cut: the registration is a task of its own, after the list page. The whole-run budget is off so
  // the per-artifact boundaries exist on a fixture this small.
  const set = buildTaskSet(r, { ...opts, taskBudget: { run: 0 } });
  const registrationTask = set.tasks.find((t) => t.artifact === `page:${SECTION_KEY}`);
  const listWriter = set.tasks.find((t) => t.artifact === "page:list");
  check("section host (tasks): the registration is a task of its own, and no page task carries its rows",
    () => !!registrationTask && registrationTask.writesTo === `page:${SECTION_KEY}`
      && set.tasks.filter((t) => t !== registrationTask).every((t) => !(t.rows || []).some((x) => /^section:/.test(x.deliverableId || ""))),
    () => set.tasks.map((t) => [t.id, t.artifact, t.dependsOn]));
  check("section host (tasks): the registration waits for the list page's build",
    () => !!listWriter && registrationTask?.dependsOn.includes(listWriter.id),
    () => set.tasks.map((t) => [t.id, t.artifact, t.dependsOn]));

  // AC-6 — the plan through the CLI, against decisions.md: the questions, Main scope and inherited actions.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "section-host-"));
  try {
    fs.writeFileSync(path.join(tmp, "decisions.md"), read("decisions.md"));
    const planned = runMigrate(["-", "--plan", "--out", path.join(tmp, "plan.md")], { input: JSON.stringify(manifest()) });
    const plan = fs.existsSync(path.join(tmp, "plan.md")) ? fs.readFileSync(path.join(tmp, "plan.md"), "utf8") : "";
    const sectionOf = (heading, end) => { const at = plan.indexOf(heading); return at < 0 ? "" : plan.slice(at, plan.indexOf(end, at + heading.length)); };
    const golden = [sectionOf("### Questions before approval", "\n### "), sectionOf("### Main scope", "\n### "),
      sectionOf("#### Section actions from replacing layers", "\n#### ")].join("\n");
    check("section host golden (CLI): with the record question answered the plan exits 0, and its questions, Main scope and inherited actions match the golden",
      () => planned.status === 0 && golden === read("section-host-plan.golden.md"),
      () => ({ status: planned.status, stderr: (planned.stderr || "").slice(0, 800), golden }));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
