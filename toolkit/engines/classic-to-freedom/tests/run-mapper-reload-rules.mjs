// RECORD RELOADS: `crt.LoadDataRequest` for the page's primary data source must keep its load parameters
// (`useLastLoadParameters: true`), or the page reads the first record of the object and saves into it. The rule fires
// on the request wherever its data source name and its config are written — in place, in a constant, or passed to a
// helper of this or another module — and stays silent on every safe form and on a value it cannot read.
// Imported and run by `run-mapper-quality.mjs`, which hands it its `check` and the verify payload.
import fs from "node:fs";
import path from "node:path";
import { lintRunQuality, runModuleLint, QUALITY_RULES } from "../../_page-quality/engine/quality.mjs";

const RULE = QUALITY_RULES.recordReloadLosesParameters;
const RELOAD = `{ loadType: "reload" }`;
const SAFE = `{ loadType: "reload", useLastLoadParameters: true }`;
const request = (source, config, more = "") => `{ type: "crt.LoadDataRequest", $context: request.$context, dataSourceName: ${source}, config: ${config}${more} }`;
const send = (...args) => `await sdk.HandlerChainService.instance.process(${request(...args)});`;
// A request whose `useLastLoadParameters` is the variable `keep`, and one whose config is the variable `config`.
const SEND_KEEP = send("name", '{ loadType: "reload", useLastLoadParameters: keep }');
const BY_NAME = `name === "PDS" ? ${SAFE} : ${RELOAD}`;
const SEND_CONFIG = send('"PDS"', "config");
const BASE = `const BASE = { type: "crt.LoadDataRequest", dataSourceName: "PDS" };`;
const define = (name, deps, params, body, exported) => `define("${name}", ${JSON.stringify(["@creatio-devkit/common", ...deps])}, function(sdk${params}) {\n${body}\nreturn ${exported};\n});`;

const FORM = "UsrDoc_FormPageModule", SHARED = "UsrDoc_SharedModule";
const handlers = (body) => `[{ request: "usr.PostDocument", handler: async (request, next) => {\n${body}\nreturn next?.handle(request);\n} }]`;
const page = (body = "await form.post(request);", extra = {}) => ({ schemaName: "UsrDoc_FormPage", args: "(sdk, form, shared)",
  deps: JSON.stringify(["@creatio-devkit/common", FORM, SHARED]), handlers: handlers(body), ...extra });

// The rule's findings of one run, the page's own and its modules', each with the section it is placed on.
function reloads(pageEntry, modules = null, items = null) {
  const pages = items ? { main: pageEntry, items } : { main: pageEntry };
  const run = lintRunQuality(pages, modules);
  return Object.keys(pages).flatMap((key) => [...(run.get(key)?.findings || []), ...runModuleLint(run, key).findings]).filter((f) => f.rule === RULE);
}
const formModule = (body, more = "") => ({ [FORM]: define(FORM, [SHARED], ", shared", `${more}\nasync function post(request) {\n${body}\n}`, "{ post }") });
const inForm = (body, more = "") => reloads(page(), formModule(body, more));
const count = (lint) => lint.findings.filter((f) => f.rule === RULE).length;
const oneAt = (found, section, line, text) => found.length === 1 && !found[0].advisory && found[0].section === section && found[0].line === line && text.every((t) => found[0].text.includes(t));

