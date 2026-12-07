// RUNTIME PATTERNS and the platform surface: the rules that hold page and module code to what survives a real site —
// no fixed wait before a read, no field change that saves the record, no request or SDK member outside the documented
// surface — and the C# counter kept unique by an in-process lock. Each fires on the pattern and stays silent on the
// form it asks for. Imported and run by `run-mapper-server-code.mjs`, which hands it its `check`.
import { lintModuleQuality, lintRunQuality, QUALITY_RULES, QUALITY_ROW_RULES } from "../../skills/classic-to-freedom-migration/engine/quality.mjs";
import { CSHARP_RULES, CSHARP_ROW_RULES, lintServerSchema } from "../../skills/classic-to-freedom-migration/engine/csharp.mjs";
import { platformSurface } from "../../skills/classic-to-freedom-migration/engine/runtime-rules.mjs";
import * as surfaceModule from "../../scripts/build-platform-surface.mjs";
const { buildPlatformSurface, REFUSED_SDK } = surfaceModule;
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const R = QUALITY_RULES;
const moduleOf = (body, name = "UsrOrderModule") => `define("${name}", ["@creatio-devkit/common"], function(sdk) {\n${body}\nreturn { run };\n});`;
const found = (src, rule) => lintModuleQuality("UsrOrderModule", moduleOf(src)).findings.filter((f) => f.rule === rule);

// A generator that keeps its number unique with an in-process lock around a counter in a system setting.
const LOCKED_GENERATOR = `namespace Terrasoft.Configuration
{
\tpublic class AbNumberGenerator
\t{
\t\tprivate static readonly object SyncRoot = new object();
\t\tpublic string Next(UserConnection uc) {
\t\t\tlock (SyncRoot) {
\t\t\t\tint next = Convert.ToInt32(CoreSysSettings.GetValue(uc, "AbLastNumber")) + 1;
\t\t\t\tCoreSysSettings.SetDefValue(uc, "AbLastNumber", next);
\t\t\t\treturn next.ToString();
\t\t\t}
\t\t}
\t}
}`;
const SEQUENCE_GENERATOR = `namespace Terrasoft.Configuration
{
\tpublic class AbNumberGenerator
\t{
\t\tpublic string Next(UserConnection uc) => new SequenceMap(uc).GetByNameOrDefault("AbNumber").GetNextValue().ToString();
\t}
}`;

