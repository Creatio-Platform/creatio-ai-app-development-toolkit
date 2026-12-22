// The Classic PRE-CONFIGURED PROCESS PAGE profile.
//
// A business process opens such a page as one of its steps and waits for the user. The page has no object of its own
// (`entitySchemaName: ""`): its fields bind to PAGE PARAMETERS the process element fills and reads back, and its
// buttons end the step or leave it open. The Classic template chain (`BasePageProcessTemplate` and the three templates
// built on it) decides what a button does:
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

import { parseDefineModule, resourceKey } from "./engine.mjs";

export const PROCESS_TEMPLATES = Object.freeze(["BasePageProcessTemplate", "BasePageSimpleProcessTemplate",
  "BasePageLeftContainerProcessTemplate", "BasePageRightContainerProcessTemplate"]);

// What a Classic process button does to the step. UNKNOWN: a button the template does not route (a customer handler
// that may end the step) — the plan asks for a decision instead of guessing.
export const PROCESS_BEHAVIOUR = Object.freeze({
  COMPLETE_SAVE: "complete-save",       // validate, save the parameters, complete the step
  COMPLETE_NO_SAVE: "complete-no-save", // complete the step without saving; the tag is the result
  CLOSE_OPEN: "close-open",             // close the page; the step keeps waiting
  UNKNOWN: "unknown",
});
const PROCESS_HANDLERS = new Set(["onSaveButtonClick", "onCancelProcessElementClick", "onProcessActionButtonClick"]);
// The template's process API: a customer click handler that calls one of these may end the step.
const PROCESS_API = ["cancelProcessElement", "completeExecution", "acceptProcessElement", "completeProcessElementWithVerification",
  "onProcessActionButtonClick", "onCancelProcessElementClick", "onSaveButtonClick"];
const PROCESS_BUTTONS_CONTAINER = "ProcessActionButtons";
// The requests the process designer accepts on a completing button, besides declaring none.
export const CLOSE_PAGE_REQUEST = "crt.ClosePageRequest";
const SAVE_RECORD_REQUEST = "crt.SaveRecordRequest";
const COMPLETING_REQUESTS = Object.freeze([SAVE_RECORD_REQUEST, CLOSE_PAGE_REQUEST, "crt.CancelRecordChangesRequest"]);
// The Freedom form templates' own save button: the runtime shows it on every page opened from a process step.
const FREEDOM_SAVE_BUTTON = "SaveButton";
// The Classic template's own save and close buttons: template-owned with the `SaveData` / `ClosePage` tag; their
// element ids are the fallback. They map onto the Freedom template's own buttons.
const CLASSIC_TEMPLATE_SAVE_BUTTON = "Button-be6148b819154a0791eaee8f1635d859";
const CLASSIC_TEMPLATE_CLOSE_BUTTON = "Button-3a8ac667899d4aa68021a07eb1c7c49c";
const FREEDOM_CLOSE_BUTTON = "CloseButton";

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
export function recordProcessTemplate(manifest, template) {
  if (manifest && typeof manifest === "object") TEMPLATE_BY_MANIFEST.set(manifest, template);
}
export function processTemplateOfManifest(manifest) {
  if (!manifest || typeof manifest !== "object") return null;
  if (TEMPLATE_BY_MANIFEST.has(manifest)) return TEMPLATE_BY_MANIFEST.get(manifest);
  const seed = (Array.isArray(manifest.seed) ? manifest.seed : []).filter(Boolean);
  return processTemplateOf(seed.map((e) => (typeof e.body === "string" ? parseDefineModule(e.body).name : null)));
}

