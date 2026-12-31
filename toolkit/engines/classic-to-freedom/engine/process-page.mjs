// The Classic PRE-CONFIGURED PROCESS PAGE profile.
//
// A business process opens such a page as one of its steps and waits for the user. Three kinds of page are opened so:
//
//   - `template` — built on one of the four process templates. It has no object of its own (`entitySchemaName: ""`):
//     its fields bind to PAGE PARAMETERS the process element fills and reads back;
//   - `mixin`    — the page, or a page it extends, mixes in `Terrasoft.CustomProcessPageV2Utilities` and ends the step
//     from its own code. It may show a record: its object and data source then stay;
//   - `opened`   — an ordinary record page a recorded process step opens. Its record-page plan stays whole, and the
//     process section is added to it.
//
// What a button does to the step is read from the code of a `mixin` or `opened` page (process-completion.mjs). On a
// `template` page the Classic template chain (`BasePageProcessTemplate` and the three built on it) decides it:
//
//   - `onSaveButtonClick` validates and saves the parameters, then completes the step;
//   - `onCancelProcessElementClick` completes the step WITHOUT saving, the button tag becoming the step's result;
//   - `onProcessActionButtonClick` reads the process element's `Buttons` parameter for the button's tag: with
//     `PerformClosePage` it completes the step (saving first when `PerformSaveData` is also set); without it the page
//     only closes and the step keeps waiting. With no entry for the tag, `SaveData` saves and completes, every other
//     tag (`ClosePage` included) only closes the page.
//
// In Freedom UI the page code does not decide this. The Pre-configured page process element names the buttons that
// complete the step, and the runtime appends `crt.CompleteProcessElementRequest` to exactly those buttons — after the
// button's own requests, with the element's `validate` flag. So the migration maps each Classic button to a Freedom
// button and states how the element must select it; the element itself is re-pointed to the Freedom page as a
// separate, consented step of the process.
//
// Pure functions: no I/O. `migrate.mjs` supplies the parsed layers and the merged items.

import { VIEW_ITEM_TYPE, parseDefineModule, parseSchema, resourceKey } from "./engine.mjs";
import { branchesVerdict, searchIssuesOf, stepMoveFacts, stepMoveOf } from "./process-steps.mjs";
import { PROCESS_MIXIN, RECORD, buttonMenuOf, looseCompletions, mixesInProcessApi, pressOf } from "./process-completion.mjs";

export const PROCESS_TEMPLATES = Object.freeze(["BasePageProcessTemplate", "BasePageSimpleProcessTemplate",
  "BasePageLeftContainerProcessTemplate", "BasePageRightContainerProcessTemplate"]);

export const PROCESS_KIND = Object.freeze({ TEMPLATE: "template", MIXIN: "mixin", OPENED: "opened" });

// What a Classic process button does to the step. UNKNOWN: a button the template does not route (a customer handler
// that may end the step), or one whose code ends the step in more than one way — the plan asks for a decision instead
// of guessing.
export const PROCESS_BEHAVIOUR = Object.freeze({
  COMPLETE_SAVE: "complete-save",       // validate, save the parameters, complete the step
  COMPLETE_NO_SAVE: "complete-no-save", // complete the step without saving; the tag is the result
  COMPLETE_RETURN: "complete-return",   // validate, return the parameters, complete the step; no record is saved
  COMPLETE_RETURN_UNCHECKED: "complete-return-unchecked", // the same without validating
  CLOSE_OPEN: "close-open",             // close the page; the step keeps waiting
  UNKNOWN: "unknown",
});
const PROCESS_HANDLERS = new Set(["onSaveButtonClick", "onCancelProcessElementClick", "onProcessActionButtonClick"]);
// The template's process API: a customer click handler that calls one of these may end the step.
const PROCESS_API = ["cancelProcessElement", "completeExecution", "acceptProcessElement", "completeProcessElementWithVerification",
  "onProcessActionButtonClick", "onCancelProcessElementClick", "onSaveButtonClick"];
const PROCESS_BUTTONS_CONTAINER = "ProcessActionButtons";
// The requests the process designer accepts on a completing button, besides declaring none. It accepts the close request
// too, but `buttonRequestVerdict` does not: closing the page asks about unsaved changes before the step can complete.
export const CLOSE_PAGE_REQUEST = "crt.ClosePageRequest";
export const SAVE_RECORD_REQUEST = "crt.SaveRecordRequest";
const COMPLETING_REQUESTS = Object.freeze([SAVE_RECORD_REQUEST, CLOSE_PAGE_REQUEST, "crt.CancelRecordChangesRequest"]);
// The Freedom form templates' own save button: the runtime shows it on every page opened from a process step.
const FREEDOM_SAVE_BUTTON = "SaveButton";
// The Classic template's own save and close buttons: template-owned with the `SaveData` / `ClosePage` tag; their
// element ids are the fallback. They map onto the Freedom template's own buttons.
const CLASSIC_TEMPLATE_SAVE_BUTTON = "Button-be6148b819154a0791eaee8f1635d859";
const CLASSIC_TEMPLATE_CLOSE_BUTTON = "Button-3a8ac667899d4aa68021a07eb1c7c49c";
const FREEDOM_CLOSE_BUTTON = "CloseButton";
export const UNSAVED_DATA_ATTRIBUTE = "HasUnsavedData";
// The button a Classic save becomes when it never wrote the record: the template's `SaveButton` would write it.
const COMPLETE_STEP_BUTTON = "CompleteStepButton";

// Shared with the other pure plan modules (launched-processes.mjs).
export const isStr = (v) => typeof v === "string" && v.trim() !== "";
export const plainObject = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
export const code = (s) => "`" + s + "`";
// Names as a comma-separated list of code spans.
const codeList = (names, esc) => names.map((n) => code(esc(n))).join(", ");

// The process template a page's seed chain defines, or null. `names` are the seed layers' define() names. An empty
// `entitySchemaName` is not evidence on its own: hundreds of Classic pages with no object are not process pages.
export const processTemplateOf = (names) => (names || []).find((n) => PROCESS_TEMPLATES.includes(n)) || null;

// One answer per manifest: `runMigration` records what it read off the parsed seed, and every later caller
// (`checklistOpts` on the same manifest) reads that answer. Without a recorded answer the inline seed bodies are read
// — the shape every real manifest has (`migrate.mjs` `readSchemaBody`). A `file` entry, which only test fixtures use,
// is read by `runMigration` against its base directory; this reader has none, so such a layer names no template.
const TEMPLATE_BY_MANIFEST = new WeakMap();
const KIND_BY_MANIFEST = new WeakMap();
export function recordProcessPage(manifest, { template, kind }) {
  if (!manifest || typeof manifest !== "object") return;
  TEMPLATE_BY_MANIFEST.set(manifest, template);
  KIND_BY_MANIFEST.set(manifest, kind);
}
const inlineBodies = (list) => (Array.isArray(list) ? list : []).map((e) => e?.body).filter((b) => typeof b === "string");
export function processTemplateOfManifest(manifest) {
  if (!manifest || typeof manifest !== "object") return null;
  if (TEMPLATE_BY_MANIFEST.has(manifest)) return TEMPLATE_BY_MANIFEST.get(manifest);
  return processTemplateOf(inlineBodies(manifest.seed).map((body) => parseDefineModule(body).name));
}
// The page's kind, or null when no process opens it. A page parsed layer by layer is read off `layers`.
export function processKindOf({ template, layers, manifest }) {
  if (template) return PROCESS_KIND.TEMPLATE;
  if (mixesInProcessApi(layers)) return PROCESS_KIND.MIXIN;
  return processStepsOf(manifest).steps.length ? PROCESS_KIND.OPENED : null;
}
export function processKindOfManifest(manifest) {
  if (!manifest || typeof manifest !== "object") return null;
  if (KIND_BY_MANIFEST.has(manifest)) return KIND_BY_MANIFEST.get(manifest);
  const layers = [...inlineBodies(manifest.seed), ...inlineBodies(manifest.schemas)].filter((b) => b.includes(PROCESS_MIXIN)).map((b) => parseSchema(b, "?"));
  return processKindOf({ template: processTemplateOfManifest(manifest), layers, manifest });
}
// A page only a process step opens: it has no section, list page or menu entry. An `opened` page keeps them all.
export const isProcessOnly = (kind) => kind === PROCESS_KIND.TEMPLATE || kind === PROCESS_KIND.MIXIN;

