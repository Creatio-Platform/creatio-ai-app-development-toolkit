// QUESTIONS BEFORE APPROVAL — the questions only the person who owns the application can answer and that the build
// will need. Discovery lists them in `manifest.planQuestions` and the plan asks them before it is approved, so the
// build does not stop on a question the analysis could have raised: a behaviour choice on a page, a change outside
// the target package or one that affects the whole object, and a page that writes data when it opens.
//
//   "planQuestions": [
//     { "id": "<stable id>", "kind": "behaviour" | "outside-package" | "object-wide" | "data-on-open",
//       "question": "<the question in product terms>", "pages": ["<pageKey>", …], "answer": "D<N>" }, …
//   ]
//
// `answer` is the `D<N>` of the user's own answer in `decisions.md` (`Kind: answer`, `Decided by: user`, `Quote:`).
// A question with no answer is OPEN, and an open question is a plan gap: the plan is not approvable until it is
// asked and answered.
//
// The engine adds questions by itself, and the manifest answers each with `{ "id": "<its id>", "answer": "D<N>" }`;
// kind and question are the engine's:
//   - `data-on-open:<pageKey>` — every page that writes data when it opens (`dataWritingPages`), because a browser
//     check that opens it as a new record changes the stand. Its answer may also record how the checks may open the
//     page, `"choice": "add" | "edit" | "none"` (`DATA_ON_OPEN_CHOICES`); an answer without one leaves the page to a
//     person's check wherever the build reads it;
//   - `dashboard-rights:<dashboard id>` — every Classic dashboard the run moves whose access rights limit who sees it
//     (`signals.dashboards.items[].rights`), because the Freedom dashboard shows to everyone who opens its page unless
//     the user decides otherwise;
//   - `earlier-run:<migration folder>` — the dashboards an earlier migration of the same application already decided
//     (earlier-runs.mjs), because a second answer must not overrule the first without the user seeing both;
//   - `section-record:<id>` — in the section-host mode, every existing section record of the object
//     (`sectionHost.sectionRecords`), because re-pointing a record another package owns changes that package's menu
//     entry. Its answer also records the option the user chose, `"choice": "new" | "reuse"`: the D<N> proves who
//     answered, the choice is what the build reads, so the record is re-pointed only on `reuse`;
//   - `preview-page:<Classic mini page>` — the Classic mini page whose view mode shows a card on hover over a record
//     link (preview-page.mjs). Its answer records `"choice": "build" | "skip"`: the plan carries the Freedom preview
//     page and its binding only on `build`.
// The plan-time detectors (plan-detectors.mjs) raise the rest, under the prefixes of `DETECTOR_PREFIXES`.
import { blank, userDecision, decisionRefProblem, DECISION_ID } from "./directives.mjs";
import { PREVIEW_PAGE_PREFIX, PREVIEW_PAGE_CHOICES } from "./preview-page.mjs";