// `manifest.processPage` — what the discovery step recorded about the process steps that open this page:
//   { stepsResolved: true, evidence, steps: [{ process, element, caption?, buttons?: [{ tag, performClosePage,
//     performSaveData }], resultBranches: bool, consent: "approved" | "declined" | "pending", activeVersion?,
//     parameters?: [{ page, process }] }] }
// `activeVersion` and `parameters` (each page parameter and the process parameter the element maps into it, read with
// `describe-business-process`) feed the re-point recipe the result gives for a step the run does not re-point.
// `stepsResolved: true` with `steps: []` is a valid answer ("the user named no process"); never asked is not.
// `handlers: { <Classic button name>: "complete-save" | "complete-no-save" | "close-open" }` records what the user
// decided a customer handler does to the step (the plan's ⚠ row); the button is then mapped and checked like a
// routed one.
const DECIDABLE = new Set([PROCESS_BEHAVIOUR.COMPLETE_SAVE, PROCESS_BEHAVIOUR.COMPLETE_NO_SAVE, PROCESS_BEHAVIOUR.CLOSE_OPEN]);
// One decision map of `manifest.processPage`, keeping only the answers in `allowed`.
function decisionsOf(manifest, key, allowed) {
  const recorded = plainObject(plainObject(manifest?.processPage)[key]);
  return Object.fromEntries(Object.entries(recorded).filter(([, v]) => allowed.has(v)));
}
const handlerDecisionsOf = (manifest) => decisionsOf(manifest, "handlers", DECIDABLE);
function processStepsOf(manifest) {
  const pp = plainObject(manifest?.processPage);
  const steps = (Array.isArray(pp.steps) ? pp.steps : []).filter((s) => s && typeof s === "object").map((s) => ({
    process: isStr(s.process) ? s.process : null,
    element: isStr(s.element) ? s.element : null,
    caption: isStr(s.caption) ? s.caption : null,
    buttons: Array.isArray(s.buttons) ? s.buttons.filter((b) => isStr(b?.tag)) : null,
    resultBranches: s.resultBranches === true,
    consent: ["approved", "declined"].includes(s.consent) ? s.consent : "pending",
    activeVersion: isStr(s.activeVersion) || Number.isFinite(s.activeVersion) ? String(s.activeVersion) : null,
    parameters: Array.isArray(s.parameters) ? s.parameters.filter((m) => isStr(m?.page) && isStr(m?.process))
      .map((m) => ({ page: m.page, process: m.process })) : [],
  }));
  return { resolved: pp.stepsResolved === true, evidence: isStr(pp.evidence) ? pp.evidence : null, steps };
}
function stepsIssuesOf({ resolved, steps }) {
  if (!resolved)
    return ["processPage.stepsResolved not recorded — ask the user which business processes and which of their steps open this page, record them in manifest.processPage.steps (an empty list when they name none) with stepsResolved: true"];
  return steps.filter((s) => !s.process || !s.element)
    .map((s) => `processPage.steps entry ${JSON.stringify(s.caption || s.process || s.element || "?")} names no ${s.process ? "element" : "process"} — record both the process code and the Pre-configured page element name`);
}
export const processStepsIssues = (manifest) => stepsIssuesOf(processStepsOf(manifest));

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
  if (!declared.length) return { behaviour: actionBehaviour(null, tag), source: "page-default", perStep: [] };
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
// process buttons, or its handler calls the template's process API.
function mayEndStep(item, methodCalls) {
  if (item.parent === PROCESS_BUTTONS_CONTAINER) return true;
  const calls = methodCalls.get(item.handlers?.click) || [];
  return calls.some((c) => PROCESS_API.some((api) => c === api || c.endsWith("." + api)));
}

// The page's live process buttons (the merged items; a removed button is gone; one hidden by default stays, a rule or
// binding may show it), each with its Classic behaviour, where that behaviour was read, and its Freedom button.
export function processButtonsOf(items, steps = [], resources = {}, methods = [], decisions = {}) {
  const captionOf = (raw) => (raw && typeof resources[resourceKey(raw)] === "string" && resources[resourceKey(raw)]) || raw || null;
  const methodCalls = new Map((methods || []).map((m) => [m.name, m.facts?.calls || []]));
  const isButton = (i) => i?.itemType === 5 && !i.engineOnlyStub && typeof i.handlers?.click === "string";
  return (items || []).filter(isButton).flatMap((i) => {
    const base = { classic: i.name, freedom: freedomNameOf(i), caption: captionOf(i.caption), tag: i.tag || null, handler: i.handlers.click };
    if (PROCESS_HANDLERS.has(i.handlers.click)) return [{ ...base, ...behaviourOf(i.handlers.click, i.tag || null, steps) }];
    if (!mayEndStep(i, methodCalls)) return [];
    const decided = decisions[i.name];
    return [{ ...base, behaviour: decided || PROCESS_BEHAVIOUR.UNKNOWN, source: decided ? "custom-handler-decided" : "custom-handler", perStep: [] }];
  });
}
// Every behaviour a button has across the page and the steps.
const behavioursOf = (b) => new Set([b.behaviour, ...(b.perStep || []).map((p) => p.behaviour)]);
const isCompleting = (b) => [...behavioursOf(b)].some((x) => x === PROCESS_BEHAVIOUR.COMPLETE_SAVE || x === PROCESS_BEHAVIOUR.COMPLETE_NO_SAVE);