// `manifest.processPage` — what the discovery step recorded about the process steps that open this page:
//   { stepsResolved: true, evidence, steps: [{ process, element, caption?, buttons?: [{ tag, performClosePage,
//     performSaveData }], resultBranches: bool, consent: "approved" | "declined" | "pending", activeVersion?,
//     parameters?: [{ page, process }], pageParameters?: ["<name>"] }] }
// `activeVersion` and `parameters` (each page parameter and the process parameter the element maps into it, read with
// `describe-business-process`) feed the re-point recipe the result gives for a step the run does not re-point.
// `stepsResolved: true` with `steps: []` is a valid answer ("the user named no process"); never asked is not.
// `handlers: { <Classic button name>: "complete-save" | "complete-no-save" | "close-open" }` records what the user
// decided a customer handler does to the step (the plan's ⚠ row); the button is then mapped and checked like a
// routed one. On a `mixin` or `opened` page every live button of the page may be named there. `"none"` records that the
// button does nothing to the step: it is built and ported like any other button.
// `steps[].pageParameters` names every parameter the page element has. The page sends back only these, so an attribute the
// code sets that is not among them is a flag of the view.
// `completions: { "<page method, or any label>": { button, caption?, behaviour } | "none" }` records which Freedom
// button ends the step where no Classic button leads to the completing code (a list row, a message, a menu the page
// builds itself), or that the method is not used.
// `record: "record" | "none"` records whether a page with an object opens on a record when a step passes none
// (`steps[].record: "passed" | "none"`, read from the step's connected record).
const DECIDABLE = new Set(Object.values(PROCESS_BEHAVIOUR).filter((b) => b !== PROCESS_BEHAVIOUR.UNKNOWN));
// One decision map of `manifest.processPage`, keeping only the answers in `allowed`.
function decisionsOf(manifest, key, allowed) {
  const recorded = plainObject(plainObject(manifest?.processPage)[key]);
  return Object.fromEntries(Object.entries(recorded).filter(([, v]) => allowed.has(v)));
}
const NOT_USED = "none";
const HANDLER_ANSWERS = new Set([...DECIDABLE, NOT_USED]);
const handlerDecisionsOf = (manifest) => decisionsOf(manifest, "handlers", HANDLER_ANSWERS);
function completionDecisionsOf(manifest) {
  const recorded = Object.entries(plainObject(plainObject(manifest?.processPage).completions));
  return new Map(recorded.filter(([, v]) => v === NOT_USED || (isStr(plainObject(v).button) && DECIDABLE.has(v.behaviour))));
}
const RECORD_ANSWERS = new Set(["record", "none"]);
const recordAnswerOf = (manifest) => {
  const answer = plainObject(manifest?.processPage).record;
  return RECORD_ANSWERS.has(answer) ? answer : null;
};
function processStepsOf(manifest) {
  const pp = plainObject(manifest?.processPage);
  const steps = (Array.isArray(pp.steps) ? pp.steps : []).filter((s) => s && typeof s === "object").map((s) => ({
    process: isStr(s.process) ? s.process : null,
    element: isStr(s.element) ? s.element : null,
    caption: isStr(s.caption) ? s.caption : null,
    buttons: Array.isArray(s.buttons) ? s.buttons.filter((b) => isStr(b?.tag)) : null,
    resultBranches: s.resultBranches === true,
    record: ["passed", "none"].includes(s.record) ? s.record : null,
    ...stepMoveFacts(s),
    consent: ["approved", "declined"].includes(s.consent) ? s.consent : "pending",
    activeVersion: isStr(s.activeVersion) || Number.isFinite(s.activeVersion) ? String(s.activeVersion) : null,
    parameters: Array.isArray(s.parameters) ? s.parameters.filter((m) => isStr(m?.page) && isStr(m?.process))
      .map((m) => ({ page: m.page, process: m.process })) : [],
    pageParameters: Array.isArray(s.pageParameters) ? s.pageParameters.filter(isStr) : null,
  }));
  return { resolved: pp.stepsResolved === true, evidence: isStr(pp.evidence) ? pp.evidence : null, steps };
}
function stepsIssuesOf({ resolved, steps }) {
  if (!resolved)
    return ["processPage.stepsResolved not recorded — search for the process steps that open this page (`find-process-page-usages`; ask the user when clio has no such command), record them in manifest.processPage.steps (an empty list when there is none) with stepsResolved: true"];
  return steps.filter((s) => !s.process || !s.element)
    .map((s) => `processPage.steps entry ${JSON.stringify(s.caption || s.process || s.element || "?")} names no ${s.process ? "element" : "process"} — record both the process code and the Pre-configured page element name`);
}
// Asked of a record page too once its search is recorded: a step the search could not read may open it.
export const processStepsIssues = (manifest) => [...stepsIssuesOf(processStepsOf(manifest)), ...searchIssuesOf(manifest)];

// `onProcessActionButtonClick` under one step's `Buttons` entry for the tag; with no entry, the template default.
function actionBehaviour(config, tag) {
  if (!config) return tag === "SaveData" ? PROCESS_BEHAVIOUR.COMPLETE_SAVE : PROCESS_BEHAVIOUR.CLOSE_OPEN;
  if (config.performClosePage !== true) return PROCESS_BEHAVIOUR.CLOSE_OPEN;
  return config.performSaveData === true ? PROCESS_BEHAVIOUR.COMPLETE_SAVE : PROCESS_BEHAVIOUR.COMPLETE_NO_SAVE;
}
// A button's behaviour, where it was read and — for `onProcessActionButtonClick` — the behaviour in EACH recorded
// step: Freedom keeps `validate` per process element, so two processes may legitimately treat one tag differently,
// and each re-pointed step is checked against its own element.
function behaviourOf(handler, tag, steps) {
  if (handler === "onSaveButtonClick") return { behaviour: PROCESS_BEHAVIOUR.COMPLETE_SAVE, source: "page", perStep: [] };
  if (handler === "onCancelProcessElementClick") return { behaviour: PROCESS_BEHAVIOUR.COMPLETE_NO_SAVE, source: "page", perStep: [] };
  const declared = steps.map((s) => ({ s, config: (s.buttons || []).find((b) => b.tag === tag) || null })).filter((x) => x.config);
  const read = steps.length > 0 && steps.every((s) => s.buttons);
  if (!declared.length) return { behaviour: actionBehaviour(null, tag), source: read ? "element-default" : "page-default", perStep: [] };
  const perStep = steps.map((s) => ({ process: s.process, element: s.element,
    behaviour: actionBehaviour((s.buttons || []).find((b) => b.tag === tag) || null, tag) }));
  const differs = new Set(perStep.map((p) => p.behaviour)).size > 1;
  return { behaviour: actionBehaviour(declared[0].config, tag), source: differs ? "element-per-step" : "element", perStep };
}

// The Freedom element a Classic process button becomes: the template save button for the Classic template's save
// button, otherwise the button itself under its Classic name.
const isTemplateButton = (item, tag, id) => (item.templateOwned && item.tag === tag) || item.name === id;
function freedomNameOf(item) {
  if (isTemplateButton(item, "SaveData", CLASSIC_TEMPLATE_SAVE_BUTTON)) return FREEDOM_SAVE_BUTTON;
  if (isTemplateButton(item, "ClosePage", CLASSIC_TEMPLATE_CLOSE_BUTTON)) return FREEDOM_CLOSE_BUTTON;
  return item.name;
}

// A button whose click the template does not route but which may still end the step: it sits among the template's
// process buttons, or its handler calls the template's process API, directly or through the page's own methods.
function mayEndStep(item, methodCalls, reading) {
  if (item.parent === PROCESS_BUTTONS_CONTAINER || reading) return true;
  const calls = methodCalls.get(item.handlers?.click) || [];
  return calls.some((c) => PROCESS_API.some((api) => c === api || c.endsWith("." + api)));
}

