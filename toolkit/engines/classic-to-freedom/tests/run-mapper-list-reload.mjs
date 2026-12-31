// LIST RELOADS AFTER ROW UPDATES: the open page re-reads each row `sdk.Model` updates, and a reload of the same list
// competes with those reads, so the list can end up with one row. The rule fires where the update and the reload of a
// list over the same object meet, in one function or through helpers of this or another module, and stays silent on
// another list, on a change the server makes and on everything it cannot read.
// Imported and run by `run-mapper-quality.mjs`, which hands it its `check` and the verify payload.
import fs from "node:fs";
import path from "node:path";
import { lintRunQuality, runModuleLint } from "../../_page-quality/engine/quality.mjs";

const RULE = "list-reload-after-row-update";
const FORM = "UsrDoc_FormPageModule", SHARED = "UsrDoc_SharedModule";
const define = (name, deps, params, body, exported) => `define("${name}", ${JSON.stringify(["@creatio-devkit/common", ...deps])}, function(sdk${params}) {\n${body}\nreturn ${exported};\n});`;

// The model of a page: its data sources with their objects, and the ones a list on the page shows.
const pageModel = (sources, lists) => ({
  modelConfig: { primaryDataSourceName: "PDS", dataSources: Object.fromEntries(Object.entries(sources).map(([name, entitySchemaName]) => [name, { type: "crt.EntityDataSource", config: { entitySchemaName } }])) },
  viewModelConfig: { attributes: { Id: { modelConfig: { path: "PDS.Id" } }, ...Object.fromEntries(lists.map((name) => [`${name}_List`, { isCollection: true, modelConfig: { path: name }, viewModelConfig: { attributes: {} } }])) } },
});
const DOC_MODEL = pageModel({ PDS: "UsrDoc", ItemsDS: "UsrDocItem", NotesDS: "UsrNote" }, ["ItemsDS", "NotesDS"]);
const handlers = (body) => `[{ request: "usr.DeactivateSelected", handler: async (request, next) => {\n${body}\nreturn next?.handle(request);\n} }]`;
const page = (body = "await form.act(request);", extra = {}) => ({ schemaName: "UsrDoc_FormPage", args: "(sdk, form, shared)",
  deps: JSON.stringify(["@creatio-devkit/common", FORM, SHARED]), handlers: handlers(body), ...DOC_MODEL, ...extra });

// The rule's findings of one run, the page's own and its modules', each with the section it is placed on.
function reloads(pages, modules = null) {
  const run = lintRunQuality(pages, modules);
  return Object.keys(pages).flatMap((key) => [...(run.get(key)?.findings || []), ...runModuleLint(run, key).findings]).filter((f) => f.rule === RULE);
}
const formModule = (body, more = "") => ({ [FORM]: define(FORM, [SHARED], ", shared", `${more}\nasync function act(request) {\n${body}\n}`, "{ act }") });
const inForm = (body, more = "", extra = {}) => reloads({ main: page(undefined, extra) }, formModule(body, more));
const viaShared = (sharedBody, exported, body, more = "") => reloads({ main: page() }, { ...formModule(body, more), [SHARED]: define(SHARED, [], "", sharedBody, exported) });

const BY_ID = `[{ type: "primaryColumnValue", value: id }]`;
const MODEL = `const model = await sdk.Model.create("UsrDocItem");`;
const UPDATE = `await model.update({ UsrIsActive: false }, ${BY_ID});`;
const EACH_ROW = `${MODEL}\nfor (const id of ids) { ${UPDATE} }`;
const load = (source, more = `config: { loadType: "reload" }`) => `{ type: "crt.LoadDataRequest", $context: request.$context, dataSourceName: ${source}, ${more} }`;
const send = (literal) => `await sdk.HandlerChainService.instance.process(${literal});`;
const RELOAD = send(load(`"ItemsDS"`));
const REFRESH = (names) => send(`{ type: "crt.LoadDataRequest", $context: request.$context, refreshDataConfig: { mode: "RefreshSpecific", targetDataSourceNames: ${names} } }`);
const RUN_PROCESS = send(`{ type: "crt.RunBusinessProcessRequest", processName: "UsrRecalculate", $context: request.$context }`);
const CALL_SERVICE = `await new sdk.HttpClientService().post("/rest/UsrItems/Sum", { ids });`;
const PROCESS = (name) => `await sdk.HandlerChainService.instance.process(${name});`;
const LOAD_ITEMS = `const load = ${load('"ItemsDS"')};`;
// "Deactivate selected" as a run writes it: one function updates the rows, another tells the user and reloads.
const DEACTIVATE = `async function deactivateItems(ids) {\n${MODEL}\nlet failed = 0;\nfor (const id of ids) { try { ${UPDATE} } catch (e) { failed++; } }\nreturn { total: ids.length, failed };\n}`;
const RELOAD_HELPER = `async function reloadData(request, name) { ${send(load("name"))} }`;

