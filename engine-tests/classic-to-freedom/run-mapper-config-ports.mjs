// PORTS THAT ARE PAGE CONFIGURATION, NOT HANDLER CODE. A Classic method can become a Freedom field validator, a
// converter, or a dashboard made only of widgets; none of them is a function a handler calls, so a `Ported as` record
// naming one is checked against the page's `validators` / `converters` sections, its view-model attributes and its
// view config. A Classic detail can become a grid under another name; a build task records that name, and the
// row-action, row-link and sort checks find the list by it, else by the Classic name.
// Imported and run by `run-mapper.mjs`, which hands it its `check`, `verifyCtx` and `resolveVk`.
import { builtGridNames } from "../../skills/classic-to-freedom-migration/engine/tasks.mjs";

// A record page with an amount field, a code field and a statistics panel, in get-page's bundle shape.
const VALIDATORS = `{
  "usr.NonNegativeValidator": {
    "validator": function (config) {
      return function (control) { return control.value < 0 ? { "usr.NonNegativeValidator": { message: config.message } } : null; };
    },
    "params": [{ "name": "message" }],
    "async": false
  }
}`;
const CONVERTERS = `{ "usr.ToUpperCase": function (value) { return value ? String(value).toUpperCase() : value; } }`;
const indicator = (name, providing) => ({ type: "crt.IndicatorWidget", name, config: { title: `#ResourceString(${name}_title)#`, data: { providing } } });
const STATS_PANEL = { type: "crt.ExpansionPanel", name: "OrderStatsPanel", items: [{ type: "crt.GridContainer", name: "OrderStatsGrid", items: [
  indicator("OpenOrdersIndicator", { attribute: "OpenOrdersIndicator_Data", schemaName: "Order",
    filters: { filter: { items: { a: { filterType: 1, leftExpression: { columnPath: "Status.Code" } } } } } }),
  indicator("ShareIndicator", { attribute: "ShareIndicator_Data", expressionSchema: { expressionVariables: [{
    config: { typeName: "Terrasoft.Core.ExpressionEngine.Schema.Variables.ExpressionSchemaAggregationVariableConfig", value: "OrderProduct" } }] } }),
  { type: "crt.ListWidget", name: "RecentOrdersList", items: "$RecentOrdersList", columns: [{ code: "RecentOrdersListDS_Number", path: "Number" }] },
] }] };
function page({ validators = VALIDATORS, converters = CONVERTERS, amountValidators = { NonNegative: { type: "usr.NonNegativeValidator", params: { message: "#ResourceString(NegativeAmount)#" } } },
  codeControl = "$PDS_Code | usr.ToUpperCase", panel = STATS_PANEL, viewModelConfigDiff, deps } = {}) {
  return { parentSchemaName: "PageWithAreaFreedomTemplate", entitySchemaName: "Contract",
    viewConfig: [{ type: "crt.GridContainer", name: "MainContainer", items: [
      { type: "crt.NumberInput", name: "AmountField", control: "$PDS_Amount" },
      { type: "crt.Input", name: "CodeField", control: codeControl },
      panel,
    ] }],
    viewModelConfig: { attributes: {
      PDS_Amount: { modelConfig: { path: "PDS.Amount" }, ...(amountValidators ? { validators: amountValidators } : {}) },
      PDS_Code: { modelConfig: { path: "PDS.Code" } },
      RecentOrdersList: { isCollection: true, modelConfig: { path: "RecentOrdersListDS" } },
    } },
    ...(viewModelConfigDiff ? { viewModelConfigDiff } : {}),
    modelConfig: { dataSources: { PDS: { type: "crt.EntityDataSource", config: { entitySchemaName: "Contract" } },
      RecentOrdersListDS: { type: "crt.EntityDataSource", scope: "viewElement", config: { entitySchemaName: "Order" } } } },
    handlers: "[]", ...(validators === null ? {} : { validators }), ...(converters === null ? {} : { converters }), ...(deps ? { deps } : {}) };
}