// The whole profile, or null for any other page.
export function processPageInfo({ template, pageName, items, methods, manifest }) {
  if (!template) return null;
  const stepFacts = processStepsOf(manifest);
  const buttons = processButtonsOf(items, stepFacts.steps, plainObject(manifest?.resources), methods, handlerDecisionsOf(manifest));
  return {
    template, pageName: pageName || null,
    // the page parameters its fields bind to (the bound names of the page's own fields)
    parameters: [...new Set((items || []).filter((i) => i.bindTo && !i.templateOwned).map((i) => i.bindTo))],
    buttons,
    completing: buttons.filter(isCompleting).length,
    // customer handlers that may end the step and are not decided yet
    undecided: buttons.filter((b) => b.behaviour === PROCESS_BEHAVIOUR.UNKNOWN).length,
    stepsResolved: stepFacts.resolved, evidence: stepFacts.evidence, steps: stepFacts.steps,
    issues: stepsIssuesOf(stepFacts),
  };
}

// The mapper's view: Classic button name → its behaviour, so a process button gets no generated request handler. A
// customer handler of unknown effect keeps the ordinary path (its body is ported) until a decision says otherwise;
// a decided one is built like a routed button (the plan names the handler whose other work must move).
export function processButtonMap(info) {
  const pageBehaviour = (b) => (behavioursOf(b).has(PROCESS_BEHAVIOUR.CLOSE_OPEN) ? PROCESS_BEHAVIOUR.CLOSE_OPEN : b.behaviour);
  return new Map((info?.buttons || []).filter((b) => b.behaviour !== PROCESS_BEHAVIOUR.UNKNOWN).map((b) => [b.classic, pageBehaviour(b)]));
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
// step and saves no list edits.
const savesThePage = (buttons) => buttons.some((b) => b.freedom === FREEDOM_SAVE_BUTTON && behavioursOf(b).has(PROCESS_BEHAVIOUR.COMPLETE_SAVE));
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
    `the list ${JSON.stringify(l.caption)} (${l.list}) is edited in place and no process button saves the page — ${LIST_SAVE_ASK}`);
  return { ...info, editableLists, listIssues };
}
function listSaveText(l, pageSaves) {
  if (l.decision === LIST_SAVE.ROW_SAVE) return "its own row Save panel (`features.editable.floatingEditPanel: true`): each row is saved on its own, as the Classic grid did";
  if (l.decision === LIST_SAVE.READ_ONLY) return "read-only, by the user's decision: the list is not edited in place (`features.editable.enable: false`)";
  if (pageSaves) return "saved with the page by the template's `SaveButton`, which validates, saves and completes the step";
  return `⚠ no process button saves the page, so edits made in the list are lost — ${LIST_SAVE_ASK}`;
}
function editableListLines(info, esc) {
  const lists = info.editableLists || [];
  if (!lists.length) return [];
  return ["#### Inline-editable lists", "| List | How its edits are saved |", "| --- | --- |",
    ...lists.map((l) => `| ${esc(l.caption)} (${code(esc(l.list))}) | ${listSaveText(l, savesThePage(info.buttons))} |`), ""];
}

