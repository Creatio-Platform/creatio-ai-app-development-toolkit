// PRE-CONFIGURED PROCESS PAGES. A business process opens such a page as a step; the Classic template chain decides
// which button completes the step and which only closes the page, while in Freedom UI the process element decides it.
// These checks hold the profile end to end: detection from the seed chain, a plan with no section, list page or
// primary data source, the button mapping (page handler, process element `Buttons`, template default), the mapper's
// requests, and the `--verify` rows for the buttons, the way out, the re-pointed steps and the stand check.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assembleBuilt, PROCESS_FILE } from "../engine/assemble.mjs";
import { buildTaskSet, buildTaskSetFromSplit, renderTaskIndex } from "../engine/tasks.mjs";
import { checklistGroups, pageTitleOf } from "../engine/designspec.mjs";
import { processTemplateOfManifest, processButtonsOf, processStepsIssues, PROCESS_BEHAVIOUR, PROCESS_TEMPLATES }
  from "../engine/process-page.mjs";

export function runProcessPageChecks({ check, runMigration, runMigrate, renderVerify, checklistOpts, CLEAN_SEED, FULL_PLANMETA, FULL_PLACEMENT,
  FULL_CONVENTIONS, FIX }) {
  const dir = path.join(FIX, "process-page");
  const body = (f) => fs.readFileSync(path.join(dir, f), "utf8");
  const PAGE = body("UsrDeliveryCheckPage.js");
  const SAVE = "Button-be6148b819154a0791eaee8f1635d859";
  const CANCEL = "Button-340d4888d1c244b4b1096eb51e8072f2";
  const processSeed = [...CLEAN_SEED, { pkg: "CrtUIPlatform7x", body: body("BasePageV2_skeleton.js") },
    { pkg: "CrtWizards7x", body: body("BasePageProcessTemplate.js") }, { pkg: "UsrCustom", body: body("BasePageProcessTemplate_custom.js") }];
  const STEP = { process: "UsrDeliveryProcess", element: "CheckDelivery", caption: "Check the delivery", consent: "approved",
    container: "process", versionState: "active", writable: true, resultBranches: false, conditions: [], timerStart: false, readsParameters: false };
  const manifest = (extra = {}, page = PAGE) => ({
    entity: "", seed: processSeed, schemas: [{ pkg: "UsrDelivery", body: page }],
    entityColumns: { UsrOrderParam: { type: "Lookup", ref: "Order", title: "Order" } },
    resources: { SaveDataButtonCaption: "Save", CancelButtonCaption: "Cancel" },
    processPage: { stepsResolved: true, evidence: "the user named one process", steps: [STEP] }, ...extra,
  });
  const run = runMigration(manifest());
  const opts = checklistOpts(manifest());

  // AC 1 — detection reads the seed chain; an empty entitySchemaName alone is not a process page.
  check("process page: a seed chain that defines BasePageProcessTemplate is a process page, named after its own schema",
    () => run.processPage?.template === "BasePageProcessTemplate" && run.processPage.pageName === "UsrDeliveryCheckPage" && opts.processPage === true,
    () => run.processPage);
  check("process page: each of the four process templates is recognised; a define() of another name is not",
    () => PROCESS_TEMPLATES.every((t) => processTemplateOfManifest({ seed: [{ body: `define("${t}", [], function() { return {}; });` }] }) === t)
      && processTemplateOfManifest({ seed: [{ body: 'define("BasePageProcessTemplateStructure", [], function() {});' },
        { body: '// define("BasePageProcessTemplate", [], function() {});\ndefine("BasePageV2", [], function() {});' }] }) === null);
  // A seed given as files: the migration reads it through the manifest's base directory, and the plan options
  // computed afterwards for the same manifest give the same answer.
  const fileManifest = { ...manifest(), seed: [...CLEAN_SEED, { pkg: "CrtUIPlatform7x", file: "BasePageV2_skeleton.js" },
    { pkg: "CrtWizards7x", file: "BasePageProcessTemplate.js" }] };
  const fileRun = runMigration(fileManifest, { baseDir: dir });
  check("process page: a file-based seed is a process page in the run and in the plan options alike",
    () => fileRun.processPage?.template === "BasePageProcessTemplate" && checklistOpts(fileManifest).processPage === true
      && !/\(list page\)/.test(fileRun.plan) && fileRun.signalsMissing.length === 0,
    () => [fileRun.processPage?.template, checklistOpts(fileManifest).processPage]);
  const plain = runMigration({ entity: "", seed: CLEAN_SEED, schemas: [{ pkg: "P", body: 'define("UsrNoObjectPage",[],function(){return{entitySchemaName:"",diff:[]};});' }] });
  check("process page: a page with an empty entitySchemaName and no process template keeps the record-page plan (list page row, section signals)",
    () => plain.processPage === null && /\(list page\)/.test(plain.plan) && plain.signalsMissing.length > 0);

  // AC 2 — no list page, no mini page, no primary data source; page parameters keep their Classic names.
  check("process page: the plan has no list-page row, no section-schema FILL and no section signals to resolve",
    () => !/\(list page\)/.test(run.plan) && !run.planMetaMissing.includes("sectionSchema") && run.signalsMissing.length === 0
      && /\| UsrDeliveryCheckPage \(process page\) \|/.test(run.plan) && /not applicable — a process page has no section/.test(run.plan),
    () => run.plan.split("\n").filter((l) => /Main scope|list page|process page/.test(l)));
  check("process page: the Plan-vs-Done Pages group has no list-page row",
    () => !/List page →/.test(run.checklist) && /Form page →/.test(run.checklist), () => run.checklist.split("\n").filter((l) => /page →/.test(l)));
  check("process page: placement asks only for an editable target package — nothing hosts a process page",
    () => opts.placementKeys.join() === "targetPackageEditable" && run.placementBlockers.length === 1
      && run.placementBlockers[0].includes("placement.targetPackageEditable not resolved"),
    () => run.placementBlockers);
  check("process page: a field binds a page parameter under its Classic name, never a primary data source column",
    () => /\| Order \| Lookup \(Order\) \| page parameter UsrOrderParam \|/.test(run.plan) && !/PDS\.UsrOrderParam/.test(run.plan));

  // AC 3 — each Classic process button: its behaviour, where it was read and its Freedom mapping.
  check("process page: Save and the custom Cancel are planned with their Classic behaviour, the page handler as source, and their Freedom mapping",
    () => /\| Save \(`Button-be6148b819154a0791eaee8f1635d859`\) \| `SaveData` \| validates, saves the parameters, completes the step \| page handler \| the template's `SaveButton`; selected as completing in the process element, `validate: true` \|/.test(run.plan)
      && /\| Cancel \(`Button-340d4888d1c244b4b1096eb51e8072f2`\) \| `Cancel` \| completes the step WITHOUT saving; the tag is the result \| page handler \| `Button-340d4888d1c244b4b1096eb51e8072f2` with no `clicked` request; selected as completing in the process element, `validate: false` \|/.test(run.plan),
    () => run.plan.split("\n").filter((l) => l.includes("Button-")));
  check("process page: the Classic Close the page removed is not planned as a button",
    () => !run.processPage.buttons.some((b) => b.classic === "Button-3a8ac667899d4aa68021a07eb1c7c49c"));
  const actionItem = (tag) => ({ name: "UsrAction", itemType: 5, handlers: { click: "onProcessActionButtonClick" }, tag, caption: "Act" });
  const [byElement] = processButtonsOf([actionItem("Approve")], [{ buttons: [{ tag: "Approve", performClosePage: true, performSaveData: true }] }]);
  const [noSave] = processButtonsOf([actionItem("Reject")], [{ buttons: [{ tag: "Reject", performClosePage: true }] }]);
  const [closeDefault] = processButtonsOf([actionItem("ClosePage")], []);
  const [saveDefault] = processButtonsOf([actionItem("SaveData")], []);
  const [conflict] = processButtonsOf([actionItem("Approve")], [{ buttons: [{ tag: "Approve", performClosePage: true }] }, { buttons: [{ tag: "Approve", performClosePage: false }] }]);
  check("process page: onProcessActionButtonClick follows the element's Buttons — close+save completes with save, close alone completes without",
    () => byElement.behaviour === PROCESS_BEHAVIOUR.COMPLETE_SAVE && byElement.source === "element"
      && noSave.behaviour === PROCESS_BEHAVIOUR.COMPLETE_NO_SAVE && noSave.source === "element");
  check("process page: with no element read, SaveData completes and every other tag only closes the page — marked as the template default",
    () => saveDefault.behaviour === PROCESS_BEHAVIOUR.COMPLETE_SAVE && closeDefault.behaviour === PROCESS_BEHAVIOUR.CLOSE_OPEN
      && closeDefault.source === "page-default" && saveDefault.source === "page-default");
  const sourceOf = (steps) => processButtonsOf([actionItem("ClosePage")], steps)[0].source;
  check("process page: a button the read elements do not name is a plain default; with one element not read the warning stays",
    () => sourceOf([{ buttons: [{ tag: "Approve" }] }]) === "element-default" && sourceOf([{ buttons: [] }]) === "element-default"
      && sourceOf([{ buttons: [] }, { buttons: null }]) === "page-default");
  check("process page: steps whose Buttons entries differ for a tag keep one behaviour per step",
    () => conflict.source === "element-per-step" && conflict.perStep.map((p) => p.behaviour).join() === "complete-no-save,close-open");

  // The mapper: a process button gets no generated request handler.
  check("process page: the custom Cancel is built with no request and no `usr.` handler on the worklist",
    () => !(run.changeSet.requestHandlers || []).some((h) => h.element === CANCEL)
      && run.changeSet.tableElements.some((e) => e.classic === CANCEL && e.request === null && e.process === PROCESS_BEHAVIOUR.COMPLETE_NO_SAVE),
    () => [run.changeSet.requestHandlers, run.changeSet.tableElements]);
  const closePage = PAGE.replace('"tag": "Cancel"', '"tag": "ClosePage"').replace('"bindTo": "onCancelProcessElementClick"', '"bindTo": "onProcessActionButtonClick"');
  const closeRun = runMigration(manifest({}, closePage));
  check("process page: a button that only closes the page is built with crt.ClosePageRequest",
    () => closeRun.changeSet.tableElements.some((e) => e.classic === CANCEL && e.request === "crt.ClosePageRequest" && e.process === PROCESS_BEHAVIOUR.CLOSE_OPEN),
    () => closeRun.changeSet.tableElements);

  // AC 6 — the steps that open the page are part of the plan.
  const unasked = runMigration(manifest({ processPage: undefined }));
  check("process page: a plan without the recorded process steps is incomplete and says what to ask",
    () => unasked.processPageBlockers.length === 1 && /PLAN INCOMPLETE — process steps not recorded/.test(unasked.plan)
      && /describe-business-process/.test(unasked.plan),
    () => unasked.processPageBlockers);
  check("process page: a step without its element is refused; an empty list the user gave is a valid answer",
    () => processStepsIssues({ processPage: { stepsResolved: true, steps: [{ process: "P" }] } }).length === 1
      && processStepsIssues({ processPage: { stepsResolved: true, steps: [] } }).length === 0);
  const steps = runMigration(manifest({ processPage: { stepsResolved: true, steps: [STEP,
    { ...STEP, process: "UsrReturnProcess", element: "CheckReturn", caption: null, consent: "declined" }, { ...STEP, process: "UsrAuditProcess", element: "Audit", caption: null, resultBranches: true }] } }));
  check("process page: the plan lists each step with its re-point call — new version + activation, declined, manual for result branches",
    () => /\| `UsrDeliveryProcess` \| Check the delivery \(`CheckDelivery`\) \| re-point in a NEW process version, then activate it/.test(steps.plan)
      && /\| `UsrReturnProcess` \| CheckReturn \(`CheckReturn`\) \| not re-pointed \(declined\)/.test(steps.plan)
      && /\| `UsrAuditProcess` \| Audit \(`Audit`\) \| ⚠ manual — the process branches on this step's result/.test(steps.plan),
    () => steps.plan.split("\n").filter((l) => l.startsWith("| `Usr")));

  // AC 4, 5, 7 — the `--verify` rows.
  const viewConfig = (cancelRequest, withExit = true) => [
    { name: "SaveButton", type: "crt.Button", clicked: { request: "crt.SaveRecordRequest" } },
    { name: CANCEL, type: "crt.Button", ...(cancelRequest ? { clicked: { request: cancelRequest } } : {}) },
    ...(withExit ? [{ name: "BackButton", type: "crt.Button", clicked: { request: "crt.ClosePageRequest" } }] : []),
  ];
  const repointed = (cancelValidate = false) => [{ ...STEP, page: "UsrDeliveryCheck_FormPage", active: true,
    buttons: [{ name: "SaveButton", validate: true }, { name: CANCEL, validate: cancelValidate }] }];
  const pressed = { pressed: [{ button: "SaveButton", outcome: "completed" }, { button: CANCEL, outcome: "completed" }] };
  const built = (over = {}) => ({ pages: { main: { viewConfig: viewConfig(over.cancelRequest, over.withExit !== false) } },
    processSteps: over.processSteps ?? repointed(), ...(over.stand === false ? {} : { processStandCheck: over.stand || pressed }) });
  const rowOf = (md, label) => md.split("\n").find((l) => l.includes(label)) || "";
  const verify = (b) => renderVerify(run, opts, b).markdown;
  const good = verify(built());
  check("process page: a page built and re-pointed as planned and pressed on the stand closes every process row",
    () => ["[process button] Save", "[process button] Cancel", "keeps a completing button and an exit", "[process step] `UsrDeliveryProcess`", "Stand check"]
      .every((l) => /✅ Done/.test(rowOf(good, l))),
    () => good.split("\n").filter((l) => /process|Stand check/.test(l)));
  check("process page: crt.CancelRecordChangesRequest on a completing button is a valid candidate, not a failure",
    () => /✅ Done/.test(rowOf(verify(built({ cancelRequest: "crt.CancelRecordChangesRequest" })), "[process button] Cancel")));
  check("process page: a completing button the re-pointed step selects with the wrong validate is ❌",
    () => /❌ MISSING.*validate: true., Classic did not validate/.test(rowOf(verify(built({ processSteps: repointed(true) })), "[process button] Cancel")),
    () => rowOf(verify(built({ processSteps: repointed(true) })), "[process button] Cancel"));
  check("process page: a completing button the re-pointed step does not select is ❌",
    () => /❌ MISSING.*does not select it as completing/.test(rowOf(verify(built({ processSteps: [{ ...repointed()[0], buttons: [{ name: "SaveButton", validate: true }] }] })), "[process button] Cancel")));
  const selecting = (names, pageOver) => { const b = built({ processSteps: [{ ...repointed()[0], buttons: names.map((name) => ({ name, validate: true })) }] });
    if (pageOver) Object.assign(b.pages.main.viewConfig[0], pageOver);
    return rowOf(verify(b), "[process step] `UsrDeliveryProcess`"); };
  check("process page: a step that selects a button a template page does not have, an element that is no crt.Button, or nothing is ❌",
    () => /❌ MISSING.*selects .UsrGhostButton., which the built page does not have/.test(selecting(["SaveButton", "UsrGhostButton"]))
      && /❌ MISSING.*selects .SaveButton., which is not a .crt.Button./.test(selecting(["SaveButton", CANCEL], { type: "crt.MenuItem" }))
      && /❌ MISSING.*selects no completing button/.test(selecting([])) && /✅ Done/.test(selecting(["SaveButton", CANCEL])),
    () => [selecting(["SaveButton", "UsrGhostButton"]), selecting(["SaveButton", CANCEL], { type: "crt.MenuItem" }), selecting([])]);
  check("process page: a page with no button that closes it and leaves the step open is ❌",
    () => /❌ MISSING.*no visible button closes the page/.test(rowOf(verify(built({ withExit: false })), "keeps a completing button and an exit")));
  check("process page: an exit the re-pointed step selects as completing does not count as a way out",
    () => /❌ MISSING/.test(rowOf(verify(built({ processSteps: [{ ...repointed()[0], buttons: [...repointed()[0].buttons, { name: "BackButton", validate: false }] }] })),
      "keeps a completing button and an exit")));
  check("process page: without the stand check the page is built, not exercised — a row that keeps the run from COMPLETE",
    () => /⚠ verify.*built, not exercised/.test(rowOf(verify(built({ stand: false })), "Stand check")));
  check("process page: a declined step, and a step that branches on its result, stay open until a decision records the manual steps",
    () => { const md = renderVerify(steps, checklistOpts(manifest({ processPage: { stepsResolved: true, steps: [STEP,
        { ...STEP, process: "UsrReturnProcess", element: "CheckReturn", caption: null, consent: "declined" }, { ...STEP, process: "UsrAuditProcess", element: "Audit", caption: null, resultBranches: true }] } })), built()).markdown;
      return /⚠ verify.*not re-pointed \(declined\)/.test(rowOf(md, "`UsrReturnProcess`")) && /⚠ verify.*manual — the process branches/.test(rowOf(md, "`UsrAuditProcess`")); });
  check("process page: a completing button that closes the page is ❌ — it asks about unsaved changes instead of completing the step",
    () => /❌ MISSING.*crt\.ClosePageRequest.*asks about unsaved changes.*declare no request \|/.test(rowOf(verify(built({ cancelRequest: "crt.ClosePageRequest" })), "[process button] Cancel")),
    () => rowOf(verify(built({ cancelRequest: "crt.ClosePageRequest" })), "[process button] Cancel"));
  check("process page: a completing button that declares a request the process designer does not accept is ❌",
    () => /❌ MISSING.*does not accept on a completing button/.test(rowOf(verify(built({ cancelRequest: "usr.CustomRequest" })), "[process button] Cancel")));
  check("process page: a hidden exit is not a way out",
    () => { const b = built(); b.pages.main.viewConfig[2].visible = false;
      return /❌ MISSING.*no visible button closes the page/.test(rowOf(verify(b), "keeps a completing button and an exit")); });
  check("process page: a button pressed on the stand with an outcome other than Classic's is ❌, and a malformed record is ignored",
    () => /❌ MISSING.*should leave the step completed/.test(rowOf(verify(built({ stand: { pressed: [null, { button: "SaveButton", outcome: "completed" }, { button: CANCEL, outcome: "open" }] } })), "Stand check")));
  const noSteps = { processPage: { stepsResolved: true, evidence: "the user named none", steps: [] } };
  check("process page: when no process step is named, an open step row keeps the page from COMPLETE",
    () => /⚠ verify.*no process step names this page/.test(rowOf(renderVerify(runMigration(manifest(noSteps)), checklistOpts(manifest(noSteps)), built({ processSteps: [] })).markdown, "[process step] none named")));
  const tplManifest = manifest({ planMeta: { formTemplate: "PageWithTabsFreedomTemplate" } });
  const tplVerify = renderVerify(runMigration(tplManifest), checklistOpts(tplManifest), { ...built(), pages: { main: { parentSchemaName: "PageWithTabsFreedomTemplate", modelConfig: {},
    viewConfig: [...viewConfig(), { name: "Order", type: "crt.ComboBox", control: "$UsrOrderParam" }] } } }).markdown;
  check("process page: verify does not demand a primary data source from a page that binds page parameters",
    () => { const row = rowOf(tplVerify, "Form template →"); return row !== "" && !/❌|primaryDataSourceName/.test(row); }, () => rowOf(tplVerify, "Form template →"));

  // A process page has no object, even when the merged chain names an entity: its Pages row binds it to the process
  // parameters, and verify fails it when the built page sits on an object.
  const withEntity = manifest({ entity: "UsrOrder" });
  const entityRun = runMigration(withEntity), entityOpts = checklistOpts(withEntity);
  const PARAMS_ROW = "Bound to the process parameters";
  check("process page: the Pages group binds the page to the process parameters and asks for no object, whatever entity the chain names",
    () => entityRun.entity === "UsrOrder" && /Bound to the process parameters \(`UsrOrderParam`\), not to an object/.test(entityRun.checklist)
      && !/Bound to the EXISTING object/.test(entityRun.checklist),
    () => entityRun.checklist.split("\n").filter((l) => /Bound to/.test(l)));
  const headline = (set) => renderTaskIndex(set).split("\n")[0];
  const groups = checklistGroups(entityRun, entityOpts);
  const split = { planVersion: entityRun.planVersion, items: [...new Set(groups.map((g) => g.pageKey))].map((k) => ({ id: `build-${k}`,
    title: `build-${k}`, pageKey: k, writesTo: k, rows: groups.filter((g) => g.pageKey === k).flatMap((g) => g.rows.map((r) => r.label)) })) };
  const fromSplit = buildTaskSetFromSplit(entityRun, split, entityOpts);
  const titles = [headline(buildTaskSet(entityRun, entityOpts)), fromSplit.problems?.length ? String(fromSplit.problems) : headline(fromSplit)];
  check("process page: the build tasks are titled after the page, not after the entity the chain names, planned by the engine or by a split",
    () => titles.every((t) => /UsrDeliveryCheckPage \(process page\)/.test(t) && !/UsrOrder\b/.test(t)), () => titles);
  check("process page: a process page with no resolved name is still not titled after the entity",
    () => pageTitleOf({ entity: "UsrOrder", processPage: { pageName: null } }) === "? (process page)");
  const paramsRow = (page) => rowOf(renderVerify(entityRun, entityOpts, { ...built(), pages: page === undefined ? {} : { main: page } }).markdown, PARAMS_ROW);
  const read = (modelConfig) => ({ viewConfig: viewConfig(), modelConfig });
  const onObject = read({ primaryDataSourceName: "PDS", dataSources: { PDS: { type: "crt.EntityDataSource", config: { entitySchemaName: "UsrOrder" } } } });
  check("process page: verify closes the parameters row when the read modelConfig names no primary data source",
    () => /✅ Done.*no primary data source/.test(paramsRow(read({}))), () => paramsRow(read({})));
  const pdsOnly = read({ primaryDataSourceName: "PDS" });
  check("process page: verify fails the parameters row when the read modelConfig names a primary data source, naming its object",
    () => /❌ MISSING.*bound to the object .UsrOrder./.test(paramsRow(onObject))
      && /❌ MISSING.*bound to the object .UsrOrder./.test(paramsRow({ ...pdsOnly, entitySchemaName: "UsrOrder" }))
      && /❌ MISSING.*bound to the primary data source .PDS./.test(paramsRow(pdsOnly)),
    () => [paramsRow(onObject), paramsRow({ ...pdsOnly, entitySchemaName: "UsrOrder" }), paramsRow(pdsOnly)]);
  check("process page: verify leaves the parameters row open while the page, or its modelConfig, was not read",
    () => /⚠ verify.*was not read/.test(paramsRow()) && /⚠ verify.*no .modelConfig./.test(paramsRow({ viewConfig: viewConfig() })),
    () => [paramsRow(), paramsRow({ viewConfig: viewConfig() })]);
  check("process page: verify fails the parameters row for a page reported as not built",
    () => /❌ MISSING.*NOT BUILT/.test(paramsRow(false)), () => paramsRow(false));
  const hiddenCancel = PAGE.replace('"click": { "bindTo": "onCancelProcessElementClick" },', '"click": { "bindTo": "onCancelProcessElementClick" },\n\t\t\t\t\t"visible": false,');
  const hiddenRun = runMigration(manifest({}, hiddenCancel));
  check("process page: a process button hidden by default is still planned and gets no generated handler",
    () => hiddenCancel !== PAGE && hiddenRun.processPage.buttons.some((b) => b.classic === CANCEL)
      && !(hiddenRun.changeSet.requestHandlers || []).some((h) => h.element === CANCEL), () => hiddenRun.processPage.buttons);
  check("process page: the template's save button is found by its SaveData tag, not only by its element id",
    () => processButtonsOf([{ name: "Button-renamed", itemType: 5, templateOwned: true, tag: "SaveData", handlers: { click: "onProcessActionButtonClick" } }])[0]?.freedom === "SaveButton");
  check("process page: the Freedom template's own Back/Close, as get-page returns them (visibility bound to page state), count as the way out",
    () => /✅ Done/.test(rowOf(verify({ ...built(), pages: { main: { viewConfig: [...viewConfig(undefined, false),
      { name: "CloseButton", type: "crt.Button", clicked: { request: "crt.ClosePageRequest" }, visible: "$HasUnsavedData | crt.InvertBooleanValue" }] } } }), "keeps a completing button and an exit")));
  check("process page: without a recorded answer the plan options read the inline seed bodies",
    () => checklistOpts(structuredClone(manifest())).processPage === true && checklistOpts(structuredClone({ ...manifest(), seed: CLEAN_SEED })).processPage === false);
  check("process page: the Classic template's save button maps onto the Freedom template's SaveButton — no element, no handler",
    () => run.processPage.buttons.find((b) => b.classic === SAVE)?.freedom === "SaveButton"
      && !(run.changeSet.requestHandlers || []).some((h) => h.element === SAVE) && !run.changeSet.tableElements.some((e) => e.classic === SAVE));
  const onlyClose = closePage.replace('"operation": "merge",\n\t\t\t\t"name": "Button-be6148b819154a0791eaee8f1635d859"', '"operation": "remove",\n\t\t\t\t"name": "Button-be6148b819154a0791eaee8f1635d859"');
  const onlyCloseRun = runMigration(manifest({}, onlyClose));
  check("process page: a page whose buttons only close it has no completing button — the way-out row is ❌",
    () => onlyClose !== closePage && onlyCloseRun.processPage.completing === 0
      && /❌ MISSING.*no Classic button completes the step/.test(rowOf(renderVerify(onlyCloseRun, checklistOpts(manifest({}, onlyClose)), built()).markdown, "keeps a completing button and an exit")),
    () => onlyCloseRun.processPage.buttons);
  const ownHandler = onlyClose.replace('"bindTo": "onProcessActionButtonClick"', '"bindTo": "onUsrOwnClick"');
  const ownRun = runMigration(manifest({}, ownHandler));
  check("process page: a customer handler among the process buttons is planned as a ⚠ decision, keeps its ported handler, and its verify row stays open",
    () => { const b = ownRun.processPage.buttons.find((x) => x.classic === CANCEL);
      return b?.behaviour === PROCESS_BEHAVIOUR.UNKNOWN && b.source === "custom-handler" && /⚠ a customer handler the profile cannot read/.test(ownRun.plan)
        && (ownRun.changeSet.requestHandlers || []).some((h) => h.element === CANCEL)
        && /⚠ verify.*customer handler the profile cannot read/.test(rowOf(renderVerify(ownRun, checklistOpts(manifest({}, ownHandler)), built()).markdown, "[process button]")); },
    () => ownRun.processPage.buttons);
  // A customer handler that may end the step is the decision the plan asks for: until it is recorded the way-out row
  // waits for it; once recorded, the button is mapped, built and checked on the stand like a routed button.
  const ownOpts = checklistOpts(manifest({}, ownHandler));
  check("process page: when the only button that may end the step is an undecided customer handler, the way-out row waits for the decision",
    () => ownRun.processPage.completing === 0 && ownRun.processPage.undecided === 1
      && /⚠ verify.*a customer handler may.*processPage\.handlers/.test(rowOf(renderVerify(ownRun, ownOpts, built()).markdown, "keeps a completing button and an exit")),
    () => rowOf(renderVerify(ownRun, ownOpts, built()).markdown, "keeps a completing button and an exit"));
  const decidedManifest = () => manifest({ processPage: { ...manifest().processPage, handlers: { [CANCEL]: PROCESS_BEHAVIOUR.COMPLETE_NO_SAVE } } }, ownHandler);
  const decidedRun = runMigration(decidedManifest());
  const decidedVerify = (b) => renderVerify(decidedRun, checklistOpts(decidedManifest()), b).markdown;
  const decidedPressed = { pressed: [{ button: CANCEL, outcome: "completed" }] };
  check("process page: a decided customer handler takes the recorded behaviour, counts as completing, and the plan names the handler whose other work must move",
    () => { const b = decidedRun.processPage.buttons.find((x) => x.classic === CANCEL);
      return b?.behaviour === PROCESS_BEHAVIOUR.COMPLETE_NO_SAVE && b.source === "custom-handler-decided" && decidedRun.processPage.completing === 1
        && decidedRun.processPage.undecided === 0 && /.onUsrOwnClick. does not run on the Freedom click/.test(decidedRun.plan); },
    () => decidedRun.processPage.buttons);
  check("process page: a decided customer handler is built with no `usr.` handler",
    () => !(decidedRun.changeSet.requestHandlers || []).some((h) => h.element === CANCEL), () => decidedRun.changeSet.requestHandlers);
  check("process page: a decided customer handler closes its button, way-out and stand rows once built and pressed as decided",
    () => { const md = decidedVerify(built({ stand: decidedPressed }));
      return ["[process button] Cancel", "keeps a completing button and an exit", "Stand check"].every((l) => /✅ Done/.test(rowOf(md, l))); },
    () => decidedVerify(built({ stand: decidedPressed })).split("\n").filter((l) => /process|Stand check/.test(l)));
  check("process page: a decided customer handler pressed with the other outcome fails the stand check",
    () => /❌ MISSING.*should leave the step completed/.test(rowOf(decidedVerify(built({ stand: { pressed: [{ button: CANCEL, outcome: "open" }] } })), "Stand check")));
  check("process page: a recorded handler decision outside the three behaviours leaves the button undecided",
    () => runMigration(manifest({ processPage: { ...manifest().processPage, handlers: { [CANCEL]: "unknown" } } }, ownHandler))
      .processPage.buttons.find((x) => x.classic === CANCEL)?.behaviour === PROCESS_BEHAVIOUR.UNKNOWN);
  const withSection = manifest({ planMeta: { sectionSchema: "UsrDeliverySection" } });
  const withSectionRun = runMigration(withSection);
  check("process page: a manifest that still names a section schema gets no List page block and no list-column row",
    () => !/### List page/.test(withSectionRun.plan) && !/List columns/.test(withSectionRun.checklist)
      && !/List columns/.test(renderVerify(withSectionRun, checklistOpts(withSection), built()).markdown),
    () => [withSectionRun.plan.split("\n").filter((l) => /List page/.test(l)), withSectionRun.checklist.split("\n").filter((l) => /List columns/.test(l))]);
  const unconsented = (consent) => manifest({ processPage: { ...manifest().processPage, steps: [{ ...STEP, consent }] } });
  const unconsentedRow = (consent) => rowOf(renderVerify(runMigration(unconsented(consent)), checklistOpts(unconsented(consent)), built()).markdown, "[process step]");
  check("process page: a step re-pointed against a declined or pending consent is ❌, not reported as not re-pointed",
    () => ["declined", "pending"].every((c) => /❌ MISSING.*without the user's consent/.test(unconsentedRow(c))), () => [unconsentedRow("declined"), unconsentedRow("pending")]);
  check("process page: an approved step with no built record names the refusal route — manual steps and a decision",
    () => /⚠ verify.*if the re-point was refused, hand over the manual steps/.test(rowOf(verify(built({ processSteps: [] })), "[process step]")));
  // The step consent is recorded after the user approves the plan, in the same answer: it must not move the version.
  const versionWith = (steps, handlers) => runMigration(manifest({ processPage: { ...manifest().processPage, steps, ...(handlers ? { handlers } : {}) } })).planVersion;
  check("process page: recording a step's consent leaves the plan version the approval names; any other step field moves it",
    () => versionWith([{ ...STEP, consent: "pending" }]) === versionWith([{ ...STEP, consent: "approved" }])
      && versionWith([{ ...STEP, consent: "pending" }]) === versionWith([{ ...STEP, consent: "declined" }])
      && versionWith([STEP]) !== versionWith([{ ...STEP, element: "CheckReturn" }])
      && versionWith([STEP]) !== versionWith([STEP], { [CANCEL]: PROCESS_BEHAVIOUR.COMPLETE_SAVE }));
  // `--plan` from the CLI: unrecorded process steps leave the plan incomplete (exit 2, banner and stderr); a page with
  // every other gate settled and its steps recorded plans cleanly.
  const processPlanMeta = Object.fromEntries(Object.entries(FULL_PLANMETA).filter(([k]) => k !== "sectionSchema"));
  const settled = (processPage) => JSON.stringify(manifest({ targetPackage: "UsrSU", planMeta: processPlanMeta, placement: FULL_PLACEMENT,
    projectConventions: FULL_CONVENTIONS, processPage }));
  const unrecorded = runMigrate(["-", "--plan"], { input: settled({}) });
  check("process page (CLI): --plan with the process steps not recorded exits 2, the banner and stderr name it",
    () => unrecorded.status === 2 && /PLAN INCOMPLETE — process steps not recorded/.test(unrecorded.stdout || "")
      && /migrate\.mjs: ⛔ PLAN INCOMPLETE — process steps not recorded: processPage\.stepsResolved not recorded/.test(unrecorded.stderr || ""),
    () => ({ status: unrecorded.status, stderr: (unrecorded.stderr || "").slice(0, 400) }));
  const recorded = runMigrate(["-", "--plan"], { input: settled(manifest().processPage) });
  check("process page (CLI): the same --plan with the steps recorded exits 0",
    () => recorded.status === 0 && !/PLAN INCOMPLETE/.test(recorded.stdout || ""), () => ({ status: recorded.status, stderr: (recorded.stderr || "").slice(0, 400) }));
  const apiCaller = PAGE.replace('"parentName": "ProcessActionButtons"', '"parentName": "Header"')
    .replace('"bindTo": "onCancelProcessElementClick"', '"bindTo": "onUsrCancelClick"')
    .replace('methods: {},', 'methods: { onUsrCancelClick: function() { this.cancelProcessElement(this.get("Tag")); } },');
  check("process page: a button outside the process buttons whose handler calls the template's process API is a ⚠ decision too",
    () => apiCaller.includes("onUsrCancelClick: function") && runMigration(manifest({}, apiCaller)).processPage.buttons.some((b) => b.classic === CANCEL && b.source === "custom-handler"));
  const noButtons = runMigration(manifest({}, ownHandler.replace('"parentName": "ProcessActionButtons"', '"parentName": "Header"')));
  check("process page: a page with no process button left says so in the plan",
    () => noButtons.processPage.buttons.length === 0 && /⚠ the page has no process button left/.test(noButtons.plan), () => noButtons.processPage.buttons);
  // Two processes open the page and treat the same tag differently: each re-pointed step is held to its own element.
  const twoSteps = { processPage: { stepsResolved: true, steps: [
    { ...STEP, buttons: [{ tag: "ClosePage", performClosePage: true, performSaveData: true }] },
    { process: "UsrReturnProcess", element: "CheckReturn", consent: "approved", buttons: [{ tag: "ClosePage", performClosePage: true }] }] } };
  const twoRun = runMigration(manifest(twoSteps, closePage));
  const twoBuilt = (validates) => ({ pages: { main: { viewConfig: [{ name: "SaveButton", type: "crt.Button", clicked: { request: "crt.SaveRecordRequest" } },
    { name: CANCEL, type: "crt.Button" }, { name: "BackButton", type: "crt.Button", clicked: { request: "crt.ClosePageRequest" } }] } },
    processSteps: [{ ...STEP, page: "P", active: true, buttons: [{ name: "SaveButton", validate: true }, { name: CANCEL, validate: validates[0] }] },
      { process: "UsrReturnProcess", element: "CheckReturn", page: "P", active: true, buttons: [{ name: "SaveButton", validate: true }, { name: CANCEL, validate: validates[1] }] }] });
  const twoRow = (v) => rowOf(renderVerify(twoRun, checklistOpts(manifest(twoSteps, closePage)), twoBuilt(v)).markdown, "[process button] Cancel");
  check("process page: two steps re-pointed each with its own validate both pass; holding both to one validate is ❌",
    () => /✅ Done/.test(twoRow([true, false])) && /❌ MISSING.*UsrReturnProcess.*validate: true/.test(twoRow([true, true])),
    () => [twoRow([true, false]), twoRow([true, true])]);

  // The stand check of a button that behaves differently by step is judged per press, against the step it ran in.
  const standRow = (pressedList) => rowOf(renderVerify(twoRun, checklistOpts(manifest(twoSteps, closePage)),
    { ...twoBuilt([true, false]), processStandCheck: { pressed: pressedList } }).markdown, "Stand check");
  const press = (outcome, step) => ({ button: CANCEL, outcome, ...(step ? { process: step[0], element: step[1] } : {}) });
  const saved = { button: "SaveButton", outcome: "completed" };
  check("process page: a per-step button pressed without naming its step keeps the stand row open",
    () => /⚠ verify.*record the .process. and .element. of each press/.test(standRow([saved, press("completed")])), () => standRow([saved, press("completed")]));
  check("process page: a per-step button that leaves a step with the wrong outcome is ❌",
    () => /❌ MISSING.*UsrDeliveryProcess.*should leave the step completed/.test(standRow([saved, press("open", ["UsrDeliveryProcess", "CheckDelivery"])])));
  check("process page: a per-step button pressed in each step with that step's outcome passes",
    () => /✅ Done/.test(standRow([saved, press("completed", ["UsrDeliveryProcess", "CheckDelivery"]), press("completed", ["UsrReturnProcess", "CheckReturn"])])));
  const bothComplete = { processPage: { stepsResolved: true, steps: [
    { ...STEP, buttons: [{ tag: "ClosePage", performClosePage: true, performSaveData: true }] },
    { process: "UsrReturnProcess", element: "CheckReturn", consent: "approved", buttons: [{ tag: "ClosePage", performClosePage: true }] }] } };
  check("process page: a per-step button that completes in every step is planned with no `clicked` request",
    () => /`Button-340d4888d1c244b4b1096eb51e8072f2` with no `clicked` request; selected as completing only in the steps/.test(runMigration(manifest(bothComplete, closePage)).plan));
  // One tag completes the first step and only closes the page in the second: two buttons, whichever step comes first.
  const mixedSteps = [{ ...STEP, buttons: [{ tag: "ClosePage", performClosePage: true }] },
    { process: "UsrReturnProcess", element: "CheckReturn", consent: "approved", buttons: [{ tag: "ClosePage", performClosePage: false }] }];
  const shown = (payload, name, visible) => ({ ...payload, pages: { main: { viewConfig: payload.pages.main.viewConfig.map((n) => (n.name === name ? { ...n, visible } : n)) } } });
  const mixed = (steps, request, visible = "$PageParameters.UsrCanComplete") => {
    const m = manifest({ processPage: { stepsResolved: true, steps } }, closePage), mixedRun = runMigration(m);
    const processSteps = steps.map((s) => ({ process: s.process, element: s.element, page: "P", active: true,
      buttons: [{ name: "SaveButton", validate: true }, ...(s.process === STEP.process ? [{ name: CANCEL, validate: false }] : [])] }));
    return { plan: rowOf(mixedRun.plan, `(\`${CANCEL}\`)`), element: mixedRun.changeSet.tableElements.find((e) => e.classic === CANCEL),
      row: rowOf(renderVerify(mixedRun, checklistOpts(m), { ...shown(built({ cancelRequest: request }), CANCEL, visible), processSteps }).markdown, "[process button] Cancel") };
  };
  const mixedOrders = [mixedSteps, mixedSteps.toReversed()];
  check("process page: a button that completes one step and only closes the page in another is planned as two buttons",
    () => mixedOrders.map((s) => mixed(s)).every((r) => /with no `clicked` request; selected as completing only in the steps.*separate button closes the page: the page's exit \(`BackButton` \/ `CloseButton` with `crt.ClosePageRequest`\).*does nothing there, so hide it in those steps by a page parameter the process sets/.test(r.plan)
      && r.element.request === null && r.element.process === PROCESS_BEHAVIOUR.COMPLETE_NO_SAVE),
    () => mixedOrders.map((s) => mixed(s)));
  check("process page: such a button passes with no request and is ❌ with the close request, which the page's exit sends",
    () => mixedOrders.every((s) => /✅ Done/.test(mixed(s).row) && /❌ MISSING.*the page's exit button closes it/.test(mixed(s, "crt.ClosePageRequest").row)),
    () => mixedOrders.map((s) => [mixed(s).row, mixed(s, "crt.ClosePageRequest").row]));
  check("process page: such a button shown in every step stays open: it does nothing where Classic closed the page",
    () => mixedOrders.every((s) => /⚠ verify.*is shown in every step, and in .CheckReturn. it does nothing/.test(mixed(s, undefined, true).row)),
    () => mixedOrders.map((s) => mixed(s, undefined, true).row));
  // The Freedom template's own Close and Save in such a role: Close is changed, Save gives way to a button of the page's own.
  const keptTemplateClose = PAGE.replace(/,\s*\{\s*"operation": "remove",\s*"name": "Button-3a8ac667899d4aa68021a07eb1c7c49c"\s*\}/, "");
  const routedSave = PAGE.replace('"bindTo": "onSaveButtonClick"', '"bindTo": "onProcessActionButtonClick"');
  const templateButton = (page, tag, entries, buttons, stepButtons) => {
    const steps = entries.map((e, i) => ({ ...STEP, element: `Check${i}`, buttons: [{ tag, ...e }] }));
    const m = manifest({ processPage: { stepsResolved: true, steps } }, page), r = runMigration(m);
    const processSteps = steps.map((s, i) => ({ process: s.process, element: s.element, page: "P", active: true, buttons: [...stepButtons[i], { name: CANCEL, validate: false }] }));
    const viewConfig = [...buttons, { name: CANCEL, type: "crt.Button" }, { name: "BackButton", type: "crt.Button", clicked: { request: "crt.ClosePageRequest" } }];
    const button = r.processPage.buttons.find((b) => b.tag === tag);
    return { button, plan: r.plan, line: rowOf(r.plan, `(\`${button.classic}\`)`), elements: r.changeSet.tableElements.filter((e) => e.classic === button.classic).map((e) => `${e.element}:${e.request}`),
      md: renderVerify(r, checklistOpts(m), { pages: { main: { viewConfig } }, processSteps }).markdown };
  };
  const TEMPLATE_SAVE = { name: "SaveButton", type: "crt.Button", clicked: { request: "crt.SaveRecordRequest" } };
  const COMPLETES = { performClosePage: true }, SAVES = { performClosePage: true, performSaveData: true }, CLOSES = { performClosePage: false };
  const closing = (entries, over) => templateButton(keptTemplateClose, "ClosePage", entries, [TEMPLATE_SAVE, { name: "CloseButton", type: "crt.Button", visible: "$PageParameters.UsrCanComplete", ...over }],
    entries.map((e) => [{ name: "SaveButton", validate: true }, ...(e.performClosePage ? [{ name: "CloseButton", validate: false }] : [])]));
  const closeOrders = [[COMPLETES], [COMPLETES, CLOSES], [CLOSES, COMPLETES]];
  const closeRow = (entries, over) => rowOf(closing(entries, over).md, "→ `CloseButton`");
  check("process page: a Classic template Close that ends a step is the template's CloseButton without its request and its `visible`; only BackButton is the exit",
    () => closeOrders.every((e) => /`CloseButton` with no `clicked` request.*remove its own `crt.ClosePageRequest`, and replace its `visible`/.test(closing(e).line)
      && /leaves the step open \(the template's `BackButton` with/.test(closing(e).plan)
      && !/`BackButton` \/ `CloseButton`/.test(closing(e).plan) && /✅ Done/.test(closeRow(e))
      && /✅ Done.*BackButton/.test(rowOf(closing(e).md, "keeps a completing button and an exit"))),
    () => closeOrders.map((e) => [closing(e).line, closeRow(e), rowOf(closing(e).md, "keeps a completing button and an exit")]));
  check("process page: that CloseButton is ❌ while it keeps the template's request, or the template's `visible` that hides it once a field is changed",
    () => closeOrders.every((e) => /❌ MISSING.*asks about unsaved changes/.test(closeRow(e, { clicked: { request: "crt.ClosePageRequest" } }))
      && /❌ MISSING.*hidden once the user has changed a field/.test(closeRow(e, { visible: "$HasUnsavedData | crt.InvertBooleanValue" }))),
    () => closeOrders.map((e) => closeRow(e, { visible: "$HasUnsavedData | crt.InvertBooleanValue" })));
  // `clicked` may be a list: the runtime sends every request of it before it completes the step.
  const listed = (...requests) => ({ clicked: requests.map((request) => ({ request })) });
  check("process page: a close request inside a list of requests is ❌ on a completing button too",
    () => [["crt.ClosePageRequest"], ["usr.SetRequest", "crt.ClosePageRequest"]].every((l) => /❌ MISSING.*asks about unsaved changes/.test(closeRow([COMPLETES], listed(...l)))),
    () => closeRow([COMPLETES], listed("usr.SetRequest", "crt.ClosePageRequest")));
  check("process page: a visible button that closes the page through a list of requests is an exit",
    () => { const m = manifest(), p = built(); const view = p.pages.main.viewConfig.map((n) => (n.clicked?.request === "crt.ClosePageRequest" ? { ...n, ...listed("crt.ClosePageRequest") } : n));
      return view.some((n) => Array.isArray(n.clicked)) && /✅ Done/.test(rowOf(renderVerify(run, checklistOpts(m), { ...p, pages: { main: { viewConfig: view } } }).markdown, "keeps a completing button and an exit")); });
  const saving = (entries, request, extra = [], visible = "$PageParameters.UsrCanComplete", page = routedSave) => templateButton(page, "SaveData", entries, [...extra, { name: "CompleteStepButton", type: "crt.Button", visible, ...(request ? { clicked: { request } } : {}) }],
    entries.map((e) => (e.performClosePage ? [{ name: "CompleteStepButton", validate: !!e.performSaveData }] : [])));
  const mixedSaves = [[SAVES, CLOSES], [CLOSES, SAVES]].map((e) => saving(e, "crt.SaveRecordRequest"));
  check("process page: a Classic template Save that only closes the page in some step becomes a button of its own with the same save, and the template's SaveButton is removed",
    () => mixedSaves.every((r) => /a button of its own, `CompleteStepButton` with `crt.SaveRecordRequest`; .*still saves there and leaves the step waiting, so hide it in those steps/.test(r.line)
      && /`Check[01]` of `UsrDeliveryProcess`: validates, saves the parameters, completes the step/.test(r.line) && /`Check[01]` of `UsrDeliveryProcess`: closes the page/.test(r.line)
      && !/saves the record/.test(r.line) && r.elements.join() === "CompleteStepButton:crt.SaveRecordRequest" && /Remove the Freedom template's `SaveButton`/.test(r.plan)
      && /✅ Done/.test(rowOf(r.md, "→ `CompleteStepButton`")) && /✅ Done/.test(rowOf(r.md, "keeps a completing button and an exit"))),
    () => mixedSaves.map((r) => [r.line, r.elements, rowOf(r.md, "→ `CompleteStepButton`"), rowOf(r.md, "keeps a completing button and an exit")]));
  check("process page: a page that keeps the template's SaveButton beside that button is ❌, and one that never saved sends no request",
    () => /❌ MISSING.*keeps the template's .SaveButton./.test(rowOf(saving([SAVES, CLOSES], "crt.SaveRecordRequest", [TEMPLATE_SAVE]).md, "keeps a completing button and an exit"))
      && saving([COMPLETES, CLOSES]).elements.join() === "CompleteStepButton:null",
    () => [rowOf(saving([SAVES, CLOSES], "crt.SaveRecordRequest", [TEMPLATE_SAVE]).md, "keeps a completing button and an exit"), saving([COMPLETES, CLOSES]).elements]);
  check("process page: that button shown in every step stays open: it would save and leave the step waiting",
    () => /⚠ verify.*is shown in every step, and in .Check1. it saves and leaves the step waiting/.test(rowOf(saving([SAVES, CLOSES], "crt.SaveRecordRequest", [], true).md, "→ `CompleteStepButton`")));
  const threeWays = saving([COMPLETES, CLOSES, SAVES], "crt.SaveRecordRequest");
  check("process page: a button with three behaviours names each step's own, and is built for the save",
    () => /`Check0`[^;]*WITHOUT saving; .*`Check1`[^;]*closes the page; .*`Check2`[^;]*saves the parameters/.test(threeWays.line)
      && threeWays.elements.join() === "CompleteStepButton:crt.SaveRecordRequest" && !/❌/.test(rowOf(threeWays.md, "→ `CompleteStepButton`")),
    () => [threeWays.line, threeWays.elements, rowOf(threeWays.md, "→ `CompleteStepButton`")]);
  const nameTaken = saving([SAVES, CLOSES], "crt.SaveRecordRequest", [], true, routedSave.replaceAll(CANCEL, "CompleteStepButton"));
  check("process page: the button of its own takes a name no element of the page has",
    () => nameTaken.button.freedom === "CompleteStepButton2" && nameTaken.elements.join() === "CompleteStepButton2:crt.SaveRecordRequest" && /a button of its own, `CompleteStepButton2` with/.test(nameTaken.line),
    () => [nameTaken.button, nameTaken.elements]);
  const everySave = saving([SAVES, COMPLETES]);
  check("process page: a template Save that completes every step stays the template's SaveButton, whatever its `validate`",
    () => everySave.button.freedom === "SaveButton" && /the template's `SaveButton`; selected as completing only in the steps/.test(everySave.line) && !/Remove the Freedom template's `SaveButton`/.test(everySave.plan),
    () => everySave.line);
  const closeRunVerify = (request) => rowOf(renderVerify(closeRun, checklistOpts(manifest({}, closePage)),
    { ...built({ cancelRequest: request }), processSteps: [] }).markdown, "[process button] Cancel");
  check("process page: a button that only closes the page but declares another request, or none, must use crt.ClosePageRequest",
    () => /⚠ verify.*must close the page with.*crt\.ClosePageRequest/.test(closeRunVerify("crt.CancelRecordChangesRequest"))
      && /⚠ verify.*must close the page with.*no request/.test(closeRunVerify(undefined)), () => [closeRunVerify("crt.CancelRecordChangesRequest"), closeRunVerify(undefined)]);
  check("process page: an approved step the build could not re-point (no describe-business-process entry) is not done",
    () => /⚠ verify.*pass .describe-business-process./.test(rowOf(verify(built({ processSteps: [] })), "[process step]")),
    () => rowOf(verify(built({ processSteps: [] })), "[process step]"));
  const keptClose = PAGE.replace(/,\s*\{\s*"operation": "remove",\s*"name": "Button-3a8ac667899d4aa68021a07eb1c7c49c"\s*\}/, "");
  const keptRun = runMigration(manifest({}, keptClose));
  check("process page: a kept Classic template Close maps onto the Freedom template's CloseButton",
    () => keptClose !== PAGE && keptRun.processPage.buttons.find((b) => b.tag === "ClosePage")?.freedom === "CloseButton",
    () => keptRun.processPage.buttons);
  const withMini = runMigration(manifest({ addRecordMiniPage: { schema: "UsrDeliveryMiniPage" },
    miniPageSchemas: { UsrDeliveryMiniPage: { schemas: [{ pkg: "P", body: 'define("UsrDeliveryMiniPage",[],function(){return{entitySchemaName:"",diff:[]};});' }], seed: CLEAN_SEED } } }));
  check("process page: no add-record mini page is folded or planned, even when the manifest names one",
    () => withMini.miniPage === null && !/### Mini page|Mini page \(quick-add\)/.test(withMini.plan), () => withMini.miniPage);
  // `--verify --from` composes the payload from the migration folder: the process side comes from process.json.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "process-page-"));
  try {
    fs.mkdirSync(path.join(folder, "reads"));
    fs.writeFileSync(path.join(folder, "reads", "index.json"), JSON.stringify({ reads: [] }));
    fs.writeFileSync(path.join(folder, PROCESS_FILE), JSON.stringify({ processSteps: repointed(), processStandCheck: pressed }));
    const composed = assembleBuilt(folder).built;
    check("process page: the composed --from payload carries the process steps and the stand check from process.json",
      () => composed.processSteps?.[0]?.element === "CheckDelivery" && composed.processStandCheck?.pressed?.length === 2, () => composed);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
  check("process page: a re-pointed step whose new version is not active is not done",
    () => /⚠ verify.*not active/.test(rowOf(verify(built({ processSteps: [{ ...repointed()[0], active: false }] })), "[process step]")));
  // A list edited in place on a process page: Classic saved each row on its own; in Freedom the edits wait for a save
  // that a page whose buttons only complete the step without saving never sends.
  const REPORT = body("UsrDeliveryReportPage.js");
  const reportManifest = (lists) => manifest({ detailSchemas: { UsrDeliveryProductDetail: { body: body("UsrDeliveryProductDetail.js"), editPage: false } },
    processPage: { ...manifest().processPage, ...(lists ? { editableLists: lists } : {}) } }, REPORT);
  const reportRun = (lists) => runMigration(reportManifest(lists));
  const undecidedRun = reportRun();
  const LIST_ROW = "Edits made in a list on the page are saved";
  check("process page: an inline-editable list on a page no process button saves keeps the plan incomplete until the user decides — a row Save panel or read-only",
    () => undecidedRun.processListBlockers.length === 1 && /PLAN INCOMPLETE — list edits not saved/.test(undecidedRun.plan)
      && reportRun({ UsrDeliveryProducts: "row-save" }).processListBlockers.length === 0 && run.processListBlockers.length === 0
      && undecidedRun.processPage.editableLists.length === 1
      && undecidedRun.processPage.editableLists[0].list === "UsrDeliveryProducts" && undecidedRun.processPage.editableLists[0].decision === null
      && /#### Inline-editable lists/.test(undecidedRun.plan)
      && /\| .*\(`UsrDeliveryProducts`\) \| ⚠ no process button saves the page in every step, so edits made in the list are lost — decide with the user: a row Save panel/.test(undecidedRun.plan),
    () => [undecidedRun.processPage.editableLists, undecidedRun.plan.split("\n").filter((l) => /UsrDeliveryProducts|Inline-editable/.test(l))]);
  const retestView = () => JSON.parse(body("UsrDeliveryReport_FormPage.viewConfig.json"));
  const reportStep = [{ ...STEP, page: "UsrDeliveryReport_FormPage", active: true, buttons: [{ name: "CloseButton", validate: false }] }];
  const reportBuilt = (view, stand) => ({ pages: { main: { viewConfig: view } }, processSteps: reportStep,
    processStandCheck: { pressed: [{ button: "CloseButton", outcome: "completed" }], ...stand } });
  const reportRow = (lists, view, label = LIST_ROW, stand = {}) =>
    rowOf(renderVerify(reportRun(lists), checklistOpts(reportManifest(lists)), reportBuilt(view, stand)).markdown, label);
  const withPanel = (panel, enable = true) => retestView().map((n) => (n.name === "ProductsList"
    ? { ...n, features: { ...n.features, editable: { enable, itemsCreation: false, floatingEditPanel: panel } } } : n));
  check("process page: until the user decides how the list is saved, its verify row stays open",
    () => /⚠ verify.*edits made in .* are lost — decide with the user/.test(reportRow(undefined, retestView())), () => reportRow(undefined, retestView()));
  const rowSave = { UsrDeliveryProducts: "row-save" };
  check("process page: a list edited in place with no row Save panel on a page whose save is hidden is ❌ — its edits are lost",
    () => /❌ MISSING.*.ProductsList. is edited in place with no row Save panel.*no visible save/.test(reportRow(rowSave, retestView())),
    () => reportRow(rowSave, retestView()));
  check("process page: the row Save panel closes the list row, and the plan names it",
    () => /✅ Done.*.ProductsList.: row Save panel/.test(reportRow(rowSave, withPanel(true)))
      && /its own row Save panel \(`features\.editable\.floatingEditPanel: true`\)/.test(reportRun(rowSave).plan),
    () => reportRow(rowSave, withPanel(true)));
  const readOnly = { UsrDeliveryProducts: "read-only" };
  check("process page: a list decided read-only must not be edited in place",
    () => /⚠ verify.*.ProductsList. is still edited in place; the user decided a read-only list/.test(reportRow(readOnly, withPanel(true)))
      && /✅ Done.*no list on the page is edited in place/.test(reportRow(readOnly, withPanel(false, false))),
    () => [reportRow(readOnly, withPanel(true)), reportRow(readOnly, withPanel(false, false))]);
  check("process page: a row-save decision with no list declaring the row Save panel stays open",
    () => /⚠ verify.*no list on the page declares/.test(reportRow(rowSave, withPanel(false, false))), () => reportRow(rowSave, withPanel(false, false)));
  // The row is on every process page, so a list the build made editable is caught although the plan named none.
  const unplannedGrid = (saveVisible) => [...viewConfig().map((n) => (n.name === "SaveButton" && !saveVisible ? { ...n, visible: false } : n)),
    { name: "ExtraList", type: "crt.DataGrid", features: { editable: { enable: true } } }];
  check("process page: a list the plan did not name, edited in place, passes with a visible save and fails without one",
    () => /✅ Done.*.ExtraList.: saved by the page's save/.test(rowOf(verify({ ...built(), pages: { main: { viewConfig: unplannedGrid(true) } } }), LIST_ROW))
      && /❌ MISSING.*.ExtraList. is edited in place/.test(rowOf(verify({ ...built(), pages: { main: { viewConfig: unplannedGrid(false) } } }), LIST_ROW))
      && /✅ Done.*no list on the page is edited in place/.test(rowOf(good, LIST_ROW)),
    () => [rowOf(verify({ ...built(), pages: { main: { viewConfig: unplannedGrid(false) } } }), LIST_ROW), rowOf(good, LIST_ROW)]);
  const STAND = "Stand check";
  check("process page: the stand check of a page with an editable list waits for one edited row, and fails when its value is lost",
    () => /⚠ verify.*edit one row of the inline-editable list on a test record/.test(reportRow(rowSave, withPanel(true), STAND))
      && /❌ MISSING.*lost its value/.test(reportRow(rowSave, withPanel(true), STAND, { listEdit: { persisted: false } }))
      && /✅ Done.*an edited list row kept its value/.test(reportRow(rowSave, withPanel(true), STAND, { listEdit: { persisted: true } })),
    () => [reportRow(rowSave, withPanel(true), STAND), reportRow(rowSave, withPanel(true), STAND, { listEdit: { persisted: true } })]);
  // A save that only closes the page in some step loses the list edits there, so the user decides.
  const closingSave = runMigration(manifest({ detailSchemas: { UsrDeliveryProductDetail: { body: body("UsrDeliveryProductDetail.js"), editPage: false } },
    processPage: { stepsResolved: true, steps: [{ ...STEP, buttons: [{ tag: "SaveData", ...SAVES }] }, { ...STEP, element: "Check1", buttons: [{ tag: "SaveData", ...CLOSES }] }] } },
  REPORT.replace('"operation": "remove",\n\t\t\t\t"name": "Button-be6148b819154a0791eaee8f1635d859"\n',
    '"operation": "merge",\n\t\t\t\t"name": "Button-be6148b819154a0791eaee8f1635d859",\n\t\t\t\t"values": { "click": { "bindTo": "onProcessActionButtonClick" } }\n')));
  check("process page: a list on a page whose save only closes the page in some step waits for the user's decision",
    () => closingSave.processPage.buttons.some((b) => b.freedom === "CompleteStepButton") && closingSave.processListBlockers.length === 1 && !/saved with the page/.test(closingSave.plan),
    () => [closingSave.processPage.buttons, closingSave.processListBlockers]);
  // The page saves its lists only through the template's SaveButton: such a page needs no decision, its verify row closes
  // while the save stays visible, and the stand check still asks for an edited row.
  const savingReport = REPORT.replace('"operation": "remove",\n\t\t\t\t"name": "Button-be6148b819154a0791eaee8f1635d859"\n',
    '"operation": "merge",\n\t\t\t\t"name": "Button-be6148b819154a0791eaee8f1635d859",\n\t\t\t\t"values": { "click": { "bindTo": "onSaveButtonClick" } }\n');
  const savingManifest = () => manifest({ detailSchemas: { UsrDeliveryProductDetail: { body: body("UsrDeliveryProductDetail.js"), editPage: false } } }, savingReport);
  const savingRun = runMigration(savingManifest());
  const savingSteps = [{ ...reportStep[0], buttons: [{ name: "SaveButton", validate: true }, { name: "CloseButton", validate: false }] }];
  const savingRow = (view, label = LIST_ROW, stand = {}) => rowOf(renderVerify(savingRun, checklistOpts(savingManifest()),
    { ...reportBuilt(view, stand), processSteps: savingSteps, processStandCheck: { pressed: [{ button: "SaveButton", outcome: "completed" },
      { button: "CloseButton", outcome: "completed" }], ...stand } }).markdown, label);
  const saveShown = () => retestView().map((n) => (n.name === "SaveButton" ? { ...n, visible: true } : n));
  check("process page: a list on a page whose SaveButton completes the step needs no decision and is planned as saved with the page",
    () => savingReport !== REPORT && savingRun.processListBlockers.length === 0 && !/list edits not saved/.test(savingRun.plan)
      && /\(`UsrDeliveryProducts`\) \| saved with the page by the template's `SaveButton`/.test(savingRun.plan),
    () => [savingRun.processListBlockers, savingRun.plan.split("\n").filter((l) => /UsrDeliveryProducts/.test(l))]);
  check("process page: on a page that saves through SaveButton, the list row closes while the save is visible and fails once it is hidden",
    () => /✅ Done.*.ProductsList.: saved by the page's save/.test(savingRow(saveShown()))
      && /❌ MISSING.*.ProductsList. is edited in place/.test(savingRow(retestView())),
    () => [savingRow(saveShown()), savingRow(retestView())]);
  check("process page: a page that saves through SaveButton still asks the stand check for an edited row",
    () => /⚠ verify.*edit one row/.test(savingRow(saveShown(), STAND))
      && /✅ Done.*an edited list row kept its value/.test(savingRow(saveShown(), STAND, { listEdit: { persisted: true } })),
    () => [savingRow(saveShown(), STAND), savingRow(saveShown(), STAND, { listEdit: { persisted: true } })]);
  const actionSave = REPORT.replace('"operation": "remove",', '"operation": "insert", "name": "UsrApproveButton", "parentName": "ProcessActionButtons", "propertyName": "items",'
    + ' "values": { "itemType": 5, "tag": "UsrApprove", "click": { "bindTo": "onProcessActionButtonClick" } } }, { "operation": "remove",');
  const actionRun = runMigration(manifest({ detailSchemas: { UsrDeliveryProductDetail: { body: body("UsrDeliveryProductDetail.js"), editPage: false } },
    processPage: { ...manifest().processPage, steps: [{ ...STEP, buttons: [{ tag: "UsrApprove", performClosePage: true, performSaveData: true }] }] } }, actionSave));
  check("process page: a button that completes with save under its own name saves no list edits — the list still needs a decision",
    () => actionRun.processPage.buttons.some((b) => b.freedom === "UsrApproveButton" && b.behaviour === PROCESS_BEHAVIOUR.COMPLETE_SAVE)
      && actionRun.processListBlockers.length === 1,
    () => [actionRun.processPage.buttons, actionRun.processListBlockers]);
  // `--plan` from the CLI: an undecided list leaves the plan incomplete (exit 2, banner and stderr); recording the
  // decision plans cleanly.
  const reportSettled = (lists) => JSON.stringify({ ...reportManifest(lists), targetPackage: "UsrSU", planMeta: processPlanMeta,
    placement: FULL_PLACEMENT, projectConventions: FULL_CONVENTIONS });
  const listUndecided = runMigrate(["-", "--plan"], { input: reportSettled() });
  check("process page (CLI): --plan with an undecided list exits 2, the banner and stderr name it",
    () => listUndecided.status === 2 && /PLAN INCOMPLETE — list edits not saved/.test(listUndecided.stdout || "")
      && /migrate\.mjs: ⛔ PLAN INCOMPLETE — list edits not saved: the list/.test(listUndecided.stderr || ""),
    () => ({ status: listUndecided.status, stderr: (listUndecided.stderr || "").slice(0, 600) }));
  const listDecided = runMigrate(["-", "--plan"], { input: reportSettled({ UsrDeliveryProducts: "row-save" }) });
  check("process page (CLI): the same --plan with the list decided exits 0",
    () => listDecided.status === 0 && !/PLAN INCOMPLETE/.test(listDecided.stdout || ""),
    () => ({ status: listDecided.status, stderr: (listDecided.stderr || "").slice(0, 600) }));
  check("process page: a read-only list asks for no edited row on the stand",
    () => /✅ Done/.test(reportRow(readOnly, withPanel(false, false), STAND)), () => reportRow(readOnly, withPanel(false, false), STAND));
}
