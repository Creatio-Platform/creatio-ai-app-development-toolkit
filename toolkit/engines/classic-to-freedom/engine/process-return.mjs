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

import { code, plainObject, MISSING, VERIFY, DONE } from "./process-page.mjs";

const RUN_REQUEST = "crt.RunBusinessProcessRequest";
const RESUME_REQUEST = "crt.HandleViewModelResumeRequest";
const LOAD_REQUEST = "crt.LoadDataRequest";
const SAVE_REQUEST = "crt.SaveRecordRequest";
const RECIPE = "`process-page.md` → *Returning from the process page*";
const RUNTIME_NAME = "the process named at runtime";

// ---- which pages owe it ------------------------------------------------------------------------------------------

// A process not followed yet, or one whose pages are a recorded boundary, may open a page; one recorded with an
// empty `userTasks` opens none.
const opensPage = (p) => !p?.userTasks || p.userTasks.length > 0;
const unionOf = (guards) => [...new Set(guards.flatMap((g) => g.attributes))];
// The starts that open a page: `[{ from, processes: [{ name, attributes }] }]`, one entry per page (or section).
// `name` is null for a runtime start no recorded process accounts for. `recordedFor(siteIds)` names the recorded
// processes of a page's runtime sites.
export function returningStarts(facts, { byName, siteIds, recordedFor }) {
  return facts.map((f) => {
    const guards = f.guards || [];
    const named = f.names.map((name) => ({ name, entry: byName.get(name), attributes: unionOf(guards.filter((g) => g.names.includes(name))) }));
    const sites = siteIds(f);
    const recorded = recordedFor(sites).filter((p) => !f.names.includes(p.name));
    const atRuntime = sites.length && !recorded.length ? [{ name: null }] : recorded;
    const runtime = atRuntime.map((p) => ({ name: p.name, entry: p.name === null ? undefined : p, attributes: unionOf(guards.filter((g) => g.runtime)) }));
    return { from: f.from, processes: [...named, ...runtime].filter((p) => opensPage(p.entry)).map(({ name, attributes }) => ({ name, attributes })) };
  }).filter((s) => s.processes.length);
}

const nameText = (p, esc) => (p.name === null ? RUNTIME_NAME : code(esc(p.name)));
const listText = (names, esc) => names.map((n) => code(esc(n))).join(", ");

// The plan's lines under `### Processes this page starts`.
export function processReturnPlanLines(starts, esc) {
  if (!starts.length) return [];
  return [`**Returning from the process page:** the platform shows the page again without reading its data, so the page that starts the process reloads it (${RECIPE}):`,
    ...starts.map(({ from, processes }) => {
      const guarded = processes.filter((p) => p.attributes.length);
      const checks = guarded.map((p) => `before ${nameText(p, esc)} it reads ${listText(p.attributes, esc)} from the database, the value(s) the Classic code checks`);
      return `- the ${esc(from)} reloads its data after ${processes.map((p) => nameText(p, esc)).join(", ")}${checks.length ? `; ${checks.join("; ")}` : ""}`;
    }), ""];
}

// The rows of one page. `list` marks the list page, which has no record of its own to save.
export function processReturnRows(processes, esc, { list = false } = {}) {
  const names = processes.map((p) => nameText(p, esc)).join(", ");
  const guarded = processes.filter((p) => p.attributes.length);
  const attributes = [...new Set(guarded.flatMap((p) => p.attributes))];
  return [
    { deliverableId: "process-return", label: `[process start] the page reads its data again when the user returns from the page of ${names} (${RECIPE})`,
      vk: { type: "processreturn", list } },
    ...(guarded.length ? [{ deliverableId: "process-start-guard",
      label: `[process start] the start reads ${listText(attributes, esc)} from the database before it starts ${guarded.map((p) => nameText(p, esc)).join(", ")}`,
      vk: { type: "processguard", attributes, unguarded: processes.length - guarded.length } }] : []),
    ...processes.map((p) => ({ deliverableId: `process-start-check:${p.name ?? "runtime"}`,
      label: `[process start] stand check: start ${nameText(p, esc)} from its button on the page, complete it and look at the page again`,
      vk: { type: "processstartcheck", process: p.name, guarded: p.attributes.length > 0 } })),
  ];
}

// ---- the plan-vs-built rows --------------------------------------------------------------------------------------

const sends = (sources, request, helpers) => sources.some((s) => helpers.typeSent(s, request));
// The ways the built page starts a process: each handler whose code (with the module functions it reaches) sends the
// run request, and each element that fires it itself. A page handler of the run request takes part in every start.
// Returns `{ starts: [{ via, sources }], missing }`, or null when the page's handlers cannot be read.
function builtStarts(ctx, helpers) {
  const { esc, handlerEntries, reachedSources, firedRequests } = helpers;
  const entries = handlerEntries(ctx);
  if (!entries) return null;
  const around = reachedSources(entries.get(RUN_REQUEST) || [], ctx);
  const missing = new Set(around.missing);
  const starts = ctx.ops.filter((o) => firedRequests(o).includes(RUN_REQUEST)).map((o) => ({ via: code(esc(o.name)), sources: around.sources }));
  for (const [request, bodies] of entries) {
    if (request === RUN_REQUEST) continue;
    for (const body of bodies) {
      const reached = reachedSources([body], ctx);
      reached.missing.forEach((m) => missing.add(m));
      if (sends(reached.sources, RUN_REQUEST, helpers)) starts.push({ via: `the handler of ${code(esc(request))}`, sources: [...reached.sources, ...around.sources] });
    }
  }
  return { starts, missing: [...missing] };
}
const unfiled = (missing, { unfiledModuleText }) => (missing.length ? ` (${unfiledModuleText(missing[0])})` : "");
// The starts of the page, or the verdict that says why they cannot be judged.
function readStarts(ctx, what, helpers) {
  if (ctx.entryAbsent) return { verdict: helpers.absentEntry(ctx, what) };
  const built = builtStarts(ctx, helpers);
  if (!built) return { verdict: [VERIFY, `${what} not checked: the page entry carries no readable \`handlers\` — pass get-page's bundle whole`, "unverified"] };
  if (built.starts.length) return { built };
  return { verdict: [VERIFY, `nothing on the page sends ${code(RUN_REQUEST)}${unfiled(built.missing, helpers)} — build the start, or record the decision that drops it (\`--decide D<N>\`)`, "unverified"] };
}

