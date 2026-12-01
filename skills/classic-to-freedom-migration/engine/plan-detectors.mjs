// PLAN-TIME DETECTORS — the build-time questions the Classic source already shows, raised before the plan is approved.
//
// A question the build asks after the approval stops the build until someone answers it, and the answer often reworks
// pages already built. Many such questions are not discoveries of the build: the Classic page shows them from the start.
// Each detector below reads one such fact from the folded pages and turns it into an engine question
// (plan-questions.mjs), so the user answers it with the plan:
//
//   card-dashboards:<pageKey>   the page loads a dashboards module INSIDE itself (`loadModule("SectionDashboardsModule")`
//                               in a method, or a `modules` entry). How its dashboards are carried, and — one
//                               `dashboard-rights:<id>` question per dashboard — who may see each.
//   numbering:<pageKey>         the page takes the next number in the browser when it opens (the counter idiom of
//                               `counterPages`). How the number is assigned, whether a server step and its compile are
//                               approved, and what a copy gets.
//   no-trigger:<pageKey>        methods nothing runs in Classic (the behaviour analysis reports `trigger: "none"`).
//                               Left out as Classic behaves, or built as new behaviour.
//   multi-currency:<pageKey>    the page mixes in the platform's multi-currency amount control.
//   copy-values:<pageKey>       the page sets extra values on a copied record (`setCopyColumnValues`).
//   opener-refresh:<pageKey>    after a save the page tells the page that opened it to reload (a sandbox message from
//                               `onSaved`).
//   reused-page:<pageKey>       a child list opens an EXISTING Freedom page this plan does not rebuild: what of the
//                               Classic page is reconciled onto it, and whether the run's directives apply to it.
//
// The page facts come from the mapper (`planSignalsOf`, carried on each page node as `planSignals`) and from the
// step-5.1 stub scope (the reported triggers). Nothing here reads the stand: what only the stand knows — which
// dashboards a dashboards module shows and their access rights — is recorded by discovery in `manifest.cardDashboards`,
// and a page that loads one with no record is a plan gap (`cardDashboardIssues`).
import { blank } from "./directives.mjs";

export const CARD_DASHBOARDS_PREFIX = "card-dashboards:";
export const NUMBERING_PREFIX = "numbering:";
export const NO_TRIGGER_PREFIX = "no-trigger:";
export const MULTI_CURRENCY_PREFIX = "multi-currency:";
export const COPY_VALUES_PREFIX = "copy-values:";
export const OPENER_REFRESH_PREFIX = "opener-refresh:";
export const REUSED_PAGE_PREFIX = "reused-page:";

// The ids only the engine raises, with what they are raised for (named in plan-questions.mjs when an entry names one
// the engine did not raise).
export const DETECTOR_PREFIXES = Object.freeze([
  { prefix: CARD_DASHBOARDS_PREFIX, what: "page that loads a dashboards module", raisedFor: "each such page" },
  { prefix: NUMBERING_PREFIX, what: "page that takes a number when it opens", raisedFor: "each such page" },
  { prefix: NO_TRIGGER_PREFIX, what: "page with methods nothing runs in Classic", raisedFor: "each such page" },
  { prefix: MULTI_CURRENCY_PREFIX, what: "page with the multi-currency amount control", raisedFor: "each such page" },
  { prefix: COPY_VALUES_PREFIX, what: "page that sets values on a copied record", raisedFor: "each such page" },
  { prefix: OPENER_REFRESH_PREFIX, what: "page that tells its opener to reload after a save", raisedFor: "each such page" },
  { prefix: REUSED_PAGE_PREFIX, what: "child list that opens an existing Freedom page", raisedFor: "each such list" },
]);

// A module that renders dashboards: `SectionDashboardsModule`, `DashboardsModule`, a client's `UsrDashboardModule`.
// The actions/DCM dashboard (`SectionActionsDashboard`, `ActionsDashboardModule`) is the record's action panel, not a
// dashboard of widgets, and stays out.
const DASHBOARD_MODULE_RX = /Dashboards?Module$/;
const NOT_DASHBOARD_RX = /Actions?Dashboard/i;
const isDashboardModule = (name) => typeof name === "string" && DASHBOARD_MODULE_RX.test(name) && !NOT_DASHBOARD_RX.test(name);
const MULTI_CURRENCY_RX = /MultiCurrency/;
const COPY_HOOKS = new Set(["setCopyColumnValues"]);
const SAVE_HOOKS = new Set(["onSaved"]);
// The answer every card sends its opener on save; it carries no reload of its own.
const STANDARD_SAVE_MESSAGES = new Set(["CardModuleResponse"]);