const BEHAVIOUR_TEXT = {
  [PROCESS_BEHAVIOUR.COMPLETE_SAVE]: "validates, saves the parameters, completes the step",
  [PROCESS_BEHAVIOUR.COMPLETE_NO_SAVE]: "completes the step WITHOUT saving; the tag is the result",
  [PROCESS_BEHAVIOUR.CLOSE_OPEN]: "closes the page; the step keeps waiting",
  [PROCESS_BEHAVIOUR.UNKNOWN]: "⚠ a customer handler the profile cannot read",
};
const SOURCE_TEXT = {
  page: "page handler",
  element: "process element `Buttons`",
  "element-per-step": "⚠ process element `Buttons` — differs by step; each re-pointed step is checked against its own entry",
  "page-default": "⚠ template default — the process element was not read",
  "custom-handler": "⚠ a customer handler among the process buttons, or one that calls the template's process API",
  "custom-handler-decided": "the user's decision on a customer handler (`processPage.handlers`)",
};
const behaviourText = (b) => BEHAVIOUR_TEXT[b] || b;
const buttonSourceText = (s) => SOURCE_TEXT[s] || s;
const expectedValidate = (behaviour) => behaviour === PROCESS_BEHAVIOUR.COMPLETE_SAVE;
function perStepMappingText(b, name) {
  const request = behavioursOf(b).has(PROCESS_BEHAVIOUR.CLOSE_OPEN) ? `with ${code(CLOSE_PAGE_REQUEST)}` : "with no `clicked` request";
  return `${name} ${request}; selected as completing only in the steps whose \`Buttons\` complete it, each with its own \`validate\``;
}
function freedomMappingText(b, esc) {
  const name = code(esc(b.freedom));
  if (b.behaviour === PROCESS_BEHAVIOUR.UNKNOWN)
    return `decide from ${code(esc(b.handler))}'s body whether it completes the step (with or without saving) or only closes the page, and record it in \`processPage.handlers\``;
  if (b.source === "element-per-step") return perStepMappingText(b, name);
  if (b.source === "custom-handler-decided") return `${routedMappingText(b, name)}; ⚠ ${code(esc(b.handler))} does not run on the Freedom click — move any other work it does (a process parameter, a message) into the process or a page handler`;
  return routedMappingText(b, name);
}
function routedMappingText(b, name) {
  if (b.behaviour === PROCESS_BEHAVIOUR.CLOSE_OPEN)
    return `${name} with ${code(CLOSE_PAGE_REQUEST)}; NOT selected as completing in the process element`;
  const validate = expectedValidate(b.behaviour) ? "true" : "false";
  const shape = b.freedom === FREEDOM_SAVE_BUTTON ? "the template's `SaveButton`" : `${name} with no \`clicked\` request`;
  return `${shape}; selected as completing in the process element, \`validate: ${validate}\``;
}
// A step's re-point verdict for the plan: what the build does with it.
function stepCall(s) {
  if (s.resultBranches) return "⚠ manual — the process branches on this step's result; the result gives the steps to map each Classic tag to its Freedom button";
  if (s.consent === "approved") return "re-point in a NEW process version, then activate it (rollback: activate the previous version)";
  if (s.consent === "declined") return "not re-pointed (declined) — the result gives the manual steps";
  return "⚠ awaiting the user's consent";
}
function buttonRow(b, esc) {
  const tag = b.tag ? code(esc(b.tag)) : "—";
  return `| ${esc(b.caption || b.classic)} (${code(esc(b.classic))}) | ${tag} | ${behaviourText(b.behaviour)} | ${buttonSourceText(b.source)} | ${freedomMappingText(b, esc)} |`;
}
function stepsPlanLines(info, esc) {
  if (!info.stepsResolved) return ["- ⚠ not recorded — ask the user which processes and steps open this page (see the ⛔ banner)", ""];
  if (!info.steps.length) {
    const evidence = info.evidence ? " (" + esc(info.evidence) + ")" : "";
    return [`- none named by the user${evidence} — the result gives the manual re-pointing steps`, ""];
  }
  return ["One consent covers the listed steps; the user may untick any of them.", "", "| Process | Step | Re-point |", "| --- | --- | --- |",
    ...info.steps.map((s) => `| ${code(esc(s.process || "?"))} | ${esc(s.caption || s.element || "?")} (${code(esc(s.element || "?"))}) | ${stepCall(s)} |`), ""];
}