// The recorded runs whose bulk action updates rows of a list and reloads it, with the page model the run built.
const RECORDED = [
  { dir: "mbcontract-v2-recorded/modules", module: "UsrMbContractsV2App_FormPageModule", sources: { PDS: "MbContract", MbContractItemDetailListDS: "MbContractItem" }, lists: ["MbContractItemDetailListDS"] },
  { dir: "mbcontract-v3-recorded/modules", module: "UsrMbContractsV3App_FormPageModule", sources: { PDS: "MbContract", MbContractItemDS: "MbContractItem" }, lists: ["MbContractItemDS"] },
  { dir: "module-lint-v3", module: "UsrDemoV3App_FormPageModule", sources: { PDS: "DemoContract", DemoContractItemDS: "DemoContractItem" }, lists: ["DemoContractItemDS"] },
  { dir: "module-lint-v3", module: "UsrDemoV3App_ListPageModule", sources: { PDS: "DemoContract" }, lists: ["PDS"] },
  { dir: "module-lint-v4", module: "UsrDemoV4App_FormPageModule", sources: { PDS: "DemoContract", DemoContractItemDS: "DemoContractItem" }, lists: ["DemoContractItemDS"] },
  { dir: "module-lint-v4", module: "UsrDemoV4App_ListPageModule", sources: { PDS: "DemoContract" }, lists: ["PDS"] },
];