// Every body of a method, top layer first, with its facts.
const bodiesOf = (m) => [m?.facts, ...(Array.isArray(m?.layers) ? m.layers.map((l) => l?.facts) : [])].filter(Boolean);
const uniq = (xs) => [...new Set(xs)];

// THE PAGE FACTS the detectors read, from one folded page: `eff` the effective page, `methods` its own (non-template)
// methods. Empty lists and false flags for a page that has none, so a reader needs no guard.
export function planSignalsOf(eff, methods) {
  const own = (Array.isArray(methods) ? methods : []).filter((m) => m && !m.fromTemplate);
  const loaded = own.flatMap((m) => bodiesOf(m).flatMap((f) => f.loadsModules || []));
  const declared = (eff?.components || []).filter((m) => m && !m.fromTemplate).flatMap((m) => [m.moduleName, m.schemaName]);
  const saveMessages = own.filter((m) => SAVE_HOOKS.has(m.name))
    .flatMap((m) => bodiesOf(m).flatMap((f) => f.publishes || [])).filter((msg) => !STANDARD_SAVE_MESSAGES.has(msg));
  return {
    dashboardModules: uniq([...loaded, ...declared].filter(isDashboardModule)).sort(),
    multiCurrency: uniq((eff?.mixins || []).filter((m) => m && !m.fromTemplate && MULTI_CURRENCY_RX.test(`${m.name} ${m.module}`))
      .map((m) => m.name)).sort(),
    copyHooks: uniq(own.filter((m) => COPY_HOOKS.has(m.name)).map((m) => m.name)).sort(),
    openerMessages: uniq(saveMessages).sort(),
  };
}

// The pages the detectors walk: the root form page (`main`) and every sub-page node, each `{ pageKey, label, node }`.
// `subPages` is `subPageNodes(result)`; passed in so this module does not depend on designspec.mjs.
export function detectorPages(result, subPages) {
  const root = { pageKey: "main", label: `${result?.entity || "?"} form page`,
    signals: result?.changeSet?.planSignals, stubs: (result?.stubIndex || [])[0]?.stubs };
  const subs = (subPages || []).map((n) => ({ pageKey: n.pageKey, label: n.schema || n.entity || n.pageKey,
    signals: n.planSignals, stubs: n.stubScope?.stubs }));
  return [root, ...subs];
}

const list = (xs) => xs.map((x) => "`" + x + "`").join(", ");

// ---- card dashboards ----

// The dashboards discovery recorded for a page, `manifest.cardDashboards[<pageKey>].items`, or null when the page has
// no record.
const recordedDashboards = (manifest, pageKey) => {
  const rec = manifest?.cardDashboards?.[pageKey];
  return rec && typeof rec === "object" && Array.isArray(rec.items) ? rec.items : null;
};
const dashboardName = (d) => (blank(d?.caption) ? String(d?.id || "").trim() : d.caption.trim());

// The plan gaps of the card dashboards: a page that loads a dashboards module with no record of which dashboards it
// shows, a record for a page that loads none, and a recorded dashboard without an id or without its rights.
// `[{ key, problem }]`, the shape `planQuestionsOf` reports.
export function cardDashboardIssues(pages, manifest) {
  const issues = [];
  const loading = new Map(pages.filter((p) => p.signals?.dashboardModules?.length).map((p) => [p.pageKey, p]));
  const recorded = manifest?.cardDashboards;
  if (recorded !== undefined && (typeof recorded !== "object" || recorded === null || Array.isArray(recorded))) {
    return [{ key: "cardDashboards", problem: "must be an object keyed by page key: `{ \"<pageKey>\": { \"items\": [{ id, caption, rights }] } }`" }];
  }
  for (const [pageKey, p] of loading) {
    const items = recordedDashboards(manifest, pageKey);
    const key = `${CARD_DASHBOARDS_PREFIX}${pageKey}`;
    if (!items) {
      issues.push({ key, problem: `${p.label} loads ${list(p.signals.dashboardModules)} inside the page, so it shows dashboards`
        + " the page body does not name. Read which dashboards it shows and the access rights of each (SysDashboard, and its"
        + ` rights), and record them as \`manifest.cardDashboards["${pageKey}"]\` = \`{ "items": [{ "id", "caption", "rights" }] }\``
        + " (`items: []` when it shows none)" });
      continue;
    }
    items.forEach((d, i) => issues.push(...dashboardItemProblems(d, `${key}#${i}`)));
  }
  for (const pageKey of Object.keys(recorded || {})) {
    if (!loading.has(pageKey)) {
      issues.push({ key: `${CARD_DASHBOARDS_PREFIX}${pageKey}`, problem: "names a page that loads no dashboards module — record dashboards only for a page that shows them" });
    }
  }
  return issues;
}
function dashboardItemProblems(d, key) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return [{ key, problem: "must be an object `{ id, caption, rights }`" }];
  const out = [];
  if (blank(String(d.id ?? ""))) out.push({ key, problem: "needs the dashboard's `id` (SysDashboard.Id)" });
  if (!(typeof d.rights === "boolean" || (typeof d.rights === "string" && !blank(d.rights)))) {
    out.push({ key, problem: "needs `rights`: who the Classic dashboard is shown to, in the user's terms (\"Finance managers only\"), `true` when rights exist but name no audience, `false` when everyone sees it" });
  }
  return out;
}

