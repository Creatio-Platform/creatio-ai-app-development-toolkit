// SERVER CODE. A run can create C# source-code schemas beside its pages; `--verify` lints each one a build task named
// under `Schema created:` on the `Server code` rows of that task's page. clio's C# schema lint reports the prefix, the
// .NET Framework API and the in-process counter (its reports recorded in `fixtures/clio-lint/csharp/`); the record id
// and the duplicated listener compare a schema with the run's other schemas and are the toolkit's. Each rule fires on
// the defect and stays silent on the form it asks for, and the rows reach the verify table through the real payload
// path. The page rules that hold Freedom code to the platform API (no Classic API, no bare comparison code) are clio's
// page lint's.
// Imported and run by `run-mapper-quality.mjs`, which hands it its `check` and the verify fixtures it already built.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { QUALITY_RULES, QUALITY_ROW_RULES } from "../../skills/classic-to-freedom-migration/engine/quality.mjs";
import { CSHARP_RULES, CSHARP_ROW_RULES, csharpTokens, isClioSchemaRule, lintServerSchema, lintServerSchemas }
  from "../../skills/classic-to-freedom-migration/engine/csharp.mjs";
import { CLIO_SCHEMA_RULES, UNKNOWN_CLIO_RULE, readRunOutput, setClioSchemaLintRunner } from "../../skills/classic-to-freedom-migration/engine/clio-lint.mjs";
import { createdSchemaNames } from "../../skills/classic-to-freedom-migration/engine/tasks.mjs";
import { assembleBuilt } from "../../skills/classic-to-freedom-migration/engine/assemble.mjs";
import { runRuntimePatternChecks } from "./run-mapper-runtime-patterns.mjs";
import { useRecordedSchemaLint } from "./clio-schema-recordings.mjs";

