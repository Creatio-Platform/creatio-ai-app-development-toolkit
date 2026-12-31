// Returning to a page from the page of the process it started.
//
// The process page opens over the page that started it. When it is completed or closed, the platform shows the kept page
// again and sends `crt.HandleViewModelResumeRequest`, without reading the data: the page still shows the values from
// before the process, and a check on those values lets the process start a second time. So a page that starts a
// process with a page of its own owes three things: a resume handler that reloads the data, a database read of the values the
// Classic start code checks, and a stand check that goes through the button.
//
// Pure functions: no I/O. `launched-processes.mjs` says which page starts which process; designspec supplies the reader of
// the built page's code.

import { parseJsExpression } from "../../_page-quality/engine/ast.mjs";
import { code, isStr, plainObject, MISSING, VERIFY, DONE, UNSAVED_DATA_ATTRIBUTE } from "./process-page.mjs";
import { handsOn, NO_CODE, pathsTo, sendsType, unknownPath } from "./start-paths.mjs";

const RUN_REQUEST = "crt.RunBusinessProcessRequest";
const RESUME_REQUEST = "crt.HandleViewModelResumeRequest";
const LOAD_REQUEST = "crt.LoadDataRequest";
const RECIPE = "`process-page.md` → *Returning from the process page*";
const RUNTIME_NAME = "the process named at runtime";

// ---- what a page owes ------------------------------------------------------------------------------------------

const nameText = (p, esc) => (p.name === null ? RUNTIME_NAME : code(esc(p.name)));
const listText = (names, esc) => names.map((n) => code(esc(n))).join(", ");

// With no column list nothing tells a column of the record from page state (`IsBusy`), which no database read can hold.
const COLUMNS_NOTE = "a value that is page state is not in the database: record the object's columns in `entityColumns` and re-run `--plan`, and it leaves the list";
const PLAN_COLUMNS_NOTE = ` (⚠ ${COLUMNS_NOTE})`;
// What the start of one process checks first: the state of the record, then its values.
function checksText(p, esc) {
  const modes = p.modes.map((m) => code(`${m}()`)).join(", ");
  return [
    ...(modes ? [`before ${nameText(p, esc)} it checks whether the record is new or copied, as the Classic code does (${modes}), and before it saves anything`] : []),
    ...(p.attributes.length ? [`before ${nameText(p, esc)} it reads ${listText(p.attributes, esc)} from the database, the value(s) the Classic code checks${p.columnsUnknown ? PLAN_COLUMNS_NOTE : ""}`] : []),
  ];
}
const SAVE_LINE = "- on a record page the start saves the user's unsaved edits before it reads the database. When the Classic start does not save, this is a difference: tell the user";
// The plan's lines under `### Processes this page starts`. `from` is `page <Name>` or `section`, which has no record to save.
export function processReturnPlanLines(starts, esc) {
  if (!starts.length) return [];
  return [`**Returning from the process page:** the platform shows the page again without reading its data, so the page that starts the process reloads it (${RECIPE}):`,
    ...starts.map(({ from, processes }) => {
      const checks = processes.flatMap((p) => checksText(p, esc));
      const after = processes.map((p) => nameText(p, esc)).join(", ");
      const reload = `the ${esc(from)} reloads its data after ${after}`;
      return `- ${[reload, ...checks].join("; ")}`;
    }), ...(starts.some(({ from, processes }) => from !== "section" && processes.some((p) => p.attributes.length)) ? [SAVE_LINE] : []), ""];
}

// The rows of one page. `list` marks the list page, which has no record of its own to save.
export function processReturnRows(processes, esc, { list = false } = {}) {
  const names = processes.map((p) => nameText(p, esc)).join(", ");
  const guarded = processes.filter((p) => p.attributes.length);
  const known = processes.map((p) => p.name).filter((name) => name !== null);
  const attributes = [...new Set(guarded.flatMap((p) => p.attributes))];
  return [
    { deliverableId: "process-return", label: `[process start] the page reads its data again when the user returns from the page of ${names} (${RECIPE})`,
      vk: { type: "processreturn", list } },
    ...(guarded.length ? [{ deliverableId: "process-start-guard",
      label: `[process start] the start reads ${listText(attributes, esc)} from the database before it starts ${guarded.map((p) => nameText(p, esc)).join(", ")}`,
      vk: { type: "processguard", guarded, names: known, columnsUnknown: guarded.some((p) => p.columnsUnknown) } }] : []),
    ...processes.map((p) => ({ deliverableId: `process-start-check:${p.name ?? "runtime"}`,
      label: `[process start] stand check: start ${nameText(p, esc)} from its button on the page, complete it and look at the page again`,
      vk: { type: "processstartcheck", process: p.name, names: known, guarded: p.attributes.length > 0 } })),
  ];
}

// ---- the plan-vs-built rows --------------------------------------------------------------------------------------