// THE PLAN ROWS of the card dashboards: one per dashboard a page shows, and one per page that loads a dashboards
// module discovery has not read yet (`unread`). `[{ pageKey, label, modules, id?, caption?, rights?, unread? }]`.
export function cardDashboardRows(pages, manifest) {
  return pages.filter((p) => p.signals?.dashboardModules?.length).flatMap((p) => {
    const base = { pageKey: p.pageKey, label: p.label, modules: p.signals.dashboardModules };
    const items = recordedDashboards(manifest, p.pageKey);
    if (!items) return [{ ...base, unread: true }];
    return items.filter((d) => d && typeof d === "object").map((d) => ({ ...base, id: String(d.id ?? "").trim(),
      caption: dashboardName(d), rights: d.rights }));
  });
}

// The questions of the card dashboards: how the page carries them, and who may see each.
function cardDashboardQuestions(pages, manifest) {
  const out = [];
  for (const p of pages) {
    if (!p.signals?.dashboardModules?.length) continue;
    const items = (recordedDashboards(manifest, p.pageKey) || []).filter((d) => d && typeof d === "object" && !blank(String(d.id ?? "")));
    if (!items.length) continue;
    const names = items.map((d) => `"${dashboardName(d)}"`).join(", ");
    out.push({ id: `${CARD_DASHBOARDS_PREFIX}${p.pageKey}`, kind: "dashboard-in-page", pages: [p.pageKey],
      question: `In Classic ${p.label} shows ${items.length} dashboard(s) inside the page (${names}), loaded by ${list(p.signals.dashboardModules)}.`
        + " A Freedom record page has no dashboards module. Rebuild them as widgets on this page that show only this record's data,"
        + " rebuild them exactly as in Classic, or leave them out (won't do)? And a widget that cannot be narrowed to this record"
        + " (no link to it, or a filter pinned to one record): exactly as in Classic, or left out?" });
    out.push(...items.map((d) => cardDashboardRightsQuestion(d, p)));
  }
  return out;
}
// One dashboard's rights question. Asked for every dashboard shown in a page, also one Classic shows to everyone: the
// Freedom widgets are shown to everyone who can open the page, and only the user decides whether that stays so.
function cardDashboardRightsQuestion(d, p) {
  const name = dashboardName(d);
  const id = `dashboard-rights:${String(d.id).trim()}`;
  if (d.rights === false) {
    return { id, kind: "access-rights", pages: [p.pageKey],
      question: `In Classic the dashboard "${name}" on ${p.label} has no access rights of its own: everyone who opens the page sees it.`
        + " On the Freedom page its widgets are shown to everyone who can open the page too. Keep it shown to everyone, or limit it to the roles you name?" };
  }
  const who = d.rights === true ? "only the users and roles its access rights name" : String(d.rights).trim();
  return { id, kind: "access-rights", pages: [p.pageKey],
    question: `In Classic the dashboard "${name}" on ${p.label} is shown to ${who}. Widgets on a Freedom page are shown to everyone who can open the page.`
      + " Keep the Classic audience (the widgets hidden from everyone else), or show it to everyone who can open the page?" };
}

// ---- the other detectors ----

