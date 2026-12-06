// SERVER CODE and the Classic-API page rules. A run can create C# source-code schemas beside its pages; `--verify`
// lints each one a build task named under `Schema created:` on the `Server code` rows of that task's page. The page
// lint holds Freedom code to the platform API: no raw DataService URL, no Classic `Terrasoft` global, and no
// comparison code that is a bare number behind a local constant or table. Each rule fires on the defect and stays
// silent on the form it asks for, and the rows reach the verify table through the real payload path.
// Imported and run by `run-mapper-quality.mjs`, which hands it its `check` and the verify fixtures it already built.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { lintPageQuality, lintModuleQuality, QUALITY_RULES, QUALITY_ROW_RULES } from "../../skills/classic-to-freedom-migration/engine/quality.mjs";
import { CSHARP_RULES, CSHARP_ROW_RULES, csharpTokens, declaredTypes, lintServerSchema, lintServerSchemas, hasPrefix }
  from "../../skills/classic-to-freedom-migration/engine/csharp.mjs";
import { createdSchemaNames } from "../../skills/classic-to-freedom-migration/engine/tasks.mjs";
import { assembleBuilt } from "../../skills/classic-to-freedom-migration/engine/assemble.mjs";
import { runRuntimePatternChecks } from "./run-mapper-runtime-patterns.mjs";

const R = QUALITY_RULES;
const C = CSHARP_RULES;
const handler = (body) => `[{ request: "usr.Load", handler: async (request, next) => {\n${body}\nreturn next?.handle(request);\n} }]`;
const pageRules = (body) => lintPageQuality({ handlers: handler(body) }).findings.map((f) => f.rule);
const moduleOf = (body) => `define("UsrOrderModule", ["@creatio-devkit/common"], function(sdk) {\n${body}\nreturn { run };\n});`;
const rulesIn = (findings, rule) => findings.filter((f) => f.rule === rule);

// A listener that compiles on .NET Framework only, an unprefixed generator next to it, and their correct forms.
const UNPREFIXED = `namespace Terrasoft.Configuration
{
\tusing System;
\tpublic class OrderNumberGenerator
\t{
\t\tprivate class Counter { }
\t\tpublic string Next() => "ORD-" + DateTime.Now.Ticks;
\t}
}`;
const PREFIXED = UNPREFIXED.replace("public class OrderNumberGenerator", "public class AbOrderNumberGenerator");
const FRAMEWORK_LISTENER = `namespace Terrasoft.Configuration
{
\tusing System.Web;
\tusing Terrasoft.Core.Entities;
\tusing Terrasoft.Core.Entities.Events;
\t// System.Web.HttpContext in a comment is not code.
\t[EntityEventListener(SchemaName = "AbOrderLine")]
\tpublic class AbOrderLineLockListener : BaseEntityEventListener
\t{
\t\tprivate static readonly Guid Approved = new Guid("6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b");
\t\tpublic override void OnSaving(object sender, EntityBeforeEventArgs e)
\t\t{
\t\t\tvar request = HttpContext.Current?.Request;
\t\t\tvar text = "using System.Web; is only text here";
\t\t}
\t}
}`;
const PORTABLE_LISTENER = FRAMEWORK_LISTENER.replace("using System.Web;", "using Terrasoft.Web.Http.Abstractions;")
  .replace("HttpContext.Current?.Request", "HttpContextAccessor.GetInstance()?.Request");
const OTHER_LISTENER = `namespace Terrasoft.Configuration
{
\t[EntityEventListener(SchemaName = "AbOrderLine")]
\tpublic class AbOrderLineListener : BaseEntityEventListener { }
}`;
// String literals under each prefix: `$@` verbatim with a doubled quote, `@$` verbatim with a backslash, `$` alone
// with an escaped quote, and a verbatim string across two lines.
const PREFIXED_STRINGS = String.raw`var a = $@"x""{b}"; var c = @$"p\q"; var d = $"e\"f"; var g = @"multi` + "\n" + `line";`;
const CONSTANTS = `namespace Terrasoft.Configuration
{
\tpublic static class AbOrderConsts
\t{
\t\tpublic static readonly Guid Approved = new Guid("6F1C2A3B-4D5E-4F60-8A7B-9C0D1E2F3A4B");
\t}
}`;

