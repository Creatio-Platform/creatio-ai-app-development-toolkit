// PLAN-TIME DETECTORS — the build-time questions the Classic source already shows, raised before the plan is approved.
//
// A question the build asks after the approval stops the build until someone answers it, and the answer often reworks
// pages already built. Many such questions are not discoveries of the build: the Classic page shows them from the start.
// Each detector below reads one such fact from the folded pages and turns it into an engine question
// (plan-questions.mjs, whose `DETECTOR_PREFIXES` lists the ids), so the user answers it with the plan:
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
//   inline-required:<pageKey>   a related list is edited inline, while the card of its records (this page) makes
//                               fields required by its own rules. Inline add never opens the card, so the question
//                               asks how inline add enforces them.
//
// The page facts come from the mapper (`planSignalsOf`, carried on each page node as `planSignals`) and from the
// step-5.1 stub scope (the reported triggers). Nothing here reads the stand: what only the stand knows — which
// dashboards a dashboards module shows and their access rights — is recorded by discovery in `manifest.cardDashboards`,
// and a page that loads one with no record is a plan gap (`cardDashboardsOf`).
import { blank } from "./directives.mjs";
import { CARD_DASHBOARDS_PREFIX, DASHBOARD_RIGHTS_PREFIX, dashboardLabel, dashboardRightsQuestions, audienceOf } from "./plan-questions.mjs";

// A module that renders dashboards: `SectionDashboardsModule`, `DashboardsModule`, a client's `UsrDashboardModule`.
// The actions/DCM dashboard (`SectionActionsDashboard`, `ActionsDashboardModule`) is the record's action panel, not a
// dashboard of widgets, and stays out.
const DASHBOARD_MODULE_RX = /Dashboards?Module$/;
const NOT_DASHBOARD_RX = /Actions?Dashboard/i;
const isDashboardModule = (name) => typeof name === "string" && DASHBOARD_MODULE_RX.test(name) && !NOT_DASHBOARD_RX.test(name);
const MULTI_CURRENCY_RX = /MultiCurrency/;
const COPY_HOOK = "setCopyColumnValues";
const SAVE_HOOK = "onSaved";
// The answer every card sends its opener on save; it carries no reload of its own.
const STANDARD_SAVE_MESSAGE = "CardModuleResponse";

const uniq = (xs) => [...new Set(xs)];
const sortedUniq = (xs) => uniq(xs).sort((a, b) => a.localeCompare(b));
const list = (xs) => xs.map((x) => "`" + x + "`").join(", ");

// THE PAGE FACTS the detectors read, from one folded page: `eff` the effective page, `methods` its own (non-template)
// methods, `bodies(m)` the bodies one call of a method runs (mapper.mjs `bodiesRun`: top layer down the `callParent`
// chain, template layers left out), `details` its mapped related lists. Every list is empty for a page that has none.
export function planSignalsOf(eff, methods, bodies = (m) => [m], details = []) {
  const own = (Array.isArray(methods) ? methods : []).filter((m) => m && !m.fromTemplate);
  const factsOf = (m) => bodies(m).map((b) => b?.facts).filter(Boolean);
  const loaded = own.flatMap((m) => factsOf(m).flatMap((f) => f.loadsModules || []));
  const declared = (eff?.components || []).filter((c) => c && !c.fromTemplate).flatMap((c) => [c.moduleName, c.schemaName]);
  const saveMessages = own.filter((m) => m.name === SAVE_HOOK).flatMap((m) => factsOf(m).flatMap((f) => f.publishes || []));
  return {
    dashboardModules: sortedUniq([...loaded, ...declared].filter(isDashboardModule)),
    multiCurrency: sortedUniq((eff?.mixins || []).filter((m) => m && !m.fromTemplate && MULTI_CURRENCY_RX.test(`${m.name} ${m.module}`))
      .map((m) => m.name)),
    copyHooks: own.some((m) => m.name === COPY_HOOK) ? [COPY_HOOK] : [],
    openerMessages: sortedUniq(saveMessages.filter((msg) => msg !== STANDARD_SAVE_MESSAGE)),
    requiredByPage: requiredByPage(eff),
    inlineLists: (Array.isArray(details) ? details : []).filter((d) => d?.editable && !blank(d.entity))
      .map((d) => ({ entity: d.entity, caption: blank(d.caption) ? d.entity : d.caption })),
  };
}
// The columns the page itself makes required: a required business rule (BINDPARAMETER on `Required`) or a page
// attribute declared `isRequired`. The object's own required columns are not page facts and are not listed.
const REQUIRED_PROPERTY = "Required";
function requiredByPage(eff) {
  const ownRule = (r) => r && !r.fromTemplate && !r.removed && r.enabled !== false && r.ruleType === "BINDPARAMETER" && r.property === REQUIRED_PROPERTY;
  return sortedUniq([
    ...(eff?.rules || []).filter(ownRule).map((r) => r.attr),
    ...(eff?.attributes || []).filter((a) => a && !a.fromTemplate && a.isRequired === true).map((a) => a.name),
  ].filter((x) => !blank(x)));
}

