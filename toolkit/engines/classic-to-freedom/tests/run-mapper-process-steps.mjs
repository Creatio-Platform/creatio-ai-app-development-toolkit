// MOVING PROCESS STEPS TO THE FREEDOM PAGE. A process takes different ways out of a step depending on the pressed
// button, so a moved step must name, on every way out, the Freedom button that stands for the Classic one. These checks
// hold the old → new pairs, the cases a run leaves to a person, the consent wording, the `--verify` comparison of every
// way out with the active version, and the report's recipes.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import path from "node:path";
import { classicStepsSection, processRepointSection } from "../engine/manual-handover.mjs";
import { processStepsIssues } from "../engine/process-page.mjs";
import { stepMoveFacts, stepMoveOf } from "../engine/process-steps.mjs";

export function runProcessStepsChecks({ check, runMigration, renderVerify, checklistOpts, CLEAN_SEED, FIX }) {
  const body = (f) => fs.readFileSync(path.join(FIX, "process-page", f), "utf8");
  const seed = [...CLEAN_SEED, { pkg: "CrtUIPlatform7x", body: body("BasePageV2_card.js") }];
  const OLD = [{ name: "ReviewButton_approve", caption: "Approve", performClosePage: true, performSaveData: true },
    { tag: "Later", caption: "Postpone", performClosePage: true, performSaveData: true }];
  const WAYS = [{ target: "EndApproved", results: ["ReviewButton_approve"] }, { target: "EndPostponed", results: ["Later"] }];
  const STEP = { process: "UsrClaimProcess", element: "ReviewClaim", consent: "approved", record: "passed", recordFrom: "Claim", resultBranches: true,
    package: "UsrClaims", container: "process", writable: true, versionState: "active", conditions: [], timerStart: false, readsParameters: false, buttons: OLD, branches: WAYS, buttonMap: { Later: "ReviewButton_postpone" } };
  const manifest = (step = {}, extra = {}) => ({ entity: "?", seed, schemas: [{ pkg: "UsrClaims", body: body("UsrClaimReviewPage.js") }],
    entityColumns: { UsrReviewer: { type: "Lookup", ref: "Contact" } },
    processPage: { stepsResolved: true, evidence: "every process was searched", steps: [{ ...STEP, ...step }], ...extra } });
  const plan = (step, extra) => runMigration(manifest(step, extra));
  const moveOf = (r) => r.processPage.steps[0].move;
  const why = (step) => moveOf(plan(step)).manual.map((m) => m.why).join(" | ");
  const run = plan();
  const lines = (text, re) => text.split("\n").filter((l) => re.test(l));

  // ---- a step that moves ----
  check("process steps: an old button is paired by its planned name or by the user's own pair, and every way out follows it",
    () => moveOf(run).manual.length === 0 && moveOf(run).pairs.map((p) => `${p.result}>${p.freedom}`).join() === "ReviewButton_approve>ReviewButton_approve,Later>ReviewButton_postpone"
      && moveOf(run).branches.map((b) => `${b.target}:${b.results}`).join() === "EndApproved:ReviewButton_approve,EndPostponed:ReviewButton_postpone",
    () => moveOf(run));
  check("process steps: a step with a branch per button is re-pointed, with its pairs, ways out and record in the plan",
    () => /\| `UsrClaimProcess` \| ReviewClaim \(`ReviewClaim`\) \| re-point in a NEW process version/.test(run.plan)
      && /old button `Later` → `ReviewButton_postpone`/.test(run.plan) && /the way to `EndPostponed` is taken on `ReviewButton_postpone`/.test(run.plan)
      && /the record comes from the process parameter `Claim`/.test(run.plan),
    () => lines(run.plan, /UsrClaimProcess|old button|the way to|the record comes/));
  check("process steps: the consent names what activation does",
    () => /each new version becomes the active one at once, that activating it saves every version of that process again/.test(run.plan));
  // The pairing on its own: a step against planned buttons with a Classic tag.
  const TAGGED = [{ classic: "MenuAccept", freedom: "AcceptButton", tag: "Accept", caption: "Take it" }, { classic: "MenuReturn", freedom: "ReturnButton", tag: "Return", caption: "Send back" }];
  const move = (step, planned = TAGGED) => stepMoveOf({ resultBranches: true, ...stepMoveFacts({ ...STEP, buttonMap: undefined, ...step }) }, planned);
  const byTag = { buttons: [{ tag: "Accept" }], branches: [{ target: "EndAccepted", results: ["Accept"] }] };
  const paired = (m) => m.pairs.map((p) => `${p.result}>${p.freedom}`).join();
  check("process steps: an old button is paired with the one planned button that has its tag",
    () => { const m = move(byTag); return paired(m) === "Accept>AcceptButton" && m.manual.length === 0 && m.branches[0].results.join() === "AcceptButton"; }, () => move(byTag));
  check("process steps: a tag two planned buttons share pairs none of them",
    () => { const m = move(byTag, [TAGGED[0], { ...TAGGED[1], tag: "Accept" }]); return m.pairs.length === 0 && m.unpaired.join() === "Accept" && /no Freedom button is known for "Accept"/.test(m.manual[0].why); });
  check("process steps: a step that stores no buttons is matched against the page's own by name or tag, not by caption",
    () => paired(move({ ...byTag, buttons: undefined })) === "Accept>AcceptButton" && paired(move({ buttons: undefined, branches: [{ target: "End", results: ["Take it"] }] })) === ""
      && paired(move({ buttons: [{ tag: "Old", caption: "Take it" }], branches: [{ target: "End", results: ["Take it"] }] })) === "");
  check("process steps: one old button on two connectors is no merge; two old buttons on one Freedom button are, unless they go the same way",
    () => { const two = [{ target: "EndA", results: ["Accept"] }, { target: "EndB", results: ["Accept"] }], both = { Accept: "AcceptButton", Return: "AcceptButton" };
      const old = [{ tag: "Accept" }, { tag: "Return" }], merged = (branches) => move({ buttons: old, buttonMap: both, branches }).manual.some((m) => /became one button/.test(m.why));
      return move({ ...byTag, branches: two }).manual.length === 0 && merged([two[0], { target: "EndB", results: ["Return"] }]) && !merged([{ target: "EndA", results: ["Accept", "Return"] }])
        && merged([{ target: "EndA", via: "G1", soleResult: true, results: ["Accept"] }, { target: "EndA", via: "G2", soleResult: true, results: ["Return"] }]); });
  const locked = plan({ writable: false, saveTo: "UsrClaimsCustom" });
  check("process steps: a locked package is moved into the recorded package above it",
    () => moveOf(locked).manual.length === 0 && /save the new version to `UsrClaimsCustom`: `UsrClaims` is locked, and the new package must depend on it/.test(locked.plan),
    () => [moveOf(locked).manual, lines(locked.plan, /save the new version/)]);

  // ---- a step left to a person ----
  const TWIN = [OLD[0], { tag: "Later", caption: "Approve" }];
  const staysManual = (title, step, re) => check(`process steps: ${title} leaves the step to a person`, () => re.test(why(step)), () => why(step));
  staysManual("an old button with no equal name or tag", { buttonMap: undefined }, /no Freedom button is known for "Later"/);
  staysManual("a branch that names a caption two old buttons share", { buttons: TWIN, branches: [{ target: "End", results: ["Approve"] }] }, /"Approve", which two old buttons share/);
  staysManual("two old buttons with different next steps that became one", { buttonMap: { Later: "ReviewButton_approve" } }, /became one button \("ReviewButton_approve"\)/);
  staysManual("an old button that sends a signal", { buttons: [{ ...OLD[0], signal: "ClaimApproved" }, OLD[1]] }, /sends the signal "ClaimApproved"/);
  staysManual("a condition that compares PressedButtonCode", { conditions: ['[#ReviewClaim.PressedButtonCode#] == "Later"'] }, /compares `PressedButtonCode` with an old tag/);
  staysManual("two connectors to one element", { branches: [WAYS[0], { target: "EndApproved", results: ["Later"] }] }, /two connectors lead from the step to the same element/);
  staysManual("a gateway another result reaches too", { branches: [{ ...WAYS[0], via: "Gateway1" }, { ...WAYS[1], via: "Gateway1" }] }, /leaves the gateway "Gateway1"/);
  staysManual("an event sub-process", { container: "event-sub-process" }, /inside an event sub-process/);
  staysManual("a case stage", { container: "case-stage" }, /the step is in a case/);
  staysManual("a locked package with none above it", { writable: false }, /"UsrClaims" is locked and no editable package/);
  staysManual("a version clio could not tell is active", { versionState: "unknown" }, /could not tell which version of the process runs/);
  staysManual("a no-save button whose edits the process would now read", { readsParameters: true, buttons: [OLD[0], { ...OLD[1], performSaveData: false }] }, /"Later" ended the step without keeping the edits/);
  const NO_WAYS = /the process branches on this step's result/;
  staysManual("ways out that were not recorded", { branches: undefined }, NO_WAYS);
  staysManual("ways out recorded as an empty list", { branches: [] }, NO_WAYS);
  staysManual("a way out recorded with no button", { branches: [WAYS[0], { target: "EndPostponed", results: [] }] }, NO_WAYS);
  staysManual("a way out recorded with no target", { branches: [{ results: ["Later"] }] }, NO_WAYS);
  staysManual("a version that does not run", { versionState: "inactive" }, /the version that was read does not run/);
  staysManual("a container the run does not know", { container: "ad-hoc" }, /inside "ad-hoc", which the run does not know/);
  for (const fact of ["container", "versionState", "writable", "resultBranches", "conditions", "timerStart"])
    staysManual(`\`${fact}\` nobody recorded`, { [fact]: fact === "writable" ? null : undefined }, new RegExp(`nobody recorded \`${fact}\` of the step`));
  staysManual("a no-save button with no save flag at all", { readsParameters: true, buttons: [OLD[0], { tag: "Later", performClosePage: true }] }, /"Later" ended the step without keeping the edits/);
  staysManual("a no-save button and nobody knows whether the edits are read", { readsParameters: undefined, buttons: [OLD[0], { ...OLD[1], performSaveData: false }] }, /nobody recorded whether the process reads the page parameters/);
  check("process steps: a button the page's code ends without saving counts as a no-save button of the step",
    () => { const m = (over) => move({ ...byTag, readsParameters: true, ...over }, [TAGGED[0], { ...TAGGED[1], noSave: true }]).manual.map((x) => x.why).join();
      return /"Return" ended the step without keeping the edits/.test(m()) && m({ returnsEdits: "accepted" }) === "" && m({ readsParameters: false }) === ""; });
  check("process steps: a gateway whose only result comes from this step moves with it",
    () => why({ branches: WAYS.map((b) => ({ ...b, via: "Gateway1", soleResult: true })) }) === "", () => why({ branches: WAYS.map((b) => ({ ...b, via: "Gateway1", soleResult: true })) }));
  check("process steps: the user's answer lets a no-save button return its edits",
    () => why({ readsParameters: true, returnsEdits: "accepted", buttons: [OLD[0], { ...OLD[1], performSaveData: false }] }) === "");
  const signal = plan({ buttons: [{ ...OLD[0], signal: "ClaimApproved" }, OLD[1]] });
  check("process steps: the plan says why such a step is manual and the result says what to do",
    () => /⚠ manual — "ReviewButton_approve" sends the signal/.test(signal.plan)
      && /add a signal throw event on the branch of that button/.test(processRepointSection(signal.processPage, [], () => "the Freedom page").join("\n")),
    () => processRepointSection(signal.processPage, [], () => "the Freedom page"));

  // ---- a timer start ----
  const timer = (timerConsent) => plan({ timerStart: true, timerConsent });
  check("process steps: a process that starts on a timer waits for an answer of its own",
    () => /⚠ the process starts on a timer/.test(timer().plan) && /re-point in a NEW process version/.test(timer("approved").plan)
      && /starts on a timer and the user declined/.test(timer("declined").plan));
  const recipeOf = (r) => processRepointSection(r.processPage, [], () => "the Freedom page").join("\n");
  check("process steps: the recipe of a timer process names the answer it waits for, and there is none once it is approved",
    () => /the process starts on a timer, and the user did not approve moving it/.test(recipeOf(timer())) && /did not approve moving it/.test(recipeOf(timer("declined"))) && recipeOf(timer("approved")) === "");
  check("process steps: the timer answer does not move the plan version the user approves",
    () => timer().planVersion === timer("approved").planVersion, () => [timer().planVersion, timer("approved").planVersion]);

  // ---- the search ----
  const searched = (search) => processStepsIssues(manifest({}, { search }));
  check("process steps: a search that stopped early, or could not read a process, leaves the plan incomplete",
    () => /continue-from/.test(searched({ complete: false })[0]) && /2 process schema\(s\) could not be read/.test(searched({ complete: true, unreadable: 2 })[0])
      && searched({ complete: true, unreadable: 0 }).length === 0 && searched({ complete: true, unreadable: [] }).length === 0 && searched({ complete: true, unreadable: 2, unreadableAnswer: "none opens it" }).length === 0
      && /unreadable is not recorded/.test(searched({ complete: true })[0]) && /2 process schema\(s\) could not be read/.test(searched({ complete: true, unreadable: ["UsrA", "UsrB"] })[0])
      && searched(undefined).length === 0, () => [searched({ complete: false }), searched({ complete: true, unreadable: 2 })]);

  check("process steps: a plan with no steps recorded sends to the search first, the user only when there is none",
    () => { const r = runMigration({ ...manifest(), processPage: undefined }); return /search for the process steps.*`find-process-page-usages`; ask the user when clio has no such command/.test(r.processPageBlockers[0])
      && /not recorded — search for the processes/.test(r.plan); });

  // ---- `--verify` ----
  const viewConfig = [...["approve", "postpone"].map((m) => ({ name: `ReviewButton_${m}`, type: "crt.Button", clicked: { request: `usr.ReviewButton_${m}Clicked` } })),
    { name: "BackButton", type: "crt.Button", clicked: { request: "crt.ClosePageRequest" } }];
  const NEW_WAYS = [{ target: "EndApproved", results: ["Approve | ReviewButton_approve"] }, { target: "EndPostponed", results: ["Postpone | ReviewButton_postpone"] }];
  const verifyRow = (over = {}, r = run, m = manifest()) => renderVerify(r, checklistOpts(m), { pages: { main: { viewConfig } },
    processSteps: [{ process: STEP.process, element: STEP.element, page: "UsrClaimReview_FormPage", active: true, recordMapped: true, branches: NEW_WAYS,
      buttons: [{ name: "ReviewButton_approve", validate: true }, { name: "ReviewButton_postpone", validate: false }], ...over }] })
    .markdown.split("\n").find((l) => l.includes("[process step] `UsrClaimProcess`")) || "";
  check("process steps: verify closes a step whose every way out names the planned button", () => /✅ Done/.test(verifyRow()), () => verifyRow());
  const swapped = [{ ...NEW_WAYS[0], results: NEW_WAYS[1].results }, { ...NEW_WAYS[1], results: NEW_WAYS[0].results }];
  check("process steps: swapped ways out are ❌ and name the way the process must go",
    () => /❌ MISSING.*must go to .EndApproved. on .ReviewButton_approve./.test(verifyRow({ branches: swapped })) && !/does not name/.test(verifyRow({ branches: swapped })),
    () => verifyRow({ branches: swapped }));
  check("process steps: a lost way out is ❌; ways out nobody read stay open",
    () => /❌ MISSING/.test(verifyRow({ branches: [NEW_WAYS[0]] })) && /⚠ verify.*were not read/.test(verifyRow({ branches: undefined })),
    () => [verifyRow({ branches: [NEW_WAYS[0]] }), verifyRow({ branches: undefined })]);
  check("process steps: a way out the plan does not name is ❌, also for a step planned with none",
    () => { const old = { target: "CreateReturn", results: ["Return"] }, flat = { resultBranches: false, branches: undefined };
      const none = (branches) => verifyRow({ branches }, plan(flat), manifest(flat));
      return /❌ MISSING.*a way the plan does not name, to .CreateReturn. on .Return./.test(verifyRow({ branches: [...NEW_WAYS, old] }))
        && /❌ MISSING.*a way the plan does not name/.test(verifyRow({ branches: [...NEW_WAYS, { target: "EndApproved", results: ["Old"] }] }))
        && /❌ MISSING.*CreateReturn/.test(none([old])) && /✅ Done/.test(none([])) && /✅ Done/.test(none(undefined)); });
  check("process steps: a step moved without the user's yes is ❌, also when it stays manual",
    () => ["pending", "declined"].every((consent) => { const step = { consent, versionState: "unknown" }; return /❌ MISSING.*without the user's consent/.test(verifyRow({}, plan(step), manifest(step))); })
      && /⚠ verify.*manual/.test(verifyRow({}, plan({ versionState: "unknown" }), manifest({ versionState: "unknown" }))));
  const timerRow = (timerConsent) => verifyRow({}, timer(timerConsent), manifest({ timerStart: true, timerConsent }));
  check("process steps: a timer process moved without an answer of its own is ❌; approved it closes",
    () => [undefined, "declined"].every((c) => /❌ MISSING.*without the user's consent/.test(timerRow(c))) && /✅ Done/.test(timerRow("approved")), () => [undefined, "declined", "approved"].map(timerRow));
  check("process steps: a step that passes no record to a page with an object is ❌; unread stays open",
    () => /❌ MISSING.*passes no record/.test(verifyRow({ recordMapped: false })) && /⚠ verify.*recordMapped/.test(verifyRow({ recordMapped: undefined })));
  check("process steps: a new version that is not active says the old one still runs",
    () => /⚠ verify.*not active, so the old one still runs/.test(verifyRow({ active: false })));
  check("process steps: a manual step names its reason in the row",
    () => /⚠ verify.*manual — .*sends the signal/.test(verifyRow({}, signal, manifest({ buttons: [{ ...OLD[0], signal: "ClaimApproved" }, OLD[1]] }))));

  // ---- the report ----
  const classic = plan({}, { classicSteps: [{ process: "UsrClaimProcess", element: "AskReason", type: "userQuestion" }, { process: "UsrOldProcess", type: "classicAddress", note: "in an e-mail text" }] });
  const section = classicStepsSection(classic.classicProcessSteps).join("\n");
  check("process steps: the result lists the steps that stay Classic, and says nothing when there are none",
    () => /Process steps that stay Classic \(2\)/.test(section) && /`UsrClaimProcess` \/ `AskReason` — User question/.test(section)
      && /`UsrOldProcess` — holds an address of a Classic page \(in an e-mail text\)/.test(section) && classicStepsSection(run.classicProcessSteps).length === 0, () => section);
  const recordPage = (search) => runMigration({ entity: "UsrOrder", seed: CLEAN_SEED, schemas: [{ pkg: "UsrOrders", body: 'define("UsrOrderPage", [], function() { return { entitySchemaName: "UsrOrder", methods: {}, diff: [] }; });' }],
    processPage: { stepsResolved: true, steps: [], search, classicSteps: [{ process: "UsrMail", type: "classicAddress" }] } });
  check("process steps: a record page no step opens keeps the gaps of its search and the steps that stay Classic",
    () => { const gap = recordPage({ complete: true, unreadable: 2 }), clean = recordPage({ complete: true, unreadable: 0 });
      return gap.processPage === null && /2 process schema\(s\) could not be read/.test(gap.processPageBlockers[0]) && /⛔ \*\*PLAN INCOMPLETE — process steps not recorded/.test(gap.plan) && clean.processPageBlockers.length === 0
        && /`UsrMail` — holds an address of a Classic page/.test(classicStepsSection(clean.classicProcessSteps).join("\n")); }, () => recordPage({ complete: true, unreadable: 2 }).processPageBlockers);
  // A completing button no connector names still has to be selected, or it never ends the step.
  const partly = recipeOf(plan({ consent: "declined", writable: false, saveTo: "UsrClaimsCustom", buttonMap: undefined, branches: [WAYS[0], { target: "EndPostponed", results: ["Later"] }] }));
  check("process steps: the recipe lists every completing button with its validation, each pair, the button with no pair and the package to save to",
    () => /`ReviewButton_approve` completes the step, validate true/.test(partly) && /`ReviewButton_postpone` completes the step, validate false/.test(partly)
      && /old button `ReviewButton_approve` → Freedom button `ReviewButton_approve`/.test(partly) && /old button `Later` → \?/.test(partly) && /as a new version in the package `UsrClaimsCustom`/.test(partly), () => partly);
  const mapped = (step) => recipeOf(plan({ consent: "declined", ...step })).split("\n").filter((l) => /←/.test(l)).map((l) => l.trim());
  check("process steps: the recipe maps the record into the data source, not into the Classic page parameter that carried it",
    () => { const both = mapped({ parameters: [{ page: "ClaimRecord", process: "Claim" }, { page: "UsrComment", process: "Comment" }] });
      return both.length === 2 && /the parameter of the page's data source .* ← process parameter `Claim`$/.test(both[0]) && both[1] === "- page parameter `UsrComment` ← process parameter `Comment`"; },
    () => mapped({ parameters: [{ page: "ClaimRecord", process: "Claim" }, { page: "UsrComment", process: "Comment" }] }));
  // The page's own answers about its parameters: `ClaimRecord` is one it keeps, `ClaimId` the one it loads its record by.
  const mappedOn = (page, parameters) => { const { processPage } = plan({ consent: "declined", parameters });
    return recipeOf({ processPage: { ...processPage, ...page } }).split("\n").filter((l) => /page parameter/.test(l)).map((l) => l.trim()); };
  const BY_PROCESS = [{ page: "ClaimRecord", process: "Claim" }], BY_PAGE = [{ page: "ClaimId", process: "OtherClaim" }, { page: "UsrNote", process: "Note" }];
  check("process steps: the recipe keeps a mapping to a parameter the Freedom page has, also when it carries the record",
    () => mappedOn({ parameters: ["ClaimRecord"] }, BY_PROCESS).join() === "- page parameter `ClaimRecord` ← process parameter `Claim`" && mappedOn({ parameters: [] }, BY_PROCESS).length === 0,
    () => [mappedOn({ parameters: ["ClaimRecord"] }, BY_PROCESS), mappedOn({ parameters: [] }, BY_PROCESS)]);
  check("process steps: the recipe leaves out the parameter the Classic page loaded its record by, whatever process parameter filled it",
    () => mappedOn({ parameters: [], records: [{ parameter: "ClaimId" }] }, BY_PAGE).join() === "- page parameter `UsrNote` ← process parameter `Note`"
      && mappedOn({ parameters: [], records: [] }, BY_PAGE).length === 2,
    () => [mappedOn({ parameters: [], records: [{ parameter: "ClaimId" }] }, BY_PAGE), mappedOn({ parameters: [], records: [] }, BY_PAGE)]);
  check("process steps: a record from the step's connected record is named as such; a step that passes none gets no record line",
    () => /data source .* ← the record the step is connected to$/.test(mapped({ recordFrom: undefined })[0]) && !mapped({ record: "none" }).some((l) => /data source/.test(l)),
    () => [mapped({ recordFrom: undefined }), mapped({ record: "none" })]);
  check("process steps: a condition on the pressed button right after the step becomes the connector's result, only a later one compares the code",
    () => { const text = recipeOf(plan({ conditions: ['[#ReviewClaim.PressedButtonCode#] == "Later"'] }));
      return /right after the step, or after its gateway, choose the Freedom button as the connector's result/.test(text) && /further on compare the code with/.test(text); });
  check("process steps: a name from the process is escaped in the recipe's heading",
    () => { const text = recipeOf(plan({ package: "<b>Usr</b>", writable: false })); return /### .*is locked and no editable package/.test(text) && !text.includes("<b>"); });
}