// The platform-surface generator over small sources in a temp folder: two registry versions, a request guide, a guide
// that names a request only to forbid it, and a devkit guide. `refused` stands in for the refused-names list.
function buildFixtureSurface({ refused } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "surface-"));
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  try {
    write("registry/8.3.0/RequestRegistry.json", JSON.stringify({ requests: [{ requestType: "crt.OldOnlyRequest" }] }));
    write("registry/latest/RequestRegistry.json", JSON.stringify({ requests: [{ requestType: "crt.NewOnlyRequest" }] }));
    write("knowledge/guidance/mcp/guides/page-schema/handlers-requests.md", "| open | `crt.GuideRequest` |");
    write("knowledge/guidance/mcp/guides/business-rules/business-rules.md", "never a handler/crt.InitRequest");
    write("knowledge/guidance/mcp/guides/page-schema/creatio-devkit-common.md", "`sdk.GuideService` and `filters.addSchemaColumnGuideFilter(x)`");
    return buildPlatformSurface({ registry: path.join(dir, "registry"), knowledge: path.join(dir, "knowledge"), ...(refused ? { refused } : {}) });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

export function runRuntimePatternChecks(check) {
  // ---- csharp-in-process-counter ----
  const counter = (src) => lintServerSchema("AbNumberGenerator", src, { prefix: "ab" }).findings.filter((f) => f.rule === CSHARP_RULES.inProcessCounter);
  check("csharp-in-process-counter: a lock around a counter in a system setting is a finding naming the web-farm risk and the safe form, at the lock",
    () => counter(LOCKED_GENERATOR).length === 1 && counter(LOCKED_GENERATOR)[0].line === 7
      && /web farm/.test(counter(LOCKED_GENERATOR)[0].text) && /SequenceMap/.test(counter(LOCKED_GENERATOR)[0].text),
    () => counter(LOCKED_GENERATOR));
  check("csharp-in-process-counter: a static numeric field incremented is a finding without a lock too",
    () => counter("public class AbCounter { private static int _next; public int Take() { return ++_next; } }").length === 1);
  check("csharp-in-process-counter: a database sequence, and a lock around a cache with no counter, stay silent",
    () => counter(SEQUENCE_GENERATOR).length === 0
      && counter("public class AbCache { private static readonly object Gate = new object(); public void Put(string k) { lock (Gate) { _map[k] = 1; } } }").length === 0);
  const unrelated = counter("public class AbCache {\n\tprivate static readonly object Gate = new object();\n"
    + "\tpublic void Put(string k) { lock (Gate) { _map[k] = 1; } }\n"
    + "\tpublic void Remember(UserConnection uc, string v) { SysSettings.SetValue(uc, \"AbLastUser\", v); }\n}");
  check("csharp-in-process-counter: a lock and a setting write in another method only note a look, never block",
    () => unrelated.length === 1 && unrelated[0].advisory === true && /outside the guarded code/.test(unrelated[0].text), () => unrelated);
  const monitor = counter("public class AbGen { static readonly object G = new object();\n"
    + "public int Next(UserConnection uc) { Monitor.Enter(G); try { int n = Read(uc) + 1; SysSettings.SetDefValue(uc, \"AbNo\", n); return n; } finally { Monitor.Exit(G); } } }");
  const synced = counter("public class AbGen {\n[MethodImpl(MethodImplOptions.Synchronized)]\npublic void Next(UserConnection uc) { SysSettings.SetValue(uc, \"AbNo\", Read(uc) + 1); }\n}");
  const viaHelper = counter("public class AbGen {\n\tprivate static readonly object G = new object();\n"
    + "\tpublic string Next(UserConnection uc) {\n\t\tlock (G) {\n\t\t\treturn TakeNumber(uc).ToString();\n\t\t}\n\t}\n"
    + "\tprivate int TakeNumber(UserConnection uc) { int n = Read(uc) + 1; Store(uc, n); return n; }\n"
    + "\tprivate void Store(UserConnection uc, int n) { CoreSysSettings.SetDefValue(uc, \"AbNo\", n); }\n}");
  check("csharp-in-process-counter: a lock around the schema's own method that writes the setting (two calls deep) blocks at the lock",
    () => viaHelper.length === 1 && !viaHelper[0].advisory && viaHelper[0].line === 4, () => viaHelper);
  check("csharp-in-process-counter: a setting write between `Monitor.Enter` and `Monitor.Exit`, or in a synchronized method, blocks",
    () => monitor.length === 1 && !monitor[0].advisory && /`Monitor\.Enter`/.test(monitor[0].text)
      && synced.length === 1 && !synced[0].advisory && /MethodImplOptions\.Synchronized/.test(synced[0].text), () => ({ monitor, synced }));
  const preference = counter("public class AbTips {\n\tprivate static readonly object G = new object();\n"
    + "\tpublic void Show(UserConnection uc, bool value) {\n\t\tlock (G) {\n\t\t\tfor (int i = 0; i < 3; i++) { Log(i); }\n"
    + "\t\t\tSysSettings.SetValue(uc, \"UsrShowTips\", value);\n\t\t}\n\t}\n}");
  check("csharp-in-process-counter: a guarded write of a value no step builds (a Boolean preference; a `for` loop's `i++` is no counter) is noted, never blocking",
    () => preference.length === 1 && preference[0].advisory === true && /no number is stepped/.test(preference[0].text), () => preference);
  check("csharp-in-process-counter: the rule has its Server code row",
    () => CSHARP_ROW_RULES.some((r) => r.rule === CSHARP_RULES.inProcessCounter));

  // ---- fixed-wait-before-read ----
  const waitThenLoad = "const ADDED_PRODUCT_DELAY_MS = 1000;\nconst delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));\n"
    + "async function run($context, id) {\nawait startProcess(id);\nawait delay(ADDED_PRODUCT_DELAY_MS);\nawait helper.loadLookupValue({ $context, recordId: id });\n}";
  const waits = found(waitThenLoad, R.fixedWaitBeforeRead);
  check("fixed-wait-before-read: a constant sleep through a local delay helper, then a load, is a finding at the wait naming the delay",
    () => waits.length === 1 && waits[0].line === 6 && /1000 ms \(`ADDED_PRODUCT_DELAY_MS`\)/.test(waits[0].text), () => waits);
  check("fixed-wait-before-read: an inline `new Promise(… setTimeout …)` sleep and a `setTimeout` callback that reads are findings too",
    () => found("async function run(m) {\nawait new Promise((r) => setTimeout(r, 500));\nreturn m.load();\n}", R.fixedWaitBeforeRead).length === 1
      && found("function run(m) {\nsetTimeout(() => m.load(), 300);\n}", R.fixedWaitBeforeRead).length === 1);
  check("fixed-wait-before-read: awaiting the operation's own result, a wait with nothing read after it, and a delay that is not a constant stay silent",
    () => found("async function run($context, id) {\nconst done = await startProcess(id);\nif (done) await helper.loadLookupValue({ $context, recordId: id });\n}", R.fixedWaitBeforeRead).length === 0
      && found("const delay = (ms) => new Promise((r) => setTimeout(r, ms));\nasync function run() {\nawait delay(200);\nshowHint();\n}", R.fixedWaitBeforeRead).length === 0
      && found("const delay = (ms) => new Promise((r) => setTimeout(r, ms));\nasync function run(ms, m) {\nawait delay(ms);\nreturn m.load();\n}", R.fixedWaitBeforeRead).length === 0);

  check("fixed-wait-before-read: `setTimeout(fn, 0)` defers to the next turn and is no wait; any positive constant delay still is",
    () => found("function run(m) {\nsetTimeout(() => m.refresh(), 0);\n}", R.fixedWaitBeforeRead).length === 0
      && found("const NEXT_TICK = 0;\nfunction run(m) {\nsetTimeout(() => m.refresh(), NEXT_TICK);\n}", R.fixedWaitBeforeRead).length === 0
      && found("const delay = (ms) => new Promise((r) => setTimeout(r, ms));\nasync function run(m) {\nawait delay(0);\nreturn m.load();\n}", R.fixedWaitBeforeRead).length === 0
      && found("function run(m) {\nsetTimeout(() => m.refresh(), 1000);\n}", R.fixedWaitBeforeRead).length === 1
      && found("function run(m) {\nsetTimeout(() => m.refresh(), 1);\n}", R.fixedWaitBeforeRead).length === 1);
  check("fixed-wait-before-read: a promise that resolves on a message, with a constant timer only as a guard, waits for the operation and stays silent",
    () => found("async function run(m, channel) {\nawait new Promise((resolve) => { channel.subscribe(resolve); setTimeout(resolve, 10000); });\nreturn m.load();\n}", R.fixedWaitBeforeRead).length === 0
      && found("async function run(m, channel) {\nawait new Promise((resolve) => { channel.subscribe(() => resolve()); setTimeout(resolve, 10000); });\nreturn m.load();\n}", R.fixedWaitBeforeRead).length === 0);
  const ownTimer = found("function waitForProcess() { return new Promise((resolve) => setTimeout(resolve, 1000)); }\n"
    + "async function run(m, id) {\nawait startProcess(id);\nawait waitForProcess();\nreturn m.load();\n}", R.fixedWaitBeforeRead);
  const byDefault = found("const pause = (ms = 700) => new Promise((resolve) => setTimeout(resolve, ms));\nasync function run(m) {\nawait pause();\nreturn m.load();\n}", R.fixedWaitBeforeRead);
  check("fixed-wait-before-read: a helper's delay is read from its own timer — a constant written in the helper, or the default of the parameter it passes on",
    () => ownTimer.length === 1 && ownTimer[0].value === 1000 && ownTimer[0].line === 5 && byDefault.length === 1 && byDefault[0].value === 700,
    () => ({ ownTimer, byDefault }));
  check("fixed-wait-before-read: a timer-only promise whose timer calls `resolve` in a callback is still a fixed sleep",
    () => found("async function run(m) {\nawait new Promise((resolve) => setTimeout(() => resolve(), 800));\nreturn m.load();\n}", R.fixedWaitBeforeRead).length === 1);

  // ---- undocumented-platform-api ----
  const surface = platformSurface();
  const api = (src) => found(src, R.undocumentedPlatformApi).map((f) => f.text);
  check("undocumented-platform-api: a request outside the documented list is a finding, once per request",
    () => { const t = api("async function run(r) {\nawait sdk.HandlerChainService.instance.process({ type: \"crt.7XRequest\", $context: r.$context });\nreturn \"crt.7XRequest\";\n}");
      return t.length === 1 && /`crt\.7XRequest` is not a documented platform request/.test(t[0]); });
  check("undocumented-platform-api: an SDK object's method outside its documented list is a finding, also when a helper builds the object",
    () => { const t = api("async function build() { const filters = new sdk.FilterGroup(); await filters.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Equal, \"Type\", 1); return filters; }\n"
      + "async function run(r) { const filter = await build(); r.parameters = [{ type: \"filter\", value: filter.serializeItem(filter) }]; }");
      return t.length === 1 && /`filter\.serializeItem` is not a documented `sdk\.FilterGroup` member/.test(t[0]); });
  check("undocumented-platform-api: an `sdk` member outside the list is a finding; documented requests and members stay silent",
    () => api("function run() { return sdk.InternalCache.get(); }").length === 1
      && api("async function run(r) { const m = await sdk.Model.create(\"UsrOrder\"); await sdk.HandlerChainService.instance.process({ type: \"crt.SaveRecordRequest\", $context: r.$context }); return m; }").length === 0);
  const severity = (src) => found(src, R.undocumentedPlatformApi).map((f) => (f.advisory ? "noted" : "blocking")).join();
  check("undocumented-platform-api: an undocumented request blocks; an SDK member or SDK-object method outside the hand-kept list is noted, not blocking",
    () => severity("function run() { return \"crt.7XRequest\"; }") === "blocking"
      && severity("function run() { return sdk.InternalCache.get(); }") === "noted"
      && severity("function run() { const f = new sdk.FilterGroup(); return f.serializeItem(f); }") === "noted");
  check("undocumented-platform-api: the package's documented exports and FilterGroup methods are on the list (no finding)",
    () => found("function run() { const f = new sdk.FilterGroup(); f.addSchemaColumnBetweenFilterWithParameters(sdk.ComparisonType.Between, \"Amount\", 1, 9);\n"
      + "return [sdk.AggregationType.Count, sdk.AggregationEvalType.All, sdk.FilterType.Compare, sdk.LogicalOperatorType.And, sdk.SysValuesService, sdk.ProcessEngineService]; }",
    R.undocumentedPlatformApi).length === 0);
  check("undocumented-platform-api: the shipped surface is the generated one, holding the registry's requests and the devkit guide's members",
    () => surface.meta?.generator === "scripts/build-platform-surface.mjs"
      && ["crt.OpenSelectionWindowRequest", "crt.OpenLookupPageRequest", "crt.HandleViewModelInitRequest"].every((r) => surface.requests.has(r))
      && ["MessageChannelType", "ViewModelCollectionActionType"].every((m) => surface.sdkMembers.has(m)));
  check("build-platform-surface: requests from every registry version and the request guide only, SDK names from the devkit guides only",
    () => { const built = buildFixtureSurface(); return built.requests.join() === "crt.GuideRequest,crt.NewOnlyRequest,crt.OldOnlyRequest"
      && built.sdkMembers.join() === "GuideService" && built.sdkClassMethods.FilterGroup.join() === "addSchemaColumnGuideFilter"
      && built.meta.sources.some((s) => s.source === "RequestRegistry" && s.version === "8.3.0"); },
    () => buildFixtureSurface());
  check("build-platform-surface: the generator keeps no request list of its own, and its refused-SDK list is empty while the guides carry every name",
    () => !("TOOLKIT_REQUESTS" in surfaceModule) && Object.keys(REFUSED_SDK.members).length === 0 && Object.keys(REFUSED_SDK.classMethods.FilterGroup).length === 0);
  check("build-platform-surface: a refused SDK name joins the list with its reason; one the guides document, or one without a reason, fails the build",
    () => { const built = buildFixtureSurface({ refused: { members: { HiddenService: "internal" }, classMethods: { FilterGroup: {} } } });
      const fails = (refused) => { try { buildFixtureSurface({ refused }); return false; } catch { return true; } };
      return built.sdkMembers.includes("HiddenService") && built.meta.sources.some((s) => s.source === "refused" && s.name === "HiddenService" && s.reason === "internal")
        && fails({ members: { GuideService: "internal" }, classMethods: { FilterGroup: {} } })
        && fails({ members: { HiddenService: "" }, classMethods: { FilterGroup: {} } }); });
  check("undocumented-platform-api: the documented surface is one list holding the platform's own requests and SDK members",
    () => surface.requests.has("crt.HandleViewModelAttributeChangeRequest") && surface.requests.has("crt.SaveRecordRequest")
      && !surface.requests.has("crt.7XRequest") && surface.sdkMembers.has("FilterGroup") && !surface.classMethods.get("FilterGroup").has("serializeItem"));

  // ---- field-change-saves-record ----
  const change = (attr, call) => `{ request: "crt.HandleViewModelAttributeChangeRequest", handler: async (request, next) => {\n`
    + `const result = await next?.handle(request);\nif (request.attributeName === "${attr}") {\nawait page.${call}(request);\n}\nreturn result;\n} }`;
  const pageModule = (fillBody) => `define("UsrLinePageModule", ["@creatio-devkit/common"], function(sdk) {
async function saveQuantity(request) {
request.$context.Count = 1;
return sdk.HandlerChainService.instance.process({ type: "crt.SaveRecordRequest", $context: request.$context, scopes: [...request.scopes] });
}
async function applyProductChange(request) { return saveQuantity(request); }
function fillColumns($context, line) { ${fillBody} }
async function applyOrderLineChange(request) { fillColumns(request.$context, await readLine(request)); }
async function applyNoteChange(request) { request.$context.NoteLength = 3; }
return { applyProductChange, applyOrderLineChange, applyNoteChange };
});`;
  const runOf = (fillBody, handlers) => lintRunQuality(
    { main: { handlers: `[${handlers.join(", ")}]`, validators: "{}", converters: "{}", deps: '["UsrLinePageModule"]', args: "(page)" } },
    undefined, new Set(), { UsrLinePageModule: pageModule(fillBody) }, new Set()).get("main").findings.filter((f) => f.rule === R.fieldChangeSavesRecord);
  const handlers = [change("Product", "applyProductChange"), change("OrderLine", "applyOrderLineChange"), change("Note", "applyNoteChange")];
  const plain = runOf("$context.Product = line.product;", handlers);
  check("field-change-saves-record: a change handler that saves through the module, and a plain write that starts it from another handler, are both findings",
    () => plain.length === 2 && /handler for `Product` sends `crt\.SaveRecordRequest` through `UsrLinePageModule\.saveQuantity`/.test(plain[0].text)
      && /plain write `\$context\.Product = …` in `UsrLinePageModule\.fillColumns` starts the change handler of `Product`/.test(plain[1].text), () => plain);
  const prevented = runOf("$context.setValue({ Product: line.product }, { preventAttributeChangeRequest: true });", handlers);
  check("field-change-saves-record: a write with `preventAttributeChangeRequest` starts no handler, so only the saving handler stays a finding",
    () => prevented.length === 1 && /handler for `Product`/.test(prevented[0].text), () => prevented);
  const unfiltered = `{ request: "crt.HandleViewModelAttributeChangeRequest", handler: async (request, next) => {\n`
    + `const result = await next?.handle(request);\nawait page.applyProductChange(request);\nreturn result;\n} }`;
  const any = runOf("$context.Product = line.product;", [unfiltered, change("OrderLine", "applyOrderLineChange")]);
  check("field-change-saves-record: a saving change handler that tests no attribute reacts to every write, so the plain write that starts it is a finding too",
    () => any.length >= 2 && /handler sends `crt\.SaveRecordRequest`/.test(any[0].text)
      && any.some((f) => /plain write `\$context\.Product = …` in `UsrLinePageModule\.fillColumns`/.test(f.text)), () => any);
  // The same module with its saving function written as the exported value, or assigned to a returned local object.
  const inlineModule = (exportsBlock) => `define("UsrLinePageModule", ["@creatio-devkit/common"], function(sdk) {
async function saveQuantity(request) {
return sdk.HandlerChainService.instance.process({ type: "crt.SaveRecordRequest", $context: request.$context, scopes: [...request.scopes] });
}
${exportsBlock}
});`;
  const inlineRun = (exportsBlock) => lintRunQuality(
    { main: { handlers: `[${change("Product", "applyProductChange")}]`, validators: "{}", converters: "{}", deps: '["UsrLinePageModule"]', args: "(page)" } },
    undefined, new Set(), { UsrLinePageModule: inlineModule(exportsBlock) }, new Set()).get("main").findings.filter((f) => f.rule === R.fieldChangeSavesRecord);
  const method = inlineRun("return { applyProductChange(request) { return saveQuantity(request); } };");
  const property = inlineRun("return { applyProductChange: function (request) { return saveQuantity(request); } };");
  const assigned = inlineRun("const api = {};\napi.applyProductChange = async (request) => saveQuantity(request);\nreturn api;");
  check("field-change-saves-record: a saving function exported in place — a method, a function-valued property, or a member assigned to the returned object — is followed to the save",
    () => [method, property, assigned].every((f) => f.length === 1 && /through `UsrLinePageModule\.saveQuantity`/.test(f[0].text)),
    () => ({ method, property, assigned }));
  check("field-change-saves-record: change handlers that do not save stay silent",
    () => runOf("$context.Product = line.product;", [change("Note", "applyNoteChange")]).length === 0);
  check("runtime rules: each has its Code quality row",
    () => [R.fixedWaitBeforeRead, R.fieldChangeSavesRecord, R.undocumentedPlatformApi].every((rule) => QUALITY_ROW_RULES.some((r) => r.rule === rule)));
}
