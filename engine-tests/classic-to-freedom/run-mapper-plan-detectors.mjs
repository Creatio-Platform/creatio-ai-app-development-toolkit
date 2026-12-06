// PLAN-TIME DETECTORS. The build-time questions the Classic source already shows are raised by the engine with the
// plan: dashboards a card loads inside itself and who may see each, a number taken in the browser, methods nothing runs,
// the multi-currency amount control, values set on a copy, a reload the card asks of its opener, and an existing Freedom
// page a child list reuses. The fixture `fixtures/plan-detectors/UsrLicencePage.js` is one card that shows all of them;
// `after-approval-classification.json` classifies the decisions a real run took after its plan was approved, and the
// last checks hold the detectors to that classification.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import path from "node:path";
import { parseSchema, mergeHierarchy } from "../../skills/classic-to-freedom-migration/engine/engine.mjs";
import { planSignalsOf, detectorQuestions, cardDashboardsOf, dashboardAudienceIssues }
  from "../../skills/classic-to-freedom-migration/engine/plan-detectors.mjs";
import { planQuestionsOf, DETECTOR_PREFIXES } from "../../skills/classic-to-freedom-migration/engine/plan-questions.mjs";
import { sharedDashboardQuestions } from "../../skills/classic-to-freedom-migration/engine/migrate.mjs";

const USER = (q) => ({ decidedBy: "user", quote: q });

