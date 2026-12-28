// MOVING A PROCESS STEP TO THE FREEDOM PAGE.
//
// Re-pointing a step replaces its page and its completing buttons. The process may go different ways depending on the
// button that was pressed, so every way out of the step has to name the Freedom button that stands for the Classic one.
// This module works that out from what discovery recorded about the step (`manifest.processPage.steps`), and names the
// steps clio cannot move or must not move without a person, each with its reason and what to do by hand.
//
// Pure functions: no I/O.

const isStr = (v) => typeof v === "string" && v.length > 0;
const plain = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const objects = (v) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === "object");
const strings = (v) => (Array.isArray(v) ? v : []).filter(isStr);

const CONTAINER = Object.freeze({ PROCESS: "process", EVENT_SUB_PROCESS: "event-sub-process", CASE_STAGE: "case-stage" });
const VERSION_STATE = new Set(["active", "inactive", "unknown"]);

// What discovery records about a step beside its process, element and consent:
//   buttons                           the step's own buttons: { name?, tag?, caption?, performClosePage?, performSaveData?, signal? }
//   package, writable: true | false   the package of the active version, and whether it accepts edits
//   saveTo                            an editable package that ranks above a locked one
//   versionState                      "unknown" when clio could not tell which version runs
//   container                         "process" | "event-sub-process" | "case-stage"
//   timerStart, timerConsent          the process starts on a timer; the user's answer to that question of its own
//   recordFrom                        the process parameter with the id of the record the step passes
//   branches                          one per connector out of the step (or of the gateway right after it) that depends
//                                     on the pressed button: { target, results: ["<old button>"], via?, soleResult? }
//   conditions                        texts of the conditions and formulas that read the step's results
//   readsParameters                   the process reads the page parameters after the step
//   returnsEdits: "accepted"          the user accepted that a Classic no-save button now returns what was edited
//   buttonMap                         { "<old button>": "<Freedom button>" } — the user's own pairs
export function stepMoveFacts(s) {
  return {
    oldButtons: objects(s.buttons).filter((b) => oldNames(b).length),
    package: isStr(s.package) ? s.package : null,
    writable: typeof s.writable === "boolean" ? s.writable : null,
    saveTo: isStr(s.saveTo) ? s.saveTo : null,
    versionState: VERSION_STATE.has(s.versionState) ? s.versionState : null,
    container: Object.values(CONTAINER).includes(s.container) ? s.container : CONTAINER.PROCESS,
    timerStart: s.timerStart === true,
    timerConsent: ["approved", "declined"].includes(s.timerConsent) ? s.timerConsent : null,
    recordFrom: isStr(s.recordFrom) ? s.recordFrom : null,
    branches: Array.isArray(s.branches)
      ? objects(s.branches).map((b) => ({ target: isStr(b.target) ? b.target : null, results: strings(b.results), via: isStr(b.via) ? b.via : null, soleResult: b.soleResult === true }))
      : null,
    conditions: strings(s.conditions),
    readsParameters: s.readsParameters === true,
    returnsEdits: s.returnsEdits === "accepted",
    buttonMap: Object.fromEntries(Object.entries(plain(s.buttonMap)).filter(([, v]) => isStr(v))),
  };
}

// ---- old button → Freedom button ------------------------------------------------------------------------------------
const oldNames = (b) => [b.name, b.tag, b.caption].filter(isStr);
const labelOf = (b) => oldNames(b)[0] || "?";
// The step's own button a result names, or the ones it could mean.
const namedBy = (buttons, result) => {
  const exact = buttons.filter((b) => b.name === result || b.tag === result);
  return exact.length ? exact : buttons.filter((b) => b.caption === result);
};
// The Freedom button of one old button: the user's pair, the planned button of that Classic name, the planned button with
// that tag. A caption alone proves nothing, so it pairs no button.
function freedomFor(old, step, planned) {
  const chosen = oldNames(old).map((n) => step.buttonMap[n]).find(isStr);
  if (chosen) return chosen;
  const byName = planned.find((p) => isStr(old.name) && p.classic === old.name);
  if (byName) return byName.freedom;
  const byTag = planned.filter((p) => isStr(old.tag) && p.tag === old.tag);
  return byTag.length === 1 ? byTag[0].freedom : null;
}

