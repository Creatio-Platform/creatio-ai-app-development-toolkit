// CLASSIC BASE TABS. The Classic base page declares the Feed tab and shows it on every record page, so a custom page
// has a Feed without naming it anywhere in its own code. These checks hold such a page to a Layout row and to a gated
// row only the built page can close, and they keep a tab Classic does not show out of the plan. The Timeline tab comes
// from the base page too, but Classic shows it only for a page with a timeline set up, which the page's code cannot
// tell: the plan and the result report name it as not migrated.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checklistGroups, renderVerify } from "../engine/designspec.mjs";
import { renderFinalReport } from "../engine/report.mjs";

const FEED_ROW = "feature:Feed";
const FEED_BASE = { pkg: "CrtESN7x", body: `define("BaseSectionPage",[],function(){return{
  methods:{getEsnTabVisible:function(){return true;}},
  diff:[{operation:"insert",name:"ESNTab",parentName:"Tabs",propertyName:"tabs",values:{items:[],order:1000}},
    {operation:"insert",name:"ESNFeedContainer",parentName:"ESNTab",propertyName:"items",values:{itemType:7,items:[]}},
    {operation:"insert",name:"ESNFeed",parentName:"ESNFeedContainer",propertyName:"items",values:{itemType:4,moduleName:"ESNFeedModule"}}]};});` };
const TIMELINE_BASE = { pkg: "Timeline", body: `define("BaseModulePageV2",[],function(){return{
  modules:{"Timeline":{"config":{"schemaName":"TimelineSchema"}}},
  diff:[{operation:"insert",name:"TimelineTab",parentName:"Tabs",propertyName:"tabs",values:{items:[],order:3}},
    {operation:"insert",name:"TimelineTabContainer",parentName:"TimelineTab",propertyName:"items",values:{itemType:7,items:[]}},
    {operation:"insert",name:"Timeline",parentName:"TimelineTabContainer",propertyName:"items",values:{itemType:4}}]};});` };
const DCM_BASE = { pkg: "CrtDCM", body: `define("BaseModulePageV2",[],function(){return{
  modules:{"DcmActionsDashboardModule":{"config":{"schemaName":"DcmSectionActionsDashboard"}}},
  diff:[{operation:"insert",name:"DcmActionsDashboardModule",parentName:"Header",propertyName:"items",values:{itemType:4}}]};});` };
const DUPLICATES_BASE = { pkg: "CrtDeduplication", body: `define("BasePageV2",[],function(){return{
  diff:[{operation:"insert",name:"DuplicatesWidgetContainer",parentName:"LeftModulesContainer",propertyName:"items",values:{itemType:7,items:[]}}]};});` };

const page = ({ diff = "", methods = "", entity = "X" } = {}) => `define("${entity}Page",[],function(){return{entitySchemaName:"${entity}",details:{},
  methods:{${methods}},
  diff:[{operation:"insert",name:"Name",parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"Name"}}${diff ? "," + diff : ""}]};});`;