// ---- buttons whose effect is read from the page's code ----------------------------------------------------------
// One completing call as the behaviours it has: two when only some paths to it saved the record. Classic validates or
// not by its own code, so `validate` follows the path; a page that sent nothing back only ends the step.
function returningBehaviour(c) {
  if (c.validated) return PROCESS_BEHAVIOUR.COMPLETE_RETURN;
  return c.sent ? PROCESS_BEHAVIOUR.COMPLETE_RETURN_UNCHECKED : PROCESS_BEHAVIOUR.COMPLETE_NO_SAVE;
}
function completionBehaviours(c) {
  if (c.record === RECORD.WRITTEN) return [PROCESS_BEHAVIOUR.COMPLETE_SAVE];
  return c.record === RECORD.MIXED ? [PROCESS_BEHAVIOUR.COMPLETE_SAVE, returningBehaviour(c)] : [returningBehaviour(c)];
}
// What the code fills before it completes, over every completing call (`fills` — the list of each). One filled
// differently on two of them is filled with a value only the page knows (`value: null`).
function filledParameters(fills) {
  const out = new Map();
  const pushed = new Set(fills.flatMap((sets) => sets.filter((x) => x.pushed).map((x) => x.name)));
  fills.forEach((sets, i) => {
    const here = new Map(sets.map((x) => [x.name, x.value]));
    for (const name of new Set([...out.keys(), ...here.keys()]))
      out.set(name, i === 0 || out.get(name) === here.get(name) ? here.get(name) ?? null : null);
  });
  return [...out].map(([name, value]) => ({ name, value, pushed: pushed.has(name) }));
}
// Keeps of what the code fills the page's own parameters. A pushed one is a parameter by definition. An attribute is one
// when a step names it; where a step's parameters were not all recorded, it stays as `unconfirmed`. An attribute the
// record save wrote (`written`) is kept too when it is a `column` of the page's object: the user's Save stored it. With
// the object's columns not recorded, it is `unconfirmed: "column"`. On a page with a process template a column is named
// with its record (`Claim.Name`); every other name there is a parameter.
function fillFilterOf(steps, { kind, object, records, entityColumns }) {
  const known = new Set(steps.flatMap(parameterNamesOf));
  const allRecorded = steps.length > 0 && steps.every((s) => s.pageParameters);
  const columns = plainObject(entityColumns);
  const columnOf = ({ name, value }) => {
    const own = kind === PROCESS_KIND.TEMPLATE ? recordColumnOf(name, records) : name;
    if (!object || own === null) return [];
    if (!Object.keys(columns).length) return [{ name, value, unconfirmed: "column" }];
    return Object.hasOwn(columns, own) ? [{ name, value, column: true }] : [];
  };
  const parameterOf = ({ name, value, pushed }) => {
    if (pushed || known.has(name)) return [{ name, value }];
    return allRecorded ? [] : [{ name, value, unconfirmed: true }];
  };
  return (sets, written) => {
    const stored = written.flatMap(columnOf);
    const isStored = (x) => stored.some((c) => c.column && c.name === x.name);
    const parameters = sets.filter((x) => x.pushed || known.has(x.name) || !isStored(x)).flatMap(parameterOf);
    return [...parameters, ...stored.filter((c) => !parameters.some((p) => p.name === c.name))];
  };
}
// The behaviour a press reads as when the walk found no completing call, or null: nothing to do with the step.
function behaviourWithoutCompletion(press) {
  if (press.truncated) return PROCESS_BEHAVIOUR.UNKNOWN;
  return press.onlyCloses ? PROCESS_BEHAVIOUR.CLOSE_OPEN : null;
}
// What the code does on a press, or null when it does not concern the step: it neither ends the step nor only closes the
// page. `decided` is the user's answer; the parameters are then those of the calls that behave that way.
function readingOf(press, keepFills, decided = null) {
  const behaviours = [...new Set(press.completions.flatMap(completionBehaviours))];
  const settled = behaviours.length === 1 && !press.truncated ? behaviours[0] : PROCESS_BEHAVIOUR.UNKNOWN;
  const behaviour = decided || (behaviours.length ? settled : behaviourWithoutCompletion(press));
  if (!behaviour) return null;
  const chosen = press.completions.filter((c) => completionBehaviours(c).includes(behaviour));
  const filling = chosen.length ? chosen : press.completions;
  const saves = [PROCESS_BEHAVIOUR.COMPLETE_SAVE, PROCESS_BEHAVIOUR.UNKNOWN].includes(behaviour);
  const written = saves ? filledParameters(filling.filter((c) => c.record !== RECORD.SKIPPED && c.record).map((c) => c.written)) : [];
  const sets = behaviour === PROCESS_BEHAVIOUR.CLOSE_OPEN ? [] : keepFills(filledParameters(filling.map((c) => c.sets)), written);
  return { behaviour, behaviours, sets, recordSave: behaviour === PROCESS_BEHAVIOUR.COMPLETE_SAVE, other: press.other, truncated: press.truncated };
}
// Whether the menu item sits under the button, through the MENU elements between them.
function isUnder(item, ownerName, byName) {
  const seen = new Set();
  for (let at = item; at?.parent && !seen.has(at.name); at = byName.get(at.parent)) {
    if (at.parent === ownerName) return true;
    seen.add(at.name);
  }
  return false;
}
// The names of the items a menu declares: the button and the handler, and the tag (or the place in the menu) of items
// that share a handler.
function menuItemNames(name, menu) {
  const shared = (m) => menu.filter((x) => x.click === m.click).length > 1;
  const taken = new Set();
  return menu.map((m, i) => {
    const tag = shared(m) ? `_${String(m.tag ?? i + 1).replace(/\W/g, "_")}` : "";
    const own = `${name}_${m.click}${tag}`;
    const free = taken.has(own) ? `${own}_${i + 1}` : own;
    taken.add(free);
    return free;
  });
}
// The presses one button offers: its own click, or each item of its menu. The Freedom step can only be ended by a
// `crt.Button`, so every menu item that ends it becomes a button of its own.
function pressTargetsOf(button, items, byName, code) {
  const name = button.name;
  const menu = buttonMenuOf(code, name);
  const clickable = (Array.isArray(menu) ? menu : []).filter((m) => m.click);
  const names = menuItemNames(name, clickable);
  const declared = clickable.map((m, i) => ({ classic: names[i], handler: m.click, caption: m.caption, tag: m.tag, menuOf: name }));
  const children = items.filter((i) => i.itemType === VIEW_ITEM_TYPE.MENU_ITEM && i.handlers?.click && isUnder(i, name, byName))
    .map((i) => ({ classic: i.name, handler: i.handlers.click, caption: i.caption, tag: i.tag || null, menuOf: name }));
  const own = isStr(button.handlers?.click) ? [{ classic: name, handler: button.handlers.click, caption: button.caption, tag: button.tag || null }] : [];
  return [...own, ...declared, ...children];
}
// The Freedom button of a press. The template's `SaveButton` saves the record, so it stands only for a Classic button
// that did; any other button of that name gets a name of its own.
function codeButtonName(target, reading) {
  if (target.classic !== FREEDOM_SAVE_BUTTON) return target.classic;
  return reading.recordSave && !reading.sets.length ? FREEDOM_SAVE_BUTTON : COMPLETE_STEP_BUTTON;
}
// The buttons of a `mixin` or `opened` page that end the step or only close the page, and the page's methods they
// reach. The template's own Close and Cancel stay out: they are the Freedom template's buttons, checked as the way out.
function codeButtonsOf(items, code, captionOf, decisions, keepFills) {
  const byName = new Map(items.map((i) => [i.name, i]));
  const reached = new Set();
  const others = [];
  const live = items.filter((i) => i?.itemType === VIEW_ITEM_TYPE.BUTTON && !i.engineOnlyStub && !(i.templateOwned && i.visible === false));
  const buttons = live.flatMap((item) => pressTargetsOf(item, items, byName, code).flatMap((target) => {
    const press = pressOf(code, target.handler);
    press.reached.forEach((m) => reached.add(m));
    const decided = decisions[target.classic];
    const reading = decided === NOT_USED ? null : readingOf(press, keepFills, decided);
    if (!reading || (!decided && item.templateOwned && reading.behaviour === PROCESS_BEHAVIOUR.CLOSE_OPEN)) {
      // A menu item the diff inserts itself is reported where it is dropped.
      if (!target.menuOf || !byName.has(target.classic))
        others.push({ item: item.name, classic: target.classic, handler: target.handler, caption: captionOf(target.caption), own: !target.menuOf });
      return [];
    }
    return [{ classic: target.classic, freedom: codeButtonName(target, reading), caption: captionOf(target.caption), captionKey: target.caption, tag: target.tag,
      handler: target.handler, behaviour: reading.behaviour, source: decided ? "code-decided" : "code", perStep: [], sets: reading.sets,
      recordSave: reading.recordSave, other: reading.other, truncated: reading.truncated, item: item.name, ...(target.menuOf ? { menuOf: target.menuOf } : {}) }];
  }));
  // A menu that lost items to buttons of their own is not built, so each item left in it, and a click of the button
  // itself, is the user's to place.
  const split = new Set(buttons.filter((b) => b.menuOf).map((b) => b.menuOf));
  return { buttons, reached, menuRest: others.filter((x) => split.has(x.item)) };
}
// The buttons the user named for completing code no Classic button leads to.
function namedButtonsOf(loose, decisions, keepFills) {
  const presses = new Map(loose.map((x) => [x.name, x.press]));
  return [...decisions].filter(([, v]) => v !== NOT_USED).map(([key, v]) => {
    const reading = presses.has(key) ? readingOf(presses.get(key), keepFills, v.behaviour) : null;
    return { classic: key, freedom: v.button, caption: isStr(v.caption) ? v.caption : null, tag: null, handler: key, behaviour: v.behaviour,
      source: "user-button", perStep: [], sets: reading?.sets || [], recordSave: v.behaviour === PROCESS_BEHAVIOUR.COMPLETE_SAVE,
      other: reading?.other || [], added: true };
  });
}
const BEHAVIOUR_WORDS = [...DECIDABLE].map((b) => `"${b}"`).join(" | ");
const TOO_LONG = "its code is too long to follow to the end";
function unclearButtonIssue(b) {
  const answer = (words) => `record it in processPage.handlers: { ${JSON.stringify(b.classic)}: ${words} }`;
  if (b.truncated) return `the button ${JSON.stringify(b.classic)} may end the step, and ${TOO_LONG} (\`${b.handler}\`) — read the handler, ask the user, and ${answer(BEHAVIOUR_WORDS + ' | "none"')}`;
  return `the button ${JSON.stringify(b.classic)} ends the step in more than one way (\`${b.handler}\`) — ask the user which one the Freedom button keeps and ${answer(BEHAVIOUR_WORDS)}`;
}
function looseIssue({ name, press, onMessage }) {
  const how = press.completions.length ? "ends the step" : `may end the step (${TOO_LONG})`;
  const what = onMessage ? "subscribes to a message that ends the step, and no button does it"
    : `${how} and no button leads to it (a list row, a message, or a menu the page builds in code)`;
  const key = JSON.stringify(name);
  return `the page's method \`${name}\` ${what} — ask the user which Freedom button ends the step there and record it in processPage.completions: { ${key}: { "button": "<Freedom button>", "caption": "…", "behaviour": ${BEHAVIOUR_WORDS} } }, or ${key}: "none" when it is not used`;
}
// The questions about what ends the step that the plan cannot be approved without.
function completionIssuesOf(buttons, loose, decisions) {
  const open = loose.filter((x) => !decisions.has(x.name));
  const issues = [
    ...buttons.filter((b) => b.behaviour === PROCESS_BEHAVIOUR.UNKNOWN).map(unclearButtonIssue),
    ...open.map(looseIssue),
  ];
  if (!issues.length && !buttons.some(isCompleting))
    issues.push(`nothing on the page ends the step — ask the user which button does, and record it in processPage.handlers (a Classic button) or processPage.completions (a new Freedom button); behaviours: ${BEHAVIOUR_WORDS}`);
  return issues;
}
function codeProfileOf({ items, code, isReferenced, captionOf, manifest, keepFills }) {
  const { buttons, reached, menuRest } = codeButtonsOf(items, code, captionOf, handlerDecisionsOf(manifest), keepFills);
  const loose = looseCompletions(code, reached, isReferenced);
  const decisions = completionDecisionsOf(manifest);
  const all = [...buttons, ...namedButtonsOf(loose, decisions, keepFills)];
  return { buttons: all, menuRest, completionIssues: completionIssuesOf(all, loose, decisions) };
}

// The page's live process buttons (the merged items; a removed button is gone; one hidden by default stays, a rule or
// binding may show it), each with its Classic behaviour, where that behaviour was read, and its Freedom button.
// `reader` — the page's code and what to keep of what it fills, for the handlers the page adds itself.
const captionReader = (resources) => (raw) => (raw && typeof resources[resourceKey(raw)] === "string" && resources[resourceKey(raw)]) || raw || null;
export function processButtonsOf(items, steps = [], resources = {}, methods = [], decisions = {}, reader = null) {
  const captionOf = captionReader(resources);
  const readingFor = (handler) => {
    const press = reader ? pressOf(reader.code, handler) : null;
    return press?.completions.length || press?.truncated ? readingOf(press, reader.keepFills) : null;
  };
  const methodCalls = new Map((methods || []).map((m) => [m.name, m.facts?.calls || []]));
  const isButton = (i) => i?.itemType === 5 && !i.engineOnlyStub && typeof i.handlers?.click === "string";
  const taken = new Set((items || []).map((i) => i?.name));
  return (items || []).filter(isButton).flatMap((i) => {
    const base = { classic: i.name, freedom: freedomNameOf(i), caption: captionOf(i.caption), tag: i.tag || null, handler: i.handlers.click };
    if (PROCESS_HANDLERS.has(i.handlers.click)) return [ownButtonOf({ ...base, ...behaviourOf(i.handlers.click, i.tag || null, steps) }, taken)];
    const reading = readingFor(i.handlers.click);
    const decided = decisions[i.name];
    if (decided === NOT_USED || !mayEndStep(i, methodCalls, reading)) return [];
    return [ownButtonOf({ ...base, behaviour: decided || PROCESS_BEHAVIOUR.UNKNOWN, source: decided ? "custom-handler-decided" : "custom-handler", perStep: [],
      ...(reading ? { reading } : {}) }, taken)];
  });
}
// Every behaviour a button has across the page and the steps.
const behavioursOf = (b) => new Set([b.behaviour, ...(b.perStep || []).map((p) => p.behaviour)]);
export const completesStep = (behaviour) => DECIDABLE.has(behaviour) && behaviour !== PROCESS_BEHAVIOUR.CLOSE_OPEN;
const isCompleting = (b) => [...behavioursOf(b)].some(completesStep);
const onlyClosesPage = (b) => behavioursOf(b).has(PROCESS_BEHAVIOUR.CLOSE_OPEN) && !isCompleting(b);
const closesInSomeSteps = (b) => behavioursOf(b).has(PROCESS_BEHAVIOUR.CLOSE_OPEN) && isCompleting(b);
// The template's `SaveButton` cannot be hidden in the steps it does not end: the runtime shows it on every page a step
// opens. A button of the page's own takes its place there (`replacesSave`), with the same save when Classic saved
// (`sendsSave`), under a name no element of the page has.
function ownButtonOf(b, taken) {
  if (b.freedom !== FREEDOM_SAVE_BUTTON || !closesInSomeSteps(b)) return b;
  let freedom = COMPLETE_STEP_BUTTON;
  let n = 1;
  while (taken.has(freedom)) {
    n += 1;
    freedom = COMPLETE_STEP_BUTTON + n;
  }
  taken.add(freedom);
  return { ...b, freedom, replacesSave: true, sendsSave: behavioursOf(b).has(PROCESS_BEHAVIOUR.COMPLETE_SAVE) };
}
// The template's `CloseButton` closes the page, and it is hidden once the user has changed a field.
const exitNames = (closeCompletes) => (closeCompletes ? "`BackButton`" : "`BackButton` / `CloseButton`");
const isCompletingClose = (b) => b.freedom === FREEDOM_CLOSE_BUTTON && isCompleting(b);

