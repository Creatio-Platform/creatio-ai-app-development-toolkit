// OPEN EDIT PAGE STEPS OF THE MIGRATED OBJECT.
//
// An Open edit page step of a process or a case names an object and a record. The page it shows is chosen when the step
// opens, by the object's own page settings: its UI type, its Freedom page per record type and its default page. So
// creating a Freedom section for the object switches every such step — new ones and the ones already waiting — with no
// change in any process. This module reads what the migration will make of those settings, says which page each record
// type opens, asks for the consent before anything is created, and checks the Save button the step waits for.
//
// No process or case is written, and the page stored in the step stays as it is: it does not choose the page.
//
// Pure functions: no I/O. The discovery step records its facts in `manifest.openEditPage`:
//   { resolved: true, evidence?, search?: { complete, unreadable, unreadableAnswer? },
//     steps: [{ kind: "process" | "case", name, element, mode: "edit" | "add" }],
//     object: { uiType: "freedom" | "classic", newShell?: bool, defaultPage: "<Freedom page>" | null,
//       typeColumn?: { classic, freedom }, types?: [{ name, freedomPage, audience, classicPage }] },
//     relatedPagesBefore?: "empty" | "with-default" | "without-default",
//     consent: "approved" | "declined" | "pending" }
// `object` is the state the migration creates; `audience` says who a type's Freedom page is registered for.

import { isStr, plainObject, code, MISSING, VERIFY, DONE, SAVE_RECORD_REQUEST } from "./process-page.mjs";
import { searchGaps } from "./process-steps.mjs";

const AUDIENCE = new Set(["employees", "external", "role"]);
const CONSENT = new Set(["approved", "declined"]);
const SAVE_BUTTON = "SaveButton";
const ACTIVITY = "Activity";
const objects = (v) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === "object");
const nameOrNull = (v) => (isStr(v) ? v : null);

const typeOf = (t) => ({ name: isStr(t.name) ? t.name : "?", freedomPage: nameOrNull(t.freedomPage), classicPage: nameOrNull(t.classicPage),
  audience: AUDIENCE.has(t.audience) ? t.audience : "employees" });
function settingsOf(raw) {
  const o = plainObject(raw);
  const column = plainObject(o.typeColumn);
  return { uiType: ["freedom", "classic"].includes(o.uiType) ? o.uiType : null, newShell: o.newShell === true, defaultPage: nameOrNull(o.defaultPage),
    typeColumn: { classic: nameOrNull(column.classic), freedom: nameOrNull(column.freedom) }, types: objects(o.types).map(typeOf) };
}
// Classic pages of a type stay in use only while Freedom tells the types apart by the same column. A column on one side
// alone is a difference: without a type column in Freedom the object keeps no Classic page either.
const keepsClassicPages = (settings) => settings.typeColumn.classic === settings.typeColumn.freedom;
// The page a record of one type opens: its own Freedom page, the Classic page that is kept, or the default page.
function opensFor(type, settings) {
  if (type.freedomPage && type.audience === "employees" && keepsClassicPages(settings)) return { page: type.freedomPage, ui: "freedom" };
  if (type.classicPage && keepsClassicPages(settings)) return { page: type.classicPage, ui: "classic" };
  return settings.defaultPage ? { page: settings.defaultPage, ui: "default" } : null;
}

export const STEPS_NOT_SEARCHED = "openEditPage.resolved not recorded — search for the Open edit page steps of this object, record them in openEditPage.steps (an empty list when there are none) with resolved: true";
// ---- what the plan cannot be approved with ---------------------------------------------------------------------------
function settingsIssues(settings) {
  if (!settings.uiType) return ["openEditPage.object.uiType not recorded — read the UI type the object will have (its own setting, or the system setting when it has none)"];
  if (settings.uiType === "classic") return ["the object's UI type stays Classic, so its Open edit page steps keep opening the Classic page — set it to Freedom in the plan"];
  return [
    ...(settings.defaultPage ? [] : ["openEditPage.object names no default page — a record with no type, or of a type that is not listed, then opens nothing; register the Freedom page for the object"]),
    ...(settings.types.length && !settings.typeColumn.classic && !settings.typeColumn.freedom
      ? ["openEditPage.object.typeColumn not recorded — name the column that tells the record types apart in Classic and in Freedom (null on the side that has none)"] : []),
    ...settings.types.filter((t) => !opensFor(t, settings))
      .map((t) => `records of type ${JSON.stringify(t.name)} have no page at all: no Freedom page for employees, no Classic page that is kept, and no default page — register one`),
  ];
}
function stepIssues(steps) {
  return steps.filter((s) => !s.name || !s.element).map((s) => `openEditPage.steps entry ${JSON.stringify(s.name || s.element || "?")} names no ${s.name ? "element" : "process or case"}`);
}
const columnText = (side, column) => (column ? `${side} tells the types apart by ${JSON.stringify(column)}` : `${side} has no type column`);
function warningsOf(settings, entity) {
  const out = [];
  const outside = settings.types.filter((t) => t.freedomPage && t.audience !== "employees");
  if (outside.length) out.push(`the Freedom page of ${outside.map((t) => JSON.stringify(t.name)).join(", ")} is registered only for ${[...new Set(outside.map((t) => (t.audience === "external" ? "external users" : "one role")))].join(" and ")}: everybody else opens another page (see the table)`);
  if (!keepsClassicPages(settings)) out.push(`${columnText("Freedom", settings.typeColumn.freedom)}, ${columnText("Classic", settings.typeColumn.classic)}: every Classic page of the object goes out of use, and a step opens the default page whatever type the record has`);
  if (settings.newShell) out.push("the new shell is on for this site: check in a browser which page a step opens");
  if (entity === ACTIVITY) out.push("tasks, calls and e-mails are records of Activity: their steps change too. A task closed with an empty result can match no branch, and the process then fails");
  return out;
}