const rowsOf = (r) => checklistGroups(r, {}).flatMap((g) => g.rows.map((row) => ({ ...row, pageKey: g.pageKey })));
const feedRows = (r) => rowsOf(r).filter((row) => row.deliverableId === FEED_ROW);
const subPage = (text, heading) => text.split(`#### ${heading}`)[1]?.split(/^### /m)[0] || "";
const layoutRow = (text, what) => text.split("\n").find((l) => l.startsWith("|") && l.includes(`| ${what} |`)) || "";

export function runBaseTabsChecks({ check, runMigration, CLEAN_SEED, FULL_SIGNALS, docPlanMeta }) {
  const SEED = [...CLEAN_SEED, FEED_BASE, TIMELINE_BASE, DUPLICATES_BASE];
  const migrate = (opts = {}, own = {}) => runMigration({ entity: "X", seed: SEED, schemas: [{ pkg: "P", body: page(own) }],
    planMeta: docPlanMeta, signals: FULL_SIGNALS, ...opts });
  const widgets = (r) => r.changeSet.widgets.map((w) => w.widget);

  // ---- a Feed the page only inherits ----
  const inherited = migrate();
  check("base tabs: a page that inherits the Feed tab and never edits it has the Feed in its plan Layout",
    () => layoutRow(inherited.plan, "Feed (ESN)").includes("get-page"), () => ({ widgets: widgets(inherited) }));
  check("base tabs: the inherited Feed has exactly one gated checklist row, naming the component and the settings guide",
    () => feedRows(inherited).length === 1 && feedRows(inherited)[0].vk?.type === "feature" && feedRows(inherited)[0].vk?.ftype === "crt.Feed"
      && feedRows(inherited)[0].label.includes("page-modification-standard-components"), () => feedRows(inherited));
  check("base tabs: other base containers the page does not touch stay out of the plan",
    () => !widgets(inherited).includes("Duplicates") && !widgets(inherited).includes("Timeline"), () => widgets(inherited));

  const typed = migrate({ typedPages: [{ schema: "XServicePage", type: "Service" }],
    typedPageSchemas: { XServicePage: { entity: "X", seed: SEED, schemas: [{ pkg: "P", body: page() }] } } });
  check("base tabs: a typed page that inherits the Feed tab has its own gated row",
    () => feedRows(typed).some((row) => row.pageKey?.startsWith("typed:")), () => feedRows(typed));
  check("base tabs: a typed page that inherits the Feed tab has the Feed in its own plan Layout",
    () => layoutRow(subPage(typed.plan, "Typed form: XServicePage"), "Feed (ESN)").includes("get-page"), () => subPage(typed.plan, "Typed form: XServicePage"));
  const child = migrate({ schemas: [{ pkg: "P", body: `define("XPage",[],function(){return{entitySchemaName:"X",
      details:{"Lines":{"schemaName":"LineDetail","entitySchemaName":"Line","filter":{"detailColumn":"X","masterColumn":"Id"}}},
      diff:[{operation:"insert",name:"LinesTab",parentName:"Tabs",propertyName:"tabs",values:{items:[]}},
        {operation:"insert",name:"Lines",parentName:"LinesTab",propertyName:"items",values:{itemType:2}}]};});` }],
    childPageSchemas: { Line: { entity: "Line", editPage: "LinePage", seed: SEED, schemas: [{ pkg: "P", body: page({ entity: "Line" }) }], entityColumns: { Name: "Text" } } } });
  check("base tabs: a child edit page that inherits the Feed tab has its own gated row",
    () => feedRows(child).some((row) => row.pageKey?.startsWith("child:")), () => ({ rows: feedRows(child), blocks: child.structure }));

  check("base tabs: a child edit page that inherits the Feed tab has the Feed in its own plan Layout",
    () => layoutRow(subPage(child.plan, "Child page: Line"), "Feed (ESN)").includes("get-page"), () => subPage(child.plan, "Child page: Line"));

  // ---- a Feed on another tab ----
  const moved = { diff: `{operation:"insert",name:"OwnTab",parentName:"Tabs",propertyName:"tabs",values:{items:[]}},
      {operation:"move",name:"ESNFeedContainer",parentName:"OwnTab",propertyName:"items"}` };
  const movedAway = migrate({}, { ...moved, methods: "getEsnTabVisible:function(){return false;}" });
  check("base tabs: a feed container moved to another tab stays in the plan when the page switches off only the Feed tab",
    () => widgets(movedAway).includes("Feed (ESN)") && feedRows(movedAway).length === 1, () => ({ widgets: widgets(movedAway), rows: feedRows(movedAway) }));

  // ---- a Feed Classic does not show ----
  const HIDDEN = {
    "removes the tab": { diff: `{operation:"remove",name:"ESNTab"}` },
    "removes the feed container": { diff: `{operation:"remove",name:"ESNFeedContainer"}` },
    "hides the tab": { diff: `{operation:"merge",name:"ESNTab",values:{visible:false}}` },
    "hides the container of all tabs": { diff: `{operation:"merge",name:"Tabs",values:{visible:false}}` },
    "returns false from the tab's visibility method": { methods: "getEsnTabVisible:function(){return false;}" },
    "empties the tab's visibility method": { methods: "getEsnTabVisible:Terrasoft.emptyFn" },
    "removes the feed module": { diff: `{operation:"remove",name:"ESNFeed"}` },
    "hides the feed module": { diff: `{operation:"merge",name:"ESNFeed",values:{visible:false}}` },
    "takes the tab out of the tab collection": { methods: `initTabs:function(){this.callParent(arguments);var tabs=this.get("TabsCollection");tabs.removeByKey("ESNTab");}` },
    "takes the tab out of the collection it reads in place": { methods: `initTabs:function(){this.callParent(arguments);this.get("TabsCollection").removeByKey("ESNTab");}` },
  };
  for (const [how, own] of Object.entries(HIDDEN)) {
    const r = migrate({}, own);
    check(`base tabs: a page whose own code ${how} has no Feed row`,
      () => !widgets(r).includes("Feed (ESN)") && feedRows(r).length === 0, () => ({ widgets: widgets(r), rows: feedRows(r) }));
  }
  const conditional = migrate({}, { methods: `getEsnTabVisible:function(){return this.get("IsPublic");}` });
  check("base tabs: a visibility method that decides at run time keeps the Feed row",
    () => feedRows(conditional).length === 1, () => feedRows(conditional));
  const KEPT = {
    "takes the Feed tab out only under a condition": `initTabs:function(){this.callParent(arguments);if(this.get("IsClosed")){this.get("TabsCollection").removeByKey("ESNTab");}}`,
    "may leave before it takes the Feed tab out": `initTabs:function(){this.callParent(arguments);if(!this.get("IsClosed")){return;}this.get("TabsCollection").removeByKey("ESNTab");}`,
    "takes another tab out": `initTabs:function(){this.callParent(arguments);this.get("TabsCollection").removeByKey("HistoryTab");}`,
  };
  for (const [how, methods] of Object.entries(KEPT)) {
    const r = migrate({}, { methods });
    check(`base tabs: a page that ${how} keeps the Feed row`, () => feedRows(r).length === 1, () => feedRows(r));
  }
  const takenOut = `initTabs:function(){this.callParent(arguments);this.get("TabsCollection").removeByKey("ESNTab");}`;
  const layered = (top) => migrate({ schemas: [{ pkg: "P", body: page({ methods: takenOut }) }, { pkg: "Q", body: page({ methods: top }) }] });
  check("base tabs: a tab one layer takes out stays out when the layer above calls it",
    () => feedRows(layered("initTabs:function(){this.callParent(arguments);this.x();}")).length === 0);
  check("base tabs: a tab one layer takes out is back when the layer above replaces the method",
    () => feedRows(layered("initTabs:function(){this.x();}")).length === 1);
  const movedOut = migrate({}, { ...moved, methods: takenOut });
  check("base tabs: a feed moved to another tab stays in the plan when the page takes the Feed tab out",
    () => feedRows(movedOut).length === 1, () => feedRows(movedOut));

  // ---- the region the plan names ----
  const regionOfRow = (r, what) => layoutRow(r.plan, what).split("|")[1]?.trim();
  check("base tabs: the plan places the Feed on its own tab", () => regionOfRow(inherited, "Feed (ESN)") === "Tab · Feed", () => layoutRow(inherited.plan, "Feed (ESN)"));
  check("base tabs: the plan places a moved Feed on the tab it was moved to", () => regionOfRow(movedAway, "Feed (ESN)") === "Tab · OwnTab", () => layoutRow(movedAway.plan, "Feed (ESN)"));

  const touched = migrate({}, { diff: `{operation:"merge",name:"ESNTab",values:{order:2}}` });
  check("base tabs: a page that edits the Feed tab has one Feed row, not two",
    () => widgets(touched).filter((w) => w === "Feed (ESN)").length === 1 && feedRows(touched).length === 1, () => feedRows(touched));

  // ---- only the built page closes the row ----
  const FEED = { name: "Feed", type: "crt.Feed" };
  const builtWith = (items, extra = {}) => ({ pages: { main: { parentSchemaName: docPlanMeta.formTemplate, entitySchemaName: "X",
    viewConfig: { name: "Main", type: "crt.FlexContainer", items: [{ name: "Name", type: "crt.Input" }, ...items] } } }, ...extra });
  const verdict = (built) => renderVerify(inherited, {}, built).rows.find((row) => row.vkType === "feature" && row.deliverable.includes("crt.Feed"));
  // A row a filed record can close shows that the records below are read, so the Feed row stays open for its own reason.
  const byRecord = rowsOf(inherited).find((row) => row.vk?.type === "evidence");
  const filed = Object.fromEntries([byRecord?.vk.id, feedRows(inherited)[0]?.id, `main#${FEED_ROW}`].filter(Boolean)
    .map((id) => [id, { referencePage: "XPage", components: ["crt.Feed"], notes: "the record page carries the feed" }]));
  const judged = Object.fromEntries(Object.keys(filed).map((id) => [id, { convincing: true, why: "the record page carries the feed" }]));
  const withRecords = builtWith([], { evidence: filed, judge: judged });
  const claimed = verdict(withRecords);
  const recordRow = (built) => renderVerify(inherited, {}, built).rows.find((row) => row.vkType === "evidence" && row.id === byRecord?.vk.id);
  check("base tabs: the filed records are read: the same record closes a row that asks for no component",
    () => recordRow(withRecords)?.outcome === "ok" && recordRow(builtWith([]))?.outcome === "unverified", () => [recordRow(withRecords), recordRow(builtWith([]))]);
  check("base tabs: a built page without `crt.Feed` reads MISSING, whatever records are filed and judged convincing",
    () => claimed?.outcome === "missing", () => claimed);
  check("base tabs: a built page with `crt.Feed` closes the row", () => verdict(builtWith([FEED]))?.outcome === "ok", () => verdict(builtWith([FEED])));

  const DECLINED = { deliverableStatus: { [`main#${FEED_ROW}`]: { status: "wont-do", decision: "D4" } } };
  const asksForFeed = (res) => res.rows.filter((row) => ["missing", "unverified"].includes(row.outcome) && /crt\.Feed/.test(`${row.deliverable} ${row.evidence}`));
  const withoutFeed = renderVerify(inherited, {}, builtWith([]));
  check("base tabs: a missing Feed is asked for by its gated row only", () => asksForFeed(withoutFeed).length === 1
    && asksForFeed(withoutFeed)[0].vkType === "feature", () => asksForFeed(withoutFeed));
  const withDecision = renderVerify(inherited, DECLINED, builtWith([]));
  check("base tabs: no row waits for a Feed the user decided not to build", () => asksForFeed(withDecision).length === 0, () => asksForFeed(withDecision));
  const layoutOf = (r, region) => rowsOf(r).find((row) => row.deliverableId === `layout:${region}`);
  check("base tabs: a tab that holds only the Feed leaves nothing to confirm by hand",
    () => !!layoutOf(inherited, "Tab · Feed")?.info && layoutOf(inherited, "Tab · Feed").label.includes("Feed (ESN)"), () => rowsOf(inherited));
  const withCase = migrate({ seed: [...SEED, DCM_BASE], signals: { ...FULL_SIGNALS, dcm: { resolved: true, present: true } } });
  check("base tabs: the Header of a page with a case is checked for the case progress bar",
    () => !layoutOf(withCase, "Header")?.info && layoutOf(withCase, "Header")?.vk?.widgets.join() === "crt.EntityStageProgressBar", () => layoutOf(withCase, "Header"));

  // ---- a Feed that is not on the page reaches the result report ----
  const section = (md, n) => md.split(/^(?=## )/m).find((s) => s.startsWith(`## ${n}. `)) || "";
  const missing = renderFinalReport({ result: inherited, verifyRes: renderVerify(inherited, {}, builtWith([])),
    set: { tasks: [], planVersion: inherited.planVersion } }).markdown;
  check("base tabs: the result report lists a Feed that is not on the built page as missing",
    () => section(missing, 3).split("\n").some((l) => l.includes("crt.Feed") && l.includes("MISSING")), () => section(missing, 3));
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "base-tabs-"));
  try {
    fs.writeFileSync(path.join(folder, "decisions.md"), "# Decisions\n\n## D4 — No Feed on this page\n");
    const reason = "the user declined the Feed (D4)";
    const task = { id: "coverage", file: "coverage.md", group: "Coverage", pageKey: "main", status: "done", kind: "build", notes: "",
      rows: [{ label: feedRows(inherited)[0]?.label, outcomeKind: "wont-do", outcome: `wont-do — ${reason}`, outcomeReason: reason, na: null }] };
    const declined = renderFinalReport({ result: inherited, verifyRes: withDecision,
      set: { tasks: [task], planVersion: inherited.planVersion }, dir: path.join(folder, "build-tasks") }).markdown;
    check("base tabs: the result report lists a Feed the user declined, with the decision",
      () => section(declined, 2).includes("crt.Feed") && section(declined, 2).includes("**D4** — No Feed on this page"), () => section(declined, 2));
    check("base tabs: the result report has no open Feed row once the user declined it",
      () => !/crt\.Feed.*(MISSING|verify)|(MISSING|verify).*crt\.Feed/.test(section(declined, 3)), () => section(declined, 3));
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }

  // ---- the Timeline tab, whose visibility the page cannot tell ----
  const report = (r, built = null) => renderFinalReport({ result: r, built, verifyRes: { rows: [] }, set: { tasks: [], planVersion: r.planVersion } }).markdown;
  const TIMELINE = /Timeline.*not migrated|not migrated.*Timeline/i;
  check("base tabs: the plan names the inherited Timeline tab as not migrated, with when Classic shows it",
    () => inherited.plan.split("\n").some((l) => TIMELINE.test(l) && /timeline is set up/.test(l)), () => inherited.changeSet.baseTabsNotMigrated);
  check("base tabs: the result report names the inherited Timeline tab, per page",
    () => report(child).split("\n").filter((l) => /^- .*Timeline/.test(l)).length === 2, () => report(child).split("\n").filter((l) => /Timeline/.test(l)));
  check("base tabs: the Timeline tab adds no gated row and no open decision",
    () => !rowsOf(inherited).some((row) => /Timeline/.test(row.label)) && !inherited.changeSet.needsDecision.some((n) => n.item === "Timeline"));
  const noTimeline = migrate({}, { diff: `{operation:"remove",name:"TimelineTab"}` });
  check("base tabs: a page that removes the Timeline tab is not told about it",
    () => !TIMELINE.test(noTimeline.plan) && !/Timeline/.test(report(noTimeline)), () => noTimeline.changeSet.baseTabsNotMigrated);
  const placedTimeline = migrate({}, { diff: `{operation:"merge",name:"TimelineTab",values:{order:1}}` });
  check("base tabs: a page that edits the Timeline tab still builds it, and does not list it as not migrated",
    () => widgets(placedTimeline).includes("Timeline") && !(placedTimeline.changeSet.baseTabsNotMigrated || []).length,
    () => ({ widgets: widgets(placedTimeline), left: placedTimeline.changeSet.baseTabsNotMigrated }));
  check("base tabs: the plan tells the builder to add an edited Timeline tab, on its own tab",
    () => regionOfRow(placedTimeline, "Timeline") === "Tab · Timeline" && /⚠ ADD/.test(layoutRow(placedTimeline.plan, "Timeline"))
      && !/provided by the Freedom template/.test(layoutRow(placedTimeline.plan, "Timeline")), () => layoutRow(placedTimeline.plan, "Timeline"));
  const tabWith = (...items) => ({ name: "TimelineTab", type: "crt.TabContainer", caption: "Timeline", items });
  const timelineVerdict = (...items) => renderVerify(placedTimeline, {}, builtWith(items)).rows.find((row) => row.deliverable.startsWith("Tab · Timeline"));
  const TIMELINE_OP = { name: "Timeline", type: "crt.Timeline" };
  check("base tabs: `--verify` reports an edited Timeline tab whose component is not on the built page",
    () => [timelineVerdict(), timelineVerdict(tabWith())].every((row) => row?.outcome === "unverified"), () => [timelineVerdict(), timelineVerdict(tabWith())]);
  const timelineDeclined = renderVerify(placedTimeline, { deliverableStatus: { "main#layout:Tab · Timeline": { status: "wont-do", decision: "D5" } } }, builtWith([]));
  check("base tabs: a decision not to build an edited Timeline tab leaves no row waiting for it",
    () => !timelineDeclined.rows.some((row) => ["missing", "unverified"].includes(row.outcome) && /Timeline/.test(`${row.deliverable} ${row.evidence}`)),
    () => timelineDeclined.rows.filter((row) => /Timeline/.test(row.deliverable)));
  check("base tabs: `--verify` confirms an edited Timeline tab from the built page",
    () => timelineVerdict(tabWith(TIMELINE_OP))?.outcome === "ok", () => timelineVerdict(tabWith(TIMELINE_OP)));
  check("base tabs: the result report does not call a Timeline that is on the built page not migrated",
    () => !/Timeline/.test(report(inherited, builtWith([TIMELINE_OP]))) && TIMELINE.test(report(inherited, builtWith([]))),
    () => report(inherited, builtWith([TIMELINE_OP])));
  const hiddenTimeline = migrate({}, { diff: `{operation:"merge",name:"TimelineTab",values:{visible:false}}` });
  check("base tabs: a page that hides the Timeline tab neither builds it nor lists it as not migrated",
    () => !widgets(hiddenTimeline).includes("Timeline") && hiddenTimeline.changeSet.baseTabsNotMigrated.length === 0,
    () => ({ widgets: widgets(hiddenTimeline), left: hiddenTimeline.changeSet.baseTabsNotMigrated }));
  const hiddenTabs = migrate({}, { diff: `{operation:"merge",name:"Tabs",values:{visible:false}}` });
  check("base tabs: a page that hides the container of all tabs is not told about the Timeline tab",
    () => hiddenTabs.changeSet.baseTabsNotMigrated.length === 0, () => hiddenTabs.changeSet.baseTabsNotMigrated);
  const editedTabs = migrate({}, { diff: `{operation:"merge",name:"Tabs",values:{visible:true}}` });
  check("base tabs: an edit of the container all tabs share does not count as an edit of the Timeline tab",
    () => !widgets(editedTabs).includes("Timeline") && editedTabs.changeSet.baseTabsNotMigrated.length === 1,
    () => ({ widgets: widgets(editedTabs), left: editedTabs.changeSet.baseTabsNotMigrated }));

  // ---- a case module the page only edits ----
  const noCase = migrate({ seed: [...SEED, DCM_BASE], signals: { ...FULL_SIGNALS, dcm: { resolved: true, present: false } } },
    { diff: `{operation:"merge",name:"DcmActionsDashboardModule",values:{visible:false}}` });
  check("base tabs: an edit of the inherited case module adds no case widgets when the object has no case",
    () => !widgets(noCase).some((w) => /progress bar|next steps/i.test(w)), () => widgets(noCase));
}
