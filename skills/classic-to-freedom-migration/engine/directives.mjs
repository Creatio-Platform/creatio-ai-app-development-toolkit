// USER DIRECTIVES AND DECISION PROVENANCE, read off `decisions.md`.
//
// A `## D<N> — <title>` entry may carry provenance lines under its heading:
//
//   - Kind: directive | answer
//   - Decided by: user | orchestrator | proxy   (proxy: a stand-in answered — an answer book row, the orchestrator
//     picking the default; a `Via:` line naming one makes the entry proxy whatever this line says)
//   - Quote: "<the user's words, verbatim, in the user's language>"
//   - Asked: <the question the answer replies to>
//   - Scope: run | <pageKey>[, <pageKey>…]
//   - Expectation: <one statement a judge can check on the built page>
//   - Closes: `<pageKey>#business-rule:<Attribute>`[, …]   (an answer only: the rule attributes the user accepted as
//     built another way after the plan was approved — see `closedRuleAttributes`)
//   - Plan question: missed | build-only — <what the build learned>   (an answer given after the plan was approved:
//     whether discovery could have asked it before approval — see `questionsAfterApproval`)
//   - Approves: `entity-rule:<Entity>.<Attribute>`[, …]   (an answer only: an entity rule the plan did not list that the
//     user accepted on the object, which reaches every page of it — see `approvedEntityRules`)
//   - Classic source: <the Classic read a statement of the question rests on: a `reads/` file, a schema and member,
//     a `customizations-*` section>   (required when `Asked:` states a fact about the Classic page — see `premisesOf`)
//   - Re-asks: D<N>   (an answer only: the earlier question this one asks again with its Classic fact corrected, which
//     closes that question's premise as superseded — see `premisesOf`)
//   - Via: <who relayed the answer to this run, e.g. another session or an answer book>   (an answer that did not come
//     from the user in this run; a re-point of an existing section record refuses it — see `reuseAnswerProblem`)
//
// A `directive` is an instruction the user gave without being asked ("use the Summaries component"). An `answer`
// is the user's reply to a question the orchestrator asked, including a reply outside the offered options. Both
// are the user's words, so both carry the quote: a paraphrase is where an instruction gets lost or widened, and
// the quote is what a judge compares the paraphrase against.
//
// An entry with none of these lines is a plain decision and is read exactly as before — the file stays one
// append-only log, and an old file parses unchanged. The engine turns each directive into a pair of evidence rows
// on every page its scope names (see `directiveRows` in designspec.mjs): the builder files how it followed the
// directive, and an independent judge rules on that record against the built page.
import path from "node:path";
import { readTextIfPresent } from "./fsatomic.mjs";