export const PLAN_QUESTION_KINDS = Object.freeze({
  behaviour: "Behaviour choice",
  "outside-package": "Change outside the target package",
  "object-wide": "Change to the whole object",
  "data-on-open": "Data written when the page opens",
  "access-rights": "Who may see it (access rights)",
  "earlier-run": "Decided by an earlier migration",
  "section-record": "Existing section record",
  "dashboard-in-page": "Dashboards shown inside a page",
  "reused-page": "Existing Freedom page reused",
  "preview-page": "Hover preview card",
});
export const DATA_ON_OPEN_PREFIX = "data-on-open:";
export const DASHBOARD_RIGHTS_PREFIX = "dashboard-rights:";
export const EARLIER_RUN_PREFIX = "earlier-run:";
export const SECTION_RECORD_PREFIX = "section-record:";
export const CARD_DASHBOARDS_PREFIX = "card-dashboards:";
// The plan-time detectors' questions, each raised for one page (a reused page: for the list that opens it).
export const DETECTOR_PREFIXES = Object.freeze([
  [CARD_DASHBOARDS_PREFIX, "page that loads a dashboards module"],
  ["numbering:", "page that takes a number when it opens"],
  ["no-trigger:", "page with methods nothing runs in Classic"],
  ["multi-currency:", "page with the multi-currency amount control"],
  ["copy-values:", "page that sets values on a copied record"],
  ["opener-refresh:", "page that tells its opener to reload after a save"],
  ["reused-page:", "child list that opens an existing Freedom page"],
  ["inline-required:", "card whose own rules require fields that a related list adds inline"],
].map(([prefix, what]) => ({ prefix, what, raisedFor: "each such page" })));
// The options of a `section-record` question, as the plan names them.
export const SECTION_RECORD_CHOICES = Object.freeze({ new: "a new section record", reuse: "re-point this record" });
// The options of a `data-on-open` question: how the checks may open the page on the stand.
export const DATA_ON_OPEN_CHOICES = Object.freeze({
  add: "the checks may open it as a new record and open existing records",
  edit: "the checks open existing records only",
  none: "the checks do not open it on the stand",
});
// The options each question kind records with its answer, by id prefix, and whether its answer needs one.
const CHOICES_BY_PREFIX = Object.freeze([
  { prefix: SECTION_RECORD_PREFIX, choices: SECTION_RECORD_CHOICES, required: true },
  { prefix: DATA_ON_OPEN_PREFIX, choices: DATA_ON_OPEN_CHOICES, required: false },
  { prefix: PREVIEW_PAGE_PREFIX, choices: PREVIEW_PAGE_CHOICES, required: true },
]);
const choicesOf = (key) => CHOICES_BY_PREFIX.find((c) => key.startsWith(c.prefix)) || null;
// The option a question's answer chose, as the plan names it.
export const choiceLabel = (q) => choicesOf(q.id || "")?.choices[q.choice] || q.choice;
// The ids only the engine raises: a manifest entry under one of these prefixes answers the engine's question and
// cannot add one of its own.
const ENGINE_PREFIXES = Object.freeze([
  { prefix: DATA_ON_OPEN_PREFIX, what: "page that writes data when opened", raisedFor: "each such page" },
  { prefix: DASHBOARD_RIGHTS_PREFIX, what: "dashboard recorded with access rights in `signals.dashboards`, or in `manifest.cardDashboards`", raisedFor: "each such dashboard" },
  { prefix: EARLIER_RUN_PREFIX, what: "earlier migration folder that decided one of this run's dashboards", raisedFor: "each such folder" },
  { prefix: SECTION_RECORD_PREFIX, what: "section record in `placement.sectionHost.sectionRecords`", raisedFor: "each such record" },
  { prefix: PREVIEW_PAGE_PREFIX, what: "Classic mini page whose view mode shows a hover card", raisedFor: "the mini page that shows one" },
  ...DETECTOR_PREFIXES,
]);

// The question the engine raises for one page that writes data when it opens. `page` is a `dataWritingPages` entry.
// Stated in product terms: the person answering owns the application, not the pipeline that reads it.
export function dataOnOpenQuestion(page) {
  const always = (page.writes || []).some((w) => !w.addModeOnly);
  const question = always
    ? `Opening ${page.label} changes data on the stand every time, in edit mode too (see "Pages that write data when opened"). May the checks open this page on the stand at all?`
    : `Opening ${page.label} as a new record changes data on the stand (see "Pages that write data when opened"). May the checks open it as a new record, or only open existing records?`;
  return { id: `${DATA_ON_OPEN_PREFIX}${page.pageKey}`, kind: "data-on-open", question, pages: [page.pageKey] };
}

// The question the engine raises for one existing section record of the object. `record` is a
// `sectionHost.sectionRecords` entry `{ id, code?, package, listPage?, formPage?, createdOn?, createdDuring? }`;
// `host` names the pages this plan registers and the target package. The default is a new section record:
// re-pointing this one moves the menu entry of the package that owns it. A record no data binding carries
// (`package: null`) has an unknown owner: a package installed on another site may bind it, so the question says
// so, with when the record was created, instead of naming no owner at all.
export function sectionRecordQuestion(record, host = {}) {
  const pages = [record.listPage, record.formPage].filter((p) => !blank(p)).join(" and ") || "pages that are not named";
  const code = blank(record.code) ? "" : ` (Code ${record.code})`;
  const target = [host.listPage, host.formPage].filter((p) => !blank(p)).join(" and ") || "the pages of this plan";
  const question = `The section record ${record.id}${code} ${sectionRecordOwnerText(record)} and opens ${pages}.`
    + ` Re-point it to ${target} from the package ${host.targetPackage || "?"} (then two packages carry one menu record, and the one installed last decides which pages it opens),`
    + " or leave it as it is and register a new section record (the default, recommended)?";
  return { id: `${SECTION_RECORD_PREFIX}${record.id}`, kind: "section-record", question, pages: ["section"] };
}
// Whose a section record is, as the question and the plan say it: the package whose data binding carries it, or
// "owner unknown" with its creation when no binding on this stand carries it.
const ownerUnknown = (record) => record?.package === null;
// The short form the plan names a record's owner with.
export const sectionRecordOwner = (record) => (ownerUnknown(record) ? "owner unknown — no data binding on this stand carries it" : `package ${record.package || "?"}`);
export function sectionRecordOwnerText(record) {
  if (!ownerUnknown(record)) return `belongs to the ${sectionRecordOwner(record)}`;
  const created = blank(record.createdOn) ? "its creation date was not read" : `it was created ${record.createdOn.trim()}`;
  const during = blank(record.createdDuring) ? "" : `, ${record.createdDuring.trim()}`;
  return `is carried by no data binding on this stand, so its owner is unknown — a package installed on another site may bind it (${created}${during})`;
}

