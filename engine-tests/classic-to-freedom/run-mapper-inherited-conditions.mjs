// INHERITED DETAIL CONDITIONS. A vendor or customer template layer that declares a detail often shows it only to
// some users: an operation right, a system setting, a feature toggle or a service answer decides whether the tab or
// the list appears. The condition lives in the layer's methods, not in the detail, so a plan that names only the
// detail lets a build show the list to everyone. These checks hold the condition to the inherited detail's plan row,
// to a decision of its own (port it or drop it), and to a `--verify` row that reads the built page's code.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checklistGroups, resolveVk, verifyCtx, renderVerify } from "../../skills/classic-to-freedom-migration/engine/designspec.mjs";
import { planDetailRows } from "./run-mapper-detail-features.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(DIR, "fixtures/inherited-conditions");
const read = (name) => fs.readFileSync(path.join(FIXTURES, name), "utf8").replaceAll("\r\n", "\n");

const page = () => `define("XPage",[],function(){return{entitySchemaName:"X",details:{},diff:[]};});`;
const conditionRows = (r) => checklistGroups(r, {}).flatMap((g) => g.rows).filter((x) => x.vk?.type === "inheritedcondition");

export function runInheritedConditionsChecks({ check, runMigration, CLEAN_SEED, FULL_SIGNALS, docPlanMeta }) {
  const migrate = (layerBody, opts = {}, pkg = "Vendor.Logging") => runMigration({ entity: "X", seed: [...CLEAN_SEED, { pkg, body: layerBody }],
    schemas: [{ pkg: "P", body: page() }], planMeta: docPlanMeta, signals: FULL_SIGNALS, ...opts });
  const guarded = migrate(read("guarded-layer.js"));
  const plain = migrate(read("plain-layer.js"));

  // AC-1 — the layer's checks reach the inherited detail.
  const inh = guarded.changeSet.inheritedDetails?.[0];
  const names = new Set((inh?.conditions || []).map((c) => `${c.kind} ${c.name}`));
  check("inherited conditions: an operation right, a system setting, a feature toggle and a service call in the declaring layer's methods attach to its inherited detail",
    () => ["operation-right CanReadVendorLog", "sys-setting VendorLogEnabled", "feature-toggle VendorLogFeature", "service VendorLogService.IsLogged"].every((n) => names.has(n)),
    () => ({ inh }));
  check("inherited conditions: the service call is read through a local config variable, as the platform's `ServiceHelper.callService(config)` idiom writes it",
    () => (inh?.conditions || []).some((c) => c.kind === "service" && c.name === "VendorLogService.IsLogged"), () => inh?.conditions);
  check("inherited conditions: a layer with no check adds no condition and no condition decision",
    () => (plain.changeSet.inheritedDetails?.[0]?.conditions || []).length === 0
      && !plain.changeSet.needsDecision.some((n) => n.kind === "detail-inherited-condition") && conditionRows(plain).length === 0,
    () => ({ inh: plain.changeSet.inheritedDetails, kinds: plain.changeSet.needsDecision.map((n) => n.kind) }));

  // AC-2 — the plan row names the conditions, and dropping them is a decision of its own.
  const rows = planDetailRows(guarded.plan).filter((l) => /VendorLogDetail/.test(l));
  check("inherited conditions: the inherited detail's plan row names every condition",
    () => rows.some((l) => /Inherited detail/.test(l) && /CanReadVendorLog/.test(l) && /VendorLogEnabled/.test(l) && /VendorLogFeature/.test(l) && /VendorLogService\.IsLogged/.test(l)),
    () => rows);
  const cond = guarded.changeSet.needsDecision.find((n) => n.kind === "detail-inherited-condition");
  check("inherited conditions: a `detail-inherited-condition` decision asks to port the conditions or drop them, beside the inherited-detail decision",
    () => cond?.item === "VendorLogDetail" && /CanReadVendorLog/.test(cond.reason) && /port/i.test(cond.reason) && /drop/i.test(cond.reason)
      && guarded.changeSet.needsDecision.some((n) => n.kind === "detail-inherited" && n.item === "VendorLogDetail"),
    () => ({ cond, kinds: guarded.changeSet.needsDecision.map((n) => n.kind) }));

  // AC-3 — `--verify` reads the built page's code for the conditions.
  const [row] = conditionRows(guarded);
  check("inherited conditions: one `--verify` machine row per guarded inherited detail",
    () => conditionRows(guarded).length === 1 && row.deliverableId === "inherited-condition:VendorLogDetail", () => conditionRows(guarded));
  const built = (handlers) => verifyCtx({ pages: { main: { parentSchemaName: "FormPageTemplate", entitySchemaName: "X", viewConfig: { items: [] }, handlers } } }, "main");
  const ported = `[{ request: "crt.HandleViewModelInitRequest", handler: async (request, next) => {
    const canRead = await rights.getCanExecuteOperation("CanReadVendorLog"); const on = await settings.get("VendorLogEnabled");
    const f = features.isEnabled("VendorLogFeature"); const logged = await http.post("VendorLogService/IsLogged"); return next?.handle(request); } }]`;
  const partial = `[{ request: "crt.HandleViewModelInitRequest", handler: async (request, next) => {
    const canRead = await rights.getCanExecuteOperation("CanReadVendorLog"); return next?.handle(request); } }]`;
  const okR = row && resolveVk(row.vk, built(ported));
  const missR = row && resolveVk(row.vk, built(partial));
  const noCode = row && resolveVk(row.vk, verifyCtx({ pages: { main: { parentSchemaName: "FormPageTemplate", entitySchemaName: "X", viewConfig: { items: [] } } } }, "main"));
  check("inherited conditions (verify): a page whose code names every condition closes the row ✅",
    () => okR?.[0] === "✅ Done", () => okR);
  check("inherited conditions (verify): a page that drops a condition is ⚠ verify, names the missing ones and says how a decision closes it",
    () => missR?.[0] === "⚠ verify" && missR[2] === "unverified" && /`VendorLogEnabled`/.test(missR[1]) && !/`CanReadVendorLog`/.test(missR[1]) && /D<N>/.test(missR[1]),
    () => missR);
  check("inherited conditions (verify): no page code passed is a non-gating confirm, never a false ✅",
    () => noCode?.[2] === "skip", () => noCode);
  const dropped = checklistGroups(guarded, { deliverableStatus: { "main#inherited-condition:VendorLogDetail": { status: "wont-do", decision: "D4" } } })
    .flatMap((g) => g.rows).find((x) => x.vk?.type === "inheritedcondition");
  check("inherited conditions (verify): a decision on the row closes it as Won't do",
    () => dropped?.status?.kind === "wont-do" && dropped.status.decision === "D4", () => dropped);
  const detailDropped = checklistGroups(guarded, { deliverableStatus: { "main#confirm:detail-inherited:VendorLogDetail": { status: "wont-do", decision: "D2" } } })
    .flatMap((g) => g.rows).find((x) => x.vk?.type === "inheritedcondition");
  check("inherited conditions (verify): a detail the user does not build takes its condition row with it",
    () => detailDropped?.status?.kind === "wont-do" && detailDropped.status.decision === "D2", () => detailDropped);
  const detailWontDo = { "main#confirm:detail-inherited:VendorLogDetail": { status: "wont-do", decision: "D2" } };
  const conditionConfirm = checklistGroups(guarded, { deliverableStatus: detailWontDo }).flatMap((g) => g.rows)
    .find((x) => x.deliverableId === "confirm:detail-inherited-condition:VendorLogDetail");
  const verifyLines = renderVerify(guarded, { deliverableStatus: detailWontDo }, { pages: { main: { parentSchemaName: "FormPageTemplate", entitySchemaName: "X", viewConfig: { items: [] }, handlers: partial } } })
    .markdown.split("\n").filter((l) => /VendorLogDetail/.test(l) && /detail-inherited-condition|keeps the conditions/.test(l));
  check("inherited conditions (verify): a detail the user does not build closes its condition question too — no evidence or judge asked for a list that will not exist",
    () => conditionConfirm?.status?.kind === "wont-do" && conditionConfirm.status.decision === "D2"
      && verifyLines.length > 0 && verifyLines.every((l) => !/⚠ verify|❌|☐/.test(l)),
    () => ({ conditionConfirm, verifyLines }));
  const otherService = `[{ request: "crt.HandleViewModelInitRequest", handler: async (request, next) => {
    await rights.getCanExecuteOperation("CanReadVendorLog"); await settings.get("VendorLogEnabled"); features.isEnabled("VendorLogFeature");
    await http.post("VendorAuditService/IsLogged"); await http.post("VendorLogService/Other"); return next?.handle(request); } }]`;
  const otherR = row && resolveVk(row.vk, built(otherService));
  check("inherited conditions (verify): a service check needs the service and its method together — the same method on another service does not count",
    () => otherR?.[0] === "⚠ verify" && /`VendorLogService\.IsLogged`/.test(otherR[1]), () => otherR);
  const questionDropped =checklistGroups(guarded, { deliverableStatus: { "main#confirm:detail-inherited-condition:VendorLogDetail": { status: "wont-do", decision: "D3" } } })
    .flatMap((g) => g.rows).find((x) => x.vk?.type === "inheritedcondition");
  check("inherited conditions (verify): dropping the conditions on their own question closes the row too",
    () => questionDropped?.status?.kind === "wont-do" && questionDropped.status.decision === "D3", () => questionDropped);
  const detailBuilt = checklistGroups(guarded, { deliverableStatus: { "main#confirm:detail-inherited:VendorLogDetail": { status: "build", decision: "D2" } } })
    .flatMap((g) => g.rows).find((x) => x.vk?.type === "inheritedcondition");
  check("inherited conditions (verify): building the detail does not close its condition row",
    () => detailBuilt && !detailBuilt.status && !detailBuilt.na, () => detailBuilt);

  // The call shapes a layer checks with: operation lists and plain names, setting lists, a positional service call;
  // a setting it writes is no condition.
  const shapes = migrate(read("shapes-layer.js"));
  const shapeNames = (shapes.changeSet.inheritedDetails?.[0]?.conditions || []).map((c) => `${c.kind} ${c.name}`);
  check("inherited conditions: an operation list, a plain operation name, a settings list and a positional service call each attach; a setting write does not",
    () => JSON.stringify(shapeNames) === JSON.stringify(["operation-right CanReadA", "operation-right CanReadB", "operation-right CanReadC",
      "service PlainService.PlainMethod", "sys-setting SettingA", "sys-setting SettingB"]),
    () => shapeNames);

  const documented = migrate(read("shapes-layer.js"), {}, "BaseModulePageV2/Vendor.Logging");
  const docConds = documented.changeSet.inheritedDetails?.[0]?.conditions || [];
  check("inherited conditions: a check repeated in another method attaches once, and the documented `Schema/Package` layer form finds the same checks",
    () => shapeNames.filter((n) => n === "operation-right CanReadC").length === 1
      && JSON.stringify(docConds.map((c) => `${c.kind} ${c.name}`)) === JSON.stringify(shapeNames),
    () => ({ shapeNames, docConds }));

  // A detail hidden by its `visible` binding alone still carries a condition: there is no check to name, so verify asks.
  const bound = migrate(read("bound-layer.js"));
  const boundRow = conditionRows(bound)[0];
  const boundR = boundRow && resolveVk(boundRow.vk, built(ported));
  check("inherited conditions: a detail whose `visible` is bound in a layer with no recognised check still gets a condition, a decision and a verify row",
    () => (bound.changeSet.inheritedDetails?.[0]?.conditions || []).some((c) => c.kind === "visible-binding")
      && bound.changeSet.needsDecision.some((n) => n.kind === "detail-inherited-condition" && n.item === "VendorLogDetail") && !!boundRow,
    () => ({ inh: bound.changeSet.inheritedDetails, kinds: bound.changeSet.needsDecision.map((n) => n.kind) }));
  check("inherited conditions (verify): a `visible` binding alone leaves no name to find, so the row is a non-gating confirm, never ✅",
    () => boundR?.[2] === "skip" && /visible/.test(boundR[1]), () => boundR);
  const tabBound = migrate(read("bound-tab-layer.js"));
  const tabConds = tabBound.changeSet.inheritedDetails?.[0]?.conditions || [];
  check("inherited conditions: a `visible` binding on the tab that holds the detail is a condition of the detail, with its decision and verify row",
    () => tabConds.some((c) => c.kind === "visible-binding" && c.name === "LogTab")
      && tabBound.changeSet.needsDecision.some((n) => n.kind === "detail-inherited-condition" && n.item === "VendorLogDetail") && conditionRows(tabBound).length === 1,
    () => ({ tabConds, kinds: tabBound.changeSet.needsDecision.map((n) => n.kind) }));

  // AC-4 — the golden: the plan's rows and the condition question for a rights-guarded inherited detail.
  const golden = [...rows, ...guarded.plan.split("\n").filter((l) => /detail-inherited-condition/.test(l))].join("\n") + "\n";
  check("inherited conditions (golden): the plan rows and the condition question of a rights-guarded inherited detail match the golden",
    () => golden === read("guarded-plan.golden.md"), () => golden);
}