const sends = (sources, request, { typeSent }) => sources.some((s) => typeSent(s, request));
const unfiled = (missing, { unfiledModuleText }) => (missing.length ? ` (${unfiledModuleText(missing[0])})` : "");
// The ways the built page starts a process: each element that fires the run request, and each handler whose code (with
// the module functions it reaches) sends it. `sources` is the code and configuration of one start; a page handler of the
// run request takes part in every start. Null when the page's handlers cannot be read.
function builtStarts(ctx, helpers) {
  const { esc, handlerEntries, reachedSources, firingElements } = helpers;
  const entries = handlerEntries(ctx);
  if (!entries) return null;
  const around = reachedSources(entries.get(RUN_REQUEST) || [], ctx);
  const handlers = [...entries].filter(([request]) => request !== RUN_REQUEST)
    .flatMap(([request, bodies]) => bodies.map((body) => ({ via: `the handler of ${code(esc(request))}`, body, ...reachedSources([body], ctx) })));
  const elements = firingElements(ctx, RUN_REQUEST).map((e) => ({ via: code(esc(e.name)), clicked: e.clicked, sources: [e.clicked] }));
  return {
    starts: [...elements, ...handlers.filter((h) => sends(h.sources, RUN_REQUEST, helpers))].map((s) => ({ ...s, sources: [...s.sources, ...around.sources] })),
    missing: [...around.missing, ...handlers.flatMap((h) => h.missing)],
  };
}
// A resolver that judges the starts of the page: `judge(vk, ctx, helpers, built)`. A page nobody read, one whose handlers
// cannot be read and one that starts nothing have the same answer for every row.
const withStarts = (what, judge) => (vk, ctx, helpers) => {
  if (ctx.entryAbsent) return helpers.absentEntry(ctx, what);
  if (ctx._processStarts === undefined) ctx._processStarts = builtStarts(ctx, helpers);
  const built = ctx._processStarts;
  if (!built) return [VERIFY, `${what} not checked: the page entry carries no readable \`handlers\` — pass get-page's bundle whole`, "unverified"];
  if (built.starts.length) return judge(vk, ctx, helpers, built);
  return [VERIFY, `nothing on the page sends ${code(RUN_REQUEST)}${unfiled(built.missing, helpers)} — build the start, or record the decision that drops it (\`--decide D<N>\`)`, "unverified"];
};

// A handler that calls a module nobody read may start a process in a way the row does not see.
const unreadModule = (missing, { unfiledModuleText }) => [VERIFY, `${unfiledModuleText(missing[0])}: it may start a process too`, "unverified"];

// The reload overwrites what the user typed and did not save, and the resume request also comes when the user returns
// from any other page. So the handler looks at the page's unsaved-changes flag; setting the flag protects nothing.
const FLAG_WRITES = [new RegExp(String.raw`\.\s*set\s*\(\s*["'\`]${UNSAVED_DATA_ATTRIBUTE}["'\`]`, "g"),
  new RegExp(String.raw`(?:\.\s*${UNSAVED_DATA_ATTRIBUTE}|\[\s*["'\`]${UNSAVED_DATA_ATTRIBUTE}["'\`]\s*\])\s*=(?!=)`, "g")];
const looksAtFlag = (source) => FLAG_WRITES.reduce((s, write) => s.replace(write, ""), source).includes(UNSAVED_DATA_ATTRIBUTE);
function judgeReload(vk, ctx, helpers, { starts }) {
  const resume = helpers.reachedSources(helpers.handlerEntries(ctx).get(RESUME_REQUEST) || [], ctx);
  if (!sends(resume.sources, LOAD_REQUEST, helpers)) {
    return [VERIFY, `${starts.map((s) => s.via).join(", ")} starts a process, and no ${code(RESUME_REQUEST)} handler sends ${code(LOAD_REQUEST)}${unfiled(resume.missing, helpers)} — the page keeps the values from before the process; add the handler (${RECIPE})`, "unverified"];
  }
  if (!vk.list && !resume.sources.some(looksAtFlag)) {
    return [VERIFY, `the reload drops the edits the user did not save, also when the user returns from another page: reload only when ${code(UNSAVED_DATA_ATTRIBUTE)} is false${unfiled(resume.missing, helpers)} (${RECIPE})`, "unverified"];
  }
  return [DONE, `a ${code(RESUME_REQUEST)} handler sends ${code(LOAD_REQUEST)}`, "ok"];
}