// How a `signals.dashboards` item is named in a question: its caption, else its id; empty for an item that is not
// an object or carries neither.
export function dashboardLabel(d) {
  if (!d || typeof d !== "object") return "";
  return blank(d.caption) ? String(d.id || "").trim() : d.caption.trim();
}

// The access-rights question of every Classic dashboard the run moves whose rights limit who sees it. `items` is
// `signals.dashboards.items`; `rights` is who the Classic dashboard is shown to, in the user's terms ("Finance
// managers only"), and `true` when discovery found rights but could not name the audience. A dashboard left behind
// (`skip`) keeps its Classic rights, so it raises nothing.
// `opts.everyone` asks also for a dashboard everyone sees (`rights: false`), and `opts.page` names the page that shows
// it: a dashboard inside a card is asked whatever its rights, since only the user decides who sees its widgets.
export function dashboardRightsQuestions(items, pageKeys = [], { everyone = false, page = "" } = {}) {
  const on = page ? ` on ${page}` : "";
  return (Array.isArray(items) ? items : []).filter((d) => dashboardLabel(d) && !d.skip && !blank(String(d.id || ""))
    && (d.rights === true || !blank(d.rights) || (everyone && d.rights === false)))
    .map((d) => {
      const caption = dashboardLabel(d);
      const id = `${DASHBOARD_RIGHTS_PREFIX}${String(d.id).trim()}`;
      if (d.rights === false) {
        return { id, kind: "access-rights", pages: pageKeys,
          question: `In Classic the dashboard "${caption}"${on} has no access rights of its own: everyone who opens the page sees it. A Freedom dashboard is shown to everyone who can open its page too. Keep it shown to everyone, or limit it to the roles you name?` };
      }
      const who = audienceOf(d.rights);
      return { id, kind: "access-rights", pages: pageKeys,
        question: `In Classic the dashboard "${caption}"${on} is shown to ${who}. A Freedom dashboard is shown to everyone who can open its page. Keep the Classic audience (rights on the dashboard, or the dashboard hidden from everyone else), or show it to everyone who can open the page?` };
    });
}
// Who a Classic dashboard is shown to, from its recorded `rights`, in the words the plan uses for it.
export function audienceOf(rights) {
  if (rights === false) return "everyone who opens the page";
  if (rights === true) return "only the users and roles its access rights name";
  return typeof rights === "string" ? rights.trim() : "";
}