// ---- why a step stays manual ----------------------------------------------------------------------------------------
// Each check returns the reasons it finds: `{ why, todo }`.
const list = (names) => names.map((n) => JSON.stringify(n)).join(", ");
function placeReasons(step) {
  const out = [];
  if (step.container === CONTAINER.CASE_STAGE) out.push({ why: "the step is in a case", todo: "change the page in the case designer: clio has no such case step" });
  if (step.container === CONTAINER.EVENT_SUB_PROCESS) out.push({ why: "the step is inside an event sub-process", todo: "change it in the process designer: clio cannot edit that part of a process" });
  if (step.versionState === "unknown") out.push({ why: "clio could not tell which version of the process runs", todo: "find out which version is active, then record `versionState: \"active\"` for it" });
  if (step.writable === false && !step.saveTo)
    out.push({ why: `the package ${step.package ? list([step.package]) + " " : ""}is locked and no editable package that ranks above it is recorded`, todo: "save the new version to an editable package that depends on the locked one: in any other package the old version keeps running" });
  return out;
}
function branchReasons(step) {
  const out = [];
  const targets = step.branches.map((b) => `${b.via || ""}>${b.target}`);
  const twice = [...new Set(targets.filter((t, i) => targets.indexOf(t) !== i))];
  if (twice.length) out.push({ why: "two connectors lead from the step to the same element", todo: "set the result of each connector in the process designer: clio cannot tell them apart" });
  const gateways = [...new Set(step.branches.filter((b) => b.via && !b.soleResult).map((b) => b.via))];
  if (gateways.length)
    out.push({ why: `a branch leaves the gateway ${list(gateways)}, and this step is not the only one with a result right before it`, todo: "set the results of the gateway's connectors in the process designer" });
  return out;
}
function buttonReasons(step, pairs) {
  const out = [];
  const signals = step.oldButtons.filter((b) => isStr(b.signal));
  if (signals.length)
    out.push({ why: `${list(signals.map(labelOf))} sends the signal ${list(signals.map((b) => b.signal))}, which a Freedom button does not send`, todo: "add a signal throw event on the branch of that button, then move the step" });
  const unclear = pairs.filter((p) => p.ambiguous);
  if (unclear.length)
    out.push({ why: `a branch names the caption ${list(unclear.map((p) => p.result))}, which two old buttons share`, todo: "find out which of the two buttons the branch means, and record the branch with that button's name or tag" });
  const unpaired = pairs.filter((p) => !p.ambiguous && !p.freedom);
  if (unpaired.length)
    out.push({ why: `no Freedom button is known for ${list(unpaired.map((p) => p.result))}`, todo: "ask the user which Freedom button stands for it and record it in the step's `buttonMap`" });
  return out;
}
// Two old buttons that took different ways out became one button: it can choose only one of them.
function mergeReasons(branches) {
  const wayOf = new Map();
  const merged = new Set();
  for (const b of branches) {
    for (const name of b.results) {
      if (wayOf.has(name) && wayOf.get(name) !== b.target) merged.add(name);
      wayOf.set(name, b.target);
    }
  }
  return merged.size ? [{ why: `old buttons with different next steps became one button (${list([...merged])})`, todo: "give each of them a Freedom button of its own, or decide with the user which way stays" }] : [];
}
function valueReasons(step) {
  const out = [];
  const byCode = step.conditions.filter((t) => /PressedButtonCode/.test(t));
  if (byCode.length)
    out.push({ why: "a condition or formula compares `PressedButtonCode` with an old tag", todo: "compare it with `<Freedom button name>_clicked`: the old tag is never equal again" });
  const unsaved = step.oldButtons.filter((b) => b.performClosePage === true && b.performSaveData === false);
  if (unsaved.length && step.readsParameters && !step.returnsEdits)
    out.push({ why: `${list(unsaved.map(labelOf))} ended the step without keeping the edits, and the process reads the page parameters after it`, todo: "a Freedom button returns what was edited: ask the user whether that is right, and record `returnsEdits: \"accepted\"`" });
  return out;
}