// The pages the detectors walk, `[{ pageKey, label, signals, stubs }]`, from the page tree (designspec.mjs `pageTree`:
// the root first, then every sub-page node). The root's facts live on the run result itself.
export function detectorPages(tree, result) {
  return (tree || []).map(({ pageKey, label, node }) => (node === result
    ? { pageKey, label, entity: result?.entity, signals: result?.changeSet?.planSignals, stubs: (result?.stubIndex || [])[0]?.stubs }
    : { pageKey, label, entity: node?.mappedEntity || node?.entity, signals: node?.planSignals, stubs: node?.stubScope?.stubs }));
}

// ---- card dashboards ----

// THE CARD DASHBOARDS of a run, read once from `manifest.cardDashboards`: the plan rows, the questions and the plan
// gaps. A page that loads a dashboards module with no record is an `unread` row and a gap; a record for a page that
// loads none, an item without an id and an item without its rights are gaps. Only an item with an id is a row and a
// question. Returns `{ rows, questions, issues }`, `issues` in the `{ key, problem }` shape `planQuestionsOf` reports.
export function cardDashboardsOf(pages, manifest) {
  const recorded = manifest?.cardDashboards;
  if (recorded !== undefined && (typeof recorded !== "object" || recorded === null || Array.isArray(recorded))) {
    return { rows: [], questions: [], issues: [{ key: "cardDashboards", problem: "must be an object keyed by page key: `{ \"<pageKey>\": { \"items\": [{ id, caption, rights }] } }`" }] };
  }
  const out = { rows: [], questions: [], issues: [] };
  const loading = (pages || []).filter((p) => p.signals?.dashboardModules?.length);
  for (const p of loading) addPageDashboards(out, p, recorded?.[p.pageKey]);
  const loadingKeys = new Set(loading.map((p) => p.pageKey));
  for (const pageKey of Object.keys(recorded || {}).filter((k) => !loadingKeys.has(k))) {
    out.issues.push({ key: `${CARD_DASHBOARDS_PREFIX}${pageKey}`, problem: "names a page that loads no dashboards module — record dashboards only for a page that shows them" });
  }
  return out;
}
function addPageDashboards(out, p, record) {
  const key = `${CARD_DASHBOARDS_PREFIX}${p.pageKey}`;
  const modules = p.signals.dashboardModules;
  if (!Array.isArray(record?.items)) {
    out.rows.push({ pageKey: p.pageKey, modules, unread: true });
    out.issues.push({ key, problem: `${p.label} loads ${list(modules)} inside the page, so it shows dashboards`
      + " the page body does not name. Read which dashboards it shows and the access rights of each (SysDashboard, and its"
      + ` rights), and record them as \`manifest.cardDashboards["${p.pageKey}"]\` = \`{ "items": [{ "id", "caption", "rights" }] }\``
      + " (`items: []` when it shows none)" });
    return;
  }
  const items = [];
  record.items.forEach((d, i) => {
    out.issues.push(...dashboardItemProblems(d).map((problem) => ({ key: `${key}#${i}`, problem })));
    // A card dashboard is always asked, so only what discovery reads is carried: its id, caption and rights.
    if (d && typeof d === "object" && !blank(String(d.id ?? ""))) items.push({ id: String(d.id).trim(), caption: dashboardLabel(d), rights: d.rights });
  });
  if (!items.length) return;
  out.rows.push(...items.map((d) => ({ pageKey: p.pageKey, modules, id: d.id, caption: d.caption, rights: d.rights })));
  out.questions.push({ id: key, kind: "dashboard-in-page", pages: [p.pageKey],
    question: `In Classic ${p.label} shows ${items.length} dashboard(s) inside the page (${items.map((d) => '"' + d.caption + '"').join(", ")}), loaded by ${list(modules)}.`
      + " A Freedom record page has no dashboards module. Rebuild them as widgets on this page that show only this record's data,"
      + " rebuild them exactly as in Classic, or leave them out (won't do)? And a widget that cannot be narrowed to this record"
      + " (no link to it, or a filter pinned to one record): exactly as in Classic, or left out?" },
  ...dashboardRightsQuestions(items, [p.pageKey], { everyone: true, page: p.label }));
}
// The list-page dashboards the list page carries (`signals.dashboards.items` with an id and no `skip`), by id.
export function listedDashboards(sectionItems) {
  return new Map((Array.isArray(sectionItems) ? sectionItems : [])
    .filter((d) => d && typeof d === "object" && !d.skip && !blank(String(d.id ?? "")))
    .map((d) => [String(d.id).trim(), d]));
}
// One dashboard has one audience, and the plan asks one rights question for every page that shows it. So two records
// of the same dashboard naming different audiences are a gap: two cards (`manifest.cardDashboards`), or a card and the
// list page (`signals.dashboards`). A list-page record with no rights raises no question of its own, so it cannot
// disagree; a list-page dashboard left in Classic (`skip`) is not shown by the list page.
export function dashboardAudienceIssues(sectionItems, cardRows) {
  const section = listedDashboards(sectionItems);
  const firstCard = new Map();
  const issue = (id, a, aWhere, b, bWhere) => ({ key: `${DASHBOARD_RIGHTS_PREFIX}${id}`,
    problem: `is recorded as shown to "${a}" in ${aWhere} and to "${b}" in ${bWhere} — one dashboard has one audience; correct the record that is wrong` });
  const cardWhere = (r) => `\`manifest.cardDashboards["${r.pageKey}"]\``;
  return (cardRows || []).filter((r) => !r.unread).flatMap((r) => {
    const inCard = audienceOf(r.rights);
    const out = [];
    const listed = section.has(r.id) ? audienceOf(section.get(r.id).rights) : null;
    if (listed && listed !== inCard) out.push(issue(r.id, listed, "`signals.dashboards`", inCard, cardWhere(r)));
    const first = firstCard.get(r.id);
    if (!first) firstCard.set(r.id, r);
    else if (audienceOf(first.rights) !== inCard) out.push(issue(r.id, audienceOf(first.rights), cardWhere(first), inCard, cardWhere(r)));
    return out;
  });
}
function dashboardItemProblems(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return ["must be an object `{ id, caption, rights }`"];
  const out = [];
  if (blank(String(d.id ?? ""))) out.push("needs the dashboard's `id` (SysDashboard.Id)");
  if (d.caption !== undefined && typeof d.caption !== "string") out.push("`caption` must be the dashboard's caption as text");
  if (!(typeof d.rights === "boolean" || (typeof d.rights === "string" && !blank(d.rights)))) {
    out.push("needs `rights`: who the Classic dashboard is shown to, in the user's terms (\"Finance managers only\"), `true` when rights exist but name no audience, `false` when everyone sees it");
  }
  return out;
}

