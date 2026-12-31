// A PAGE THAT STARTS A PROCESS OPENING A PAGE. The process page opens over the page that started it, and the platform
// shows that page again without reading its data. These checks hold a build to three things: the page reads its data
// again when the user returns, the values the Classic start code checks are read from the database before the start, and the
// path is exercised from the button. The Classic side is the `MbMigrationBench` contract page; the built side is the
// recorded v3 form page (`mbcontract-v3-recorded`), whose Start approval lives in a client module.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assembleBuilt, PROCESS_FILE } from "../engine/assemble.mjs";

const PROCESS = "MbApproveContractProcess";
const FORM = "UsrMbContractsV3App_FormPageModule", AMOUNT = "UsrMbContractsV3App_ContractAmountModule";
const RETURN = "[process start] the page reads its data again";
const GUARD = "[process start] the start reads";
const STAND = "[process start] stand check";

export async function runProcessReturnChecks({ check, runMigration, renderVerify, checklistOpts, CLEAN_SEED, FIX }) {
  const classic = (f) => fs.readFileSync(path.join(FIX, "launched-processes", f), "utf8");
  const recordedDir = path.join(FIX, "mbcontract-v3-recorded");
  const recorded = (f) => fs.readFileSync(path.join(recordedDir, f), "utf8");
  const BASE = classic("MbBaseDocumentPage.js"), CONTRACT = classic("MbContractPage.js"), SECTION = classic("MbContractSection.js");
  const TASK = { element: "ApproveContractPageUserTask", page: "MbApproveContractProcessPage", ui: "freedom" };
  const followed = (extra, name = PROCESS) => ({ resolved: true, processes: [{ name, ...(extra || { userTasks: [TASK] }) }] });
  const manifest = (over = {}) => ({
    entity: "MbContract", seed: [...CLEAN_SEED, { pkg: "MbMigrationBench", body: BASE }],
    schemas: [{ pkg: "MbMigrationBench", body: CONTRACT }], section: [{ pkg: "MbMigrationBench", body: SECTION }],
    launchedProcesses: followed(), ...over,
  });
  const edit = (src, from, to) => {
    if (!src.includes(from)) throw new Error(`fixture edit: \`${from.slice(0, 60)}\` is not in the source`);
    return src.replace(from, to);
  };
  const rowsOf = (md, label) => md.split("\n").filter((l) => l.includes(label));

  // ---- the built page, as recorded and with the pieces the rule asks for
  const bundle = JSON.parse(recorded("bundle-main.json"));
  const page = { schemaName: bundle.name, parentSchemaName: "PageWithTabsFreedomTemplate", viewConfig: bundle.viewConfig,
    handlers: bundle.handlers, deps: bundle.deps, args: bundle.args, validators: bundle.validators, converters: bundle.converters };
  const formSrc = recorded(`modules/${FORM}.js`), amountSrc = recorded(`modules/${AMOUNT}.js`);
  const withHandler = (entry) => ({ ...page, handlers: edit(page.handlers, "[", `[\n${entry},`) });
  const RESUME = `{ request: "crt.HandleViewModelResumeRequest", handler: async (request, next) => {
    const result = await next?.handle(request); await contractPage.refreshAfterProcess(request); return result; } }`;
  const REFRESH = `async function refreshAfterProcess(request) {
    const {$context} = request;
    if (!(await $context.MbProcessStarted) || (await $context.HasUnsavedData)) { return; }
    await sdk.HandlerChainService.instance.process({ type: "crt.LoadDataRequest", refreshDataConfig: {mode: "RefreshAll"}, $context, scopes: [...request.scopes] });
  }
  async function startApproval(request) {`;
  const refreshing = edit(edit(formSrc, "async function startApproval(request) {", REFRESH), "startApproval,", "startApproval,\n\t\trefreshAfterProcess,");
  const DB_READ = `async function canStartApproval($context) {
    const model = await sdk.Model.create("MbContract");
    const [row] = await model.load({attributes: ["MbApproved"], parameters: [{type: sdk.ModelParameterType.PrimaryColumnValue, value: await $context.Id}]});
    if (row?.MbApproved) { return false; }`;
  const rereading = edit(refreshing, "async function canStartApproval($context) {", DB_READ);
  const built = (form, main = page, extra = {}) => ({ pages: { main }, modules: { [FORM]: form, [AMOUNT]: amountSrc }, ...extra });

  const m = manifest(), run = runMigration(m), opts = checklistOpts(m);
  const verify = (payload, label) => rowsOf(renderVerify(run, opts, payload).markdown, label).join("\n");

  // ---- the page reads its data again
  const asRecorded = verify(built(formSrc), RETURN);
  check("process return: the recorded page starts the approval process and never reads its data again — the row stays open and names the resume handler to add",
    () => /⚠ verify/.test(asRecorded) && /crt\.HandleViewModelResumeRequest/.test(asRecorded) && /crt\.LoadDataRequest/.test(asRecorded), () => asRecorded);
  const complete = verify(built(rereading, withHandler(RESUME)), RETURN);
  check("process return: a resume handler that reloads the data through the page's module closes the row", () => /✅ Done/.test(complete), () => complete);
  const onlySource = (mod, main = withHandler(RESUME)) => verify({ pages: { main }, modules: mod }, RETURN);
  const unfiled = onlySource({ [AMOUNT]: amountSrc });
  check("process return: with the page's module not filed the row stays open and names the source to add",
    () => /⚠ verify/.test(unfiled) && unfiled.includes(`reads/modules/${FORM}.js`), () => unfiled);
  const NO_FLAG = "if (!(await $context.MbProcessStarted)) { return; }";
  const reloading = (first) => verify(built(edit(rereading, "if (!(await $context.MbProcessStarted) || (await $context.HasUnsavedData)) { return; }", first), withHandler(RESUME)), RETURN);
  const loses = reloading(NO_FLAG);
  check("process return: a reload that does not look at the unsaved-changes flag stays open — it drops the user's edits",
    () => /⚠ verify.*HasUnsavedData/.test(loses), () => loses);
  const savesAtStart = verify(built(edit(edit(rereading, " || (await $context.HasUnsavedData)", ""), "saveAtProcessStart: false", "saveAtProcessStart: true"), withHandler(RESUME)), RETURN);
  check("process return: a save at the start does not protect the edits made before a later return, so the flag is still owed",
    () => /⚠ verify.*HasUnsavedData/.test(savesAtStart), () => savesAtStart);
  const otherLoad = { ...page, handlers: edit(page.handlers, "[", `[ { request: "crt.HandleViewModelInitRequest", handler: async (request, next) => {
    await next?.handle(request); await contractPage.refreshAfterProcess(request); } },`) };
  check("process return: a reload some other handler sends does not close the row", () => /⚠ verify/.test(verify(built(rereading, otherLoad), RETURN)));
  check("process return: a resume handler that only sets the unsaved-changes flag still drops the edits",
    () => ['await $context.set("HasUnsavedData", false);', '$context.attributes["HasUnsavedData"] = false;', "$context.HasUnsavedData = false;"].every((w) => /⚠ verify.*HasUnsavedData/.test(reloading(`${NO_FLAG} ${w}`)))
      && /✅ Done/.test(reloading('if ($context.attributes["HasUnsavedData"] === true) { return; }')), () => reloading(`${NO_FLAG} $context.HasUnsavedData = false;`));
  const commented = edit(rereading, 'await sdk.HandlerChainService.instance.process({ type: "crt.LoadDataRequest"', '// type: "crt.LoadDataRequest"\n await noop({ kind: "none"');
  check("process return: a reload named only in a comment does not close the row", () => /⚠ verify/.test(verify(built(commented, withHandler(RESUME)), RETURN)));
  const idle = verify(built(edit(rereading, 'type: "crt.RunBusinessProcessRequest"', 'type: "usr.OtherRequest"'), withHandler(RESUME)), RETURN);
  check("process return: a page on which nothing starts the process keeps the row open", () => /⚠ verify.*nothing on the page sends/.test(idle), () => idle);
  check("process return: a page nobody read, and one whose handlers cannot be read, keep the row open",
    () => [{}, { pages: { main: { ...page, handlers: undefined } } }].every((p) => /⚠ verify/.test(verify(p, RETURN))));

  // ---- a button that fires the run request itself: the page's own handler of that request takes part in the start
  const button = { name: "StartApprovalButton", type: "crt.Button", clicked: { request: "crt.RunBusinessProcessRequest", params: { processName: PROCESS } } };
  const direct = (handlers) => ({ pages: { main: { schemaName: "UsrDirect", viewConfig: [button], handlers } } });
  const INLINE_RESUME = `{ request: "crt.HandleViewModelResumeRequest", handler: async (request, next) => { await next?.handle(request);
    if (await request.$context.HasUnsavedData) { return; }
    await sdk.HandlerChainService.instance.process({ type: "crt.LoadDataRequest", refreshDataConfig: {mode: "RefreshAll"}, $context: request.$context }); } }`;
  const RUN_CHECK = `{ request: "crt.RunBusinessProcessRequest", handler: async (request, next) => { const model = await sdk.Model.create("MbContract");
    const [row] = await model.load({attributes: ["MbApproved"]}); if (row.MbApproved) { return; } return next?.handle(request); } }`;
  check("process return: a button that fires the run request itself is held to the same reload",
    () => /⚠ verify/.test(verify(direct("[]"), RETURN)) && /✅ Done/.test(verify(direct(`[${INLINE_RESUME}]`), RETURN)),
    () => [verify(direct("[]"), RETURN), verify(direct(`[${INLINE_RESUME}]`), RETURN)]);
  check("process start check: a button's start is guarded by the page's own handler of the run request",
    () => /⚠ verify/.test(verify(direct(`[${INLINE_RESUME}]`), GUARD)) && /✅ Done/.test(verify(direct(`[${RUN_CHECK}]`), GUARD)),
    () => [verify(direct(`[${INLINE_RESUME}]`), GUARD), verify(direct(`[${RUN_CHECK}]`), GUARD)]);

  // ---- the recipe the build copies
  const guide = fs.readFileSync(path.join(FIX, "..", "..", "..", "..", "skills", "classic-to-freedom-migration", "references", "process-page.md"), "utf8");
  const [recipeStart, recipeReturn] = guide.split("### Returning from the process page")[1].split("```js")[1].split("```")[0].split("// in the handler of crt.HandleViewModelResumeRequest");
  const recipePage = (start, back) => ({ pages: { main: { schemaName: "UsrRecipe", viewConfig: [], deps: '["UsrStart"]', args: "(starts)", handlers: `[
    { request: "usr.StartApproval", handler: async (request) => { await starts.startApproval(request); } },
    { request: "crt.HandleViewModelResumeRequest", handler: async (request, next) => { //${back} } }]` } },
    modules: { UsrStart: `define("UsrStart", ["@creatio-devkit/common"], function(sdk) { ${start} return { startApproval }; });` } });
  check("process return: the recipe of the migration guide closes the reload row and the database read row",
    () => [RETURN, GUARD].every((row) => /✅ Done/.test(verify(recipePage(recipeStart, recipeReturn), row))), () => [RETURN, GUARD].map((row) => verify(recipePage(recipeStart, recipeReturn), row)));
  const at = (text) => recipeStart.indexOf(text);
  check("process return: the recipe saves the record before it reads it, and reads it before it starts the process",
    () => at("crt.SaveRecordRequest") > 0 && at("crt.SaveRecordRequest") < at("model.load") && at("model.load") < at("crt.RunBusinessProcessRequest"), () => recipeStart);

  // The start of the recipe, run on one record: what it sends, in order, and whether the process started.
  const startModule = `export const startOf = (sdk) => { ${recipeStart} return startApproval; };`;
  const { startOf } = await import(`data:text/javascript,${encodeURIComponent(startModule)}`);
  const startOn = async ({ mode = "update", unsaved = false, canSave = true, approved = false, answer = { success: true } }) => {
    const sent = [], state = { Id: "1", PrimaryModelMode: mode, HasUnsavedData: unsaved };
    const answers = { "crt.SaveRecordRequest": canSave, "crt.RunBusinessProcessRequest": answer };
    const sdk = { ModelParameterType: {}, HandlerChainService: { instance: { process: async ({ type }) => { sent.push(type.split(".")[1].replace("Request", "")); return answers[type]; } } },
      Model: { create: async () => ({ load: async () => { sent.push("read"); return [{ MbApproved: approved }]; } }) } };
    await startOf(sdk)({ $context: { ...state, set: async (name, value) => { state[name] = value; } }, scopes: [] });
    return `${sent.join()}${state.UsrProcessStarted ? " reloads" : ""}`;
  };
  const recipeRuns = {
    "a new record is refused and not saved": [{ mode: "create", unsaved: true }, ""],
    "a copied record is refused and not saved": [{ mode: "copy", unsaved: true }, ""],
    "an unchanged record starts without a save, so edit rights and empty required fields do not matter": [{ canSave: false }, "read,RunBusinessProcess reloads"],
    "unsaved edits are saved before the read": [{ unsaved: true }, "SaveRecord,read,RunBusinessProcess reloads"],
    "edits that cannot be saved stop the start": [{ unsaved: true, canSave: false }, "SaveRecord"],
    "an approved record is refused": [{ approved: true }, "read"],
    "a failed start keeps the reload on": [{ answer: undefined }, "read,RunBusinessProcess reloads"],
  };
  for (const [title, [record, want]] of Object.entries(recipeRuns)) {
    const got = await startOn(record);
    check(`process return: in the recipe ${title}`, () => got === want, () => got);
  }

  // ---- the values the Classic code checks are read from the database
  check("process start check: the plan names the value the Classic start checks, and what the page reloads",
    () => /before `MbApproveContractProcess` it reads `MbApproved` from the database/.test(run.plan) && /the page MbContractPage reloads its data after `MbApproveContractProcess`/.test(run.plan),
    () => rowsOf(run.plan, "Returning from"));
  const stale = verify(built(refreshing, withHandler(RESUME)), GUARD);
  check("process start check: a start that looks only at the value on the page stays open and names the value", () => /⚠ verify.*without reading .MbApproved. from the database/.test(stale), () => stale);
  const reread = verify(built(rereading, withHandler(RESUME)), GUARD);
  check("process start check: a start that loads the value first closes the row", () => /✅ Done/.test(reread), () => reread);
  const otherValue = edit(rereading, 'attributes: ["MbApproved"]', 'attributes: ["MbNumber"]').replace("row?.MbApproved", "row?.MbNumber");
  check("process start check: a database read of another value does not close the row", () => /⚠ verify/.test(verify(built(otherValue, withHandler(RESUME)), GUARD)));

  const unrelated = edit(refreshing, "async function canStartApproval($context) {", `async function canStartApproval($context) {
    const model = await sdk.Model.create("Contact"); await model.load({attributes: ["Name"]});
    if ((await $context.MbApproved) || (await $context["MbApproved"]) || (await $context.get("MbApproved"))) { return false; }`);
  check("process start check: a read of another object beside a check of the page's own value does not close the row",
    () => /⚠ verify.*without reading .MbApproved./.test(verify(built(unrelated, withHandler(RESUME)), GUARD)), () => verify(built(unrelated, withHandler(RESUME)), GUARD));
  // Two starts on one page: `methods` is the Classic side, `handlers` the built one.
  const classicRun = (methods, processes) => {
    const mf = manifest({ schemas: [{ pkg: "MbMigrationBench", body: `define("MbContractPage",[],function(){return{entitySchemaName:"MbContract",methods:{${methods}},diff:[]};});` }],
      launchedProcesses: { resolved: true, processes: processes.map((name) => ({ name, userTasks: [TASK] })), evidence: "a system setting names the other one" } });
    const result = runMigration(mf);
    return (payload, label) => rowsOf(renderVerify(result, checklistOpts(mf), payload).markdown, label).join("\n");
  };
  const reading = (attributes) => `const model = await sdk.Model.create("MbContract"); const [row] = await model.load({attributes: ${attributes}}); if (row.MbApproved) { return; }`;
  const starting = (request, name, reads) => `{ request: "${request}", handler: async (request, next) => {
    ${reads ? reading(reads) : ""}
    await sdk.HandlerChainService.instance.process({ type: "crt.RunBusinessProcessRequest", processName: ${name}, saveAtProcessStart: true, $context: request.$context }); } }`;
  const onPage = (...handlers) => ({ pages: { main: { schemaName: "UsrTwo", viewConfig: [], handlers: `[${handlers.join(",")}]`, deps: '["UsrNames"]', args: "(names)" } } });
  const launch = (name) => `ProcessModuleUtilities.executeProcess({sysProcessName:"${name}"})`;
  const twoValues = classicRun(`mbRun:function(){if(this.get("MbApproved")||this.get("MbStatus")){return;}${launch("MbOne")};}`, ["MbOne"]);
  const partly = twoValues(onPage(starting("usr.One", '"MbOne"', '["MbApproved"]')), GUARD);
  check("process start check: every value Classic checks is read — one of two leaves the row open and names the other",
    () => /⚠ verify.*without reading .MbStatus. from/.test(partly) && /✅ Done/.test(twoValues(onPage(starting("usr.One", '"MbOne"', '["MbApproved", "MbStatus"]')), GUARD)), () => partly);
  const mixed = classicRun(`mbA:function(){if(this.get("MbApproved")){return;}${launch("MbOne")};},mbB:function(){${launch("MbTwo")};}`, ["MbOne", "MbTwo"]);
  const wrongOne = mixed(onPage(starting("usr.One", '"MbOne"', ""), starting("usr.Two", '"MbTwo"', '["MbApproved"]')), GUARD);
  check("process start check: the read belongs to the start of the guarded process — a read in the other start does not count, and the other start owes none",
    () => /⚠ verify.*usr\.One.*MbOne/.test(wrongOne) && !/usr\.Two/.test(wrongOne)
      && /✅ Done/.test(mixed(onPage(starting("usr.One", '"MbOne"', '["MbApproved"]'), starting("usr.Two", '"MbTwo"', "")), GUARD)), () => wrongOne);
  const constants = { "UsrNames": 'define("UsrNames", [], function() { return { ONE: "MbOne", COLUMNS: ["MbNumber", "MbApproved"] }; });' };
  const byConstant = { ...onPage(starting("usr.One", "names.ONE", "names.COLUMNS"), starting("usr.Two", '"MbTwo"', "")), modules: constants };
  check("process start check: a process and a value named through a constant of a filed module are recognised", () => /✅ Done/.test(mixed(byConstant, GUARD)), () => mixed(byConstant, GUARD));
  const requestKeys = { UsrOther: `define("UsrOther", [], function() {
    async function summary() { const model = await sdk.Model.create("MbContract"); return model.load({attributes: ["MbApproved"]}); }
    function other() { return { processName: "MbOne" }; }
    return { summary, other }; });` };
  const byKey = mixed({ ...onPage(starting("usr.One", '"MbOne"', '["Name"]'), starting("usr.Two", '"MbTwo"', "")), modules: requestKeys }, GUARD);
  check("process start check: a request key of another function that holds the value or the process name is no constant",
    () => /⚠ verify.*usr\.One.*without reading .MbApproved./.test(byKey) && !/usr\.Two/.test(byKey), () => byKey);
  const module = (body) => ({ UsrNames: `define("UsrNames", [], function() { ${body} });` });
  const oneRead = (columns, body) => mixed({ ...onPage(starting("usr.One", '"MbOne"', columns), starting("usr.Two", '"MbTwo"', "")), modules: module(body) }, GUARD);
  check("process start check: a constant counts by the member that is used — another member of the same object does not",
    () => /✅ Done/.test(oneRead("[names.COLUMNS.approved]", 'const COLUMNS = Object.freeze({ approved: "MbApproved", number: "MbNumber" }); return { COLUMNS };'))
      && /⚠ verify/.test(oneRead("[names.COLUMNS.number]", 'const COLUMNS = Object.freeze({ approved: "MbApproved", number: "MbNumber" }); return { COLUMNS };'))
      && /✅ Done/.test(oneRead("names.GUARDED", 'const APPROVED = "MbApproved"; const GUARDED = [APPROVED]; return { GUARDED };'))
      && /✅ Done/.test(oneRead("[names.COLUMNS.approved]", 'return { COLUMNS: { approved: "MbApproved" } };')));
  const queried = (read) => mixed(onPage(`{ request: "usr.One", handler: async (request) => { ${read}
    await sdk.HandlerChainService.instance.process({ type: "crt.RunBusinessProcessRequest", processName: "MbOne" }); } }`), GUARD);
  check("process start check: a query or a service call that names the value is a read, and one that does not is not",
    () => ['const query = new SelectQuery("MbContract"); query.addColumn("MbApproved"); await query.execute();', 'await new sdk.HttpClientService().post(url, {columns: ["MbApproved"]});'].every((read) => /✅ Done/.test(queried(read)))
      && ['const query = new SelectQuery("MbContract"); query.addColumn("MbNumber"); await query.execute();', 'new SelectQuery("MbContract").addColumn("MbApproved");', 'await new sdk.HttpClientService().post(url, {});'].every((read) => /⚠ verify/.test(queried(read))));
  // ---- the read runs before the request is sent
  const SEND = 'await sdk.HandlerChainService.instance.process({ type: "crt.RunBusinessProcessRequest", processName: "MbOne", saveAtProcessStart: true });';
  const LOAD = 'const model = await sdk.Model.create("MbContract"); const [row] = await model.load({attributes: ["MbApproved"]});';
  const inHandler = (body) => mixed(onPage(`{ request: "usr.One", handler: async (request, next) => { ${body} } }`), GUARD);
  const inModule = (body) => mixed({ ...onPage('{ request: "usr.One", handler: async (request) => { await names.start(request); } }'), modules: module(body) }, GUARD);
  const readsFirst = {
    "a load before the request": inHandler(`${LOAD} if (row.MbApproved) { return; } ${SEND}`),
    "a load in a `try` before the request": inHandler(`let row; try { ${LOAD.replace("const [row]", "[row]")} } catch (e) { return; } if (row.MbApproved) { return; } ${SEND}`),
    "a load in the condition around the request": inHandler(`const isApproved = async () => { ${LOAD} return row.MbApproved; }; if (request.a && !(await isApproved())) { ${SEND} }`),
    "a load in the left operand of `||`": inHandler(`const read = async () => { ${LOAD} return row; }; if ((await read()).MbApproved || request.a) { return; } ${SEND}`),
    "a load behind `||` in an exit condition, which is false when the request is sent": inHandler(`const read = async () => { ${LOAD} return row; }; if (request.a || (await read()).MbApproved) { return; } ${SEND}`),
    "a load behind `||` before the `else` that sends": inHandler(`const read = async () => { ${LOAD} return row; }; if (request.a || (await read()).MbApproved) { request.b = 1; } else { ${SEND} }`),
    "a load behind a negated `&&` in an exit condition": inHandler(`const read = async () => { ${LOAD} return row; }; if (!(request.a && !(await read()).MbApproved)) { return; } ${SEND}`),
    "a load in the left operand of the request": inHandler(`const isFree = async () => { ${LOAD} return !row.MbApproved; }; (await isFree()) && (${SEND.replace(";", "").replace(/;$/, "")});`),
    "a load whose callback sends the request": inHandler(`const model = await sdk.Model.create("MbContract"); return model.load({attributes: ["MbApproved"]}).then(async ([row]) => { if (!row.MbApproved) { ${SEND} } });`),
    "a load in one module function before another one sends": inModule(`async function read() { ${LOAD} return row; } async function send() { ${SEND} }
      async function start() { if ((await read()).MbApproved) { return; } await send(); } return { start };`),
  };
  for (const [where, row] of Object.entries(readsFirst)) check(`process start check: ${where} is a read before the start`, () => /✅ Done/.test(row), () => row);
  const CHECK = `const isApproved = async () => { ${LOAD} return row.MbApproved; };`;
  const asked = (helper, start = `if (!(await canStart())) { return; } ${SEND}`) => inHandler(`${CHECK} const canStart = async () => { ${helper} }; ${start}`);
  Object.assign(readsFirst, {
    "a load behind `&&` in the answer of a helper that must say yes": asked("return request.isEdit && !(await isApproved());"),
    "a load after an early `return false` of the helper": asked("if (!request.isEdit) { return false; } return !(await isApproved());"),
    "a load behind `||` in the answer of a helper that must say no": asked("return request.isNew || (await isApproved());", `if (await canStart()) { return; } ${SEND}`),
    "a load in one arm of `? :` when the other arm says no": asked("return request.isEdit ? !(await isApproved()) : false;"),
    "a load in a helper that says no in its `catch`": asked("try { return !(await isApproved()); } catch (e) { return false; }"),
    "a load in a helper whose answer is kept in a constant": asked("return request.isEdit && !(await isApproved());", `const ok = await canStart(); if (!ok) { return; } ${SEND}`),
    "a load behind `&&` in a constant that must be true": inHandler(`${CHECK} const ok = request.isEdit && !(await isApproved()); if (ok) { ${SEND} }`),
    "a load in a module helper that must say yes": inModule(`async function canStart(request) { ${LOAD} return request.isEdit && !row.MbApproved; } async function start(request) { if (!(await canStart(request))) { return; } ${SEND} } return { start };`),
  });
  const readsLate = {
    "a load behind `||` in the answer of a helper that must say yes": asked("return request.isNew || !(await isApproved());"),
    "a load after an early `return true` of the helper": asked("if (request.isNew) { return true; } return !(await isApproved());"),
    "a load after an early `return true` of a helper whose answer is kept in a constant": asked("if (request.isNew) { return true; } return !(await isApproved());", `const ok = await canStart(); if (!ok) { return; } ${SEND}`),
    "a load behind `&&` in the answer of a helper that must say no": asked("return request.isEdit && (await isApproved());", `if (await canStart()) { return; } ${SEND}`),
    "a load in one arm of `? :` when the other arm says yes": asked("return request.isEdit ? !(await isApproved()) : true;"),
    "a load in a helper that says yes in its `catch`": asked("try { return !(await isApproved()); } catch (e) { return true; }"),
    "a load in a helper nobody waits for": asked("return request.isEdit && !(await isApproved());", `if (!canStart()) { return; } ${SEND}`),
    "a load in a helper that may end without an answer": asked("if (request.isEdit) { return isApproved(); }", `if (await canStart()) { return; } ${SEND}`),
    "a load behind `&&` in a variable that may get another value": inHandler(`${CHECK} let ok = request.isEdit && !(await isApproved()); if (request.a) { ok = true; } if (ok) { ${SEND} }`),
    "a load in a helper that calls itself": asked("return request.isEdit && (await canStart());"),
    "a load after the request": inHandler(`${SEND} ${LOAD} await request.$context.set("MbApproved", row.MbApproved);`),
    "a load after the call that sends the request": inModule(`async function send() { ${SEND} } async function start() { await send(); ${LOAD} } return { start };`),
    "a load in the other branch": inHandler(`if (request.a) { ${LOAD} } else { ${SEND} }`),
    "a load only one branch makes": inHandler(`if (request.a) { ${LOAD} if (row.MbApproved) { return; } } ${SEND}`),
    "a load behind `&&`": inHandler(`const read = async () => { ${LOAD} return row; }; request.a && (await read()); ${SEND}`),
    "a load behind `||`": inHandler(`const read = async () => { ${LOAD} return row; }; request.a || (await read()); ${SEND}`),
    "a load an `&&` in the exit condition may skip": inHandler(`const read = async () => { ${LOAD} return row; }; if (request.a && (await read()).MbApproved) { return; } ${SEND}`),
    "a load behind `||` in the condition around the request": inHandler(`const read = async () => { ${LOAD} return row; }; if (request.a || !(await read()).MbApproved) { ${SEND} }`),
    "a load behind `||` in a condition that does not leave": inHandler(`const read = async () => { ${LOAD} return row; }; if (request.a || (await read()).MbApproved) { request.b = 1; } ${SEND}`),
    "a load behind `??`": inHandler(`const read = async () => { ${LOAD} return row; }; const row = request.row ?? (await read()); ${SEND}`),
    "a load behind `??=`": inHandler(`const read = async () => { ${LOAD} return row; }; let row = request.row; row ??= await read(); ${SEND}`),
    "a load nobody waits for": inHandler(`const model = await sdk.Model.create("MbContract"); model.load({attributes: ["MbApproved"]}); ${SEND}`),
    "a load in a function that is never called": inHandler(`const read = async () => { ${LOAD} }; ${SEND}`),
    "a load before one of two requests": inHandler(`if (request.a) { ${SEND} return; } ${LOAD} if (row.MbApproved) { return; } ${SEND}`),
  };
  for (const [where, row] of Object.entries(readsLate)) check(`process start check: ${where} leaves the row open`, () => /⚠ verify.*without reading .MbApproved./.test(row), () => row);
  const nested = Array.from({ length: 40 }, (_, i) => `const f${i} = async () => (await f${i + 1}()) && (await f${i + 1}());`).join(" ");
  const endless = inHandler(`const a = b; const b = a; if (!a) { return; } ${nested} const f40 = async () => request.a; if (!(await f0())) { return; } ${SEND}`);
  check("process start check: helpers that call each other many times over and constants that name each other leave the row open", () => /⚠ verify/.test(endless), () => endless);
  const many = inHandler(`${LOAD} ${SEND.repeat(201)}`);
  check("process start check: a start with more ways to the request than the walk follows leaves the row open", () => /⚠ verify/.test(many), () => many);
  const bothInOne = inHandler(`if (request.a) { ${SEND.replace("MbOne", "MbTwo")} return; } ${LOAD} if (row.MbApproved) { return; } ${SEND}`);
  check("process start check: in a handler that starts two processes only the request of the guarded one owes the read", () => /✅ Done/.test(bothInOne), () => bothInOne);

  // ---- a constant is resolved in the module that uses it
  const TWO_COLUMNS = 'const COLUMNS = Object.freeze({ approved: "MbApproved", number: "MbNumber" });';
  check("process start check: an exported constant object counts by the member that is used, through the module's local name and a destructured one",
    () => /✅ Done/.test(oneRead("[names.COLUMNS.approved]", `${TWO_COLUMNS} return { COLUMNS };`)) && /⚠ verify/.test(oneRead("[names.COLUMNS.number]", `${TWO_COLUMNS} return { COLUMNS };`))
      && /⚠ verify/.test(inHandler(`const { number } = names.COLUMNS; ${LOAD.replace('["MbApproved"]', "[number]")} ${SEND}`)), () => oneRead("[names.COLUMNS.number]", `${TWO_COLUMNS} return { COLUMNS };`));
  const byModule = (column, other) => mixed({ ...onPage('{ request: "usr.One", handler: async (request) => { await names.start(request); } }'),
    modules: { ...module(`const COLUMN = "${column}"; async function start() { ${LOAD.replace('"MbApproved"', "COLUMN")} ${SEND} } return { start };`),
      UsrOther: `define("UsrOther", [], function() { const COLUMN = "${other}"; return { COLUMN }; });` } }, GUARD);
  check("process start check: a constant of the same name in another module does not count",
    () => /✅ Done/.test(byModule("MbApproved", "MbNumber")) && /⚠ verify/.test(byModule("MbNumber", "MbApproved")), () => byModule("MbNumber", "MbApproved"));
  check("process start check: a page that never starts the guarded process keeps the row open",
    () => /⚠ verify.*no start of .MbOne./.test(mixed(onPage(starting("usr.Two", '"MbTwo"', '["MbApproved"]')), GUARD)));
  const withRuntime = classicRun(`mbA:function(){${launch("MbOne")};},mbB:function(){ProcessModuleUtilities.executeProcess({sysProcessName:this.get("MbFlow")});}`, ["MbOne"]);
  const RUNTIME_STAND = "stand check: start the process named at runtime";
  const pressed = (...names) => withRuntime({ pages: {}, processStartCheck: names.map((process) => ({ process, button: "RunButton", outcome: "completed", pageData: "updated" })) }, RUNTIME_STAND);
  check("process start stand check: the record of a named process does not answer for the process named at runtime",
    () => /⚠ verify.*not exercised/.test(pressed("MbOne")) && /✅ Done/.test(pressed("MbOne", "MbOther")), () => [pressed("MbOne"), pressed("MbOne", "MbOther")]);

  // The Classic checks, by where the code makes them.
  const guardsOf = (methods, over = {}) => runMigration(manifest({ schemas: [{ pkg: "MbMigrationBench", body:
    `define("MbContractPage",[],function(){return{entitySchemaName:"MbContract",methods:{${methods}},diff:[]};});` }], ...over })).launchedProcesses.starts[0].processes[0].attributes.join();
  const RUN = `ProcessModuleUtilities.executeProcess({sysProcessName:"${PROCESS}",parameters:{Id:this.get("MbOther")}})`;
  const shapes = {
    "around the launch": [`mbRun:function(){if(!this.get("MbApproved")){${RUN};}}`, "MbApproved"],
    "in a short circuit": [`mbRun:function(){return this.$MbApproved||${RUN};}`, "MbApproved"],
    "through a local variable": [`mbRun:function(){var done=this.get("MbApproved");if(done){return;}${RUN};}`, "MbApproved"],
    "in the method that calls the launching one": [`mbClick:function(){if(this.get("MbApproved")){return;}this.mbRun();},mbRun:function(){${RUN};}`, "MbApproved"],
    "in a callback of a save": [`mbClick:function(){if(this.get("MbStatus")){this.save({callback:this.mbRun,scope:this});}},mbRun:function(){var me=this;me.load(function(){if(me.get("MbApproved")){return;}${RUN};});}`, "MbApproved,MbStatus"],
    "after the launch, or on a value that is not a check": [`mbRun:function(){var n=this.get("MbNumber");${RUN};if(this.get("MbApproved")){this.mbDone(n);}}`, ""],
    "on a new record or a text only": [`mbRun:function(){if(this.isNewMode()||!this.get("Id")||this.get("Resources.Strings.X")){return;}${RUN};}`, ""],
    "of a lookup's value": [`mbRun:function(){if(this.getLookupValue("MbStatus")==="x"){return;}${RUN};}`, "MbStatus"],
    "in an `else if` and in a nested exit": [`mbRun:function(){if(this.isNew){this.a();}else if(this.get("MbApproved")){return;}if(this.b){if(this.get("MbStatus")){return;}}${RUN};}`, "MbApproved,MbStatus"],
    "in a `switch` around the launch": [`mbRun:function(){switch(this.get("MbStatus")){case 1:if(this.get("MbApproved")){return;}${RUN};break;default:}}`, "MbApproved,MbStatus"],
    "in an exit of a `switch`": [`mbRun:function(){switch(this.get("MbStatus")){case 1:return;}${RUN};}`, "MbStatus"],
    "in an exit inside a `try` or a loop": [`mbRun:function(){try{if(this.get("MbApproved")){return;}}catch(e){}while(this.a){if(this.get("MbStatus")){return;}}${RUN};}`, "MbApproved,MbStatus"],
    "in a local variable set on one branch": [`mbRun:function(){var ok=true;if(this.get("MbApproved")){ok=false;}if(ok){${RUN};}}`, "MbApproved"],
    "in a local variable set in a callback": [`mbRun:function(){var ok;this.each(function(){ok=!this.get("MbStatus");});if(ok){${RUN};}}`, "MbStatus"],
    "in a local variable set after the launch": [`mbRun:function(){var ok=true;if(ok){${RUN};}ok=this.get("MbApproved");}`, ""],
    "in an earlier step of a chain": [`mbRun:function(){Terrasoft.chain(function(next){if(this.get("MbApproved")){return;}next();},function(next){if(this.get("MbStatus")){next();}},function(){${RUN};},this);}`, "MbApproved,MbStatus"],
    "in a chain step the page names": [`mbCheck:function(next){if(!this.get("MbApproved")){next();}},mbRun:function(){${RUN};},mbClick:function(){Terrasoft.chain(this.mbCheck,this.mbRun,this);}`, "MbApproved"],
    "in a later step of a chain": [`mbRun:function(){Terrasoft.chain(function(next){${RUN};next();},function(){if(this.get("MbApproved")){return;}this.a();},this);}`, ""],
    "in a function that only returns from itself": [`mbRun:function(){if(this.x){this.each(function(){if(this.get("MbStatus")){return;}});}${RUN};}`, ""],
    "in two methods that call each other": [`mbA:function(){if(this.get("MbApproved")){this.mbB();}},mbB:function(){this.mbA();${RUN};}`, "MbApproved"],
  };
  for (const [where, [methods, want]] of Object.entries(shapes)) {
    check(`process start check: a Classic check ${where} is read as ${want || "no value to re-read"}`, () => guardsOf(methods) === want, () => guardsOf(methods));
  }
  const planOf = (methods) => rowsOf(runMigration(manifest({ schemas: [{ pkg: "MbMigrationBench", body: `define("MbContractPage",[],function(){return{entitySchemaName:"MbContract",methods:{${methods}},diff:[]};});` }] })).plan, "reloads its data after").join();
  const NEW_RECORD = /it checks whether the record is new or copied, as the Classic code does \(`isNewMode\(\)`\)/;
  check("process start check: the plan names the check for a new record, made directly or through a method the button calls",
    () => NEW_RECORD.test(rowsOf(run.plan, "reloads its data after").join()) && NEW_RECORD.test(planOf(`mbRun:function(){if(this.isNewMode()){return;}${RUN};}`))
      && !/new or copied/.test(planOf(`mbRun:function(){if(this.get("MbApproved")){return;}${RUN};}`)), () => rowsOf(run.plan, "reloads its data after"));
  check("process start check: the plan says that the start saves unsaved edits, on a record page that owes the read",
    () => run.plan.includes("saves the user's unsaved edits") && !runMigration(manifest({ schemas: [{ pkg: "MbMigrationBench", body: `define("MbContractPage",[],function(){return{entitySchemaName:"MbContract",methods:{mbRun:function(){${RUN};}},diff:[]};});` }] })).plan.includes("saves the user's unsaved edits"));
  const layer = (methods, name = "MbContractPage") => ({ pkg: name, body: `define("${name}",[],function(){return{entitySchemaName:"MbContract",methods:{${methods}},diff:[]};});` });
  const layered = (...layers) => runMigration(manifest({ schemas: layers })).launchedProcesses.starts[0].processes[0].attributes.join();
  const LOWER = layer(`mbRun:function(){if(this.get("MbLocked")){return;}${RUN};}`, "MbBasePage");
  check("process start check: a check in one schema layer guards a launch in another; an overridden check counts only when the override calls its parent",
    () => layered(LOWER, layer('mbClick:function(){if(this.get("MbApproved")){return;}this.mbRun();}')) === "MbApproved,MbLocked"
      && layered(LOWER, layer(`mbRun:function(){if(this.get("MbApproved")){return;}${RUN};}`)) === "MbApproved"
      && layered(LOWER, layer('mbRun:function(){if(this.get("MbApproved")){return;}this.callParent(arguments);}')) === "MbApproved,MbLocked");
  check("process start check: with the object's columns known, an attribute that is no column is page state and is not named",
    () => guardsOf(`mbRun:function(){if(this.get("MbApproved")||this.get("CanRun")){return;}${RUN};}`, { entityColumns: { MbApproved: { type: "Boolean" } } }) === "MbApproved");
  const startsProcess = starting("usr.One", `"${PROCESS}"`, '["MbApproved"]');
  const stateful = (entityColumns) => { const mf = manifest({ entityColumns, schemas: [{ pkg: "MbMigrationBench", body: `define("MbContractPage",[],function(){return{entitySchemaName:"MbContract",methods:{mbRun:function(){if(this.get("MbApproved")||this.get("IsBusy")){return;}${RUN};}},diff:[]};});` }] });
    const result = runMigration(mf);
    return { plan: rowsOf(result.plan, "reloads its data after").join(), row: rowsOf(renderVerify(result, checklistOpts(mf), { pages: { main: { schemaName: "UsrOne", viewConfig: [], handlers: `[${startsProcess}]` } } }).markdown, GUARD).join() }; };
  const unknownColumns = stateful(undefined), knownColumns = stateful({ MbApproved: { type: "Boolean" } });
  check("process start check: with the object's columns unknown the plan and the open row say how page state leaves the row",
    () => /IsBusy.*entityColumns/.test(unknownColumns.plan) && /⚠ verify.*IsBusy.*entityColumns/.test(unknownColumns.row), () => unknownColumns);
  check("process start check: with the object's columns recorded the page state is gone and the read of the column closes the row",
    () => !/IsBusy|entityColumns/.test(knownColumns.plan) && /✅ Done/.test(knownColumns.row), () => knownColumns);
  const free = runMigration(manifest({ schemas: [{ pkg: "MbMigrationBench", body: `define("MbContractPage",[],function(){return{entitySchemaName:"MbContract",methods:{mbRun:function(){${RUN};}},diff:[]};});` }] }));
  check("process start check: a start Classic does not guard owes the reload and the stand check, and no database read",
    () => free.checklist.includes(RETURN) && free.checklist.includes(STAND) && !free.checklist.includes(GUARD));

  // ---- which pages owe the rows
  const listOf = (over) => runMigration(manifest(over)).checklist;
  check("process return: a process recorded with no user-task page owes no row; a recorded boundary still does",
    () => !listOf({ launchedProcesses: followed({ userTasks: [] }) }).includes("[process start]")
      && listOf({ launchedProcesses: followed({ boundary: "its pages stay Classic" }) }).includes(RETURN));
  const MINI = `define("MbContractMiniPage",[],function(){return{entitySchemaName:"MbContract",methods:{mbRun:function(){${RUN};}},diff:[]};});`;
  const PLAIN = 'define("MbContractPage",[],function(){return{entitySchemaName:"MbContract",methods:{},diff:[]};});';
  const mini = manifest({ schemas: [{ pkg: "MbMigrationBench", body: PLAIN }], addRecordMiniPage: { schema: "MbContractMiniPage" },
    miniPageSchemas: { MbContractMiniPage: { schemas: [{ pkg: "MbMigrationBench", body: MINI }], seed: CLEAN_SEED } } });
  const miniRun = runMigration(mini);
  const miniRows = renderVerify(miniRun, checklistOpts(mini), {}).pages;
  check("process return: a sub-page that starts the process owes the rows on its own page, not on the form page",
    () => { const key = miniRun.miniPage.pageKey, at = (k) => (miniRows[k]?.openRows || []).filter((r) => r.deliverable.includes("[process start]")).length;
      return at(key) === 2 && at("main") === 0; }, () => [miniRun.miniPage.pageKey, Object.keys(miniRows || {})]);
  const guardedMini = { ...mini, miniPageSchemas: { MbContractMiniPage: { schemas: [{ pkg: "MbMigrationBench", body: MINI.replace("mbRun:function(){", 'mbRun:function(){if(this.get("MbApproved")){return;}') }], seed: CLEAN_SEED } } };
  const guardedMiniRun = runMigration(guardedMini);
  const guardedMiniRows = renderVerify(guardedMiniRun, checklistOpts(guardedMini), {}).pages[guardedMiniRun.miniPage.pageKey]?.openRows || [];
  check("process start check: a sub-page's check owes the database read on that page", () => guardedMiniRows.some((r) => r.deliverable.includes(GUARD)), () => guardedMiniRows);
  const LIST_START = `define("MbContractSection",[],function(){return{entitySchemaName:"MbContract",methods:{mbRun:function(){${RUN};}},diff:[]};});`;
  const listRun = manifest({ schemas: [{ pkg: "MbMigrationBench", body: PLAIN }], section: { schemas: [{ pkg: "MbMigrationBench", body: LIST_START }],
    listColumns: { success: true, sectionSchema: "MbContractSection", entity: "MbContract", source: "entity-default", columns: [{ name: "MbNumber", caption: "Number" }] } },
    planMeta: { sectionSchema: "MbContractSection" } });
  const listPages = renderVerify(runMigration(listRun), checklistOpts(listRun), {}).pages;
  check("process return: a process the section starts owes the rows on the list page",
    () => (listPages.list?.openRows || []).filter((r) => r.deliverable.includes("[process start]")).length === 2 && !(listPages.main?.openRows || []).some((r) => r.deliverable.includes("[process start]")),
    () => Object.entries(listPages).map(([k, v]) => [k, v.openRows.length]));
  const listPage = (...handlers) => renderVerify(runMigration(listRun), checklistOpts(listRun), { pages: { list: { schemaName: "UsrList", viewConfig: [], handlers: `[${handlers.join(",")}]` } } }).markdown;
  const listStart = `{ request: "usr.Start", handler: async (request) => { await sdk.HandlerChainService.instance.process({ type: "crt.RunBusinessProcessRequest", processName: "${PROCESS}" }); } }`;
  check("process return: a list page has no record to save, so its reload closes the row by itself",
    () => /✅ Done/.test(rowsOf(listPage(listStart, INLINE_RESUME), RETURN)[0]) && /⚠ verify/.test(rowsOf(listPage(listStart), RETURN)[0]), () => rowsOf(listPage(listStart, INLINE_RESUME), RETURN));
  const guardedSection = (entityColumns) => runMigration({ ...listRun, entityColumns, section: { ...listRun.section,
    schemas: [{ pkg: "MbMigrationBench", body: LIST_START.replace("mbRun:function(){", 'mbRun:function(){if(this.get("MbApproved")||this.get("ActiveRow")){return;}') }] } }).checklist;
  check("process start check: a section's checks are read as columns of the object, and not at all while the columns are unknown",
    () => /\[process start\] the start reads `MbApproved` from the database/.test(guardedSection({ MbApproved: { type: "Boolean" }, MbNumber: { type: "Text" } })) && !guardedSection(undefined).includes(GUARD));
  // A process named at runtime: the recorded process carries the row; with only a reason recorded the page still owes the reload.
  const RUNTIME = `define("MbContractPage",[],function(){return{entitySchemaName:"MbContract",methods:{mbRun:function(){if(this.get("MbApproved")){return;}ProcessModuleUtilities.executeProcess({sysProcessName:this.get("MbFlow")});}},diff:[]};});`;
  const atRuntime = (lp) => listOf({ schemas: [{ pkg: "MbMigrationBench", body: RUNTIME }], launchedProcesses: lp });
  check("process return: a process named at runtime owes the rows under the name recorded for it, or as the process named at runtime",
    () => /\[process start\] the start reads `MbApproved` from the database before it starts `MbFlowProcess`/.test(atRuntime(followed({ userTasks: [TASK], startedFrom: "page MbContractPage" }, "MbFlowProcess")))
      && /\[process start\] stand check: start the process named at runtime/.test(atRuntime({ resolved: true, processes: [], evidence: "a system setting names it" })));

  const TWO_SITES = `define("MbContractPage",[],function(){return{entitySchemaName:"MbContract",methods:{mbA:function(){ProcessModuleUtilities.executeProcess({sysProcessName:this.get("MbFlow")});},mbB:function(){ProcessModuleUtilities.executeProcess({sysProcessName:this.get("MbOther")});}},diff:[]};});`;
  check("process return: a runtime start with only a reason owes the rows beside one recorded with no user-task page",
    () => /stand check: start the process named at runtime/.test(listOf({ schemas: [{ pkg: "MbMigrationBench", body: TWO_SITES }],
      launchedProcesses: { resolved: true, evidence: { "page MbContractPage: method mbB": "a system setting names it" }, processes: [{ name: "MbQuiet", userTasks: [], startedFrom: "page MbContractPage: method mbA" }] } })));

  // Each runtime start owes the values checked before that start.
  const runtimeRun = (methods, processes, evidence) => { const mf = manifest({ schemas: [{ pkg: "MbMigrationBench", body: `define("MbContractPage",[],function(){return{entitySchemaName:"MbContract",methods:{${methods}},diff:[]};});` }],
    launchedProcesses: { resolved: true, ...(evidence ? { evidence } : {}), processes: processes.map(([name, at]) => ({ name, userTasks: [TASK], startedFrom: `page MbContractPage: method ${at}` })) } });
    const result = runMigration(mf);
    return { owed: Object.fromEntries(result.launchedProcesses.starts[0].processes.map((p) => [p.name, p.attributes.join()])), verify: (payload, label) => rowsOf(renderVerify(result, checklistOpts(mf), payload).markdown, label).join("\n") }; };
  const FLOW = (value) => `ProcessModuleUtilities.executeProcess({sysProcessName:this.get("${value}")})`;
  const GUARDED_A = `mbA:function(){if(this.get("MbApproved")){return;}${FLOW("MbFlow")};}`;
  const twoFlows = runtimeRun(`${GUARDED_A},mbB:function(){${FLOW("MbOther")};}`, [["MbFlowA", "mbA"], ["MbFlowB", "mbB"]]);
  check("process start check: with two processes named at runtime, each owes only the values checked before its own start",
    () => twoFlows.owed.MbFlowA === "MbApproved" && twoFlows.owed.MbFlowB === "", () => twoFlows.owed);
  const again = runtimeRun(`mbA:function(){${FLOW("MbFlow")};if(this.get("MbApproved")){return;}${FLOW("MbOther")};}`, [["MbFlowA", "mbA"], ["MbFlowB", "mbA, call 2"]]);
  check("process start check: two runtime starts of one method are told apart by their order", () => again.owed.MbFlowA === "" && again.owed.MbFlowB === "MbApproved", () => again.owed);
  const alsoNamed = runtimeRun(`${GUARDED_A},mbB:function(){${launch("MbFlowA")};},mbC:function(){${FLOW("MbOther")};}`, [["MbFlowA", "mbA"]], { "page MbContractPage: method mbC": "a system setting names it" });
  check("process start check: a process the page also starts by name keeps the values checked before its runtime start, and the unnamed start owes none",
    () => alsoNamed.owed.MbFlowA === "MbApproved" && alsoNamed.owed.null === "", () => alsoNamed.owed);
  const unnamed = runtimeRun(GUARDED_A, [], "a system setting names it");
  const byName = (reads) => unnamed.verify(onPage(starting("usr.One", "request.processName", reads)), GUARD);
  check("process start check: a guarded start named at runtime is judged on the built page", () => /✅ Done/.test(byName('["MbApproved"]')) && /⚠ verify.*without reading .MbApproved./.test(byName("")), () => byName(""));

  // ---- the stand check: started from the button, completed, and the page looked at again
  const stand = (record) => verify({ pages: {}, ...(record ? { processStartCheck: [{ process: PROCESS, button: "StartApprovalButton", ...record }] } : {}) }, STAND);
  const standOn = (name) => verify({ pages: { main: { schemaName: "UsrDirect", viewConfig: [button], handlers: "[]" } }, processStartCheck: [{ process: PROCESS, button: name, outcome: "completed", pageData: "updated", secondStart: "refused" }] }, STAND);
  check("process start stand check: the record names the button of the built page the process was started from",
    () => /✅ Done/.test(standOn("StartApprovalButton")) && /⚠ verify.*record .button./.test(standOn("ProcessStep")) && /⚠ verify.*record .button./.test(standOn(undefined)), () => [standOn("StartApprovalButton"), standOn("ProcessStep"), standOn(undefined)]);
  const cases = {
    "without a record it reads built, not exercised": [undefined, /⚠ verify.*built, not exercised/],
    "a process left open does not exercise the return": [{ outcome: "open", pageData: "updated", secondStart: "refused" }, /⚠ verify.*built, not exercised/],
    "a page that kept the old values fails": [{ outcome: "completed", pageData: "stale" }, /❌ MISSING.*old values/],
    "a second start Classic refuses fails": [{ outcome: "completed", pageData: "updated", secondStart: "started" }, /❌ MISSING.*second time/],
    "a record without the page's values stays open": [{ outcome: "completed", secondStart: "refused" }, /⚠ verify.*pageData/],
    "a record without the second press stays open": [{ outcome: "completed", pageData: "updated" }, /⚠ verify.*secondStart/],
    "new values and a refused second start close it": [{ outcome: "completed", pageData: "updated", secondStart: "refused" }, /✅ Done.*refused a second start/],
    "a check the process does not change is not pressed again": [{ outcome: "completed", pageData: "updated", secondStart: "not applicable" }, /✅ Done/],
    "a record of another page does not close it": [{ page: "list", outcome: "completed", pageData: "updated", secondStart: "refused" }, /⚠ verify.*not exercised/],
  };
  for (const [title, [record, want]] of Object.entries(cases)) check(`process start stand check: ${title}`, () => want.test(stand(record)), () => stand(record));
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "process-return-"));
  try {
    fs.mkdirSync(path.join(folder, "reads"));
    fs.writeFileSync(path.join(folder, "reads", "index.json"), JSON.stringify({ reads: [] }));
    fs.writeFileSync(path.join(folder, PROCESS_FILE), JSON.stringify({ processStartCheck: [{ process: PROCESS }] }));
    const composed = assembleBuilt(folder).built;
    check("process start stand check: the composed --from payload carries it from process.json", () => composed.processStartCheck?.[0]?.process === PROCESS, () => composed);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}
