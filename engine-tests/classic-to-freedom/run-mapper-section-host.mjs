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
import { inheritedSectionActions, defineNameOf } from "../../skills/classic-to-freedom-migration/engine/migrate.mjs";
import { parseSchema } from "../../skills/classic-to-freedom-migration/engine/engine.mjs";
import { checklistGroups, resolveVk, SECTION_KEY } from "../../skills/classic-to-freedom-migration/engine/designspec.mjs";
import { LIST_DECISION_KIND } from "../../skills/classic-to-freedom-migration/engine/mapper.mjs";
import { sectionRecordQuestion, PLAN_QUESTION_KINDS } from "../../skills/classic-to-freedom-migration/engine/plan-questions.mjs";
import { buildTaskSet, syncTaskDir, readMergedTaskDir } from "../../skills/classic-to-freedom-migration/engine/tasks.mjs";
import { readPlan } from "../../skills/classic-to-freedom-migration/engine/reads.mjs";
import { parseDecisionRecords } from "../../skills/classic-to-freedom-migration/engine/directives.mjs";

const RECORD_ID = "7d0c1b2e-4a35-4f6b-9a1e-2c3d4e5f6a7b";
const ENTITY_ROW_ID = "3e9f8a7b-6c5d-4e3f-8a2b-1c0d9e8f7a6b";
const SEED = [["CrtUIPlatform7x", "BaseDataView.js"], ["AcmeOverride", "BaseDataView_Folders.js"], ["CrtUIPlatform7x", "BaseSectionV2.js"],
  ["Vendor.GroupEdit", "BaseSectionV2_GroupEdit.js"], ["Vendor.Reload", "BaseSectionV2_Reload.js"], ["Vendor.Phone", "BaseSectionV2_Phone.js"]];