// ---- the other detectors ----

// `counters` are the pages that take a number in the browser when they open (`counterPages`), each
// `{ pageKey, label, targets }` with the settings and generator calls of its counter writes only (`counterTargets`).
function numberingQuestions(counters, targetPackage) {
  const pkg = blank(targetPackage) ? "the target package" : targetPackage;
  return (counters || []).map((p) => {
    const what = list(p.targets || []);
    return { id: `numbering:${p.pageKey}`, kind: "behaviour", pages: [p.pageKey],
      question: `In Classic ${p.label} takes the next number in the browser when a new record opens (${what}). How does Freedom assign it:`
        + ` (a) the server fills an empty number at save, same format and counter — a server step in ${pkg} that needs a compile of the package`
        + " and a restart of the stand, approved with this answer; (b) the platform's autonumbering (a custom format is lost);"
        + " (c) keep the Classic counter on open; (d) leave it out? And does a copied record get a new number?" };
  });
}
const NO_TRIGGER = (s) => (s.triggers || []).some((t) => t?.kind === "reported" && t.reportedKind === "none");
// The questions of one page: the methods nothing runs, and the facts of `planSignalsOf`.
function pageQuestions(p) {
  const s = p.signals || {};
  const at = (prefix, question) => ({ id: `${prefix}${p.pageKey}`, kind: "behaviour", pages: [p.pageKey], question });
  const out = [];
  const idle = sortedUniq((p.stubs || []).filter(NO_TRIGGER).map((x) => x.method));
  if (idle.length) {
    out.push(at("no-trigger:", `In Classic nothing runs these methods of ${p.label} — no caller, binding or trigger (behaviour analysis): ${list(idle)}.`
      + " Leave them out, so Freedom behaves as Classic does today, or name the ones to build as new behaviour?"));
  }
  if (s.multiCurrency?.length) {
    out.push(at("multi-currency:", `${p.label} shows an amount as one multi-currency control in Classic (${list(s.multiCurrency)}: currency, exchange rate and the amount in the base currency).`
      + " Freedom has no such control. Add Currency, Exchange rate and the base-currency amount as separate fields, or keep the amount only?"));
  }
  if (s.copyHooks?.length) {
    out.push(at("copy-values:", `When a record is copied on ${p.label}, Classic also sets values of its own on the copy (${list(s.copyHooks)}). A Freedom copy carries the record's columns only.`
      + " Rely on the copied columns, or build the same values on copy?"));
  }
  if (s.openerMessages?.length) {
    out.push(at("opener-refresh:", `After ${p.label} is saved, Classic tells the page that opened it to reload (${list(s.openerMessages)}).`
      + " Rely on Freedom refreshing the opener's list when the user returns, or build an explicit reload of that list?"));
  }
  return out;
}
// `reused` is every child page node the plan reuses (`reuseFreedomPage`), `directives` the run's directives.
function reusedPageQuestions(reused, directives) {
  const named = (directives || []).map((d) => d?.id).filter((x) => !blank(x));
  const rule = named.length ? ` And do the run's directives (${named.join(", ")}) apply to that page, or only to the pages this plan builds?` : "";
  return (reused || []).map((c) => {
    const via = blank(c.via) ? "" : ` from the list "${c.via}"`;
    const classic = blank(c.editPage) ? "the Classic page" : `the Classic \`${c.editPage}\``;
    return { id: `reused-page:${c.pageKey}`, kind: "reused-page", pages: [c.pageKey],
      question: `${c.entity} records${via} open the existing Freedom page \`${c.reuseFreedomPage}\`, which this plan does not rebuild.`
        + ` What of ${classic} (and its typed variants) is reconciled onto it: nothing, the parts you name, or everything it lacks?${rule}` };
  });
}