const SAVES_AT_START = /\bsaveAtProcessStart["']?\s*:\s*(?:true|!0)\b/;
const READS_UNSAVED = /\bHasUnsavedData\b/;
// The reload overwrites what the user typed and did not save. The start keeps it by saving the record first, or the
// resume handler looks at the page's unsaved-changes flag.
function keepsEdits(built, resume, ctx, helpers) {
  if (resume.some((s) => READS_UNSAVED.test(s))) return true;
  const config = JSON.stringify(plainObject(ctx.page).viewConfig ?? null);
  return built.starts.every(({ sources }) => sources.some((s) => SAVES_AT_START.test(s)) || sends(sources, SAVE_REQUEST, helpers)
    || SAVES_AT_START.test(config));
}
function resolveProcessReturnVk(vk, ctx, helpers) {
  const { built, verdict } = readStarts(ctx, "the reload after the process page", helpers);
  if (verdict) return verdict;
  const resume = helpers.reachedSources(helpers.handlerEntries(ctx).get(RESUME_REQUEST) || [], ctx);
  const starter = built.starts.map((s) => s.via).join(", ");
  if (!sends(resume.sources, LOAD_REQUEST, helpers)) {
    return [VERIFY, `${starter} starts a process, and no ${code(RESUME_REQUEST)} handler sends ${code(LOAD_REQUEST)}${unfiled(resume.missing, helpers)} — the page keeps the values from before the process; add the handler (${RECIPE})`, "unverified"];
  }
  if (!vk.list && !keepsEdits(built, resume.sources, ctx, helpers)) {
    return [VERIFY, `the reload drops the edits the user did not save: start the process with \`saveAtProcessStart: true\` (${RECIPE})`, "unverified"];
  }
  return [DONE, `a ${code(RESUME_REQUEST)} handler sends ${code(LOAD_REQUEST)}`, "ok"];
}

// A read of the database in client code: a data model created and loaded, a query, or a call of a server service.
const LOADS_MODEL = [/\bModel\s*\.\s*create\s*\(/, /\.\s*load\s*\(/];
const OTHER_READ = /\b(?:EntitySchemaQuery|SelectQuery|HttpClientService)\b/;
const readsDatabase = (sources) => sources.some((s) => OTHER_READ.test(s)) || LOADS_MODEL.every((re) => sources.some((s) => re.test(s)));
function resolveProcessGuardVk(vk, ctx, helpers) {
  const { esc, reEsc } = helpers;
  const { built, verdict } = readStarts(ctx, "the check before the start", helpers);
  if (verdict) return verdict;
  // A constant that holds a column name stands outside the functions the start reaches.
  const names = (a, sources) => sources.some((s) => new RegExp(String.raw`\b${reEsc(a)}\b`).test(s))
    || [...ctx.modules.values()].some((s) => new RegExp(String.raw`(["'\`])${reEsc(a)}\1`).test(s));
  const open = built.starts.filter(({ sources }) => !readsDatabase(sources) || !vk.attributes.some((a) => names(a, sources)));
  // Which process a start names is not always readable, so a page that also starts a process Classic does not guard is
  // held to one guarded start per guarded process.
  if (open.length <= vk.unguarded && open.length < built.starts.length) return [DONE, `the start reads the database before it sends ${code(RUN_REQUEST)}`, "ok"];
  return [VERIFY, `${open.map((s) => s.via).join(", ")} starts the process without reading ${listText(vk.attributes, esc)} from the database${unfiled(built.missing, helpers)} — the value on the page may be older than the record (${RECIPE})`, "unverified"];
}

// `--built.processStartCheck`: [{ page, process, outcome: "completed", pageData: "updated" | "stale",
//   secondStart: "refused" | "started" | "not applicable" }] — `page` is the page key, `main` when left out.
function resolveProcessStartCheckVk(vk, ctx, { esc }) {
  const all = Array.isArray(ctx.root?.processStartCheck) ? ctx.root.processStartCheck.map(plainObject) : [];
  const record = all.findLast((r) => (r.page || "main") === ctx.pageKey && (vk.process === null || r.process === vk.process));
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
export const PROCESS_RETURN_VK_RESOLVERS = Object.freeze([["processreturn", resolveProcessReturnVk], ["processguard", resolveProcessGuardVk],
  ["processstartcheck", resolveProcessStartCheckVk]]);