const KIND_DIRECTIVE = "directive";
const KIND_ANSWER = "answer";
const KINDS = new Set([KIND_DIRECTIVE, KIND_ANSWER]);
const DECIDED_BY_USER = "user";
const DECIDED_BY_ORCHESTRATOR = "orchestrator";
const DECIDED_BY_PROXY = "proxy";
const DECIDERS = new Set([DECIDED_BY_USER, DECIDED_BY_ORCHESTRATOR, DECIDED_BY_PROXY]);
// WHO ANSWERED, FAIL CLOSED. With no `Via:` line the answer was given in the session itself, and its `Quote:` is the
// user's words. A `Via:` line says the answer came from somewhere else, so it counts as the user's only when it is,
// in full, one of the two forms that name the user's ANSWER and the session it came from: `user session <id>` or
// `the user's answer, relayed from session <id>`, where the id carries a digit. Anything else — an answer book, a
// relayed question an agent answered, "the user's question relayed …", a form with no session id or with more text
// after it — is a proxy's answer, whatever `Decided by:` says: provenance that does not prove the user answered is
// not the user's.
const VIA_USER_FORMS = [
  /^user session [`"']?([\w-]+)[`"']?\.?$/i,
  /^the user['’]s (?:own )?answer,? relayed from (?:user )?session [`"']?([\w-]+)[`"']?\.?$/i,
];
const viaIsUsers = (f) => VIA_USER_FORMS.some((re) => /\d/.test(re.exec(f.via.trim())?.[1] || ""));
const viaStandIn = (f) => !blank(f?.via) && !viaIsUsers(f);
// Who the entry speaks for: `proxy` when a stand-in answered, else its `Decided by:` value.
const deciderOf = (f) => (viaStandIn(f) ? DECIDED_BY_PROXY : f?.decidedBy || "");
// A directive scoped to the whole run applies to every page the plan publishes.
export const RUN_SCOPE = "run";
// What a builder's record must name for a directive row to count as filed: how the directive was followed, and the
// components on the page that carry it. Both are prose a judge can check against the page, never a bare "done".
export const DIRECTIVE_REQUIRES = ["howFollowed", "components"];

// A directive's two rows on a page: `directive:D<N>:filed` (the builder's record) and `directive:D<N>:judged` (the
// review's verdict). The deliverable id is the one field a task row keeps from the plan row, so it is how the cut
// routes the filed row and how the unaccounted-decisions gate finds the decision a row carries.
export const DIRECTIVE_FILED = "filed";
export const DIRECTIVE_JUDGED = "judged";
export const directiveRowId = (id, part) => `directive:${id}:${part}`;
const DIRECTIVE_ROW_ID = /^directive:(D\d+):(\w+)$/;
// `{ id, part }` for a directive row's deliverable id, else null.
export function parseDirectiveRowId(deliverableId) {
  const m = DIRECTIVE_ROW_ID.exec(deliverableId || "");
  return m ? { id: m[1], part: m[2] } : null;
}

// The provenance field each label maps to. Labels are matched case-insensitively, so `Decided By:` and
// `decided by:` are the same field. `Decision:` is no provenance field: its text is kept on the record as
// `decision`, to tell what an orchestrator's choice changes (see `rightsIssues`). Any other `- Label:` line under the
// heading (Rationale, Approved by, Plan version, Affects) is the entry's own prose and is not read here.
const DECISION_LABEL = "decision";
const FIELD_OF = new Map([
  ["kind", "kind"],
  ["decided by", "decidedBy"],
  ["quote", "quote"],
  ["asked", "asked"],
  ["scope", "scope"],
  ["expectation", "expectation"],
  ["closes", "closes"],
  ["plan question", "planQuestion"],
  ["approves", "approves"],
  ["classic source", "classicSource"],
  ["re-asks", "reAsks"],
  ["via", "via"],
]);
// The address lines an answer may repeat, one address per line: every line counts. Any other field keeps its first
// line.
const ADDRESS_LIST_FIELDS = new Set(["approves", "closes"]);
// The `## D<N> — <title>` heading grammar.
const DECISION_HEADING = /^#{1,6}\s+D(\d+)\b(.*)$/;
const ANY_HEADING = /^(#{1,6})\s/;
// A field label: letters, spaces and hyphens (`Re-asks`), starting with a letter.
const LABEL = /^[A-Za-z][A-Za-z -]*$/;
// `- Quote: …`, `* Quote: …`, `- **Quote:** …` and `- **Quote**: …` are one field: `{ label, value }`, or null for
// any other line. Split at the first colon by hand rather than by one regex over the whole line, so a long line
// costs one pass.
function fieldLine(line) {
  const s = line.trimStart();
  if (!(s.startsWith("- ") || s.startsWith("* "))) return null;
  const body = s.slice(2).trimStart();
  const colon = body.indexOf(":");
  if (colon < 0) return null;
  const label = body.slice(0, colon).replaceAll("**", "").trim();
  if (!LABEL.test(label)) return null;
  let value = body.slice(colon + 1);
  if (value.startsWith("**")) value = value.slice(2);
  return { label, value: value.trim() };
}
// The pair of quote marks a person types around a quotation is not part of it. Only ONE wrapping pair is removed,
// so a quotation that itself ends in a quoted word keeps its inner marks.
const CLOSING_MARKS = new Map([['"', '"'], ["'", "'"], ["“", "”"], ["„", "“”"], ["«", "»"], ["‘", "’"]]);
function unwrapQuote(v) {
  const closing = CLOSING_MARKS.get(v[0]);
  return v.length >= 2 && closing?.includes(v.at(-1)) ? v.slice(1, -1).trim() : v;
}
function stripTicks(raw) {
  const s = String(raw).trim();
  let from = 0;
  let to = s.length;
  while (from < to && s[from] === "`") from++;
  while (to > from && s[to - 1] === "`") to--;
  return s.slice(from, to).trim();
}
function cleanValue(field, raw) {
  const v = String(raw || "").trim();
  if (field === "quote") return unwrapQuote(v);
  if (field === "kind" || field === "decidedBy") return stripTicks(v).toLowerCase();
  return v;
}
// A heading's title: the text after `D<N>`, with the separator that follows the id stripped.
function headingTitle(raw) {
  return String(raw || "").replace(/^[\s—–:.-]+/, "").trim();
}

// An `Approved by:` or `Plan version:` line, with or without a list marker, bold or backticks, as
// `{ label: "approved by" | "plan version", value }`; null for any other line. The value is read with the marks
// dropped, so `` Plan version: `plan-4f9c` `` names the version `plan-4f9c`.
const APPROVED_BY = "approved by";
const PLAN_VERSION = "plan version";
// A line with its list marker, bold and backticks dropped.
export const plainLine = (line) => line.replace(/^\s*[-*]\s*/, "").replaceAll("**", "").replaceAll("`", "").trim();
function approvalField(line) {
  const plain = plainLine(line);
  const colon = plain.indexOf(":");
  const label = colon > 0 ? plain.slice(0, colon).trim().toLowerCase() : "";
  return label === APPROVED_BY || label === PLAN_VERSION ? { label, value: plain.slice(colon + 1).trim() } : null;
}
// THE DECISION LOG, the one reader of `decisions.md` entries: every `D<N>` heading entry as
// `{ id, title, fields, afterApproval, body }`, in file order; whether the plan's approval is recorded (`approved`);
// and every entry with a non-empty `Approved by:` as the `Plan version:` lines it holds (`approvals`,
// `[[line, version], …]` per entry, in file order). A later heading for the same id replaces the earlier one, the
// way the decision titles are read. Only heading entries carry provenance: a table row or a plain line has no place
// for the field lines.
//
// An ENTRY runs from its heading to the next heading of the same or a higher level, or to the next `D<N>` heading;
// a deeper heading that is not a `D<N>` (`### Details` under `## D1`) stays inside it. A level-1 heading is the
// document's title (`# Decisions And Approvals`), not an entry, so like the text before the first heading it ends at
// any heading. The approval is the entry that holds both a non-empty `Approved by:` and a non-empty
// `Plan version:`; `afterApproval` marks a decision that follows the first one.
export function parseDecisionLog(text) {
  const log = { byId: new Map(), cur: null, approved: false, approvals: [], entry: newEntry(Infinity), seq: 0 };
  for (const line of String(text || "").split(/\r?\n/)) {
    const level = ANY_HEADING.exec(line)?.[1].length;
    const decision = level ? DECISION_HEADING.exec(line) : null;
    if (decision || level <= log.entry.level) openEntry(log, decision, level);
    else readEntryLine(log, line);
  }
  closeEntry(log);
  return { records: [...log.byId.values()], approved: log.approved, approvals: log.approvals };
}
// `level`: the heading level that opened the entry; a heading at or above it ends the entry. The text before the
// first heading and a title ends at any heading.
const TITLE_LEVEL = 1;
const newEntry = (level) => ({ level: level > TITLE_LEVEL ? level : Infinity, approvedBy: false, versions: [] });
// The entry ends: it was the approval when it held both approval fields.
function closeEntry(log) {
  const { approvedBy, versions } = log.entry;
  if (approvedBy) log.approvals.push(versions);
  if (approvedBy && versions.some(([, v]) => v !== "")) log.approved = true;
}
// A heading opens an entry; a `D<N>` heading opens a decision record. A later heading for the same id amends the
// entry, which was decided where it was first recorded.
function openEntry(log, h, level) {
  closeEntry(log);
  log.entry = newEntry(level);
  if (!h) { log.cur = null; return; }
  const id = `D${h[1]}`;
  const first = log.byId.get(id);
  // `firstAt`: where the id FIRST appears in the file. An amendment (a later heading for the same id) replaces the
  // entry's fields but not its place in the log's chronology.
  log.cur = { id, title: headingTitle(h[2]), fields: {}, afterApproval: first ? first.afterApproval : log.approved,
    firstAt: first ? first.firstAt : log.seq++, body: [] };
  log.byId.delete(id);
  log.byId.set(id, log.cur);
}
function readEntryLine(log, line) {
  const approval = approvalField(line);
  if (approval?.label === APPROVED_BY && approval.value !== "") log.entry.approvedBy = true;
  if (approval?.label === PLAN_VERSION) log.entry.versions.push([line, approval.value]);
  if (!log.cur) return;
  log.cur.body.push(line);
  const f = fieldLine(line);
  if (f?.label.toLowerCase() === DECISION_LABEL && log.cur.decision === undefined) log.cur.decision = f.value;
  const field = f && FIELD_OF.get(f.label.toLowerCase());
  if (!field) return;
  const prev = log.cur.fields[field];
  if (prev === undefined) { log.cur.fields[field] = cleanValue(field, f.value); return; }
  if (!ADDRESS_LIST_FIELDS.has(field)) return;
  const have = scopeKeys(prev);
  const added = scopeKeys(cleanValue(field, f.value)).filter((k) => !have.includes(k));
  if (added.length) log.cur.fields[field] = [...have, ...added].join(", ");
}
export const parseDecisionRecords = (text) => parseDecisionLog(text).records;

// THE QUESTIONS ASKED AFTER THE PLAN WAS APPROVED. Every `Kind: answer` entry that follows the approval is a question
// the build stopped on. Its `Plan question:` line says whether discovery could have asked it before approval:
// `missed` (it could) or `build-only` with what the build learned that discovery could not (a platform limit met
// while saving, a fact only the built page shows). An answer without the line is counted as missed, so an
// unclassified question never hides the gap. `log` is `parseDecisionLog`'s result. `planAnswers` are the D<N> the
// plan's questions name as their answers (`manifest.planQuestions`): those were asked as plan questions, wherever
// the log records them.
//   → `{ approved, questions: [{ id, title, planQuestion, reason }], missed: [ids] }`
const PLAN_QUESTION_MISSED = "missed";
export const PLAN_QUESTION_BUILD_ONLY = "build-only";
export function questionsAfterApproval({ records = [], approved = false } = {}, planAnswers = []) {
  const asPlan = new Set(planAnswers);
  const questions = records.filter((r) => r.afterApproval && r.fields.kind === KIND_ANSWER && !asPlan.has(r.id))
    .map((r) => ({ id: r.id, title: r.title, ...planQuestionValue(r.fields.planQuestion) }));
  return { approved, questions, missed: questions.filter((q) => q.planQuestion !== PLAN_QUESTION_BUILD_ONLY).map((q) => q.id) };
}
// `build-only — <reason>` → `{ planQuestion: "build-only", reason }`; no line → `planQuestion: null` (counted missed).
// Read by hand, word then separator, so a long value costs one pass.
const REASON_SEPARATORS = "—–:-";
function planQuestionValue(raw) {
  const s = stripTicks(String(raw || ""));
  const word = /^[a-z-]+/i.exec(s);
  if (!word) return { planQuestion: null, reason: "" };
  const rest = stripTicks(s.slice(word[0].length));
  let i = 0;
  while (i < rest.length && REASON_SEPARATORS.includes(rest[i])) i++;
  return { planQuestion: word[0].toLowerCase(), reason: rest.slice(i).trim() };
}
// A `Plan question:` line that does not classify the answer: an unknown value, or `build-only` with no reason.
function planQuestionIssues(r) {
  if (blank(r.fields?.planQuestion)) return [];
  const { planQuestion, reason } = planQuestionValue(r.fields.planQuestion);
  if (planQuestion !== PLAN_QUESTION_MISSED && planQuestion !== PLAN_QUESTION_BUILD_ONLY) {
    return [`\`Plan question: ${r.fields.planQuestion}\` is not \`${PLAN_QUESTION_MISSED}\` or \`${PLAN_QUESTION_BUILD_ONLY} — <what the build learned>\``];
  }
  if (planQuestion === PLAN_QUESTION_BUILD_ONLY && !reason) {
    return [`\`Plan question: ${PLAN_QUESTION_BUILD_ONLY}\` needs the reason — what the build learned that discovery could not`];
  }
  return [];
}

// The log of `<migrationDir>/decisions.md`; an empty one when the file is absent. Any other read failure is thrown
// with the file's path: a decisions.md that exists but cannot be read would otherwise drop every directive in it
// without a word.
export function readDecisionLog(migrationDir) {
  return parseDecisionLog(readTextIfPresent(path.join(migrationDir, "decisions.md")) ?? "");
}
export const readDecisionRecords = (migrationDir) => readDecisionLog(migrationDir).records;

// What keeps a `D<N>` a manifest entry names from resolving, or null: not shaped `D<N>`, no decisions.md read (none
// is required in a mode that sets `decisionsOptional`), or an id decisions.md does not hold. `decisions` is the id →
// title Map of decisions.md.
export const DECISION_ID = /^D\d+$/;
export function decisionRefProblem(d, { decisions, decisionsOptional }) {
  if (typeof d !== "string" || !DECISION_ID.test(d)) return "is not a D<N>";
  if (!decisions) return decisionsOptional ? null : "cannot be resolved: no decisions.md was read — plan with `--out` into the migration folder that holds decisions.md";
  return decisions.has(d) ? null : "does not resolve to an entry in decisions.md";
}

// `Scope: main, typed:Product` → ["main", "typed:Product"]. Commas separate keys; backticks around a key are
// formatting.
export function scopeKeys(scope) {
  return String(scope || "").split(",").map(stripTicks).filter(Boolean);
}

// The directives the plan builds from, shaped for the planner: `Kind: directive` entries with an expectation and a
// scope. An incomplete one is left out here and named by `provenanceIssues` instead — a row asking a builder to meet
// an unstated expectation could never be judged.
export function directivesOf(records) {
  return (records || [])
    .filter((r) => r.fields?.kind === KIND_DIRECTIVE && !blank(r.fields.expectation) && scopeKeys(r.fields.scope).length)
    .map((r) => ({
      id: r.id,
      title: r.title,
      quote: r.fields.quote || "",
      expectation: r.fields.expectation,
      scope: scopeKeys(r.fields.scope),
    }));
}

// Does `directive` apply to the page published under `pageKey`?
export const directiveCovers = (directive, pageKey) =>
  directive.scope.includes(RUN_SCOPE) || directive.scope.includes(pageKey);

// THE RULE ATTRIBUTES A USER'S ANSWER CLOSES, as `[{ key, decision }]`. A business rule the user accepts mid-build as
// built another way is an answer given after the approval: recording it in `manifest.deliverableStatus` would move
// the plan version and send the whole plan back for re-approval over one accepted row. The `Closes:` line of the
// answer carries the same address instead, and decisions.md is outside the plan version. Only a business-rule
// address is read here, and only from an entry the user decided in their own words: the other statuses drop or
// re-open a deliverable, which is a planning choice the approved plan has to show.
const RULE_ATTRIBUTE_KEY = /^[^#\s]+#business-rule:[^\s#]+$/;
// THE OBJECT-WIDE CHANGES A USER'S ANSWER APPROVES (`Approves:`). Each reaches every page of its object, so it stands
// only on the user's own answer naming it: `entity-rule:<Entity>.<Attribute>` for an entity rule the plan did not
// list (`--verify` flags every other rule it reads on the object), `mixed-navigation:<Entity>` for keeping the
// object's Classic edit card while its related list opens the rebuilt page.
const OBJECT_WIDE_APPROVAL = /^(?:entity-rule:[A-Za-z_]\w*\.[A-Za-z_]\w*|mixed-navigation:[A-Za-z_]\w*)$/;
// A WRITE TO SOMETHING THE RUN DID NOT CREATE (`Approves: write:<kind>:<Name>@<Package>:<operation>:<member>`): a
// schema, a section-registration row or a data binding the customer's own pages use. It stands only on the user's own
// answer naming that kind, that name, the package it lives in, the operation (add, change, replace or remove) and the
// member it writes, so an answer about something else, about the same name in another package, about another
// operation or another member, or one refusing the write, approves no write.
const WRITE_APPROVAL = /^write:(?:schema|section|binding):[^@\s][^@]*@[^@:\s]+:(?:add|change|replace|remove):[^\s:@]+$/i;
// LEAVING A CLASSIC FEATURE OUT (`Approves: omit:<feature>`): a builder's note that drops a feature stands only on
// the user's own answer naming that feature, as the note names it, so the title, the question or other words of the
// answer approve no drop.
const OMIT_APPROVAL = /^omit:\s*`?[\p{L}\d]/iu;
const APPROVES_ADDRESS = { test: (k) => OBJECT_WIDE_APPROVAL.test(k) || WRITE_APPROVAL.test(k) || OMIT_APPROVAL.test(k) };
// One spelling of a write address for comparing: ticks dropped, spaces collapsed, lower case — except the member after
// the last `:`, a JavaScript name, which keeps its case.
export function writeAddressKey(s) {
  const text = String(s || "").replaceAll("`", "").replaceAll(/\s+/g, " ").trim();
  const at = text.lastIndexOf(":");
  return at < 0 ? text.toLowerCase() : text.slice(0, at).toLowerCase() + text.slice(at);
}
const closesFromUser = (f) => f?.kind === KIND_ANSWER && deciderOf(f) === DECIDED_BY_USER && !blank(f.quote);
const USER_ANSWER_ONLY = `only on the user's own answer — \`Kind: ${KIND_ANSWER}\`, \`Decided by: ${DECIDED_BY_USER}\` and a \`Quote:\``;
// The address lines a user's answer may carry, each with the shape its addresses must have.
const ANSWER_LINES = [
  { field: "closes", label: "Closes:", acts: "closes a rule", re: RULE_ATTRIBUTE_KEY,
    shape: "a business-rule attribute (`<pageKey>#business-rule:<Attribute>`)" },
  { field: "approves", label: "Approves:", acts: "approves an object-wide change", re: APPROVES_ADDRESS,
    shape: "an object-wide change (`entity-rule:<Entity>.<Attribute>` or `mixed-navigation:<Entity>`) or a write the run"
      + " did not create (`write:<schema|section|binding>:<Name>@<Package>:<add|change|replace|remove>:<Member>`)"
      + " or a Classic feature left out (`omit:<feature>`)" },
];
// The well-formed addresses of one line across the user's own answers, as `[{ key, decision }]`, in file order.
function userAnswerKeys(records, field, re) {
  return (records || []).filter((r) => closesFromUser(r.fields))
    .flatMap((r) => scopeKeys(r.fields[field]).filter((k) => re.test(k)).map((key) => ({ key, decision: r.id })));
}
export function closedRuleAttributes(records) {
  return userAnswerKeys(records, "closes", RULE_ATTRIBUTE_KEY);
}
// `{ "<address>": "D<N>" }` for every address a user's answer approves; the first answer approving one counts.
export function approvedObjectWide(records) {
  const out = {};
  for (const { key, decision } of userAnswerKeys(records, "approves", OBJECT_WIDE_APPROVAL)) {
    if (!Object.hasOwn(out, key)) out[key] = decision;
  }
  return out;
}
// `Map<D<N>, Set<write address key>>`: the writes each of the user's own answers approves.
export function approvedWrites(records) {
  const out = new Map();
  for (const { key, decision } of userAnswerKeys(records, "approves", WRITE_APPROVAL)) {
    if (!out.has(decision)) out.set(decision, new Set());
    out.get(decision).add(writeAddressKey(key));
  }
  return out;
}
// One spelling of a feature name for comparing: lower case, words only, single spaces.
export const featureKey = (s) => String(s || "").toLowerCase().replaceAll(/[^\p{L}\d]+/gu, " ").trim();
// `Map<D<N>, Set<feature key>>`: the Classic features each of the user's own answers approves leaving out.
export function approvedOmissions(records) {
  const out = new Map();
  for (const { key, decision } of userAnswerKeys(records, "approves", OMIT_APPROVAL)) {
    if (!out.has(decision)) out.set(decision, new Set());
    out.get(decision).add(featureKey(key.slice(key.indexOf(":") + 1)));
  }
  return out;
}
// The ids of the entries that are the user's own answers — the only decisions that can approve an object-wide change.
export function userAnswerIds(records) {
  return new Set((records || []).filter((r) => closesFromUser(r.fields)).map((r) => r.id));
}
// An address line that addresses nothing is named, never dropped: on an entry that is not the user's own answer,
// and for each address of the wrong shape.
function answerLineIssues(r) {
  return ANSWER_LINES.flatMap(({ field, label, acts, re, shape }) => {
    const keys = scopeKeys(r.fields?.[field]);
    if (!keys.length) return [];
    if (!closesFromUser(r.fields)) {
      return [`\`${label}\` ${acts} ${USER_ANSWER_ONLY}`];
    }
    return keys.filter((k) => !re.test(k)).map((k) => `\`${label}\` names \`${k}\`, which is not ${shape}`);
  });
}
// Who decided each entry, how it reached the run, and in what words: `{ D<N>: { decidedBy, quote, asked, via } }`
// for the entries that carry any of those lines, as a plain object so it rides on a run result the way the
// directives do. An entry without provenance is absent, which reads as "not the user's own words".
export function provenanceById(records) {
  const out = {};
  for (const r of records || []) {
    const f = r.fields || {};
    if ([f.decidedBy, f.quote, f.asked, f.via].some((x) => !blank(x))) {
      out[r.id] = { decidedBy: deciderOf(f), quote: f.quote || "", asked: f.asked || "", via: f.via || "" };
    }
  }
  return out;
}
// The user's own decision `id`: `Decided by: user` with the quote of their words, or null.
export function userDecision(provenance, id) {
  const p = provenance && Object.hasOwn(provenance, id) ? provenance[id] : null;
  return p?.decidedBy === DECIDED_BY_USER && !blank(p.quote) ? p : null;
}

// The entries the orchestrator decided on its own or a stand-in answered. The final report lists them, so the user
// sees every choice that was made without asking them.
export function orchestratorDecisions(records) {
  return (records || []).filter((r) => [DECIDED_BY_ORCHESTRATOR, DECIDED_BY_PROXY].includes(deciderOf(r.fields)))
    .map((r) => ({ id: r.id, title: r.title }));
}

export const blank = (v) => typeof v !== "string" || v.trim() === "";
// Does the entry use the provenance format at all? An older entry may carry a free-text `Decided by:` (a person's
// name) and nothing else; it is a plain decision, and its value is not checked against `user` / `orchestrator`.
const usesProvenance = (f) => ["kind", "quote", "asked", "scope", "expectation"].some((k) => !blank(f[k]));
function fieldIssues(r) {
  const f = r.fields;
  const out = [];
  if (!blank(f.kind) && !KINDS.has(f.kind)) out.push(`\`Kind: ${f.kind}\` is not one of \`${KIND_DIRECTIVE}\` / \`${KIND_ANSWER}\``);
  if (usesProvenance(f) && !blank(f.decidedBy) && !DECIDERS.has(f.decidedBy)) {
    out.push(`\`Decided by: ${f.decidedBy}\` is not one of \`${DECIDED_BY_USER}\` / \`${DECIDED_BY_ORCHESTRATOR}\` / \`${DECIDED_BY_PROXY}\``);
  }
  return out;
}
// A directive and an answer are the user's own words, so neither can be recorded as the orchestrator's.
function userWordsIssues(r) {
  const f = r.fields;
  const out = [];
  const userKind = f.kind === KIND_DIRECTIVE || f.kind === KIND_ANSWER;
  if (f.decidedBy === DECIDED_BY_USER && viaStandIn(f)) {
    out.push(`\`Via:\` is not one of the forms that name the user's answer and its session (\`user session <id>\`, \`the user's answer, relayed from session <id>\`), so the entry is \`Decided by: ${DECIDED_BY_PROXY}\` — an answer a stand-in gave is never the user's own`);
  } else if (userKind && !(f.kind === KIND_ANSWER && f.decidedBy === DECIDED_BY_PROXY) && f.decidedBy !== DECIDED_BY_USER) {
    out.push(`a \`${f.kind}\` is the user's own words, so it needs \`Decided by: ${DECIDED_BY_USER}\`; record a choice you made yourself as its own entry with \`Decided by: ${DECIDED_BY_ORCHESTRATOR}\``);
  }
  if ((f.kind === KIND_DIRECTIVE || deciderOf(f) === DECIDED_BY_USER) && blank(f.quote)) {
    out.push(`\`Decided by: ${DECIDED_BY_USER}\` needs \`Quote:\` — the user's words verbatim, in their language; a decision the user did not state in words is the orchestrator's`);
  }
  if (f.kind === KIND_ANSWER && blank(f.asked)) out.push("an `answer` needs `Asked:` — the question it replies to");
  return out;
}
function directiveIssues(r, pageKeys) {
  const f = r.fields;
  if (f.kind !== KIND_DIRECTIVE) return [];
  const out = [];
  if (blank(f.expectation)) out.push("a `directive` needs `Expectation:` — one statement a judge can check on the built page");
  const keys = scopeKeys(f.scope);
  if (!keys.length) {
    out.push(`a \`directive\` needs \`Scope:\` — \`${RUN_SCOPE}\` or the page key(s) it applies to`);
  } else if (Array.isArray(pageKeys)) {
    const published = new Set(pageKeys);
    const unknown = keys.filter((k) => k !== RUN_SCOPE && !published.has(k));
    if (unknown.length) {
      out.push(`\`Scope:\` names ${unknown.map((k) => "`" + k + "`").join(", ")}, which this plan publishes no page under`
        + ` (published: ${pageKeys.map((k) => "`" + k + "`").join(", ") || "none"}) — a directive no page carries reaches no builder`);
    }
  }
  return out;
}

// DECISION PREMISES. A question that tells the user what the Classic page does ("these fields are not on the card,
// in Classic either") steers the answer: a false statement there closes a feature the user never knowingly gave up.
// So a question that states a Classic fact names the Classic read it rests on (`Classic source:`), and a judge who
// did not ask it reads that source and rules on the statement (`judge["premise:D<N>"]`). The statement is found by
// the word "Classic" in the question, in the languages the questions are asked in.
const STATES_CLASSIC_FACT = /\bclassic\b|класичн|классическ|klasyczn/i;
export const premiseId = (id) => `premise:${id}`;
const statesClassicFact = (f) => STATES_CLASSIC_FACT.test(f?.asked || "");
// A RE-ASKED PREMISE. A premise ruled false is answered by asking the question again with the fact corrected; the new
// answer names the one it re-asks (`Re-asks: D<N>`), and the original premise is then SUPERSEDED: what the user decided
// now rests on the new question, whose own corrected statement is a premise of its own a judge rules on. A re-ask counts
// only on the user's own answer, stating a Classic fact with its source (a missing source is `premiseIssues`'), naming
// other entries whose questions stated one — anything less is a provenance issue and supersedes nothing. One answer may
// re-ask several questions (`Re-asks: D39, D47`).
// A re-ask names an EARLIER entry: the question is asked again after its answer, so a target at or after the re-ask in
// the log (itself, a later entry, a cycle) supersedes nothing — otherwise two entries re-asking each other would close
// both premises without a judge's ruling on either.
// The chronology is the order in which ids FIRST appear (`firstAt`, set by the parser); a record built without it falls
// back to its position in the list.
const recordsById = (records) => new Map((records || []).map((r, i) => [r.id, { ...r, at: r.firstAt ?? i }]));
function reAskTargetProblem(r, target, byId) {
  const unresolved = decisionRefProblem(target, { decisions: byId });
  if (unresolved) return `\`Re-asks:\` names \`${target}\`, which ${unresolved}`;
  if (byId.get(target).at >= byId.get(r.id).at) return `\`Re-asks:\` names \`${target}\`, which is not an earlier entry — a re-ask follows the question it asks again`;
  return statesClassicFact(byId.get(target).fields) ? null
    : `\`Re-asks:\` names \`${target}\`, whose question states no Classic fact — there is no premise to supersede`;
}
function reAskIssues(r, byId) {
  const targets = scopeKeys(r.fields?.reAsks);
  if (!targets.length) return [];
  if (!closesFromUser(r.fields)) return [`\`Re-asks:\` closes an earlier premise ${USER_ANSWER_ONLY}`];
  if (!statesClassicFact(r.fields)) return ["a re-ask corrects a Classic fact, so its `Asked:` states the corrected fact — a judge checks it in place of the original"];
  return targets.map((t) => reAskTargetProblem(r, t, byId)).filter(Boolean);
}
// `{ D<N>: D<M> }`: each premise a valid re-ask supersedes, by the LAST entry that re-asks it.
function supersededPremises(records) {
  const byId = recordsById(records);
  const out = new Map();
  for (const r of records || []) {
    if (blank(r.fields.classicSource) || reAskIssues(r, byId).length) continue;
    for (const t of scopeKeys(r.fields.reAsks)) out.set(t, r.id);
  }
  return out;
}
// The entries whose question states a Classic fact, each with the question, the source it cites and the entry that
// re-asks it (`supersededBy`, or null).
export function premisesOf(records) {
  const superseded = supersededPremises(records);
  return (records || []).filter((r) => statesClassicFact(r.fields))
    .map((r) => ({ id: r.id, title: r.title, asked: r.fields.asked, source: r.fields.classicSource || "", supersededBy: superseded.get(r.id) || null }));
}
function premiseIssues(r) {
  if (!statesClassicFact(r.fields) || !blank(r.fields.classicSource)) return [];
  return ["`Asked:` states a fact about the Classic page, so it needs `Classic source:` — the Classic read the statement"
    + " comes from (a `reads/` file, a schema and member, a `customizations-*` section); a judge checks the statement against it"];
}

// WHO MAY SEE IT IS THE USER'S CALL. Access rights decide who sees a dashboard, a list or a record; dropping or
// changing them on the way to Freedom shows data to people Classic kept it from. The orchestrator may not make that
// choice on its own, also not when the user delegated "the minor points": an entry the orchestrator decided whose
// title or decision drops or changes who may see something is a problem until the user answers it (a plan question
// of kind `access-rights`, recorded as their own answer). An entry that only mentions rights ("relies on the object's
// record rights; nothing changes") is no change.
const SPEAKS_OF_RIGHTS = [
  /\b(?:access|read|view|record|dashboard)[- ]rights?\b/i,
  /\bpermissions? to (?:see|view|read)\b/i,
  /\baudience\b/i,
  /прав[аио]? доступ|uprawnie\S* dost|prawa dost/i,
];
// "no" / "without", then at most "any" and a "per-…" word, then an optional kind of right, then the rights:
// "no per-dashboard access rights", "without any rights" — never "no new rights", where another word comes between.
const NEGATIONS = new Set(["no", "without"]);
const RIGHT_KINDS = new Set(["access", "read", "view", "record", "dashboard"]);
const RIGHT_WORDS = new Set(["right", "rights", "permission", "permissions"]);
function deniesRights(text) {
  const words = text.toLowerCase().split(/[^a-z-]+/);
  return words.some((w, i) => NEGATIONS.has(w) && rightsFollow(words, i + 1));
}
function rightsFollow(words, at) {
  let i = at;
  if (words[i] === "any") i++;
  if (words[i]?.startsWith("per-")) i++;
  if (RIGHT_KINDS.has(words[i])) i++;
  return RIGHT_WORDS.has(words[i]);
}
// The wording of a change: "no" / "without" right before the rights it drops ("no per-dashboard access rights", not
// "no new rights are needed"), a word that drops or widens shortly before what it drops, or the audience made everyone.
const CHANGES_RIGHTS = [
  { test: deniesRights },
  /\b(?:lose|loses|lost)\b[^.;\n]{0,40}(?:rights?|permissions?|audience)/i,
  /\b(?:drop|remov|ignor|loosen|widen)\w*\b[^.;\n]{0,40}(?:rights?|permissions?|audience)/i,
  /\b(?:visible|shown|available) to (?:all|everyone|every user|anyone)\b/i,
  /\beveryone (?:who|that) can open\b/i,
  /без прав|bez uprawnie/i,
];
function rightsIssues(r) {
  const f = r.fields;
  const text = `${r.title}\n${r.decision || ""}`;
  if (![DECIDED_BY_ORCHESTRATOR, DECIDED_BY_PROXY].includes(deciderOf(f)) || !SPEAKS_OF_RIGHTS.some((re) => re.test(text)) || !CHANGES_RIGHTS.some((re) => re.test(text))) return [];
  return ["is the orchestrator's choice about access rights — who may see or change something is the user's to decide:"
    + " ask it (a plan question of kind `access-rights`) and record their answer with `Decided by: user` and the `Quote:` of their words"];
}

// Every provenance problem as `{ key, problem }`, keyed by the entry's D<N>. `pageKeys` is the list of page keys
// the plan publishes; without it a directive's scope is checked for presence only.
export function provenanceIssues(records, pageKeys = null) {
  const byId = recordsById(records);
  return (records || []).flatMap((r) => [...fieldIssues(r), ...userWordsIssues(r), ...directiveIssues(r, pageKeys), ...answerLineIssues(r),
    ...planQuestionIssues(r), ...premiseIssues(r), ...reAskIssues(r, byId), ...rightsIssues(r)]
    .map((problem) => ({ key: r.id, problem })));
}