// The records a page on a process template loads (its `dataModels`). Classic reads them only on a page that names no
// object, and a parent's model wins over the page's own.
export function pageRecordsOf(layers) {
  if (!processTemplateOf(layers.map((l) => l.moduleName)) || layers.some((l) => isStr(l.entitySchemaName) && l.entitySchemaName !== "?")) return [];
  return [...new Map(layers.toReversed().flatMap((l) => l.dataModels || []).map((m) => [m.name, m])).values()];
}
// The page's layers with the fields of its one record bound to plain columns (`Claim.Name` -> `Name`), as on a page
// whose object it is, and `columns`: the attribute each such field got -> its column. A column named like a parameter of a
// field still on the page (`liveNames`, what the merged fields are bound to) gets an attribute of its own (`Claim_Name`).
// A page with several records, or one that works without a record, keeps its names: the plan lists the records.
export function bindToPageRecord(schemas, records, manifest, liveNames) {
  if (records.length !== 1 || recordAnswerOf(manifest) === "none") return { schemas, columns: {} };
  const [{ name, entity }] = records, prefix = `${name}.`;
  const parameters = new Set(liveNames().filter((b) => !b.startsWith(prefix)));
  const columns = {};
  const bind = (op) => {
    if (!op.bindTo?.startsWith(prefix)) return op;
    const column = op.bindTo.slice(prefix.length);
    const bindTo = parameters.has(column) ? `${name}_${column}` : column;
    columns[bindTo] = column;
    return { ...op, bindTo };
  };
  return { schemas: schemas.map((l) => layerWith(l, { entitySchemaName: entity, diff: (l.diff || []).map(bind) })), columns };
}
// A copy of a parsed layer with its source, which is not enumerable: a spread drops it, and the page's code is then not read.
const layerWith = (layer, over) => Object.assign(Object.defineProperties({}, Object.getOwnPropertyDescriptors(layer)), over);
// What the mapper knows by column name (types, titles), known by the attribute of a record's field too.
export const byRecordAttribute = (facts, recordColumns) => ({ ...facts,
  ...Object.fromEntries(Object.entries(recordColumns).filter(([, column]) => Object.hasOwn(facts, column)).map(([attribute, column]) => [attribute, facts[column]])) });
// The column of a loaded record a field is bound to (`Claim.Name` -> `Name`), or null for any other name.
export function recordColumnOf(bindTo, records) {
  const record = records.find((r) => bindTo.startsWith(`${r.name}.`));
  return record ? bindTo.slice(record.name.length + 1) : null;
}
// The object a process page keeps, or null. A `template` page has one only when it loads one record; the user may
// answer that a page opened without a record works on its parameters only.
function objectOf(kind, entity, records, manifest) {
  if (kind === PROCESS_KIND.OPENED) return isStr(entity) && entity !== "?" ? entity : null;
  if (recordAnswerOf(manifest) === "none") return null;
  if (kind === PROCESS_KIND.TEMPLATE) return records.length === 1 ? records[0].entity : null;
  return isStr(entity) && entity !== "?" ? entity : null;
}
// Which record a page with an object opens on, when a recorded step passes none.
function recordIssuesOf(kind, object, steps, manifest) {
  if (kind === PROCESS_KIND.OPENED || !object || recordAnswerOf(manifest)) return [];
  return steps.filter((s) => s.record !== "passed").map((s) =>
    `the step ${JSON.stringify(s.element)} of ${JSON.stringify(s.process)} ${s.record === "none" ? "passes no record" : "does not say whether it passes a record"} and the page shows the object ${object} — read the step's connected record and record steps[].record: "passed" | "none"; when it passes none, ask the user whether the Freedom page opens on a record (processPage.record: "record", mapped into the step's data source parameter) or works on its parameters only ("none")`);
}
// The page parameters its fields bind to. A page on a process template names the record of every field that shows one, so
// all its other names are parameters (`recordColumns` — the attributes of the record's fields). On any other page with an
// object they are the names that are not columns of the object.
function parametersOf({ kind, bound, object, records, recordColumns, entityColumns }) {
  if (kind === PROCESS_KIND.TEMPLATE) return bound.filter((n) => !Object.hasOwn(recordColumns, n) && recordColumnOf(n, records) === null);
  const columns = plainObject(entityColumns);
  if (!object) return bound;
  return Object.keys(columns).length ? bound.filter((n) => !Object.hasOwn(columns, n)) : [];
}
// The fields' names that are page parameters for certain. On a page with an object and no process template a name that is
// no column may be a value of a related record too, so there a step has to name the parameter.
export function boundParametersOf(info) {
  if (!info) return new Set();
  if (!info.object || info.kind === PROCESS_KIND.TEMPLATE) return new Set(info.parameters);
  const named = new Set(info.steps.flatMap(parameterNamesOf));
  return new Set(info.parameters.filter((n) => named.has(n)));
}
const parameterNamesOf = (step) => [...(step.pageParameters || []), ...step.parameters.map((p) => p.page)];
// The whole profile, or null for any other page. `code` is the page's code (process-completion.mjs `pageCodeOf`).
export function processPageInfo({ template, kind = template ? PROCESS_KIND.TEMPLATE : null, pageName, entity = null, records = [], recordColumns = {}, items, methods, code = null, manifest }) {
  if (!kind) return null;
  const live = (items || []).filter(Boolean);
  const stepFacts = processStepsOf(manifest);
  const resources = plainObject(manifest?.resources);
  const object = objectOf(kind, entity, records, manifest);
  const keepFills = fillFilterOf(stepFacts.steps, { kind, object, records, entityColumns: manifest?.entityColumns });
  const read = kind === PROCESS_KIND.TEMPLATE
    ? { buttons: processButtonsOf(live, stepFacts.steps, resources, methods, handlerDecisionsOf(manifest), code && { code, keepFills }), completionIssues: [] }
    : codeProfileOf({ items: live, code, captionOf: captionReader(resources), manifest, keepFills,
      isReferenced: (name) => (methods || []).find((m) => m.name === name)?.referenced !== false });
  const { buttons } = read;
  const bound = [...new Set(live.filter((i) => i.bindTo && !i.templateOwned).map((i) => i.bindTo))];
  return {
    kind, template: template || null, pageName: pageName || null, object, records, recordColumns,
    parameters: parametersOf({ kind, bound, object, records, recordColumns, entityColumns: manifest?.entityColumns }),
    recordFields: object ? [] : bound.filter((n) => recordColumnOf(n, records) !== null),
    buttons, menuRest: read.menuRest || [],
    completing: buttons.filter(isCompleting).length,
    // customer handlers that may end the step and are not decided yet
    undecided: buttons.filter((b) => b.behaviour === PROCESS_BEHAVIOUR.UNKNOWN).length,
    stepsResolved: stepFacts.resolved, evidence: stepFacts.evidence, steps: stepFacts.steps.map((s) => ({ ...s, move: stepMoveOf(s, buttons.map((b) => ({ ...b, noSave: stepBehaviour(b, s) === PROCESS_BEHAVIOUR.COMPLETE_NO_SAVE }))) })),
    issues: processStepsIssues(manifest),
    completionIssues: [...read.completionIssues, ...recordIssuesOf(kind, object, stepFacts.steps, manifest)],
  };
}

// The mapper's view: Classic element name → the Freedom buttons it becomes, each with what its click sends; `reuse` marks
// one the Freedom template already has. A customer handler of unknown effect keeps the ordinary path (its body is ported)
// until a decision says otherwise; a decided one is built like a routed button (the plan names the handler whose other
// work must move).
export const BUTTON_REQUEST = Object.freeze({ NONE: "none", CLOSE: "close", SAVE: "save", OWN: "own" });
// A button that completes some steps and only closes the page in others is built as the completing one: the page's exit
// (`BackButton` / `CloseButton`) closes the page in the others.
function buttonRequestOf(b) {
  if (onlyClosesPage(b)) return BUTTON_REQUEST.CLOSE;
  if (b.sets?.length) return BUTTON_REQUEST.OWN;
  return b.recordSave || b.sendsSave ? BUTTON_REQUEST.SAVE : BUTTON_REQUEST.NONE;
}
// The behaviour a button that differs by step is built for: a completing one, the saving one first when it saves.
function builtBehaviour(b) {
  if (!closesInSomeSteps(b)) return b.behaviour;
  return b.sendsSave ? PROCESS_BEHAVIOUR.COMPLETE_SAVE : [...behavioursOf(b)].find(completesStep);
}
export function processButtonMap(info) {
  const out = new Map();
  for (const b of info?.buttons || []) {
    if (b.behaviour === PROCESS_BEHAVIOUR.UNKNOWN || b.added) continue;
    const request = buttonRequestOf(b);
    const behaviour = builtBehaviour(b);
    const entry = { classic: b.classic, name: b.replacesSave || (b.item && b.freedom !== FREEDOM_SAVE_BUTTON) ? b.freedom : b.classic, captionKey: b.captionKey ?? null, handler: b.handler,
      behaviour, request, reuse: !!b.item && b.freedom === FREEDOM_SAVE_BUTTON };
    const owner = b.item || b.classic;
    out.set(owner, [...(out.get(owner) || []), entry]);
  }
  for (const rest of info?.menuRest || []) out.get(rest.item)?.push({ ...rest, unplaced: true });
  return out;
}