// A read of the database in client code that has run: a data model created and loaded, a query executed, or a call of a
// server service.
const SERVICE_CALLS = ["post", "get", "put", "patch"], QUERY_CALLS = ["execute", "getEntity", "getEntityCollection"];
function readsDatabase({ names, calls }) {
  const called = (list) => list.some((name) => calls.has(name));
  return (calls.has("Model.create") && calls.has("load")) || (names.has("HttpClientService") && called(SERVICE_CALLS))
    || ((names.has("EntitySchemaQuery") || names.has("SelectQuery")) && called(QUERY_CALLS));
}
const readsBefore = (attribute, { before }) => readsDatabase(before) && before.strings.has(attribute);
// Every way the page reaches the run request: `{ via, before, site }` (start-paths.mjs). A start whose way to the request
// cannot be followed is one path nothing is known about.
function pathsOfStart({ via, body, clicked }, ctx) {
  if (clicked !== undefined) {
    const { before, site } = unknownPath(ctx);
    site.run(parseJsExpression(clicked), NO_CODE);
    return [{ via, before, site }];
  }
  const paths = pathsTo(body, sendsType(RUN_REQUEST), ctx);
  return (paths.length ? paths : [unknownPath(ctx)]).map((path) => ({ via, ...path }));
}
// The paths that start one guarded process: those that name it in the request, else before it, else those that name none
// of the page's processes.
function pathsOfProcess(name, paths, names) {
  const nameIn = (path) => [path.site, path.before].map((facts) => names.filter((n) => facts.strings.has(n))).find((found) => found.length) || [];
  const own = name === null ? [] : paths.filter((p) => nameIn(p).includes(name));
  return own.length ? own : paths.filter((p) => !nameIn(p).length);
}
function judgeGuard(vk, ctx, helpers, { starts, missing }) {
  const { esc } = helpers;
  const paths = starts.flatMap((s) => pathsOfStart(s, ctx));
  // The page's own handler of the run request runs before every start.
  const around = (helpers.handlerEntries(ctx).get(RUN_REQUEST) || []).map((body) => pathsTo(body, handsOn, ctx)).filter((found) => found.length);
  const readAround = (attribute) => around.some((found) => found.every((path) => readsBefore(attribute, path)));
  const open = vk.guarded.flatMap(({ name, attributes }) => {
    const own = pathsOfProcess(name, paths, vk.names);
    if (!own.length) return [`no start of ${nameText({ name }, esc)} was found on the page`];
    return [...new Set(own.map((p) => p.via))].flatMap((via) => {
      const unread = attributes.filter((a) => !readAround(a) && own.some((p) => p.via === via && !readsBefore(a, p)));
      return unread.length ? [`${via} starts ${nameText({ name }, esc)} without reading ${listText(unread, esc)} from the database first`] : [];
    });
  });
  const note = vk.columnsUnknown ? `; ${COLUMNS_NOTE}` : "";
  if (open.length) return [VERIFY, `${open.join("; ")}${unfiled(missing, helpers)} — the value on the page may be older than the record; wait for a load that names each value in its \`attributes\`, on every way to the request (${RECIPE})${note}`, "unverified"];
  if (missing.length) return unreadModule(missing, helpers);
  return [DONE, `the start reads the database before it sends ${code(RUN_REQUEST)}`, "ok"];
}

// `--built.processStartCheck`: [{ page, process, button, outcome: "completed", pageData: "updated" | "stale",
//   secondStart: "refused" | "started" | "not applicable" }] — `page` is the page key, `main` when left out; `button` is
//   the element the process was started from.
function resolveProcessStartCheckVk(vk, ctx, { esc, hasElement }) {
  const all = Array.isArray(ctx.root?.processStartCheck) ? ctx.root.processStartCheck.map(plainObject) : [];
  // The start named at runtime is recorded under the name the user saw: any but the names the other rows are for.
  const isOfRow = (r) => (vk.process === null ? !vk.names.includes(r.process) : r.process === vk.process);
  const record = all.findLast((r) => (r.page || "main") === ctx.pageKey && isOfRow(r));
  const name = vk.process === null ? RUNTIME_NAME : code(esc(vk.process));
  if (record?.outcome !== "completed") {
    return [VERIFY, `built, not exercised — start ${name} from its button on the page, complete its page, look at the page behind it and press the button again; record it in \`processStartCheck\` of \`process.json\` (${RECIPE})`, "unverified"];
  }
  if (record.pageData === "stale") return [MISSING, `after ${name} was completed the page still showed the old values`, "missing"];
  if (vk.guarded && record.secondStart === "started") return [MISSING, `${name} started a second time on a record Classic refuses`, "missing"];
  if (!isStr(record.button) || (!ctx.entryAbsent && !hasElement(ctx, record.button)))
    return [VERIFY, `record \`button\`: the element of the page ${name} was started from — a process step opened directly does not show what the page does afterwards`, "unverified"];
  if (record.pageData !== "updated") return [VERIFY, "record `pageData`: whether the page showed the new values after the process (`updated`) or the old ones (`stale`)", "unverified"];
  if (vk.guarded && !["refused", "not applicable"].includes(record.secondStart))
    return [VERIFY, "press the button again and record `secondStart`: `refused`, `started`, or `not applicable` when completing the process does not change what Classic checks", "unverified"];
  return [DONE, `${name} started from ${code(esc(record.button))} and completed; the page showed the new values${vk.guarded && record.secondStart === "refused" ? " and refused a second start" : ""}`, "ok"];
}
export const PROCESS_RETURN_VK_RESOLVERS = Object.freeze([["processreturn", withStarts("the reload after the process page", judgeReload)],
  ["processguard", withStarts("the check before the start", judgeGuard)],
  ["processstartcheck", resolveProcessStartCheckVk]]);