export function runPlanDetectorChecks({ check, runMigration, CLEAN_SEED, FULL_PLANMETA, FULL_SIGNALS, FIX }) {
  const dir = path.join(FIX, "plan-detectors");
  const body = fs.readFileSync(path.join(dir, "UsrLicencePage.js"), "utf8");
  const classification = JSON.parse(fs.readFileSync(path.join(dir, "after-approval-classification.json"), "utf8")).decisions;
  const eff = mergeHierarchy([parseSchema(body, "UsrPkg")]);
  const signals = planSignalsOf(eff, eff.methods);

  // The page facts.
  check("plan detectors: the facts of the card — the dashboards module it loads from a method, the multi-currency mixin, the copy hook and the opener message",
    () => signals.dashboardModules.join() === "SectionDashboardsModule" && signals.multiCurrency.join() === "MultiCurrencyEditUtilities"
      && signals.copyHooks.join() === "setCopyColumnValues" && signals.openerMessages.join() === "UsrReloadOpener",
    () => signals);
  check("plan detectors: a method records the module it loads by name, and a module passed in a variable is no name",
    () => eff.methods.find((m) => m.name === "usrLoadDashboards")?.facts?.loadsModules?.join() === "SectionDashboardsModule"
      && !eff.methods.find((m) => m.name === "loadModule")?.facts?.loadsModules,
    () => eff.methods.map((m) => [m.name, m.facts?.loadsModules]));
  const declared = planSignalsOf({ components: [{ moduleName: "DashboardsModule" }, { schemaName: "SectionActionsDashboard" },
    { schemaName: "UsrDashboardModule", fromTemplate: true }] }, [
    { name: "onSaved", facts: { publishes: ["CardModuleResponse"] } }, { name: "usrX", facts: { loadsModules: ["UsrChartModule"] } }]);
  check("plan detectors: a declared dashboards module counts; the actions dashboard, a template's module, another module and the standard save answer do not",
    () => declared.dashboardModules.join() === "DashboardsModule" && declared.openerMessages.length === 0,
    () => declared);
  check("plan detectors: a page with none of the facts gets empty lists",
    () => { const s = planSignalsOf({}, []); return Object.values(s).every((v) => Array.isArray(v) && v.length === 0); });

  // The run: every detector of the card raises its question; the dashboards are a gap until discovery records them.
  const behaviourIndex = { usrExtendSupport: { trigger: "none", whatItDoes: "Moves the support end date to the licence end date.", useCase: "Support coverage." } };
  const manifest = (extra = {}) => ({ entity: "UsrLicence", targetPackage: "UsrPkg", seed: CLEAN_SEED, schemas: [{ pkg: "UsrPkg", body }],
    planMeta: FULL_PLANMETA, signals: FULL_SIGNALS, behaviourIndex, ...extra });
  const unread = runMigration(manifest());
  check("plan detectors: a card that loads a dashboards module with no record of them is a plan gap naming the module and the manifest key",
    () => unread.planQuestions.issues.some((x) => x.key === "card-dashboards:main" && /loads `SectionDashboardsModule`/.test(x.problem)
      && /manifest\.cardDashboards\["main"\]/.test(x.problem))
      && /\| `main` \| — \| `SectionDashboardsModule` \| ⛔ not read yet/.test(unread.plan),
    () => [unread.planQuestions.issues, unread.plan.split("\n").filter((l) => /Dashboards shown|not read yet/.test(l))]);
  const dashboards = { main: { items: [{ id: "d1", caption: "Renewals", rights: false }, { id: "d2", caption: "Margins", rights: "Finance managers only" }] } };
  const read = runMigration(manifest({ cardDashboards: dashboards }));
  const q = (id) => read.planQuestions.questions.find((x) => x.id === id);
  check("plan detectors: the card raises one question per detector, each open until the user answers",
    () => ["card-dashboards:main", "dashboard-rights:d1", "dashboard-rights:d2", "numbering:main", "no-trigger:main",
      "multi-currency:main", "copy-values:main", "opener-refresh:main"].every((id) => read.planQuestions.open.includes(id))
      && read.planQuestions.issues.length === 0,
    () => [read.planQuestions.open, read.planQuestions.issues]);
  check("plan detectors: every dashboard shown in the card is asked who may see it — also one Classic shows to everyone",
    () => /no access rights of its own/.test(q("dashboard-rights:d1")?.question) && /Finance managers only/.test(q("dashboard-rights:d2")?.question)
      && q("dashboard-rights:d1").kind === "access-rights" && q("dashboard-rights:d1").pages.join() === "main"
      && /widgets on this page that show only this record's data/.test(q("card-dashboards:main")?.question),
    () => [q("dashboard-rights:d1"), q("dashboard-rights:d2"), q("card-dashboards:main")]);
  check("plan detectors: the plan lists each dashboard shown in the card as a row with its Classic audience and its questions",
    () => /### Dashboards shown inside pages/.test(read.plan)
      && read.plan.split("\n").some((l) => l.startsWith("| `main` | Renewals (`d1`) | `SectionDashboardsModule` | everyone who opens the page |")
        && l.includes("`dashboard-rights:d1`"))
      && read.plan.split("\n").some((l) => l.startsWith("| `main` | Margins (`d2`)") && l.includes("Finance managers only")),
    () => read.plan.split("\n").filter((l) => l.startsWith("| `main` |")));
  check("plan detectors: the numbering question asks the server step with its compile and restart, and what a copy gets",
    () => /UsrLicenceLastNumber/.test(q("numbering:main")?.question) && /compile of the package/.test(q("numbering:main").question)
      && /restart of the stand/.test(q("numbering:main").question) && /copied record/.test(q("numbering:main").question),
    () => q("numbering:main"));
  check("plan detectors: the methods the behaviour analysis found nothing runs are one question, named",
    () => /`usrExtendSupport`/.test(q("no-trigger:main")?.question) && !/usrTakeNumber/.test(q("no-trigger:main").question),
    () => q("no-trigger:main"));
  check("plan detectors: a cardDashboards record changes the plan version; an answer does not",
    () => read.planVersion !== unread.planVersion
      && runMigration(manifest({ cardDashboards: dashboards, planQuestions: [{ id: "dashboard-rights:d1", answer: "D1" }] }), { decisionsOptional: true }).planVersion === read.planVersion,
    () => [read.planVersion, unread.planVersion]);

  // Discovery's record of the dashboards.
  const pages = [{ pageKey: "main", label: "Licence form page", signals }];
  const issues = (cardDashboards) => cardDashboardsOf(pages, { cardDashboards }).issues.map((x) => `${x.key}: ${x.problem}`);
  const cardQuestions = cardDashboardsOf(pages, { cardDashboards: dashboards }).questions;
  check("plan detectors: a recorded dashboard needs its id and its rights; a record for a page that loads none is named",
    () => /card-dashboards:main#0: needs the dashboard's `id`/.test(issues({ main: { items: [{ caption: "X", rights: false }] } }).join())
      && /card-dashboards:main#0: needs `rights`/.test(issues({ main: { items: [{ id: "d1" }] } }).join())
      && /card-dashboards:child:X: names a page that loads no dashboards module/.test(issues({ main: { items: [] }, "child:X": { items: [] } }).join())
      && /must be an object keyed by page key/.test(issues([]).join())
      && issues({ main: { items: [] } }).length === 0,
    () => issues({ main: { items: [{ id: "d1" }] } }));
  check("plan detectors: a page that shows no dashboard (`items: []`) raises no dashboard question and no row",
    () => { const r = cardDashboardsOf(pages, { cardDashboards: { main: { items: [] } } }); return r.questions.length === 0 && r.rows.length === 0 && r.issues.length === 0; });
  check("plan detectors: dropping a dashboard's rights is never the orchestrator's own answer",
    () => {
      const r = planQuestionsOf({ entries: [{ id: "dashboard-rights:d1", answer: "D5" }], derived: cardQuestions,
        opts: { decisions: new Map([["D5", "Shown to everyone"]]), decisionProvenance: { D5: { decidedBy: "orchestrator", quote: "" } } } });
      return r.issues.some((x) => x.key === "dashboard-rights:d1" && /not the user's own answer/.test(x.problem));
    });
  check("plan detectors: the user's own answer closes a dashboard's rights question",
    () => {
      const r = planQuestionsOf({ entries: [{ id: "dashboard-rights:d1", answer: "D5" }], derived: cardQuestions,
        opts: { decisions: new Map([["D5", "Shown to everyone"]]), decisionProvenance: { D5: USER("everyone") } } });
      return !r.open.includes("dashboard-rights:d1") && r.issues.length === 0;
    });
  check("plan detectors: one rights question raised for the list page and for a card is one question, asked for both pages",
    () => {
      const r = planQuestionsOf({ derived: [{ id: "dashboard-rights:d1", kind: "access-rights", question: "list?", pages: ["list"] },
        ...cardQuestions], opts: { decisionsOptional: true } });
      const shared = r.questions.filter((x) => x.id === "dashboard-rights:d1");
      return shared.length === 1 && shared[0].pages.join() === "list,main" && shared[0].question === "list?";
    });
  check("plan detectors: an entry under a detector's prefix the engine did not raise is named, not added",
    () => /names `child:Nope`, which is no page that takes a number when it opens/.test(
      planQuestionsOf({ entries: [{ id: "numbering:child:Nope", answer: "D1" }], opts: { decisionsOptional: true } }).issues[0]?.problem),
    () => planQuestionsOf({ entries: [{ id: "numbering:child:Nope", answer: "D1" }], opts: { decisionsOptional: true } }).issues);

  // A reused Freedom page.
  const reused = [{ entity: "UsrSite", via: "Websites", reuseFreedomPage: "UsrSites_FormPage", editPage: "UsrSitePage", pageKey: "child:UsrSite" }];
  const [withDirectives] = detectorQuestions({ reused, directives: [{ id: "D2" }] });
  const [noDirectives] = detectorQuestions({ reused: [{ entity: "UsrSite", reuseFreedomPage: "UsrSites_FormPage", pageKey: "child:UsrSite" }] });
  check("plan detectors: a child list that opens an existing Freedom page asks what is reconciled onto it, and whether the run's directives apply to it",
    () => withDirectives.id === "reused-page:child:UsrSite" && withDirectives.kind === "reused-page"
      && /from the list "Websites"/.test(withDirectives.question) && /`UsrSites_FormPage`/.test(withDirectives.question)
      && /`UsrSitePage`/.test(withDirectives.question) && /directives \(D2\)/.test(withDirectives.question)
      && noDirectives.id === "reused-page:child:UsrSite" && !/directives/.test(noDirectives.question) && /the Classic page/.test(noDirectives.question),
    () => [withDirectives, noDirectives]);
  const WIRE = { entity: "Par", targetPackage: "TgtPkg", seed: CLEAN_SEED, planMeta: FULL_PLANMETA, signals: FULL_SIGNALS,
    schemas: [{ pkg: "P", body: 'define("P",[],function(){return{entitySchemaName:"Par",details:{WR:{schemaName:"WRDetail",entitySchemaName:"WRE",filter:{detailColumn:"M",masterColumn:"Id"}}},'
      + 'diff:[{operation:"insert",name:"T",parentName:"Tabs",propertyName:"tabs",values:{itemType:15}},{operation:"insert",name:"WR",parentName:"T",propertyName:"items",values:{itemType:2}}]};});' }],
    detailSchemas: { WRDetail: { entity: "WRE", reuseFreedomPage: "WRE_FormPage" } } };
  const wire = runMigration(WIRE);
  check("plan detectors: the run raises the reused-page question for the related list that reuses a Freedom page",
    () => wire.planQuestions.open.some((id) => id.startsWith("reused-page:") && /WRE/.test(id)),
    () => wire.planQuestions.open);

  // A card opened from a related list, and a quick-add mini page: their facts reach the plan through the fold.
  const CHILD = { entity: "UsrAccount", targetPackage: "UsrPkg", seed: CLEAN_SEED, planMeta: FULL_PLANMETA, signals: FULL_SIGNALS,
    schemas: [{ pkg: "P", body: 'define("P",[],function(){return{entitySchemaName:"UsrAccount",details:{Lic:{schemaName:"LicDetail",entitySchemaName:"UsrLicence",filter:{detailColumn:"UsrAccount",masterColumn:"Id"}}},'
      + 'diff:[{operation:"insert",name:"T",parentName:"Tabs",propertyName:"tabs",values:{itemType:15}},{operation:"insert",name:"Lic",parentName:"T",propertyName:"items",values:{itemType:2}}]};});' }],
    detailSchemas: { LicDetail: { entity: "UsrLicence", editPage: "UsrLicencePage" } },
    childPageSchemas: { UsrLicencePage: { entity: "UsrLicence", seed: CLEAN_SEED, schemas: [{ pkg: "UsrPkg", body }] } },
    behaviourIndex: { "UsrLicencePage::usrExtendSupport": behaviourIndex.usrExtendSupport } };
  const childUnread = runMigration(CHILD);
  const childKey = childUnread.planQuestions.issues.find((x) => x.key.startsWith("card-dashboards:"))?.key.slice("card-dashboards:".length);
  check("plan detectors: a child card that loads a dashboards module is a plan gap and an unread row under its own page key",
    () => childKey === "child:UsrLicence" && childUnread.plan.split("\n").some((l) => l.startsWith("| `child:UsrLicence` | — | `SectionDashboardsModule` | ⛔ not read yet")),
    () => [childUnread.planQuestions.issues, childUnread.plan.split("\n").filter((l) => /Dashboards shown|not read yet/.test(l))]);
  const childRead = runMigration({ ...CHILD, cardDashboards: { "child:UsrLicence": dashboards.main } });
  const childQ = (id) => childRead.planQuestions.questions.find((x) => x.id === id);
  check("plan detectors: the child card's dashboards, rights and page facts are asked for the child's page key",
    () => childQ("dashboard-rights:d1")?.pages.join() === "child:UsrLicence" && childQ("card-dashboards:child:UsrLicence")
      && ["no-trigger:child:UsrLicence", "multi-currency:child:UsrLicence", "copy-values:child:UsrLicence", "opener-refresh:child:UsrLicence",
        "numbering:child:UsrLicence"].every((id) => childRead.planQuestions.open.includes(id))
      && childRead.planQuestions.issues.length === 0,
    () => [childRead.planQuestions.open, childRead.planQuestions.issues]);
  const miniBody = 'define("UsrLicenceMiniPage",[],function(){return{entitySchemaName:"UsrLicence",diff:[{operation:"insert",name:"QF",'
    + 'parentName:"ProfileContainer",propertyName:"items",values:{bindTo:"UsrName"}}],methods:{onSaved:function(){'
    + 'this.callParent(arguments);this.sandbox.publish("UsrReloadOpener");}}};});';
  const withMini = runMigration({ ...manifest({ cardDashboards: dashboards }), addRecordMiniPage: { schema: "UsrLicenceMiniPage" },
    miniPageSchemas: { UsrLicenceMiniPage: { schemas: [{ pkg: "UsrPkg", body: miniBody }], seed: CLEAN_SEED } } });
  check("plan detectors: a mini page's facts reach the plan under its own page key",
    () => withMini.planQuestions.open.some((id) => id.startsWith("opener-refresh:mini")) && withMini.planQuestions.open.includes("opener-refresh:main"),
    () => withMini.planQuestions.open);

  const TYPED = { ...manifest({ cardDashboards: { ...dashboards, "typed:UsrLicenceTypePage": { items: [{ id: "d3", caption: "Usage", rights: true }] } } }),
    typedPages: [{ schema: "UsrLicenceTypePage", type: "Cloud" }],
    typedPageSchemas: { UsrLicenceTypePage: { entity: "UsrLicence", seed: CLEAN_SEED,
      schemas: [{ pkg: "UsrPkg", body: body.replace('define("UsrLicencePage"', 'define("UsrLicenceTypePage"') }] } } };
  const typed = runMigration(TYPED);
  check("plan detectors: a typed page's dashboards and facts reach the plan under its own page key",
    () => typed.planQuestions.questions.find((x) => x.id === "dashboard-rights:d3")?.pages.join() === "typed:UsrLicenceTypePage"
      && typed.planQuestions.open.includes("card-dashboards:typed:UsrLicenceTypePage") && typed.planQuestions.open.includes("copy-values:typed:UsrLicenceTypePage"),
    () => [typed.planQuestions.open, typed.planQuestions.issues]);
  check("plan detectors: a card dashboard recorded with `skip` is still asked who may see it",
    () => cardDashboardsOf(pages, { cardDashboards: { main: { items: [{ id: "d9", caption: "X", rights: "Sales", skip: true }] } } })
      .questions.some((x) => x.id === "dashboard-rights:d9"));

  // The numbering question names the counter only, and two raises of one id must agree.
  const [numbered] = detectorQuestions({ counters: [{ pageKey: "main", label: "Licence form page", targets: ["UsrLicenceLastNumber"] }] });
  check("plan detectors: the numbering question names the counter it was given, not the page's other writes",
    () => /\(`UsrLicenceLastNumber`\)/.test(numbered.question) && !/UsrOther/.test(numbered.question)
      && /\(`UsrLicenceLastNumber`\)/.test(q("numbering:main")?.question),
    () => [numbered.question, q("numbering:main")?.question]);
  check("plan detectors: one id raised as two different kinds is named, not merged",
    () => planQuestionsOf({ derived: [{ id: "x:1", kind: "behaviour", question: "?", pages: ["main"] }, { id: "x:1", kind: "access-rights", question: "?", pages: ["list"] }],
      opts: { decisionsOptional: true } }).issues.some((x) => x.key === "x:1" && /raised as `behaviour` and as `access-rights`/.test(x.problem)));
  const sectionAndCard = (rights) => runMigration(manifest({ cardDashboards: dashboards,
    signals: { ...FULL_SIGNALS, dashboards: { resolved: true, present: true, items: [{ id: "d2", caption: "Margins", rights }] } } }));
  check("plan detectors: a dashboard recorded on the list page and in a card with different audiences is a gap; the same audience is none",
    () => sectionAndCard("Everyone in sales").planQuestions.issues.some((x) => x.key === "dashboard-rights:d2" && /one dashboard has one audience/.test(x.problem))
      && !sectionAndCard("Finance managers only").planQuestions.issues.some((x) => x.key === "dashboard-rights:d2"),
    () => sectionAndCard("Everyone in sales").planQuestions.issues);
  const listAndCard = runMigration(manifest({ cardDashboards: dashboards,
    signals: { ...FULL_SIGNALS, dashboards: { resolved: true, present: true, items: [{ id: "d1", caption: "Renewals", rights: false }] } } }));
  const shared = listAndCard.planQuestions.questions.filter((x) => x.id === "dashboard-rights:d1");
  check("plan detectors: a dashboard everyone sees, recorded on the list page and in a card, is one question in the card's wording with no audience gap",
    () => shared.length === 1 && /no access rights of its own/.test(shared[0].question)
      && !listAndCard.planQuestions.issues.some((x) => x.key === "dashboard-rights:d1"),
    () => [shared, listAndCard.planQuestions.issues]);
  const both = sharedDashboardQuestions(cardDashboardsOf(pages, { cardDashboards: dashboards }).questions, [{ id: "d1" }], ["list"]);
  check("plan detectors: the card's rights question for a dashboard the list page shows too names the list page, and says the answer holds for both",
    () => both.find((x) => x.id === "dashboard-rights:d1")?.pages.join() === "main,list"
      && /the answer holds for both/.test(both.find((x) => x.id === "dashboard-rights:d1").question)
      && both.find((x) => x.id === "dashboard-rights:d2")?.pages.join() === "main"
      && both.find((x) => x.id === "card-dashboards:main")?.pages.join() === "main",
    () => both);

  // One dashboard has one audience across every record of it, and a list-page dashboard left in Classic is not shared.
  const twoCards = dashboardAudienceIssues([], [{ pageKey: "main", id: "d5", rights: "Sales" }, { pageKey: "child:UsrLicence", id: "d5", rights: false }]);
  check("plan detectors: one dashboard recorded in two cards with different audiences is a gap naming both records; the same audience is none",
    () => twoCards.length === 1 && twoCards[0].key === "dashboard-rights:d5" && /"Sales" in `manifest\.cardDashboards\["main"\]`/.test(twoCards[0].problem)
      && /`manifest\.cardDashboards\["child:UsrLicence"\]`/.test(twoCards[0].problem)
      && dashboardAudienceIssues([], [{ pageKey: "main", id: "d5", rights: "Sales" }, { pageKey: "child:UsrLicence", id: "d5", rights: "Sales" }]).length === 0,
    () => twoCards);
  const skipped = sharedDashboardQuestions(cardDashboardsOf(pages, { cardDashboards: dashboards }).questions, [{ id: "d1", skip: "stays in Classic" }], ["list"]);
  check("plan detectors: a list-page dashboard left in Classic does not join the card's question, and cannot disagree on its audience",
    () => skipped.find((x) => x.id === "dashboard-rights:d1")?.pages.join() === "main" && !/holds for both/.test(skipped.find((x) => x.id === "dashboard-rights:d1").question)
      && dashboardAudienceIssues([{ id: "d2", rights: "Everyone in sales", skip: true }], [{ pageKey: "main", id: "d2", rights: "Finance managers only" }]).length === 0,
    () => skipped);
  check("plan detectors: a recorded dashboard caption that is not text is a gap",
    () => cardDashboardsOf(pages, { cardDashboards: { main: { items: [{ id: "d7", caption: 7, rights: false }] } } })
      .issues.some((x) => x.key === "card-dashboards:main#0" && /`caption` must be/.test(x.problem)));
  const parsed = mergeHierarchy([parseSchema('define("UsrX",[],function(){return{entitySchemaName:"UsrX",modules:{UsrDash:{moduleId:"m1",moduleName:"DashboardsModule"}},'
    + 'methods:{usrShow:function(){this.sandbox.loadModule("UsrDashboardsModule",{renderTo:"C"});}},diff:[]};});', "P")]);
  check("plan detectors: a parsed page's `modules` entry and its literal `sandbox.loadModule` call both name a dashboards module",
    () => planSignalsOf(parsed, parsed.methods).dashboardModules.join() === "DashboardsModule,UsrDashboardsModule"
      && parsed.methods.find((m) => m.name === "usrShow")?.facts?.loadsModules?.join() === "UsrDashboardsModule",
    () => [planSignalsOf(parsed, parsed.methods), parsed.methods.map((m) => [m.name, m.facts?.loadsModules])]);

  // Inline add never opens the card, so a card's own required rules need an answer for the list that adds inline.
  check("plan detectors: the card's own required rule is a page fact; the object's columns are not",
    () => signals.requiredByPage.join() === "UsrEndDate", () => signals);
  const INLINE = { ...CHILD, detailSchemas: { LicDetail: { entity: "UsrLicence", editPage: "UsrLicencePage",
    body: 'define("LicDetail",["ConfigurationGrid","ConfigurationGridGenerator","ConfigurationGridUtilities"],function(){return{entitySchemaName:"UsrLicence",mixins:{ConfigurationGridUtilities:"Terrasoft.ConfigurationGridUtilities"},methods:{},diff:[]};});' } } };
  const inline = runMigration(INLINE);
  const inlineQ = inline.planQuestions.questions.find((x) => x.id === "inline-required:child:UsrLicence");
  check("plan detectors: a related list edited inline whose card requires fields by its own rules asks how inline add enforces them",
    () => inlineQ?.kind === "behaviour" && inlineQ.pages.join() === "child:UsrLicence" && /`UsrEndDate`/.test(inlineQ.question)
      && /server-side check/.test(inlineQ.question) && /row Save panel/.test(inlineQ.question) && /read-only/.test(inlineQ.question)
      && /must not skip the required fields silently/.test(inlineQ.question) && inline.planQuestions.open.includes(inlineQ.id),
    () => [inline.planQuestions.open, inlineQ]);
  check("plan detectors: the same card opened from a list that is not edited inline asks nothing about inline add",
    () => !childRead.planQuestions.questions.some((x) => x.id.startsWith("inline-required:")), () => childRead.planQuestions.open);
  check("plan detectors: a card with no required rule of its own asks nothing about the list that edits its records inline",
    () => detectorQuestions({ pages: [{ pageKey: "main", label: "Account form page", entity: "UsrAccount", signals: { inlineLists: [{ entity: "UsrLicence", caption: "Licences" }] } },
      { pageKey: "child:UsrLicence", label: "UsrLicencePage", entity: "UsrLicence", signals: { requiredByPage: [] } }] }).length === 0);

  // The rerun classification: each decision the detectors move is raised by them, and the count after approval falls.
  const raised = new Set([...read.planQuestions.questions, ...wire.planQuestions.questions, ...inline.planQuestions.questions].map((x) => x.id.slice(0, x.id.indexOf(":") + 1)));
  const moved = classification.filter((d) => d.class === "detector");
  check("plan detectors: the classification covers the 40 decisions taken after approval, each in one class with a reason",
    () => classification.length === 40 && classification.every((d) => ["detector", "plan-time", "build-only"].includes(d.class) && d.reason)
      && moved.every((d) => DETECTOR_PREFIXES.some((p) => p.prefix === d.detector)),
    () => classification.filter((d) => !d.reason));
  check("plan detectors: every decision classified as detected is raised by its detector on the fixture",
    () => moved.every((d) => raised.has(d.detector)),
    () => moved.filter((d) => !raised.has(d.detector)));
  check("plan detectors: the classification marks 14 of the 40 decisions as asked by a detector, which leaves 26 after approval",
    () => moved.length === 14 && classification.length - moved.length === 26,
    () => moved.map((d) => d.id));
}
