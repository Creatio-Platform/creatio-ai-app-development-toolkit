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
const VERSION = Object.freeze({ ACTIVE: "active", INACTIVE: "inactive", UNKNOWN: "unknown" });
const VERSION_STATE = new Set(Object.values(VERSION));

// What discovery records about a step beside its process, element and consent:
//   buttons                           the step's own buttons: { name?, tag?, caption?, performClosePage?, performSaveData?, signal? }
//   package, writable: true | false   the package of the active version, and whether it accepts edits (left out when
//                                     clio could not tell)
//   saveTo                            an editable package that ranks above a locked one
//   versionState                      "active" | "inactive" | "unknown": whether the version read is the one that runs
//   container                         "process" | "event-sub-process" | "case-stage"
//   timerStart, timerConsent          whether the process starts on a timer; the user's answer to that question of its own
//   recordFrom                        the process parameter with the id of the record the step passes
//   branches                          one per connector out of the step (or of the gateway right after it) that depends
//                                     on the pressed button: { target, results: ["<old button>"], via?, soleResult? }
//   resultBranches                    whether a connector depends on the pressed button
//   conditions                        texts of the conditions and formulas that read the step's results
//   readsParameters                   whether the process reads the page parameters after the step
//   returnsEdits: "accepted"          the user accepted that a Classic no-save button now returns what was edited
//   buttonMap                         { "<old button>": "<Freedom button>" } — the user's own pairs
// A fact nobody recorded is no fact: the step stays manual until it is (`unrecorded`).
const isBool = (v) => typeof v === "boolean";
const RECORDED = [
  ["container", (s) => isStr(s.container)],
  ["versionState", (s) => VERSION_STATE.has(s.versionState)],
  ["writable", (s) => isBool(s.writable) || isStr(s.saveTo)],
  ["resultBranches", (s) => isBool(s.resultBranches)],
  ["conditions", (s) => Array.isArray(s.conditions)],
  ["timerStart", (s) => isBool(s.timerStart)],
];
export function stepMoveFacts(s) {
  return {
    oldButtons: objects(s.buttons).filter((b) => oldNames(b).length),
    package: isStr(s.package) ? s.package : null,
    writable: isBool(s.writable) ? s.writable : null,
    saveTo: isStr(s.saveTo) ? s.saveTo : null,
    versionState: VERSION_STATE.has(s.versionState) ? s.versionState : null,
    container: isStr(s.container) ? s.container : null,
    timerStart: s.timerStart === true,
    timerConsent: ["approved", "declined"].includes(s.timerConsent) ? s.timerConsent : null,
    recordFrom: isStr(s.recordFrom) ? s.recordFrom : null,
    branches: Array.isArray(s.branches)
      ? objects(s.branches).map((b) => ({ target: isStr(b.target) ? b.target : null, results: strings(b.results), via: isStr(b.via) ? b.via : null, soleResult: b.soleResult === true }))
      : null,
    conditions: strings(s.conditions),
    readsParameters: isBool(s.readsParameters) ? s.readsParameters : null,
    returnsEdits: s.returnsEdits === "accepted",
    buttonMap: Object.fromEntries(Object.entries(plain(s.buttonMap)).filter(([, v]) => isStr(v))),
    unrecorded: RECORDED.filter(([, known]) => !known(s)).map(([name]) => name),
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
  if (step.container && !Object.values(CONTAINER).includes(step.container))
    out.push({ why: `the step is inside ${list([step.container])}, which the run does not know how to edit`, todo: "change it in the process designer" });
  if (step.versionState === VERSION.INACTIVE) out.push({ why: "the version that was read does not run", todo: "read the version of the process that is active and record the step from it: a new version made from this one would replace the running logic with an old one" });
  if (step.versionState === VERSION.UNKNOWN) out.push({ why: "clio could not tell which version of the process runs", todo: "find out which version is active, then record `versionState: \"active\"` for it" });
  if (step.writable === false && !step.saveTo)
    out.push({ why: `the package ${step.package ? list([step.package]) + " " : ""}is locked and no editable package that ranks above it is recorded`, todo: "save the new version to an editable package that depends on the locked one: in any other package the old version keeps running" });
  if (step.unrecorded.length)
    out.push({ why: `nobody recorded ${step.unrecorded.map((n) => "`" + n + "`").join(", ")} of the step`, todo: "read them from the process (`find-process-page-usages`, `describe-business-process`), or ask the user, and record them on the step" });
  return out;
}
const wayKey = (b) => `${b.via || ""}>${b.target}`;
function branchReasons(step) {
  const out = [];
  const targets = step.branches.map(wayKey);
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
// Two old buttons that took different ways out became one button: it can choose only one of them. One old button that
// is named on two connectors keeps both.
function mergeReasons(branches, pairs) {
  const waysOf = (old) => branches.filter((b) => pairs.some((p) => p.old === old && b.results.includes(p.result))).map(wayKey).sort().join();
  const merged = [...new Set(pairs.map((p) => p.freedom).filter(Boolean))].filter((freedom) => {
    const olds = new Set(pairs.filter((p) => p.freedom === freedom).map((p) => p.old));
    return new Set([...olds].map(waysOf)).size > 1;
  });
  return merged.length ? [{ why: `old buttons with different next steps became one button (${list(merged)})`, todo: "give each of them a Freedom button of its own, or decide with the user which way stays" }] : [];
}
function valueReasons(step, planned) {
  const out = [];
  const byCode = step.conditions.filter((t) => /PressedButtonCode/.test(t));
  if (byCode.length)
    out.push({ why: "a condition or formula compares `PressedButtonCode` with an old tag", todo: "on a connector right after the step, or after its gateway, choose the Freedom button as the connector's result instead of a condition; in a condition or formula further on compare the code with `<Freedom button name>_clicked`: the old tag is never equal again" });
  // Read from the step's own buttons, and from the page's code, which the step does not describe.
  const stored = step.oldButtons.filter((b) => b.performClosePage === true && b.performSaveData !== true);
  const inCode = planned.filter((p) => p.noSave && !stored.some((b) => oldNames(b).some((n) => n === p.classic || n === p.tag)));
  const unsaved = [...stored.map(labelOf), ...inCode.map((p) => p.tag || p.classic)];
  if (unsaved.length && step.readsParameters === null)
    out.push({ why: `${list(unsaved)} ended the step without keeping the edits, and nobody recorded whether the process reads the page parameters after it`, todo: "read it from the process and record `readsParameters` on the step" });
  if (unsaved.length && step.readsParameters && !step.returnsEdits)
    out.push({ why: `${list(unsaved)} ended the step without keeping the edits, and the process reads the page parameters after it`, todo: "a Freedom button returns what was edited: ask the user whether that is right, and record `returnsEdits: \"accepted\"`" });
  return out;
}

// How one step moves: the old → new button pairs, the way out each Freedom button takes, and the reasons it cannot be
// moved by the run (`manual`, empty for a step that can). `planned` are the plan's buttons (process-page.mjs), each with
// `noSave` when it ended this step without keeping the edits.
export function stepMoveOf(step, planned) {
  const branches = step.branches || [];
  const named = [...new Set(branches.flatMap((b) => b.results))];
  const stored = step.oldButtons.length ? step.oldButtons : planned.map((p) => ({ name: p.classic, tag: p.tag }));
  const pairs = named.map((result) => {
    const found = namedBy(stored, result);
    if (found.length > 1 && !step.buttonMap[result]) return { result, old: result, ambiguous: true, freedom: null };
    const old = found.length === 1 ? found[0] : { name: result };
    return { result, old: found.length === 1 ? old : result, freedom: freedomFor(old, step, planned) };
  });
  const freedomOf = new Map(pairs.map((p) => [p.result, p.freedom]));
  const moved = branches.map((b) => ({ target: b.target, via: b.via, results: [...new Set(b.results.map((r) => freedomOf.get(r)).filter(Boolean))] }));
  const manual = [...placeReasons(step), ...branchReasons({ ...step, branches }), ...buttonReasons(step, pairs), ...mergeReasons(branches, pairs), ...valueReasons(step, planned)];
  // An empty list, or a connector with no target or no button, records no way out.
  if ((step.resultBranches && !branches.length) || branches.some((b) => !b.target || !b.results.length))
    manual.push({ why: "the process branches on this step's result", todo: "read the connectors out of the step and record each one that depends on the pressed button in the step's `branches`, with its `target` and `results`; until then map each Classic tag to its Freedom button by hand", unread: true });
  return { pairs: pairs.filter((p) => p.freedom).map(({ result, freedom }) => ({ result, freedom })), unpaired: pairs.filter((p) => !p.freedom).map((p) => p.result), branches: moved, manual };
}

// ---- the search that found the steps --------------------------------------------------------------------------------
// `processPage.search: { complete, unreadable, unreadableAnswer? }` — what `find-process-page-usages` answered. Without
// it the steps are the user's own list. A search that stopped early, or could not read some processes, proves nothing
// about the ones it did not read.
export const searchIssuesOf = (manifest) => searchGaps(manifest?.processPage?.search, "processPage.search", "opens this page");
// `key` — where the manifest keeps the search; `opens` — what the unread processes may do.
export function searchGaps(search, key, opens) {
  if (!search || typeof search !== "object") return [];
  if (search.complete !== true) return [`${key} is not complete — call \`find-process-page-usages\` again with its \`continue-from\` until it answers \`complete: true\``];
  // The count, or the list of the processes the search could not read.
  const count = Array.isArray(search.unreadable) ? search.unreadable.length : search.unreadable;
  if (count === 0 || isStr(search.unreadableAnswer)) return [];
  if (!Number.isInteger(count) || count < 1) return [`${key}.unreadable is not recorded — record the reply's \`unreadable-count\` (0 when every process was read)`];
  return [`${key}: ${count} process schema(s) could not be read — name them to the user, ask whether any of them ${opens}, and record the answer in ${key}.unreadableAnswer`];
}

// ---- steps a page migration leaves -----------------------------------------------------------------------------------
// `processPage.classicSteps: [{ process, element, type, note? }]` — steps found on the way that keep a Classic screen.
const CLASSIC_STEP = Object.freeze({
  autoGeneratedPage: "Auto-generated page: it opens a Classic screen inside the Freedom shell and completes there; a Pre-configured page step can replace it when you ask for it",
  userQuestion: "User question: it opens a Classic screen inside the Freedom shell and completes there; a Pre-configured page step can replace it when you ask for it",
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
const sameWay = (a, b) => wayKey(a) === wayKey(b) && a.results.length === b.results.length && a.results.every((r) => b.results.includes(r));
// The planned ways out against the ones the active version has: `wrong` — planned and not there; `extra` — there and not
// planned (a connector left on an old button never fires again). Null when they are the same.
export function branchesVerdict(planned, built) {
  if (!Array.isArray(built)) return planned.length ? { unread: true } : null;
  const now = objects(built).map((b) => ({ ...b, results: strings(b.results).map(buttonOfResult) })).filter((b) => b.results.length);
  const wrong = planned.filter((p) => !now.some((b) => sameWay(p, b)));
  const extra = now.filter((b) => !planned.some((p) => sameWay(p, b)) && !wrong.some((p) => wayKey(p) === wayKey(b)));
  return wrong.length || extra.length ? { wrong, extra } : null;
}
