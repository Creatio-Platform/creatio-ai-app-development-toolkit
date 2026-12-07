// RUNTIME PATTERNS and the platform surface: the C# counter kept unique by an in-process lock, and the SDK members
// held to the documented platform surface (noted, never blocking). Each fires on the pattern and stays silent on the
// form it asks for. A fixed wait before a read, a field change that saves the record and a request outside the
// documented requests are clio's page lint's. Imported and run by `run-mapper-server-code.mjs`, which hands it its
// `check`.
import { lintModuleQuality, QUALITY_RULES, QUALITY_ROW_RULES } from "../../skills/classic-to-freedom-migration/engine/quality.mjs";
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

  // ---- undocumented-sdk-member ----
  const surface = platformSurface();
  const api = (src) => found(src, R.undocumentedSdkMember);
  const filterHelper = api("async function build() { const filters = new sdk.FilterGroup(); await filters.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Equal, \"Type\", 1); return filters; }\n"
    + "async function run(r) { const filter = await build(); r.parameters = [{ type: \"filter\", value: filter.serializeItem(filter) }]; }");
  check("undocumented-sdk-member: an SDK object's method outside its documented list is noted, also when a helper builds the object",
    () => filterHelper.length === 1 && /`filter\.serializeItem` is not a documented `sdk\.FilterGroup` member/.test(filterHelper[0].text) && filterHelper[0].advisory === true,
    () => filterHelper);
  check("undocumented-sdk-member: an `sdk` member outside the list is noted once; documented members stay silent, and a request is no SDK member",
    () => api("function run() { sdk.InternalCache.get(); return sdk.InternalCache.size; }").length === 1
      && api("function run() { return sdk.InternalCache.get(); }").every((f) => f.advisory === true)
      && api("async function run(r) { const m = await sdk.Model.create(\"UsrOrder\"); await sdk.HandlerChainService.instance.process({ type: \"crt.7XRequest\", $context: r.$context }); return m; }").length === 0);
  check("undocumented-sdk-member: the package's documented exports and FilterGroup methods are on the list (no finding)",
    () => found("function run() { const f = new sdk.FilterGroup(); f.addSchemaColumnBetweenFilterWithParameters(sdk.ComparisonType.Between, \"Amount\", 1, 9);\n"
      + "return [sdk.AggregationType.Count, sdk.AggregationEvalType.All, sdk.FilterType.Compare, sdk.LogicalOperatorType.And, sdk.SysValuesService, sdk.ProcessEngineService]; }",
    R.undocumentedSdkMember).length === 0);
  check("platform surface: the shipped surface is the generated one, holding the registry's requests and the devkit guide's members",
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
  check("platform surface: the documented surface is one list holding the platform's own requests and SDK members",
    () => surface.requests.has("crt.HandleViewModelAttributeChangeRequest") && surface.requests.has("crt.SaveRecordRequest")
      && !surface.requests.has("crt.7XRequest") && surface.sdkMembers.has("FilterGroup") && !surface.classMethods.get("FilterGroup").has("serializeItem"));

  check("runtime rules: each has its Code quality row, the SDK-member one too",
    () => [R.fixedWaitBeforeRead, R.fieldChangeSavesRecord, R.undocumentedPlatformApi, R.undocumentedSdkMember].every((rule) => QUALITY_ROW_RULES.some((r) => r.rule === rule)));
}
