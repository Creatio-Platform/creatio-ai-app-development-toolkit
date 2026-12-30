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

import { parseDefineModule, staticPropKey } from "../../_page-quality/engine/ast.mjs";
import { code, plainObject, MISSING, VERIFY, DONE, SAVE_RECORD_REQUEST, UNSAVED_DATA_ATTRIBUTE } from "./process-page.mjs";

const RUN_REQUEST = "crt.RunBusinessProcessRequest";
const RESUME_REQUEST = "crt.HandleViewModelResumeRequest";
const LOAD_REQUEST = "crt.LoadDataRequest";
const RECIPE = "`process-page.md` → *Returning from the process page*";
const RUNTIME_NAME = "the process named at runtime";

// ---- what a page owes ------------------------------------------------------------------------------------------

const nameText = (p, esc) => (p.name === null ? RUNTIME_NAME : code(esc(p.name)));
const listText = (names, esc) => names.map((n) => code(esc(n))).join(", ");

// The plan's lines under `### Processes this page starts`.
export function processReturnPlanLines(starts, esc) {
  if (!starts.length) return [];
  return [`**Returning from the process page:** the platform shows the page again without reading its data, so the page that starts the process reloads it (${RECIPE}):`,
    ...starts.map(({ from, processes }) => {
      const guarded = processes.filter((p) => p.attributes.length);
      const checks = guarded.map((p) => `before ${nameText(p, esc)} it reads ${listText(p.attributes, esc)} from the database, the value(s) the Classic code checks`);
      const after = processes.map((p) => nameText(p, esc)).join(", ");
      const reload = `the ${esc(from)} reloads its data after ${after}`;
      return `- ${[reload, ...checks].join("; ")}`;
    }), ""];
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
      vk: { type: "processguard", guarded, names: known } }] : []),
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
    .flatMap(([request, bodies]) => bodies.map((body) => ({ via: `the handler of ${code(esc(request))}`, ...reachedSources([body], ctx) })));
  const elements = firingElements(ctx, RUN_REQUEST).map((e) => ({ via: code(esc(e.name)), sources: [e.clicked] }));
  return {
    starts: [...elements, ...handlers.filter((h) => sends(h.sources, RUN_REQUEST, helpers))].map((s) => ({ via: s.via, sources: [...s.sources, ...around.sources] })),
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

const SAVES_AT_START = /\bsaveAtProcessStart["']?\s*:\s*true\b/;
// The reload overwrites what the user typed and did not save. The start keeps it by saving the record first, or the
// resume handler looks at the page's unsaved-changes flag.
const keepsEdits = (starts, resume, helpers) => resume.some((s) => s.includes(UNSAVED_DATA_ATTRIBUTE))
  || starts.every(({ sources }) => sources.some((s) => SAVES_AT_START.test(s)) || sends(sources, SAVE_RECORD_REQUEST, helpers));
function judgeReload(vk, ctx, helpers, { starts }) {
  const resume = helpers.reachedSources(helpers.handlerEntries(ctx).get(RESUME_REQUEST) || [], ctx);
  if (!sends(resume.sources, LOAD_REQUEST, helpers)) {
    return [VERIFY, `${starts.map((s) => s.via).join(", ")} starts a process, and no ${code(RESUME_REQUEST)} handler sends ${code(LOAD_REQUEST)}${unfiled(resume.missing, helpers)} — the page keeps the values from before the process; add the handler (${RECIPE})`, "unverified"];
  }
  if (!vk.list && !keepsEdits(starts, resume.sources, helpers)) {
    return [VERIFY, `the reload drops the edits the user did not save: start the process with \`saveAtProcessStart: true\` (${RECIPE})`, "unverified"];
  }
  return [DONE, `a ${code(RESUME_REQUEST)} handler sends ${code(LOAD_REQUEST)}`, "ok"];
}

// A read of the database in client code: a data model created and loaded, a query, or a call of a server service.
const LOADS_MODEL = [/\bModel\s*\.\s*create\s*\(/, /\.\s*load\s*\(/];
const OTHER_READ = /\b(?:EntitySchemaQuery|SelectQuery|HttpClientService)\b/;
const readsDatabase = (sources) => sources.some((s) => OTHER_READ.test(s)) || LOADS_MODEL.every((re) => sources.some((s) => re.test(s)));
// The code without the names it uses to read or set a value it already has: `$context["X"]`, `$context.get("X")`,
// `row[COLUMNS.x]`. What is left names a value as a string only where a request asks for it (`attributes: ["X"]`).
const withoutPageReads = (source) => source.replace(/(?<=[\w$)\]])\[[^[\]]*\]/g, "").replace(/\.\s*(?:get|set)\s*\([^,()]*/g, "");

// ---- the constants of the filed modules
const isFreeze = (n) => n.type === "CallExpression" && n.callee.property?.name === "freeze" && n.arguments.length === 1;
const thawed = (n) => (n && isFreeze(n) ? n.arguments[0] : n);
const propertiesOf = (node) => node.properties.map((p) => [staticPropKey(p), thawed(p.value)]).filter(([key, value]) => key && value);
// Every string a constant's value holds; `known` has the strings of the constants declared before it.
function stringsIn(node, known) {
  const value = thawed(node);
  if (value?.type === "Literal") return typeof value.value === "string" ? [value.value] : [];
  if (value?.type === "Identifier") return known.get(value.name) || [];
  if (value?.type === "ArrayExpression") return value.elements.flatMap((el) => stringsIn(el, known));
  return value?.type === "ObjectExpression" ? propertiesOf(value).flatMap(([, v]) => stringsIn(v, known)) : [];
}
const word = (name, reEsc) => String.raw`(?<![\w$.])${reEsc(name)}`;
// The members of one object, each with the code that uses it: `COLUMNS.approved` (`owner` is what stands before the key).
function memberUses(node, owner, known, reEsc) {
  return propertiesOf(node).flatMap(([key, value]) => {
    const use = String.raw`${owner}\s*\.\s*${reEsc(key)}(?![\w$])`;
    if (value.type !== "ObjectExpression") return [{ strings: stringsIn(value, known), use }];
    return memberUses(value, String.raw`(?<![\w$])${reEsc(key)}`, known, reEsc);
  });
}
// The constants of one module: what it declares outside its functions, and the members of the object it returns. A key
// of a request (`attributes: ["X"]`) inside a function is no constant. `use` matches the code that uses the constant.
function moduleConstants(source, reEsc) {
  const { factory, returned, error } = parseDefineModule(source);
  if (error || factory?.body?.type !== "BlockStatement") return [];
  const known = new Map();
  const declared = factory.body.body.filter((s) => s.type === "VariableDeclaration").flatMap((s) => s.declarations)
    .filter((d) => d.id.type === "Identifier" && d.init).flatMap(({ id, init }) => {
      const value = thawed(init);
      const strings = stringsIn(value, known);
      known.set(id.name, strings);
      const whole = { strings, use: String.raw`${word(id.name, reEsc)}(?![\w$]|\s*[:.[])` };
      return value.type === "ObjectExpression" ? [whole, ...memberUses(value, word(id.name, reEsc), known, reEsc)] : [whole];
    });
  const exported = thawed(returned);
  return [...declared, ...(exported?.type === "ObjectExpression" ? memberUses(exported, String.raw`[\w$]`, known, reEsc) : [])];
}
function constantsOf(ctx, { reEsc }) {
  ctx._moduleConstants ??= [...ctx.modules.values()].flatMap((source) => moduleConstants(source, reEsc));
  return ctx._moduleConstants;
}
// Whether the code of a start holds the string `value`, spelled out or through a constant.
function holdsString(value, sources, ctx, helpers) {
  const spelled = String.raw`(["'\`])${helpers.reEsc(value)}\1`;
  const uses = constantsOf(ctx, helpers).filter((c) => c.strings.includes(value)).map((c) => c.use);
  return [spelled, ...uses].some((use) => { const re = new RegExp(use); return sources.some((s) => re.test(s)); });
}
// The starts of one guarded process: those that name it, else those that name none of the page's processes.
function startsOfProcess(name, starts, names, ctx, helpers) {
  const naming = (process) => starts.filter((s) => holdsString(process, s.sources, ctx, helpers));
  const own = name === null ? [] : naming(name);
  if (own.length) return own;
  const named = new Set(names.flatMap(naming));
  return starts.filter((s) => !named.has(s));
}
function judgeGuard(vk, ctx, helpers, { starts, missing }) {
  const { esc } = helpers;
  const open = vk.guarded.flatMap(({ name, attributes }) => {
    const own = startsOfProcess(name, starts, vk.names, ctx, helpers);
    if (!own.length) return [`no start of ${nameText({ name }, esc)} was found on the page`];
    return own.flatMap(({ via, sources }) => {
      const asked = readsDatabase(sources) ? sources.map(withoutPageReads) : [];
      const unread = attributes.filter((a) => !holdsString(a, asked, ctx, helpers));
      return unread.length ? [`${via} starts ${nameText({ name }, esc)} without reading ${listText(unread, esc)} from the database`] : [];
    });
  });
  if (!open.length) return [DONE, `the start reads the database before it sends ${code(RUN_REQUEST)}`, "ok"];
  return [VERIFY, `${open.join("; ")}${unfiled(missing, helpers)} — the value on the page may be older than the record; name each value in the \`attributes\` of the load (${RECIPE})`, "unverified"];
}

// `--built.processStartCheck`: [{ page, process, outcome: "completed", pageData: "updated" | "stale",
//   secondStart: "refused" | "started" | "not applicable" }] — `page` is the page key, `main` when left out.
function resolveProcessStartCheckVk(vk, ctx, { esc }) {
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
  if (record.pageData !== "updated") return [VERIFY, "record `pageData`: whether the page showed the new values after the process (`updated`) or the old ones (`stale`)", "unverified"];
  if (vk.guarded && !["refused", "not applicable"].includes(record.secondStart))
    return [VERIFY, "press the button again and record `secondStart`: `refused`, `started`, or `not applicable` when completing the process does not change what Classic checks", "unverified"];
  return [DONE, `${name} started from the button and completed; the page showed the new values${vk.guarded && record.secondStart === "refused" ? " and refused a second start" : ""}`, "ok"];
}
export const PROCESS_RETURN_VK_RESOLVERS = Object.freeze([["processreturn", withStarts("the reload after the process page", judgeReload)],
  ["processguard", withStarts("the check before the start", judgeGuard)],
  ["processstartcheck", resolveProcessStartCheckVk]]);