// The plan's `### Process page` section: the buttons, their Classic behaviour and Freedom mapping, the rule that
// keeps a way out, and the process steps the page must be re-pointed in.
export function processPagePlanLines(info, esc) {
  if (!info) return [];
  const params = info.parameters.length ? " (" + codeList(info.parameters, esc) + ")" : "";
  const L = ["### Process page",
    `${code(esc(info.pageName || "?"))} extends ${code(esc(info.template))}: a business process opens it as a step and waits. It has no object, no list page and no add mini page; its fields bind to page parameters, kept under their Classic names because the process maps them${params}.`,
    "",
    "#### Process buttons",
    "| Classic button | Tag | Classic behaviour | Read from | Freedom |",
    "| --- | --- | --- | --- | --- |",
    ...info.buttons.map((b) => buttonRow(b, esc)),
  ];
  if (!info.buttons.length) L.push("| — | — | ⚠ the page has no process button left | — | add a completing button: a step nothing completes waits forever |");
  L.push("", `The built page keeps at least one completing button and one exit that leaves the step open (the template's \`BackButton\` / \`CloseButton\` with ${code(CLOSE_PAGE_REQUEST)}), even where the Classic page removed its own Close.`, "",
    ...editableListLines(info, esc), "#### Process steps to re-point", ...stepsPlanLines(info, esc));
  return L;
}

// ---- the plan-vs-built rows -----------------------------------------------------------------------------------
// `--built.processSteps` is what `describe-business-process` returned for each re-pointed step, one entry per step:
//   { process, element, page, active, buttons: [{ name, validate }] }   (`buttons` = the element's completing buttons)
// `--built.processStandCheck` records the stand check: { pressed: [{ button, outcome: "completed" | "open" }],
//   listEdit: { persisted } } (`listEdit`: one row of an inline-editable list edited on a test record).