// ---- inline-editable lists -----------------------------------------------------------------------------------
// A Classic inline-editable grid saves each row on its own. A Freedom list edited in place keeps its edits in the page
// until something saves them: the list's own row Save panel (`features.editable.floatingEditPanel: true`) or the
// page's save. A process page often has neither: its buttons complete the step without saving or only close the page,
// and every edit made in the list is then lost without a message. So when no process button saves the page, each such
// list waits for the user's decision, recorded as `processPage.editableLists: { <Classic detail element>: "row-save" |
// "read-only" }`.
export const LIST_SAVE = Object.freeze({ ROW_SAVE: "row-save", READ_ONLY: "read-only" });
const LIST_SAVE_DECISIONS = new Set(Object.values(LIST_SAVE));
// The page saves its lists only through the template's `SaveButton` (it sends `crt.SaveRecordRequest`), the same save
// `--verify` looks for on the built page. A completing button built under its own name with no request completes the
// step and saves no list edits. Nor does a save that only closes the page in some step: there the edits are lost.
const pageSaverOf = (buttons) => buttons.find((b) => (b.freedom === FREEDOM_SAVE_BUTTON || b.recordSave)
  && behavioursOf(b).has(PROCESS_BEHAVIOUR.COMPLETE_SAVE) && !closesInSomeSteps(b)) || null;
const savesThePage = (buttons) => pageSaverOf(buttons) !== null;
const LIST_SAVE_ASK = "decide with the user: a row Save panel (`floatingEditPanel: true`; Classic saved each row on its own) or a read-only list, and record it in `processPage.editableLists`";
// The lists whose edits nothing would save: no process button saves the page and the user has not decided yet.
const undecidedLists = (lists, pageSaves) => (pageSaves ? [] : lists.filter((l) => !l.decision));
// The profile with the page's inline-editable lists (the mapped details), each with the user's decision. A list nothing
// would save without a decision is a question the plan cannot be approved without (`listIssues`).
export function withEditableLists(info, details, manifest) {
  if (!info) return info;
  const decided = decisionsOf(manifest, "editableLists", LIST_SAVE_DECISIONS);
  const editableLists = (details || []).filter((d) => d?.editable && !d.unplaced).map((d) => {
    const list = d.element || d.detailSchema || d.entity || "?";
    return { list, caption: d.caption || list, decision: decided[list] || null };
  });
  const listIssues = undecidedLists(editableLists, savesThePage(info.buttons)).map((l) =>
    `the list ${JSON.stringify(l.caption)} (${l.list}) is edited in place and no process button saves the page in every step — ${LIST_SAVE_ASK}`);
  return { ...info, editableLists, listIssues };
}
function listSaveText(l, saver, esc) {
  if (l.decision === LIST_SAVE.ROW_SAVE) return "its own row Save panel (`features.editable.floatingEditPanel: true`): each row is saved on its own, as the Classic grid did";
  if (l.decision === LIST_SAVE.READ_ONLY) return "read-only, by the user's decision: the list is not edited in place (`features.editable.enable: false`)";
  if (saver) return `saved with the page by ${saver.freedom === FREEDOM_SAVE_BUTTON ? "the template's " : ""}${code(esc(saver.freedom))}, which validates, saves and completes the step`;
  return `⚠ no process button saves the page in every step, so edits made in the list are lost — ${LIST_SAVE_ASK}`;
}
function editableListLines(info, esc) {
  const lists = info.editableLists || [];
  if (!lists.length) return [];
  return ["#### Inline-editable lists", "| List | How its edits are saved |", "| --- | --- |",
    ...lists.map((l) => `| ${esc(l.caption)} (${code(esc(l.list))}) | ${listSaveText(l, pageSaverOf(info.buttons), esc)} |`), ""];
}

const BEHAVIOUR_TEXT = {
  [PROCESS_BEHAVIOUR.COMPLETE_SAVE]: "validates, saves the parameters, completes the step",
  [PROCESS_BEHAVIOUR.COMPLETE_NO_SAVE]: "completes the step WITHOUT saving; the tag is the result",
  [PROCESS_BEHAVIOUR.COMPLETE_RETURN]: "validates, returns the page parameters, completes the step; the record is not saved",
  [PROCESS_BEHAVIOUR.COMPLETE_RETURN_UNCHECKED]: "returns the page parameters and completes the step WITHOUT validating; the record is not saved",
  [PROCESS_BEHAVIOUR.CLOSE_OPEN]: "closes the page; the step keeps waiting",
  [PROCESS_BEHAVIOUR.UNKNOWN]: "⚠ a customer handler the profile cannot read",
};
const SOURCE_TEXT = {
  page: "page handler",
  element: "process element `Buttons`",
  "element-per-step": "⚠ process element `Buttons` — differs by step; each re-pointed step is checked against its own entry",
  "element-default": "template default — the process element `Buttons` names no such button",
  "page-default": "⚠ template default — the process element was not read",
  "custom-handler": "⚠ a customer handler among the process buttons, or one that calls the template's process API",
  "custom-handler-decided": "the user's decision on a customer handler (`processPage.handlers`)",
  code: "page code, followed from the button",
  "code-decided": "the user's decision (`processPage.handlers`)",
  "user-button": "the user's answer: no Classic button leads to this code (`processPage.completions`)",
};
const stepBehaviourText = (p, esc) => `${code(esc(p.element || "?"))} of ${code(esc(p.process || "?"))}: ${BEHAVIOUR_TEXT[p.behaviour]}`;
function behaviourText(b, esc) {
  if (behavioursOf(b).size > 1) return `differs by step — ${b.perStep.map((p) => stepBehaviourText(p, esc)).join("; ")}`;
  if (b.recordSave) return "validates, saves the record, completes the step";
  if (b.behaviour === PROCESS_BEHAVIOUR.UNKNOWN && b.source === "code") return b.truncated ? `⚠ may end the step; ${TOO_LONG}` : "⚠ ends the step in more than one way";
  return BEHAVIOUR_TEXT[b.behaviour] || b.behaviour;
}
const buttonSourceText = (s) => SOURCE_TEXT[s] || s;
export const expectedValidate = (behaviour) => behaviour === PROCESS_BEHAVIOUR.COMPLETE_SAVE || behaviour === PROCESS_BEHAVIOUR.COMPLETE_RETURN;
// The parameters a button fills before it completes: `Result` = `TransferToSale`, `LeadOwnerId` (computed).
const setsText = (sets, esc) => sets.map((x) => code(esc(x.name)) + (x.value === null ? " (computed)" : ` = ${code(esc(String(x.value)))}`)).join(", ");
// The button itself: the template's save button, or one with what its click sends.
function buttonShape(b, name) {
  if (b.freedom === FREEDOM_SAVE_BUTTON) return "the template's `SaveButton`";
  const own = b.replacesSave ? "a button of its own, " : "";
  return `${own}${name} with ${b.recordSave || b.sendsSave ? code(SAVE_RECORD_REQUEST) : "no `clicked` request"}`;
}
// What the template gives its `CloseButton` and a completing one must lose.
const templateCloseText = (b) => (isCompletingClose(b)
  ? `; ⚠ it is the template's button: remove its own ${code(CLOSE_PAGE_REQUEST)}, and replace its \`visible\`, which hides it once a field is changed` : "");