// Every plan question with its answer, and the problems that keep an entry from standing.
//   entries — `manifest.planQuestions` as written (undefined when the manifest has none)
//   derived — the questions the engine raises (`dataOnOpenQuestion` per page)
//   gaps    — `[{ key, problem }]` the engine found before any question could be asked (a page that shows dashboards
//             discovery has not read), reported with the entry problems
//   opts    — the plan options: `decisions` (the D<N> Map of decisions.md, or null when none was read),
//             `decisionProvenance` (to tell the user's own answer from the orchestrator's choice) and
//             `decisionsOptional` (a mode that reads no decisions.md: an answer is then taken as written, and an
//             open question is listed but is no gap)
// Returns `{ questions: [{ id, kind, question, pages, answer }], open: [ids], issues: [{ key, problem }] }`.
export function planQuestionsOf({ entries, derived = [], gaps = [], opts = {} } = {}) {
  const issues = [...gaps];
  const byId = derivedById(derived, issues);
  const engineIds = new Set(byId.keys());
  const seen = new Set();
  if (entries !== undefined && !Array.isArray(entries)) issues.push({ key: "planQuestions", problem: "must be a list of questions" });
  for (const [i, e] of (Array.isArray(entries) ? entries : []).entries()) {
    const key = e && typeof e === "object" && !blank(e.id) ? e.id.trim() : `planQuestions[${i}]`;
    const problems = keyedEntryProblems(e, key, engineIds, seen);
    seen.add(key);
    if (problems.length) { issues.push(...problems.map((problem) => ({ key, problem }))); continue; }
    byId.set(key, mergedQuestion(key, e, byId.get(key)));
  }
  const questions = [...byId.values()];
  for (const q of questions) {
    // A dangling reference first. A quote that reached the run through a relay is then reported as that relay, which
    // a re-point never accepts; any other answer meets the general own-answer rule before the re-point rule.
    const problem = q.answer && (answerRefProblem(q.answer, opts) || relayedQuoteReuseProblem(q, opts)
      || answerProblem(q.answer, opts) || reuseAnswerProblem(q, opts));
    if (problem) issues.push({ key: q.id, problem });
  }
  // A question whose entry cannot stand is reported once, as that problem, never also as open.
  const invalid = new Set(issues.map((x) => x.key));
  const open = opts.decisionsOptional ? [] : questions.filter((q) => !q.answer && !invalid.has(q.id)).map((q) => q.id);
  return { questions, open, issues };
}
// The engine's questions by id. One id raised twice (a dashboard on the list page and inside a card) is one question,
// asked for every page that raised it; the first wording stands (`dashboardAudienceIssues` holds the two audiences equal).
// Two raises of one id that disagree on its kind are one question asked two ways: named, never merged.
function derivedById(derived, issues) {
  const byId = new Map();
  for (const q of derived) {
    const seen = byId.get(q.id);
    if (!seen) byId.set(q.id, { ...q, pages: [...(q.pages || [])], answer: null });
    else if (seen.kind === q.kind) seen.pages = [...new Set([...seen.pages, ...(q.pages || [])])];
    else issues.push({ key: q.id, problem: `is raised as \`${seen.kind}\` and as \`${q.kind}\` — one question cannot be both` });
  }
  return byId;
}
// The problems of one entry: an answer to an earlier-run question whose evidence key moved names the question asked
// now; any other entry is checked by its own rules.
function keyedEntryProblems(e, key, engineIds, seen) {
  const replacement = !engineIds.has(key) && replacedBy(key, engineIds);
  if (replacement) {
    return [`answers the question as it stood before that migration's evidence changed — ask \`${replacement}\` and record the answer under that id`];
  }
  return entryProblems(e, key, engineIds.has(key), seen);
}
// The engine's `earlier-run:<folder>@<key>` question for the folder an answered entry names under another evidence
// key, or null.
function replacedBy(key, engineIds) {
  if (!key.startsWith(EARLIER_RUN_PREFIX) || !key.includes("@")) return null;
  const folder = key.slice(0, key.indexOf("@") + 1);
  return [...engineIds].find((id) => id.startsWith(folder)) || null;
}

