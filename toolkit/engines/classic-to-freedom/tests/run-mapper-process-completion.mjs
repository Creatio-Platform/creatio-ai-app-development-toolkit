// PROCESS PAGES THAT END THEIR STEP FROM THEIR OWN CODE. Such a page mixes in the process API instead of extending a
// process template, so what each button does is followed through the page's methods. These checks hold the reading
// (engine/process-completion.mjs), the three kinds of page, the plan and the built buttons, and the `--verify` rows
// that refuse a menu item in place of a button and a step that selects nothing.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import path from "node:path";
import { parseSchema } from "../engine/engine.mjs";
import { pageTitleOf } from "../engine/designspec.mjs";
import { processRepointSection } from "../engine/manual-handover.mjs";
import { looseCompletions, pageCodeOf, pressOf } from "../engine/process-completion.mjs";
import { PROCESS_KIND, processKindOfManifest } from "../engine/process-page.mjs";

export function runProcessCompletionChecks({ check, runMigration, runMigrate, renderVerify, checklistOpts, CLEAN_SEED, FULL_PLANMETA, FULL_PLACEMENT,
  FULL_CONVENTIONS, FIX }) {
  const body = (f) => fs.readFileSync(path.join(FIX, "process-page", f), "utf8");
  const seed = [...CLEAN_SEED, { pkg: "CrtUIPlatform7x", body: body("BasePageV2_card.js") }];
  const STEP = { process: "UsrClaimProcess", element: "ReviewClaim", caption: "Review the claim", consent: "approved", record: "passed",
    container: "process", versionState: "active", writable: true, resultBranches: false, conditions: [], timerStart: false, readsParameters: false };
  const processPage = (extra = {}) => ({ stepsResolved: true, evidence: "the user named one process", steps: [STEP], ...extra });
  // A page with the process mixin (or none), its methods and its own diff operations.
  const button = (name, click, caption = name) => `{ operation: "insert", name: "${name}", parentName: "LeftContainer", propertyName: "items", values: { itemType: 5, caption: "${caption}", click: { bindTo: "${click}" } } }`;
  const page = ({ entity = "", methods = "", diff = [], mixin = true, name = "UsrStepPage", head = "" }) => `define("${name}", [], function() { return {
    entitySchemaName: "${entity}", ${mixin ? 'mixins: { P: "Terrasoft.CustomProcessPageV2Utilities" },' : ""} ${head} methods: { ${methods} }, diff: [${diff.join(",")}] }; });`;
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
  const failing = "function(e) { throw new Error(e); }";
  const handedOver = [`this.log(${failing});`, `var fail = ${failing}; this.log(fail);`, "this.log(this.fail, this);"];
  check("process completion: a callback that only throws does not end the path of its caller; a method called directly does",
    () => handedOver.every((call) => one(`go: function() { ${call} this.set('Result', 'Approve'); this.acceptProcessElement(); }, fail: ${failing}`)?.sets[0].value === "Approve")
      && press(`go: function() { this.fail(); this.acceptProcessElement(); }, fail: ${failing}`).completions.length === 0);
  check("process completion: what a callback sets before it throws is not a fact of its caller",
    () => one("go: function() { this.log(function(e) { this.set('Result', 'Failed'); throw e; }); this.acceptProcessElement(); }").sets.length === 0);
  const sets = (methods) => one(methods).sets.map((x) => `${x.name}=${x.value}`).join();
  check("process completion: parameters set before the call are kept with a literal value, or as computed; a self-copy is dropped",
    () => sets("go: function() { this.set('Code', 'New'); this.$Note = this.get('Other'); this.set('Same', this.get('Same')); this.acceptProcessElement(); }") === "Code=New,Note=null");
  check("process completion: cancelProcessElement sends no attribute",
    () => { const c = one("go: function() { this.set('Code', 'New'); this.cancelProcessElement(); }"); return !c.sent && c.sets.length === 0; });
  check("process completion: methods that call each other end the walk",
    () => press("go: function() { this.b(); }, b: function() { this.go(); }").completions.length === 0);
  check("process completion: a local function that calls itself ends the walk, and what follows it is read",
    () => one("go: function() { var next = function(i) { if (i < 3) { next(i + 1); } }; next(0); this.acceptProcessElement(); }")?.api === "acceptProcessElement"
      && press("go: function() { function f() { f(); } f(); this.acceptProcessElement(); }").completions.length === 1);
  // A path that leaves a helper early still reaches what its caller does next.
  check("process completion: a helper that returns before it validates is no validation",
    () => one("go: function() { this.check(); this.acceptProcessElement(); }, check: function() { if (this.get('Skip')) { return true; } return this.validate(); }").validated === false
      && one("go: function() { if (this.check()) { this.acceptProcessElement(); } }, check: function() { if (!this.validate()) { return false; } return true; }").validated === true);
  check("process completion: a parameter a helper sets before an early return differs by path",
    () => sets("go: function() { this.decide(); this.acceptProcessElement(); }, decide: function() { if (this.get('A')) { this.set('Result', 'Approve'); return; } this.set('Result', 'Reject'); }") === "Result=null"
      && sets("go: function() { this.decide(); this.acceptProcessElement(); }, decide: function() { if (this.get('A')) { this.set('Result', 'A'); return 1; } else { this.set('Result', 'A'); return 2; } }") === "Result=A");
  const saveIf = (first, second) => one(`go: function() { this.save(); }, onSaved: function() { this.acceptProcessElement(); }, saveEntityInChain: function(cb, scope) { if (this.get('A')) { ${first} } else { ${second} } }`).record;
  const SKIP = "Ext.callback(cb, scope);", WRITE = "this.callParent(arguments);";
  check("process completion: a record saved on one branch only is `mixed`, whichever branch comes first",
    () => saveIf(SKIP, WRITE) === "mixed" && saveIf(WRITE, SKIP) === "mixed" && saveIf(WRITE, WRITE) === "written" && saveIf(SKIP, SKIP) === "skipped"
      && one("go: function() { if (this.get('A')) { this.saveEntity(); } this.acceptProcessElement(); }").record === "mixed");
  // A variable written on one branch, in a callback or in a loop settles no later condition and no value.
  const flag = (write) => press(`go: function() { var ok = true; ${write} if (ok) { this.acceptProcessElement(); } }`).completions.length;
  check("process completion: a flag that may have changed leaves the condition open",
    () => flag("if (!this.get('A')) { ok = false; }") === 1 && flag("this.each(function() { ok = false; });") === 1 && flag("for (var i = 0; i < 3; i++) { ok = false; }") === 1
      && flag("ok = false;") === 0);
  check("process completion: a value written on one branch is computed, not the last literal",
    () => sets("go: function() { var r = 'Yes'; if (this.get('A')) { r = 'No'; } this.set('Result', r); this.acceptProcessElement(); }") === "Result=null"
      && sets("go: function() { var r = 'Yes'; this.set('Result', r); this.acceptProcessElement(); }") === "Result=Yes");
  check("process completion: a parameter the method writes, or a callback names again, is not the caller's literal",
    () => press("go: function() { this.end(false); }, end: function(v) { v = this.get('A'); if (v) { this.acceptProcessElement(); } }").completions.length === 1
      && press("go: function() { this.end(false); }, end: function(v) { this.ask(function(v) { if (v) { this.acceptProcessElement(); } }); }").completions.length === 1);
  check("process completion: a method, or a local function, handed over by name is followed",
    () => ["this.asyncValidate(this.acceptProcessElement, this);", "this.asyncValidate(this.acceptProcessElement.bind(this));", "var done = function() { this.acceptProcessElement(); }; this.asyncValidate(done, this);",
      "function done() { this.acceptProcessElement(); } this.save({ callback: done, scope: this });", "var done = this.acceptProcessElement; this.asyncValidate(done, this);"]
      .every((code) => one(`go: function() { ${code} }`)?.validated === true));
  const END = "end: function(v) { if (v) { if (!this.validate()) { return; } } this.completeExecution(); }";
  check("process completion: `.call` and `.apply` hand over the same arguments as the plain call",
    () => ["this.end(true)", "this.end.call(this, true)", "this.end.apply(this, [true])"].every((call) => one(`go: function() { ${call}; }, ${END}`).validated === true)
      && one(`go: function() { this.pass(true); }, pass: function() { this.end.apply(this, arguments); }, ${END}`).validated === true);
  const platform = (call) => { const c = one(`go: function() { this.set('Code', 'New'); ${call} }`); return [c.api, c.validated, c.sent, c.sets.length].join(); };
  check("process completion: each completing call of the platform has its own validation and parameters",
    () => platform("this.completeProcessElementWithVerification();") === "completeProcessElementWithVerification,true,true,1"
      && platform("this.completeProcessElement();") === "completeProcessElement,false,true,1"
      && platform("this.saveProcessParameters(); this.completeExecution();") === "completeExecution,false,true,1"
      && platform("this.completeExecution();") === "completeExecution,false,false,0");
  check("process completion: a completing call in a switch, a loop, a try or its handler is found",
    () => ["switch (this.get('A')) { case 1: this.acceptProcessElement(); break; default: break; }", "while (this.get('A')) { this.acceptProcessElement(); }",
      "do { this.acceptProcessElement(); } while (this.get('A'));", "try { this.acceptProcessElement(); } catch (e) { this.log(e); }", "try { return this.load(); } catch (e) { this.acceptProcessElement(); }",
      "try { return 1; } finally { this.acceptProcessElement(); }"].every((code) => press(`go: function() { ${code} }`).completions.length === 1));
  const closing = (methods) => { const p = press(methods); return `${p.closes},${p.onlyCloses}`; };
  check("process completion: a click that saves, sets or calls something before it closes the page does more than close it",
    () => closing("go: function() { this.sandbox.publish('BackHistoryState'); }") === "true,true" && closing("go: function() { this.onCloseClick(); }") === "true,true"
      && closing("go: function() { console.log(Object.keys(this.get('A'))); this.onCloseClick(); }") === "true,true"
      && closing("go: function() { this.save({ callback: function() { this.sandbox.publish('BackHistoryState'); } }); }") === "true,false"
      && closing("go: function() { this.callService({}); this.onCloseClick(); }") === "true,false" && closing("go: function() { this.set('A', 1); this.onCloseClick(); }") === "true,false");
  const links = Array.from({ length: 30 }, (_, i) => `m${i}: function() { this.m${i + 1}(); }`).join(", ");
  const chain = (last) => `go: function() { this.m0(); }, ${links}, m30: function() { ${last} }`;
  const long = (last) => `go: function() { ${"this.a = 1; ".repeat(7000)} ${last} }`;
  check("process completion: a walk that stops at its limit says so when the code can end the step, and not otherwise",
    () => press(chain("this.acceptProcessElement();")).truncated && !press(chain("this.log('x');")).truncated && press(long("this.acceptProcessElement();")).truncated && !press(long("")).truncated);
  check("process completion: a completing method only a message leads to is loose; one a button reaches is not",
    () => {
      const code = pageCodeOf([parseSchema(page({ methods: "init: function() { this.sandbox.subscribe('Done', this.onDone, this); }, onDone: function() { this.acceptProcessElement(); }, go: function() { this.acceptProcessElement(); }" }), "P")]);
      return looseCompletions(code, pressOf(code, "go").reached, () => true).map((x) => x.name).join() === "onDone";
    });

  // What a subscription receives runs when the message comes, whichever way the function is written.
  const onMessage = (fn, call = "this.sandbox.subscribe") => `go: function() { var self = this; var done = function() { self.validate(); self.acceptProcessElement(); }; ${call}('Done', ${fn}, this); this.onCloseClick(); }`;
  const SUBSCRIBED = ["function() { self.validate(); self.acceptProcessElement(); }", "done", "function() { this.acceptProcessElement(); }.bind(this)", "done.bind(this)"];
  const looseOf = (methods) => { const code = pageCodeOf([parseSchema(page({ methods }), "P")]);
    return looseCompletions(code, pressOf(code, "go").reached, () => true).map((x) => `${x.name}:${x.onMessage ? "message" : "code"}:${x.press.completions.length}`).join(); };
  check("process completion: a function handed to a subscription is no part of the press, and its method is listed as ending the step on a message",
    () => SUBSCRIBED.every((fn) => press(onMessage(fn)).completions.length === 0 && press(onMessage(fn)).closes && looseOf(onMessage(fn)) === "go:message:1")
      && press(onMessage(SUBSCRIBED[0], "this.model.on")).completions.length === 0,
    () => SUBSCRIBED.map((fn) => [press(onMessage(fn)).completions, looseOf(onMessage(fn))]));
  check("process completion: what a subscribed function validates, sets or calls is no fact of the press",
    () => { const after = (fn) => press(`go: function() { var ok = true; this.sandbox.subscribe('Done', ${fn}, this); if (ok) { this.acceptProcessElement(); } }`);
      const c = after("function() { ok = false; this.validate(); this.set('Result', 'Late'); this.callService(); }");
      return c.completions.length === 1 && !c.completions[0].validated && c.completions[0].sets.length === 0 && c.other.join() === "this.sandbox.subscribe"; });
  check("process completion: a subscribed function sees no value a variable had when it was subscribed",
    () => looseOf("go: function() { var ready = false; this.sandbox.subscribe('Done', function() { if (ready) { this.acceptProcessElement(); } }, this); ready = true; }") === "go:message:1");
  check("process completion: a method that subscribes is listed also when a method that ends the step calls it",
    () => looseOf("go: function() { }, row: function() { this.listen(); this.acceptProcessElement(); }, listen: function() { this.sandbox.subscribe('Done', function() { this.acceptProcessElement(); }, this); }")
      === "row:code:1,listen:message:1");
  // `switch`: a case with no `break` goes on into the next one.
  const cases = (code) => one(`go: function() { switch (this.get('A')) { ${code} } this.acceptProcessElement(); }`);
  check("process completion: a case with no `break` shares what the next case does",
    () => cases("case 'a': case 'b': this.validate(); break; default: return;")?.validated === true
      && cases("case 'a': this.set('Result', 'A'); case 'b': this.validate(); break; default: return;")?.validated === true
      && cases("case 'a': this.validate(); case 'b': break; default: return;")?.validated === false
      && cases("default: case 'a': this.validate();")?.validated === true);
  check("process completion: a case that breaks, returns or throws does not go on into the next one",
    () => cases("case 'a': this.set('Result', 'A'); break; default: this.set('Result', 'A');").sets[0].value === "A"
      && cases("case 'a': return; default: this.validate();").validated === true && cases("case 'a': throw new Error('x'); default: this.validate();").validated === true
      && cases("case 'a': if (this.get('B')) { break; } this.validate(); break; default: this.validate();").validated === false
      && cases("case 'a': this.validate(); break;").validated === false);
  check("process completion: a `break` of a loop inside a case ends the loop, not the case",
    () => cases("case 'a': while (this.get('B')) { break; } this.validate(); break; default: return;").validated === true
      && press("go: function() { while (this.get('A')) { switch (this.get('B')) { case 1: continue; default: this.acceptProcessElement(); } } }").completions.length === 1
      && one("go: function() { for (var i = 0; i < 3; i++) { if (this.get('A')) { break; } } this.validate(); this.acceptProcessElement(); }").validated === true);
  const looped = (code, kind = (body) => `while (this.get('L')) { ${body} }`) => one(`go: function() { ${kind(code)} }`);
  const LEAVES = ["switch (this.get('A')) { case 1: continue; default: this.validate(); }", "if (this.get('A')) { continue; } else { this.validate(); }",
    "if (this.get('A')) { this.validate(); } else { break; }", "switch (this.get('A')) { case 1: if (this.get('B')) { continue; } this.validate(); break; default: return; }"];
  check("process completion: a path that leaves the round of a loop takes no validation from what follows it there",
    () => LEAVES.every((code) => looped(`${code} this.acceptProcessElement();`).validated === true)
      && looped("switch (this.get('A')) { case 1: break; default: this.validate(); } this.acceptProcessElement();").validated === false
      && looped("switch (this.get('A')) { case 1: break outer; default: this.validate(); } this.acceptProcessElement();", (body) => `outer: while (this.get('L')) { ${body} }`).validated === true,
    () => LEAVES.map((code) => looped(`${code} this.acceptProcessElement();`)));
  check("process completion: what such a path did still counts in a later round, and after the loop the path is one of the ways there",
    () => looped("switch (this.get('A')) { case 1: this.set('Result', 'Late'); continue; default: this.validate(); } this.acceptProcessElement();").sets.map((x) => x.name).join() === "Result"
      && LEAVES.every((code) => one(`go: function() { do { ${code} } while (this.get('L')); this.acceptProcessElement(); }`).validated === false)
      && one("go: function() { do { this.validate(); if (this.get('A')) { continue; } } while (this.get('L')); this.acceptProcessElement(); }").validated === true);
  // A subscription ends by naming the function it had: nothing runs, whatever object the call is made on.
  const ENDS = "onDone: function() { this.validate(); this.acceptProcessElement(); }";
  const UNSUBSCRIBE = ["Terrasoft.ServerChannel.un('m', this.onDone, this);", "this.sandbox.unsubscribe('m', this.onDone, this);", "this.grid.removeListener('m', this.onDone, this);", "this.un('m', this.onDone, this);"];
  check("process completion: a function handed over to end its subscription does not run, and the call is no work of the press",
    () => UNSUBSCRIBE.every((call) => { const p = press(`go: function() { ${call} this.onCloseClick(); }, ${ENDS}`); return p.completions.length === 0 && p.onlyCloses; }),
    () => UNSUBSCRIBE.map((call) => press(`go: function() { ${call} this.onCloseClick(); }, ${ENDS}`)));
  check("process completion: a page that subscribes and unsubscribes a method asks about that method",
    () => looseOf(`go: function() { }, init: function() { Terrasoft.ServerChannel.on('m', this.onDone, this); }, onDestroy: function() { ${UNSUBSCRIBE[0]} }, ${ENDS}`) === "onDone:code:1");
  check("process completion: a listener is a subscription under each name the platform has for it, also on the result of a call",
    () => ["this.grid.addListener", "this.getGrid().on", "this.getGrid().on.call"].every((call) => looseOf(onMessage(SUBSCRIBED[2], call)) === "go:message:1"));
  check("process completion: binding a method or a function is no work of its own, and the bound function is followed",
    () => ["this.acceptProcessElement.bind(this)", "function() { this.acceptProcessElement(); }.bind(this)", "done.bind(this)"].every((fn) => {
      const p = press(`go: function() { var done = function() { this.acceptProcessElement(); }; this.asyncValidate(${fn}); }`);
      return p.other.length === 0 && p.completions.length === 1 && p.completions[0].validated; })
      && closing("go: function() { this.asyncValidate(this.onCloseClick.bind(this)); }") === "true,true"
      && press("go: function() { this.grid.bind('click'); }").other.join() === "this.grid.bind");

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

  // The items of one menu may share a handler and differ by their tag.
  const menuPage = (items, extra = "") => ({ entity: "UsrClaim", methods: `onResult: function(tag) { this.processParameters.push({ key: "Result", value: tag }); this.completeExecution(); }, note: function() { this.log("x"); }${extra}`,
    diff: [`{ operation: "insert", name: "ReviewButton", parentName: "LeftContainer", propertyName: "items", values: { itemType: 5, caption: "Review", ${items} } }`] });
  const tagged = run(menuPage(`controlConfig: { menu: { items: [{ caption: "Approve", click: { bindTo: "onResult" }, tag: "approve" }, { caption: "Reject", click: { bindTo: "onResult" }, tag: "reject" }] } }`));
  check("process completion: menu items that share a handler are told apart by their tag in the plan, the build and the rows",
    () => { const names = ["ReviewButton_onResult_approve", "ReviewButton_onResult_reject"]; return tagged.processPage.buttons.map((b) => b.freedom).join() === names.join()
      && names.every((n) => built(tagged, n)?.request === `usr.${n}Clicked` && tagged.checklist.includes(n)); }, () => tagged.processPage.buttons);
  const ownClick = run(menuPage(`click: { bindTo: "note" }, controlConfig: { menu: { items: [{ caption: "Approve", click: { bindTo: "onResult" } }] } }`));
  check("process completion: the click of a button whose menu is split is put to the user",
    () => ownClick.changeSet.needsDecision.some((d) => d.kind === "process-menu-item" && /a click on 'ReviewButton' itself runs/.test(d.reason)), () => ownClick.changeSet.needsDecision);
  // A menu declared as elements of its own.
  const element = (name, type, parentName, propertyName, rest = "") => `{ operation: "insert", name: "${name}", parentName: "${parentName}", propertyName: "${propertyName}", values: { itemType: ${type}, caption: "${name}"${rest} } }`;
  const childMenu = (handlers) => { const parts = menuPage("menu: []"); return run({ ...parts, diff: [...parts.diff, element("MoreMenu", 8, "ReviewButton", "menu"),
    ...handlers.map(([name, click], i) => element(name, 9, i ? "MoreMenu" : "ReviewButton", i ? "items" : "menu", `, click: { bindTo: "${click}" }`))] }); };
  const allEnd = childMenu([["ApproveItem", "onResult"], ["RejectItem", "onResult"]]), oneEnds = childMenu([["ApproveItem", "onResult"], ["NoteItem", "note"]]);
  const emitted = (r, name) => r.changeSet.viewConfigDiff.filter((o) => o.name === name).length;
  check("process completion: menu items declared as elements become buttons once each, directly under the button and under a menu",
    () => allEnd.processPage.buttons.map((b) => b.freedom).join() === "ApproveItem,RejectItem" && ["ApproveItem", "RejectItem"].every((n) => emitted(allEnd, n) === 1) && emitted(allEnd, "ReviewButton") === 0,
    () => [allEnd.processPage.buttons, allEnd.changeSet.viewConfigDiff]);
  check("process completion: a declared menu keeps the item that does not end the step",
    () => emitted(oneEnds, "ApproveItem") === 1 && emitted(oneEnds, "ReviewButton") === 1 && /NoteItem/.test(JSON.stringify(oneEnds.changeSet.viewConfigDiff.find((o) => o.name === "ReviewButton"))),
    () => oneEnds.changeSet.viewConfigDiff);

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

  const buttonRow = (parts, viewConfig, extra) => { const m = manifest(page(parts), extra); return rowOf(renderVerify(runMigration(m), checklistOpts(m), { pages: { main: { viewConfig } } }).markdown, "[process button]"); };
  const sends = (name, request) => [{ name, type: "crt.Button", ...(request ? { clicked: { request } } : {}) }, BACK];
  const SKIPPING = { entity: "UsrClaim", methods: SKIPS };
  const OWN_SAVE = { entity: "UsrClaim", methods: "onSaved: function() { this.acceptProcessElement(); }, finish: function() { this.save(); }", diff: ["{ operation: 'remove', name: 'SaveButton' }", button("FinishButton", "finish")] };
  check("process completion: verify fails a save Classic never made and a missing save Classic made, and passes the right ones",
    () => /❌ MISSING.*never saved it/.test(buttonRow(SKIPPING, sends("CompleteStepButton", "crt.SaveRecordRequest"))) && !/❌/.test(buttonRow(SKIPPING, sends("CompleteStepButton")))
      && /❌ MISSING.*Classic saved the record/.test(buttonRow(OWN_SAVE, sends("FinishButton"))) && !/❌/.test(buttonRow(OWN_SAVE, sends("FinishButton", "crt.SaveRecordRequest"))),
    () => [buttonRow(SKIPPING, sends("CompleteStepButton")), buttonRow(OWN_SAVE, sends("FinishButton"))]);

  // ---- what else the handler did, and what it sets ----
  const plain = (r, name) => r.changeSet.requestHandlers.find((h) => h.element === name)?.classicHandler;
  const saveAndClose = run({ entity: "UsrClaim", mixin: false, diff: [button("UsrSaveAndClose", "go"), button("UsrEnd", "end")],
    methods: "go: function() { this.save({ callback: function() { this.sandbox.publish('BackHistoryState'); }, scope: this }); }, end: function() { this.callService({}); this.acceptProcessElement(); }" });
  check("process completion: a button that saves and closes keeps its handler; it is no close button",
    () => !/UsrSaveAndClose/.test(only(saveAndClose)) && plain(saveAndClose, "UsrSaveAndClose") === "go", () => [only(saveAndClose), saveAndClose.changeSet.requestHandlers]);
  check("process completion: the plan names the other work of a completing handler",
    () => /`end` does not run on the Freedom click — move its other work \(`this\.callService`\)/.test(saveAndClose.plan) && !/does not run on the Freedom click/.test(ownSave.plan));
  const FLAG = { entity: "UsrClaim", methods: "go: function() { this.set('IsBusy', true); this.set('Result', 'Done'); this.acceptProcessElement(); }", diff: [button("EndButton", "go")] };
  const withParameters = (pageParameters) => ({ processPage: processPage({ steps: [{ ...STEP, pageParameters }] }) });
  const endSets = (extra) => run(FLAG, extra).processPage.buttons.find((b) => b.classic === "EndButton").sets;
  check("process completion: an attribute that is no parameter of the step is not planned as one; without the list it is unconfirmed",
    () => endSets(withParameters(["Result"])).map((x) => x.name).join() === "Result" && endSets().every((x) => x.unconfirmed)
      && endSets({ processPage: processPage({ steps: [{ ...STEP, parameters: [{ page: "Result", process: "R" }] }] }) }).map((x) => `${x.name}:${!!x.unconfirmed}`).join() === "IsBusy:true,Result:false"
      && /`IsBusy`, `Result` is a page parameter and record all of them/.test(run(FLAG).plan), () => endSets());
  check("process completion: verify fails a button with no request only for a confirmed parameter",
    () => /❌ MISSING.*Classic fills/.test(buttonRow({ ...FLAG, diff: ["{ operation: 'remove', name: 'SaveButton' }", ...FLAG.diff] }, sends("EndButton"), withParameters(["Result"])))
      && /⚠ verify.*pageParameters/.test(buttonRow({ ...FLAG, diff: ["{ operation: 'remove', name: 'SaveButton' }", ...FLAG.diff] }, sends("EndButton"))));

  // A column the handler sets before the save is stored with the record; one set after it is not.
  const STORING = { entity: "UsrClaim", diff: ["{ operation: 'remove', name: 'SaveButton' }", button("FinButton", "go")],
    methods: "go: function() { this.set('UsrStatus', 'Approved'); this.set('IsBusy', true); this.save(); }, onSaved: function() { this.set('UsrName', 'Late'); this.acceptProcessElement(); }" };
  const STORED_FACTS = { ...withParameters(["Result"]), entityColumns: { UsrStatus: "Text", UsrName: "Text" } };
  const finSets = (extra, parts = STORING) => run(parts, extra).processPage.buttons.find((b) => b.classic === "FinButton").sets.map((x) => `${x.name}=${x.value}:${x.column ? "column" : x.unconfirmed}`).join();
  const storing = run(STORING, STORED_FACTS);
  check("process completion: a column set before the record save is planned with the save; a flag and a column set after the save are not",
    () => finSets(STORED_FACTS) === "UsrStatus=Approved:column" && /sets the record's columns `UsrStatus` = `Approved` and sends `crt\.SaveRecordRequest`/.test(storing.plan)
      && storing.changeSet.requestHandlers.some((h) => h.element === "FinButton"), () => [finSets(STORED_FACTS), storing.changeSet.requestHandlers]);
  check("process completion: a column set before the save is kept for a completion that sends nothing back, and dropped when the record is not saved",
    () => finSets(STORED_FACTS, { ...STORING, methods: "go: function() { this.set('UsrStatus', 'Approved'); this.save(); }, onSaved: function() { this.completeExecution(); }" }) === "UsrStatus=Approved:column"
      && finSets(STORED_FACTS, { ...STORING, methods: "go: function() { this.set('UsrStatus', 'Approved'); this.acceptProcessElement(); }" }) === "");
  check("process completion: a stored column that is a page parameter too stays a parameter where the step sends it, and a column where it sends nothing",
    () => { const both = { ...STORED_FACTS, ...withParameters(["UsrStatus"]) }; const ends = (api) => finSets(both, { ...STORING, methods: `go: function() { this.set('UsrStatus', 'Approved'); this.save(); }, onSaved: function() { this.${api}(); }` });
      return ends("acceptProcessElement") === "UsrStatus=Approved:undefined" && ends("completeExecution") === "UsrStatus=Approved:column"; });
  check("process completion: with the object's columns not recorded, what the save found filled is asked about",
    () => finSets(withParameters(["Result"])) === "UsrStatus=Approved:column,IsBusy=true:column" && /⚠ read whether `UsrStatus`, `IsBusy` is a column of the page's object/.test(run(STORING, withParameters(["Result"])).plan),
    () => finSets(withParameters(["Result"])));
  check("process completion: verify fails a button that saves without the column Classic set",
    () => /❌ MISSING.*the record would be saved without them/.test(buttonRow(STORING, sends("FinButton", "crt.SaveRecordRequest"), STORED_FACTS)) && !/❌/.test(buttonRow(STORING, sends("FinButton", "usr.FinButtonClicked"), STORED_FACTS)),
    () => buttonRow(STORING, sends("FinButton", "crt.SaveRecordRequest"), STORED_FACTS));

  // ---- questions the plan cannot be approved without ----
  const message = { methods: "init: function() { this.sandbox.subscribe('Done', this.onDone, this); }, onDone: function() { this.acceptProcessElement(); }" };
  const asked = run(message);
  check("process completion: a step only a message ends asks which button ends it",
    () => asked.processCompletionBlockers.length === 1 && /`onDone`/.test(asked.processCompletionBlockers[0]) && /PLAN INCOMPLETE — what ends the process step is not settled/.test(asked.plan),
    () => asked.processCompletionBlockers);
  const inline = { methods: "listen: function() { this.sandbox.subscribe('Done', function() { this.acceptProcessElement(); }, this); }", diff: [button("ListenButton", "listen")] };
  const askedInline = run(inline);
  const inlineAnswer = run(inline, { processPage: processPage({ completions: { listen: { button: "FinishButton", behaviour: "complete-return" } } }) });
  check("process completion: a button that only subscribes to the message that ends the step does not end it, and the plan asks which button does",
    () => askedInline.processPage.buttons.length === 0 && askedInline.processCompletionBlockers.length === 1
      && /`listen` subscribes to a message that ends the step, and no button does it/.test(askedInline.processCompletionBlockers[0])
      && inlineAnswer.processCompletionBlockers.length === 0 && only(inlineAnswer) === "FinishButton:complete-return",
    () => [askedInline.processPage.buttons, askedInline.processCompletionBlockers, inlineAnswer.processCompletionBlockers]);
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
  const CHOICE = { methods: "go: function() { if (this.get('A')) { this.processParameters.push({ key: 'Result', value: 'X' }); this.completeExecution(); } else { this.processParameters.push({ key: 'Code', value: 'Y' }); this.validate(); this.completeExecution(); } }", diff: [button("EndButton", "go")] };
  const chosen = (behaviour) => run(CHOICE, { processPage: processPage({ handlers: { EndButton: behaviour } }) }).processPage.buttons.find((b) => b.classic === "EndButton").sets.map((x) => `${x.name}=${x.value}`).join();
  check("process completion: the answer keeps the parameters of the way the user chose, and all of them when none matches",
    () => chosen("complete-return") === "Code=Y" && chosen("complete-return-unchecked") === "Result=X" && chosen("complete-save") === "Result=null,Code=null" && chosen("close-open") === "",
    () => ["complete-return", "complete-return-unchecked", "complete-save", "close-open"].map(chosen));
  const mixed = run({ entity: "UsrClaim", methods: "onSaved: function() { this.acceptProcessElement(); }, saveEntityInChain: function(cb, scope) { if (this.get('A')) { Ext.callback(cb, scope); } else { this.callParent(arguments); } }" });
  check("process completion: a Save that writes the record on some paths only asks the user",
    () => mixed.processCompletionBlockers.some((x) => /"SaveButton" ends the step in more than one way/.test(x)), () => mixed.processCompletionBlockers);
  const LONG = { methods: `${chain("this.acceptProcessElement();")}, end: function() { this.acceptProcessElement(); }`, diff: [button("LongButton", "go"), button("EndButton", "end")] };
  const tooLong = run(LONG), notStep = run(LONG, { processPage: processPage({ handlers: { LongButton: "none" } }) });
  check("process completion: a button whose code is too long to follow asks, beside one that completes; `none` keeps its handler",
    () => tooLong.processCompletionBlockers.some((x) => /"LongButton" may end the step, and its code is too long/.test(x)) && notStep.processCompletionBlockers.length === 0
      && !/LongButton/.test(only(notStep)) && plain(notStep, "LongButton") === "go", () => [tooLong.processCompletionBlockers, notStep.processCompletionBlockers]);
  const noRecord = (extra) => run({ entity: "UsrClaim", methods: SKIPS }, { processPage: processPage({ steps: [{ ...STEP, record: "none" }], ...extra }) });
  // A hashed or encrypted page parameter: the type comes from the page's own attribute, or from the manifest.
  const SECRETS = ["UsrPin", "UsrHash"], TYPES = { UsrPin: "SECURE_TEXT", UsrHash: "HASH_TEXT", UsrRemark: "TEXT" };
  const inputOf = (name) => `{operation:"insert",name:"${name}",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"${name}",dataValueType:Terrasoft.DataValueType.TEXT}}`;
  const attributeOf = ([name, type]) => `${name}: { dataValueType: Terrasoft.DataValueType.${type}, value: "classic-${name}" }`;
  const attributesOf = (types) => `attributes: {${Object.entries(types).map(attributeOf).join()}},`;
  const secretStep = processPage({ steps: [{ ...STEP, pageParameters: Object.keys(TYPES) }] });
  const secretRun = (over, extra) => run({ methods: "go: function() { this.acceptProcessElement(); }", diff: [button("UsrEnd", "go"), ...Object.keys(TYPES).map(inputOf)], ...over }, { processPage: secretStep, ...extra });
  const ON_TEMPLATE = [...seed, { pkg: "CrtWizards7x", body: body("BasePageProcessTemplate.js") }];
  const secretRuns = () => [secretRun({ entity: "UsrClaim", head: attributesOf(TYPES) }, { entityColumns: { UsrName: "Text" } }),
    secretRun({ entity: "", mixin: false, head: attributesOf(TYPES) }, { entity: "?", seed: ON_TEMPLATE, entityColumns: undefined }),
    secretRun({ entity: "", mixin: false }, { entity: "?", seed: ON_TEMPLATE, entityColumns: { UsrPin: { type: "SecureText" }, UsrHash: { type: "HashText" }, UsrRemark: { type: "Text" } } })];
  const attributesIn = (r) => Object.assign({}, ...r.changeSet.viewModelConfigDiff.map((d) => d.values));
  const fieldOf = (r, name) => ({ values: r.changeSet.viewConfigDiff.find((o) => o.name === name)?.values, attribute: attributesIn(r)[name] });
  check("process completion: a hashed or encrypted page parameter gets a read-only field that reads nothing, and an ordinary one stays editable",
    () => secretRuns().every((r) => SECRETS.every((name) => { const f = fieldOf(r, name); return f.values.readOnly === true && !f.values.linkedValue && JSON.stringify(f.attribute) === "{}"; })
      && !fieldOf(r, "UsrRemark").values.readOnly && fieldOf(r, "UsrRemark").attribute.modelConfig.path === "PageParameters.UsrRemark" && !/classic-Usr/.test(JSON.stringify(r.changeSet.viewModelConfigDiff))),
    () => secretRuns().map((r) => Object.keys(TYPES).map((name) => fieldOf(r, name))));
  check("process completion: the plan says that a hashed or encrypted page parameter is not bound, and keeps it a parameter of the page",
    () => secretRuns().every((r) => r.processPage.parameters.join() === "UsrPin,UsrHash,UsrRemark" && /UsrPin \| Encrypted text \(not migrated\) \| page parameter UsrPin, not bound \| read-only/.test(r.plan)
      && /\[secret-column\].*UsrPin.*its field is not bound to it/.test(r.plan) && !/\[field-control\][^\n]*UsrPin/.test(r.plan)),
    () => secretRuns().map((r) => r.plan.split("\n").filter((l) => /UsrPin/.test(l)).map((l) => l.slice(0, 200))));

  // On a page with an object, a name no step gives is only taken for a parameter; a secret one is kept off the screen too.
  const unnamed = () => secretRun({ entity: "UsrClaim", head: attributesOf(TYPES) }, { entityColumns: { UsrName: "Text" }, processPage: processPage() });
  check("process completion: a hashed or encrypted parameter that no step names is not bound either, and the plan says so",
    () => { const r = unnamed(); return SECRETS.every((name) => { const f = fieldOf(r, name); return f.values.readOnly === true && !f.values.linkedValue && JSON.stringify(f.attribute) === "{}"; })
      && /UsrPin \| Encrypted text \(not migrated\) \| page parameter UsrPin, not bound \| read-only/.test(r.plan); },
    () => Object.keys(TYPES).map((name) => fieldOf(unnamed(), name)));
  const maskedInput = `{operation:"insert",name:"UsrRemark",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"UsrRemark",controlConfig:{protect:true}}}`;
  const maskedRun = (extra, over) => secretRun({ entity: "", mixin: false, diff: [button("UsrEnd", "go"), maskedInput], ...over }, { entity: "?", seed: ON_TEMPLATE, ...extra });
  const maskedRuns = () => [maskedRun({ entityColumns: { UsrRemark: { type: "Text" } } }), maskedRun({ entityColumns: undefined }), maskedRun({ entityColumns: undefined }, { head: attributesOf(TYPES) }),
    secretRun({ entity: "UsrClaim", head: attributesOf(TYPES), diff: [button("UsrEnd", "go"), maskedInput] }, { entityColumns: { UsrName: "Text" } })];
  check("process completion: a masked page parameter is a masked field on every kind of process page, and the plan names it",
    () => maskedRuns().every((r) => fieldOf(r, "UsrRemark").values.readOnly === true && fieldOf(r, "UsrRemark").attribute.modelConfig.path === "PageParameters.UsrRemark" && /\[secret-column\][^\n]*MASKED[^\n]*UsrRemark/.test(r.plan)),
    () => maskedRuns().map((r) => fieldOf(r, "UsrRemark")));

  // A page on a process template loads the record a page parameter names; its fields are bound as `<record>.<column>`.
  const field = (name, bindTo) => `{ operation: "insert", name: "${name}", parentName: "Header", propertyName: "items", values: { bindTo: "${bindTo}" } }`;
  const dataModel = ([name, entity]) => `"${name}": { entitySchemaName: "${entity}", primaryColumnValue: { bindTo: "${name}Id" } }`;
  const loaded = (records, { entity = "", fields = [], child = null, ...extra } = {}) => runMigration({ entity: "?", seed: [...seed, { pkg: "CrtWizards7x", body: body("BasePageProcessTemplate.js") }], processPage: processPage(),
    schemas: [{ pkg: "UsrClaims", body: `define("UsrStepPage", [], function() { return { entitySchemaName: "${entity}", dataModels: { ${records.map(dataModel).join(", ")} },
      diff: [${field("ClaimName", "Claim.UsrName")}, ${field("Note", "Note")}${fields.map((f) => ", " + f).join("")}] }; });` }, ...(child ? [{ pkg: "UsrClaimsAdd", body: `define("UsrStepPage", [], function() { return { diff: [${child}] }; });` }] : [])], entityColumns: { UsrName: "Text" }, ...extra });
  check("process completion: a template page that loads one record keeps its object, binds the record's fields to columns and leaves the others parameters",
    () => { const r = loaded([["Claim", "UsrClaim"]]); return r.processPage.kind === PROCESS_KIND.TEMPLATE && r.processPage.object === "UsrClaim" && r.processPage.parameters.join() === "Note"
      && /PDS\.UsrName/.test(r.plan) && /page parameter Note/.test(r.plan) && /It shows a record of `UsrClaim`.*in Classic the page parameter `ClaimId`/.test(r.plan); });
  check("process completion: a template page that loads a record asks for it when the step passes none; `none` makes it work on parameters",
    () => { const none = { stepsResolved: true, evidence: "x", steps: [{ ...STEP, record: "none" }] }; return /passes no record and the page shows the object UsrClaim/.test(loaded([["Claim", "UsrClaim"]], { processPage: none }).processPage.completionIssues.join())
      && loaded([["Claim", "UsrClaim"]], { processPage: { ...none, record: "none" } }).processPage.object === null; });
  check("process completion: a template page that works on parameters names the record's fields as such, not as parameters",
    () => { const r = loaded([["Claim", "UsrClaim"]], { processPage: processPage({ record: "none" }) }); return r.processPage.parameters.join() === "Note" && /record field Claim\.UsrName/.test(r.plan)
      && /page parameter Note/.test(r.plan) && /`Claim\.UsrName` showed columns of the record `Claim` of `UsrClaim`/.test(r.plan); });
  check("process completion: a page parameter named like a column of the record stays a parameter",
    () => { const one = loaded([["Claim", "UsrClaim"]], { entityColumns: { UsrName: "Text", Note: "Text" } }), both = loaded([["Claim", "UsrClaim"]], { fields: [field("ClaimNote", "Claim.Note")] });
      return one.processPage.parameters.join() === "Note" && /page parameter Note/.test(one.plan) && both.processPage.parameters.join() === "Note" && /PDS\.Note/.test(both.plan) && /page parameter Note/.test(both.plan); });
  const TWINS = { fields: [field("ClaimOwner", "Claim.Owner"), field("Owner", "Owner")], entityColumns: { UsrName: "Text", Owner: { type: "Lookup", ref: "Contact" } } };
  const ownerRows = (r) => r.plan.split("\n").filter((l) => /^\|.*Owner/.test(l) && /PDS\.|page parameter/.test(l));
  check("process completion: a record's field whose column has the name of a parameter keeps the column's type and stays editable",
    () => { const r = loaded([["Claim", "UsrClaim"]], TWINS), [own, parameter] = ownerRows(r); const attributes = JSON.stringify(r.changeSet.viewModelConfigDiff);
      return /Lookup \(Contact\) \| PDS\.Owner \| — \|/.test(own) && /page parameter Owner/.test(parameter) && !/linked/.test(own) && attributes.includes('"Claim_Owner":{"modelConfig":{"path":"PDS.Owner"}}'); },
    () => ownerRows(loaded([["Claim", "UsrClaim"]], TWINS)));
  check("process completion: a parameter's field a child layer removes does not count as one of that name",
    () => { const r = loaded([["Claim", "UsrClaim"]], { ...TWINS, child: "{ operation: 'remove', name: 'Owner' }" }); return ownerRows(r).length === 1 && /Lookup \(Contact\) \| PDS\.Owner/.test(ownerRows(r)[0])
      && r.changeSet.viewConfigDiff.some((o) => o.name === "Owner") && r.processPage.parameters.join() === "Note"; });
  // A page parameter is filled on the page or by the process, so its field is never a read-only value of a related record.
  const noteRow = (r) => r.plan.split("\n").find((l) => /^\|.*page parameter (?:Note|UsrRemark)/.test(l)) || "";
  const pathOf = (r, name) => r.changeSet.viewModelConfigDiff[0].values[name]?.modelConfig?.path;
  const untyped = loaded([["Claim", "UsrClaim"]]);
  check("process completion: a parameter's field on a page with an object stays editable and reads the page parameters; its unknown type is asked",
    () => /page parameter Note \| — \| — \|/.test(noteRow(untyped)) && pathOf(untyped, "Note") === "PageParameters.Note" && pathOf(untyped, "UsrName") === "PDS.UsrName"
      && untyped.changeSet.needsDecision.some((d) => d.kind === "field-control" && /Note/.test(d.reason)), () => [noteRow(untyped), untyped.changeSet.viewModelConfigDiff]);
  const remark = (steps) => run({ entity: "UsrClaim", methods: "go: function() { this.acceptProcessElement(); }", diff: [button("EndButton", "go"), field("Remark", "UsrRemark")] },
    { entityColumns: { UsrName: "Text" }, processPage: processPage({ steps }) });
  check("process completion: on a page with the mixin a name no step gives stays a value of a related record",
    () => pathOf(remark([{ ...STEP, pageParameters: ["UsrRemark"] }]), "UsrRemark") === "PageParameters.UsrRemark" && /linked/.test(noteRow(remark([STEP]))),
    () => [noteRow(remark([STEP])), noteRow(remark([{ ...STEP, pageParameters: ["UsrRemark"] }]))]);
  const templateButtons = (methods) => runMigration({ entity: "?", seed: [...seed, { pkg: "CrtWizards7x", body: body("BasePageProcessTemplate.js") }], processPage: processPage(),
    schemas: [{ pkg: "UsrClaims", body: page({ methods, mixin: false, diff: [button("UsrFinish", "go"), button("UsrNote", "note")] }) }] });
  const readingRow = (methods) => runMigration({ entity: "?", seed: [...seed, { pkg: "CrtWizards7x", body: body("BasePageProcessTemplate.js") }], entityColumns: { UsrStatus: "Text", Note: "Text" },
    processPage: processPage({ steps: [{ ...STEP, pageParameters: ["Result"] }] }), schemas: [{ pkg: "UsrClaims",
      body: `define("UsrStepPage", [], function() { return { entitySchemaName: "", dataModels: { ${dataModel(["Claim", "UsrClaim"])} }, methods: { ${methods} }, diff: [${button("UsrFinish", "go")}] }; });` }] })
    .plan.split("\n").find((l) => l.includes("(`UsrFinish`)")) || "";
  check("process completion: on a template page only a name with its record is a stored column",
    () => { const row = readingRow("go: function() { this.set('Claim.UsrStatus', 'Approved'); this.set('Note', 'x'); this.save(); this.acceptProcessElement(); }"); return /filling `Claim\.UsrStatus` = `Approved`\)/.test(row); },
    () => readingRow("go: function() { this.set('Claim.UsrStatus', 'Approved'); this.set('Note', 'x'); this.save(); this.acceptProcessElement(); }"));
  const onTemplate = templateButtons("go: function() { this.finish(); }, finish: function() { this.validate(); this.acceptProcessElement(); }, note: function() { this.showNote(); }");
  check("process completion: on a template page a button that ends the step through other methods waits for the user, with what its code reads as",
    () => { const row = onTemplate.plan.split("\n").find((l) => l.includes("(`UsrFinish`)")) || ""; return /its code reads as `complete-return`/.test(row) && !/UsrNote/.test(only(onTemplate)) && plain(onTemplate, "UsrNote") === "note"; },
    () => [only(onTemplate), onTemplate.changeSet.requestHandlers]);
  check("process completion: a template page that loads several records names each one, and its fields keep their record",
    () => { const r = loaded([["Claim", "UsrClaim"], ["Owner", "Contact"]]); return r.processPage.object === null && r.processPage.parameters.join() === "Note" && /record field Claim\.UsrName/.test(r.plan)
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

  // ---- the template's Close that ends the step ----
  const ENDING_CLOSE = { entity: "UsrClaim", methods: "onCloseClick: function() { this.completeExecution(); }" };
  const closeView = (visible) => [{ name: "CloseButton", type: "crt.Button", visible }, BACK];
  check("process completion: the plan names what a completing template Close loses, and verify asks for the same",
    () => [true, false].every((mixin) => { const parts = { ...ENDING_CLOSE, mixin };
      return /`CloseButton` with no `clicked` request.*remove its own `crt.ClosePageRequest`, and replace its `visible`/.test(run(parts).plan)
        && /❌ MISSING.*keeps the template's/.test(buttonRow(parts, closeView("$HasUnsavedData | crt.InvertBooleanValue"))) && !/❌/.test(buttonRow(parts, closeView(true))); }),
    () => [only(run(ENDING_CLOSE)), run(ENDING_CLOSE).plan.split("\n").filter((l) => /CloseButton/.test(l)), buttonRow(ENDING_CLOSE, closeView(true))]);

  // ---- the recipe of a step the run did not re-point ----
  const ending = { validated: "if (this.validate()) { this.acceptProcessElement(); }", unchecked: "this.acceptProcessElement();", closed: "this.onCloseClick();" };
  const endMethods = Object.entries(ending).map(([k, code]) => `${k}: function() { ${code} }`).join(", ");
  const handEnds = run({ entity: "UsrClaim", diff: Object.keys(ending).map((k) => button(`${k}Button`, k)),
    methods: `${endMethods}, onSaved: function() { this.callParent(arguments); if (this.get('IsProcess')) { this.acceptProcessElement(); } }` },
  { processPage: processPage({ steps: [{ ...STEP, consent: "declined" }] }) });
  const recipe = processRepointSection(handEnds.processPage, [], () => "the Freedom page").filter((l) => /completes the step/.test(l)).map((l) => l.trim());
  check("process completion: the recipe selects each button that ends the step with the validation Classic had, and leaves out the one that only closes",
    () => only(handEnds) === "SaveButton:complete-save,validatedButton:complete-return,uncheckedButton:complete-return-unchecked,closedButton:close-open"
      && recipe.join() === "- `SaveButton` completes the step, validate true,- `validatedButton` completes the step, validate true,- `uncheckedButton` completes the step, validate false",
    () => [only(handEnds), recipe]);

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