// The run's facts, or null when nothing was recorded.
export function openEditPageInfo(manifest, entity) {
  const raw = manifest?.openEditPage;
  if (!raw || typeof raw !== "object") return null;
  const steps = objects(raw.steps).map((s) => ({ kind: s.kind === "case" ? "case" : "process", name: nameOrNull(s.name), element: nameOrNull(s.element), mode: s.mode === "add" ? "add" : "edit" }));
  const settings = settingsOf(raw.object);
  const consent = CONSENT.has(raw.consent) ? raw.consent : "pending";
  const applies = steps.length > 0 && consent !== "declined";
  return {
    entity: nameOrNull(entity), steps, settings, consent, evidence: nameOrNull(raw.evidence),
    opens: settings.types.map((t) => ({ type: t.name, opens: opensFor(t, settings) })),
    restorable: ["empty", "with-default"].includes(raw.relatedPagesBefore) ? raw.relatedPagesBefore : null,
    warnings: applies ? warningsOf(settings, entity) : [],
    issues: [
      ...(raw.resolved === true ? [] : [STEPS_NOT_SEARCHED]),
      ...searchGaps(raw.search, "openEditPage.search", "opens a record of this object"), ...stepIssues(steps), ...(applies ? settingsIssues(settings) : []),
    ],
  };
}

// ---- the plan --------------------------------------------------------------------------------------------------------
const CONSENT_TEXT = {
  approved: "The user agreed.",
  declined: "**The user declined: nothing is created for this object** — no app, no section, no page, no page registration. Its steps keep the Classic page, and this plan has nothing to build.",
  pending: "⚠ **Ask before anything is created:** creating the section alone already switches these steps.",
};
const UI_TEXT = { freedom: "Freedom page", classic: "Classic page, kept", default: "the default page" };
const opensText = (opens, esc) => (opens ? `${code(esc(opens.page))} (${UI_TEXT[opens.ui]})` : "⚠ nothing");
function opensRows(info, esc) {
  if (!info.opens.length) return info.settings.defaultPage ? [`Every record opens ${code(esc(info.settings.defaultPage))}.`, ""] : [];
  return ["| Record type | A step opens |", "| --- | --- |",
    ...info.opens.map((o) => `| ${esc(o.type)} | ${opensText(o.opens, esc)} |`), ""];
}
const RESTORE_TEXT = {
  "with-default": ", or restore the page registrations saved before the change",
  empty: ", or remove the page registrations: there were none before",
};
function rollbackLines(info) {
  const restore = RESTORE_TEXT[info.restorable] || "";
  return [`Rollback: set the object's UI type back to Classic (it works while its Classic pages are registered)${restore}. A step shows the other page after the browser page is reloaded. A change of the page registrations alone reaches the browser only after the site's configuration data changes as well, so check it with a new sign-in.`, ""];
}
export function openEditPagePlanLines(info, esc) {
  if (!info) return [];
  const L = [`### Process steps that open a record of ${code(esc(info.entity || "?"))}`];
  const evidence = info.evidence ? ` (${esc(info.evidence)})` : "";
  if (!info.steps.length) return [...L, `None found${evidence}.`, ""];
  const effect = declinesObject(info) ? "would replace" : "replaces";
  return [...L,
    `Each of these steps opens the page the object's settings name, so the new Freedom page ${effect} the Classic one in all of them at once: in new steps and in steps that already wait, after the next reload of the browser page. No process or case is changed.`,
    "", "| Process or case | Step | Opens |", "| --- | --- | --- |",
    ...info.steps.map((s) => `| ${code(esc(s.name || "?"))}${s.kind === "case" ? " (case)" : ""} | ${code(esc(s.element || "?"))} | ${s.mode === "add" ? "a new record" : "an existing record"} |`),
    "", CONSENT_TEXT[info.consent], "",
    ...(info.consent === "declined" ? [] : [...opensRows(info, esc), ...info.warnings.map((w) => `- ⚠ ${esc(w)}`), ...(info.warnings.length ? [""] : []), ...rollbackLines(info)])];
}