// A related list edited inline adds and edits its records in the list, so the card of those records never opens and
// the card's own required rules never run. One question per card whose rules require fields, naming every list that
// edits its records inline. Silently skipping the required fields is not one of the answers.
function inlineRequiredQuestions(pages) {
  const lists = (pages || []).flatMap((p) => (p.signals?.inlineLists || []).map((l) => ({ ...l, on: p.label })));
  return (pages || []).filter((card) => card.signals?.requiredByPage?.length && !blank(card.entity)).flatMap((card) => {
    const editing = lists.filter((l) => l.entity === card.entity);
    if (!editing.length) return [];
    const where = editing.map((l) => `"${l.caption}" on ${l.on}`).join(", ");
    return [{ id: `inline-required:${card.pageKey}`, kind: "behaviour", pages: [card.pageKey],
      question: `${card.entity} records are added and edited inline in the list ${where}, but only ${card.label} makes ${list(card.signals.requiredByPage)} required (its own rules).`
        + " Inline add never opens that page, so its rules do not run. How must inline add enforce them: (a) a server-side check that refuses"
        + " the save, (b) a row Save panel that checks them before each row is saved, or (c) the list becomes read-only and records are added"
        + " through the page? Inline add must not skip the required fields silently." }];
  });
}

// Every detector question of a run except the card dashboards' (`cardDashboardsOf`). `ctx`:
//   pages         — `detectorPages(pageTree(result), result)`
//   counters      — the counter pages, `{ pageKey, label, targets }` (see `numberingQuestions`)
//   reused        — the child page nodes the plan reuses
//   directives    — the run's directives (`result.directives`)
//   targetPackage — the package a server step would go to
export function detectorQuestions({ pages = [], counters = [], reused = [], directives = [], targetPackage } = {}) {
  return [...numberingQuestions(counters, targetPackage), ...pages.flatMap(pageQuestions), ...reusedPageQuestions(reused, directives),
    ...inlineRequiredQuestions(pages)];
}