// How one step moves: the old → new button pairs, the way out each Freedom button takes, and the reasons it cannot be
// moved by the run (`manual`, empty for a step that can). `planned` are the plan's buttons (process-page.mjs).
export function stepMoveOf(step, planned) {
  const branches = step.branches || [];
  const named = [...new Set(branches.flatMap((b) => b.results))];
  const stored = step.oldButtons.length ? step.oldButtons : planned.map((p) => ({ name: p.classic, tag: p.tag, caption: p.caption }));
  const pairs = named.map((result) => {
    const found = namedBy(stored, result);
    if (found.length > 1) return { result, ambiguous: true, freedom: step.buttonMap[result] || null };
    return { result, freedom: freedomFor(found[0] || { name: result }, step, planned) };
  }).map((p) => (p.freedom ? { result: p.result, freedom: p.freedom } : p));
  const freedomOf = new Map(pairs.map((p) => [p.result, p.freedom]));
  const moved = branches.map((b) => ({ target: b.target, via: b.via, results: [...new Set(b.results.map((r) => freedomOf.get(r)).filter(Boolean))] }));
  const manual = [...placeReasons(step), ...branchReasons({ ...step, branches }), ...buttonReasons(step, pairs), ...mergeReasons(moved), ...valueReasons(step)];
  if (step.resultBranches && !step.branches)
    manual.push({ why: "the process branches on this step's result", todo: "read the connectors out of the step and record them in the step's `branches`; until then map each Classic tag to its Freedom button by hand", unread: true });
  return { pairs: pairs.filter((p) => p.freedom), branches: moved, manual };
}

// ---- the search that found the steps --------------------------------------------------------------------------------
// `processPage.search: { complete, unreadable, unreadableAnswer? }` — what `find-process-page-usages` answered. Without
// it the steps are the user's own list. A search that stopped early, or could not read some processes, proves nothing
// about the ones it did not read.
export function searchIssuesOf(manifest) {
  const search = manifest?.processPage?.search;
  if (!search || typeof search !== "object") return [];
  if (search.complete !== true) return ["processPage.search is not complete — call `find-process-page-usages` again with its `continue-from` until it answers `complete: true`"];
  if (search.unreadable > 0 && !isStr(search.unreadableAnswer))
    return [`processPage.search: ${Number(search.unreadable)} process schema(s) could not be read — name them to the user, ask whether any of them opens this page, and record the answer in processPage.search.unreadableAnswer`];
  return [];
}

// ---- steps no run moves ---------------------------------------------------------------------------------------------
// `processPage.classicSteps: [{ process, element, type, note? }]` — steps found on the way that keep a Classic screen.
const CLASSIC_STEP = Object.freeze({
  autoGeneratedPage: "Auto-generated page: it opens a Classic screen inside the Freedom shell and completes there",
  userQuestion: "User question: it opens a Classic screen inside the Freedom shell and completes there",
  verificationAction: "Verification action: it has no Freedom page",
  customUserTask: "custom user task: its page and code are its own — check it by hand",
  oldTag: "reads an old button tag",
  classicAddress: "holds an address of a Classic page",
});
export const classicStepsOf = (manifest) => objects(manifest?.processPage?.classicSteps)
  .filter((s) => isStr(s.process))
  .map((s) => ({ process: s.process, element: isStr(s.element) ? s.element : null, text: CLASSIC_STEP[s.type] || "keeps a Classic screen", note: isStr(s.note) ? s.note : null }));

// ---- after the move -------------------------------------------------------------------------------------------------
// A result as the process stores it is the button's whole caption, `<caption> | <button name>`.
const buttonOfResult = (r) => String(r).split(" | ").at(-1);
const wayKey = (b) => `${b.via || ""}>${b.target}`;
// Every planned way out against the ones the active version has: the text of the first differences, or null.
export function branchesVerdict(planned, built) {
  if (!planned.length) return null;
  if (!Array.isArray(built)) return { unread: true };
  const now = new Map(objects(built).map((b) => [wayKey(b), strings(b.results).map(buttonOfResult)]));
  const wrong = planned.filter((b) => {
    const got = now.get(wayKey(b));
    return !got || got.length !== b.results.length || b.results.some((r) => !got.includes(r));
  });
  return wrong.length ? { wrong } : null;
}