// ---- the plan-vs-built rows -------------------------------------------------------------------------------------------
// `--built.openEditPage` is the state read after the change, in the shape of `manifest.openEditPage.object`, with
//   opened: [{ mode: "edit" | "add", type?, page, completed: bool }]   — the steps opened and saved on the stand.
const live = (info) => !!info && info.steps.length > 0;
// Whether the user refused the change of the steps. Creating the section or its pages makes that change, so a refused
// object has nothing to build: its plan, its checklist and its verification hold only that it stays as it is.
export const declinesObject = (info) => live(info) && info.consent === "declined";
// The Save row of one form page: each page a step can open has to end the step.
export function openEditSaveRows(info) {
  if (!live(info) || declinesObject(info)) return [];
  return [{ deliverableId: "open-edit-page:save", label: "[open edit page] Save ends the process step: one `crt.SaveRecordRequest`, not a list of requests", vk: { type: "openeditsave" } }];
}
// Whether a step can open a default page that is no type's own form.
export const opensSharedDefault = (info) => !info?.opens.length
  || (info.opens.some((o) => o.opens?.ui === "default") && !info.settings.types.some((t) => t.freedomPage === info.settings.defaultPage));
export function openEditPageRows(info, esc) {
  if (!live(info)) return [];
  const opens = info.opens.map((o) => ({ type: o.type, page: o.opens?.page || null }));
  const result = declinesObject(info) ? "keeps its Classic page" : "opens the planned page";
  const rows = [{ deliverableId: "open-edit-page:object", label: `[open edit page] ${code(esc(info.entity || "?"))} ${result} in every process step`,
    vk: { type: "openeditobject", consent: info.consent, defaultPage: info.settings.defaultPage, opens } }];
  if (declinesObject(info)) return rows;
  return [...rows, { deliverableId: "open-edit-page:stand", label: "[open edit page] Stand check: open the page from a process step, save, and see the step end",
    vk: { type: "openeditstand", modes: [...new Set(info.steps.map((s) => s.mode))], defaultPage: info.settings.defaultPage, opens } }];
}