export function runConfigPortChecks({ check, verifyCtx, resolveVk }) {
  const ctxOf = (opts) => verifyCtx({ pages: { main: page(opts) } }, "main");
  const H = (method, portedAs, opts = {}, category = null) => resolveVk({ type: "handler", method, parent: null, triggers: [], category, portedAs }, ctxOf(opts));
  const st = (r) => r[0], ev = (r) => r[1];

  // AC-1: a validator the page declares and binds closes the Classic rows ported as it — the method that attached the
  // validator, the validator itself, and a helper folded under it.
  const rows = [H("setValidationConfig", ["usr.NonNegativeValidator"], {}, "validator"), H("amountValidator", ["usr.NonNegativeValidator"]),
    H("isValidAmount", ["usr.NonNegativeValidator"])];
  check("config ports: a Classic validator ported as a Freedom validator the page declares in `validators` and binds on an attribute reads ✅, naming the attribute",
    () => rows.every((r) => st(r) === "✅ Done" && /declares validator `usr\.NonNegativeValidator` and binds it to `PDS_Amount`/.test(ev(r))), () => rows);
  const viaDiff = H("amountValidator", ["usr.NonNegativeValidator"], { amountValidators: null, viewModelConfigDiff: [{ operation: "merge", path: ["attributes"],
    values: { PDS_Amount: { validators: { NonNegative: { type: "usr.NonNegativeValidator" } } } } }] });
  check("config ports: a validator bound through `viewModelConfigDiff` (`path: [\"attributes\"]`) is bound too",
    () => st(viaDiff) === "✅ Done", () => viaDiff);
  const unbound = H("amountValidator", ["usr.NonNegativeValidator"], { amountValidators: null });
  check("config ports: a validator the page declares but no attribute binds reads ❌ MISSING, saying it is bound nowhere",
    () => st(unbound) === "❌ MISSING" && unbound[2] === "missing" && /declares validator `usr\.NonNegativeValidator`, but no view-model attribute lists it/.test(ev(unbound)),
    () => unbound);
  const undeclared = H("amountValidator", ["usr.NonNegativeValidator"], { validators: "{}" });
  check("config ports: a validator an attribute binds but the `validators` section does not declare reads ❌ MISSING",
    () => st(undeclared) === "❌ MISSING" && /`PDS_Amount` bind validator `usr\.NonNegativeValidator`, but the page's `validators` section does not declare it/.test(ev(undeclared)),
    () => undeclared);
  const absent = H("setValidationConfig", ["usr.NonNegativeValidator"], { validators: "{}", amountValidators: null, deps: ["UsrContractModule"] }, "validator");
  const absentOther = H("onSaved", ["usr.NonNegativeValidator"], { validators: "{}", amountValidators: null, deps: ["UsrContractModule"] });
  check("config ports: a Classic validator row whose Freedom validator is nowhere on the page reads ❌ MISSING; another row naming an unknown dotted symbol stays ⚠ verify",
    () => st(absent) === "❌ MISSING" && /declares no validator `usr\.NonNegativeValidator`/.test(ev(absent)) && st(absentOther) === "⚠ verify",
    () => [absent, absentOther]);
  const viaModule = H("isValidAmount", ["UsrAmountRules.isValid"], { deps: ["UsrAmountRules"] }, "validator");
  const noDeps = H("isValidAmount", ["UsrAmountRules.isValid"], {}, "validator");
  check("config ports: a validator row ported as a `Module.function` the code check cannot measure (a declared dep without `args`, or no `deps` at all) keeps ⚠ verify, never ❌",
    () => st(viaModule) === "⚠ verify" && st(noDeps) === "⚠ verify", () => [viaModule, noDeps]);
  const noSection = H("amountValidator", ["usr.NonNegativeValidator"], { validators: null });
  check("config ports: a bound validator on a page entry with no `validators` section reads ⚠ verify asking for the whole bundle — the declaration is unknown, not absent",
    () => st(noSection) === "⚠ verify" && /carries no `validators` section/.test(ev(noSection)), () => noSection);
  const platform = H("toBoolean", ["crt.ToBoolean"], { codeControl: "$PDS_Code | crt.ToBoolean" });
  const platformValidator = H("setRequired", ["crt.Required"], { amountValidators: { Req: { type: "crt.Required" } } });
  check("config ports: a platform converter or validator (`crt.*`) bound on an attribute reads ✅ — the platform declares it",
    () => st(platform) === "✅ Done" && /binds platform converter `crt\.ToBoolean` on `PDS_Code`/.test(ev(platform))
      && st(platformValidator) === "✅ Done" && /binds platform validator `crt\.Required` on `PDS_Amount`/.test(ev(platformValidator)),
    () => [platform, platformValidator]);

  // AC-1: a converter the page declares and applies in a binding.
  const conv = H("toUpper", ["usr.ToUpperCase"]);
  const chained = H("toUpper", ["usr.ToUpperCase"], { codeControl: "$PDS_Code | crt.ToBoolean | usr.ToUpperCase : 'x'" });
  check("config ports: a converter the page declares in `converters` and applies in a binding (`$PDS_Code | usr.ToUpperCase`, also later in a chain with a parameter) reads ✅",
    () => st(conv) === "✅ Done" && /declares converter `usr\.ToUpperCase` and binds it to `PDS_Code`/.test(ev(conv)) && st(chained) === "✅ Done",
    () => [conv, chained]);
  const convUnbound = H("toUpper", ["usr.ToUpperCase"], { codeControl: "$PDS_Code" });
  check("config ports: a converter the page declares but no binding applies reads ❌ MISSING",
    () => st(convUnbound) === "❌ MISSING" && /no view-config binding applies it/.test(ev(convUnbound)), () => convUnbound);

  // AC-2: a dashboard ported as widgets is confirmed from the widget elements, not from a function.
  const panel = H("loadDashboardModule", ["OrderStatsPanel"]);
  check("config ports: a dashboard ported as the panel holding its widgets reads ✅, naming each widget's type and the entity it reads — a filtered indicator, a calculated indicator, a list widget through its data source",
    () => st(panel) === "✅ Done" && /3 widgets in `OrderStatsPanel`/.test(ev(panel))
      && /`OpenOrdersIndicator` \(crt\.IndicatorWidget on `Order`\)/.test(ev(panel))
      && /`ShareIndicator` \(crt\.IndicatorWidget on `OrderProduct`\)/.test(ev(panel))
      && /`RecentOrdersList` \(crt\.ListWidget on `Order`\)/.test(ev(panel)),
    () => panel);
  const single = H("getDashboardModuleName", ["OpenOrdersIndicator", "RecentOrdersList"]);
  check("config ports: widgets named one by one read ✅",
    () => st(single) === "✅ Done" && /the widget `OpenOrdersIndicator`/.test(ev(single)), () => single);
  const empty = H("loadDashboardModule", ["OrderStatsPanel"], { panel: { type: "crt.ExpansionPanel", name: "OrderStatsPanel", items: [{ type: "crt.GridContainer", name: "OrderStatsGrid", items: [] }] } });
  check("config ports: a panel that holds no widget reads ❌ MISSING — the dashboard is not on the page",
    () => st(empty) === "❌ MISSING" && /`OrderStatsPanel` is a `crt\.ExpansionPanel` that holds no widget/.test(ev(empty)), () => empty);
  const blind = H("loadDashboardModule", ["OrderStatsPanel"], { panel: { type: "crt.ExpansionPanel", name: "OrderStatsPanel", items: [indicator("OpenOrdersIndicator", { attribute: "x" })] } });
  check("config ports: a widget that is there but reads no data source the engine can see reads ⚠ verify, never ❌ — a widget can bind data in shapes the engine does not read",
    () => st(blind) === "⚠ verify" && /`OpenOrdersIndicator` in `OrderStatsPanel` reads no data source the engine can see/.test(ev(blind)), () => blind);
  const notWidget = H("onAmountClick", ["AmountField"]);
  check("config ports: a port named after an element that is neither a widget nor a container (a field) is no dashboard port — it reads ⚠ verify, never ❌",
    () => st(notWidget) === "⚠ verify" && !/holds no widget/.test(ev(notWidget)), () => notWidget);
  const fieldsBox = { type: "crt.FlexContainer", name: "GeneralInfoContainer", items: [
    { type: "crt.GridContainer", name: "GeneralInfoGrid", items: [{ type: "crt.Input", name: "NameField", control: "$PDS_Name" }, { type: "crt.Button", name: "SaveBtn" }] }] };
  const layoutPort = H("setFieldsVisible", ["GeneralInfoContainer"], { panel: fieldsBox });
  const nestedEmpty = H("loadDashboardModule", ["OrderStatsPanel"], { panel: { type: "crt.ExpansionPanel", name: "OrderStatsPanel", items: [
    { type: "crt.GridContainer", name: "OrderStatsGrid", items: [{ type: "crt.FlexContainer", name: "OrderStatsRow", items: [] }] }] } });
  check("config ports: a port named after a container of fields or buttons is no dashboard port — ⚠ verify, never ❌; a container holding only empty containers still reads ❌ MISSING",
    () => st(layoutPort) === "⚠ verify" && !/holds no widget/.test(ev(layoutPort))
      && st(nestedEmpty) === "❌ MISSING" && /`OrderStatsPanel` is a `crt\.ExpansionPanel` that holds no widget/.test(ev(nestedEmpty)),
    () => [layoutPort, nestedEmpty]);
  const nested = H("loadDashboardModule", ["loadDashboardModule"]);
  check("config ports: a name that is neither a function nor an element reads ⚠ verify (`defines no function`)",
    () => st(nested) === "⚠ verify" && /defines no function `loadDashboardModule`/.test(ev(nested)), () => nested);
  const diffShaped = verifyCtx({ pages: { main: { ...page(), viewConfig: [
    { operation: "insert", name: "OrderStatsPanel", parentName: "MainContainer", values: { type: "crt.ExpansionPanel" } },
    { operation: "insert", name: "OpenOrdersIndicator", parentName: "OrderStatsPanel",
      values: { type: "crt.IndicatorWidget", config: { data: { providing: { schemaName: "Order" } } } } },
    { operation: "insert", name: "RecentOrdersList", parentName: "OrderStatsPanel", values: { type: "crt.ListWidget", items: "$RecentOrdersList" } },
  ] } } }, "main");
  const fromDiff = resolveVk({ type: "handler", method: "loadDashboardModule", parent: null, triggers: [], portedAs: ["OrderStatsPanel"] }, diffShaped);
  check("config ports: a view config in diff shape (`parentName`, `values.type`, a list widget's `values.items`) is read the same way",
    () => st(fromDiff) === "✅ Done" && /`OpenOrdersIndicator` \(crt\.IndicatorWidget on `Order`\)/.test(ev(fromDiff))
      && /`RecentOrdersList` \(crt\.ListWidget on `Order`\)/.test(ev(fromDiff)),
    () => fromDiff);

  // Every element of an array is walked: components after the first one of a list, and a data source found only in a
  // later chart series.
  const chart = { type: "crt.ChartWidget", name: "OrdersChart", config: { series: [
    { type: "bar", label: "Empty series" },
    { type: "bar", data: { providing: { attribute: "OrdersChart_Series1", schemaName: "OrderProduct" } } },
  ] } };
  const arrays = verifyCtx({ pages: { main: { ...page(), viewConfig: [[{ type: "crt.Input", name: "First" }],
    [{ type: "crt.FlexContainer", name: "ChartPanel", items: [{ type: "crt.Label", name: "Caption" }, chart] }]] } } }, "main");
  const fromArrays = resolveVk({ type: "handler", method: "loadDashboardModule", parent: null, triggers: [], portedAs: ["ChartPanel"] }, arrays);
  check("config ports: components after the first of a list, in nested arrays, are walked, and a data source only a later chart series carries is read",
    () => st(fromArrays) === "✅ Done" && /`OrdersChart` \(crt\.ChartWidget on `OrderProduct`\)/.test(ev(fromArrays)), () => fromArrays);

  // AC-3: the grid a build task recorded for a Classic detail.
  // The page's `Grid for` records ride on its verify ctx, as `renderVerify` puts them there.
  const gridPage = (items, grid = null) => ({ ...verifyCtx({ pages: { main: { parentSchemaName: "FormPageTemplate", entitySchemaName: "Account", viewConfig: { items } } } }, "main"),
    builtGrids: grid ? new Map([["AccountOrdersDetailV2", grid]]) : null });
  const toolbar = { type: "rowtoolbar", n: 1, lists: [{ name: "AccountOrdersDetailV2", drop: ["crt.CopyRecordRequest"] }] };
  const renamedItems = [{ type: "crt.DataGrid", name: "OrdersGrid", rowToolbarItems: [] }];
  const without = resolveVk(toolbar, gridPage(renamedItems));
  const withRecord = resolveVk(toolbar, gridPage(renamedItems, "OrdersGrid"));
  check("grid record: a grid renamed from the Classic detail is not found by the Classic name alone (⚠), and is found by the recorded name (✅), the text saying so",
    () => st(without) === "⚠ verify" && /Grid for <Detail>: <Grid>/.test(ev(without))
      && st(withRecord) === "✅ Done" && /recorded \(1 of 1\)/.test(ev(withRecord)),
    () => [without, withRecord]);
  const stale = resolveVk(toolbar, gridPage([{ type: "crt.DataGrid", name: "AccountOrdersDetailV2", rowToolbarItems: [] }], "GoneGrid"));
  const staleNone = resolveVk(toolbar, gridPage(renamedItems, "GoneGrid"));
  check("grid record: a recorded name no grid carries falls back to the Classic name — ✅ when the Classic-named grid is there, ⚠ naming both names when neither is",
    () => st(stale) === "✅ Done" && st(staleNone) === "⚠ verify" && /no grid named `GoneGrid` \(the grid recorded for AccountOrdersDetailV2\) and no grid named after AccountOrdersDetailV2/.test(ev(staleNone)),
    () => [stale, staleNone]);
  const wrongSetting = resolveVk(toolbar, gridPage([{ type: "crt.DataGrid", name: "OrdersGrid" }], "OrdersGrid"));
  const links = resolveVk({ type: "rowlinks", n: 1, lists: [{ name: "AccountOrdersDetailV2" }] },
    gridPage([{ type: "crt.DataGrid", name: "OrdersGrid", features: { cells: { disableLinks: true } } }], "OrdersGrid"));
  check("grid record: the recorded grid is still held to the Classic setting (no `rowToolbarItems` → ❌), and the row-link check finds it too",
    () => st(wrongSetting) === "❌ MISSING" && st(links) === "✅ Done", () => [wrongSetting, links]);
  const recs = builtGridNames({ tasks: [
    { pageKey: "main", notes: "## Notes\n- Grid for `AccountOrdersDetailV2`: `OldGrid`\nGrid for AccountOrdersDetailV2: OrdersGrid\nprose: the grid for the detail is fine" },
    { pageKey: "child:C1", notes: "**Grid for** ContactsDetail: **ContactsGrid**" },
    { pageKey: "main", repairRound: 0, unread: true, notes: "Grid for AccountOrdersDetailV2: Unread" },
  ] });
  check("grid record: `Grid for <Detail>: <Grid>` lines are read by page, with or without code spans or bold, the last one of a detail winning; prose and unread files are not records",
    () => recs.get("main")?.get("AccountOrdersDetailV2") === "OrdersGrid" && recs.get("child:C1")?.get("ContactsDetail") === "ContactsGrid" && recs.get("main").size === 1,
    () => [...recs].map(([k, v]) => [k, [...v]]));
  const rounds = builtGridNames({ tasks: [
    { pageKey: "main", repairRound: 1, notes: "Grid for AccountOrdersDetailV2: RepairedGrid" },
    { pageKey: "main", notes: "Grid for AccountOrdersDetailV2: FirstGrid" },
    { pageKey: "main", notes: "Grid for InvoicesDetail: FirstInvoices" },
    { pageKey: "main", notes: "Grid for InvoicesDetail: SecondInvoices" },
  ] });
  check("grid record: a later repair round's record wins over a plan task listed after it; between equal rounds the later task wins",
    () => rounds.get("main").get("AccountOrdersDetailV2") === "RepairedGrid" && rounds.get("main").get("InvoicesDetail") === "SecondInvoices",
    () => [...rounds.get("main")]);
  const wholeRun = builtGridNames({ tasks: [{ pageKey: "run", rows: [{ label: "a", pageKey: "main" }, { label: "b", pageKey: "child:C1" }],
    notes: "Grid for AccountOrdersDetailV2: OrdersGrid" }] });
  check("grid record: a whole-run task (page key `run`) files its record under every page its rows belong to, so each page's verify ctx sees it",
    () => wholeRun.get("main")?.get("AccountOrdersDetailV2") === "OrdersGrid" && wholeRun.get("child:C1")?.get("AccountOrdersDetailV2") === "OrdersGrid",
    () => [...wholeRun].map(([k, v]) => [k, [...v]]));
}