export function runReloadRuleChecks({ check, renderVerify, result, opts, fixtures }) {
  // ---- the request written in place ----
  const cases = (title, table, holds) => {
    for (const [name, found] of table) check(`record reload: ${title} — ${name}`, () => holds(found), () => found);
  };
  cases("reported", [
    ["in a page handler", reloads(page(send(`"PDS"`, RELOAD)))],
    ["in a module function", inForm(send(`"PDS"`, RELOAD))],
    ["with no config at all", inForm(`await sdk.HandlerChainService.instance.process({ type: "crt.LoadDataRequest", $context: request.$context, dataSourceName: "PDS" });`)],
    ["with `useLastLoadParameters: false`", inForm(send(`"PDS"`, `{ loadType: "reload", useLastLoadParameters: false }`))],
    ["the name in a constant of the module", inForm(send("PAGE_SOURCE", RELOAD), `const PAGE_SOURCE = "PDS";`)],
    ["the name in a table of names", inForm(send("SOURCES.page", RELOAD), `const SOURCES = { page: "PDS", items: "ItemsDS" };`)],
    ["the config in a constant", inForm(send(`"PDS"`, "RELOAD_CONFIG"), `const RELOAD_CONFIG = ${RELOAD};`)],
    ["a config with a key of the run's own", inForm(send(`"PDS"`, `{ loadType: "reload", [FLAG]: true }`), `const FLAG = "usrSkipTotals";`)],
    ["the request type in a constant", inForm(send(`"PDS"`, RELOAD).replace(`"crt.LoadDataRequest"`, "LOAD_DATA"), `const LOAD_DATA = "crt.LoadDataRequest";`)],
    ["on a request that gets only its context by assignment", inForm(`const load = { type: "crt.LoadDataRequest", dataSourceName: "PDS", config: ${RELOAD} }; load.$context = request.$context; await sdk.HandlerChainService.instance.process(load);`)],
    ["on a request assigned to a variable", inForm(`let load; load = { type: "crt.LoadDataRequest", dataSourceName: "PDS", config: ${RELOAD} }; await sdk.HandlerChainService.instance.process(load);`)],
    ["one of the names a loop goes through", inForm(`for (const name of ["ItemsDS", "PDS"]) { ${send("name", RELOAD)} }`)],
    ["one of the names a callback goes through", inForm(`await Promise.all(["ItemsDS", "PDS"].map(async (name) => { ${send("name", RELOAD)} }));`)],
    ["under the name the page model declares as primary", reloads(page(undefined, { modelConfig: { primaryDataSourceName: "DocumentDS" } }), formModule(send(`"DocumentDS"`, RELOAD)))],
  ], (found) => found.length === 1 && !found[0].advisory);

  // ---- a helper that takes the name, the config or both ----
  const helper = (params, source, config) => `async function reloadData(${params}) { ${send(source, config)} }`;
  const viaShared = (sharedBody, call, exported = "{ reloadData }") => reloads(page(), { ...formModule(call),
    [SHARED]: define(SHARED, [], "", sharedBody, exported) });
  const plain = helper("request, dataSourceName", "dataSourceName", RELOAD);
  // The request on a line of its own, line 3 of the shared module.
  const spaced = plain.replace(") { await", ") {\nawait");
  cases("reported through a helper", [
    ["of the same module", inForm(`await reloadData(request, "PDS");`, plain)],
    ["that only adds the context to the request it gets", inForm(`await sendRequest(request, { type: "crt.LoadDataRequest", dataSourceName: "PDS" });`, "async function sendRequest(request, more) { await sdk.HandlerChainService.instance.process({ ...more, $context: request.$context }); }")],
    ["whose flag chooses between two short configs", inForm(`await reloadData(request, "PDS", true);`, helper("request, name, flag", "name", `flag ? ${RELOAD} : { useLastLoadParameters: false }`))],
    ["that compares another option", inForm(`await reloadData(request, { name: "PDS", mode: "all" });`, `async function reloadData(request, options) { const { name, mode } = options; if (mode === "none") { return; } ${send("name", RELOAD)} }`)],
    ["of the shared module", viaShared(plain, `await shared.reloadData(request, "PDS");`)],
    ["taken from the shared module by destructuring", viaShared(plain, `const { reloadData } = shared; await reloadData(request, "PDS");`)],
    ["exported under another name", viaShared(plain, `await shared.refresh(request, "PDS");`, "{ refresh: reloadData }")],
    ["written in the exported object", viaShared("", `await shared.reloadData(request, "PDS");`, `{ reloadData: async (request, name) => { ${send("name", RELOAD)} } }`)],
    ["whose default name is the primary source", inForm("await reloadData(request);", helper(`request, name = "PDS"`, "name", RELOAD))],
    ["that takes one options object", inForm(`await reloadData({ request, source: "PDS" });`, helper("{ request, source }", "source", RELOAD))],
    ["that reads its options by member", inForm(`await reloadData(request, { source: "PDS" });`, helper("request, options", "options.source", RELOAD))],
    ["that takes a list of names", inForm(`await reloadData(request, ["ItemsDS", "PDS"]);`, `async function reloadData(request, names) { for (const name of names) { ${send("name", RELOAD)} } }`)],
    ["that also takes the config", inForm(`await reloadData(request, "PDS", ${RELOAD});`, helper("request, name, config", "name", "config"))],
    ["with a config that replaces the safe default", inForm(`await reloadData(request, "PDS", ${RELOAD});`, helper(`request, name, config = ${SAFE}`, "name", "config"))],
    ["with a config that replaces the safe one after `||`", inForm(`await reloadData(request, "PDS", ${RELOAD});`, helper("request, name, config", "name", `config || ${SAFE}`))],
    ["whose config after `||` is short", inForm(`await reloadData(request, "PDS");`, helper("request, name, config", "name", `config || ${RELOAD}`))],
    ["with a spread that turns the parameters off", inForm(`await reloadData(request, "PDS", { useLastLoadParameters: false });`, helper("request, name, more", "name", `{ ...${SAFE}, ...more }`))],
    ["whose destructured options leave the default off", inForm(`await reloadData(request, { name: "PDS" });`, `async function reloadData(request, options) { const { name, keep = false } = options; ${SEND_KEEP} }`)],
    ["that another helper calls", viaShared(plain + " async function refreshAll(request, name) { await reloadData(request, name); }", `await shared.refreshAll(request, "PDS");`, "{ refreshAll }")],
    ["with the name in a constant the shared module exports", viaShared(plain + ` const PAGE_SOURCE = "PDS";`, "await shared.reloadData(request, shared.PAGE_SOURCE);", "{ reloadData, PAGE_SOURCE }")],
  ], (found) => found.length === 1 && !found[0].advisory);
  const crossModule = viaShared(spaced, `\nawait shared.reloadData(request, "PDS");\nawait shared.reloadData(request, "ItemsDS");`);
  check("record reload: a shared helper is one finding on the helper's request, naming the caller that passes the primary source",
    () => oneAt(crossModule, `module ${SHARED}`, 3, ["`PDS`", "useLastLoadParameters: true", `\`${FORM}\` line 5`]) && !crossModule[0].text.includes("line 6"), () => crossModule);
  const fromPage = reloads(page(`await shared.reloadData(request, "PDS");`), { [SHARED]: define(SHARED, [], "", spaced, "{ reloadData }") });
  check("record reload: a page handler that passes the primary source to a module helper is named as the caller",
    () => oneAt(fromPage, `module ${SHARED}`, 3, ["page `main` handlers line 2"]), () => fromPage);
  // Every constant doubles the paths to the first one, and the primary name comes after all of them: the search ends
  // at its limit before it reads that name.
  const doubling = Array.from({ length: 12 }, (_, i) => `const n${i + 1} = flag ? n${i} : n${i};`).join(" ");
  const bounded = inForm(send(`flag ? n12 : "PDS"`, RELOAD), `const n0 = "ItemsDS"; ${doubling}`);
  check("record reload: a value with more paths than the search follows ends the search, unreported", () => bounded.length === 0, () => bounded);
  const twoPages = lintRunQuality({ main: { ...page(send(`"ItemsDS"`, RELOAD)), modelConfig: { primaryDataSourceName: "PDS" } },
    items: { ...page(), schemaName: "UsrItems_FormPage", modelConfig: { primaryDataSourceName: "ItemsDS" } } });
  check("record reload: a name another page declares as primary is not primary on this page", () => count(twoPages.get("main")) === 0, () => twoPages.get("main").findings);
  // Two pages, `items` with the list source of `main` as its own primary source.
  const primaryElsewhere = (itemsDeps, modules) => reloads({ ...page(), modelConfig: { primaryDataSourceName: "PDS" } }, modules,
    { ...page(), schemaName: "UsrItems_FormPage", deps: JSON.stringify(itemsDeps), modelConfig: { primaryDataSourceName: "ItemsDS" } });
  const itemsReload = formModule(send(`"ItemsDS"`, RELOAD));
  check("record reload: a name declared as primary by a page that does not import the module is not primary in it",
    () => primaryElsewhere([], itemsReload).length === 0, () => primaryElsewhere([], itemsReload));
  const throughOther = { ...itemsReload, [SHARED]: define(SHARED, [FORM], ", form", "async function run(request) { await form.post(request); }", "{ run }") };
  check("record reload: a name declared as primary by a page that imports the module through another one is primary in it",
    () => primaryElsewhere([SHARED], throughOther).length === 1, () => primaryElsewhere([SHARED], throughOther));
  // The page optimizer hands the model as the source text of the page's difference to its parent.
  const asText = reloads(page(undefined, { modelConfig: `[{ "operation": "merge", "path": [], "values": { "primaryDataSourceName": "DocumentDS" } }]` }), formModule(send(`"DocumentDS"`, RELOAD)));
  check("record reload: the primary name is read from a page model given as source text", () => asText.length === 1, () => asText);
  const longBody = [send('"PDS"', RELOAD), "const rows = [", "0,".repeat(21000), "];"].join("\n");
  const long = lintRunQuality({ main: page(longBody) }).get("main");
  check("record reload: a page section too long to search is marked as not read", () => long.unreadable.includes("handlers"), () => long.unreadable);
  const configOnly = inForm(`await reloadData(request, ${RELOAD});`, helper("request, config", `"PDS"`, "config"));
  check("record reload: a caller that passes only the config is listed as a caller",
    () => configOnly.length === 1 && configOnly[0].text.includes(`; called from \`${FORM}\` line `), () => configOnly);
  const fiveCallers = inForm(new Array(5).fill(`await reloadData(request, "PDS");`).join("\n"), plain);
  check("record reload: a helper with five callers names three and counts the rest",
    () => fiveCallers.length === 1 && (fiveCallers[0].text.match(/line \d+/g) || []).length === 3 && fiveCallers[0].text.endsWith(" and 2 more"), () => fiveCallers);
  const twoCallers = inForm(`await reloadData(request, "PDS"); }\nasync function cancel(request) { await reloadData(request, "PDS");`, plain);
  check("record reload: one helper with two callers is one finding that names both",
    () => twoCallers.length === 1 && (twoCallers[0].text.match(/line \d+/g) || []).length === 2, () => twoCallers);

  // ---- the safe forms, and what cannot be read ----
  cases("not reported", [
    ["the load parameters are kept", inForm(send(`"PDS"`, SAFE))],
    ["`refreshDataConfig`", inForm(send(`"PDS"`, RELOAD, `, refreshDataConfig: { mode: "RefreshSpecific", targetDataSourceNames: ["PDS"] }`))],
    ["explicit parameters name the record", inForm(send(`"PDS"`, RELOAD, `, parameters: [{ type: "primaryColumnValue", value: id }]`))],
    ["another data source", inForm(send(`"ItemsDS"`, RELOAD))],
    ["another request", inForm(send(`"PDS"`, RELOAD).replace("crt.LoadDataRequest", "crt.SaveRecordRequest"))],
    ["a helper nobody passes the primary source to", inForm(`await reloadData(request, "ItemsDS");`, plain)],
    ["a helper that keeps the parameters", inForm(`await reloadData(request, "PDS");`, helper("request, name", "name", SAFE))],
    ["a helper given the safe config with the primary source, the short one with a list",
      inForm(`await reloadData(request, "PDS", ${SAFE}); await reloadData(request, "ItemsDS", ${RELOAD});`, helper("request, name, config", "name", "config"))],
    ["a name that is computed", inForm(send("sourceOf(request)", RELOAD))],
    ["a config whose computed key is `useLastLoadParameters`", inForm(send(`"PDS"`, `{ loadType: "reload", [KEEP]: true }`), `const KEEP = "useLastLoadParameters";`)],
    ["a config with a key that cannot be read", inForm(send(`"PDS"`, `{ loadType: "reload", [keyOf(request)]: true }`))],
    ["a helper that adds the parameters to the request it gets", inForm(`await sendFor(${request('"PDS"', RELOAD)});`, `async function sendFor(more) { more.parameters = [filter]; await sdk.HandlerChainService.instance.process(more); }`)],
    ["a config that is computed", inForm(send(`"PDS"`, "configOf(request)"))],
    ["a config spread from elsewhere", inForm(send(`"PDS"`, "{ ...request.config }"))],
    ["a safe config after `||`", inForm(`await reloadData(request, "PDS");`, helper("request, name, config", "name", `config || ${SAFE}`))],
    ["a safe config after `??`", inForm(`await reloadData(request, "PDS");`, helper("request, name, config", "name", `config ?? ${SAFE}`))],
    ["a safe config after `||`, two helpers deep", inForm(`await outer(request);`, helper("request, name, config", "name", `config || ${SAFE}`) + ` async function outer(request, config) { await reloadData(request, "PDS", config); }`)],
    ["a safe default config", inForm(`await reloadData(request, "PDS");`, helper(`request, name, config = ${SAFE}`, "name", "config"))],
    ["a safe default of a destructured option", inForm(`await reloadData(request, { name: "PDS" });`, `async function reloadData(request, options) { const { name, keep = true } = options; ${SEND_KEEP} }`)],
    ["a safe default for the whole options object", inForm(`await reloadData(request);`, helper(`request, { name, keep = false } = { name: "PDS", keep: true }`, "name", `{ loadType: "reload", useLastLoadParameters: keep }`))],
    ["a safe config with the caller's options spread over it", inForm(`await reloadData(request, "PDS"); await reloadData(request, "PDS", { loadType: "reload" });`, helper("request, name, more", "name", `{ ...${SAFE}, ...more }`))],
    ["a safe config with a conditional spread after it", inForm(send(`"PDS"`, `{ useLastLoadParameters: true, ...(isReload && { loadType: "reload" }) }`))],
    ["a config completed by an assignment", inForm(`const config = ${RELOAD}; config.useLastLoadParameters = true; ${SEND_CONFIG}`)],
    ["a config completed by `Object.assign`", inForm(`const config = ${RELOAD}; Object.assign(config, extra); ${SEND_CONFIG}`)],
    ["a parameter completed by an assignment", inForm(`await reloadData(request, "PDS", ${RELOAD});`, `async function reloadData(request, name, config) { config.useLastLoadParameters = true; ${send("name", "config")} }`)],
    ["a parameter that is reassigned", inForm(`await reloadData(request, "PDS");`, `async function reloadData(request, name, config) { config = configOf(name); ${send("name", "config")} }`)],
    ["a request completed by an assignment", inForm(`const load = { type: "crt.LoadDataRequest", dataSourceName: "PDS" }; load.config = ${SAFE}; await sdk.HandlerChainService.instance.process(load);`)],
    ["a `let` request completed by an assignment", inForm(`let load = { type: "crt.LoadDataRequest", dataSourceName: "PDS" }; load.config = ${SAFE}; await sdk.HandlerChainService.instance.process(load);`)],
    ["a request assigned to a variable and completed after it", inForm(`let load; load = { type: "crt.LoadDataRequest", dataSourceName: "PDS" }; load.config = ${SAFE}; await sdk.HandlerChainService.instance.process(load);`)],
    ["a request completed by `Object.assign`", inForm(`const load = { type: "crt.LoadDataRequest", dataSourceName: "PDS" }; Object.assign(load, { config: ${SAFE} }); await sdk.HandlerChainService.instance.process(load);`)],
    ["a computed config with a short one after `||`", inForm(send(`"PDS"`, `configOf(request) || ${RELOAD}`))],
    ["a computed name with the primary one after `??`", inForm(send(`request.source ?? "PDS"`, RELOAD))],
    ["a helper that sends the primary source another way", inForm(`await reloadData(request, "PDS");`, `async function reloadData(request, name) { if (name === "PDS") { return refresh(request); } ${send("name", RELOAD)} }`)],
    ["a helper that picks the config by the name", inForm(`await reloadData(request, "PDS");`, helper("request, name", "name", BY_NAME))],
    ["a loop that picks the config by the name", inForm(`for (const name of ["ItemsDS", "PDS"]) { ${send("name", BY_NAME)} }`)],
    ["a config chosen by a flag", inForm(`await reloadData(request, "PDS", true); await reloadData(request, "ItemsDS", false);`, helper("request, name, keep", "name", `keep ? ${SAFE} : ${RELOAD}`))],
    ["a config completed by a conditional spread", inForm(`await reloadData(request, "PDS", true);`, helper("request, name, keep", "name", `{ loadType: "reload", ...(keep ? { useLastLoadParameters: true } : {}) }`))],
    ["a name and a config chosen by the same flag", inForm(send(`record ? "PDS" : "ItemsDS"`, `record ? ${SAFE} : ${RELOAD}`))],
    ["a list that pairs each name with its config", inForm(`for (const { name, keep } of [{ name: "PDS", keep: true }, { name: "ItemsDS", keep: false }]) { ${SEND_KEEP} }`)],
    ["a helper that passes on a flag of its caller", inForm(`await outer(request, "PDS", true);`, `${helper("request, name, config", "name", "config")} async function outer(request, name, keep) { await reloadData(request, name, keep ? ${SAFE} : ${RELOAD}); }`)],
    ["a helper that switches on the name", inForm(`await reloadData(request, "PDS");`, `async function reloadData(request, name) { switch (name) { case "PDS": return refresh(request); default: ${send("name", RELOAD)} } }`)],
    ["a helper that looks the name up in a list", inForm(`await reloadData(request, "PDS");`, `async function reloadData(request, name) { if (["PDS"].includes(name)) { return refresh(request); } ${send("name", RELOAD)} }`)],
    ["a helper that looks the name up in a set", inForm(`await reloadData(request, "PDS");`, `const RECORD = new Set(["PDS"]); async function reloadData(request, name) { if (RECORD.has(name)) { return refresh(request); } ${send("name", RELOAD)} }`)],
    ["a helper that compares a local read from its options", inForm(`await reloadData(request, { name: "PDS" });`, `async function reloadData(request, options) { const { name } = options; if (name === "PDS") { return refresh(request); } ${send("name", RELOAD)} }`)],
    ["a helper that compares a copy of the name", inForm(`await reloadData(request, "PDS");`, `async function reloadData(request, name) { const source = name; if (source === "PDS") { return refresh(request); } ${send("name", RELOAD)} }`)],
    ["a base request spread into a safe one", inForm(`${BASE} await sdk.HandlerChainService.instance.process({ ...BASE, $context: request.$context, config: ${SAFE} });`)],
    ["a base request merged into a safe one", inForm(`${BASE} await sdk.HandlerChainService.instance.process(Object.assign({}, BASE, { config: ${SAFE} }));`)],
    ["a request written in `Object.assign` and completed there", inForm(`await sdk.HandlerChainService.instance.process(Object.assign({ type: "crt.LoadDataRequest", dataSourceName: "PDS" }, { config: ${SAFE} }));`)],
    ["a base request exported and spread by another module", viaShared(BASE, `await sdk.HandlerChainService.instance.process({ ...shared.BASE, config: ${SAFE} });`, "{ BASE }")],
    ["a helper that adds the safe config to the request it gets", inForm(`await sendRequest(request, { type: "crt.LoadDataRequest", dataSourceName: "PDS" });`, `async function sendRequest(request, more) { await sdk.HandlerChainService.instance.process({ ...more, $context: request.$context, config: ${SAFE} }); }`)],
    ["a parameter that hides a constant of the same name", inForm(`await reloadData(request, "ItemsDS");`, `const name = "PDS"; ` + helper("request, name", "name", RELOAD))],
    ["helpers that call each other", inForm(`await a(request, "ItemsDS");`, "async function a(request, name) { await b(request, name); } async function b(request, name) { await a(request, name); " + send("name", RELOAD) + " }")],
  ], (found) => found.length === 0);
  for (const dir of ["module-lint-v3", "module-lint-v4", "module-lint-v5", "mbcontract-v2-recorded/modules", "mbcontract-v3-recorded/modules", "mbcontract-v4-recorded/modules"]) {
    const folder = path.join(fixtures, dir);
    const modules = Object.fromEntries(fs.readdirSync(folder).filter((f) => f.endsWith(".js")).map((f) => [f.slice(0, -3), fs.readFileSync(path.join(folder, f), "utf8")]));
    const found = reloads({ ...page(), deps: JSON.stringify(Object.keys(modules)) }, modules);
    check(`record reload: the ${dir} modules reload the record safely and give no finding`, () => Object.keys(modules).length > 0 && found.length === 0, () => found);
  }

  // ---- the verify row ----
  const table = (config) => renderVerify(result, opts, { pages: { main: { ...page(), parentSchemaName: "PageWithTabsFreedomTemplate", viewConfig: { items: [] },
    validators: "{}", converters: "{}", body: "body-clean" } }, modules: { ...formModule(`await shared.reloadData(request, "PDS");`),
    [SHARED]: define(SHARED, [], "", helper("request, name", "name", config), "{ reloadData }") } }).markdown;
  const row = (md) => md.split("\n").find((l) => l.includes(`[code-quality] ${RULE} —`)) || "";
  const bad = row(table(RELOAD)), good = row(table(SAFE));
  check("record reload (verify): the request that loses the record blocks its Code quality row and the safe one closes it",
    () => /⚠ verify/.test(bad) && bad.includes(SHARED) && /✅ Done/.test(good), () => [bad, good]);
}
