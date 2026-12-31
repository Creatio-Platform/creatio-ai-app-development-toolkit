// A PAGE THAT REACTS TO A CHANGED DETAIL ROW. A Classic page recalculates a total in `onDetailChanged`, or in a detail's
// `subscriber`, when a row of a detail was saved, added or deleted. These checks hold the plan to naming each such
// detail, the built page to the handlers of the row's event and of the changes the platform sends no event for, and the
// run to a live check of each action. The recorded build compares the list with what it remembers of it.
// Imported and run by `run-mapper.mjs`, which hands it its `check`.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { detailsShown, rowChangesOf } from "../engine/row-change.mjs";
import { readPlan, renderReadPlan } from "../engine/reads.mjs";
import { handlerEntriesByRequest } from "../../_page-quality/engine/bundle.mjs";

const TRIED_PAGE = "UsrRowChange_FormPage", TRIED_MODULE = "UsrRowChangeTotals";
// Loads what a Creatio schema passes to `define`: the source becomes a real ES module under the OS temp dir and is
// imported, so this file runs no code from a string.
async function definedBy(source) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "row-change-"));
  try {
    const file = path.join(dir, "schema.mjs");
    fs.writeFileSync(file, `const window = {};\nlet defined;\nconst define = (_name, _deps, factory) => { defined = factory; };\n${source}\nexport default defined;\n`);
    return (await import(pathToFileURL(file).href)).default;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
// Runs the handlers of the page tried on a stand the way the platform does: they carry the page's scope, so only a
// request sent with that scope reaches them. The answer is a function: a request → the totals the page wrote.
async function triedPageRunner(source, moduleSource, rowsOfRecord) {
  const written = [];
  let answer = true;
  const process = async (request) => {
    const chain = handlers.filter((h) => h.request === request.type && request.scopes?.includes(TRIED_PAGE));
    const from = (i) => (chain[i] ? { handle: (r) => chain[i].handler(r, from(i + 1)) } : { handle: async () => answer });
    return from(0).handle(request);
  };
  class FilterGroup {
    addSchemaColumnFilterWithParameter(_type, _column, value) { this.parent = value; }
    addSchemaColumnInFilterWithParameters(_type, _column, ids) { this.ids = ids; }
  }
  const load = async ({ parameters }) => {
    const { ids, parent } = parameters[0].value;
    if (parent !== "parent") return [];
    return ids ? rowsOfRecord.filter((r) => ids.includes(r.Id)) : [{ ...rowsOfRecord[0], Total: 30 }];
  };
  const sdk = { FilterGroup, ComparisonType: {}, AggregationFunction: {}, ModelParameterType: {}, HandlerChainService: { instance: { process } },
    Model: { create: async () => ({ load, update: async (values) => { written.push(...Object.keys(values)); } }) } };
  const [page, totals] = await Promise.all([source, moduleSource].map(definedBy));
  const { handlers } = page(sdk, totals(sdk));
  return async (request, context = {}, platformAnswer = true) => {
    written.length = 0;
    answer = platformAnswer;
    await process({ scopes: [TRIED_PAGE], ...request, $context: { Id: "parent", set: async () => {}, ...context } });
    return written.join(" ");
  };
}

export async function runRowChangeChecks({ check, runMigration, renderVerify, checklistOpts, CLEAN_SEED, FIX }) {
  const BENCH = path.join(FIX, "..", "benchmark-workspace", "packages", "MbMigrationBench", "Schemas");
  const classic = (name) => ({ pkg: "MbMigrationBench", body: fs.readFileSync(path.join(BENCH, name, `${name}.js`), "utf8") });
  const DETAILS = ["MbContractItemDetail", "MbContractPaymentDetail"];
  const manifest = (page = classic("MbContractPage")) => ({ entity: "MbContract", seed: [...CLEAN_SEED, classic("MbBaseDocumentPage")], schemas: [page],
    detailSchemas: Object.fromEntries(DETAILS.map((name) => [name, classic(name).body])) });
  const CHECK_KEY = "rowChange:main:MbContractItemDetail";
  const m = manifest(), result = runMigration(m), opts = checklistOpts(m);
  const linesWith = (md, text) => md.split("\n").filter((l) => l.includes(text));

  // ---- which details the Classic page reacts to ----
  const DETAIL_LIST = [{ element: "ItemsKey", detailSchema: "ItemsDetail", entity: "Item" }, { element: "NotesKey", detailSchema: "NotesDetail", entity: "Note" }];
  const layer = (methods, details = "{}") => ({ moduleName: "UsrPage", src: `define("UsrPage", [], function() { return { entitySchemaName: "Doc", details: ${details}, methods: { ${methods} }, diff: [] }; });` });
  const found = (...layers) => rowChangesOf(layers, DETAIL_LIST).map((r) => `${r.schema}${r.any ? "*" : ""}:${r.calls.join("+")}`).join(" ");
  const reacts = (body, param = "detail") => found(layer(`onDetailChanged: function(${param}) { this.callParent(arguments); ${body} }`));
  const reads = (title, value, expected) => check(`row change: ${title}`, () => value === expected, () => value);
  reads("the detail an `if` names", reacts('if (detail.schemaName === "ItemsDetail") { this.recalc(); }'), "ItemsDetail:recalc");
  reads("the same with `?.` and a check beside it", reacts('if (this.isReady() && detail?.schemaName === "ItemsDetail") { this.recalc(); }'), "ItemsDetail:recalc");
  reads("the cases of a `switch`", reacts('switch (detail.schemaName) { case "ItemsDetail": case "NotesDetail": this.recalc(); break; default: break; }'), "ItemsDetail:recalc NotesDetail:recalc");
  reads("a list of names", reacts('if (["ItemsDetail"].includes(detail.schemaName)) { this.recalc(); }'), "ItemsDetail:recalc");
  reads("an early return for the others", reacts('if (detail.schemaName !== "ItemsDetail") { return; } this.recalc();'), "ItemsDetail:recalc");
  reads("a call behind `&&`", reacts('detail.schemaName === "NotesDetail" && this.recalc();'), "NotesDetail:recalc");
  reads("the name taken off the parameter", reacts('if (schemaName === "ItemsDetail") { this.recalc(); }', "{ schemaName }"), "ItemsDetail:recalc");
  reads("the name kept in a variable", reacts('const name = detail.schemaName; if (name === "ItemsDetail") { this.recalc(); }'), "ItemsDetail:recalc");
  reads("the branch of the other details", reacts('if (detail.schemaName === "ItemsDetail") { return; } else { this.recalc(); }'), "NotesDetail:recalc");
  reads("an early return with one more condition leaves every detail", reacts('if (detail.schemaName === "ItemsDetail" && this.isNew()) { return; } this.recalc();'), "ItemsDetail*:recalc NotesDetail*:recalc");
  reads("an early return for the others and for no detail", reacts('if (!detail || detail.schemaName !== "ItemsDetail") { return; } this.recalc();'), "ItemsDetail:recalc");
  reads("a negated pair of conditions", reacts('if (!(detail && detail.schemaName === "ItemsDetail")) { return; } this.recalc();'), "ItemsDetail:recalc");
  reads("an `if` inside `try`", reacts('try { if (detail.schemaName === "ItemsDetail") { this.recalc(); } } catch (e) { return; }'), "ItemsDetail:recalc");
  reads("an early return inside `try`", reacts('try { if (detail.schemaName !== "ItemsDetail") { return; } } finally { this.log("x"); } this.recalc();'), "ItemsDetail:recalc");
  reads("the same with a `catch` that goes on", reacts('try { if (detail.schemaName !== "ItemsDetail") { return; } } catch (e) { this.log(e); } this.recalc();'), "ItemsDetail*:recalc NotesDetail*:recalc");
  reads("an early return inside `try` whose `catch` ends the hook", reacts('try { if (detail.schemaName !== "ItemsDetail") { return; } } catch (e) { return; } this.recalc();'), "ItemsDetail:recalc");
  reads("an `if` inside a loop and a callback", reacts('for (var i = 0; i < 2; i++) { if (detail.schemaName !== "ItemsDetail") { continue; } this.recalc(); } this.save(function() { if (detail.schemaName === "NotesDetail") { this.count(); } }, this);'), "ItemsDetail:recalc+save NotesDetail:save+count");
  reads("a `return` in braces ends its case", reacts('switch (detail.schemaName) { case "NotesDetail": { return; } case "ItemsDetail": { this.recalc(); break; } }'), "ItemsDetail:recalc");
  reads("a case that returns leaves the code after the `switch` to the others", reacts('switch (detail.schemaName) { case "NotesDetail": return; default: break; } this.recalc();'), "ItemsDetail:recalc");
  reads("the object of the detail", reacts('if (detail.entitySchemaName === "Item") { this.recalc(); }'), "ItemsDetail:recalc");
  reads("the key of the detail", reacts('if (detail.detailName === "NotesKey") { this.recalc(); }'), "NotesDetail:recalc");
  reads("the object taken off the parameter", reacts('if (entity === "Item") { this.recalc(); }', "{ entitySchemaName: entity }"), "ItemsDetail:recalc");
  reads("the name taken off a variable", reacts('const { schemaName } = detail; if (schemaName === "ItemsDetail") { this.recalc(); }'), "ItemsDetail:recalc");
  reads("another property of the detail says nothing about which one it is", reacts('if (detail.captionName === "ItemsDetail") { this.recalc(); }'), "ItemsDetail*:recalc NotesDetail*:recalc");
  reads("a call through a variable that holds the page", found(layer("onDetailChanged: function(detail) { var self = this; self.callParent(arguments); self.recalc(); }")), "ItemsDetail*:recalc NotesDetail*:recalc");
  reads("a call a condition makes", reacts('if (!this.recalculate(detail)) { return; } this.isReady() && this.canSave();'), "ItemsDetail*:recalculate+canSave NotesDetail*:recalculate+canSave");
  reads("a condition that only asks the page", reacts('if (this.isNew() || this.getIsFeatureEnabled("X") || this.hasRows() || this.canEdit()) { return; }'), "");
  reads("the condition beside an `&&` call", reacts('this.updateTotals(detail) && this.log("x");'), "ItemsDetail*:updateTotals NotesDetail*:updateTotals");
  reads("a page that reacts to every detail", reacts("this.recalc();"), "ItemsDetail*:recalc NotesDetail*:recalc");
  reads("a reaction to one detail beside one to every detail", reacts('this.count(); if (detail.schemaName === "ItemsDetail") { this.recalc(); }'), "ItemsDetail:count+recalc NotesDetail*:count");
  reads("an override that only calls the parent is no reaction", reacts(""), "");
  reads("a value read is no reaction", reacts('const id = this.get("Id");'), "");
  reads("a detail the page does not have is no reaction", reacts('if (detail.schemaName === "GoneDetail") { this.recalc(); }'), "");
  reads("an override without `callParent` replaces the lower one", found(layer("onDetailChanged: function() { this.recalc(); }"), layer("onDetailChanged: function() {}")), "");
  reads("an override with `callParent` keeps it", found(layer("onDetailChanged: function() { this.recalc(); }"), layer("onDetailChanged: function() { this.callParent(arguments); }")), "ItemsDetail*:recalc NotesDetail*:recalc");
  reads("the platform's own page is not read", rowChangesOf([{ ...layer("onDetailChanged: function() { this.recalc(); }"), moduleName: "BasePageV2" }], DETAIL_LIST).length, 0);
  const subscribed = (subscriber) => layer("", `{ ItemsKey: { schemaName: "ItemsDetail", subscriber: ${subscriber} } }`);
  reads("a `subscriber` that names a method", found(subscribed('{ methodName: "recalc" }')), "ItemsDetail:recalc");
  reads("a `subscriber` with quoted keys", found(subscribed('{ "methodName": "recalc" }')), "ItemsDetail:recalc");
  reads("a `subscriber` function", found(subscribed("function() { this.recalc(); }")), "ItemsDetail:recalc");
  reads("an empty `subscriber` is no reaction", found(subscribed("function() {}")), "");
  reads("a higher layer that restates the detail keeps its `subscriber`", found(subscribed('{ methodName: "recalc" }'), layer("", '{ ItemsKey: { schemaName: "ItemsDetail" } }')), "ItemsDetail:recalc");
  reads("an override that drops the base call drops the `subscriber` too", found(subscribed('{ methodName: "recalc" }'), layer("onDetailChanged: function() {}")), "");

  // ---- the plan ----
  const planLines = linesWith(result.plan, "onDetailChanged");
  check("row change: the plan names the detail the benchmark contract page reacts to, and what it calls",
    () => planLines.some((l) => l.includes("`MbContractItemDetail`") && l.includes("`mbRecalculateAmount`")) && !planLines.some((l) => l.includes("MbContractPaymentDetail")), () => planLines);
  const everyDetail = manifest({ pkg: "MbMigrationBench", body: classic("MbContractPage").body.replace(/onDetailChanged: function\(detail\) \{/, "$& this.mbRecalculateAmount();") });
  const everyResult = runMigration(everyDetail);
  const everyRow = (built) => linesWith(renderVerify(everyResult, checklistOpts(everyDetail), { pages: { main: built }, modules }).markdown, "[row change] the page reacts").find((l) => l.includes("any of"))?.replaceAll("\u02CB", "`") || "";
  const quiet = manifest({ pkg: "MbMigrationBench", body: classic("MbContractPage").body.replace("onDetailChanged:", "onSomethingElse:") });
  const quietResult = runMigration(quiet);
  check("row change: a page that reacts to no detail has no section in the plan and no rows",
    () => !quietResult.plan.includes("row of a list changes") && !linesWith(renderVerify(quietResult, checklistOpts(quiet), {}).markdown, "[row change]").length);

  // ---- the built page ----
  const SOURCE = "MbContractItemDS";
  const model = { dataSources: { PDS: { type: "crt.EntityDataSource", config: { entitySchemaName: "MbContract" } },
    [SOURCE]: { type: "crt.EntityDataSource", config: { entitySchemaName: "MbContractItem" } },
    PaymentsDS: { type: "crt.EntityDataSource", config: { entitySchemaName: "MbContractPayment" } } } };
  const FORM = "UsrMbContractsV3App_FormPageModule", AMOUNT = "UsrMbContractsV3App_ContractAmountModule";
  const recordedDir = path.join(FIX, "mbcontract-v3-recorded");
  const readText = (f) => fs.readFileSync(path.join(recordedDir, f), "utf8");
  const bundle = JSON.parse(readText("bundle-main.json"));
  const modules = { [FORM]: readText(`modules/${FORM}.js`), [AMOUNT]: readText(`modules/${AMOUNT}.js`) };
  const recorded = { ...bundle, schemaName: bundle.name, modelConfig: model };
  const HANDLER = "[row change] the page reacts", LIVE = "[row change] live check";
  // An evidence cell shows a backtick as a look-alike character.
  const row = (label, page, extra = {}) => (linesWith(renderVerify(result, opts, { pages: { main: page }, ...extra }).markdown, label)[0] || "").replaceAll("\u02CB", "`");
  const holds = (title, line, mark, ...texts) => check(`row change: ${title}`, () => line.includes(mark) && texts.every((t) => line.includes(t)), () => line);
  const OPEN = "⚠ verify", CLOSED = "✅ Done", FAILED = "❌ MISSING";
  const RECALCULATE = "await contractPage.recalculateAmountOnItemsChange(request);";
  const RECIPE = `if (request.modelName === "${SOURCE}") { ${RECALCULATE} }`;
  const DELETE = `if (result && request.dataSourceName === "${SOURCE}") { ${RECALCULATE} }`;
  const handlerOf = ([request, body]) =>
    `{ request: "${request}", handler: async (request, next) => { const result = await next?.handle(request); ${body} return result; } }`;
  const handlers = (byRequest) => `[${Object.entries(byRequest).map(handlerOf).join(", ")}]`;
  const DELETE_HANDLED = { "crt.DeleteRecordsRequest": DELETE };
  const page = (handler, request = "crt.HandleModelEventRequest", more = DELETE_HANDLED) =>
    ({ ...recorded, handlers: handlers({ [request]: handler, ...more }) });

  holds("the recorded build that compares the list with a remembered one stays open", row(HANDLER, recorded, { modules }), OPEN, "crt.HandleModelEventRequest", "`MbContractItemDS`");
  holds("a handler of the list's reload stays open", row(HANDLER, page(RECIPE.replace("modelName", "dataSourceName"), "crt.LoadDataRequest"), { modules }), OPEN, "crt.HandleModelEventRequest");
  holds("the event handler of the list's data source closes it", row(HANDLER, page(RECIPE), { modules }), CLOSED);
  holds("the data source named by a constant of the module closes it", row(HANDLER, page("if (request.modelName === contractPage.ITEMS_DATA_SOURCE) { await contractPage.recalculateAmountOnItemsChange(request); }"), { modules }), CLOSED);
  holds("the handler that hands the request to a module closes it", row(HANDLER, page("await contractPage.onRowChanged(request);"),
    { modules: { ...modules, [FORM]: `define("${FORM}", [], function() { const ITEMS = "${SOURCE}"; async function onRowChanged(request) { if (request.modelName === ITEMS) { await recalc(request); } } return { onRowChanged }; });` } }), CLOSED);
  holds("a handler of another list's data source stays open", row(HANDLER, page(RECIPE.replace(SOURCE, "PaymentsDS")), { modules }), OPEN, "`MbContractItemDS`");
  holds("a request that names the list's data source in a module gives its key no meaning", row(HANDLER, page(RECIPE, undefined, { "crt.DeleteRecordsRequest": DELETE.replace(SOURCE, "PaymentsDS") }),
    { modules: { ...modules, UsrReload: `define("UsrReload", [], function() { return { reload: { type: "crt.LoadDataRequest", dataSourceName: "${SOURCE}" } }; });` } }), OPEN, "`crt.DeleteRecordsRequest`");
  holds("a handler that answers every data source stays open: writing the total would call it again", row(HANDLER, page("await contractPage.recalculateAmountOnItemsChange(request);"), { modules }), OPEN, "`modelName`");
  holds("a module that is not filed is named", row(HANDLER, page("await contractPage.onRowChanged(request);"), { modules: {} }), OPEN, `reads/modules/${FORM}.js`);
  holds("a page nobody read stays open", linesWith(renderVerify(result, opts, { pages: {} }).markdown, HANDLER)[0] || "", OPEN);
  holds("a page without the list's data source names the object to look for", row(HANDLER, { ...page(RECIPE), modelConfig: { dataSources: {} } }, { modules }), OPEN, "`MbContractItem`");

  // ---- what the platform sends no event for ----
  holds("a page that does not handle the delete of the list's toolbar stays open", row(HANDLER, page(RECIPE, undefined, {}), { modules }), OPEN, "`crt.DeleteRecordsRequest`", "`MbContractItemDS`");
  holds("a delete handler of another list stays open", row(HANDLER, page(RECIPE, undefined, { "crt.DeleteRecordsRequest": DELETE.replace(SOURCE, "PaymentsDS") }), { modules }), OPEN, "`crt.DeleteRecordsRequest`");
  const LIST = "ItemsList", OTHER = "PaymentsList";
  const grid = (attribute, enable) => ({ name: `${attribute}Grid`, type: "crt.DataGrid", items: `$${attribute}`, features: { editable: { enable } } });
  const attributes = { [LIST]: { modelConfig: { path: SOURCE } }, Items: { modelConfig: { path: SOURCE } }, [OTHER]: { modelConfig: { path: "PaymentsDS" } } };
  const withLists = (built, ...grids) => ({ ...built, viewModelConfig: { attributes }, viewConfig: [...recorded.viewConfig, ...grids] });
  const EDITS = { "crt.DeleteRecordsRequest": DELETE, "crt.SaveRecordsRequest": `if (result && request.itemsAttributeName === "${LIST}") { ${RECALCULATE} }`,
    "crt.SaveRecordRequest": `if ((await request.$context.${LIST}).some((r) => r.HasUnsavedData)) { ${RECALCULATE} }` };
  const without = (request) => Object.fromEntries(Object.entries(EDITS).filter(([key]) => key !== request));
  const editable = (more) => row(HANDLER, withLists(page(RECIPE, undefined, more), grid(LIST, true)), { modules });
  holds("a list edited in place needs the handler of its own save", editable(without("crt.SaveRecordsRequest")), OPEN, "`crt.SaveRecordsRequest`");
  holds("a list edited in place needs the handler of the page's save", editable(without("crt.SaveRecordRequest")), OPEN, "`crt.SaveRecordRequest`");
  holds("a page save that does not ask the rows for unsaved values stays open", editable({ ...EDITS, "crt.SaveRecordRequest": RECALCULATE }), OPEN, "`HasUnsavedData`");
  holds("a list edited in place with every handler closes it", editable(EDITS), CLOSED);
  holds("another list edited in place asks for nothing more", row(HANDLER, withLists(page(RECIPE), grid(LIST, false), grid(OTHER, true)), { modules }), CLOSED);

  // ---- the page tried on a stand ----
  const tried = path.join(FIX, "row-change-browser");
  const triedSource = fs.readFileSync(path.join(tried, "page.js"), "utf8");
  const triedHandlers = /SCHEMA_HANDLERS\*\/(\[[\s\S]*\])\/\*\*SCHEMA_HANDLERS/.exec(triedSource)[1].replaceAll("ItemsDS", SOURCE);
  const triedModule = fs.readFileSync(path.join(tried, "totals-module.js"), "utf8");
  const triedModules = { modules: { [TRIED_MODULE]: triedModule } };
  const triedPage = (...requests) => withLists({ ...recorded, deps: `["${TRIED_MODULE}"]`, args: "(totals)", handlers: `[${[...handlerEntriesByRequest(triedHandlers)].filter(([request]) => requests.includes(request)).flatMap(([, entries]) => entries).join(", ")}]` },
    grid("Items", true));
  holds("the handlers that kept the total right on a stand close it", row(HANDLER, triedPage("crt.HandleModelEventRequest", ...Object.keys(EDITS)), triedModules), CLOSED);
  holds("the handlers that lost changes on a stand leave it open", row(HANDLER, triedPage("crt.LoadDataRequest", "crt.HandleViewModelAttributeChangeRequest"), triedModules), OPEN, "crt.HandleModelEventRequest");
  holds("a handler that names the list only in a comment stays open", row(HANDLER, page(`/* modelName === "${SOURCE}" */ // modelName ${SOURCE}\n ${RECALCULATE}`), { modules }), OPEN, "`modelName`");
  holds("a string that holds `//` hides nothing after it", row(HANDLER, page(`const url = "http://x"; ${RECIPE}`), { modules }), CLOSED);
  const written = await triedPageRunner(triedSource, triedModule, [{ Id: "own", UsrTotal: 30 }]);
  const writes = async (title, request, expected, context, answer) => reads(`the tried page: ${title}`, await written(request, context, answer), expected);
  const rowEvent = (type, id, modelName = "ItemsDS") => ({ type: "crt.HandleModelEventRequest", modelName,
    modelEvent: { type, modelId: "not the row's Id", payload: { primaryAttributesValues: [[{ name: "Id", value: id }]] } } });
  const listRead = (loadType, more) => ({ type: "crt.LoadDataRequest", dataSourceName: "ItemsDS", config: { loadType }, ...more });
  await writes("a reload of the list sent with the page's scope recalculates its total", listRead("reload"), "UsrAmountReload");
  await writes("the read of a changed row the platform sends without a scope never reaches the page", listRead("load", { scopes: undefined }), "");
  await writes("the reload the platform sends without a scope never reaches the page", listRead("reload", { scopes: undefined }), "");
  await writes("the event of a changed row recalculates", rowEvent("update", "own"), "UsrAmount");
  await writes("the event of a row added to the record recalculates", rowEvent("create", "own"), "UsrAmount");
  await writes("the event of a row added to another parent does not", rowEvent("create", "other"), "");
  await writes("the event of the page's own record does not", rowEvent("update", "parent", "PDS"), "");
  await writes("a delete with the list's toolbar recalculates", { type: "crt.DeleteRecordsRequest", dataSourceName: "ItemsDS" }, "UsrAmount");
  await writes("a delete whose rows no event reported recalculates", { type: "crt.DeleteRecordsRequest", dataSourceName: "ItemsDS", recordIds: ["silent"] }, "UsrAmount");
  await writes("the event of a deleted row recalculates", rowEvent("delete", "gone"), "UsrAmount");
  await writes("a delete the user cancelled does not recalculate", { type: "crt.DeleteRecordsRequest", dataSourceName: "ItemsDS", recordIds: ["silent"] }, "", {}, false);
  await writes("Save all that saved some of the rows and answers false recalculates", { type: "crt.SaveRecordsRequest", itemsAttributeName: "Items" }, "UsrAmount", {}, false);
  await writes("a second delete of the same row recalculates: the first may have been refused", { type: "crt.DeleteRecordsRequest", dataSourceName: "ItemsDS", recordIds: ["silent"] }, "UsrAmount");
  await writes("the event of a row its delete request reported recalculates", rowEvent("delete", "silent"), "UsrAmount");
  await writes("a save of the rows edited in the list recalculates", { type: "crt.SaveRecordsRequest", itemsAttributeName: "Items" }, "UsrAmount");
  const savePage = (title, unsaved, expected, answer) => writes(title, { type: "crt.SaveRecordRequest" }, expected, { Items: [{ HasUnsavedData: Promise.resolve(unsaved) }] }, answer);
  await savePage("a page save with a row edited in the list recalculates", true, "UsrAmount");
  await savePage("a page save that saved some of the edited rows and answers false recalculates", true, "UsrAmount", false);
  await savePage("a page save without one does not", false, "");
  const { trials } = JSON.parse(fs.readFileSync(path.join(tried, "trials.json"), "utf8"));
  const changed = trials.filter((t) => t.before !== t.after);
  check("row change: the recorded trials show the event with its three requests right, and the reload of the list wrong, for every change",
    () => changed.length > 0 && changed.every((t) => (t.event === t.after) === !(t.withoutDeleteHandler || (t.remembersDeletes && t.case === "DeleteAfterRefusal")) && t.reload !== t.after));
  check("row change: the recorded trials show the comparison with the remembered list wrong for the rows edited in the list, and only there",
    () => changed.every((t) => (t.compare === t.after) === !t.case.startsWith("InList")));

  const calculations = (t) => t.log.filter((l) => l === "recalculated UsrAmount").length;
  const expectedCalculations = (t) => (t.before === t.after ? 0 : t.log.filter((l) => l === "event ItemsDS delete").length + 1);
  const ofModule = trials.filter((t) => t.module && !t.eventFirstOnly && !t.remembersDeletes);
  check("row change: the recorded trials of the module calculate for each signal of a change, and not for another parent's row",
    () => ofModule.length > 0 && ofModule.every((t) => calculations(t) === expectedCalculations(t)), () => ofModule.filter((t) => calculations(t) !== expectedCalculations(t)));

  // ---- a page that reacts to every detail ----
  const NOTES = "DeliveryNotesDS";
  const twoLists = (...handled) => ({ ...page(...handled), modelConfig: { dataSources: { ...model.dataSources, [NOTES]: { type: "crt.EntityDataSource", config: { entitySchemaName: "MbDeliveryNote" } } } } });
  const forPayments = (code) => code.replaceAll(SOURCE, "PaymentsDS");
  const forBoth = (code) => `${forPayments(code)} ${code.replaceAll(SOURCE, NOTES)}`;
  holds("a page that reacts to every detail stays open while one list has no handler", everyRow(twoLists(forPayments(RECIPE), undefined, { "crt.DeleteRecordsRequest": forPayments(DELETE) })), OPEN, "does not name `DeliveryNotesDS`");
  holds("the same with the event of both and the delete of one", everyRow(twoLists(forBoth(RECIPE), undefined, { "crt.DeleteRecordsRequest": forPayments(DELETE) })), OPEN, "`crt.DeleteRecordsRequest` names `DeliveryNotesDS`");
  holds("the handlers of both lists close it", everyRow(twoLists(forBoth(RECIPE), undefined, { "crt.DeleteRecordsRequest": forBoth(DELETE) })), CLOSED);

  // ---- two details over one object ----
  const pair = (second) => { const body = classic("MbContractPage").body;
    const key = /(\w+|"\w+"):\s*\{\s*"schemaName": "MbContractItemDetail"/.exec(body)[0];
    return manifest({ pkg: "MbMigrationBench", body: body.replace(key, `ReturnedItems: { "schemaName": "${second}", "entitySchemaName": "MbContractItem", "filter": { "detailColumn": "MbReturnedContract", "masterColumn": "Id" }, "subscriber": { "methodName": "mbRecalculateAmount" } }, ${key}`)
      .replace(/diff:[^[]*\[/, '$& { operation: "insert", name: "ReturnedItems", parentName: "GeneralInfoTab", propertyName: "items", values: { itemType: 2 } },') }); };
  const RETURNED = "ReturnedItemsDS";
  const bothLists = (...handled) => ({ ...page(...handled), modelConfig: { dataSources: { ...model.dataSources, [RETURNED]: model.dataSources[SOURCE] } } });
  const bothSources = (code) => `${code} ${code.replaceAll(SOURCE, RETURNED)}`;
  const itemRows = (second, built) => { const run = pair(second); return linesWith(renderVerify(runMigration(run), checklistOpts(run), { pages: { main: built }, modules }).markdown, "[row change] the page reacts").filter((l) => l.includes("MbContractItemDetail") || l.includes("MbReturnedItemDetail")).map((l) => l.replaceAll("\u02CB", "`")); };
  const oneHandled = itemRows("MbReturnedItemDetail", bothLists(RECIPE));
  check("row change: two details over one object stay open while one of their lists has no handler",
    () => oneHandled.length === 2 && oneHandled.every((l) => l.includes(OPEN) && l.includes(RETURNED)), () => oneHandled);
  const bothHandled = itemRows("MbReturnedItemDetail", bothLists(bothSources(RECIPE), undefined, { "crt.DeleteRecordsRequest": bothSources(DELETE) }));
  check("row change: the handlers of both lists close them", () => bothHandled.length === 2 && bothHandled.every((l) => l.includes(CLOSED)), () => bothHandled);
  const sameSchema = itemRows("MbContractItemDetail", bothLists(RECIPE));
  check("row change: one Classic detail shown twice owes one row for both lists",
    () => sameSchema.length === 1 && sameSchema[0].includes(OPEN) && sameSchema[0].includes(RETURNED), () => sameSchema);

  // ---- standard features and details nobody placed ----
  const feature = (placed) => ({ entity: "Doc", schemas: [{ pkg: "P", body: `define("DocPage", [], function() { return { entitySchemaName: "Doc", details: { Tasks: { schemaName: "ActivityDetailV2", entitySchemaName: "Activity", filter: { detailColumn: "Doc", masterColumn: "Id" }, subscriber: { methodName: "recalc" } } },
    methods: { recalc: function() {} }, diff: [{ operation: "insert", name: "T", parentName: "Tabs", values: { itemType: 15, isTab: true } }${placed ? ', { operation: "insert", name: "Tasks", parentName: "T", propertyName: "items", values: { itemType: 2 } }' : ""}] }; });` }] });
  const reactionsIn = (run) => linesWith(run.plan, "calls `recalc`").length;
  check("row change: the `subscriber` of a detail that became a standard feature is found by its key",
    () => reactionsIn(runMigration(feature(true), { baseDir: FIX })) === 1);
  check("row change: a detail that awaits its placement is not built and owes nothing",
    () => reactionsIn(runMigration(feature(false), { baseDir: FIX })) === 0);
  reads("the details shown", JSON.stringify(detailsShown({ details: [{ element: "A", detailSchema: "ADetail", entity: "A" }, { element: "B", unplaced: true }], standardFeatures: [{ detailKey: "F", classicDetail: "FDetail", entity: "F" }] })
    .map((d) => [d.element, d.detailSchema])), '[["A","ADetail"],["F","FDetail"]]');

  // ---- a page opened from a detail, and the key the builder records ----
  const child = { entity: "ChildA", schemas: [{ pkg: "C", body: `define("ChildAPage", [], function() { return { entitySchemaName: "ChildA", details: { Lines: { schemaName: "LinesDetail", entitySchemaName: "Line", filter: { detailColumn: "M", masterColumn: "Id" } } },
    methods: { onDetailChanged: function() { this.callParent(arguments); this.recalc(); } }, diff: [{ operation: "insert", name: "Lines", parentName: "Tabs", propertyName: "items", values: { itemType: 2 } }] }; });` }], detailSchemas: { Lines: { entity: "Line" } } };
  const parent = { entity: "Par", schemas: [{ pkg: "P", body: `define("ParPage", [], function() { return { entitySchemaName: "Par", details: { D1: { schemaName: "ChildADetail", entitySchemaName: "ChildA", filter: { detailColumn: "M", masterColumn: "Id" } } },
    diff: [{ operation: "insert", name: "D1", parentName: "Tabs", propertyName: "items", values: { itemType: 2 } }] }; });` }], detailSchemas: { D1: { entity: "ChildA", editPage: "ChildAPage" } }, childPageSchemas: { ChildAPage: child } };
  const parentResult = runMigration(parent, { baseDir: FIX }), parentOpts = checklistOpts(parent);
  const childRows = linesWith(renderVerify(parentResult, parentOpts, {}).markdown, "[row change]");
  check("row change: a page opened from a detail gets its own plan line and both rows",
    () => linesWith(parentResult.plan, "calls `recalc`").length === 1 && childRows.length === 2, () => [linesWith(parentResult.plan, "recalc"), childRows]);
  const plan = readPlan(result, opts);
  const names = (list) => JSON.stringify(list).includes(CHECK_KEY);
  check("row change: the read plan leaves the live check to the builder", () => names(plan.builderRecorded) && !names(plan.reads), () => plan.builderRecorded);

  check("row change: the read plan does not call the live check an outcome of the converter",
    () => { const line = linesWith(renderReadPlan(plan), CHECK_KEY).join(" "); return line.includes("build agent") && !line.includes("converter"); }, () => linesWith(renderReadPlan(plan), CHECK_KEY));

  // ---- the live check ----
  const GOOD = { attribute: "PDS_MbAmount", change: { before: 100, expected: 110, page: 110, database: 110 }, add: { before: 110, expected: 120, page: 120, database: 120 }, delete: { before: 120, expected: 110, page: 110, database: 110 } };
  const live = (record) => row(LIVE, page(RECIPE), { modules, reachability: { [CHECK_KEY]: record } });
  holds("a check nobody made stays open and names its key", live(null), OPEN, CHECK_KEY, "recorded.json");
  holds("a check of all three actions closes it", live(GOOD), CLOSED, "`PDS_MbAmount`");
  const liveInList = (record) => row(LIVE, withLists(page(RECIPE, undefined, EDITS), grid(LIST, true)), { modules, reachability: { [CHECK_KEY]: record } });
  holds("a list edited in place needs the edit in the list too", liveInList(GOOD), OPEN, "editInList");
  holds("the edit in the list cannot be ruled out: the page offers it", liveInList({ ...GOOD, editInList: { notApplicable: "rows are edited on their page" } }), OPEN, "editInList");
  holds("the edit in the list closes it", liveInList({ ...GOOD, editInList: { before: 110, expected: 125, page: 125, database: 125 } }), CLOSED);
  holds("a missing action stays open and is named", live({ ...GOOD, delete: undefined }), OPEN, "delete");
  holds("a missing value stays open", live({ ...GOOD, add: { before: 110, expected: 120, page: 120 } }), OPEN, "add");
  holds("a page that differs from the database fails", live({ ...GOOD, change: { before: 100, expected: 110, page: 100, database: 110 } }), FAILED, "change");
  holds("a value that did not change anywhere fails", live({ ...GOOD, add: { before: 110, expected: 110, page: 110, database: 110 } }), FAILED, "add");
  holds("a wrong total that the page and the database agree on fails", live({ ...GOOD, add: { before: 110, expected: 120, page: 999, database: 999 } }), FAILED, "add", "999");
  holds("a check without the expected value stays open", live({ ...GOOD, add: { before: 110, page: 120, database: 120 } }), OPEN, "add");
  holds("an action the Classic list does not offer is recorded with its reason", live({ ...GOOD, delete: { notApplicable: "the Classic list has no delete" } }), CLOSED);
  holds("all three actions ruled out is no check", live({ attribute: "PDS_MbAmount", change: { notApplicable: "a" }, add: { notApplicable: "b" }, delete: { notApplicable: "c" } }), OPEN);
  holds("an unnamed value stays open", live({ ...GOOD, attribute: "" }), OPEN, "attribute");
}