function perStepMappingText(b, name) {
  const mapping = `${buttonShape(b, name)}; selected as completing only in the steps whose \`Buttons\` complete it, each with its own \`validate\`${templateCloseText(b)}`;
  if (!closesInSomeSteps(b)) return mapping;
  const exit = exitNames(isCompletingClose(b));
  const there = b.sendsSave ? "still saves there and leaves the step waiting" : "does nothing there";
  return `${mapping}; ⚠ in the other steps a separate button closes the page: the page's exit (${exit} with ${code(CLOSE_PAGE_REQUEST)}). ${name} ${there}, so hide it in those steps by a page parameter the process sets`;
}
function fillsText(sets, esc) {
  const parameters = sets.filter((x) => !x.column), columns = sets.filter((x) => x.column);
  return [parameters.length ? `the page parameters ${setsText(parameters, esc)}` : "", columns.length ? `the record's columns ${setsText(columns, esc)}` : ""].filter(Boolean).join(" and ");
}
// What the code of an undecided customer handler reads as, for the user to confirm.
function readingText(b, esc) {
  if (!b.reading?.behaviours.length) return "";
  const read = b.reading.behaviours.map((x) => `\`${x}\``).join(" or ");
  return ` (its code reads as ${read}${b.reading.sets.length ? ", filling " + setsText(b.reading.sets, esc) : ""})`;
}
function codeMappingText(b, name, esc) {
  if (b.behaviour === PROCESS_BEHAVIOUR.CLOSE_OPEN) return routedMappingText(b, name);
  const added = b.added ? "a new button " : "";
  const place = b.menuOf ? ` (a button of its own: a step is ended by a \`crt.Button\`, never by a menu item of ${code(esc(b.menuOf))})` : "";
  const validate = `selected as completing in the process element, \`validate: ${expectedValidate(b.behaviour)}\`${templateCloseText(b)}`;
  if (b.sets.length) {
    const save = b.recordSave ? ` and sends ${code(SAVE_RECORD_REQUEST)}` : "";
    return `${added}${name}${place} with a page request of its own that sets ${fillsText(b.sets, esc)}${save}; ${validate}`;
  }
  if (b.freedom === FREEDOM_SAVE_BUTTON) return `the template's \`SaveButton\`; ${validate}`;
  if (b.recordSave) return `${added}${name}${place} with ${code(SAVE_RECORD_REQUEST)}; ${validate}`;
  return `${added}${name}${place} with no \`clicked\` request and no ${code(SAVE_RECORD_REQUEST)}; ${validate}`;
}
// The Classic handler does not run on the Freedom click, so whatever else it did has to be moved.
function otherWorkText(b, esc) {
  if (!b.other?.length) return "";
  const target = b.sets.length ? "that page request" : "the process or a page handler";
  return `; ⚠ ${code(esc(b.handler))} does not run on the Freedom click — move its other work (${codeList(b.other, esc)}) into ${target}, or say that it is not needed`;
}
function unconfirmedText(b, esc) {
  const names = (kind) => b.sets.filter((x) => x.unconfirmed === kind).map((x) => x.name);
  const parameters = names(true), columns = names("column");
  return (parameters.length ? `; ⚠ read from the step whether ${codeList(parameters, esc)} is a page parameter and record all of them in the step's \`pageParameters\`: a flag of the view needs no request` : "")
    + (columns.length ? `; ⚠ read whether ${codeList(columns, esc)} is a column of the page's object, which the save then stores, and record the object's columns in \`entityColumns\`: a flag of the view needs no request` : "");
}
const READ_FROM_CODE = new Set(["code", "code-decided", "user-button"]);
function freedomMappingText(b, esc) {
  const name = code(esc(b.freedom));
  if (b.behaviour === PROCESS_BEHAVIOUR.UNKNOWN)
    return `decide from ${code(esc(b.handler))}'s body whether it completes the step (with or without saving) or only closes the page, and record it in \`processPage.handlers\`${readingText(b, esc)}`;
  if (READ_FROM_CODE.has(b.source)) return codeMappingText(b, name, esc) + unconfirmedText(b, esc) + otherWorkText(b, esc);
  if (b.source === "element-per-step") return perStepMappingText(b, name);
  if (b.source === "custom-handler-decided") return `${routedMappingText(b, name)}; ⚠ ${code(esc(b.handler))} does not run on the Freedom click — move any other work it does (a process parameter, a message) into the process or a page handler`;
  return routedMappingText(b, name);
}
function routedMappingText(b, name) {
  if (b.behaviour === PROCESS_BEHAVIOUR.CLOSE_OPEN)
    return `${name} with ${code(CLOSE_PAGE_REQUEST)}; NOT selected as completing in the process element`;
  const validate = expectedValidate(b.behaviour) ? "true" : "false";
  return `${buttonShape(b, name)}; selected as completing in the process element, \`validate: ${validate}\`${templateCloseText(b)}`;
}
// A step's re-point verdict for the plan: what the build does with it.
function stepCall(s, esc) {
  const { manual } = s.move;
  if (manual.length === 1 && manual[0].unread) return "⚠ manual — the process branches on this step's result; the result gives the steps to map each Classic tag to its Freedom button";
  if (manual.length) return `⚠ manual — ${manual.map((m) => esc(m.why)).join("; ")}; the result gives the steps`;
  if (s.consent === "declined") return "not re-pointed (declined) — the result gives the manual steps";
  if (s.timerStart && s.timerConsent !== "approved")
    return s.timerConsent === "declined" ? "not re-pointed: the process starts on a timer and the user declined — the result gives the manual steps"
      : "⚠ the process starts on a timer: once active, the new version runs on its own — ask the user about it separately (`timerConsent`)";
  if (s.consent === "approved") return "re-point in a NEW process version, then activate it (rollback: activate the previous version)";
  return "⚠ awaiting the user's consent";
}
function buttonRow(b, esc) {
  const tag = b.tag ? code(esc(b.tag)) : "—";
  return `| ${esc(b.caption || b.classic)} (${code(esc(b.classic))}) | ${tag} | ${behaviourText(b, esc)} | ${buttonSourceText(b.source)} | ${freedomMappingText(b, esc)} |`;
}
function stepsPlanLines(info, esc) {
  if (!info.stepsResolved) return ["- ⚠ not recorded — search for the processes and steps that open this page, or ask the user when clio has no such command (see the ⛔ banner)", ""];
  if (!info.steps.length) {
    const evidence = info.evidence ? " (" + esc(info.evidence) + ")" : "";
    return [`- none found${evidence} — the result gives the manual re-pointing steps`, ""];
  }
  return ["One consent covers the listed steps; the user may untick any of them.",
    "The question names the site and every process, and says that each new version becomes the active one at once, that activating it saves every version of that process again, and that running instances stay on the version they started in.",
    "", "| Process | Step | Re-point |", "| --- | --- | --- |",
    ...info.steps.map((s) => `| ${code(esc(s.process || "?"))} | ${esc(s.caption || s.element || "?")} (${code(esc(s.element || "?"))}) | ${stepCall(s, esc)} |`), "",
    ...info.steps.flatMap((s) => stepMoveLines(s, info, esc))];
}
// What moving one step changes beside its page: the version's package, the old → new buttons, the ways out and the record.
function stepMoveLines(s, info, esc) {
  const { pairs, branches, manual } = s.move;
  const target = (b) => (b.via ? `${code(esc(b.target))} (through ${code(esc(b.via))})` : code(esc(b.target || "?")));
  const facts = [
    ...(s.saveTo ? [`save the new version to ${code(esc(s.saveTo))}: ${s.package ? code(esc(s.package)) : "the source package"} is locked, and the new package must depend on it`] : []),
    ...pairs.map((p) => `old button ${code(esc(p.result))} → ${code(esc(p.freedom))}`),
    ...(manual.length ? [] : branches.map((b) => `the way to ${target(b)} is taken on ${codeList(b.results, esc)}`)),
    ...(info.object && s.record === "passed" ? [`the record comes from ${s.recordFrom ? "the process parameter " + code(esc(s.recordFrom)) : "the step's connected record"}: map it into the data source's parameter`] : []),
  ];
  return facts.length ? [`- ${code(esc(s.process || "?"))} / ${code(esc(s.element || "?"))}:`, ...facts.map((f) => `  - ${f}`), ""] : [];
}

// The Classic page parameter the step passes the record's id in: the data source's parameter replaces it.
const carrierNote = (info, esc) => (info.records[0]?.parameter ? ` (in Classic the page parameter ${code(esc(info.records[0].parameter))}, which the Freedom page does not need)` : "");
function loadedRecordsNote(info, esc) {
  if (!info.records.length || (info.records.length === 1 && !info.recordFields.length)) return "";
  if (info.records.length === 1)
    return ` ⚠ In Classic ${codeList(info.recordFields, esc)} showed columns of the record ${code(esc(info.records[0].name))} of ${code(esc(info.records[0].entity))}, which this page does not load: pass each value in a page parameter, or leave the field out.`;
  const names = info.records.map((r) => `${code(esc(r.name))} of ${code(esc(r.entity))}`).join(", ");
  return ` ⚠ The page loads ${info.records.length} records (${names}): build a data source for each, and bind a field named ${code("<record>.<column>")} to that column of its data source.`;
}
// What the page is, for the section's opening line.
function processPageIntro(info, esc) {
  const page = code(esc(info.pageName || "?"));
  const params = info.parameters.length ? " (" + codeList(info.parameters, esc) + ")" : "";
  const opens = "a business process opens it as a step and waits.";
  if (info.kind === PROCESS_KIND.TEMPLATE && !info.object)
    return `${page} extends ${code(esc(info.template))}: ${opens} It has no object, no list page and no add mini page; its fields bind to page parameters, kept under their Classic names because the process maps them${params}.${loadedRecordsNote(info, esc)}`;
  if (info.kind === PROCESS_KIND.OPENED)
    return `${page} is a record page a process step opens: ${opens} The rest of this plan migrates the record page; this section adds what the step needs.`;
  const keeps = `It has no list page and no add mini page; page parameters keep their Classic names because the process maps them${params}.`;
  const how = info.kind === PROCESS_KIND.TEMPLATE ? `extends ${code(esc(info.template))}` : `ends its step from its own code (${code(PROCESS_MIXIN)})`;
  if (!info.object) return `${page} ${how}: ${opens} It has no object. ${keeps}`;
  return `${page} ${how}: ${opens} It shows a record of ${code(esc(info.object))}, so the object and its data source stay, and the step passes the record into the data source's parameter${carrierNote(info, esc)}. ${keeps}`;
}
// The runtime shows a button named `SaveButton` on every page a step opens. Where no planned button is that button, it
// would save a record Classic did not save, and the step would keep waiting. The same holds where a button of the page's
// own replaces it.
const dropsSaveButton = (info) => (info.kind === PROCESS_KIND.MIXIN && !info.buttons.some((b) => b.freedom === FREEDOM_SAVE_BUTTON))
  || info.buttons.some((b) => b.replacesSave);

// The plan's `### Process page` section: the buttons, their Classic behaviour and Freedom mapping, the rule that
// keeps a way out, and the process steps the page must be re-pointed in.
export function processPagePlanLines(info, esc) {
  if (!info) return [];
  const L = ["### Process page", processPageIntro(info, esc), "",
    "#### Process buttons",
    "| Classic button | Tag | Classic behaviour | Read from | Freedom |",
    "| --- | --- | --- | --- | --- |",
    ...info.buttons.map((b) => buttonRow(b, esc)),
  ];
  if (!info.buttons.length) L.push("| — | — | ⚠ the page has no process button left | — | add a completing button: a step nothing completes waits forever |");
  L.push("", `The built page keeps at least one completing button and one exit that leaves the step open (the template's ${exitNames(info.buttons.some(isCompletingClose))} with ${code(CLOSE_PAGE_REQUEST)}), even where the Classic page removed its own Close.`, "");
  if (dropsSaveButton(info)) L.push("Remove the Freedom template's `SaveButton`: the runtime shows it on every page a process step opens, and here it would save the record without ending the step.", "");
  L.push(...editableListLines(info, esc), "#### Process steps to re-point", ...stepsPlanLines(info, esc));
  return L;
}

// ---- the plan-vs-built rows -----------------------------------------------------------------------------------
// `--built.processSteps` is what `describe-business-process` returned for each re-pointed step, one entry per step:
//   { process, element, page, active, buttons: [{ name, validate }],   (`buttons` = the element's completing buttons)
//     branches: [{ target, results, via? }],   (every way out that depends on the pressed button, as the version has it)
//     recordMapped: bool }                     (whether the data source's parameter is mapped)
// `--built.processStandCheck` records the stand check: { pressed: [{ button, outcome: "completed" | "open" }],
//   listEdit: { persisted } } (`listEdit`: one row of an inline-editable list edited on a test record).

// A process that starts on a timer runs by itself once the new version is active, so it needs an answer of its own.
const stepConsent = (s) => (s.timerStart && s.consent === "approved" ? s.timerConsent || "pending" : s.consent);
export function processPageRows(info, esc) {
  if (!info) return [];
  const lists = info.editableLists || [];
  const buttonRows = info.buttons.map((b) => ({ deliverableId: `process-button:${b.classic}`,
    label: `[process button] ${esc(b.caption || b.classic)} — ${behaviourText(b, esc)} → ${code(esc(b.freedom))}`,
    vk: { type: "processbutton", freedom: b.freedom, behaviour: b.behaviour, perStep: b.perStep || [], ...(b.sets?.length ? { sets: b.sets } : {}),
      ...(b.recordSave ? { recordSave: true } : {}), ...(b.sendsSave ? { sendsSave: true } : {}) } }));
  const stepRows = info.steps.map((s) => ({ deliverableId: `process-step:${s.process}:${s.element}`,
    label: `[process step] ${code(esc(s.process || "?"))} / ${code(esc(s.element || "?"))} — re-point the Pre-configured page element to the Freedom page`,
    vk: { type: "processstep", process: s.process, element: s.element, consent: stepConsent(s), manual: s.move.manual.map((m) => m.why), branches: s.move.branches,
      record: !!info.object && s.record === "passed" } }));
  if (info.stepsResolved && !info.steps.length) stepRows.push({ deliverableId: "process-step:none",
    label: "[process step] none named — hand over the manual re-pointing steps", vk: { type: "processstep", consent: "none" } });
  return [...buttonRows,
    { deliverableId: "process-exit", label: "The page keeps a completing button and an exit that leaves the process step open",
      vk: { type: "processexit", completing: info.completing, undecided: info.undecided, ...(dropsSaveButton(info) ? { noSaveButton: true } : {}), ...(info.buttons.some(isCompletingClose) ? { closeCompletes: true } : {}) } },
    { deliverableId: "process-list-edits", label: "Edits made in a list on the page are saved: by the list's row Save panel, by a save the user can reach, or the list is read-only",
      vk: { type: "processlistedits", lists, pageSaves: savesThePage(info.buttons) } },
    ...stepRows,
    { deliverableId: "process-stand-check", label: "Stand check: open the page from its process step and press each button",
      vk: { type: "processstand", buttons: info.buttons.map((b) => ({ freedom: b.freedom, behaviour: b.behaviour, perStep: b.perStep || [] })),
        listEdit: lists.some((l) => l.decision !== LIST_SAVE.READ_ONLY) } }];
}

