// MOVING PROCESS STEPS TO THE FREEDOM PAGE. A process takes different ways out of a step depending on the pressed
// button, so a moved step must name, on every way out, the Freedom button that stands for the Classic one. These checks
// hold the old → new pairs, the cases a run leaves to a person, the consent wording, the `--verify` comparison of every
// way out with the active version, and the report's recipes.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import path from "node:path";
import { classicStepsSection, processRepointSection } from "../engine/manual-handover.mjs";
import { processStepsIssues } from "../engine/process-page.mjs";

export function runProcessStepsChecks({ check, runMigration, renderVerify, checklistOpts, CLEAN_SEED, FIX }) {
  const body = (f) => fs.readFileSync(path.join(FIX, "process-page", f), "utf8");
  const seed = [...CLEAN_SEED, { pkg: "CrtUIPlatform7x", body: body("BasePageV2_card.js") }];
  const OLD = [{ name: "ReviewButton_approve", caption: "Approve", performClosePage: true, performSaveData: true },
    { tag: "Later", caption: "Postpone", performClosePage: true, performSaveData: true }];
  const WAYS = [{ target: "EndApproved", results: ["ReviewButton_approve"] }, { target: "EndPostponed", results: ["Later"] }];
  const STEP = { process: "UsrClaimProcess", element: "ReviewClaim", consent: "approved", record: "passed", recordFrom: "Claim", resultBranches: true,
    package: "UsrClaims", writable: true, versionState: "active", buttons: OLD, branches: WAYS, buttonMap: { Later: "ReviewButton_postpone" } };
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
  check("process steps: a step that stores no buttons is matched against the page's own",
    () => plan({ buttons: undefined, buttonMap: undefined, branches: [{ target: "EndApproved", results: ["ReviewButton_approve"] }] }).processPage.steps[0].move.manual.length === 0);
  const locked = plan({ writable: false, saveTo: "UsrClaimsCustom" });
  check("process steps: a locked package is moved into the recorded package above it",
    () => moveOf(locked).manual.length === 0 && /save the new version to `UsrClaimsCustom`: `UsrClaims` is locked, and the new package must depend on it/.test(locked.plan),
    () => [moveOf(locked).manual, lines(locked.plan, /save the new version/)]);

  // ---- a step left to a person ----
  const TWIN = [OLD[0], { tag: "Later", caption: "Approve" }];
  const staysManual = (title, step, re) => check(`process steps: ${title} leaves the step to a person`, () => re.test(why(step)), () => why(step));
  staysManual("an equal caption alone pairs no button", { buttonMap: undefined }, /no Freedom button is known for "Later"/);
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
  staysManual("ways out that were not recorded", { branches: undefined }, /the process branches on this step's result/);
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
  check("process steps: the timer answer does not move the plan version the user approves",
    () => timer().planVersion === timer("approved").planVersion, () => [timer().planVersion, timer("approved").planVersion]);

  // ---- the search ----
  const searched = (search) => processStepsIssues(manifest({}, { search }));
  check("process steps: a search that stopped early, or could not read a process, leaves the plan incomplete",
    () => /continue-from/.test(searched({ complete: false })[0]) && /2 process schema\(s\) could not be read/.test(searched({ complete: true, unreadable: 2 })[0])
      && searched({ complete: true, unreadable: 0 }).length === 0 && searched({ complete: true, unreadable: 2, unreadableAnswer: "none opens it" }).length === 0
      && searched(undefined).length === 0, () => [searched({ complete: false }), searched({ complete: true, unreadable: 2 })]);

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
    () => /❌ MISSING.*must go to .EndApproved. on .ReviewButton_approve./.test(verifyRow({ branches: swapped })), () => verifyRow({ branches: swapped }));
  check("process steps: a lost way out is ❌; ways out nobody read stay open",
    () => /❌ MISSING/.test(verifyRow({ branches: [NEW_WAYS[0]] })) && /⚠ verify.*were not read/.test(verifyRow({ branches: undefined })),
    () => [verifyRow({ branches: [NEW_WAYS[0]] }), verifyRow({ branches: undefined })]);
  check("process steps: a step that passes no record to a page with an object is ❌; unread stays open",
    () => /❌ MISSING.*passes no record/.test(verifyRow({ recordMapped: false })) && /⚠ verify.*recordMapped/.test(verifyRow({ recordMapped: undefined })));
  check("process steps: a new version that is not active says the old one still runs",
    () => /⚠ verify.*not active, so the old one still runs/.test(verifyRow({ active: false })));
  check("process steps: a manual step names its reason in the row",
    () => /⚠ verify.*manual — .*sends the signal/.test(verifyRow({}, signal, manifest({ buttons: [{ ...OLD[0], signal: "ClaimApproved" }, OLD[1]] }))));

  // ---- the report ----
  const classic = plan({}, { classicSteps: [{ process: "UsrClaimProcess", element: "AskReason", type: "userQuestion" }, { process: "UsrOldProcess", type: "classicAddress", note: "in an e-mail text" }] });
  const section = classicStepsSection(classic.processPage).join("\n");
  check("process steps: the result lists the steps that stay Classic, and says nothing when there are none",
    () => /Process steps that stay Classic \(2\)/.test(section) && /`UsrClaimProcess` \/ `AskReason` — User question/.test(section)
      && /`UsrOldProcess` — holds an address of a Classic page \(in an e-mail text\)/.test(section) && classicStepsSection(run.processPage).length === 0, () => section);
}