// One manifest entry as a question: the engine's own question (`base`) keeps its kind, text and pages, and the
// entry adds its answer.
function mergedQuestion(key, e, base) {
  const q = {
    id: key,
    kind: base?.kind || e.kind,
    question: base?.question || e.question.trim(),
    pages: base?.pages || (e.pages || []).filter((p) => !blank(p)).map((p) => p.trim()),
    answer: blank(e.answer) ? null : e.answer.trim(),
  };
  if (choicesOf(key)) q.choice = blank(e.choice) ? null : e.choice.trim();
  return q;
}
// A `section-record` answer names the option the user chose, and a `data-on-open` answer may; a choice with no
// answer is no answer.
function choiceProblems(e, key) {
  const own = choicesOf(key);
  if (!own) return blank(e.choice) ? [] : ["`choice` is read only on a `section-record`, `data-on-open` or `preview-page` question"];
  const options = Object.keys(own.choices).map((c) => "`" + c + "`").join(" or ");
  if (blank(e.answer)) return blank(e.choice) ? [] : ["has a `choice` but no `answer` — record the user's answer in decisions.md and name its D<N>"];
  if (blank(e.choice)) return own.required ? [`\`answer\` needs the option the user chose: \`choice\` ${options}`] : [];
  return Object.hasOwn(own.choices, e.choice.trim()) ? [] : [`\`choice\` must be ${options} (got \`${e.choice}\`)`];
}
function entryProblems(e, key, engineRaised, seen) {
  if (!e || typeof e !== "object" || Array.isArray(e)) return ["must be an object with an `id`"];
  if (blank(e.id)) return ["needs an `id`"];
  if (seen.has(key)) return ["is listed twice — keep one entry per question"];
  const own = ENGINE_PREFIXES.find((x) => key.startsWith(x.prefix));
  if (own && !engineRaised) {
    return [`names \`${key.slice(own.prefix.length)}\`, which is no ${own.what} — the engine raises this question itself, for ${own.raisedFor}`];
  }
  const out = [];
  if (!blank(e.answer) && !DECISION_ID.test(e.answer.trim())) out.push(`\`answer\` must be a D<N> recorded in decisions.md (got \`${e.answer}\`)`);
  if (e.pages !== undefined && !Array.isArray(e.pages)) out.push("`pages` must be a list of page keys");
  out.push(...choiceProblems(e, key));
  if (engineRaised) return out;
  if (!Object.hasOwn(PLAN_QUESTION_KINDS, e.kind)) {
    out.push(`\`kind\` must be one of ${Object.keys(PLAN_QUESTION_KINDS).map((k) => "`" + k + "`").join(", ")} (got \`${e.kind ?? "(none)"}\`)`);
  }
  if (blank(e.question)) out.push("needs `question` — what the user is asked, in product terms");
  return out;
}
// Re-pointing an existing section record takes over a menu entry another package may own, so only the user's own
// answer about that record allows it: an answer that reached the run through someone else (`Via:` — a relaying
// session, an answer book) never does, and the answer must name the record it re-points, in its question or in the
// user's words. An answer whose provenance was not read, or does not show the user's own words, never allows it.
function reuseAnswerProblem(q, opts) {
  if (!q.id.startsWith(SECTION_RECORD_PREFIX) || q.choice !== "reuse") return null;
  const p = opts.decisionProvenance && Object.hasOwn(opts.decisionProvenance, q.answer) ? opts.decisionProvenance[q.answer] : null;
  const instead = `record a new section record (\`choice: "new"\`) or ask the user`;
  if (!blank(p?.via)) {
    return `\`${q.answer}\` reached this run through \`Via: ${p.via.trim()}\` — re-pointing an existing section record needs the user's own answer, asked in this run; ${instead}`;
  }
  if (!userDecision(opts.decisionProvenance, q.answer)) {
    return `\`${q.answer}\` is not the user's own recorded answer — re-pointing an existing section record needs \`Decided by: user\` with the \`Quote:\` of their words in decisions.md; ${instead}`;
  }
  const id = q.id.slice(SECTION_RECORD_PREFIX.length).toLowerCase();
  const shortId = id.slice(0, 8);
  const names = (t) => typeof t === "string" && t.toLowerCase().includes(shortId);
  return names(p.asked) || names(p.quote) ? null
    : `\`${q.answer}\` does not name the section record ${id} in its \`Asked:\` or \`Quote:\` — a re-point needs an answer about that record`;
}
function relayedQuoteReuseProblem(q, opts) {
  const p = opts.decisionProvenance && Object.hasOwn(opts.decisionProvenance, q.answer) ? opts.decisionProvenance[q.answer] : null;
  return !blank(p?.via) && !blank(p.quote) ? reuseAnswerProblem(q, opts) : null;
}
function answerRefProblem(answer, opts) {
  const ref = decisionRefProblem(answer, opts);
  return ref ? `\`${answer}\` ${ref}` : null;
}
function answerProblem(answer, opts) {
  if (opts.decisions && !userDecision(opts.decisionProvenance, answer)) {
    return `\`${answer}\` is not the user's own answer — record it with \`Kind: answer\`, \`Decided by: user\` and the \`Quote:\` of their words`;
  }
  return null;
}

// The D<N> answers `manifest.planQuestions` names: an answer accounts for its decisions.md entry the way a
// deliverable status does, since the plan shows the question it answers.
export const planQuestionAnswers = (entries) => (Array.isArray(entries) ? entries : [])
  .map((e) => (typeof e?.answer === "string" ? e.answer.trim() : "")).filter((d) => DECISION_ID.test(d));

// `manifest.planQuestions` as the plan version hashes it: the questions without their answers, and undefined when
// nothing but answers is left. An answer is the user's reply, given before the approval, and an entry that only
// answers the engine's own question (`{ id, answer }`) adds no question; a question added, removed or reworded
// changes the plan.
export function withoutAnswers(entries) {
  if (!Array.isArray(entries)) return entries;
  const asked = entries
    .map((e) => (e && typeof e === "object" && !Array.isArray(e) ? Object.fromEntries(Object.entries(e).filter(([k]) => k !== "answer" && k !== "choice")) : e))
    .filter((e) => !(e && typeof e === "object" && !Array.isArray(e) && Object.keys(e).every((k) => k === "id")));
  return asked.length ? asked : undefined;
}