export const MISSING = "❌ MISSING", VERIFY = "⚠ verify", DONE = "✅ Done";
const builtSteps = (ctx) => (Array.isArray(ctx.root?.processSteps) ? ctx.root.processSteps.filter((s) => s && typeof s === "object") : []);
const selectedIn = (step, name) => (Array.isArray(step.buttons) ? step.buttons : []).find((b) => b && b.name === name) || null;
const buttonOps = (ctx) => (ctx.ops || []).filter((o) => o && typeof o.name === "string");
// The runtime ends a step only from an element of this type, looked up by its name. An op read without its type is
// taken for a button: nothing says it is not one.
const BUTTON_TYPE = "crt.Button";
const isButtonOp = (o) => !o.type || o.type === BUTTON_TYPE;
const builtButton = (ctx, name) => {
  const named = buttonOps(ctx).filter((o) => o.name === name);
  return named.find(isButtonOp) || named[0] || null;
};
// The walked op list carries each node's request flat, and the names of a list of them (designspec `pushWalkNode`). The
// runtime sends every request of a list before it completes the step.
const requestsOf = (o) => o.requests || (typeof o.request === "string" ? [o.request] : []);
// The behaviour a re-pointed step holds the button to: its own `Buttons` entry when one was recorded, else the page's.
export const stepBehaviour = (vk, s) => (vk.perStep || []).find((p) => p.process === s.process && p.element === s.element)?.behaviour || vk.behaviour;
// `absentEntry` is designspec's answer for a page nobody fetched, so these rows block like every other one; `esc`
// neutralises the stand-derived names the notes quote.
function pageUnreadable(ctx, what, { absentEntry }) {
  if (ctx.entryAbsent) return absentEntry(ctx, what);
  if (ctx.page === false) return [MISSING, "the page is reported as NOT BUILT", "missing"];
  return null;
}
// The page side of one button: a button that only closes the page needs `crt.ClosePageRequest`; one that completes a step
// may declare no request or a request the process designer accepts, except that one.
function buttonRequestVerdict(vk, requests, name, esc) {
  const closes = onlyClosesPage(vk);
  const declared = declaredText(requests, esc);
  if (closes && !requests.includes(CLOSE_PAGE_REQUEST)) return [VERIFY, `${name} must close the page with ${code(CLOSE_PAGE_REQUEST)} (it declares ${declared})`, "unverified"];
  if (closes) return null;
  return completingRequestVerdict(vk, requests, name, esc);
}
const declaredText = (requests, esc) => (requests.length ? codeList(requests, esc) : "no request");
const completingRequestVerdict = (vk, requests, name, esc) => (vk.sets?.length ? ownRequestVerdict : saveRequestVerdict)(vk, requests, name, esc)
  || closeRequestVerdict(vk, requests, name, esc);
// A button that sets nothing: it sends the save Classic made and no other request the process designer refuses.
function saveRequestVerdict(vk, requests, name, esc) {
  const declared = declaredText(requests, esc);
  if ((vk.recordSave || vk.sendsSave) && !requests.includes(SAVE_RECORD_REQUEST))
    return [MISSING, `${name} declares ${declared}; Classic saved ${vk.recordSave ? "the record " : ""}before it completed the step — send ${code(SAVE_RECORD_REQUEST)}`, "missing"];
  if (RETURNS_ONLY.has(vk.behaviour) && requests.includes(SAVE_RECORD_REQUEST))
    return [MISSING, `${name} declares ${declared}, which writes the record; Classic returned the page parameters and never saved it`, "missing"];
  // A request the process designer does not accept leaves the step with no completing candidate for this button.
  if (requests.length && !requests.includes(CLOSE_PAGE_REQUEST) && !requests.some((r) => COMPLETING_REQUESTS.includes(r)))
    return [MISSING, `${name} declares ${declared}, which the process designer does not accept on a completing button — declare no request`, "missing"];
  return null;
}
function closeRequestVerdict(vk, requests, name, esc) {
  if (!requests.includes(CLOSE_PAGE_REQUEST)) return null;
  const other = closesInSomeSteps(vk) ? "; in the steps where Classic only closed the page, the page's exit button closes it" : "";
  let instead = "declare no request";
  if (vk.sets?.length) instead = "send a request of its own that sets the values";
  if (requests.length > 1) instead = `remove ${code(CLOSE_PAGE_REQUEST)}`;
  return [MISSING, `${name} completes the step but declares ${declaredText(requests, esc)}: once the user has changed a field, it asks about unsaved changes instead of completing the step at once — ${instead}${other}`, "missing"];
}
const RETURNS_ONLY = new Set([PROCESS_BEHAVIOUR.COMPLETE_RETURN, PROCESS_BEHAVIOUR.COMPLETE_RETURN_UNCHECKED]);
// A button that fills page parameters needs a request of the page's own for it: the runtime appends the completion after
// whatever the button declares, so the parameters are set when they go back to the process.
function ownRequestVerdict(vk, requests, name, esc) {
  if (requests.some((r) => !COMPLETING_REQUESTS.includes(r))) return null;
  const declared = declaredText(requests, esc);
  if (vk.sets.every((x) => x.unconfirmed))
    return [VERIFY, `${name} declares ${declared}; Classic sets ${setsText(vk.sets, esc)} before it completes the step — read whether that is a page parameter or a column of the page's object, record the step's \`pageParameters\` and the object's \`entityColumns\`, and re-run \`--plan\``, "unverified"];
  const lost = vk.sets.every((x) => x.column) ? "the record would be saved without them" : "the process would read an empty value";
  return [MISSING, `${name} declares ${declared}; Classic fills ${setsText(vk.sets, esc)} before it completes the step, so ${lost} — give the button a page request that sets them`, "missing"];
}
// One re-pointed step's selection of the button, against the behaviour that step holds it to.
function stepSelectionProblem(vk, s, esc) {
  const sel = selectedIn(s, vk.freedom);
  const behaviour = stepBehaviour(vk, s);
  const where = `${code(esc(s.process))} / ${code(esc(s.element))}`;
  if (behaviour === PROCESS_BEHAVIOUR.CLOSE_OPEN) return sel ? `${where} selects it as completing — the step would end where Classic kept it open` : null;
  if (!sel) return `${where} does not select it as completing — the step never ends from this button`;
  const want = expectedValidate(behaviour);
  if (sel.validate === want) return null;
  const classic = want ? "validated" : "did not validate";
  return `${where} selects it with \`validate: ${sel.validate}\`, Classic ${classic}`;
}