// `counters` is `counterPages(dataWritingPages(result))`: the pages that take a number in the browser when they open.
function numberingQuestions(counters, targetPackage) {
  const pkg = blank(targetPackage) ? "the target package" : targetPackage;
  return (counters || []).map((p) => {
    const what = uniq(p.writes.flatMap((w) => w.writes.map((x) => x.target || x.call))).map((x) => "`" + x + "`").join(", ");
    return { id: `${NUMBERING_PREFIX}${p.pageKey}`, kind: "behaviour", pages: [p.pageKey],
      question: `In Classic ${p.label} takes the next number in the browser when a new record opens (${what}). How does Freedom assign it:`
        + ` (a) the server fills an empty number at save, same format and counter — a server step in ${pkg} that needs a compile of the package`
        + " and a restart of the stand, approved with this answer; (b) the platform's autonumbering (a custom format is lost);"
        + " (c) keep the Classic counter on open; (d) leave it out? And does a copied record get a new number?" };
  });
}
const NO_TRIGGER = (s) => (s.triggers || []).some((t) => t?.kind === "reported" && t.reportedKind === "none");
function noTriggerQuestions(pages) {
  return pages.flatMap((p) => {
    const names = uniq((p.stubs || []).filter(NO_TRIGGER).map((s) => s.method)).sort();
    if (!names.length) return [];
    return [{ id: `${NO_TRIGGER_PREFIX}${p.pageKey}`, kind: "behaviour", pages: [p.pageKey],
      question: `In Classic nothing runs these methods of ${p.label} — no caller, binding or trigger (behaviour analysis): ${list(names)}.`
        + " Leave them out, so Freedom behaves as Classic does today, or name the ones to build as new behaviour?" }];
  });
}
function signalQuestions(pages) {
  return pages.flatMap((p) => {
    const s = p.signals || {};
    const out = [];
    if (s.multiCurrency?.length) {
      out.push({ id: `${MULTI_CURRENCY_PREFIX}${p.pageKey}`, kind: "behaviour", pages: [p.pageKey],
        question: `${p.label} shows an amount as one multi-currency control in Classic (${list(s.multiCurrency)}: currency, exchange rate and the amount in the base currency).`
          + " Freedom has no such control. Add Currency, Exchange rate and the base-currency amount as separate fields, or keep the amount only?" });
    }
    if (s.copyHooks?.length) {
      out.push({ id: `${COPY_VALUES_PREFIX}${p.pageKey}`, kind: "behaviour", pages: [p.pageKey],
        question: `When a record is copied on ${p.label}, Classic also sets values of its own on the copy (${list(s.copyHooks)}). A Freedom copy carries the record's columns only.`
          + " Rely on the copied columns, or build the same values on copy?" });
    }
    if (s.openerMessages?.length) {
      out.push({ id: `${OPENER_REFRESH_PREFIX}${p.pageKey}`, kind: "behaviour", pages: [p.pageKey],
        question: `After ${p.label} is saved, Classic tells the page that opened it to reload (${list(s.openerMessages)}).`
          + " Rely on Freedom refreshing the opener's list when the user returns, or build an explicit reload of that list?" });
    }
    return out;
  });
}
// `reused` is every child page record the plan reuses (`reuseFreedomPage`), `directives` the run's directives.
function reusedPageQuestions(reused, directives) {
  const named = (directives || []).map((d) => d?.id).filter((x) => !blank(x));
  const rule = named.length ? ` And do the run's directives (${named.join(", ")}) apply to that page, or only to the pages this plan builds?` : "";
  return (reused || []).map((c) => {
    const pageKey = c.pageKey || `child:${c.entity}`;
    const via = blank(c.via) ? "" : ` from the list "${c.via}"`;
    const classic = blank(c.editPage) ? "the Classic page" : `the Classic \`${c.editPage}\``;
    return { id: `${REUSED_PAGE_PREFIX}${pageKey}`, kind: "reused-page", pages: [pageKey],
      question: `${c.entity} records${via} open the existing Freedom page \`${c.reuseFreedomPage}\`, which this plan does not rebuild.`
        + ` What of ${classic} (and its typed variants) is reconciled onto it: nothing, the parts you name, or everything it lacks?${rule}` };
  });
}

// Every detector question of a run. `ctx`:
//   pages       — `detectorPages(result, subPageNodes(result))`
//   counters    — `counterPages(dataWritingPages(result))`
//   reused      — the child page records the plan reuses
//   directives  — the run's directives (`result.directives`)
//   manifest    — for `cardDashboards` and `targetPackage`
export function detectorQuestions({ pages = [], counters = [], reused = [], directives = [], manifest = {} } = {}) {
  return [...cardDashboardQuestions(pages, manifest), ...numberingQuestions(counters, manifest?.targetPackage),
    ...noTriggerQuestions(pages), ...signalQuestions(pages), ...reusedPageQuestions(reused, directives)];
}