export function runSectionHostChecks({ check, runMigration, runMigrate, checklistOpts, CLEAN_SEED, FULL_SIGNALS, FULL_CONVENTIONS, FIX }) {
  const dir = path.join(FIX, "section-host");
  const files = new Map();
  const read = (f) => {
    if (!files.has(f)) files.set(f, fs.readFileSync(path.join(dir, f), "utf8"));
    return files.get(f);
  };
  const host = (extra = {}) => ({ resolved: true, mode: "section-host", formPage: "UsrMembership_FormPage", listPage: "UsrMembership_ListPage",
    code: "Membership", sectionRecords: [{ id: RECORD_ID, code: "Membership", package: "AcmeMembership", listPage: "Membership_ListPage", formPage: "Membership_FormPage" }],
    entityRow: { id: ENTITY_ROW_ID, package: "AcmeMembership" }, ...extra });
  const manifest = ({ sectionHost = host(), seed = SEED, behaviourIndex, planQuestions = [{ id: `section-record:${RECORD_ID}`, answer: "D1", choice: "new" }] } = {}) => ({
    entity: "Membership", targetPackage: "AcmeWork", seed: CLEAN_SEED, addRecordMiniPage: false,
    schemas: [{ pkg: "AcmeMembership", body: read("MembershipPage.js") }],
    entityColumns: { Number: { type: "Text", title: "Number" }, RenewalDate: { type: "Date", title: "Renewal date" } },
    section: { schemas: [{ pkg: "AcmeMembership", body: read("MembershipSection.js") }],
      seed: seed.map(([pkg, f]) => ({ pkg, body: f.startsWith("define(") ? f : read(f) })),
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
    () => byPkg("Vendor.Phone").actions.length === 0, () => byPkg("Vendor.Phone"));

  // A layer that does not parse is never dropped, and a broken or missing platform base never makes a replacing
  // layer the base.
  const BROKEN = (name) => `define("${name}", [], function() { return { methods: { x: function( } }; });`;
  const parsedSeed = (entries) => inheritedSectionActions(entries.map(([pkg, body]) => parseSchema(body, pkg)),
    entries.map(([, body]) => defineNameOf(body)));
  const brokenBase = parsedSeed([["CrtUIPlatform7x", BROKEN("BaseSectionV2")], ["Vendor.GroupEdit", read("BaseSectionV2_GroupEdit.js")]]);
  check("section host (actions): a platform base that does not parse is still the base — the replacing layer after it is read, not skipped",
    () => brokenBase.length === 1 && brokenBase[0].package === "Vendor.GroupEdit" && brokenBase[0].actions.length === 1 && !brokenBase[0].missingBase,
    () => brokenBase);
  const brokenReplacing = parsedSeed([["CrtUIPlatform7x", read("BaseSectionV2.js")], ["Vendor.Broken", BROKEN("BaseSectionV2")]]);
  check("section host (actions): a replacing layer that does not parse is an entry with no actions and the parse error, not a skip",
    () => brokenReplacing.length === 1 && brokenReplacing[0].schema === "BaseSectionV2" && brokenReplacing[0].package === "Vendor.Broken"
      && brokenReplacing[0].actions.length === 0 && /parse failed/.test(brokenReplacing[0].unread || ""),
    () => brokenReplacing);
  const noBase = parsedSeed([["Vendor.GroupEdit", read("BaseSectionV2_GroupEdit.js")], ["Vendor.Reload", read("BaseSectionV2_Reload.js")]]);
  check("section host (actions): with no platform base in the seed the first layer is read as a replacing layer and marked so",
    () => noBase.map((l) => `${l.package}:${l.actions.length}:${!!l.missingBase}`).join() === "Vendor.GroupEdit:1:true,Vendor.Reload:1:false",
    () => noBase);
  const unreadRun = runMigration(manifest({ seed: [...SEED, ["Vendor.Broken", BROKEN("BaseSectionV2")]] }));
  const tableOf = (plan) => plan.slice(plan.indexOf("#### Section actions from replacing layers"), plan.indexOf("#### Section actions from replacing layers") + 2200);
  check("section host (actions): an unreadable replacing layer reaches the plan as a row and a ⚠ Confirm question",
    () => /\| Vendor\.Broken \| BaseSectionV2 \| ⚠ layer NOT read: /.test(unreadRun.plan)
      && (unreadRun.listChangeSet.needsDecision || []).some((n) => n.kind === LIST_DECISION_KIND.inheritedAction && n.item === "Vendor.Broken · BaseSectionV2" && /could not be read/.test(n.reason)),
    () => tableOf(unreadRun.plan));
  const noBaseRun = runMigration(manifest({ seed: SEED.filter(([pkg, f]) => !(pkg === "CrtUIPlatform7x" && f === "BaseSectionV2.js")) }));
  check("section host (actions): the plan says when a base schema has no platform layer in the seed",
    () => /⚠ \*\*No platform base layer in `section\.seed` for:\*\* `BaseSectionV2`/.test(noBaseRun.plan),
    () => tableOf(noBaseRun.plan));

  const base = manifest();
  const r = runMigration(base);
  const opts = checklistOpts(base);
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
  const rebuildManifest = manifest({ sectionHost: host({ rebuildCard: true }) });
  const rebuilt = runMigration(rebuildManifest);
  const rebuiltGroups = checklistGroups(rebuilt, checklistOpts(rebuildManifest));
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
      && q.question.endsWith("register a new section record (the default, recommended)?"),
    () => q);
  const unasked = runMigration(manifest({ planQuestions: null }));
  check("section host (record): unanswered, the question keeps the plan from approval",
    () => unasked.planQuestions.open.join() === `section-record:${RECORD_ID}`, () => unasked.planQuestions);
  const unknown = runMigration(manifest({ planQuestions: [{ id: "section-record:00000000-0000-0000-0000-000000000000", answer: "D1", choice: "new" }] }));
  check("section host (record): an answer to a record the plan does not list is refused — only the engine raises these questions",
    () => unknown.planQuestions.issues.some((x) => /no section record in `placement\.sectionHost\.sectionRecords`/.test(x.problem)),
    () => unknown.planQuestions.issues);
  const reuseUnlisted = runMigration(manifest({ sectionHost: host({ reuseSectionRecord: "11111111-2222-3333-4444-555555555555" }) }));
  check("section host (record): re-pointing a record the plan does not list is a placement issue",
    () => reuseUnlisted.placementBlockers.some((x) => /reuseSectionRecord '11111111-2222-3333-4444-555555555555' is not one of sectionHost\.sectionRecords/.test(x)),
    () => reuseUnlisted.placementBlockers);
  // The recorded answer decides: the user's `choice` is what the plan reads, never a manifest field on its own.
  const answered = (choice) => [{ id: `section-record:${RECORD_ID}`, answer: "D1", ...(choice ? { choice } : {}) }];
  const problemsOf = (run) => run.planQuestions.issues.map((x) => x.problem).join(" | ");
  check("section host (record): an answer to the record question must name the option chosen, `new` or `reuse`",
    () => /needs the option the user chose: `choice` `new` or `reuse`/.test(problemsOf(runMigration(manifest({ planQuestions: answered(null) }))))
      && /`choice` must be `new` or `reuse` \(got `maybe`\)/.test(problemsOf(runMigration(manifest({ planQuestions: answered("maybe") })))),
    () => problemsOf(runMigration(manifest({ planQuestions: answered(null) }))));
  const newButReuse = runMigration(manifest({ sectionHost: host({ reuseSectionRecord: RECORD_ID }) }));
  check("section host (record): a re-point the user did not choose is refused — the answer is `new`, so the plan registers a new record",
    () => newButReuse.placementBlockers.some((x) => /reuseSectionRecord '7d0c1b2e-4a35-4f6b-9a1e-2c3d4e5f6a7b' is not what the user chose/.test(x))
      && /\| Section registration \| a NEW section record in `AcmeWork` \|/.test(newButReuse.plan),
    () => newButReuse.placementBlockers);
  const reuseManifest = manifest({ planQuestions: answered("reuse") });
  const reused = runMigration(reuseManifest);
  const reusedRows = checklistGroups(reused, checklistOpts(reuseManifest))
    .filter((g) => g.pageKey === SECTION_KEY).flatMap((g) => g.rows);
  check("section host (record): re-pointing a listed record is said in the plan and the registration row, with the question that allows it",
    () => /\| Section registration \| the existing section record `7d0c1b2e-4a35-4f6b-9a1e-2c3d4e5f6a7b` \(package AcmeMembership\) re-pointed — the user's answer to `section-record:7d0c1b2e-4a35-4f6b-9a1e-2c3d4e5f6a7b` \|/.test(reused.plan)
      && /^The existing section record .* — the user's answer to `section-record:/.test(reusedRows[0]?.label || ""),
    () => reusedRows);
  const noRecords = runMigration(manifest({ sectionHost: host({ sectionRecords: undefined }) }));
  check("section host (record): the read of the object's section records is required — an empty list is an answer, a missing one is not",
    () => noRecords.placementBlockers.some((x) => /sectionHost\.sectionRecords is not a list/.test(x))
      && runMigration(manifest({ sectionHost: host({ sectionRecords: [] }), planQuestions: null })).placementBlockers.length === 0,
    () => noRecords.placementBlockers);

  // A record no data binding carries has an unknown owner: a package installed on another site may bind it.
  const ORPHAN_ID = "5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d";
  const orphan = { id: ORPHAN_ID, code: "Membership", package: null, createdOn: "2026-03-02 09:15", createdDuring: "during the install of the customer's packages",
    listPage: "Membership_ListPage (no schema on this stand)", formPage: "Membership_FormPage (no schema on this stand)" };
  const orphanQ = sectionRecordQuestion(orphan, { listPage: "UsrMembership_ListPage", formPage: "UsrMembership_FormPage", targetPackage: "AcmeWork" });
  check("section host (owner unknown): the question says no binding carries the record, names its creation and its pages, warns of two packages and recommends a new record",
    () => /is carried by no data binding on this stand, so its owner is unknown — a package installed on another site may bind it \(it was created 2026-03-02 09:15, during the install of the customer's packages\) and opens Membership_ListPage \(no schema on this stand\)/.test(orphanQ.question)
      && /two packages carry one menu record/.test(orphanQ.question) && orphanQ.question.endsWith("(the default, recommended)?")
      && !/package (none|\?)/.test(orphanQ.question),
    () => orphanQ);
  const orphanUnread = sectionRecordQuestion({ ...orphan, createdOn: null, createdDuring: undefined }, {});
  check("section host (owner unknown): a creation date that could not be read is said so, not left out",
    () => /owner is unknown — a package installed on another site may bind it \(its creation date was not read\)/.test(orphanUnread.question), () => orphanUnread);
  const orphanRun = runMigration(manifest({ sectionHost: host({ sectionRecords: [orphan] }), planQuestions: [{ id: `section-record:${ORPHAN_ID}`, answer: "D1", choice: "new" }] }));
  check("section host (owner unknown): the plan names the record as owner unknown and never as belonging to no package",
    () => orphanRun.placementBlockers.length === 0
      && /`5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d` \(owner unknown — no data binding on this stand carries it\) are not re-pointed or re-bound/.test(orphanRun.plan)
      && !/package none/i.test(orphanRun.plan),
    () => orphanRun.placementBlockers);
  const blockersOf = (rec, extra = {}) => runMigration(manifest({ sectionHost: host({ sectionRecords: [rec], ...extra }), planQuestions: null })).placementBlockers.join(" | ");
  check("section host (owner unknown): a package that says there is none is refused — a record no binding carries is `package: null` with its creation",
    () => /sectionRecords\[0\]\.package is 'none' — a row no data binding carries has `package: null`/.test(blockersOf({ ...orphan, package: "none" }))
      && /sectionRecords\[0\]\.package is 'stand-only row, no data binding'/.test(blockersOf({ ...orphan, package: "stand-only row, no data binding" }))
      && /sectionRecords\[0\]\.package is 'no data binding'/.test(blockersOf({ ...orphan, package: "no data binding" }))
      && /sectionRecords\[0\]\.package is 'none \(orphan\)'/.test(blockersOf({ ...orphan, package: "none (orphan)" }))
      && !/package is/.test(blockersOf({ ...orphan, package: "NoneSuch" }))
      && /is carried by no data binding \(`package: null`\) but has no `createdOn`/.test(blockersOf({ ...orphan, createdOn: undefined })),
    () => blockersOf({ ...orphan, package: "none" }));
  check("section host (owner unknown): a page named only by its UId is refused — the question names pages",
    () => /sectionRecords\[0\]\.listPage is a bare UId/.test(blockersOf({ ...orphan, listPage: "0f1e2d3c-4b5a-4697-8877-665544332211" })),
    () => blockersOf({ ...orphan, listPage: "0f1e2d3c-4b5a-4697-8877-665544332211" }));
  check("section host (owner unknown, anti-vacuity): a record a package's binding carries keeps its known owner and raises no placement issue",
    () => blockersOf({ id: RECORD_ID, package: "AcmeMembership", listPage: "Membership_ListPage", formPage: "Membership_FormPage" }) === "",
    () => blockersOf({ id: RECORD_ID, package: "AcmeMembership" }));

  // A re-point needs the user's own answer about that record.
  const USER_DECIDED = "- Decided by: user\n";
  const answerRecords = (lines, decidedBy = USER_DECIDED) => parseDecisionRecords(`# Membership — decisions\n\n## D1 — The existing section record\n- Kind: answer\n${decidedBy}${lines}`);
  const reuseProblems = (lines, choice = "reuse", decidedBy = USER_DECIDED) => problemsOf(runMigration(manifest({ planQuestions: answered(choice) }), { decisions: new Map([["D1", "The existing section record"]]), decisionRecords: answerRecords(lines, decidedBy) }));
  const VIA = `- Via: session "Rerun orchestrator", answer book row 1a\n`;
  const ASKED = `- Asked: Re-point section record ${RECORD_ID}, or register a new one?\n`;
  const relayed = reuseProblems(`${VIA}${ASKED}- Quote: "1a."\n`);
  check("section host (reuse): an answer relayed through another session or an answer book never re-points a record",
    () => /`D1` reached this run through `Via: session "Rerun orchestrator", answer book row 1a` — re-pointing an existing section record needs the user's own answer/.test(relayed),
    () => relayed);
  const NOT_OWN = /`D\d` is not the user's own (recorded )?answer/;
  const askedOnly = reuseProblems(ASKED, "reuse", "");
  const viaAskedOnly = reuseProblems(`${VIA}${ASKED}`, "reuse", "");
  const unread = problemsOf(runMigration(manifest({ planQuestions: answered("reuse") }), { decisionsOptional: true }));
  const unknownRef = problemsOf(runMigration(manifest({ planQuestions: [{ id: `section-record:${RECORD_ID}`, answer: "D2", choice: "reuse" }] }),
    { decisions: new Map([["D1", "The existing section record"], ["D2", "Another entry"]]), decisionRecords: answerRecords(`${ASKED}- Quote: "Re-point it."\n`) }));
  check("section host (reuse): an answer with no `Decided by:` or `Quote:`, provenance that was not read, or a D-ref with no provenance never re-points a record",
    () => NOT_OWN.test(askedOnly) && NOT_OWN.test(viaAskedOnly) && NOT_OWN.test(unknownRef)
      && /`D1` is not the user's own recorded answer — re-pointing an existing section record needs `Decided by: user` with the `Quote:` of their words/.test(unread),
    () => ({ askedOnly, viaAskedOnly, unread, unknownRef }));
  const unnamed = reuseProblems(`- Asked: Re-point the stale menu record, or register a new one?\n- Quote: "Re-point it."\n`);
  check("section host (reuse): an answer that names no record never re-points one",
    () => /`D1` does not name the section record 7d0c1b2e-4a35-4f6b-9a1e-2c3d4e5f6a7b/.test(unnamed), () => unnamed);
  const ownWords = reuseProblems(`- Asked: Re-point section record ${RECORD_ID.slice(0, 8)}…, or register a new one?\n- Quote: "Re-point it."\n`);
  const USER_RELAY = "- Via: user session local_0123, the user's answer relayed to the build session\n";
  const relayedNew = reuseProblems(`${USER_RELAY}${ASKED}- Quote: "2a."\n`, "new");
  const relayedReuse = reuseProblems(`${USER_RELAY}${ASKED}- Quote: "1a."\n`);
  const answerBookNew = reuseProblems(`${VIA}${ASKED}- Quote: "2a."\n`, "new");
  check("section host (reuse, anti-vacuity): the user's own answer naming the record re-points it, and the user's relayed answer choosing a new record is accepted",
    () => ownWords === "" && relayedNew === "", () => [ownWords, relayedNew]);
  check("section host (reuse): the user's relayed answer still never re-points a record, and an answer book choosing a new record is a stand-in's answer, not the user's",
    () => /`D1` reached this run through `Via: user session local_0123/.test(relayedReuse) && NOT_OWN.test(answerBookNew),
    () => [relayedReuse, answerBookNew]);

  // A row another package's binding carries is never bound again into the target package.
  const bindingRow = (m) => checklistGroups(runMigration(m), checklistOpts(m)).filter((g) => g.pageKey === SECTION_KEY).flatMap((g) => g.rows)
    .find((x) => x.deliverableId === "section:binding");
  const owned = bindingRow(manifest());
  check("section host (binding): the entity row another package binds stays there, and the target package depends on it",
    () => (owned?.label || "").startsWith("The section record travels in a data binding of `AcmeWork`; its entity row `3e9f8a7b-6c5d-4e3f-8a2b-1c0d9e8f7a6b` stays in the binding of `AcmeMembership` (not bound again — `AcmeWork` depends on `AcmeMembership`)")
      && owned?.vk?.boundRows === true,
    () => owned);
  const TRAVELS = "The section record travels in a data binding of `AcmeWork`; with its entity row";
  const unboundRow = bindingRow(manifest({ sectionHost: host({ entityRow: { id: ENTITY_ROW_ID, package: null } }) }));
  const noRow = bindingRow(manifest({ sectionHost: host({ entityRow: null }) }));
  const targetRow = bindingRow(manifest({ sectionHost: host({ entityRow: { id: ENTITY_ROW_ID, package: "AcmeWork" } }) }));
  check("section host (binding, anti-vacuity): an entity row no binding carries, one the target package binds, or none at all, travels with the record in the target package",
    () => (unboundRow?.label || "").startsWith(`${TRAVELS} \`${ENTITY_ROW_ID}\`;`)
      && (noRow?.label || "").startsWith(`${TRAVELS};`)
      && (targetRow?.label || "").startsWith(`${TRAVELS} \`${ENTITY_ROW_ID}\`;`)
      && !/depends on/.test(targetRow?.label || ""),
    () => [unboundRow?.label, noRow?.label, targetRow?.label]);
  const reusedBinding = bindingRow(reuseManifest);
  check("section host (binding): a re-pointed record another package binds stays in that package's binding",
    () => (reusedBinding?.label || "").startsWith(`The re-pointed section record \`${RECORD_ID}\` stays in the binding of \`AcmeMembership\` (not bound again — \`AcmeWork\` depends on \`AcmeMembership\`)`),
    () => reusedBinding);
  const missingRow = blockersOf({ id: RECORD_ID, package: "AcmeMembership" }, { entityRow: undefined });
  const partialRow = blockersOf({ id: RECORD_ID, package: "AcmeMembership" }, { entityRow: { id: ENTITY_ROW_ID } });
  check("section host (binding): the object's entity row is read before the plan — a missing read is a placement issue, `null` is an answer",
    () => /sectionHost\.entityRow is not recorded/.test(missingRow) && /entityRow needs `id` and `package`/.test(partialRow)
      && blockersOf({ id: RECORD_ID, package: "AcmeMembership" }, { entityRow: null }) === ""
      && /sectionHost\.entityRow\.package is 'none'/.test(blockersOf({ id: RECORD_ID, package: "AcmeMembership" }, { entityRow: { id: ENTITY_ROW_ID, package: "none" } })),
    () => [missingRow, partialRow]);
  const bindingVerdict = (v) => resolveVk(owned.vk, { root: { reachability: { sectionBinding: v } } });
  const bindingRead = readPlan(runMigration(manifest()), checklistOpts(manifest())).reads.find((x) => x.reachabilityKey === "sectionBinding");
  check("section host (binding): the read plan asks for the bound rows with the other packages that bind each, not a flag",
    () => /the ROWS, not a flag/.test(bindingRead?.what || "") && /"alsoBoundBy"/.test(bindingRead?.what || ""),
    () => bindingRead);
  const shared = bindingVerdict({ rows: [{ schema: "SysModule", id: "a1b2c3d4", alsoBoundBy: [] }, { schema: "SysModuleEntity", id: ENTITY_ROW_ID, alsoBoundBy: ["AcmeMembership"] }] });
  check("section host (binding): a row the target package binds that another package binds too is ❌, naming the row and the package",
    () => shared[0] === "❌ MISSING" && /two packages carry one row: SysModuleEntity `3e9f8a7b-6c5d-4e3f-8a2b-1c0d9e8f7a6b` \(also `AcmeMembership`\)/.test(shared[1]),
    () => shared);
  check("section host (binding): `true` cannot tell one package from two and is not acceptance; rows bound by no other package are ✅",
    () => bindingVerdict(true)[0] === "⚠ verify" && bindingVerdict(false)[0] === "❌ MISSING" && bindingVerdict({ rows: [] })[0] === "⚠ verify"
      && bindingVerdict({ rows: [{ schema: "SysModule", id: "a1b2c3d4" }] })[0] === "⚠ verify"
      && bindingVerdict({ rows: [{ schema: "SysModule", id: "a1b2c3d4", alsoBoundBy: [] }] })[0] === "✅ Done",
    () => [bindingVerdict(true), bindingVerdict({ rows: [{ schema: "SysModule", id: "a1b2c3d4", alsoBoundBy: [] }] })]);

  // AC-5 — a behaviour-index key resolves with or without the root page's prefix.
  const answer = { trigger: "click", from: "RenewButton", card: "C1", ac: ["AC-1"] };
  const prefixed = runMigration(manifest({ behaviourIndex: { "MembershipPage::onRenewClick": answer, "OtherPage::onRenewClick": answer } }));
  const plain = runMigration(manifest({ behaviourIndex: { onRenewClick: answer } }));
  const other = runMigration(manifest({ behaviourIndex: { "OtherPage::onRenewClick": answer } }));
  check("section host (behaviour index): a key with the root page's prefix fills the root row exactly as the bare key does",
    () => prefixed.behaviourIndex.described.join() === "onRenewClick" && prefixed.behaviourIndex.unmatched.join() === "OtherPage::onRenewClick"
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
      && set.tasks.filter((t) => t !== registrationTask).every((t) => !(t.rows || []).some((x) => (x.deliverableId || "").startsWith("section:"))),
    () => set.tasks.map((t) => [t.id, t.artifact, t.dependsOn]));
  check("section host (tasks): the registration waits for the list page's build",
    () => !!listWriter && registrationTask?.dependsOn.includes(listWriter.id),
    () => set.tasks.map((t) => [t.id, t.artifact, t.dependsOn]));

  // The default budget collapses a small run into one build task; the registration stays a task of its own behind it.
  // The rebuilt card gives the run two page writers, so there is something to collapse.
  const small = buildTaskSet(rebuilt, checklistOpts(rebuildManifest));
  const smallRegistration = small.tasks.find((t) => t.artifact === `page:${SECTION_KEY}`);
  const whole = small.tasks.find((t) => t.artifact === "whole");
  check("section host (tasks): on the default budget the run collapses, the registration is not folded in, and it waits for the whole-run task",
    () => !!whole && !!smallRegistration && smallRegistration.dependsOn.includes(whole.id)
      && !(whole.rows || []).some((x) => (x.deliverableId || "").startsWith("section:")),
    () => small.tasks.map((t) => [t.id, t.artifact, t.dependsOn]));
  // The task folder read back merged keeps the same dependency.
  const taskDir = fs.mkdtempSync(path.join(os.tmpdir(), "section-host-tasks-"));
  try {
    const cutOpts = { ...opts, taskBudget: { run: 0 } };
    syncTaskDir(taskDir, r, cutOpts);
    const merged = readMergedTaskDir(taskDir, r, cutOpts).tasks;
    const mergedRegistration = merged.find((t) => t.artifact === `page:${SECTION_KEY}`);
    const mergedList = merged.find((t) => t.artifact === "page:list");
    check("section host (tasks): read back from the task folder, the registration still waits for the list page's build",
      () => !!mergedList && !!mergedRegistration && mergedRegistration.dependsOn.includes(mergedList.id),
      () => merged.map((t) => [t.id, t.artifact, t.dependsOn]));
  } finally { fs.rmSync(taskDir, { recursive: true, force: true }); }

  // A run-scoped directive reaches the pages, never the registration: the section record is no page to follow it on.
  const directive = parseDecisionRecords(`${read("decisions.md")}
## D2 — Keep the Classic field order
- Kind: directive
- Decided by: user
- Scope: run
- Quote: "Keep the fields in the Classic order."
- Expectation: every built page shows its fields in the Classic order
`);
  const directed = runMigration(manifest(), { decisionRecords: directive });
  const directedGroups = checklistGroups(directed, checklistOpts(manifest(), { decisionRecords: directive }));
  check("section host (directives): a run-scoped directive adds rows to the list page and none to the section registration",
    () => directedGroups.filter((g) => g.pageKey === SECTION_KEY).flatMap((g) => g.rows).map((x) => x.deliverableId).join() === "section:record,section:binding,section:card"
      && directedGroups.some((g) => g.pageKey === "list" && g.rows.some((x) => x.directive?.id === "D2")),
    () => directedGroups.map((g) => `${g.pageKey}|${g.title}|${g.rows.map((x) => x.deliverableId).join(",")}`));

  // A reused card that writes data when it opens is still asked about: a browser check may open it as a new record.
  const writingCard = runMigration({ ...manifest(), schemas: [{ pkg: "AcmeMembership", body: read("MembershipPage.js")
    .replace("methods: {", "methods: {\n\t\t\tonEntityInitialized: function() {\n\t\t\t\tthis.callParent(arguments);\n\t\t\t\tTerrasoft.SysSettings.postSysSettingsValue(\"UsrMembershipLastNumber\", 1);\n\t\t\t},") }] });
  check("section host (card): a reused card that writes data when it opens still raises its data-on-open question",
    () => writingCard.planQuestions.open.includes("data-on-open:main"), () => writingCard.planQuestions);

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
    // Both choices through the CLI: a `new` answer with a re-point in the manifest stops the plan; a `reuse` answer
    // the user gave re-points the record.
    const planWith = (m) => {
      const out = path.join(tmp, "choice-plan.md");
      const res = runMigrate(["-", "--plan", "--out", out], { input: JSON.stringify(m) });
      return { status: res.status, stderr: res.stderr || "", plan: fs.existsSync(out) ? fs.readFileSync(out, "utf8") : "" };
    };
    const refused = planWith(manifest({ sectionHost: host({ reuseSectionRecord: RECORD_ID }) }));
    check("section host (CLI): the user chose a new record and the manifest re-points the existing one — the plan exits 2 and names the mismatch",
      () => refused.status === 2 && /reuseSectionRecord '7d0c1b2e-4a35-4f6b-9a1e-2c3d4e5f6a7b' is not what the user chose/.test(refused.stderr + refused.plan),
      () => ({ status: refused.status, stderr: refused.stderr.slice(0, 800) }));
    fs.appendFileSync(path.join(tmp, "decisions.md"), `
## D2 — The existing section record is re-pointed
- Kind: answer
- Decided by: user
- Asked: Re-point section record ${RECORD_ID}, or register a new one?
- Quote: "Re-point it."
- Decision: ${RECORD_ID} opens the new list page and the card.
`);
    // D1, the answer D2 replaced, now closes nothing: listed so the plan's decision coverage check (and the cut's) holds.
    const accepted = planWith({ ...manifest({ planQuestions: [{ id: `section-record:${RECORD_ID}`, answer: "D2", choice: "reuse" }] }),
      decisionsWithoutDeliverable: ["D1"] });
    check("section host (CLI): the user chose to re-point the record — the plan exits 0, re-points it, and the answer cell names the choice",
      () => accepted.status === 0 && /\| Section registration \| the existing section record `7d0c1b2e-4a35-4f6b-9a1e-2c3d4e5f6a7b` \(package AcmeMembership\) re-pointed/.test(accepted.plan)
        && /\| D2 — re-point this record \|/.test(accepted.plan),
      () => ({ status: accepted.status, stderr: accepted.stderr.slice(0, 800) }));
    // A section record no binding carries, created while the customer's packages were installed, with the object's
    // entity row bound by the customer's package; the re-point was answered through an answer book.
    const ownerDir = path.join(tmp, "owner-unknown");
    fs.mkdirSync(ownerDir);
    const orphanHost = host({ sectionRecords: [orphan], entityRow: { id: ENTITY_ROW_ID, package: "AcmeMembership" } });
    const ownerDecisions = (lines, decidedBy = "- Decided by: user\n") => fs.writeFileSync(path.join(ownerDir, "decisions.md"), `# Membership — decisions

## D1 — The section record of unknown owner
- Kind: answer
${decidedBy}${lines}`);
    const ownerPlan = (choice) => {
      const out = path.join(ownerDir, "plan.md");
      fs.rmSync(out, { force: true });
      const res = runMigrate(["-", "--plan", "--out", out], { input: JSON.stringify(manifest({ sectionHost: orphanHost,
        planQuestions: [{ id: `section-record:${ORPHAN_ID}`, answer: "D1", choice }] })) });
      return { status: res.status, stderr: res.stderr || "", plan: fs.existsSync(out) ? fs.readFileSync(out, "utf8") : "" };
    };
    ownerDecisions(`- Via: session "Rerun orchestrator", answer book row 1a
- Asked: The stale menu record ${ORPHAN_ID}: re-point it, or create another new menu record?
- Quote: "1a — register the section like the other one."
`);
    const proxyReuse = ownerPlan("reuse");
    check("section host golden (owner unknown, CLI): a re-point answered through an answer book stops the plan and names the relay",
      () => proxyReuse.status === 2 && /reached this run through `Via: session "Rerun orchestrator", answer book row 1a`/.test(proxyReuse.stderr + proxyReuse.plan),
      () => ({ status: proxyReuse.status, stderr: proxyReuse.stderr.slice(0, 800) }));
    ownerDecisions(`- Via: session "Rerun orchestrator", answer book row 1a
- Asked: The stale menu record ${ORPHAN_ID}: re-point it, or create another new menu record?
`, "");
    const bareReuse = ownerPlan("reuse");
    ownerDecisions(`- Asked: The section record ${ORPHAN_ID} is carried by no data binding on this stand. Re-point it, or register a new section record?
`, "");
    const askedReuse = ownerPlan("reuse");
    check("section host golden (owner unknown, CLI): a re-point whose answer has `Via:` or `Asked:` but no `Decided by:` or `Quote:` stops the plan",
      () => bareReuse.status === 2 && /`D1` is not the user's own answer/.test(bareReuse.stderr + bareReuse.plan)
        && askedReuse.status === 2 && /`D1` is not the user's own answer/.test(askedReuse.stderr + askedReuse.plan),
      () => [bareReuse, askedReuse].map((r) => ({ status: r.status, stderr: r.stderr.slice(0, 800) })));
    ownerDecisions(`- Asked: The section record ${ORPHAN_ID} is carried by no data binding on this stand. Re-point it, or register a new section record?
- Quote: "Register a new one."
- Decision: A new section record is registered in AcmeWork; ${ORPHAN_ID} is not changed.
`);
    const ownerNew = ownerPlan("new");
    const ownerSection = (heading) => { const at = ownerNew.plan.indexOf(heading); return at < 0 ? "" : ownerNew.plan.slice(at, ownerNew.plan.indexOf("\n### ", at + heading.length)); };
    const ownerGolden = [ownerSection("### Questions before approval"), ownerSection("### Main scope")].join("\n");
    check("section host golden (owner unknown, CLI): the user's new record plans, and its question and Main scope match the golden",
      () => ownerNew.status === 0 && ownerGolden === read("section-host-owner-unknown-plan.golden.md"),
      () => ({ status: ownerNew.status, stderr: ownerNew.stderr.slice(0, 800), ownerGolden }));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