// One process button: on the page with the right request, and selected in every re-pointed step as that step's
// Classic element said.
function resolveProcessButtonVk(vk, ctx, helpers) {
  const { esc } = helpers;
  const name = code(esc(vk.freedom));
  if (vk.behaviour === PROCESS_BEHAVIOUR.UNKNOWN)
    return [VERIFY, `${name} runs a customer handler the profile cannot read — decide what it does to the process step, record it in \`processPage.handlers\` and re-run \`--plan\``, "unverified"];
  const unreadable = pageUnreadable(ctx, name, helpers);
  if (unreadable) return unreadable;
  const op = builtButton(ctx, vk.freedom);
  if (!op) return [MISSING, `button ${name} is not on the built page`, "missing"];
  if (!isButtonOp(op)) return [MISSING, `${name} is a ${code(esc(op.type))}: the runtime ends the step only from a ${code(BUTTON_TYPE)}`, "missing"];
  const requests = requestsOf(op);
  const pageVerdict = buttonRequestVerdict(vk, requests, name, esc);
  if (pageVerdict) return pageVerdict;
  if (isCompletingClose(vk) && op.visibleWhen?.includes(UNSAVED_DATA_ATTRIBUTE))
    return [MISSING, `${name} completes the step but keeps the template's \`visible\`: it is hidden once the user has changed a field — replace it`, "missing"];
  const steps = builtSteps(ctx);
  const wrong = steps.map((s) => stepSelectionProblem(vk, s, esc)).filter(Boolean);
  if (wrong.length) return [MISSING, wrong.join("; "), "missing"];
  // Every step selects it as it should, and yet the user can press it where Classic only closed the page.
  const closing = closesInSomeSteps(vk) ? steps.filter((s) => stepBehaviour(vk, s) === PROCESS_BEHAVIOUR.CLOSE_OPEN) : [];
  if (!op.visibleWhen && closing.length)
    return [VERIFY, `${name} is shown in every step, and in ${codeList(closing.map((s) => s.element), esc)} it ${vk.sendsSave ? "saves and leaves the step waiting" : "does nothing"} — bind its \`visible\` to a page parameter the process sets`, "unverified"];
  const stepNote = steps.length ? `, selected as each step's element says in ${steps.length} re-pointed step(s)` : "";
  const declared = ` with ${declaredText(requests, esc)}`;
  return [DONE, `${name} on the page${declared}${stepNote}`, "ok"];
}
// The way out: a completing button, and a button that closes the page without any re-pointed step selecting it.
function resolveProcessExitVk(vk, ctx, helpers) {
  if (!vk.completing && vk.undecided)
    return [VERIFY, "no routed button completes the step; a customer handler may — decide what it does (`processPage.handlers`) and re-run `--plan`", "unverified"];
  if (!vk.completing) return [MISSING, "no Classic button completes the step — add a completing button, or the step waits forever", "missing"];
  const unreadable = pageUnreadable(ctx, "the exit button", helpers);
  if (unreadable) return unreadable;
  const steps = builtSteps(ctx);
  const exits = buttonOps(ctx).filter((o) => requestsOf(o).includes(CLOSE_PAGE_REQUEST) && o.visible !== false
    && !steps.some((s) => selectedIn(s, o.name)));
  if (!exits.length) return [MISSING, `no visible button closes the page with ${code(CLOSE_PAGE_REQUEST)} while leaving the step open — keep the template's ${vk.closeCompletes ? "BackButton" : "BackButton or CloseButton"}`, "missing"];
  if (vk.noSaveButton && buttonOps(ctx).some((o) => o.name === FREEDOM_SAVE_BUTTON && o.type === BUTTON_TYPE))
    return [MISSING, "the page keeps the template's `SaveButton`: the runtime shows it on every page a process step opens, and here it saves the record without ending the step — remove it", "missing"];
  return [DONE, `exit: ${codeList(exits.map((o) => o.name), helpers.esc)}`, "ok"];
}
// One process step: re-pointed to the Freedom page in an active version, or left to the user with manual steps.
// The buttons the re-pointed step selects, against the built page: the step ends only from a selected `crt.Button`.
function stepButtonsVerdict(step, ctx, helpers) {
  const { esc } = helpers;
  if (!Array.isArray(step.buttons)) return [VERIFY, "the step's completing buttons were not read — pass its `buttons` from `describe-business-process`", "unverified"];
  const names = step.buttons.map((b) => b?.name).filter(isStr);
  if (!names.length) return [MISSING, "the step selects no completing button, so it never ends", "missing"];
  const unreadable = pageUnreadable(ctx, "the step's buttons", helpers);
  if (unreadable) return unreadable;
  const absent = names.filter((n) => !builtButton(ctx, n));
  if (absent.length) return [MISSING, `the step selects ${codeList(absent, esc)}, which the built page does not have`, "missing"];
  const other = names.filter((n) => !isButtonOp(builtButton(ctx, n)));
  if (other.length) return [MISSING, `the step selects ${codeList(other, esc)}, which is not a ${code(BUTTON_TYPE)} on the built page — the runtime does not end the step from it`, "missing"];
  return null;
}
// The step's ways out in the active version, against the plan. The exit code of the activation proves nothing here: only
// what the process has now does.
function stepBranchesVerdict(vk, step, esc) {
  const verdict = branchesVerdict(vk.branches || [], step.branches);
  if (!verdict) return null;
  if (verdict.unread) return [VERIFY, "the ways out of the step were not read — pass its `branches` from `describe-business-process`", "unverified"];
  const ways = (list) => list.map((b) => `${code(esc(b.target || "?"))} on ${codeList(b.results, esc)}`).join("; ");
  const what = [...(verdict.wrong.length ? [`it must go to ${ways(verdict.wrong)}`] : []), ...(verdict.extra.length ? [`it has a way the plan does not name, to ${ways(verdict.extra)}`] : [])].join("; ");
  return [MISSING, `the process does not go the planned way: ${what} — activate the previous version, then repair the new one`, "missing"];
}
function stepRecordVerdict(vk, step) {
  if (!vk.record || step.recordMapped === true) return null;
  if (step.recordMapped === false) return [MISSING, "the step passes no record to the page: map it into the data source's parameter, or the page opens empty", "missing"];
  return [VERIFY, "whether the step passes the record to the page was not read — record `recordMapped`", "unverified"];
}
function resolveProcessStepVk(vk, ctx, helpers) {
  const { esc } = helpers;
  if (vk.consent === "none") return [VERIFY, "no process step names this page — the page cannot complete a step until the user re-points one; record a decision (`--decide D<N>`) once the manual steps are handed over", "unverified"];
  const step = builtSteps(ctx).find((s) => s.process === vk.process && s.element === vk.element);
  if (vk.consent !== "approved" && step?.page)
    return [MISSING, `re-pointed to ${code(esc(step.page))} without the user's consent — activate the previous version`, "missing"];
  if (vk.manual?.length) return [VERIFY, `manual — ${vk.manual.map((m) => esc(m)).join("; ")}: move the step by hand as the result says, then record a decision (\`--decide D<N>\`)`, "unverified"];
  if (vk.consent !== "approved") return [VERIFY, `not re-pointed (${vk.consent === "declined" ? "declined" : "no consent"}) — the page cannot complete the step until the user re-points it; record a decision (\`--decide D<N>\`) once the manual steps are handed over`, "unverified"];
  if (!step) return [VERIFY, "pass `describe-business-process` of the re-pointed step as `--built.processSteps` to check it; if the re-point was refused, hand over the manual steps and record a decision (`--decide D<N>`)", "unverified"];
  if (typeof step.page !== "string" || !step.page) return [MISSING, "the step names no Freedom page", "missing"];
  if (step.active === false) return [VERIFY, `re-pointed to ${code(esc(step.page))} in a version that is not active, so the old one still runs — activate it`, "unverified"];
  return stepButtonsVerdict(step, ctx, helpers) || stepBranchesVerdict(vk, step, esc) || stepRecordVerdict(vk, step) || [DONE, `re-pointed to ${code(esc(step.page))} in the active version`, "ok"];
}
const outcomeFor = (behaviour) => (behaviour === PROCESS_BEHAVIOUR.CLOSE_OPEN ? "open" : "completed");
const differsByStep = (b) => behavioursOf(b).size > 1;
// One button's presses against the outcome Classic had. A button whose behaviour differs by step is judged per press,
// against the step that press ran in, so each press names its `process` and `element`.
function pressProblems(b, presses, esc) {
  const name = code(esc(b.freedom));
  if (!presses.length) return { open: `${name} not pressed` };
  if (b.behaviour === PROCESS_BEHAVIOUR.UNKNOWN) return { open: `${name}'s behaviour is not decided yet` };
  if (!differsByStep(b)) {
    const want = outcomeFor(b.behaviour);
    return presses.every((p) => p.outcome === want) ? {} : { wrong: `${name} should leave the step ${want}` };
  }
  const unplaced = presses.filter((p) => !p.process || !p.element);
  if (unplaced.length) return { open: `${name} behaves differently by step — record the \`process\` and \`element\` of each press` };
  const wrong = presses.filter((p) => p.outcome !== outcomeFor(stepBehaviour(b, p)));
  if (!wrong.length) return {};
  return { wrong: wrong.map((p) => `${name} in ${code(esc(p.process))} / ${code(esc(p.element))} should leave the step ${outcomeFor(stepBehaviour(b, p))}`).join("; ") };
}
// The list half of the stand check: one row of an inline-editable list edited on a test record, its value still there
// once the page is closed and the record read again.
function listEditProblems(listEdit) {
  if (listEdit.persisted === true) return {};
  if (listEdit.persisted === false) return { wrong: "the row edited in the list lost its value once the page was closed — its edits are not saved" };
  return { open: "edit one row of the inline-editable list on a test record (with the user's consent), close the page the way the step is ended, read the record again and record `listEdit: { persisted }`" };
}
// The stand check: every button pressed from the process step, with the outcome Classic had, and an edited list row
// that keeps its value.
function resolveProcessStandVk(vk, ctx, { esc }) {
  const recorded = Array.isArray(ctx.root?.processStandCheck?.pressed) ? ctx.root.processStandCheck.pressed : [];
  const pressed = recorded.filter((p) => p && typeof p === "object");
  const results = vk.buttons.map((b) => pressProblems(b, pressed.filter((p) => p.button === b.freedom), esc));
  if (vk.listEdit) results.push(listEditProblems(plainObject(ctx.root?.processStandCheck?.listEdit)));
  const wrong = results.map((r) => r.wrong).filter(Boolean);
  if (wrong.length) return [MISSING, wrong.join("; "), "missing"];
  const open = results.map((r) => r.open).filter(Boolean);
  if (open.length) return [VERIFY, `built, not exercised — open the page from its process step and press each button; record each outcome in \`--built.processStandCheck\` (${open.join("; ")})`, "unverified"];
  const listNote = vk.listEdit ? "; an edited list row kept its value" : "";
  return [DONE, `${vk.buttons.length} button(s) pressed from the process step, each with its Classic outcome${listNote}`, "ok"];
}
// Edits made in a list on the page: every list the built page edits in place has its own row Save panel or a save the
// user can reach, and the user's decision on each list the plan named holds. Checked on every process page, so a list
// the build made editable is caught even when the Classic list was not.
const savesFrom = (o) => o.visible !== false && (o.name === FREEDOM_SAVE_BUTTON || requestsOf(o).includes(SAVE_RECORD_REQUEST));
const gridNames = (grids) => grids.map((g) => g.name);
function listDecisionProblem(vk, grids, esc) {
  const decisions = new Set((vk.lists || []).map((l) => l.decision));
  if (decisions.has(LIST_SAVE.ROW_SAVE) && !grids.some((g) => g.rowSave))
    return "the user decided a row Save panel, but no list on the page declares `features.editable.floatingEditPanel: true`";
  if (decisions.has(LIST_SAVE.READ_ONLY) && !decisions.has(LIST_SAVE.ROW_SAVE) && grids.length)
    return `${codeList(gridNames(grids), esc)} is still edited in place; the user decided a read-only list`;
  return null;
}
function resolveProcessListEditsVk(vk, ctx, helpers) {
  const { esc } = helpers;
  const lists = vk.lists || [];
  const undecided = undecidedLists(lists, vk.pageSaves);
  if (undecided.length)
    return [VERIFY, `no process button saves the page in every step, so edits made in ${codeList(undecided.map((l) => l.caption), esc)} are lost — ${LIST_SAVE_ASK}, then re-run \`--plan\``, "unverified"];
  const unreadable = pageUnreadable(ctx, "the page's lists", helpers);
  if (unreadable) return unreadable;
  const ops = buttonOps(ctx);
  const grids = ops.filter((o) => o.editable === true);
  const lost = ops.some(savesFrom) ? [] : grids.filter((g) => !g.rowSave);
  if (lost.length)
    return [MISSING, `${codeList(gridNames(lost), esc)} is edited in place with no row Save panel (\`floatingEditPanel: true\`) and the page has no visible save — the edits are lost when the page closes`, "missing"];
  const decision = listDecisionProblem(vk, grids, esc);
  if (decision) return [VERIFY, decision, "unverified"];
  if (!grids.length) return [DONE, "no list on the page is edited in place", "ok"];
  return [DONE, grids.map((g) => `${code(esc(g.name))}: ${g.rowSave ? "row Save panel" : "saved by the page's save"}`).join("; "), "ok"];
}
// `[type, (vk, ctx, { absentEntry, esc }) => verdict]` — designspec registers them and hands in its own helpers.
export const PROCESS_VK_RESOLVERS = Object.freeze([["processbutton", resolveProcessButtonVk], ["processexit", resolveProcessExitVk],
  ["processstep", resolveProcessStepVk], ["processstand", resolveProcessStandVk], ["processlistedits", resolveProcessListEditsVk]]);