export function processPageRows(info, esc) {
  if (!info) return [];
  const lists = info.editableLists || [];
  const buttonRows = info.buttons.map((b) => ({ deliverableId: `process-button:${b.classic}`,
    label: `[process button] ${esc(b.caption || b.classic)} — ${behaviourText(b.behaviour)} → ${code(esc(b.freedom))}`,
    vk: { type: "processbutton", freedom: b.freedom, behaviour: b.behaviour, perStep: b.perStep || [] } }));
  const stepRows = info.steps.map((s) => ({ deliverableId: `process-step:${s.process}:${s.element}`,
    label: `[process step] ${code(esc(s.process || "?"))} / ${code(esc(s.element || "?"))} — re-point the Pre-configured page element to the Freedom page`,
    vk: { type: "processstep", process: s.process, element: s.element, consent: s.consent, resultBranches: s.resultBranches } }));
  if (info.stepsResolved && !info.steps.length) stepRows.push({ deliverableId: "process-step:none",
    label: "[process step] none named — hand over the manual re-pointing steps", vk: { type: "processstep", consent: "none" } });
  return [...buttonRows,
    { deliverableId: "process-exit", label: "The page keeps a completing button and an exit that leaves the process step open",
      vk: { type: "processexit", completing: info.completing, undecided: info.undecided } },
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
// The walked op list carries each node's request flat (designspec `pushWalkNode`).
const requestOf = (o) => (typeof o.request === "string" ? o.request : null);
// The behaviour a re-pointed step holds the button to: its own `Buttons` entry when one was recorded, else the page's.
const stepBehaviour = (vk, s) => (vk.perStep || []).find((p) => p.process === s.process && p.element === s.element)?.behaviour || vk.behaviour;
// `absentEntry` is designspec's answer for a page nobody fetched, so these rows block like every other one; `esc`
// neutralises the stand-derived names the notes quote.
function pageUnreadable(ctx, what, { absentEntry }) {
  if (ctx.entryAbsent) return absentEntry(ctx, what);
  if (ctx.page === false) return [MISSING, "the page is reported as NOT BUILT", "missing"];
  return null;
}
// The page side of one button: a button that closes the page in any step needs `crt.ClosePageRequest` (also a valid
// completing request); one that only completes may declare no request or a request the process designer accepts.
function buttonRequestVerdict(vk, request, name, esc) {
  const closes = behavioursOf(vk).has(PROCESS_BEHAVIOUR.CLOSE_OPEN);
  const declared = request ? code(esc(request)) : "no request";
  if (closes && request !== CLOSE_PAGE_REQUEST) return [VERIFY, `${name} must close the page with ${code(CLOSE_PAGE_REQUEST)} (it declares ${declared})`, "unverified"];
  // A request the process designer does not accept leaves the step with no completing candidate for this button.
  if (!closes && request && !COMPLETING_REQUESTS.includes(request))
    return [MISSING, `${name} declares ${declared}, which the process designer does not accept on a completing button — declare no request`, "missing"];
  return null;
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
  const op = buttonOps(ctx).find((o) => o.name === vk.freedom);
  if (!op) return [MISSING, `button ${name} is not on the built page`, "missing"];
  const request = requestOf(op);
  const pageVerdict = buttonRequestVerdict(vk, request, name, esc);
  if (pageVerdict) return pageVerdict;
  const steps = builtSteps(ctx);
  const wrong = steps.map((s) => stepSelectionProblem(vk, s, esc)).filter(Boolean);
  if (wrong.length) return [MISSING, wrong.join("; "), "missing"];
  const stepNote = steps.length ? `, selected as each step's element says in ${steps.length} re-pointed step(s)` : "";
  const declared = request ? " with " + code(esc(request)) : " with no request";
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
  const exits = buttonOps(ctx).filter((o) => requestOf(o) === CLOSE_PAGE_REQUEST && o.visible !== false
    && !steps.some((s) => selectedIn(s, o.name)));
  if (!exits.length) return [MISSING, `no visible button closes the page with ${code(CLOSE_PAGE_REQUEST)} while leaving the step open — keep the template's BackButton or CloseButton`, "missing"];
  return [DONE, `exit: ${codeList(exits.map((o) => o.name), helpers.esc)}`, "ok"];
}
// One process step: re-pointed to the Freedom page in an active version, or left to the user with manual steps.
function resolveProcessStepVk(vk, ctx, { esc }) {
  if (vk.consent === "none") return [VERIFY, "no process step names this page — the page cannot complete a step until the user re-points one; record a decision (`--decide D<N>`) once the manual steps are handed over", "unverified"];
  if (vk.resultBranches) return [VERIFY, "manual — the process branches on this step's result: map each Classic tag to its Freedom button by hand, then record a decision (`--decide D<N>`)", "unverified"];
  const step = builtSteps(ctx).find((s) => s.process === vk.process && s.element === vk.element);
  if (vk.consent !== "approved" && step?.page)
    return [MISSING, `re-pointed to ${code(esc(step.page))} without the user's consent — activate the previous version`, "missing"];
  if (vk.consent !== "approved") return [VERIFY, `not re-pointed (${vk.consent === "declined" ? "declined" : "no consent"}) — the page cannot complete the step until the user re-points it; record a decision (\`--decide D<N>\`) once the manual steps are handed over`, "unverified"];
  if (!step) return [VERIFY, "pass `describe-business-process` of the re-pointed step as `--built.processSteps` to check it; if the re-point was refused, hand over the manual steps and record a decision (`--decide D<N>`)", "unverified"];
  if (typeof step.page !== "string" || !step.page) return [MISSING, "the step names no Freedom page", "missing"];
  if (step.active === false) return [VERIFY, `re-pointed to ${code(esc(step.page))} in a version that is not active — activate it`, "unverified"];
  return [DONE, `re-pointed to ${code(esc(step.page))} in the active version`, "ok"];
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
const savesFrom = (o) => o.visible !== false && (o.name === FREEDOM_SAVE_BUTTON || requestOf(o) === SAVE_RECORD_REQUEST);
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
    return [VERIFY, `no process button saves the page, so edits made in ${codeList(undecided.map((l) => l.caption), esc)} are lost — ${LIST_SAVE_ASK}, then re-run \`--plan\``, "unverified"];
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
