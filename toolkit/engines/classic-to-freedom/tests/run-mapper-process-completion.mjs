// PROCESS PAGES THAT END THEIR STEP FROM THEIR OWN CODE. Such a page mixes in the process API instead of extending a
// process template, so what each button does is followed through the page's methods. These checks hold the reading
// (engine/process-completion.mjs), the three kinds of page, the plan and the built buttons, and the `--verify` rows
// that refuse a menu item in place of a button and a step that selects nothing.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import path from "node:path";
import { parseSchema } from "../engine/engine.mjs";
import { pageTitleOf } from "../engine/designspec.mjs";
import { looseCompletions, pageCodeOf, pressOf } from "../engine/process-completion.mjs";
import { PROCESS_KIND, processKindOfManifest } from "../engine/process-page.mjs";

export function runProcessCompletionChecks({ check, runMigration, runMigrate, renderVerify, checklistOpts, CLEAN_SEED, FULL_PLANMETA, FULL_PLACEMENT,
  FULL_CONVENTIONS, FIX }) {
  const body = (f) => fs.readFileSync(path.join(FIX, "process-page", f), "utf8");
  const seed = [...CLEAN_SEED, { pkg: "CrtUIPlatform7x", body: body("BasePageV2_card.js") }];
  const STEP = { process: "UsrClaimProcess", element: "ReviewClaim", caption: "Review the claim", consent: "approved", record: "passed" };
  const processPage = (extra = {}) => ({ stepsResolved: true, evidence: "the user named one process", steps: [STEP], ...extra });
  // A page with the process mixin (or none), its methods and its own diff operations.
  const button = (name, click, caption = name) => `{ operation: "insert", name: "${name}", parentName: "LeftContainer", propertyName: "items", values: { itemType: 5, caption: "${caption}", click: { bindTo: "${click}" } } }`;
  const page = ({ entity = "", methods = "", diff = [], mixin = true, name = "UsrStepPage" }) => `define("${name}", [], function() { return {
    entitySchemaName: "${entity}", ${mixin ? 'mixins: { P: "Terrasoft.CustomProcessPageV2Utilities" },' : ""} methods: { ${methods} }, diff: [${diff.join(",")}] }; });`;
  const manifest = (pageBody, extra = {}) => ({ entity: "?", seed, schemas: [{ pkg: "UsrClaims", body: pageBody }], processPage: processPage(), ...extra });
  const run = (parts, extra) => runMigration(manifest(page(parts), extra));
  const only = (r) => r.processPage.buttons.map((b) => `${b.freedom}:${b.behaviour}`).join();
  const built = (r, name) => r.changeSet.tableElements.find((e) => e.element === name);

  // ---- the reading ----
  const press = (methods, handler = "go", layers = []) => pressOf(pageCodeOf([...layers.map((m) => page({ methods: m })), page({ methods })]
    .map((b) => parseSchema(b, "UsrClaims"))), handler);
  const one = (methods, layers) => press(methods, "go", layers).completions[0];
  check("process completion: the API called from a method the handler calls is found, with no validation and the parameters sent",
    () => { const c = one("go: function() { this.finish(); }, finish: function() { this.acceptProcessElement(); }"); return c?.api === "acceptProcessElement" && c.sent && !c.validated; });
  check("process completion: a literal argument chooses the branch of the called method",
    () => one("go: function() { this.end(true); }, end: function(v) { if (v) { if (!this.validate()) { return; } } this.completeExecution(); }").validated === true
      && one("go: function() { this.end(false); }, end: function(v) { if (v) { if (!this.validate()) { return; } } this.completeExecution(); }").validated === false);
  const guarded = (test, passed) => one(`go: function() { this.end(${passed}); }, end: function(v) { if (${test}) { return; } this.completeExecution(); }`)?.validated;
  check("process completion: a literal argument settles `&&` and `||` too, so the rest of the condition runs always or never",
    () => guarded("v && !this.validate()", true) === true && guarded("v && !this.validate()", false) === false
      && guarded("v || !this.validate()", false) === true && guarded("v || !this.validate()", true) === undefined
      && guarded("this.get('A') && !this.validate()", true) === false);
  check("process completion: validation on one of two open branches is not validation",
    () => one("go: function() { if (this.get('A')) { this.validate(); } this.acceptProcessElement(); }").validated === false);
  check("process completion: the callback of asyncValidate completes validated, through a `self` alias too",
    () => one("go: function() { var self = this; this.asyncValidate(function(r) { if (r.success) { self.acceptProcessElement('Next'); } }, this); }").validated === true);
  check("process completion: a save the page overrides to skip the record is not a record save; an untouched one is",
    () => one("go: function() { this.save(); }, saveEntityInChain: function(cb, scope) { Ext.callback(cb, scope); }, onSaved: function() { this.acceptProcessElement(); }").record === "skipped"
      && one("go: function() { this.save(); }, onSaved: function() { this.callParent(arguments); this.acceptProcessElement(); }").record === "written");
  check("process completion: an override that calls its parent keeps what the parent does",
    () => one("onSaved: function() { this.callParent(arguments); }, go: function() { this.save(); }", ["onSaved: function() { this.acceptProcessElement(); }"])?.record === "written"
      && press("onSaved: function() { }, go: function() { this.save(); }", "go", ["onSaved: function() { this.acceptProcessElement(); }"]).completions.length === 0);
  check("process completion: the arguments an override received reach its parent through callParent(arguments)",
    () => one("end: function() { this.callParent(arguments); }, go: function() { this.end(true); }",
      ["end: function(v) { if (v) { this.validate(); } this.completeExecution(); }"]).validated === true);
  const sets = (methods) => one(methods).sets.map((x) => `${x.name}=${x.value}`).join();
  check("process completion: parameters set before the call are kept with a literal value, or as computed; a self-copy is dropped",
    () => sets("go: function() { this.set('Code', 'New'); this.$Note = this.get('Other'); this.set('Same', this.get('Same')); this.acceptProcessElement(); }") === "Code=New,Note=null");
  check("process completion: cancelProcessElement sends no attribute",
    () => { const c = one("go: function() { this.set('Code', 'New'); this.cancelProcessElement(); }"); return !c.sent && c.sets.length === 0; });
  check("process completion: methods that call each other end the walk",
    () => press("go: function() { this.b(); }, b: function() { this.go(); }").completions.length === 0);
  check("process completion: a completing method only a message leads to is loose; one a button reaches is not",
    () => {
      const code = pageCodeOf([parseSchema(page({ methods: "init: function() { this.sandbox.subscribe('Done', this.onDone, this); }, onDone: function() { this.acceptProcessElement(); }, go: function() { this.acceptProcessElement(); }" }), "P")]);
      return looseCompletions(code, pressOf(code, "go").reached, () => true).map((x) => x.name).join() === "onDone";
    });

  // ---- a page with an object whose menu ends the step ----
  const REVIEW = body("UsrClaimReviewPage.js");
  const COLUMNS = { UsrReviewer: { type: "Lookup", ref: "Contact" } };
  const reviewManifest = manifest(REVIEW, { entityColumns: COLUMNS });
  const review = runMigration(reviewManifest);
  check("process completion: a page with the process mixin is a process page that keeps its object, titled after its schema",
    () => review.processPage.kind === PROCESS_KIND.MIXIN && review.processPage.object === "UsrClaim" && pageTitleOf(review) === "UsrClaimReviewPage (process page)"
      && review.signalsMissing.length === 0 && !/\(list page\)/.test(review.plan) && review.processCompletionBlockers.length === 0,
    () => [review.processPage, review.processCompletionBlockers]);
  check("process completion: a column of the object reads from its data source, any other name is a page parameter",
    () => /PDS\.UsrReviewer/.test(review.plan) && /page parameter UsrRemark/.test(review.plan) && review.processPage.parameters.join() === "UsrRemark",
    () => review.processPage.parameters);
  check("process completion: the Pages rows bind the page to its object, not to parameters only",
    () => /Bound to the EXISTING object/.test(review.checklist) && !/Bound to the process parameters/.test(review.checklist),
    () => review.checklist.split("\n").filter((l) => /Bound/.test(l)));
  check("process completion: each menu item that ends the step is a button of its own with its own validate and parameters",
    () => only(review) === "ReviewButton_approve:complete-return,ReviewButton_postpone:complete-return-unchecked"
      && /`Result` = `Approve`, `ReviewerId` \(computed\); selected as completing in the process element, `validate: true`/.test(review.plan)
      && /`Result` = `Postpone`, `ReviewerId` \(computed\); selected as completing in the process element, `validate: false`/.test(review.plan),
    () => review.plan.split("\n").filter((l) => /ReviewButton/.test(l)));
  check("process completion: the menu's buttons are built as crt.Button with a page request on the worklist; the menu button is not",
    () => built(review, "ReviewButton_approve")?.request === "usr.ReviewButton_approveClicked" && built(review, "ReviewButton_postpone")?.componentType === "crt.Button"
      && !built(review, "ReviewButton") && review.changeSet.requestHandlers.filter((h) => String(h.element).startsWith("ReviewButton_")).map((h) => h.classicHandler).join() === "approve,postpone",
    () => review.changeSet.tableElements);
  check("process completion: a page whose Save Classic hid drops the template's SaveButton",
    () => /Remove the Freedom template's `SaveButton`/.test(review.plan));

  const withHistory = runMigration(manifest(REVIEW.replace('"items": [\n\t\t\t\t\t\t\t\t{', '"items": [\n\t\t\t\t\t\t\t\t{ "caption": "History", "click": { "bindTo": "openHistory" } },\n\t\t\t\t\t\t\t\t{')));
  check("process completion: a menu item that does not end the step is put to the user when its menu is split into buttons",
    () => withHistory.changeSet.needsDecision.some((d) => d.kind === "process-menu-item" && /openHistory/.test(d.reason)) && only(withHistory) === only(review),
    () => withHistory.changeSet.needsDecision);

  // ---- `--verify` ----
  const reviewButtons = (type = "crt.Button") => ["approve", "postpone"].map((m) => ({ name: `ReviewButton_${m}`, type, clicked: { request: `usr.ReviewButton_${m}Clicked` } }));
  const BACK = { name: "BackButton", type: "crt.Button", clicked: { request: "crt.ClosePageRequest" } };
  const selected = [{ name: "ReviewButton_approve", validate: true }, { name: "ReviewButton_postpone", validate: false }];
  const verify = (viewConfig, buttons = selected) => renderVerify(review, checklistOpts(reviewManifest), { pages: { main: { viewConfig } },
    processSteps: [{ ...STEP, page: "UsrClaimReview_FormPage", active: true, recordMapped: true, buttons }] }).markdown;
  const rowOf = (md, label) => md.split("\n").find((l) => l.includes(label)) || "";
  const APPROVE = "[process button] Resources.Strings.ApproveCaption", STEP_ROW = "[process step] `UsrClaimProcess`", EXIT = "keeps a completing button and an exit";
  const good = verify([...reviewButtons(), BACK]);
  check("process completion: verify closes the button, exit and step rows of a page built as planned",
    () => [APPROVE, EXIT, STEP_ROW].every((l) => /✅ Done/.test(rowOf(good, l))), () => good.split("\n").filter((l) => /process/.test(l)));
  const asMenu = verify([{ name: "ReviewButton", type: "crt.Button", menuItems: reviewButtons("crt.MenuItem") }, BACK]);
  check("process completion: a crt.MenuItem in place of a planned button is ❌ in the button row and in the step row",
    () => /❌ MISSING.*is a .crt.MenuItem./.test(rowOf(asMenu, APPROVE)) && /❌ MISSING.*not a .crt.Button./.test(rowOf(asMenu, STEP_ROW)),
    () => [rowOf(asMenu, APPROVE), rowOf(asMenu, STEP_ROW)]);
  const stray = verify([...reviewButtons(), BACK], [...selected, { name: "UsrGhostButton", validate: false }]);
  check("process completion: a step that selects a button the page does not have is ❌",
    () => /❌ MISSING.*UsrGhostButton., which the built page does not have/.test(rowOf(stray, STEP_ROW)), () => rowOf(stray, STEP_ROW));
  check("process completion: a step that selects no button is ❌, and one whose buttons were not read stays open",
    () => /❌ MISSING.*selects no completing button/.test(rowOf(verify([...reviewButtons(), BACK], []), STEP_ROW))
      && /⚠ verify.*buttons were not read/.test(rowOf(verify([...reviewButtons(), BACK], null), STEP_ROW)),
    () => [rowOf(verify([...reviewButtons(), BACK], []), STEP_ROW), rowOf(verify([...reviewButtons(), BACK], null), STEP_ROW)]);
  const noRequest = verify([{ name: "ReviewButton_approve", type: "crt.Button" }, reviewButtons()[1], BACK]);
  check("process completion: a button that must fill parameters and sends no request is ❌",
    () => /❌ MISSING.*Classic fills .Result. = .Approve./.test(rowOf(noRequest, APPROVE)), () => rowOf(noRequest, APPROVE));
  check("process completion: the template's SaveButton left on such a page is ❌",
    () => /❌ MISSING.*keeps the template's .SaveButton./.test(rowOf(verify([...reviewButtons(), BACK, { name: "SaveButton", type: "crt.Button", clicked: { request: "crt.SaveRecordRequest" } }]), EXIT)));

  // ---- Save ----
  const SKIPS = "saveEntityInChain: function(cb, scope) { Ext.callback(cb, scope); }, onSaved: function() { this.acceptProcessElement(); }";
  const skipping = run({ entity: "UsrClaim", methods: SKIPS });
  check("process completion: a Save that never wrote the record becomes CompleteStepButton with no request",
    () => only(skipping) === "CompleteStepButton:complete-return" && built(skipping, "CompleteStepButton")?.request === null
      && /`CompleteStepButton` with no `clicked` request and no `crt.SaveRecordRequest`/.test(skipping.plan), () => [only(skipping), skipping.changeSet.tableElements]);
  const saving = run({ entity: "UsrClaim", methods: "onSaved: function() { this.acceptProcessElement(); }" });
  check("process completion: a Save that wrote the record and completed after it stays the template's SaveButton",
    () => only(saving) === "SaveButton:complete-save" && !built(saving, "SaveButton") && !/Remove the Freedom template's `SaveButton`/.test(saving.plan), () => only(saving));
  const ownSave = run({ entity: "UsrClaim", methods: "onSaved: function() { this.acceptProcessElement(); }, finish: function() { this.save(); }", diff: [button("FinishButton", "finish")] });
  check("process completion: another button that saves the record sends crt.SaveRecordRequest",
    () => built(ownSave, "FinishButton")?.request === "crt.SaveRecordRequest", () => ownSave.changeSet.tableElements);

  // ---- questions the plan cannot be approved without ----
  const message = { methods: "init: function() { this.sandbox.subscribe('Done', this.onDone, this); }, onDone: function() { this.acceptProcessElement(); }" };
  const asked = run(message);
  check("process completion: a step only a message ends asks which button ends it",
    () => asked.processCompletionBlockers.length === 1 && /`onDone`/.test(asked.processCompletionBlockers[0]) && /PLAN INCOMPLETE — what ends the process step is not settled/.test(asked.plan),
    () => asked.processCompletionBlockers);
  const answered = run(message, { processPage: processPage({ completions: { onDone: { button: "FinishButton", caption: "Finish", behaviour: "complete-return" } } }) });
  check("process completion: the user's button is planned and checked, and the question is closed",
    () => answered.processCompletionBlockers.length === 0 && only(answered) === "FinishButton:complete-return" && /a new button `FinishButton`/.test(answered.plan)
      && /\[process button\] Finish/.test(answered.checklist), () => [answered.processCompletionBlockers, only(answered)]);
  const nothing = run({ methods: "init: function() { }" });
  check("process completion: a page on which nothing ends the step is never planned in silence",
    () => /nothing on the page ends the step/.test(nothing.processCompletionBlockers[0] || ""), () => nothing.processCompletionBlockers);
  const TWO_WAYS = { methods: "go: function() { if (this.get('A')) { this.save(); } else { this.cancelProcessElement(); } }, onSaved: function() { this.acceptProcessElement(); }", diff: [button("EndButton", "go")] };
  const twoWays = run(TWO_WAYS, { processPage: processPage({ handlers: { SaveButton: "close-open" } }) });
  check("process completion: a button that ends the step in two ways asks which one stays",
    () => twoWays.processCompletionBlockers.some((x) => /"EndButton" ends the step in more than one way/.test(x)), () => twoWays.processCompletionBlockers);
  const decided = run(TWO_WAYS, { processPage: processPage({ handlers: { EndButton: "complete-no-save" } }) });
  check("process completion: the recorded answer settles it",
    () => decided.processCompletionBlockers.length === 0 && /EndButton:complete-no-save/.test(only(decided)), () => [decided.processCompletionBlockers, only(decided)]);
  const noRecord = (extra) => run({ entity: "UsrClaim", methods: SKIPS }, { processPage: processPage({ steps: [{ ...STEP, record: "none" }], ...extra }) });
  // A page on a process template loads the record a page parameter names; its fields are bound as `<record>.<column>`.
  const field = (name, bindTo) => `{ operation: "insert", name: "${name}", parentName: "Header", propertyName: "items", values: { bindTo: "${bindTo}" } }`;
  const dataModel = ([name, entity]) => `"${name}": { entitySchemaName: "${entity}", primaryColumnValue: { bindTo: "${name}Id" } }`;
  const loaded = (records, { entity = "", ...extra } = {}) => runMigration({ entity: "?", seed: [...seed, { pkg: "CrtWizards7x", body: body("BasePageProcessTemplate.js") }], processPage: processPage(),
    schemas: [{ pkg: "UsrClaims", body: `define("UsrStepPage", [], function() { return { entitySchemaName: "${entity}", dataModels: { ${records.map(dataModel).join(", ")} },
      diff: [${field("ClaimName", "Claim.UsrName")}, ${field("Note", "Note")}] }; });` }], entityColumns: { UsrName: "Text" }, ...extra });
  check("process completion: a template page that loads one record keeps its object, binds the record's fields to columns and leaves the others parameters",
    () => { const r = loaded([["Claim", "UsrClaim"]]); return r.processPage.kind === PROCESS_KIND.TEMPLATE && r.processPage.object === "UsrClaim" && r.processPage.parameters.join() === "Note"
      && /PDS\.UsrName/.test(r.plan) && /page parameter Note/.test(r.plan) && /It shows a record of `UsrClaim`.*in Classic the page parameter `ClaimId`/.test(r.plan); });
  check("process completion: a template page that loads a record asks for it when the step passes none; `none` makes it work on parameters",
    () => { const none = { stepsResolved: true, evidence: "x", steps: [{ ...STEP, record: "none" }] }; return /passes no record and the page shows the object UsrClaim/.test(loaded([["Claim", "UsrClaim"]], { processPage: none }).processPage.completionIssues.join())
      && loaded([["Claim", "UsrClaim"]], { processPage: { ...none, record: "none" } }).processPage.object === null; });
  check("process completion: a template page that loads several records names each one, and its fields keep their record",
    () => { const r = loaded([["Claim", "UsrClaim"], ["Owner", "Contact"]]); return r.processPage.object === null && r.processPage.parameters.join() === "Claim.UsrName,Note"
      && /loads 2 records \(`Claim` of `UsrClaim`, `Owner` of `Contact`\)/.test(r.plan); });
  check("process completion: a template page that names an object itself loads no other record, as in Classic",
    () => { const r = loaded([["Claim", "UsrClaim"]], { entity: "UsrOther" }); return r.processPage.object === null && r.processPage.records.length === 0; });
  check("process completion: a page with an object whose step passes no record asks record or none; `none` drops the object",
    () => /passes no record/.test(noRecord({}).processCompletionBlockers[0] || "") && noRecord({ record: "record" }).processCompletionBlockers.length === 0
      && noRecord({ record: "none" }).processPage.object === null, () => noRecord({}).processCompletionBlockers);
  const cliManifest = (extra) => JSON.stringify({ ...manifest(page(message)), planMeta: FULL_PLANMETA, placement: FULL_PLACEMENT, projectConventions: FULL_CONVENTIONS, ...extra });
  const cli = runMigrate(["-", "--plan"], { input: cliManifest() });
  check("process completion (CLI): --plan with an open question exits 2 and stderr names it",
    () => cli.status === 2 && /what ends the process step is not settled: the page's method `onDone`/.test(cli.stderr || ""), () => ({ status: cli.status, stderr: (cli.stderr || "").slice(0, 600) }));

  // ---- a record page a step opens ----
  const RECORD = { entity: "UsrClaim", mixin: false, diff: [button("UsrEnd", "go")], methods: "go: function() { this.acceptProcessElement(); }" };
  const opened = run(RECORD);
  const ordinary = run(RECORD, { processPage: undefined });
  check("process completion: a record page a step opens keeps its whole plan and gains the process section",
    () => opened.processPage.kind === PROCESS_KIND.OPENED && /### Process page/.test(opened.plan) && /\(list page\)/.test(opened.plan)
      && opened.signalsMissing.length === ordinary.signalsMissing.length && !/\(process page\)/.test(pageTitleOf(opened)),
    () => [opened.processPage?.kind, pageTitleOf(opened)]);
  check("process completion: the same page with no recorded step is an ordinary record page",
    () => ordinary.processPage === null && !/### Process page/.test(ordinary.plan));
  check("process completion: the kind read from a manifest that was not run is the run's",
    () => processKindOfManifest(manifest(REVIEW)) === PROCESS_KIND.MIXIN && processKindOfManifest(manifest(page(RECORD))) === PROCESS_KIND.OPENED
      && processKindOfManifest(manifest(page(RECORD), { processPage: undefined })) === null);
}