export function runServerCodeChecks({ check, renderVerify, result, opts: pageOpts, built }) {
  const opts = { ...pageOpts, projectConventions: { ...pageOpts.projectConventions, requestPrefix: "ab" } };
  // ---- page rules ----
  check("quality: numeric-comparison-type fires on a comparison code read from a local table, also frozen or by a string key",
    () => pageRules("const WIRE = { Equal: 3, Exists: 15 }; const f = { comparisonType: WIRE.Equal };").includes(R.numericComparisonType)
      && pageRules("const WIRE = Object.freeze({ Equal: 3 }); const f = { comparisonType: WIRE[\"Equal\"] };").includes(R.numericComparisonType));
  check("quality: numeric-comparison-type fires on a comparison code held in a local constant",
    () => pageRules("const EQUAL = 3; const f = { comparisonType: EQUAL };").includes(R.numericComparisonType));
  check("quality: numeric-comparison-type stays silent on `sdk.ComparisonType` and on a table that holds no number under the key read",
    () => !pageRules("const f = { comparisonType: sdk.ComparisonType.Equal };").includes(R.numericComparisonType)
      && !pageRules("const T = { Equal: sdk.ComparisonType.Equal }; const f = { comparisonType: T.Equal };").includes(R.numericComparisonType)
      && !pageRules("const T = { Other: 3 }; const f = { comparisonType: T.Equal };").includes(R.numericComparisonType));
  check("quality: numeric-comparison-type stays silent on a name bound twice, bound with `let`, or reassigned — scope is not tracked, so only a single `const` counts",
    () => !pageRules("function a() { const CODE = 3; return CODE; }\nfunction b() { const CODE = sdk.ComparisonType.Equal; return { comparisonType: CODE }; }\nb();").includes(R.numericComparisonType)
      && !pageRules("let CODE = 3; CODE = sdk.ComparisonType.Equal; const f = { comparisonType: CODE };").includes(R.numericComparisonType)
      && !pageRules("const T = { Equal: 3 }; function g() { const T = sdk.ComparisonType; return { comparisonType: T.Equal }; }").includes(R.numericComparisonType));
  check("quality: numeric-comparison-type stays silent when a parameter, a catch, a function name or a destructured name shadows the constant, or the table's member is written",
    () => ["const EQUAL = 3; function f(EQUAL) { return { comparisonType: EQUAL }; }",
      "const EQUAL = 3; try { x(); } catch (EQUAL) { y({ comparisonType: EQUAL }); }",
      "const EQUAL = 3; function g() { const { EQUAL } = sdk.ComparisonType; return { comparisonType: EQUAL }; }",
      "const WIRE = { Equal: 3 }; WIRE.Equal = sdk.ComparisonType.Equal; const f = { comparisonType: WIRE.Equal };"]
      .every((src) => !pageRules(src).includes(R.numericComparisonType))
      && pageRules("const WIRE = { Equal: 3 }; const f = { comparisonType: WIRE[\"Equal\"] };").includes(R.numericComparisonType));
  const tableModule = lintModuleQuality("UsrOrderModule", moduleOf("const WIRE = { Equal: 3, LessOrEqual: 6 };\n"
    + "function run(id) { return { comparisonType: WIRE.Equal, value: id }; }"));
  check("quality: the table-held comparison code is found in a client module, named by its table and value",
    () => rulesIn(tableModule.findings, R.numericComparisonType).length === 1
      && /`comparisonType: WIRE\.Equal` is the bare number `3`/.test(rulesIn(tableModule.findings, R.numericComparisonType)[0].text),
    () => tableModule.findings);

  const rawPost = lintModuleQuality("UsrOrderModule", moduleOf("const PATH = \"/DataService/json/SyncReply/SelectQuery\";\n"
    + "async function run(query) {\nconst base = globalThis.Terrasoft?.workspaceBaseUrl;\n"
    + "return new sdk.HttpClientService().post(base + PATH, query);\n}"));
  const classic = rulesIn(rawPost.findings, R.classicApiInFreedomCode);
  check("quality: classic-api-in-freedom-code fires on a raw DataService URL and on the Classic global it is posted through, each at its line",
    () => classic.length === 2 && classic.map((f) => f.line).join() === "2,4" && /DataService/.test(classic[0].text) && /globalThis\.Terrasoft/.test(classic[1].text),
    () => rawPost.findings);
  check("quality: classic-api-in-freedom-code fires on a bare `Terrasoft.*` member and on a DataService path in a template literal",
    () => pageRules("const user = Terrasoft.SysValue.CURRENT_USER;").includes(R.classicApiInFreedomCode)
      && pageRules("const url = `${base}/0/DataService/json/SyncReply/InsertQuery`;").includes(R.classicApiInFreedomCode));
  const sdkForm = lintModuleQuality("UsrOrderModule", moduleOf("async function run(id) {\n"
    + "const model = await sdk.Model.create(\"UsrOrder\");\n"
    + "return model.load({ parameters: [{ type: sdk.ModelParameterType.Filter, value: { comparisonType: sdk.ComparisonType.Equal, value: id } }] });\n}"));
  check("quality: the SDK form of the same query raises neither page rule",
    () => !sdkForm.findings.some((f) => f.rule === R.classicApiInFreedomCode || f.rule === R.numericComparisonType)
      && !pageRules("const service = \"/rest/UsrOrderService/Recalculate\"; const name = \"DataServiceHelper\";").includes(R.classicApiInFreedomCode),
    () => sdkForm.findings);
  check("quality: classic-api-in-freedom-code has its Code quality row",
    () => QUALITY_ROW_RULES.some((r) => r.rule === R.classicApiInFreedomCode));

  // ---- C# tokens ----
  const tok = csharpTokens("var a = @\"x\"\"y\"; // \"z\"\n/* \"w\" */ var b = $\"{a}\"; char q = '\"'; var c = \"\"\"raw\"\"\";");
  check("csharp tokens: verbatim, interpolated and raw strings are read, comments and char literals are not strings",
    () => JSON.stringify(tok.strings.map((s) => s.value)) === JSON.stringify(["x\"y", "{a}", "raw"]) && tok.strings[1].line === 2,
    () => tok.strings);
  check("csharp tokens: a nested or private type is not a namespace-level declaration; a file-scoped namespace adds no level",
    () => JSON.stringify(declaredTypes(csharpTokens(UNPREFIXED)).map((t) => t.name)) === JSON.stringify(["OrderNumberGenerator"])
      && declaredTypes(csharpTokens("namespace Terrasoft.Configuration;\npublic enum Stage { A }\npublic class Holder { public class Inner { } }"))
        .map((t) => t.name).join() === "Stage,Holder");
  check("csharp prefix: the prefix matches case-insensitively and needs a word boundary after it",
    () => hasPrefix("AbOrder", "ab") && hasPrefix("ABOrder", "Ab") && !hasPrefix("Abort", "ab") && !hasPrefix("Ab", "ab") && !hasPrefix("Order", ""));

  // ---- C# rules ----
  const unprefixed = lintServerSchema("OrderNumberGenerator", UNPREFIXED, { prefix: "ab" });
  check("csharp-schema-prefix: an unprefixed schema and its class are each a finding; the nested private class is not",
    () => rulesIn(unprefixed.findings, C.schemaPrefix).map((f) => f.text).join(" | ")
      === "schema `OrderNumberGenerator` has no `ab` prefix | class `OrderNumberGenerator` has no `ab` prefix",
    () => unprefixed.findings);
  check("csharp-schema-prefix: the prefixed schema is clean",
    () => lintServerSchema("AbOrderNumberGenerator", PREFIXED, { prefix: "ab" }).findings.length === 0);
  const framework = lintServerSchema("AbOrderLineLockListener", FRAMEWORK_LISTENER, { prefix: "ab" });
  check("csharp-netframework-api: `using System.Web` and `HttpContext.Current` are found at their lines; a comment or a string naming them is not",
    () => rulesIn(framework.findings, C.netFrameworkApi).map((f) => f.line).join() === "3,13", () => framework.findings);
  const valuesOf = (src) => csharpTokens(src).strings.map((s) => s.value);
  check("csharp tokens: a `$@` or `@$` prefix makes the string verbatim (`\"\"` is a quote, a backslash is text); `$` alone keeps escapes",
    () => JSON.stringify(valuesOf(PREFIXED_STRINGS)) === JSON.stringify(['x"{b}', String.raw`p\q`, String.raw`e\"f`, "multi\nline"]),
    () => valuesOf(PREFIXED_STRINGS));
  check("csharp tokens: a prefix with no quote after it is code, and an unterminated regular string ends at its line",
    () => valuesOf("var x = $y; var @class = 1;\nvar s = \"open\nusing System.Web;").join() === "open"
      && rulesIn(lintServerSchema("AbOpen", "var s = \"open\nusing System.Web;", {}).findings, C.netFrameworkApi).length === 1);
  const typesOf = (src) => declaredTypes(csharpTokens(src)).map((t) => `${t.kind} ${t.name}`).join();
  check("csharp tokens: `record struct` and `record class` declare the name after them",
    () => typesOf("public record struct AbPoint(int X);\npublic record class AbLine;\npublic record AbShape;")
      === "record struct AbPoint,record class AbLine,record AbShape");
  const prefixRules = (src) => rulesIn(lintServerSchema("AbTypes", src, { prefix: "ab" }).findings, C.schemaPrefix).map((f) => f.text);
  check("csharp-schema-prefix: an interface carries the prefix after its `I` or first; one without it is a finding",
    () => prefixRules("public interface IAbOrderService { }\npublic interface AbIStore { }\npublic record struct AbPoint(int X);").length === 0
      && prefixRules("public interface IOrderService { }\npublic record struct Point(int X);").join(" | ")
        === "interface `IOrderService` has no `ab` prefix | record struct `Point` has no `ab` prefix");
  check("csharp-schema-prefix: `class` / `struct` in a generic constraint, on the declaration line or the next, is no type declaration",
    () => prefixRules("namespace Terrasoft.Configuration\n{\n\tpublic class AbRepo<T, U> where T : class where U : struct\n\t{\n\t}\n"
      + "\tpublic class AbStore<T>\n\t\twhere T : class, new()\n\t{\n\t}\n}").length === 0);
  check("csharp-schema-prefix: a type inside nested block namespaces is a namespace-level type; a class nested in a type there is not",
    () => prefixRules("namespace Terrasoft\n{\n\tnamespace Configuration\n\t{\n\t\tpublic class OrderHelper\n\t\t{\n\t\t\tpublic class Inner { }\n\t\t}\n\t}\n}").join(" | ")
      === "class `OrderHelper` has no `ab` prefix");
  check("csharp-schema-prefix: a second block namespace after the first closes counts one level, not two",
    () => prefixRules("namespace A { public class AbOne { } }\nnamespace B { public class AbTwo { public class Nested { } } }").length === 0);
  const mvc = lintServerSchema("AbMvc", "using System.Web.Mvc;\nnamespace Terrasoft.Configuration { }", { prefix: "ab" });
  check("csharp-netframework-api: one line matching two System.Web forms is one finding",
    () => rulesIn(mvc.findings, C.netFrameworkApi).length === 1, () => mvc.findings);
  const spread = lintServerSchemas({
    AbSpread: "[EntityEventListener(\n\tSchemaName = \"AbOrderLine\")]\npublic class AbSpread { }",
    AbNamed: "[EntityEventListener(IsAsync = false, SchemaName = \"AbOrderLine\")]\npublic class AbNamed { }",
  }, ["AbSpread"], { prefix: "ab" });
  const spreadDup = rulesIn(spread.byName.get("AbSpread"), C.duplicateListener);
  check("csharp-duplicate-listener: an attribute spanning lines or naming other arguments still names its object",
    () => spreadDup.length === 1 && !spreadDup[0].advisory && spreadDup[0].others.join() === "AbNamed", () => spreadDup);
  const afterQuote = lintServerSchema("AbQuote", "namespace Terrasoft.Configuration\n{\n\tusing System;\n\tpublic class AbQuote { string q = @\"\"\"\"; }\n\tusing System.Web;\n}", { prefix: "ab" });
  check("csharp tokens: a verbatim string holding one quote (`@\"\"\"\"`) is no raw-string opener, so the code after it is still linted",
    () => rulesIn(afterQuote.findings, C.netFrameworkApi).map((f) => f.line).join() === "5", () => afterQuote.findings);
  check("csharp-netframework-api: `Terrasoft.Web.Http.Abstractions` is the portable form and is clean",
    () => rulesIn(lintServerSchema("AbOrderLineLockListener", PORTABLE_LISTENER, { prefix: "ab" }).findings, C.netFrameworkApi).length === 0);
  const guids = lintServerSchemas({ AbOrderLineLockListener: PORTABLE_LISTENER, AbOrderConsts: CONSTANTS }, ["AbOrderLineLockListener"], { prefix: "ab" });
  const guidFinding = rulesIn(guids.byName.get("AbOrderLineLockListener"), C.guidLiteral);
  check("csharp-guid-literal: a record id a C# constants class holds blocks, whatever its case",
    () => guidFinding.length === 1 && !guidFinding[0].advisory, () => guidFinding);
  const freeGuid = rulesIn(lintServerSchema("AbOrderLineLockListener", PORTABLE_LISTENER, { prefix: "ab" }).findings, C.guidLiteral);
  const moduleGuid = rulesIn(lintServerSchema("AbOrderLineLockListener", PORTABLE_LISTENER,
    { prefix: "ab", constantsGuids: new Set(["6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b"]) }).findings, C.guidLiteral);
  check("csharp-guid-literal: an id no constants class holds is noted, one a client constants module holds blocks",
    () => freeGuid.length === 1 && freeGuid[0].advisory && moduleGuid.length === 1 && !moduleGuid[0].advisory);
  const pair = lintServerSchemas({ AbOrderLineLockListener: PORTABLE_LISTENER, AbOrderLineListener: OTHER_LISTENER }, ["AbOrderLineLockListener"], { prefix: "ab" });
  const dup = rulesIn(pair.byName.get("AbOrderLineLockListener"), C.duplicateListener);
  check("csharp-duplicate-listener: a created listener on an object another read-back schema listens on blocks for a decision, naming the other",
    () => dup.length === 1 && !dup[0].advisory && dup[0].object === "AbOrderLine" && /`AbOrderLineListener`/.test(dup[0].text), () => dup);
  const alone = rulesIn(lintServerSchemas({ AbOrderLineLockListener: PORTABLE_LISTENER }, ["AbOrderLineLockListener"], {}).byName.get("AbOrderLineLockListener"), C.duplicateListener);
  check("csharp-duplicate-listener: with no other listener read back the listener is noted, not blocking",
    () => alone.length === 1 && alone[0].advisory);
  check("csharp: a created schema with no source filed is unread",
    () => lintServerSchemas({}, ["AbMissing"], {}).unread.join() === "AbMissing");

  // ---- task markers ----
  const set = { tasks: [
    { pageKey: "main", notes: "## Notes\n- Schema created: `OrderNumberGenerator`\n- Schema compared: `AbOrderLineListener`\n- Module created: `UsrOrderModule`" },
    { pageKey: "list", notes: "Schema created: AbOrderLineLockListener\nSchema created: `OrderNumberGenerator`\nSchema created: none (reused the existing one)" },
    { pageKey: "list", unread: true, notes: "Schema created: AbIgnored" },
  ] };
  const marked = createdSchemaNames(set);
  check("tasks: `Schema created:` names each schema once with the page of the first task that created it; a compared schema, prose and an unread task name nothing",
    () => JSON.stringify(marked) === JSON.stringify([{ name: "AbOrderLineLockListener", pageKey: "list" }, { name: "OrderNumberGenerator", pageKey: "main" }]),
    () => marked);

  const placeholders = createdSchemaNames({ tasks: ["none", "No", "nothing", "`none`", "n/a", "AbReal, none"].map((v) => ({ pageKey: "main", notes: `Schema created: ${v}` })) });
  check("tasks: a placeholder word in `Schema created:` (`none`, `No`, `nothing`, as a code span too) names no schema; a real name beside it still counts",
    () => JSON.stringify(placeholders) === JSON.stringify([{ name: "AbReal", pageKey: "main" }]), () => placeholders);

  // ---- the read-back and the verify table ----
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "server-code-"));
  try {
    fs.mkdirSync(path.join(dir, "reads", "schemas"), { recursive: true });
    fs.writeFileSync(path.join(dir, "reads", "schemas", "OrderNumberGenerator.cs"), UNPREFIXED);
    fs.writeFileSync(path.join(dir, "reads", "schemas", "notes.txt"), "not a schema");
    fs.writeFileSync(path.join(dir, "reads", "index.json"), JSON.stringify({ version: 1, reads: [] }));
    const assembled = assembleBuilt(dir);
    check("assemble: `reads/schemas/<Schema>.cs` becomes `built.serverSchemas`; a file that is not a `.cs` is not read",
      () => Object.keys(assembled.built?.serverSchemas || {}).join() === "OrderNumberGenerator", () => assembled.built?.serverSchemas);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }

  const rowLine = (md, rule) => (md.split("\n").find((l) => l.includes(`[server-code] ${rule} —`)) || "").replaceAll("ˋ", "`");
  const withSchemas = (schemas) => ({ ...built(handler("const x = 1;")), serverSchemas: schemas });
  const created = [{ name: "OrderNumberGenerator", pageKey: "main" }, { name: "AbOrderLineLockListener", pageKey: "main" }];
  const none = renderVerify(result, opts, withSchemas({ OrderNumberGenerator: UNPREFIXED }));
  check("verify: a run whose tasks created no schema shows no Server code rows",
    () => !none.markdown.includes("[server-code]"));
  const bad = renderVerify(result, { ...opts, createdSchemas: created }, withSchemas({ OrderNumberGenerator: UNPREFIXED, AbOrderLineLockListener: FRAMEWORK_LISTENER, AbOrderLineListener: OTHER_LISTENER }));
  check("verify: the Server code rows block on a created schema's prefix, .NET Framework API and duplicated listener — three more unverified rows than the same run without them",
    () => [C.schemaPrefix, C.netFrameworkApi, C.duplicateListener].every((r) => /⚠ verify/.test(rowLine(bad.markdown, r)))
      && /ℹ noted/.test(rowLine(bad.markdown, C.guidLiteral)) && bad.unverified === none.unverified + 3 && !bad.complete,
    () => ({ rows: CSHARP_ROW_RULES.map((r) => rowLine(bad.markdown, r.rule)), bad: bad.unverified, none: none.unverified }));
  const good = renderVerify(result, { ...opts, createdSchemas: [{ name: "AbOrderNumberGenerator", pageKey: "main" }] }, withSchemas({ AbOrderNumberGenerator: PREFIXED }));
  check("verify: a clean created schema closes the prefix, framework and listener rows ✅ and adds nothing to verify",
    () => [C.schemaPrefix, C.netFrameworkApi, C.guidLiteral, C.duplicateListener].every((r) => /✅ Done/.test(rowLine(good.markdown, r)))
      && good.unverified === none.unverified && good.complete === none.complete,
    () => CSHARP_ROW_RULES.map((r) => rowLine(good.markdown, r.rule)));
  const unread = renderVerify(result, { ...opts, createdSchemas: [{ name: "AbOrderNumberGenerator", pageKey: "main" }] }, withSchemas(undefined));
  check("verify: a created schema the read-back did not file holds the rows ⚠, naming where its source goes",
    () => /⚠ verify/.test(rowLine(unread.markdown, C.netFrameworkApi)) && rowLine(unread.markdown, C.netFrameworkApi).includes("reads/schemas/")
      && unread.unverified > none.unverified, () => rowLine(unread.markdown, C.netFrameworkApi));
  const noPrefix = renderVerify(result, { ...opts, projectConventions: null, createdSchemas: [{ name: "OrderNumberGenerator", pageKey: "main" }] },
    withSchemas({ OrderNumberGenerator: UNPREFIXED }));
  const kindOf = (res, rule) => res.rows.find((r) => r.deliverable.includes(`[server-code] ${rule} —`))?.kind;
  check("verify: without a recorded project prefix the prefix row is a check by hand (kind `confirm`), never a note that passes",
    () => /☐ confirm/.test(rowLine(noPrefix.markdown, C.schemaPrefix)) && kindOf(noPrefix, C.schemaPrefix) === "confirm",
    () => ({ line: rowLine(noPrefix.markdown, C.schemaPrefix), kind: kindOf(noPrefix, C.schemaPrefix) }));
  check("verify: a noted Server code finding (an id no constants class holds) stays a note (kind `info`)",
    () => kindOf(bad, C.guidLiteral) === "info", () => kindOf(bad, C.guidLiteral));
  const heldGuid = (opts.constantsGuids || [])[0];
  const heldBy = renderVerify(result, { ...opts, createdSchemas: [{ name: "AbHeld", pageKey: "main" }] },
    withSchemas({ AbHeld: `namespace Terrasoft.Configuration { public class AbHeld { Guid Id = new Guid("${String(heldGuid).toUpperCase()}"); } }` }));
  check("verify: a record id the project's client constants module holds blocks the Server code guid row (the run's own constants index)",
    () => !!heldGuid && /⚠ verify/.test(rowLine(heldBy.markdown, C.guidLiteral)), () => ({ heldGuid, line: rowLine(heldBy.markdown, C.guidLiteral) }));
  const offPlan = renderVerify(result, { ...opts, createdSchemas: [{ name: "AbOrderNumberGenerator", pageKey: "no-such-page" }] }, withSchemas({ AbOrderNumberGenerator: PREFIXED }));
  check("verify: a schema whose task named a page the plan does not have is linted on the plan's main page",
    () => offPlan.rows.some((r) => r.vkType === "servercode" && r.pageKey === "main") && !offPlan.rows.some((r) => r.pageKey === "no-such-page"),
    () => offPlan.rows.filter((r) => r.vkType === "servercode").map((r) => r.pageKey));

  runRuntimePatternChecks(check);

  const src = fs.readFileSync(new URL("../../skills/classic-to-freedom-migration/engine/csharp.mjs", import.meta.url), "utf8");
  check("csharp: csharp.mjs imports only engine siblings (no package)",
    () => { const from = [...src.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map((m) => m[1]);
      return from.length >= 1 && from.every((m) => m.startsWith("./")) && !/\bimport\s*\(/.test(src) && !/\brequire\s*\(/.test(src); });
}