const builtState = (ctx) => (ctx.root?.openEditPage && typeof ctx.root.openEditPage === "object" ? ctx.root.openEditPage : null);
const UNREAD = [VERIFY, "read the object's page settings after the change, its UI type included, and pass them as `--built.openEditPage`", "unverified"];
// The page a record of one type opens by a list of `{ type, page }`; a type the list does not name opens the default page.
const pageOfType = (opens, type, defaultPage) => (opens.find((o) => o.type === type) || { page: defaultPage }).page;
// How the settings read after the change differ from the planned pages: the default page, and the page of every type that
// the plan or the object names.
function pageDifferences(vk, now, text, esc) {
  const wrong = now.defaultPage === vk.defaultPage ? [] : [`the default page is ${text(now.defaultPage, "none")}, the plan has ${text(vk.defaultPage, "none")}`];
  const built = now.types.map((t) => ({ type: t.name, page: opensFor(t, now)?.page || null }));
  for (const type of new Set([...vk.opens, ...built].map((o) => o.type))) {
    const planned = pageOfType(vk.opens, type, vk.defaultPage);
    const page = pageOfType(built, type, now.defaultPage);
    if (page !== planned) wrong.push(`type ${esc(type)} opens ${text(page, "nothing")}, the plan has ${text(planned, "nothing")}`);
  }
  return wrong;
}
function resolveObject(vk, ctx, { esc }) {
  const raw = builtState(ctx);
  const now = settingsOf(raw);
  if (!now.uiType) return UNREAD;
  if (vk.consent === "declined")
    return now.uiType === "freedom" ? [MISSING, "the user declined, and the object's UI type is Freedom — set it back to Classic", "missing"] : [DONE, "declined by the user: the steps keep the Classic page", "ok"];
  if (vk.consent !== "approved")
    return now.uiType === "freedom" ? [MISSING, "the object's page settings were changed without the user's consent — ask now, and roll back on a no", "missing"]
      : [VERIFY, "the object still opens its Classic page: the change waits for the user's consent", "unverified"];
  if (now.uiType !== "freedom") return [MISSING, "the object's UI type is not Freedom, so the steps still open the Classic page", "missing"];
  const wrong = pageDifferences(vk, now, (page, none) => code(esc(page || none)), esc);
  if (wrong.length) return [MISSING, wrong.join("; "), "missing"];
  return [DONE, vk.opens.length ? `each of ${vk.opens.length} record types opens the planned page` : `every record opens ${code(esc(now.defaultPage || "?"))}`, "ok"];
}
// The button the row judges: `SaveButton`, else a visible button that sends the save request. Any other element that
// sends it is taken last, only to say why it does not count.
function saveElementOf(ops, opRequest, sendsList) {
  const named = ops.filter((o) => o.name === SAVE_BUTTON);
  if (named.length) return named.find((o) => sendsList(o) || opRequest(o)) || named[0];
  const saving = ops.filter((o) => opRequest(o) === SAVE_RECORD_REQUEST);
  return saving.find((o) => isButton(o) && !isHidden(o)) || saving[0] || null;
}
const elementType = (o) => o.type || o.values?.type;
const isButton = (o) => elementType(o) === "crt.Button";
const isHidden = (o) => (o.visible ?? o.values?.visible) === false;
function resolveSave(vk, ctx, { esc, opRequest, sendsRequestList }) {
  const ops = (ctx.ops || []).filter((o) => o && typeof o.name === "string");
  if (!ops.length) return [VERIFY, "the built page was not read", "unverified"];
  // A walked node carries the list as a flag, a raw operation as the `clicked` value itself.
  const sendsList = (o) => o.requestList === true || sendsRequestList(o);
  const save = saveElementOf(ops, opRequest, sendsList);
  if (!save) return [MISSING, `no button of the page sends ${code(SAVE_RECORD_REQUEST)}, so a process step never ends from it`, "missing"];
  const name = code(esc(save.name));
  const request = opRequest(save);
  if (elementType(save) && !isButton(save)) return [MISSING, `${name} is a ${code(esc(elementType(save)))}: a process step ends only from a ${code("crt.Button")}`, "missing"];
  if (sendsList(save)) return [MISSING, `${name} sends a list of requests: the record is saved and the process step keeps waiting, with no message. Send one ${code(SAVE_RECORD_REQUEST)} and move the other actions into a handler of it`, "missing"];
  if (!request) return [MISSING, `${name} names no request in the built page: a process step ends only after ${code(SAVE_RECORD_REQUEST)} — send it`, "missing"];
  if (request !== SAVE_RECORD_REQUEST)
    return [MISSING, `${name} sends ${code(esc(request))}: a process step ends only after ${code(SAVE_RECORD_REQUEST)} — send it and move the other actions into a handler of it`, "missing"];
  if (save.name === SAVE_BUTTON) return [DONE, `${name} saves the record and ends the step`, "ok"];
  if (isHidden(save)) return [MISSING, `${name} is hidden, so a process step never ends from it — show it, or name the button ${code(SAVE_BUTTON)}`, "missing"];
  return [DONE, `${name} saves the record. Only a button named ${code(SAVE_BUTTON)} is always shown in a process step: check that no rule hides ${name} there`, "ok"];
}
const modeOf = (o) => (o.mode === "add" ? "add" : "edit");
// The pages one opened step may show: the planned page of its type, or any planned page when the type is not recorded.
const plannedPages = (vk, o) => (isStr(o.type) ? [pageOfType(vk.opens, o.type, vk.defaultPage)] : [vk.defaultPage, ...vk.opens.map((x) => x.page)]);
function resolveStand(vk, ctx, { esc }) {
  const opened = objects(builtState(ctx)?.opened);
  const other = opened.filter((o) => isStr(o.page) && !plannedPages(vk, o).includes(o.page));
  if (other.length) return [MISSING, `a step opened ${other.map((o) => code(esc(o.page))).join(", ")}, not the page the plan names — reload the browser page and open the step again`, "missing"];
  const stuck = opened.filter((o) => o.completed === false);
  if (stuck.length) return [MISSING, `the step did not end after Save (${stuck.map((o) => (modeOf(o) === "add" ? "new record" : "existing record")).join(", ")})`, "missing"];
  const missing = vk.modes.filter((m) => !opened.some((o) => modeOf(o) === m && o.completed === true && isStr(o.page)));
  if (missing.length) return [VERIFY, `built, not exercised — open ${missing.map((m) => (m === "add" ? "a step that adds a record" : "a step that edits a record")).join(" and ")}, save, and record it with the page it showed in \`--built.openEditPage.opened\``, "unverified"];
  return [DONE, "opened from a process step and saved: the step ended", "ok"];
}
export const OPEN_EDIT_VK_RESOLVERS = Object.freeze([["openeditobject", resolveObject], ["openeditsave", resolveSave], ["openeditstand", resolveStand]]);