export function runListReloadChecks({ check, renderVerify, result, opts, fixtures }) {
  const cases = (title, table, holds) => {
    for (const [name, found] of table) check(`list reload: ${title} — ${name}`, () => holds(found), () => found);
  };
  const once = (found) => found.length === 1 && !found[0].advisory && found[0].line > 0;

  // ---- the action of the defect: a bulk update, then a reload of the list ----
  cases("reported", [
    ["the rows are updated in turn, then the list is reloaded", inForm(`const ids = await read(request);\n${EACH_ROW}\n${RELOAD}`)],
    ["the update sits in another function, as a run writes the action", inForm(`const outcome = await deactivateItems(ids);\nif (outcome.failed) { await tell(request, outcome); }\n${RELOAD}`, DEACTIVATE)],
    ["the load parameters are kept", inForm(`${EACH_ROW}\n${send(load('"ItemsDS"', 'config: { loadType: "reload", useLastLoadParameters: true }'))}`)],
    ["the reload is a `refreshDataConfig` that names the list", inForm(`${EACH_ROW}\n${REFRESH('["ItemsDS"]')}`)],
    ["the rows are updated at once", inForm(`${MODEL}\nawait Promise.allSettled(ids.map((id) => model.update({ UsrIsActive: false }, ${BY_ID})));\n${RELOAD}`)],
    ["the updating callback returns its call", inForm(`${MODEL}\nawait Promise.all(ids.map((id) => { return model.update({ UsrIsActive: false }, ${BY_ID}); }));\n${RELOAD}`)],
    ["the reload follows in `then`", inForm(`${MODEL}\nreturn model.update({ UsrIsActive: false }, ${BY_ID}).then(() => { return sdk.HandlerChainService.instance.process(${load('"ItemsDS"')}); });`)],
    ["in a page handler", reloads({ main: page(`${EACH_ROW}\n${RELOAD}`) })],
    ["the object and the list are constants", inForm(`const model = await sdk.Model.create(ITEM);\n${UPDATE}\n${send(load("ITEMS"))}`, `const ITEM = "UsrDocItem"; const ITEMS = "ItemsDS";`)],
    ["the model is created in the call", inForm(`await (await sdk.Model.create("UsrDocItem")).update({ UsrIsActive: false }, ${BY_ID});\n${RELOAD}`)],
    ["one of the lists a loop reloads", inForm(`${EACH_ROW}\nfor (const name of ["NotesDS", "ItemsDS"]) { ${send(load("name"))} }`)],
    ["the request holds a key of the run's own", inForm(`${EACH_ROW}\n${send(load('"ItemsDS"', 'config: { loadType: "reload" }, [FLAG]: true'))}`, `const FLAG = "usrSkipTotals";`)],
    ["the list is the page's primary data source", reloads({ main: { ...page(), schemaName: "UsrDoc_ListPage", deps: JSON.stringify(["@creatio-devkit/common", "UsrDoc_ListPageModule"]), ...pageModel({ PDS: "UsrDocItem" }, ["PDS"]) } }, { UsrDoc_ListPageModule: define("UsrDoc_ListPageModule", [], "", `async function act(request) {\n${EACH_ROW}\n${send(load('"PDS"'))}\n}`, "{ act }") })],
    ["a shared module names the page's primary list itself", reloads({ main: { ...page("await shared.close(ids, request);"), ...pageModel({ PDS: "UsrDocItem" }, ["PDS"]) } }, { ...formModule(""), [SHARED]: define(SHARED, [], "", `async function close(ids, request) {\n${EACH_ROW}\n${send(load('"PDS"'))}\n}`, "{ close }") })],
    ["the page model is the diff of a page body", inForm(`${EACH_ROW}\n${RELOAD}`, "", {
      modelConfig: JSON.stringify([{ operation: "merge", path: [], values: { primaryDataSourceName: "PDS" } }, { operation: "merge", path: ["dataSources"], values: { ItemsDS: DOC_MODEL.modelConfig.dataSources.ItemsDS } }]),
      viewModelConfig: JSON.stringify([{ operation: "merge", path: ["attributes"], values: { ItemsDS_List: DOC_MODEL.viewModelConfig.attributes.ItemsDS_List } }]) })],
    ["the page model is source text", inForm(`${EACH_ROW}\n${RELOAD}`, "", { modelConfig: JSON.stringify(DOC_MODEL.modelConfig), viewModelConfig: JSON.stringify(DOC_MODEL.viewModelConfig) })],
    ["a list of the updating promises is awaited first", inForm(`${MODEL}\nconst writes = ids.map((id) => model.update({ UsrIsActive: false }, ${BY_ID}));\nawait Promise.all(writes);\n${RELOAD}`)],
    ["a `finally` reloads what the `try` updated", inForm(`try { ${EACH_ROW} return; } finally { ${RELOAD} }`)],
    ["one case of a `switch` updates", inForm(`switch (request.kind) { case "one": ${EACH_ROW} break; default: break; }\n${RELOAD}`)],
    ["a helper runs the update it is given", inForm(`await guarded(async () => { ${EACH_ROW} });\n${RELOAD}`, `async function guarded(work) { try { await work(); } catch (e) { report(e); } }`)],
    ["the branch with the service call returns before the reload", inForm(`${EACH_ROW}\nif (request.sum) { ${CALL_SERVICE} return; }\n${RELOAD}`)],
    ["the rows are updated after the service call", inForm(`${CALL_SERVICE}\n${EACH_ROW}\n${RELOAD}`)],
    ["the request is kept in a constant and gets only its context later", inForm(`${EACH_ROW}\n${LOAD_ITEMS}\nload.$context = request.$context;\n${PROCESS("load")}`)],
    ["the request is a copy that names the list", inForm(`${EACH_ROW}\n${PROCESS('{ ...BASE, dataSourceName: "ItemsDS" }')}`, `const BASE = { type: "crt.LoadDataRequest", config: { loadType: "reload" } };`)],
    ["a reload follows functions that call each other", inForm(`await a(request, ids);\n${RELOAD}`, `async function a(request, ids) { ${EACH_ROW} await b(request, ids); } async function b(request, ids) { await a(request, ids); }`)],
    ["the update is one branch and the reload follows both", inForm(`if (ids.length) { ${EACH_ROW} }\n${RELOAD}`)],
  ], once);

  // ---- helpers ----
  cases("reported through a helper", [
    ["that reloads, of the same module", inForm(`${EACH_ROW}\nawait reloadData(request, "ItemsDS");`, RELOAD_HELPER)],
    ["that reloads, of the shared module", viaShared(RELOAD_HELPER, "{ reloadData }", `${EACH_ROW}\nawait shared.reloadData(request, "ItemsDS");`)],
    ["that updates, of the shared module", viaShared(DEACTIVATE, "{ deactivateItems }", `await shared.deactivateItems(ids);\n${RELOAD}`)],
    ["that gets the object", viaShared(`async function setInactive(entity, ids) { const model = await sdk.Model.create(entity); for (const id of ids) { ${UPDATE} } }`, "{ setInactive }", `await shared.setInactive("UsrDocItem", ids);\n${RELOAD}`)],
    ["that only sends the request it gets", viaShared(`function send(request, more) { return sdk.HandlerChainService.instance.process({ ...more, $context: request.$context }); }`, "{ send }", `${EACH_ROW}\nawait shared.send(request, ${load('"ItemsDS"')});`)],
    ["that updates and reloads what it gets", viaShared(`async function setInactive(request, entity, ids, name) { const model = await sdk.Model.create(entity); for (const id of ids) { ${UPDATE} } ${send(load("name"))} }`, "{ setInactive }", `await shared.setInactive(request, "UsrDocItem", ids, "ItemsDS");`)],
    ["two helpers deep", viaShared(`${RELOAD_HELPER} async function reloadItems(request) { await reloadData(request, "ItemsDS"); }`, "{ reloadItems }", `await deactivateItems(ids);\nawait shared.reloadItems(request);`, DEACTIVATE)],
  ], once);
  const placed = viaShared(RELOAD_HELPER, "{ reloadData }", `${EACH_ROW}\nawait shared.reloadData(request, "ItemsDS");\nawait shared.reloadData(request, "NotesDS");`);
  check("list reload: the finding is on the call that reloads the list, and names the list, its object and the line of the update",
    () => once(placed) && placed[0].section === `module ${FORM}` && placed[0].line === 6 && ["`ItemsDS`", "`UsrDocItem`", "line 5"].every((t) => placed[0].text.includes(t)), () => placed);

  // ---- another list, a change on the server, and what cannot be read ----
  const twoPages = (itemsOfOther) => reloads({ main: page(), other: page(undefined, { schemaName: "UsrOther_FormPage", ...pageModel({ PDS: "UsrOther", ItemsDS: itemsOfOther }, ["ItemsDS"]) }) }, formModule(`${EACH_ROW}\n${RELOAD}`));
  cases("not reported", [
    ["no reload follows", inForm(EACH_ROW)],
    ["the list is reloaded before the update", inForm(`${RELOAD}\n${EACH_ROW}`)],
    ["another list is reloaded", inForm(`${EACH_ROW}\n${send(load('"NotesDS"'))}`)],
    ["another list is reloaded through the shared helper", viaShared(RELOAD_HELPER, "{ reloadData }", `${EACH_ROW}\nawait shared.reloadData(request, "NotesDS");`)],
    ["a refresh names another list", inForm(`${EACH_ROW}\n${REFRESH('["NotesDS"]')}`)],
    ["a process changes the rows", inForm(`${RUN_PROCESS}\n${RELOAD}`)],
    ["a service changes the rows", inForm(`const http = new sdk.HttpClientService();\nawait http.post("/rest/UsrItems/Close", { ids });\n${RELOAD}`)],
    ["a process runs between the update and the reload", inForm(`${EACH_ROW}\n${RUN_PROCESS}\n${RELOAD}`)],
    ["a helper calls a service between the update and the reload", inForm(`${EACH_ROW}\nawait recalculate(ids);\n${RELOAD}`, `async function recalculate(ids) { const http = new sdk.HttpClientService(); await http.post("/rest/UsrItems/Sum", { ids }); }`)],
    ["a service call in a `try` after the update", inForm(`${EACH_ROW}\ntry { ${CALL_SERVICE} } catch (e) { await tell(request, e); }\n${RELOAD}`)],
    ["a process in a `try` after the update", inForm(`${EACH_ROW}\ntry { ${RUN_PROCESS} } catch (e) { await tell(request, e); }\n${RELOAD}`)],
    ["a `catch` reloads after the service call in its `try`", inForm(`${EACH_ROW}\ntry { ${CALL_SERVICE} return; } catch (e) { ${RELOAD} }`)],
    ["a service call in one branch after the update", inForm(`${EACH_ROW}\nif (request.sum) { ${CALL_SERVICE} }\n${RELOAD}`)],
    ["a service call in a loop after the update", inForm(`${EACH_ROW}\nfor (const id of ids) { ${CALL_SERVICE} }\n${RELOAD}`)],
    ["a service call in a callback after the update", inForm(`${EACH_ROW}\nawait Promise.all(ids.map(async (id) => { ${CALL_SERVICE} }));\n${RELOAD}`)],
    ["a service call in one case of a `switch` after the update", inForm(`${EACH_ROW}\nswitch (request.kind) { case "sum": ${CALL_SERVICE} break; default: break; }\n${RELOAD}`)],
    ["the request gets its parameters by assignment", inForm(`${EACH_ROW}\n${LOAD_ITEMS}\nload.parameters = [filter];\n${PROCESS("load")}`)],
    ["the request gets its parameters from `Object.assign`", inForm(`${EACH_ROW}\n${LOAD_ITEMS}\nObject.assign(load, { parameters: [filter] });\n${PROCESS("load")}`)],
    ["the request gets another load type by assignment", inForm(`${EACH_ROW}\n${LOAD_ITEMS}\nload.config.loadType = "load";\n${PROCESS("load")}`)],
    ["a copy of the request gets parameters", inForm(`${EACH_ROW}\n${LOAD_ITEMS}\n${PROCESS("{ ...load, parameters: [filter] }")}`)],
    ["a helper copies the request and adds parameters", inForm(`${EACH_ROW}\nawait sendFor(${load('"ItemsDS"')});`, `async function sendFor(more) { ${PROCESS("{ ...more, parameters: [filter] }")} }`)],
    ["a helper adds parameters to the request it gets", inForm(`${EACH_ROW}\nawait sendFor(${load('"ItemsDS"')});`, `async function sendFor(more) { more.parameters = [filter]; ${PROCESS("more")} }`)],
    ["the record the page shows is updated, not a list", inForm(`const model = await sdk.Model.create("UsrDoc");\n${UPDATE}\n${send(load('"PDS"'))}`)],
    ["the update and the reload are two branches", inForm(`if (request.all) { ${EACH_ROW} } else { ${RELOAD} }`)],
    ["the branch with the update returns", inForm(`if (ids.length) { ${EACH_ROW} return; }\n${RELOAD}`)],
    ["the updating path returns through a `finally`", inForm(`try { if (request.all) { ${EACH_ROW} return; } } finally { done(); }\n${RELOAD}`)],
    ["the list is reloaded only when the update fails", inForm(`try { ${EACH_ROW} } catch (e) { ${RELOAD} }`)],
    ["the update sits in a function nobody calls here", inForm(RELOAD, DEACTIVATE)],
    ["the next rows are loaded, not the whole list", inForm(`${EACH_ROW}\n${send(load('"ItemsDS"', 'config: { loadType: "load" }'))}`)],
    ["a shared module reloads the primary data source, which every page names the same", reloads({ main: { ...page("await shared.log(request);"), ...pageModel({ PDS: "UsrDocItem" }, ["PDS"]) } }, { ...formModule(""), [SHARED]: define(SHARED, [], "", `async function post(request) {\n${EACH_ROW}\n${send(load('"PDS"'))}\n}`, "{ post }") })],
    ["the request says no load type", inForm(`${EACH_ROW}\n${send(load('"ItemsDS"', "config: { useLastLoadParameters: true }"))}`)],
    ["another case of the `switch` reloads", inForm(`switch (request.kind) { case "one": ${EACH_ROW} break; default: ${RELOAD} }`)],
    ["explicit parameters choose the rows", inForm(`${EACH_ROW}\n${send(load('"ItemsDS"', 'config: { loadType: "reload" }, parameters: [filter]'))}`)],
    ["another object's `update`", inForm(`await new sdk.SysSettingsService().update({ code: "UsrLast", value: 1 });\n${RELOAD}`)],
    ["rows are only read", inForm(`${MODEL}\nconst rows = await model.load({ attributes: ["Id"] });\n${RELOAD}`)],
    ["the object is computed", inForm(`const model = await sdk.Model.create(entityOf(request));\n${UPDATE}\n${RELOAD}`)],
    ["the list is computed", inForm(`${EACH_ROW}\n${send(load("listOf(request)"))}`)],
    ["a helper that treats one list its own way", inForm(`${EACH_ROW}\nawait reloadData(request, "ItemsDS");`, `async function reloadData(request, name) { if (name === "ItemsDS") { return; } ${send(load("name"))} }`)],
    ["the page was read without its models", inForm(`${EACH_ROW}\n${RELOAD}`, "", { modelConfig: undefined, viewModelConfig: undefined })],
    ["functions that call each other", inForm("await a(request, ids);", `async function a(request, ids) { ${EACH_ROW} await b(request, ids); } async function b(request, ids) { await a(request, ids); }`)],
  ], (found) => found.length === 0);
  const differ = twoPages("UsrOtherItem");
  check("list reload: when two pages give the name to lists of different objects, only the page that shows the updated rows is told, on its own call",
    () => once(differ) && differ[0].section === "handlers", () => differ);
  const agreed = twoPages("UsrDocItem");
  check("list reload: one finding when two pages give the name to lists of the same object", () => once(agreed), () => agreed);

  // ---- the code of recorded runs ----
  for (const { dir, module, sources, lists } of RECORDED) {
    const folder = path.join(fixtures, dir);
    const modules = Object.fromEntries(fs.readdirSync(folder).filter((f) => f.endsWith(".js")).map((f) => [f.slice(0, -3), fs.readFileSync(path.join(folder, f), "utf8")]));
    const found = reloads({ main: { schemaName: module.replace(/Module$/, ""), args: "(sdk, own)", deps: JSON.stringify(["@creatio-devkit/common", module]), handlers: handlers("await own.act(request);"), ...pageModel(sources, lists) } }, modules);
    check(`list reload: the bulk action of ${module} (${dir}) is the one finding of its page`, () => once(found) && found[0].section === `module ${module}`, () => found);
  }

  // ---- the page whose list lost its rows in a browser ----
  const browser = path.join(fixtures, "list-reload-browser");
  const { trials } = JSON.parse(fs.readFileSync(path.join(browser, "trials.json"), "utf8"));
  const lost = (name) => trials.filter((t) => t.case === name && t.after < t.before).length;
  check("list reload (browser): the list loses rows after both reloads, and keeps them when no reload follows",
    () => trials.length === 27 && lost("A") === 8 && lost("B") === 8 && lost("C") === 0, () => ["A", "B", "C"].map(lost));
  const body = fs.readFileSync(path.join(browser, "page.js"), "utf8");
  const section = (name) => body.split(`/**${name}*/`)[1];
  const recordedPage = (handlers) => reloads({ main: { schemaName: "UsrReloadRace_Page", args: section("SCHEMA_ARGS"), deps: section("SCHEMA_DEPS"), handlers,
    modelConfig: section("SCHEMA_MODEL_CONFIG_DIFF"), viewModelConfig: section("SCHEMA_VIEW_MODEL_CONFIG_DIFF") } });
  const reloadStart = section("SCHEMA_HANDLERS").indexOf('if (request.reload !== "none")'), reloadEnd = section("SCHEMA_HANDLERS").indexOf("return next?.handle(request);");
  const kept = section("SCHEMA_HANDLERS").slice(0, reloadStart) + section("SCHEMA_HANDLERS").slice(reloadEnd);
  const lostRows = recordedPage(section("SCHEMA_HANDLERS")), keptRows = recordedPage(kept);
  check("list reload (browser): the code that lost the rows is reported, and the same code without the reload is not",
    () => reloadStart > 0 && once(lostRows) && keptRows.length === 0, () => [lostRows, keptRows]);

  // ---- the verify row ----
  const table = (body) => renderVerify(result, opts, { pages: { main: { ...page(), parentSchemaName: "PageWithTabsFreedomTemplate", viewConfig: { items: [] },
    validators: "{}", converters: "{}", body: "body-clean" } }, modules: { ...formModule(body, DEACTIVATE), [SHARED]: define(SHARED, [], "", "", "{}") } }).markdown;
  const row = (md) => md.split("\n").find((l) => l.includes(`[code-quality] ${RULE} —`)) || "";
  const bad = row(table(`await deactivateItems(ids);\n${RELOAD}`)), good = row(table("await deactivateItems(ids);"));
  check("list reload (verify): the reload after the update blocks its Code quality row, and the action without it closes the row",
    () => /⚠ verify/.test(bad) && bad.includes(FORM) && /✅ Done/.test(good), () => [bad, good]);
}