const R = QUALITY_RULES;
const C = CSHARP_RULES;
const handler = (body) => `[{ request: "usr.Load", handler: async (request, next) => {\n${body}\nreturn next?.handle(request);\n} }]`;
const rulesIn = (findings, rule) => findings.filter((f) => f.rule === rule);
const CORPUS = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "clio-lint", "csharp", "corpus");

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
const USR_GENERATOR = UNPREFIXED.replace("public class OrderNumberGenerator", "public class UsrMbContractNumberGenerator");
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
  const restoreRunner = useRecordedSchemaLint();
  // The schemas carry the stand's schema name prefix `ab`; the request namespace is another one, so a row that read
  // the request prefix would flag every schema here.
  const opts = { ...pageOpts, projectConventions: { ...pageOpts.projectConventions, requestPrefix: "usr", schemaNamePrefix: "ab" } };
  check("quality: classic-api-in-freedom-code has its Code quality row",
    () => QUALITY_ROW_RULES.some((r) => r.rule === R.classicApiInFreedomCode));

  // ---- C# tokens (the record id and the listener read them) ----
  const tok = csharpTokens("var a = @\"x\"\"y\"; // \"z\"\n/* \"w\" */ var b = $\"{a}\"; char q = '\"'; var c = \"\"\"raw\"\"\";");
  check("csharp tokens: verbatim, interpolated and raw strings are read, comments and char literals are not strings",
    () => JSON.stringify(tok.strings.map((s) => s.value)) === JSON.stringify(["x\"y", "{a}", "raw"]) && tok.strings[1].line === 2,
    () => tok.strings);
  const valuesOf = (src) => csharpTokens(src).strings.map((s) => s.value);
  check("csharp tokens: a `$@` or `@$` prefix makes the string verbatim (`\"\"` is a quote, a backslash is text); `$` alone keeps escapes",
    () => JSON.stringify(valuesOf(PREFIXED_STRINGS)) === JSON.stringify(['x"{b}', String.raw`p\q`, String.raw`e\"f`, "multi\nline"]),
    () => valuesOf(PREFIXED_STRINGS));
  check("csharp tokens: a prefix with no quote after it is code, and an unterminated regular string ends at its line",
    () => valuesOf("var x = $y; var @class = 1;\nvar s = \"open\nvar t = \"next\";").join() === "open,next");
  const afterQuote = lintServerSchema("AbQuote", "public class AbQuote { string q = @\"\"\"\"; }\n[EntityEventListener(SchemaName = \"AbOrder\")]\npublic class AbQuoteListener { }");
  check("csharp tokens: a verbatim string holding one quote (`@\"\"\"\"`) is no raw-string opener, so the code after it is still read",
    () => afterQuote.listens.map((l) => `${l.object}@${l.line}`).join() === "AbOrder@2", () => afterQuote.listens);

  // ---- clio's C# rules ----
  check("clio C# lint: every rule clio owns has a recorded report of its conformance fixture, each finding its own rule, and a Server code row",
    () => Object.values(CLIO_SCHEMA_RULES).every((rule) => fs.existsSync(path.join(CORPUS, `${rule}.json`))
      && JSON.parse(fs.readFileSync(path.join(CORPUS, `${rule}.json`), "utf8")).findings.some((f) => f.rule === rule)
      && CSHARP_ROW_RULES.some((r) => r.rule === rule) && isClioSchemaRule(rule)),
    () => Object.values(CLIO_SCHEMA_RULES).filter((rule) => !fs.existsSync(path.join(CORPUS, `${rule}.json`))));
  check("clio C# lint: the record id and the listener rules are the toolkit's, not clio's",
    () => !isClioSchemaRule(C.guidLiteral) && !isClioSchemaRule(C.duplicateListener));
  const viaClio = (name, src, prefix = "ab") => lintServerSchemas({ [name]: src }, [name], { prefix }).byName.get(name);
  const unprefixed = viaClio("OrderNumberGenerator", UNPREFIXED);
  check("csharp-schema-prefix: clio's finding on an unprefixed schema and its class blocks, each one; the nested private class is none",
    () => JSON.stringify(rulesIn(unprefixed, C.schemaPrefix).map((f) => [f.kind, f.name, f.line, f.advisory, f.section]))
      === JSON.stringify([["schema", "OrderNumberGenerator", 0, false, "schema OrderNumberGenerator"], ["class", "OrderNumberGenerator", 4, false, "schema OrderNumberGenerator"]]),
    () => unprefixed);
  check("csharp-schema-prefix: the prefixed schema is clean",
    () => viaClio("AbOrderNumberGenerator", PREFIXED).length === 0);
  const framework = viaClio("AbOrderLineLockListener", FRAMEWORK_LISTENER);
  check("csharp-netframework-api: clio's findings at `using System.Web` and `HttpContext.Current` block; a comment or a string naming them is none",
    () => rulesIn(framework, C.netFrameworkApi).map((f) => f.line).join() === "3,13" && rulesIn(framework, C.netFrameworkApi).every((f) => !f.advisory),
    () => framework);
  check("csharp-netframework-api: `Terrasoft.Web.Http.Abstractions` is the portable form and is clean",
    () => rulesIn(viaClio("AbOrderLineLockListener", PORTABLE_LISTENER), C.netFrameworkApi).length === 0);
  const twoSchemas = lintServerSchemas({ OrderNumberGenerator: UNPREFIXED, AbOrderLineLockListener: FRAMEWORK_LISTENER },
    ["OrderNumberGenerator", "AbOrderLineLockListener"], { prefix: "ab" });
  check("clio C# lint: one clio run over several schemas files each finding under its own schema",
    () => rulesIn(twoSchemas.byName.get("OrderNumberGenerator"), C.netFrameworkApi).length === 0
      && rulesIn(twoSchemas.byName.get("AbOrderLineLockListener"), C.netFrameworkApi).length === 2
      && rulesIn(twoSchemas.byName.get("AbOrderLineLockListener"), C.schemaPrefix).length === 0, () => [...twoSchemas.byName]);

  // ---- a clio that cannot lint C# ----
  const answer = (stderr, status = 1) => readRunOutput({ status, stdout: "", stderr });
  check("clio C# lint: a clio whose `lint-page` has no `--schema` is told apart by its answer, and one with no `lint-page` too",
    () => answer("ERROR(S):\n  Option 'schema' is unknown.\n  Option 'prefix' is unknown.").status === "no-schema-lint"
      && answer("ERROR(S):\n  Verb 'lint-page' is not recognized.").status === "no-lint-page");
  const withAnswer = (res, fn) => {
    const previous = setClioSchemaLintRunner(() => res);
    try { return fn(); } finally { setClioSchemaLintRunner(previous); }
  };
  const old = withAnswer(answer("ERROR(S):\n  Option 'schema' is unknown."), () => lintServerSchemas({ AbOrderLineLockListener: FRAMEWORK_LISTENER, AbOrderLineListener: OTHER_LISTENER },
    ["AbOrderLineLockListener"], { prefix: "ab" }));
  check("clio C# lint: an older clio leaves a gap naming the update command, and the toolkit's own rules still run",
    () => old.clioGap?.kind === "update" && /lint-page --schema/.test(old.clioGap.text) && /dotnet tool update clio -g/.test(old.clioGap.text)
      && /newer than 8\.1\.0\.167/.test(old.clioGap.text)
      && rulesIn(old.byName.get("AbOrderLineLockListener"), C.duplicateListener).length === 1
      && rulesIn(old.byName.get("AbOrderLineLockListener"), C.netFrameworkApi).length === 0, () => old);
  const crashed = withAnswer({ status: "failed", detail: "clio exited with 3: boom" }, () => lintServerSchemas({ AbOne: PREFIXED }, ["AbOne"], {}));
  check("clio C# lint: a clio that fails says so, never an update",
    () => crashed.clioGap?.kind === "failed" && /boom/.test(crashed.clioGap.text));
  const newRule = withAnswer({ status: "ok", report: { skipped: [], findings: [
    { file: "AbOne.cs", rule: "csharp-a-rule-clio-added", severity: "warning", section: "schema", line: 3, column: 1, message: "Something new.", data: null }] } },
  () => lintServerSchemas({ AbOne: PREFIXED }, ["AbOne"], { prefix: "ab" }));
  const unknown = rulesIn(newRule.byName.get("AbOne"), C.unknownClioRule);
  check("clio C# lint: a rule id the toolkit does not know is a noted finding on its own row, naming the rule — never dropped",
    () => unknown.length === 1 && unknown[0].advisory === true && unknown[0].clioRule === "csharp-a-rule-clio-added"
      && unknown[0].text.startsWith("`csharp-a-rule-clio-added`: ") && isClioSchemaRule(UNKNOWN_CLIO_RULE)
      && CSHARP_ROW_RULES.some((r) => r.rule === UNKNOWN_CLIO_RULE), () => newRule.byName.get("AbOne"));
  check("clio C# lint: no schema filed starts no clio",
    () => withAnswer({ status: "failed", detail: "started" }, () => lintServerSchemas({}, ["AbMissing"], {})).clioGap === null);

  // ---- the toolkit's C# rules ----
  const spread = lintServerSchemas({
    AbSpread: "[EntityEventListener(\n\tSchemaName = \"AbOrderLine\")]\npublic class AbSpread { }",
    AbNamed: "[EntityEventListener(IsAsync = false, SchemaName = \"AbOrderLine\")]\npublic class AbNamed { }",
  }, ["AbSpread"], { prefix: "ab" });
  const spreadDup = rulesIn(spread.byName.get("AbSpread"), C.duplicateListener);
  check("csharp-duplicate-listener: an attribute spanning lines or naming other arguments still names its object",
    () => spreadDup.length === 1 && !spreadDup[0].advisory && spreadDup[0].others.join() === "AbNamed", () => spreadDup);
  const guids = lintServerSchemas({ AbOrderLineLockListener: PORTABLE_LISTENER, AbOrderConsts: CONSTANTS }, ["AbOrderLineLockListener"], { prefix: "ab" });
  const guidFinding = rulesIn(guids.byName.get("AbOrderLineLockListener"), C.guidLiteral);
  check("csharp-guid-literal: a record id a C# constants class holds blocks, whatever its case",
    () => guidFinding.length === 1 && !guidFinding[0].advisory, () => guidFinding);
  const freeGuid = rulesIn(lintServerSchema("AbOrderLineLockListener", PORTABLE_LISTENER).findings, C.guidLiteral);
  const moduleGuid = rulesIn(lintServerSchema("AbOrderLineLockListener", PORTABLE_LISTENER,
    { constantsGuids: new Set(["6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b"]) }).findings, C.guidLiteral);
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
  // A team whose requests live in `mb.` on a stand whose `SchemaNamePrefix` is `Usr`: the schemas the run creates are
  // named after the stand, so the prefix row checks them against `Usr`, never against `mb`.
  const standConventions = (extra) => ({ ...opts.projectConventions, requestPrefix: "mb", schemaNamePrefix: undefined, ...extra });
  const standCreated = [{ name: "UsrMbContractNumberGenerator", pageKey: "main" }];
  const usrSchemas = withSchemas({ UsrMbContractNumberGenerator: USR_GENERATOR });
  const standPrefix = renderVerify(result, { ...opts, projectConventions: standConventions({ schemaNamePrefix: "Usr" }), createdSchemas: standCreated }, usrSchemas);
  check("verify: the prefix row checks a created schema against the stand's recorded `SchemaNamePrefix`, not the request prefix — a `Usr` schema with request prefix `mb` passes",
    () => /✅ Done/.test(rowLine(standPrefix.markdown, C.schemaPrefix))
      && !standPrefix.rows.some((r) => r.vkType === "servercode" && r.outcome === "unverified"),
    () => ({ line: rowLine(standPrefix.markdown, C.schemaPrefix), open: standPrefix.rows.filter((r) => r.vkType === "servercode" && r.outcome === "unverified") }));
  const requestOnly = renderVerify(result, { ...opts, projectConventions: standConventions({}), createdSchemas: standCreated }, usrSchemas);
  check("verify: with a request prefix but no recorded stand `SchemaNamePrefix`, the prefix row is a check by hand, never a finding against the request prefix",
    () => /☐ confirm/.test(rowLine(requestOnly.markdown, C.schemaPrefix)) && kindOf(requestOnly, C.schemaPrefix) === "confirm"
      && !rowLine(requestOnly.markdown, C.schemaPrefix).includes("`mb`"),
    () => ({ line: rowLine(requestOnly.markdown, C.schemaPrefix), kind: kindOf(requestOnly, C.schemaPrefix) }));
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

  const before = setClioSchemaLintRunner(() => ({ status: "ok", report: { skipped: [], findings: [
    { file: "AbOrderNumberGenerator.cs", rule: "csharp-a-rule-clio-added", severity: "warning", section: "schema", line: 4, column: 1, message: "Something new.", data: null }] } }));
  const newRuleRows = renderVerify(result, { ...opts, createdSchemas: [{ name: "AbOrderNumberGenerator", pageKey: "main" }] }, withSchemas({ AbOrderNumberGenerator: PREFIXED }));
  setClioSchemaLintRunner(() => readRunOutput({ status: 1, stdout: "", stderr: "ERROR(S):\n  Option 'schema' is unknown." }));
  const olderClio = renderVerify(result, { ...opts, createdSchemas: [{ name: "AbOrderNumberGenerator", pageKey: "main" }] }, withSchemas({ AbOrderNumberGenerator: PREFIXED }));
  setClioSchemaLintRunner(before);
  check("verify: a rule clio's C# lint reports that the toolkit does not know shows on its own Server code row, noted, naming the rule; clio's known rows stay ✅",
    () => /ℹ noted/.test(rowLine(newRuleRows.markdown, UNKNOWN_CLIO_RULE)) && rowLine(newRuleRows.markdown, UNKNOWN_CLIO_RULE).includes("csharp-a-rule-clio-added")
      && Object.values(CLIO_SCHEMA_RULES).every((r) => /✅ Done/.test(rowLine(newRuleRows.markdown, r))) && newRuleRows.unverified === none.unverified,
    () => CSHARP_ROW_RULES.map((r) => rowLine(newRuleRows.markdown, r.rule)));
  check("verify: with a clio whose `lint-page` has no `--schema`, clio's rows hold ⚠ with the update command, and the toolkit's two rows still close",
    () => [...Object.values(CLIO_SCHEMA_RULES), UNKNOWN_CLIO_RULE].every((r) => /⚠ verify/.test(rowLine(olderClio.markdown, r)) && rowLine(olderClio.markdown, r).includes("dotnet tool update clio -g"))
      && [C.guidLiteral, C.duplicateListener].every((r) => /✅ Done/.test(rowLine(olderClio.markdown, r)))
      && olderClio.unverified === none.unverified + 4,
    () => CSHARP_ROW_RULES.map((r) => rowLine(olderClio.markdown, r.rule)));

  runRuntimePatternChecks(check);

  const src = fs.readFileSync(new URL("../../skills/classic-to-freedom-migration/engine/csharp.mjs", import.meta.url), "utf8");
  check("csharp: csharp.mjs imports only engine siblings (no package)",
    () => { const from = [...src.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map((m) => m[1]);
      return from.length >= 1 && from.every((m) => m.startsWith("./")) && !/\bimport\s*\(/.test(src) && !/\brequire\s*\(/.test(src); });
  restoreRunner();
}
