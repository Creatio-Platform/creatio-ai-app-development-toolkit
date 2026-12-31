// THE MIGRATION RESULT REPORT — the ONE artifact an orchestrated run closes on.
//
// Before this module the run ended on two files that disagreed. `--verify` printed the plan-vs-built table and a
// verdict computed from its machine rows alone ("2 machine row(s) not confirmed"); `build-tasks/index.md` — the
// ledger the sub-agents actually wrote — said 10 done, 5 open, 3 partial, three handlers recorded NOT BUILT because
// they need a decision. The agent presented the first and the user read a nearly-green run. Measured on the
// Applicants migration, 2026-09-17.
//
// So the report is computed from BOTH sources and its verdict is the conjunction: a run is COMPLETE only when
// every task is closed, no plan item stands recorded as not built without a recorded decision, no boundary was
// asserted without one, and every machine-checked item is present. Anything short of that is NOT COMPLETE, and the
// first thing the reader sees is the reason, in the order a person has to act on them.
//
// WRITTEN FOR THE PERSON WHO OWNS THE MIGRATION, not for the engine. Reviewed line by line with that reader
// (2026-09-17), which fixed the vocabulary and the shape:
//   · "plan item", never "deliverable" — the plan the user approved never used that word;
//   · a page is named by its Freedom schema (`UsrApplicantsFreedom_FormPage`), never by the engine's key (`main`);
//   · a `needs-decision` row states WHICH decision is needed, read from a marker the build agent writes;
//   · a boundary the agent closed with a recorded decision (`D<N>`, `Adjustment N`) is information; one closed
//     without is the only thing that needs an answer;
//   · the ledger table says WHO confirmed each plan item per task (on the built page / by review / nobody yet — manually);
//   · the dispatch gate is the engine's own safeguard and is not reported here at all — the reader does not care
//     which context closed a task; the engine still fails the run over it on stderr;
//   · the engine's own preparation task (the reference cache) is not a plan task and is not listed.
//
// Pure rendering: reads the run result, the verify result, the merged task set and (read-only) the migration
// folder's decisions.md / plan.md; writes nothing.
import path from "node:path";
import { readTextIfPresent } from "./fsatomic.mjs";
import { esc, planGaps, dataWritingPages, pageTitleOf, adjustmentsSection, isFiledModule, ACCEPTED_IMPORT_MARK } from "./designspec.mjs";
import { holdsBlocks } from "./block-sizing.mjs";
import { baseTabsSection, classicStepsSection, designerBindingsSection, processRepointSection } from "./manual-handover.mjs";
import { readStandChanges, standChangeReasons, standChangesSection, addOnTarget, userRefs, ADD_ON_ENTITY_RULES, isPageOnlyAddOn } from "./stand-changes.mjs";
import { readDecisionLog, parseDecisionLog, orchestratorDecisions, questionsAfterApproval, PLAN_QUESTION_BUILD_ONLY, approvedObjectWide, approvedWrites, userAnswerIds, approvedOmissions, featureKey } from "./directives.mjs";
import { unreadableLedger, notBuiltOpenItems, CHECK_MARKER, verifierGapLines, verifierGapHolds, assertedBoundaryRows, unreadableImports, statusMark, ARTIFACT_REFS, notesMarker, notesMarkers, findTaskByHandle, writesPage, readWorklogBrowserAnswer, browserAnswerOf,
  worklogFieldValues, addModeChecks, keptCounters, STAND_DATA_FIELD, STAND_DATA_MARKER,
  S_DONE, S_NOT_APPLICABLE, S_WONT_DO, S_POSTPONED, S_PARTIAL, S_IN_PROGRESS, S_TODO, S_BLOCKED, REFUSED_UNREADABLE,
  O_BUILT, O_NOT_BUILT, O_NOT_APPLICABLE, O_WONT_DO, O_POSTPONED } from "./tasks.mjs";

const brief = (s, n = 110) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cell = (s) => esc(String(s ?? ""));
// The same label rendered from the plan and read back from a task file can differ in the backtick the renderer
// escapes to (` vs ˋ) and in whitespace — nothing else. Normalised once so rows join across the two sources.
const labelKey = (s) => String(s || "").replaceAll("ˋ", "`").replace(/\s+/g, " ").trim();

// --- the markers a build agent writes under `## Notes` --------------------------------------------------------
// `Decision needed (row N): <question + options>` on a `not-built — needs-decision` row, and
// `Check on stand (row N): <what to open → what is expected>` on a row only a person can confirm. Both are one
// line; both are read verbatim. The FALLBACK is honest, not clever: the sentence(s) of the row's own notes block
// that talk about a decision, trimmed — and when there is nothing to find, the report says the agent did not
// state the question, which is itself the finding.
export const DECISION_MARKER = notesMarker("Decision needed");
// The FIRST line of each row: the report quotes one sentence per row.
const markers = (notes, re) => new Map([...notesMarkers(notes, re)].map(([n, values]) => [n, values[0]]));
// `Browser checks: N — <what each check answered>`, the line every page-writing task writes under `## Notes`. The
// number decides the verdict; the prose is not judged, only quoted beside each exercised page in the result report,
// so a person reads what the builder says each check answered instead of trusting a typed number. null when the
// task wrote no such line, which the verdict counts as 0. Only a FIELD line counts: one that opens with the label,
// as plain text or a list item. A quoted line (`>`), a line inside a code fence and a mention mid-sentence or in
// inline code are prose about the line, such as the brief's own example, and never set the count. Of the field
// lines the LAST wins, so a builder corrects its count by writing the line again.
const BROWSER_CHECKS = /^[\s*-]*Browser checks[\s:*]*(\d+)/i;
// `Page saved: no` — the task saved nothing to its page's body (it recorded outcomes, read the stand, or changed a
// client module only), so the page stands as the previous save left it. Read like the count: a field line, the
// last one wins.
const PAGE_SAVED = /^[\s*-]*Page saved[\s:*]*(yes|no)\b/i;
const FENCE = /^\s*(`{3,}|~{3,})/;
// The LAST field line of `notes` matching `re` outside a fenced block, as `{ m, line }`; null when none does.
function lastNotesLine(notes, re) {
  let found = null;
  let fence = null;
  for (const line of String(notes || "").split(/\r?\n/)) {
    const f = FENCE.exec(line);
    if (f) {
      if (!fence) fence = f[1];
      else if (f[1].startsWith(fence)) fence = null;
      continue;
    }
    const m = fence ? null : re.exec(line);
    if (m) found = { m, line };
  }
  return found;
}
// What a marker line says after its marker, without the dash that separates them.
const tailOf = ({ line, m }) => line.slice(m[0].length).trim().replace(/^[—–-]+/, "").trim();
function browserChecksLine(notes) {
  const found = lastNotesLine(notes, BROWSER_CHECKS);
  if (!found) return null;
  return { n: Number(found.m[1]), text: tailOf(found) };
}
// `Layout check: measured — <what the script answered>` or `Layout check: not checked — <why>`, the line a page-writing
// task writes beside its count: whether the heights of the page's blocks were measured on the running page. Read like
// the count. Only an answer that says `none stretched` is `clean`: a stretched block, a script that measured nothing
// and an answer in other words are each shown to a person.
const LAYOUT_CHECK = /^[\s*-]*Layout check[\s:*]*(measured|not checked)\b[\s*]*/i;
export function layoutCheckOf(notes) {
  const found = lastNotesLine(notes, LAYOUT_CHECK);
  if (!found) return null;
  const measured = found.m[1].toLowerCase() === "measured";
  const text = tailOf(found);
  return { measured, clean: measured && /none stretched/i.test(text), text };
}
export const browserChecksOf = (notes) => browserChecksLine(notes)?.n ?? null;
// Whether the task saved its page's body. Only an explicit `Page saved: no` says it did not: a task that does not
// say so is taken to have saved, so a missing line can only ask for a check, never excuse one.
export const savedPage = (notes) => lastNotesLine(notes, PAGE_SAVED)?.m[1].toLowerCase() !== "no";
// The cap a task's browser checks are held to: the second only confirms a fix the first one found.
const BROWSER_CHECK_CAP = 2;
// A task that saved something on its page: closed `done`, or `partial` with part of it built. One closed
// `wont-do` / `not-applicable` saved nothing, and a `postponed` one has not built yet, so neither owes a check.
const BUILT_STATUSES = new Set([S_DONE, S_PARTIAL]);
// WHICH BUILT PAGES A BROWSER CHECK EXERCISED. A page is the artifact its page-writing tasks write; it is exercised
// when a check was made after its LAST SAVE — the last of those tasks, in queue order, that built something and
// saved the page body: a page cut into chunks or repaired later is opened as it finally stands, not as an earlier
// chunk left it. A later task that saved nothing (`Page saved: no`) leaves the page as that save left it, so the
// check made after the save still stands, and a check the later task made itself counts too. A run can be complete and still have pages
// nobody opened after their last save, and those pages are what a person has to check by hand. Under
// `Browser: none` the user declined the check for the run, so no built page counts as exercised whatever its notes
// say. A page the recorded tool cannot open (a list page under `Browser: page-smoke` with no browser surface) is
// unexercised too, on purpose: nobody saw it run, so a person still has to open it; the section quotes the builder's
// reason, which tells that case apart from a check nobody ran. `tasks` arrive in queue order (`planTasks`).
function browserExercise(tasks, declined = false) {
  const pages = new Map();
  const capBreaches = [];
  for (const t of tasks) {
    if (!writesPage(t.writesTo) || !BUILT_STATUSES.has(t.status)) continue;
    const line = browserChecksLine(t.notes);
    const n = line?.n ?? 0;
    if (n > BROWSER_CHECK_CAP) capBreaches.push({ task: t, n });
    const page = pages.get(t.writesTo) || { writesTo: t.writesTo, pageKey: t.pageKey, exercised: false, tasks: [] };
    // A save starts the page over; a task that saved nothing can only add a check to the page as it stands. The
    // page's first task always speaks for it, saved or not, so its evidence is never empty.
    const firstTask = !page.evidence;
    const addsCheck = n > 0 && !page.exercised;
    const startsOver = savedPage(t.notes) || firstTask;
    if (startsOver || addsCheck) {
      page.exercised = n > 0 && !declined;
      page.evidence = { task: t, n, text: line?.text || "", reported: !!line };
    }
    // A save starts the layout over too: a height measured before it is not the page's height now. A task that saved
    // nothing can add a measurement, never take one away.
    const layout = layoutCheckOf(t.notes);
    if (startsOver || layout?.measured || !page.layout) page.layout = layout;
    page.tasks.push(t);
    pages.set(t.writesTo, page);
  }
  const all = [...pages.values()];
  return { exercised: all.filter((p) => p.exercised), unexercised: all.filter((p) => !p.exercised), capBreaches, declined,
    layoutOpen: all.filter((p) => holdsBlocks(p.pageKey) && (declined || !p.layout?.clean)) };
}
// BUILT, NOT EXERCISED on stderr, so a caller reading stderr alone learns which pages still need a person; "" for
// any other verdict. It is a note, not an exit-2 leg: every task closed and every built row checks out, so the exit
// code keeps its meaning (open work for the machine), and the unchecked pages are work for a person, as 🟠 says.
export function unexercisedNote(report) {
  if (!report?.complete || !report.unexercisedPages?.length) return "";
  return `migrate.mjs: 🟠 BUILT, NOT EXERCISED — no browser check after the last save of ${report.unexercisedPages.join(", ")}.`
    + " Check them on the stand; the migration result report lists what to check.\n";
}
// ◐ PARTIAL on stderr, so a caller reading stderr alone learns the run is neither complete nor failed; "" for any
// other verdict. Like 🟠 it is a note, not an exit-2 leg: nothing is left for the machine, and what is left for a
// person is named in the report's Open items.
// Only ⛔ fails the CLI with exit 2; every other verdict leaves the machine nothing to do.
export const ledgerBlocksExit = (report) => report?.verdictColour === "red";
export function partialNote(report) {
  if (!report?.partial) return "";
  return `migrate.mjs: ◐ PARTIAL — ${report.nonBlocking.join(" · ")}. Nothing blocks the run, and it is NOT complete:`
    + " present the migration result report verbatim, and never call this run complete — a person checks its Open items.\n";
}
// The browser answer could not be read on stderr, so a caller reading stderr alone learns the browser verdict was
// reached without it; "" when the answer file was read.
export function browserAnswerUnreadNote(report) {
  if (!report?.browserAnswerUnread) return "";
  return `migrate.mjs: ⚠ BROWSER ANSWER NOT READ — ${report.browserAnswerUnread}, so the browser verdict was reached`
    + " without the recorded answer. Run --verify with the task folder inside its migration folder.\n";
}
// `answer` is `{ line, unread }` from `readWorklogBrowserAnswer`: the recorded `Browser:` line, and why worklog.md could
// not be read. An unread answer is said first, whatever the pages show: without it a recorded `Browser: none` cannot
// be applied, so a page with a reported check counts as exercised and the verdict may be greener than the answer.
function browserSection({ exercised, unexercised, capBreaches, layoutOpen, declined }, pageName, answer) {
  const blocks = [answer.unread ? answerUnreadLines(answer.unread) : [],
    unexercised.length ? unexercisedLines(unexercised, pageName, answer) : [],
    exercised.length ? exercisedLines(exercised, pageName) : [],
    layoutOpen.length ? layoutOpenLines(layoutOpen, pageName, declined) : [], capBreaches.length ? capBreachLines(capBreaches) : []];
  return blocks.filter((b) => b.length).flatMap((b, i) => (i ? ["", ...b] : b));
}
const answerUnreadLines = (unread) => ["## Browser answer not read", "",
  `The browser answer for this run could not be read: ${unread}. A recorded \`Browser: none\` is therefore not`
    + " applied, and each page below counts as exercised on its own task's notes alone. Run `--verify` with the task"
    + " folder inside the migration folder that holds its `worklog.md`."];
// What each exercised page's last built task says its checks answered, quoted as written: the verdict counts the
// number, and this is the prose a person reads to see whether the number stands for a real check.
function exercisedLines(exercised, pageName) {
  return [`## Exercised in a browser (${exercised.length})`, "",
    "The last build task of each page reports these browser checks after its last save. The count decides the"
      + " verdict; the words are the build agent's own account of what each check answered.", "",
    ...exercised.map(({ writesTo, pageKey, evidence: { task: t, n, text } }) =>
      `- **${pageName(pageKey)}** (\`${esc(writesTo)}\`) — [${cell(t.group || t.id)}](${enc(t.file)}), ${plural(n, "check")}: `
        + (text ? cell(text) : "no account of what the checks answered"))];
}
// The pages whose block heights the running page did not confirm: not measured, or measured and not clean. It never moves the verdict: `--verify` reads the
// row sizes off the saved schema, and what only the running page shows is a look for a person.
function layoutOpenLines(pages, pageName, declined) {
  return [`## Layout not confirmed (${pages.length})`, "",
    "The heights of these pages' blocks were not checked on the running page after the last save, or the check did not"
      + " come back clean. Open each one and look for a block that is much higher than its fields, or a list pushed to the"
      + " bottom of the window.", "",
    ...pages.map((p) => `- **${pageName(p.pageKey)}** (\`${esc(p.writesTo)}\`) — ${layoutReason(p, declined)}`)];
}
function layoutReason({ layout, evidence }, declined) {
  if (declined) return "layout not checked: the user declined browser checks for this run";
  if (layout) return `layout ${layout.measured ? "measured" : "not checked"}: ${layout.text ? cell(layout.text) : "no account of the answer"}`;
  return evidence.n > 0 ? "layout not checked: no `Layout check` line after the last save" : "layout not checked: the page was not opened after its last save";
}
// Under `Browser: none` the intro says the user declined the check, because a page whose task did report one is
// listed here too and "no build task opened them" would be false for it.
function unexercisedLines(unexercised, pageName, { line, unread }) {
  const noAnswer = unread ? "`worklog.md` could not be read" : "`worklog.md` has no `Browser:` line";
  const recorded = line ? `\`${esc(line)}\`` : `none — ${noAnswer}`;
  const intro = browserAnswerOf(line) === "none"
    ? "The user declined the browser check for this run, so no built page counts as exercised, including any a build"
      + " task did report a check for: a declined run is a conscious opt-out, and a person opens each page on the"
      + " stand and goes through its checks below. Each page names its last build task and quotes what it reported."
    : "These pages were built and read back, but no build task opened them after its last save, so what only the"
      + " running page shows — a render error, a rule that does not fire, a save that writes the wrong column — is"
      + " unchecked. Open each one on the stand and go through its checks below. Each page names its last build task"
      + " and quotes why it reports no check: a refused or impossible check wants the consent or the tool fixed first.";
  const L = [`## Not exercised in a browser (${unexercised.length})`, "", intro,
    "", `Browser answer recorded for this run: ${recorded}.`, ""];
  for (const p of unexercised) {
    L.push(`- **${pageName(p.pageKey)}** (\`${esc(p.writesTo)}\`) — ${unexercisedReason(p.evidence)}`);
    for (const t of p.tasks) L.push(...checkOnStandLines(t));
  }
  return L;
}
// Why the page's last built task opened nothing, in the builder's words: a refused or impossible check wants the
// consent or the tool fixed, a check nobody ran wants the page opened, and a missing line says nothing either way.
function unexercisedReason({ task: t, n, text, reported }) {
  const where = `[${cell(t.group || t.id)}](${enc(t.file)})`;
  if (!reported) return `${where} wrote no \`Browser checks\` line`;
  return `${where}, \`Browser checks: ${n}\`: ${text ? cell(text) : "no account of why"}`;
}
const checkOnStandLines = (t) => [...markers(t.notes, CHECK_MARKER)]
  .map(([n, text]) => `  - [${cell(t.group || t.id)}](${enc(t.file)}), row ${n}: ${cell(text)}`);
function capBreachLines(capBreaches) {
  return [`## Browser checks over the cap of ${BROWSER_CHECK_CAP} (${capBreaches.length})`, "",
    "A task opens the page once after its last save and once more only to confirm a fix; a third check is a"
      + " save-check-fix loop. Read these tasks' notes for what each check answered.", "",
    ...capBreaches.map((b) => `- [${cell(b.task.group || b.task.id)}](${enc(b.task.file)}) \`${esc(b.task.id)}\`: ${b.n} checks`)];
}
// STAND DATA THE RUN CHANGED. A browser check is not read-only on every page: a page that assigns the
// next number when it opens consumes a counter, and a `click` that saves creates a record. A builder records each
// change as the `Stand data changed (row N):` marker of its `## Notes`, the orchestrator as a `Stand data changed:`
// line of `worklog.md`, beside the `Add-mode check:` lines of the consent it recorded. Every reader of those lines is
// in tasks.mjs, beside the one that writes the task files that teach them, so the two cannot drift apart.
// Nothing for a run with no data-writing page and no recorded change, so an ordinary report reads as before.
// `worklog` is the text `readWorklogBrowserAnswer` already read, so the file is read once per report.
// A marker value without the bold that closed its line (`**Stand data changed (row 4): x**`), stripped by a loop:
// a `\*+$` pattern backtracks on a long run of stars.
function withoutClosingBold(value) {
  let s = value.trimEnd();
  while (s.endsWith("*")) s = s.slice(0, -1).trimEnd();
  return s;
}
function standDataSection(result, tasks, { text: worklog = "", unread = null }, pageName) {
  const changes = [...worklogFieldValues(worklog, STAND_DATA_FIELD).map((text) => ({ text, where: "`worklog.md`" })),
    ...tasks.flatMap((t) => [...notesMarkers(t.notes, STAND_DATA_MARKER)].flatMap(([n, values]) => values.map((v) => ({
      text: withoutClosingBold(v), where: `[${cell(t.group || t.id)}](${enc(t.file)}), row ${n}` }))))];
  const pages = dataWritingPages(result);
  if (!changes.length && !pages.length) return [];
  const L = [`## Stand data this run changed (${changes.length})`, ""];
  if (changes.length) L.push(...changes.map((c) => `- ${cell(c.text)} — ${c.where}`));
  if (unread) L.push(`\`worklog.md\` was not read (${cell(unread)}), so the changes recorded there are not listed; only the task notes were read.`);
  else if (!changes.length) L.push("No change to stand data was recorded by this run.");
  if (pages.length) L.push(...dataWritingPagesLines(pages, worklog, pageName));
  return L;
}
// The pages the plan kept to edit mode, the consent the user gave for each, and the Classic counters the user kept.
function dataWritingPagesLines(pages, worklog, pageName) {
  const { agreed, unknown } = addModeChecks(worklog, pages);
  const counters = keptCounters(worklog, pages);
  const one = pages.length === 1;
  const L = ["", `The plan named ${plural(pages.length, "page")} that write${one ? "s" : ""} data when opened, so ${one ? "it was" : "they were"}`
    + " to be opened only in edit mode on an existing record: " + pages.map((p) => `**${pageName(p.pageKey)}**`).join(", ") + ".",
  agreed.size ? `Add-mode checks the user agreed to: ${[...agreed.values()].map(cell).join("; ")}.`
    : "No add-mode check was agreed, so none of them should have consumed data; a change listed above on one of them is a check that broke that rule."];
  if (unknown.length) L.push(`Not counted as consent — an \`Add-mode check:\` line that names no page key of the plan's list: ${unknown.map(cell).join("; ")}.`);
  if (counters.agreed.size) L.push(`Browser-side counters the user chose to keep (a user without the right to change system settings gets no number): ${[...counters.agreed.values()].map(cell).join("; ")}.`);
  if (counters.unknown.length) L.push(`Not counted as a decision — a \`Client counter kept:\` line that names no page the plan lists as taking a number on open: ${counters.unknown.map(cell).join("; ")}.`);
  return L;
}
// The block of `## Notes` that is ABOUT row N: from a heading / bold line naming the row ("## 2 — Handler", "### Row 9",
// "**Row 6 —") to the next such line. Heuristic on purpose — agents format their notes freely — and used only as a
// fallback behind the marker above.
function rowNotesBlock(notes, n) {
  const lines = String(notes || "").split(/\r?\n/);
  const isRowHead = (l, k) => new RegExp(String.raw`^(#{2,4}\s+|\*\*)\s*(Rows?\s+)?${k}\b`, "i").test(l) || new RegExp(String.raw`^#{2,4}\s+.*\bRow ${k}\b`, "i").test(l);
  const anyHead = (l) => /^(#{2,4}\s+|\*\*Row)/.test(l);
  const start = lines.findIndex((l) => isRowHead(l, n));
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(anyHead);
  return rest.slice(0, end < 0 ? rest.length : end).join("\n");
}
// Markdown emphasis and list bullets stripped: the fallback is quoted into a table cell, where `**` fragments
// and `- ` prefixes read as noise. Code spans are kept (they name the members the decision is about).
const plainText = (s) => String(s || "").replaceAll("*", "").replaceAll("__", "").replace(/^[>\s-]+/gm, "").replace(/\s+/g, " ").trim();
function decisionFallback(notes, n) {
  const block = rowNotesBlock(notes, n);
  const sentences = plainText(block).split(/(?<=[.!?])\s+/);
  const hits = sentences.filter((s) => /\b(decision|options?|either|needs (a person|your call)|choose|the user decides|what .* needs from me)\b/i.test(s));
  return hits.length ? brief(hits.slice(0, 2).join(" "), 260) : "";
}

// --- decisions.md / plan.md Adjustments: what a reason's `D<N>` / `Adjustment N` points at --------------------
// A decision title from whatever cell/line carried it: prefer a bold lead (`**Section boundary — …**`), else the
// text up to its first sentence; markdown emphasis and leading separators stripped, capped so a whole table cell
// does not become the title.
function decisionTitle(raw) {
  let t = String(raw || "").trim();
  const bold = /\*\*(.+?)\*\*/.exec(t);
  if (bold) t = bold[1];
  t = t.replaceAll("**", "").replaceAll("`", "").replace(/^[\s—–:.|-]+/, "").replace(/\s+/g, " ").trim();
  const dot = t.search(/\.(\s|$)/);
  if (dot >= 15) t = t.slice(0, dot);
  return t.trim().slice(0, 120).trim();
}
// `references/migration-documentation.md` sanctions three shapes. STRUCTURED decisions — a markdown HEADING
// (`## D1 — …`, read by the decision-log parser) or a TABLE ROW (`| D1 | **title** | … |`) — are authoritative and
// read first; a plain dated line (`D1 — …` / `D1: …`) is read ONLY when the file carries no structured decisions, so
// a prose line like `D2 — still waiting` inside a heading/table file cannot register a decision. A heading keeps its
// title verbatim (bar the leading separator) and the last heading for an id wins; a table cell / plain line goes
// through decisionTitle, which lifts the bold lead and caps a long cell, and the first one wins.
function readDecisionsMd(text, out) {
  const records = parseDecisionLog(text).records;
  for (const r of records) if (r.title) out.set(r.id, r.title);
  const add = (id, raw) => { const k = `D${id}`; const t = decisionTitle(raw); if (t && !out.has(k)) out.set(k, t); };
  const lines = text.split(/\r?\n/);
  let structured = records.length > 0;
  for (const dl of lines) {
    const t = /^\s*\|\s*D(\d+)\s*\|([^|]*)\|/.exec(dl);   // table row — second cell is the title ([^|] can't cross the cell)
    if (t) { add(t[1], t[2]); structured = true; }
  }
  if (!structured) for (const dl of lines) {
    const p = /^\s*D(\d+)[)\s—–:.-]+([^)\s—–:.-].*)$/.exec(dl);   // one separator run, then capture from the first real char
    if (p) add(p[1], p[2]);
  }
}
// THE DECISION RECORDS OF A MIGRATION FOLDER, each file read on its own: `titles` (`D<N>` and `Adjustment <n>` →
// title), `texts` (the same keys → the text under them), `records` (the decision-log entries) and `unread`, one
// `{ file, message }` per record that exists but cannot be read. A missing file adds nothing; an unreadable one
// leaves what the other file holds in place.
export function readDecisionFolder(migrationDir) {
  const out = { titles: new Map(), texts: new Map(), records: [], unread: [] };
  const read = (file, use) => {
    try {
      const text = readTextIfPresent(path.join(migrationDir, file));
      if (text != null) use(text);
    } catch (e) { out.unread.push({ file, message: e.message }); }
  };
  read("decisions.md", (text) => {
    readDecisionsMd(text, out.titles);
    out.records = parseDecisionLog(text).records;
    for (const r of out.records) {
      const body = r.body.join("\n").trim();
      if (body) out.texts.set(r.id, body);
    }
  });
  read("plan.md", (text) => {
    adjustmentTitles(text, out.titles);
    const section = adjustmentsSection(text);
    if (section) adjustmentTexts(section, out.texts);
  });
  return out;
}
// The same records where an unreadable one stops the caller: its error is thrown with its path.
function readDecisionFolderOrThrow(migrationDir) {
  const folder = readDecisionFolder(migrationDir);
  if (folder.unread.length) throw new Error(folder.unread[0].message);
  return folder;
}
// The decision titles of the migration folder, `D<N>` → title, and the `### Adjustments` items of its plan. A missing
// decisions.md or plan.md adds nothing (every reference is then "not found", which the report says); one that exists
// but cannot be read is thrown with its path.
export const readDecisions = (migrationDir) => readDecisionFolderOrThrow(migrationDir).titles;
// The numbered `### Adjustments` items of a plan.md text, keyed `Adjustment <n>`.
function adjustmentTitles(plan, out) {
  for (const m of adjustmentsSection(plan).matchAll(/^(\d+)\.\s+\*\*(.+?)\*\*/gm)) out.set(`Adjustment ${m[1]}`, m[2].trim());
}
// THE TEXT under each decision, keyed like `readDecisions`: the body of a `D<N>` heading entry as the decision-log
// parser bounds it, and the lines of a numbered `### Adjustments` item up to the next item. A table or plain-line
// decision has only its title, so it has no entry here. The task card hands this text to a writer that is told not
// to read the files. A missing file adds nothing; one that cannot be read is thrown with its path.
export const readDecisionTexts = (migrationDir) => readDecisionFolderOrThrow(migrationDir).texts;
// The text of each numbered `### Adjustments` item, up to the next item or heading. An item's first line is its
// title AND its text: the rest of that line starts the body.
function adjustmentTexts(section, out) {
  let id = null, body = [];
  const flush = () => { if (id && body.some((l) => l.trim())) out.set(id, body.join("\n").trim()); };
  for (const line of section.split(/\r?\n/).slice(1)) {
    const m = /^(\d+)\. +\*\*[^*\n]+\*\*/.exec(line);
    if (m || /^#{1,4}\s/.test(line)) { flush(); id = m ? `Adjustment ${m[1]}` : null; body = []; continue; }
    if (id) body.push(line);
  }
  flush();
  for (const m of section.matchAll(/^(\d+)\. +\*\*([^*\n]+)\*\*([^\n]*)$/gm)) {
    const rest = m[3].replace(/^[\s—–:.-]+/, "").trim();
    const key = `Adjustment ${m[1]}`;
    if (rest) out.set(key, [rest, out.get(key)].filter(Boolean).join("\n"));
  }
}
// The decision references a reason carries: `D4`, `D18 user decision`, `Adjustment 2`. `resolved` is what the
// files say those are; `missing` is a reference nothing recorded.
// A citation is LOAD-BEARING unless it is an incidental comparison/example ("like D3", "similar to D3", "as in
// D3", "cf D3") — those name a decision to draw a parallel, not to authorise THIS row. Everything else counts, so
// the real citation forms all stand ("D4 (detail…)", "per D7", "D18 user decision:", "Adjustment 2 evidence…").
// This stops an accidental mention from closing a boundary; it does NOT verify the decision is ABOUT this row —
// the report shows the decision's title beside the boundary so a reader catches a wrong-topic citation by eye.
const INCIDENTAL_BEFORE = /\b(like|similar to|as in|cf\.?|e\.?g\.?|for example|compared? (?:to|with))\s*$/i;
function decisionRefs(reason, decisions) {
  const text = String(reason || "");
  const refs = [];
  for (const m of text.matchAll(/\b(D\d{1,3})\b|\b(Adjustment\s+\d+)\b/gi)) {
    if (INCIDENTAL_BEFORE.test(text.slice(Math.max(0, m.index - 16), m.index))) continue;
    refs.push(m[1] ? m[1].toUpperCase() : m[2].replace(/\s+/g, " ").replace(/^adjustment/i, "Adjustment"));
  }
  const uniq = [...new Set(refs)];
  return { resolved: uniq.filter((r) => decisions.has(r)).map((r) => ({ ref: r, title: decisions.get(r) })),
    missing: uniq.filter((r) => !decisions.has(r)) };
}

// --- page names -----------------------------------------------------------------------------------------------
// The Freedom schema name the built payload reports (`schemaName`, copied from `get-page` beside `schemaUId`),
// else a description of the page — never the engine's key.
function pageNamer(built) {
  const pages = built?.pages && typeof built.pages === "object" ? built.pages : {};
  return (key) => {
    const name = pages[key]?.schemaName;
    if (name) return `\`${cell(name)}\``;
    if (key === "main") return "Form page";
    if (key === "list") return "List page";
    if (key === "run") return "Whole run (every page)";   // a run small enough to be one task
    const [kind, rest] = String(key).split(":");
    if (kind === "mini") return `Mini page — ${cell(rest)}`;
    if (kind === "child") return `Child page — ${cell(rest)}`;
    if (kind === "typed") return `Typed page — ${cell(rest)}`;
    return cell(key);
  };
}

// --- how each plan row was verified ---------------------------------------------------------------------------
// One of: `machine` (a `--verify` resolver read it off the built page), `judge` (an evidence record the agent
// filed + an independent judge's verdict), `hand` (nothing can read it — a person opens the page), `na` (a boundary
// the plan approved). Read off the verify rows, joined to the task rows by (page, label).
// The (page, plan item) key a verify row and a task row join on. Keyed on the ROW's own page, so identically labeled
// rows on different pages never share state.
const verifyKey = (r) => `${r.pageKey} ${labelKey(r.deliverable)}`;
const taskRowKey = (t, r) => `${r.pageKey || t.pageKey} ${labelKey(r.label)}`;
function verifyIndex(verifyRes) {
  const byKey = new Map(), byLabel = new Map();
  for (const r of verifyRes?.rows || []) {
    byKey.set(verifyKey(r), r);
    const lk = labelKey(r.deliverable);
    if (!byLabel.has(lk)) byLabel.set(lk, r);   // first row of a label wins; whole-run tasks resolve here
  }
  return { byKey, byLabel };
}
function howVerified(vrow) {
  if (!vrow) return { how: "unknown", ok: false };
  if (vrow.kind === "na" || vrow.kind === "info") return { how: "na", ok: true };
  if (vrow.kind === "confirm") return { how: "hand", ok: false };
  if (vrow.vkType === "evidence") return { how: "judge", ok: vrow.outcome === "ok" };
  return { how: "machine", ok: vrow.outcome === "ok" };
}

// --- the ledger, as the report sees it ------------------------------------------------------------------------
function planTasks(tasks) {
  // The reference cache is the engine's own preparation (guidance fetched into `refs/`, nothing built on the
  // stand) — not a plan task, so not a row the user reads. Everything else, repair rounds included, is listed.
  return (tasks || []).filter((t) => t.artifact !== ARTIFACT_REFS)
    .sort((a, b) => Number(a.step ?? a.order) - Number(b.step ?? b.order));
}
// A `partial` task whose only remaining un-built rows are `postponed` is not open work — its debt is a
// person's decision with a destination, so it belongs on the 🟡 side of the verdict rather than the 🔴
// "tasks not closed" reason. Under point 6 that keeps 🟡 honest: 🟡 means "the machine has
// nothing left to do, the person has a debt", and the debt is the postponed row.
function isPostponedDerivedPartial(t) {
  if (t.status !== S_PARTIAL) return false;
  const rows = t.rows || [];
  if (!rows.length) return false;
  return rows.every((r) => r.outcomeKind === O_BUILT || r.outcomeKind === O_NOT_APPLICABLE
    || r.outcomeKind === O_WONT_DO || r.outcomeKind === O_POSTPONED)
    && rows.some((r) => r.outcomeKind === O_POSTPONED);
}
const COUNT_BUCKET = new Map([
  [S_DONE, "done"], [S_NOT_APPLICABLE, "na"], [S_WONT_DO, "wontDo"], [S_POSTPONED, "postponed"],
  [S_IN_PROGRESS, "inProgress"], [S_TODO, "todo"], [S_BLOCKED, "blocked"],
]);
// A partial task whose debt is postponed rows counts as a postponed-derived task, not as open work.
function countBucket(t) {
  if (t.unread) return "unread";
  if (t.status === S_PARTIAL) return isPostponedDerivedPartial(t) ? "postponed" : "partial";
  return COUNT_BUCKET.get(t.status) || "other";
}
// `postponed` is not open work — it is a debt with a destination — so it does not count against a run's open total
// the way `partial` does. The verdict treats it as scheduled elsewhere.
const OPEN_BUCKETS = new Set(["partial", "inProgress", "todo", "blocked", "unread", "other"]);
function taskCounts(tasks) {
  const c = { total: tasks.length, done: 0, na: 0, wontDo: 0, postponed: 0, partial: 0, inProgress: 0, todo: 0, blocked: 0, unread: 0, other: 0 };
  for (const t of tasks) c[countBucket(t)]++;
  c.open = [...OPEN_BUCKETS].reduce((n, b) => n + c[b], 0);
  return c;
}
const statusParts = (tc) => {
  const p = [`✅ done ${tc.done}`];
  if (tc.na) p.push(`— not-applicable ${tc.na}`);
  if (tc.wontDo) p.push(`⊘ wont-do ${tc.wontDo}`);
  if (tc.postponed) p.push(`⏸ postponed ${tc.postponed}`);
  if (tc.partial) p.push(`◐ partial ${tc.partial}`);
  if (tc.inProgress) p.push(`▶ in progress ${tc.inProgress}`);
  if (tc.todo) p.push(`☐ queued ${tc.todo}`);
  if (tc.blocked) p.push(`⛔ blocked ${tc.blocked}`);
  if (tc.unread || tc.other) p.push(`⚠ unreadable/unknown ${tc.unread + tc.other}`);
  return p;
};

// A `needs-decision` row that a LATER row (a repair round) closed as a plan boundary (`not-applicable`) citing
// a recorded decision, or as `wont-do` / `postponed` through `--decide`, is decided — the decision exists, the
// person made it, only the ledger has not caught up (the repair task closes its source row when it closes).
// Such an item is reported under the boundaries WITH a decision, not as an open question.
function splitDecided(notBuilt, boundaries) {
  const decidedBy = new Map();
  for (const b of boundaries) if (b.refs.resolved.length) decidedBy.set(`${b.task.pageKey} ${labelKey(b.row.label)}`, b);
  const open = [], decided = [];
  for (const it of notBuilt) {
    const b = decidedBy.get(`${it.task.pageKey} ${labelKey(it.row.label)}`);
    (b ? decided : open).push(b ? { ...it, decidedBy: b } : it);
  }
  return { open, decided };
}

// A SETTLED TASK WHOSE ROWS DRIFTED: its cells were recorded against deliverables the plan has since dropped, so
// no mark re-attaches and the collector sees no owed row. Its word stands over rows nobody accounted for.
function driftedSettledReasons(tasks) {
  const bad = (tasks || []).filter((t) => t.drifted && !t.unread && (t.status === S_DONE || t.status === S_PARTIAL));
  if (!bad.length) return [];
  return [`${plural(bad.length, "settled task")} whose deliverables CHANGED since its cells were recorded`
    + ` (${bad.map((t) => esc(t.file)).join(", ")}) — re-check those cells against the rows now in the file`];
}

// A LEDGER ENTRY NOBODY CAN DERIVE — distinct from `ledgerRefused` (a file that would not parse at all):
// this one parses and carries a status with no cells behind it.
function unreadableLedgerReasons(tasks) {
  const bad = unreadableLedger(tasks);
  if (!bad.length) return [];
  return [`${plural(bad.length, "task")} whose \`## Deliverables\` table could not be read`
    + ` (${bad.map((t) => esc(t.file)).join(", ")}) — their status is not derived from anything`];
}

const openStatusParts = (tc) => statusParts(tc).filter((s) => !s.startsWith("✅") && !s.startsWith("— not-applicable")
  && !s.startsWith("⊘ wont-do") && !s.startsWith("⏸ postponed"));
// BLOCKING reasons only: each one is a real miss or an unanswered question, and one of them makes the run ⛔. The
// open tasks and unconfirmed rows counted here are the ones `openWork` could not attribute to a browser check or a
// marked verifier gap; those go to the non-blocking reasons instead.
function verdictReasons({ openNotBuilt, unbackedBoundaries, rc, gaps, work }) {
  const R = [];
  if (gaps.length) R.push(`PLAN-level gap — ${gaps.join(" · ")} (fix the manifest and re-plan; no build round closes this)`);
  if (openNotBuilt.length) {
    const nd = openNotBuilt.filter((it) => it.cause !== "blocked").length;
    const bl = openNotBuilt.length - nd;
    const blockedNote = bl ? ` · ${bl} blocked` : "";
    R.push(`${plural(openNotBuilt.length, "plan item")} recorded NOT BUILT (${nd} need${nd === 1 ? "s" : ""} a decision${blockedNote})`);
  }
  if (unbackedBoundaries.length) R.push(`${plural(unbackedBoundaries.length, "boundary", "boundaries")} closed by the agent with NO recorded decision`);
  if (work.blockingTasks.open) R.push(`${plural(work.blockingTasks.open, "task")} not closed (${openStatusParts(work.blockingTasks).join(" · ")})`);
  if (rc.missing) R.push(`${plural(rc.missing, "machine-checked plan item")} MISSING from the built page(s)`);
  if (rc.unverified) R.push(`${plural(rc.unverified, "machine row")} not confirmed`);
  if (work.ignoredMarkers.length) {
    const where = work.ignoredMarkers.map((m) => esc(m.task.file) + " row " + m.n + ": " + m.why).join(" · ");
    R.push(`${plural(work.ignoredMarkers.length, "`Verifier gap` line")} not honoured (${where})`
      + " — a verifier gap is a ⚠ row the engine cannot read, with a `Check on stand (row N)` line; it never excuses a ❌ MISSING row");
  }
  return R;
}
// NON-BLOCKING reasons: what is left is a person's check, not a build. Each one keeps the run off 🟢, none makes it ⛔.
function nonBlockingReasons(work) {
  const R = [];
  if (work.browserRows.length) R.push(`${plural(work.browserRows.length, "design-pass row")} to check in a browser`);
  if (work.gaps.length) R.push(`${plural(work.gaps.length, "verifier gap")} to check on the stand`);
  if (work.acceptedImports.length) R.push(`${plural(acceptedRowCount(work), "code row")} left unmeasured by an unreadable import, to check on the stand`);
  if (work.browserTasks.open) R.push(`${plural(work.browserTasks.open, "task")} open only for a browser check or a verifier gap (${openStatusParts(work.browserTasks).join(" · ")})`);
  return R;
}

// --- what is left open, by who closes it ----------------------------------------------------------------------
// `Verifier gap (row N): <what the engine cannot read>` — a row the build agent built but `--verify` cannot confirm
// from the page (a localized caption, a list it cannot find by name). Honoured only on a ⚠ unverified row whose task
// also states how a person checks it (`Check on stand (row N)`); then the row is a person's check, not a miss, and
// no repair round is opened for it. Keyed by (page, plan item), so it covers the same row in a repair round opened
// before the line was written and once its cause is parked.
// The design pass is filed and judged after a browser check of the built page: its two rows are what a run waiting
// for the user's browser leaves open.
const DESIGN_PASS_IDS = new Set(["quality:ran", "quality:judged"]);
// A row with no outcome recorded yet (a `not-built` row has one, and is a miss of its own).
const isUnrecordedRow = (r) => !r.outcomeKind && !r.na && !r.status;
// Open buckets a task can sit in that a person's browser check may be all that is left of. A declared `blocked`, an
// unreadable or an unknown task is always a miss.
const WAITING_BUCKETS = new Set(["partial", "inProgress", "todo"]);
const isUnconfirmedMachine = (v) => v?.outcome === "unverified" && v.kind === "machine";
// A design-pass row is a browser check only while its record or its verdict is still to come. One whose verdict was
// filed with no record, or whose record raises findings no decision takes, is wrong rather than waiting, and blocks.
const awaitsDesignPass = (v) => !!(v.awaiting || v.unjudgedRecord);

// Why a `Verifier gap` line on a row with verify row `v` is not honoured, or null when it is. A row the machine
// confirms needs no person's check, and a ☐ confirm row is a person's check already, so a line left on either asks
// for nothing more: "satisfied".
function gapLineVerdict(v, hasCheck) {
  if (v?.outcome === "ok" || v?.kind === "confirm") return "satisfied";
  if (v?.outcome === "missing") return "❌ MISSING row";
  if (!verifierGapHolds(v)) return "not a ⚠ row the engine checks";
  if (!hasCheck) return "no `Check on stand (row N)` line";
  return null;
}

// The rows a decision closed, by verify key: any task's row recorded `wont-do`, `postponed` or `not-applicable` (through
// `--decide`, a later repair round, or a `deliverableStatus` the plan applied). A person decided the row, so nobody
// checks it on the stand any more.
const DECIDED_OUTCOMES = new Set([O_WONT_DO, O_POSTPONED, O_NOT_APPLICABLE]);
const decidedRowKeys = (tasks) => new Set(tasks.flatMap((t) => (t.rows || [])
  .filter((r) => DECIDED_OUTCOMES.has(r.outcomeKind)).map((r) => taskRowKey(t, r))));

// Sorts one task's `Verifier gap` lines into `honoured` (by verify key, the first line wins), `superseded` (its row was
// closed by a decision, so the line asks for a check nobody owes) and `ignored`.
function sortTaskGapLines(t, vidx, decided, out) {
  for (const { n, row, gap, check } of verifierGapLines(t)) {
    const key = row && taskRowKey(t, row);
    const why = row ? gapLineVerdict(vidx.byKey.get(key), check !== undefined) : "no such row";
    if (why === "satisfied") continue;
    if (row && decided.has(key)) out.superseded.push({ task: t, n, row });
    else if (why) out.ignored.push({ task: t, n, why });
    else if (!out.honoured.has(key)) out.honoured.set(key, { gap, check });
  }
}

function verifierGapMarkers(tasks, vidx) {
  const out = { honoured: new Map(), ignored: [], superseded: [] };
  const decided = decidedRowKeys(tasks);
  for (const t of tasks) {
    sortTaskGapLines(t, vidx, decided, out);
  }
  return out;
}

// Splits what is open into what blocks the run and what is a person's check: unconfirmed rows that are design-pass
// rows or honoured verifier gaps, and open tasks whose every unrecorded row is one of those. Everything else stays
// blocking. `personKeys` is the set of unconfirmed verify rows that are a person's check; `rowCounts` counts them
// apart from the unconfirmed rows that block.
function openWork(tasks, verifyRows, vidx) {
  const { honoured, ignored, superseded } = verifierGapMarkers(tasks, vidx);
  const { browserRows, gaps, personKeys } = personCheckRows(tasks, verifyRows, honoured);
  const blocking = [], waiting = [];
  for (const t of tasks) {
    const bucket = countBucket(t);
    if (OPEN_BUCKETS.has(bucket)) (waitsOnlyForPerson(t, bucket, personKeys) ? waiting : blocking).push(t);
  }
  return { browserRows, gaps, personKeys, ignoredMarkers: ignored, supersededMarkers: superseded, acceptedImports: acceptedImportRows(verifyRows),
    blockingTasks: taskCounts(blocking), browserTasks: taskCounts(waiting) };
}
// The code rows an accepted `Unreadable import:` line left unmeasured, one entry per page: `{ pageKey, rows }`. A
// person checks them on the stand; a `D<N>` decision on a row takes it off.
function acceptedImportRows(verifyRows) {
  const byPage = new Map();
  for (const r of verifyRows || []) {
    if (r.status !== ACCEPTED_IMPORT_MARK) continue;
    if (!byPage.has(r.pageKey)) byPage.set(r.pageKey, []);
    byPage.get(r.pageKey).push(r);
  }
  return [...byPage].map(([pageKey, rows]) => ({ pageKey, rows }));
}
const acceptedRowCount = (work) => work.acceptedImports.reduce((n, p) => n + p.rows.length, 0);
// The unconfirmed verify rows a person checks: design-pass rows still waiting for their record or verdict, and rows
// carrying an honoured verifier gap.
function personCheckRows(tasks, verifyRows, honoured) {
  const designPassKeys = new Set(tasks.flatMap((t) => (t.rows || []).filter((r) => DESIGN_PASS_IDS.has(r.deliverableId)).map((r) => taskRowKey(t, r))));
  const browserRows = [], gaps = [], personKeys = new Set();
  for (const r of verifyRows || []) {
    if (!isUnconfirmedMachine(r)) continue;
    const key = verifyKey(r);
    const designPass = designPassKeys.has(key) || DESIGN_PASS_IDS.has(r.deliverableId);
    if (designPass && awaitsDesignPass(r)) browserRows.push(r);
    else if (!designPass && honoured.has(key)) gaps.push({ v: r, ...honoured.get(key) });
    else continue;
    personKeys.add(key);
  }
  return { browserRows, gaps, personKeys };
}
// An open task waits only for a person when every row it has not recorded is a person's check and none of its rows
// is recorded NOT BUILT, which is a miss whatever else the task waits for.
function waitsOnlyForPerson(t, bucket, personKeys) {
  if (!WAITING_BUCKETS.has(bucket) || (t.rows || []).some((r) => r.outcomeKind === O_NOT_BUILT)) return false;
  const unrecorded = (t.rows || []).filter(isUnrecordedRow);
  return unrecorded.length > 0 && unrecorded.every((r) => personKeys.has(taskRowKey(t, r)));
}

// `personKeys`: unconfirmed rows a person checks (a design pass, a marked verifier gap) — counted as `personCheck`,
// never as `unverified`, which only counts the unconfirmed rows that block the run.
function tallyRow(c, r, personKeys) {
  const { how, ok } = howVerified(r);
  if (how === "na") { c.na++; return; }
  if (how === "hand") { c.hand++; return; }
  if (how === "judge") { c.judge++; if (ok) c.judgeOk++; }
  else { c.machine++; if (ok) c.machineOk++; }
  if (r.outcome === "missing") c.missing++;
  else if (r.outcome === "unverified") c[personKeys.has(verifyKey(r)) ? "personCheck" : "unverified"]++;
}
function rowCounts(rows, personKeys = new Set()) {
  const c = { machine: 0, machineOk: 0, judge: 0, judgeOk: 0, hand: 0, na: 0, missing: 0, unverified: 0, personCheck: 0 };
  for (const r of rows || []) tallyRow(c, r, personKeys);
  return c;
}

// --- sections -------------------------------------------------------------------------------------------------
// A no-equivalent claim another task's `Checked` line cleared: the claim and the check, so a reader finds both.
const rowRefText = ({ task, n, of }) => (of === task ? `row ${n}` : `(row ${n} of ${esc(of.file)})`);
function checkedElsewhereRow(checkedElsewhere) {
  if (!checkedElsewhere.length) return [];
  const named = checkedElsewhere.map((c) => `${esc(c.task.file)} ${rowRefText(c)} → checked in ${esc(c.by.task.file)} ${rowRefText(c.by)}`);
  return [`| No-equivalent claims checked in another task | ${named.join(" · ")} |`];
}
function summaryTable({ tc, openNotBuilt, decidedNotBuilt, boundaries, declined = [], rc, repair, handLeft, checkedElsewhere = [] }) {
  // Declined rows are closed by a recorded decision, so they count here exactly as section 2 lists them.
  const without = boundaries.filter((b) => !b.refs.resolved.length).length;
  const closed = boundaries.length + declined.length;
  const boundNote = closed ? ` — with a recorded decision ${closed - without} · without ${without}` : "";
  const L = ["| | |", "| --- | --- |",
    `| Tasks | ${tc.total} — ${statusParts(tc).join(" · ")} |`,
    `| Open questions (plan items recorded NOT BUILT, no decision yet) | ${openNotBuilt.length} |`,
    ...(decidedNotBuilt.length ? [`| Plan items not built BY DECISION | ${decidedNotBuilt.length} |`] : []),
    `| Boundaries the agent closed | ${closed}${boundNote} |`,
    `| Plan items confirmed (on the built page, or by review) | ${rc.machineOk + rc.judgeOk}/${rc.machine + rc.judge} |`,
    `| Plan items to confirm manually | ${handLeft} |`, ...checkedElsewhereRow(checkedElsewhere)];
  if (repair) {
    const parts = [];
    if (repair.written?.length) parts.push(`wrote ${plural(repair.written.length, "repair task")}`);
    if (repair.pending?.length) parts.push(`${plural(repair.pending.length, "cause")} already have an open repair task`);
    if (repair.parked?.length) parts.push(`⛔ ${plural(repair.parked.length, "cause")} PARKED after the round cap — take to the user`);
    if (repair.disputed?.length) parts.push(`${plural(repair.disputed.length, "row")} DISPUTED — closed \`built\`, re-opened on unchanged evidence; the check is in question`);
    if (repair.stalled?.length) parts.push(`⛔ ${plural(repair.stalled.length, "row")} STALLED — closed \`not-built\`, re-opened on unchanged evidence; take to the user`);
    if (parts.length) L.push(`| Repair round (this run) | ${parts.join(" · ")} |`);
  }
  return L;
}

const enc = (f) => encodeURI(String(f || "")).replaceAll("(", "%28").replaceAll(")", "%29");
const where = (it) => `[${cell(it.task.group || it.task.id)}](${enc(it.task.file)}), row ${it.n}`;

// A LATER round that recorded the same row `built` and has not closed yet: the question may already be answered
// on the stand, and the reader should know before deciding anything. Keyed by (page, label).
function repairBuiltIndex(tasks) {
  const idx = new Map();
  for (const t of tasks) {
    if (!(t.kind === "repair" || Number(t.repairRound) > 0)) continue;
    for (const r of t.rows || []) if (r.outcomeKind === O_BUILT) idx.set(`${t.pageKey} ${labelKey(r.label)}`, t);
  }
  return idx;
}
function decisionsSection(open, pageName, repairBuilt) {
  const L = [`## 1. Needs a decision (${open.length})`, ""];
  if (!open.length) { L.push("Nothing — every plan item a build agent could not build has a recorded decision, or none was left open."); return L; }
  L.push("Plan items the build agents recorded as **not built** because only a person can settle them. Nothing"
    + " here is scheduled again by itself; each row names the decision it is waiting for.", "",
    "| # | Page | Plan item | Decision needed | Recorded in |", "| --- | --- | --- | --- | --- |");
  open.forEach((it, i) => {
    const later = repairBuilt.get(`${it.task.pageKey} ${labelKey(it.row.label)}`);
    const laterNote = later ? ` ⏳ *${cell(later.group || later.id)} has since recorded it **built**; this row closes when that task closes — check the stand before deciding.*` : "";
    let text;
    if (it.row?.naNoReason) text = "the row was closed `not-applicable` with NO reason — decide whether it is a boundary or a row to build";
    else if (it.cause === "blocked") text = "none — the stand or a service was unreachable; a re-run may clear it";
    else if (!it.cause) text = "the task closed without accounting for this row — decide whether it was built";
    else {
      const marker = markers(it.task.notes, DECISION_MARKER).get(it.n);
      const fallback = marker ? "" : decisionFallback(it.task.notes, it.n);
      if (marker) text = cell(marker);
      else if (fallback) text = `${cell(fallback)} *(from the row's notes — the agent wrote no \`Decision needed\` line)*`;
      else text = "⚠ the agent recorded `needs-decision` but did not state the question — read the row's notes";
    }
    L.push(`| ${i + 1} | ${pageName(it.row.pageKey || it.task.pageKey)} | ${cell(it.row.label)} | ${text}${laterNote} | ${where(it)} |`);
  });
  return L;
}

// `wont-do` rows whose reason cites a decision `decisions.md` holds: a person declined the item, and section 2 lists it
// beside the other recorded decisions so the reader sees what was left out and why (for example a lookup filter
// the user did not want object-wide, which then has to be added by hand).
function declinedRows(tasks, decisions) {
  const out = [];
  for (const t of tasks || []) {
    if (t.unread) continue;
    (t.rows || []).forEach((r, i) => {
      if (r.outcomeKind !== O_WONT_DO) return;
      const refs = decisionRefs(r.outcomeReason, decisions);
      if (refs.resolved.length) out.push({ task: t, row: r, n: i + 1, refs });
    });
  }
  return out;
}

function boundariesSection(boundaries, decidedNotBuilt, pageName, declined = []) {
  // A boundary row that is the decision behind a not-built item is rendered ONCE, as that item's entry.
  const deciding = new Set(decidedNotBuilt.map((it) => it.decidedBy));
  const withRef = [...boundaries.filter((b) => b.refs.resolved.length && !deciding.has(b)), ...declined];
  const without = boundaries.filter((b) => !b.refs.resolved.length);
  const L = [`## 2. Boundaries the agent closed (${withRef.length + without.length + decidedNotBuilt.length})`, ""];
  if (!boundaries.length && !decidedNotBuilt.length && !declined.length) { L.push("None — every `not-applicable` in the folder is a boundary the plan itself approved."); return L; }
  if (without.length) {
    L.push(`**Without a recorded decision (${without.length}) — confirm each, or send it back as a row to build.**`
      + " Nothing was built for these and nobody but the agent said there was nothing to build.", "",
      "| # | Page | Plan item | Reason the agent gave | Recorded in |", "| --- | --- | --- | --- | --- |");
    without.forEach((b, i) => {
      const miss = b.refs.missing.length ? ` — ⚠ cites ${b.refs.missing.join(", ")}, not found in decisions.md / the plan's Adjustments` : "";
      L.push(`| ${i + 1} | ${pageName(b.row.pageKey || b.task.pageKey)} | ${cell(b.row.label)} | ${cell(brief(b.row.outcomeReason, 160))}${miss} | ${where(b)} |`);
    });
    L.push("");
  }
  if (withRef.length || decidedNotBuilt.length) {
    L.push(`**Closed by a recorded decision (${withRef.length + decidedNotBuilt.length}) — for information.**`, "",
      "| # | Page | Plan item | Decision | Recorded in |", "| --- | --- | --- | --- | --- |");
    let i = 0;
    for (const b of withRef) {
      const d = b.refs.resolved.map((r) => `**${r.ref}** — ${cell(r.title)}`).join("; ");
      L.push(`| ${++i} | ${pageName(b.row.pageKey || b.task.pageKey)} | ${cell(b.row.label)} | ${d} | ${where(b)} |`);
    }
    for (const it of decidedNotBuilt) {
      const d = it.decidedBy.refs.resolved.map((r) => `**${r.ref}** — ${cell(r.title)}`).join("; ");
      L.push(`| ${++i} | ${pageName(it.row.pageKey || it.task.pageKey)} | ${cell(it.row.label)} | ${d} · *not built by this decision; recorded in [${cell(it.task.group)}](${enc(it.task.file)}) row ${it.n}, which closes when the repair task closes* | ${where(it.decidedBy)} |`);
    }
  }
  return L;
}

// OBJECT-WIDE CHANGES — every change this run made that reaches beyond the page it rebuilt, each with the decision
// that approved it: the entity rules and add-on entries the plan carried (read off `--verify`), each object whose edit
// card stays Classic, every entity rule found on an object that the plan did not list, and every `Object-wide (row N):`
// line a builder wrote for a change the engine cannot read (a column's setting, a system setting). An entity rule or
// add-on entry the plan lists stands on the approved plan. Every other change stands only on the user's own answer
// addressed to it — `Approves: mixed-navigation:<Entity>` for a Classic edit card kept, `Approves:
// entity-rule:<Entity>.<Attribute>` for an unplanned rule, a cited user answer for a builder's line — never on a
// decision that merely appears in a row's text. One without leaves the run incomplete.
export const OBJECT_WIDE_MARKER = notesMarker("Object-wide");
const OBJECT_WIDE_LABEL = {
  "entity-rules": (it) => `Entity business rules on \`${cell(it.entity || "?")}\`: ${(it.attributes || []).map(cell).join(", ")} — apply on every page and list of the object`,
  "related-page": (it) => `RelatedPage add-on for \`${cell(it.entity || "?")}\` — the page it names opens from every list, section and lookup of the object`,
  "mixed-navigation": (it) => `Edit card of \`${cell(it.entity || "?")}\` stays Classic in \`SysModuleEdit\` — the rebuilt page opens from the related list only`,
};
// The task row a verify row was built from, keyed like `verifyIndex`: by page and label, and by label alone for the
// rows of a whole-run task, which carry no page of their own. An unreadable task file contributes nothing.
function taskRowIndex(tasks) {
  const byKey = new Map(), byLabel = new Map();
  for (const t of tasks) {
    if (t.unread) continue;
    for (const r of t.rows || []) {
      byKey.set(`${r.pageKey || t.pageKey} ${labelKey(r.label)}`, r);
      if (!byLabel.has(labelKey(r.label))) byLabel.set(labelKey(r.label), r);
    }
  }
  return (pageKey, label) => byKey.get(`${pageKey} ${labelKey(label)}`) || byLabel.get(labelKey(label));
}
// The Approved-by cell for the user's answers among `ids`, or `fallback`; `open` says whether the change still
// waits on one — decided by the kind of change at the call site, never read off the label.
function approvalOf(ids, decisions, { fallback, open }) {
  const own = [...new Set(ids)].filter((id) => decisions.has(id));
  if (own.length) return { approval: own.map((id) => `**${cell(id)}** — ${cell(decisions.get(id))}`).join("<br>"), open: false };
  return { approval: fallback, open };
}
const citedUserAnswers = (text, decisions, userIds) => decisionRefs(text, decisions).resolved.map((d) => d.ref).filter((id) => userIds.has(id));
function objectWideItems(verifyRes, tasks, decisions, records, standChanges = [], schemaOf = () => null) {
  const ow = verifyRes?.objectWide || {};
  const approvals = approvedObjectWide(records);
  const userIds = userAnswerIds(records);
  const items = [];
  if (ow.rows?.length) {
    const rowOf = taskRowIndex(tasks);
    for (const it of ow.rows) {
      const answer = it.kind === "mixed-navigation"
        ? approvalOf([approvals[`mixed-navigation:${it.entity}`]].filter(Boolean), decisions, { fallback: "⚠ no recorded answer", open: true })
        : approvalOf(citedUserAnswers(rowOf(it.pageKey, it.deliverable)?.outcomeReason, decisions, userIds), decisions,
          { fallback: "the approved plan", open: false });
      items.push({ pageKey: it.pageKey, change: OBJECT_WIDE_LABEL[it.kind](it), status: it.status, ...answer });
    }
  }
  for (const u of ow.unplanned || []) {
    items.push({ pageKey: u.pageKey, change: `Entity rule \`${cell(u.name)}\` on \`${cell(u.entity)}\` — NOT in the plan`, status: "on the object",
      ...approvalOf([u.approvedBy].filter(Boolean), decisions, { fallback: "⚠ no decision approves it", open: true }) });
  }
  items.push(...recordedAddOnItems(ow, standChanges, decisions, schemaOf));
  for (const t of tasks) {
    for (const [n, values] of notesMarkers(t.notes, OBJECT_WIDE_MARKER)) for (const v of values) {
      items.push({ pageKey: t.pageKey, change: `${cell(v)} (${where({ task: t, n })})`, status: "recorded by the builder",
        ...approvalOf(citedUserAnswers(v, decisions, userIds), decisions, { fallback: "⚠ no answer of the user's cited", open: true }) });
    }
  }
  return items;
}
// The add-ons a task recorded as a `Stand change (row N): add-on:` line that the plan does not already list: a
// corrective task's add-on reaches every list and lookup of its object as a planned one does. A plan row of the same
// kind and object covers a RelatedPage line only when the line binds the page the plan built for that row (or names
// none); a line binding another page re-points the object and is listed on its own. Entity rules are covered by the
// object: `--verify` reads every rule off an object the plan touches and lists each one it does not plan. Page business
// rules on a page the run built or created apply on that page alone and are no object-wide change. Two lines
// binding the same object to the same page are one change. An add-on line whose object cannot be read is listed on
// its own, so a line in a shape the engine does not know still reaches the reader as an object-wide change.
function recordedAddOnItems(ow, standChanges, decisions, schemaOf) {
  const rulesRead = new Set([...(ow.rows || []).filter((it) => it.kind === ADD_ON_ENTITY_RULES).map((it) => it.entity),
    ...(ow.unplanned || []).map((u) => u.entity)]);
  const coveredByPlan = (target) => (target.kind === ADD_ON_ENTITY_RULES ? rulesRead.has(target.entity)
    : (ow.rows || []).some((it) => it.kind === target.kind && it.entity === target.entity
      && (!target.page || schemaOf(it.pageKey) === target.page)));
  const groups = new Map();
  for (const c of standChanges) {
    if (c.kind !== "add-on" || isPageOnlyAddOn(c)) continue;
    const target = addOnTarget(c);
    if (target && coveredByPlan(target)) continue;
    const key = target ? `${target.kind} ${target.entity || ""} ${target.page || ""}` : `unread ${c.what}`;
    groups.set(key, [...(groups.get(key) || []), c]);
  }
  // One item per change; any of its lines citing the user's answer approves it, whatever the order of the lines.
  return [...groups.values()].map((lines) => ({ pageKey: lines[0].task?.pageKey || "run",
    change: `${cell(lines[0].what)} (${lines.map((c) => c.where).join(", ")})`, status: "written by a task, not in the plan",
    ...approvalOf(lines.flatMap((c) => userRefs(c).map((d) => d.ref)), decisions, { fallback: "⚠ no answer of the user's cited", open: true }) }));
}
// The imports a build task recorded as `Unreadable import:`. `--verify` did not follow the ones the read-back did not
// file; one it did file was measured anyway, and the table says so.
function unreadableImportsSection(tasks, built) {
  const items = unreadableImports({ tasks });
  if (!items.length) return [];
  const L = ["", `## Unreadable imports (${items.length})`, "",
    "Imports `get-page` cannot return. `--verify` did not follow these modules into the code rows of the page whose task recorded them; each such row waits for a person to check the reason.", "",
    "| # | Module | Reason | Recorded in | Followed by `--verify` |", "| --- | --- | --- | --- | --- |"];
  items.forEach((it, i) => L.push(`| ${i + 1} | \`${esc(it.name)}\` | ${cell(it.reason)} | \`${esc(String(it.file || ""))}\` | ${isFiledModule(built, it.name) ? "yes — the read-back filed it" : "no"} |`));
  return L;
}
function objectWideSection(items, pageName) {
  if (!items.length) return [];
  const open = items.filter((it) => it.open).length;
  const L = ["", `## Object-wide changes (${items.length})`, "",
    "Each of these reaches beyond the page it was built for: every page, list and lookup of the object sees it."
      + (open ? ` **${plural(open, "change")} without a recorded decision** — ask the user, record the answer, or undo the change.` : ""), "",
    "| # | Page | Change | Status | Approved by |", "| --- | --- | --- | --- | --- |"];
  items.forEach((it, i) => L.push(`| ${i + 1} | ${pageName(it.pageKey)} | ${it.change} | ${cell(it.status)} | ${it.approval} |`));
  return L;
}
function openMachineSection(rows, pageName) {
  const open = (rows || []).filter((r) => r.kind === "machine" && (r.outcome === "missing" || r.outcome === "unverified"));
  if (!open.length) return [];
  const L = [`## 3. The machine could not confirm (${open.length})`, "",
    "Plan-vs-built rows the engine could not close from the built pages. ❌ is a thing to build; ⚠ is a thing to"
    + " confirm or a record to file.", "",
    "| # | Page | Plan item | Status | Evidence (built page) |", "| --- | --- | --- | --- | --- |"];
  for (const r of open) L.push(`| ${r.n} | ${pageName(r.pageKey)} | ${cell(r.deliverable)} | ${r.status} | ${cell(r.evidence)} |`);
  return L;
}

// Per task: its rows joined to the verify rows, so the ledger says HOW each task was verified.
// States: machine / judge (confirmed) · hand (a plan item only a person can confirm) · extra (a row that is not a
// plan item — an orchestrator-authored repair task's own checklist; recorded by its agent, nothing verifies it) ·
// not-built / decided / boundary / na · open (no outcome yet, or the machine could not confirm it).
const DECIDED_ROW_KINDS = new Set([O_NOT_BUILT, O_NOT_APPLICABLE, O_WONT_DO, O_POSTPONED]);
// ORDER IS THE RULE HERE: a row can satisfy several of these at once, and the earlier answer is the more
// specific one. A decided row reported as merely `na` would lose the person's decision from the report.
function rowReportState(r, hv, inSet, keys) {
  if (inSet(keys.notBuilt) && r.outcomeKind === O_NOT_BUILT) return "not-built";
  if (inSet(keys.decided) && DECIDED_ROW_KINDS.has(r.outcomeKind)) return "decided";
  if (r.outcomeKind === O_NOT_APPLICABLE) return inSet(keys.unbacked) ? "boundary" : "na";
  if (r.outcomeKind === O_WONT_DO || r.outcomeKind === O_POSTPONED) return "decided";
  if (r.na || r.info || hv.how === "na") return "na";
  if (!r.outcomeKind) return "open";
  if (hv.how === "hand") return "hand";
  if (hv.how === "unknown") return "extra";
  return hv.ok ? hv.how : "open";
}
function taskRows(t, vidx, keys) {
  return (t.rows || []).map((r, i) => {
    const lk = labelKey(r.label);
    const key = `${r.pageKey || t.pageKey} ${lk}`;
    // The label-only fallback is ONLY for the synthetic whole-run task (pageKey "run"), whose rows come from several
    // pages and carry no page of their own. For a normal task the page IS known, so matching by bare label would
    // bleed a not-built / boundary state from one page onto a same-labeled row on another (init, common field names).
    const wholeRun = (r.pageKey || t.pageKey) === "run";
    const v = vidx.byKey.get(key) || (wholeRun ? vidx.byLabel.get(lk) : undefined);
    const hv = howVerified(v);
    const inSet = (set) => set.has(key) || (wholeRun && !!set.hasLabel?.has(lk));
    return { n: i + 1, label: r.label, outcome: r.outcome || "—", v, hv,
      state: rowReportState(r, hv, inSet, keys) };
  });
}
const num = (secNo, title) => `## ${secNo}. ${title}`;

function handCellText(hand, extra, extraNote) {
  if (hand) return `${hand}${extraNote}`;
  return extra ? `(${extra} not in the plan)` : "—";
}
function taskTableRow(t, i, rows, pageName) {
  const count = (pred) => rows.filter(pred).length;
  // Denominators leave out the rows the agent closed as a boundary / by decision: a Print button the plan said
  // not to migrate is not a machine row the task failed to confirm.
  const closedOtherwise = (r) => ["na", "decided", "boundary", "not-built"].includes(r.state);
  const machine = count((r) => r.hv.how === "machine" && !closedOtherwise(r)), machineOk = count((r) => r.state === "machine");
  const judge = count((r) => r.hv.how === "judge" && !closedOtherwise(r)), judgeOk = count((r) => r.state === "judge");
  const hand = count((r) => r.state === "hand");
  const extra = count((r) => r.state === "extra");
  const nb = rows.filter((r) => r.state === "not-built").map((r) => `${cell(r.label)} *(needs a decision)*`);
  const dec = rows.filter((r) => r.state === "decided").map((r) => `${cell(r.label)} *(by decision)*`);
  const mark = t.unread ? "⚠ unread" : cell(statusMark(t.status).replace("in-progress", "in progress").replace("todo", "queued"));
  const extraNote = extra ? ` (+${extra} not in the plan)` : "";
  const handCell = handCellText(hand, extra, extraNote);
  const confirmedCell = machine + judge ? `${machineOk + judgeOk}/${machine + judge}` : "—";
  const notBuiltCell = [...nb, ...dec].join("<br>") || "—";
  return `| ${i + 1} | [${cell(t.group || t.title || t.id)}](${enc(t.file)}) | ${pageName(t.pageKey)} | ${mark} | ${confirmedCell} | ${handCell} | ${notBuiltCell} |`;
}
function tasksSection(tasks, perTask, pageName, secNo) {
  const L = [num(secNo, `Tasks (${tasks.length})`), "",
    "One row per task file. `Status` is computed from the task's own `Outcome` cells. The two confirmation columns"
    + " count the task's plan items: **Confirmed** — the engine found the item on the built page (read through get-page), or the build"
    + " agent's evidence record was found convincing by a separate reviewer; **To confirm manually** — nobody yet, a person has to open the page.", "",
    "| Step | Task | Page | Status | Confirmed | To confirm manually | Not built |",
    "| --- | --- | --- | --- | --- | --- | --- |"];
  tasks.forEach((t, i) => L.push(taskTableRow(t, i, perTask.get(t.id) || [], pageName)));
  return L;
}

const SETTLED_STATES = new Set(["machine", "judge", "na", "decided", "extra"]);
// One open row's "What closes it" cell — extracted so detailsSection stays under Sonar's cognitive-complexity ceiling.
function openRowHow(r, t, checks) {
  if (r.state === "not-built") return "decision needed — see section 1";
  if (r.state === "boundary") return "confirm the boundary — see section 2";
  if (r.state === "open" && (!r.outcome || r.outcome === "—")) return `— no outcome recorded yet (task ${cell(statusMark(t.status))})`;
  if (r.state === "open") return r.v ? `${r.v.status} — ${cell(brief(r.v.evidence, 140))}` : "⚠ recorded by the agent but not in this run's plan-vs-built table";
  const c = checks.get(r.n);
  return c ? `☐ confirm manually — ${cell(c)}` : `☐ confirm manually — no \`Check on stand\` line; the check is in the task's notes (row ${r.n})`;
}
function detailsSection(tasks, perTask, pageName, secNo) {
  const needs = tasks.filter((t) => (perTask.get(t.id) || []).some((r) => !SETTLED_STATES.has(r.state)));
  const L = [num(secNo, `Task details — what is still open per task (${needs.length})`), ""];
  if (!needs.length) { L.push("Nothing — every plan item of every task was confirmed by the machine or by evidence + judge."); return L; }
  L.push("Only the tasks with something still open: a plan item to confirm manually, a decision to make, or an item the built page"
    + " could not confirm. A ☐ row carries the check the build agent wrote (`Check on stand`), or points at the task's"
    + " notes. Rows of an orchestrator-authored task that are not plan items (\"+N not in the plan\" above) are not"
    + " listed — the agent recorded them built and nothing else can check them.", "");
  for (const t of needs) {
    const rows = (perTask.get(t.id) || []).filter((r) => !SETTLED_STATES.has(r.state));
    const checks = markers(t.notes, CHECK_MARKER);
    L.push(`**${tasks.indexOf(t) + 1}. [${cell(t.group || t.id)}](${enc(t.file)})** — ${pageName(t.pageKey)} · ${cell(statusMark(t.status))}`, "",
      "| # | Plan item | Build agent recorded | What closes it |", "| --- | --- | --- | --- |");
    for (const r of rows) L.push(`| ${r.n} | ${cell(r.label)} | ${cell(r.outcome)} | ${openRowHow(r, t, checks)} |`);
    L.push("");
  }
  return L;
}

// point 6 helpers — the carry-over row-level list of every postponed item, with its decision and
// destination parsed out of the cell text. `--decide --postponed` writes cells shaped `postponed — <reason>
// (D<N>) → <destination>`; the regex below picks D<N> out and anchors the destination on the LAST `→`
// The LAST arrow, because a decision title may itself carry one — a reference like `see D3 → D4` — and
// anchoring on the first would swallow it into the destination and break the Jira-link render.
const POSTPONED_DECISION_RE = /\(D(\d{1,3})\)/;
function parsePostponedCell(text) {
  const s = String(text || "");
  const dmatch = POSTPONED_DECISION_RE.exec(s);
  const decision = dmatch ? `D${dmatch[1]}` : null;
  const lastArrow = s.lastIndexOf("→");
  const destination = lastArrow < 0 ? null : s.slice(lastArrow + 1).trim() || null;
  return { decision, destination };
}
function collectPostponedRows(tasks) {
  const out = [];
  for (const t of tasks || []) {
    if (t.unread) continue;
    (t.rows || []).forEach((r, i) => {
      if (r.outcomeKind !== O_POSTPONED) return;
      const { decision, destination } = parsePostponedCell(r.outcome);
      out.push({ task: t, row: r, n: i + 1, decision, destination });
    });
  }
  return out;
}
function postponedGroups(items) {
  const by = new Map();
  for (const it of items) {
    const key = `${it.decision || "?"} → ${it.destination || "?"}`;
    if (!by.has(key)) by.set(key, { decision: it.decision, destination: it.destination, rows: [] });
    by.get(key).rows.push(it);
  }
  return [...by.values()];
}
// A destination that reads as an issue key (`PROJ-42`, `ABC-7`) is rendered as a link into the same
// Jira/GitHub tracker the plan lives in; free text passes through as-is. The link target uses a per-project
// convention (`https://…/browse/<KEY>`) that the reader's environment resolves — the report is markdown, so
// this is just a hint rather than a hard reference.
const ISSUE_KEY_RE = /^[A-Z][A-Z0-9]+-\d+$/;
const renderDestination = (d) => {
  const s = String(d || "").trim();
  if (!s) return "—";
  if (ISSUE_KEY_RE.test(s)) return `[${cell(s)}](https://creatio.atlassian.net/browse/${encodeURIComponent(s)})`;
  return cell(s);
};
// Every decisions.md entry decided by the orchestrator or answered by a stand-in (`Decided by: orchestrator` /
// `proxy`): choices made without asking the person who owns the migration. Listed so that person can see each one and
// overturn it; a choice they never hear about is one they cannot overturn.
function decidedWithoutYouSection(entries) {
  if (!entries.length) return [];
  return [`## Decided without you (${entries.length})`, "",
    "The agent or a stand-in made these choices (`Decided by: orchestrator` or `proxy` in `decisions.md`). Each is open to change: say so, and it becomes a question.", "",
    ...entries.map((d) => `- **${esc(d.id)}** — ${esc(d.title || "?")}`)];
}
// The decisions.md above the task folder `dir`, read once: its records (for the object-wide approvals), the two
// sections read off it, and the count of missed plan questions (null without a recorded approval). Read only beside a
// task folder: with none, `..` would name whatever folder the process happens to run in. An unreadable decisions.md
// does not stop the report; each section says what it could not list, and no object-wide change counts as approved.
// `planAnswers` are the D<N> the plan's questions name as their answers: never a build question.
function decisionLogSections(dir, planAnswers) {
  if (!dir) return { records: [], withoutYou: [], afterApproval: [], missed: null };
  let log;
  try {
    log = readDecisionLog(path.join(dir, ".."));
  } catch (e) {
    const why = `⚠ decisions.md could not be read (${esc(e.message)}), so`;
    return { records: [], withoutYou: ["## Decided without you", "", `${why} the choices the agent made without asking are not listed.`],
      afterApproval: ["## Questions after plan approval", "", `${why} the questions asked after the plan's approval are not counted.`], missed: null };
  }
  const asked = questionsAfterApproval(log, planAnswers);
  return { records: log.records, withoutYou: decidedWithoutYouSection(orchestratorDecisions(log.records)),
    afterApproval: questionsAfterApprovalSection(asked), missed: asked.approved ? asked.missed.length : null };
}
// THE QUESTIONS THE BUILD STOPPED ON: every answer decisions.md records after the plan's approval
// (`questionsAfterApproval`), with the count of those discovery could have asked before it. A build-time question
// costs a wait for a person and the rework of what was built without the answer, so the count is the gap between
// the plan and the build. Nothing for a run whose plan approval is not recorded.
function questionsAfterApprovalSection({ approved, questions, missed }) {
  if (!approved) return [];
  if (!questions.length) return ["## Questions after plan approval (0)", "", "None: the build asked nothing the approved plan had not."];
  const how = (q) => {
    if (q.planQuestion === PLAN_QUESTION_BUILD_ONLY) return `build-only — ${cell(q.reason)}`;
    return q.planQuestion ? "missed" : "missed (no `Plan question:` line)";
  };
  return [`## Questions after plan approval (${questions.length})`, "",
    `**Missed plan questions: ${missed.length} of ${questions.length}.** Discovery could have asked them before the plan was approved; each one stopped the build to wait for an answer. \`build-only\` names what only the build could learn.`, "",
    "| Decision | Question | Plan question |", "| --- | --- | --- |",
    ...questions.map((q) => `| ${esc(q.id)} | ${cell(q.title || "?")} | ${how(q)} |`)];
}
function carryOverSection(items, pageName) {
  if (!items.length) return [];
  const L = [`## Carry-over — postponed items (${items.length})`, "",
    "Rows a person deferred through `--decide --postponed`. Each is a DEBT with a destination — not a real"
    + " miss (the verdict stays 🟡, not 🔴), but they are not done either and belong on a backlog. Use this"
    + " list to file follow-up work; the destination is what the person named when they decided.",
    "", "| # | Page | Plan item | Decision | Destination | Recorded in |",
    "| --- | --- | --- | --- | --- | --- |"];
  items.forEach((it, i) => {
    const dec = it.decision ? `**${it.decision}**` : "⚠ no D<N> found in the cell";
    L.push(`| ${i + 1} | ${pageName(it.row.pageKey || it.task.pageKey)} | ${cell(it.row.label)} | ${dec} | ${renderDestination(it.destination)} | [${cell(it.task.group || it.task.id)}](${enc(it.task.file)}), row ${it.n} |`);
  });
  return L;
}

// `set` is the MERGED task set (`syncRepairDir(...).set` or `readMergedTaskDir`) — never raw `readTaskDir` output,
// whose rows carry no plan `na` and would report every approved boundary as agent-asserted. `dir` is the task
// folder (decisions.md / plan.md are read from its parent); `dirLabel` is only what the report prints for it.
// WHY THE LEDGER YIELDED NOTHING, matched to the refusal's own reason. "Could not be read" is the narrowest of
// them: a cut that parses perfectly well but does not cover the plan refuses here too, and calling that a read
// failure sends the reader to check a file whose syntax is fine. `null` when the ledger was readable.
function ledgerReason(set) {
  if (!set?.refused) return null;
  const detail = (set.problems || []).join("; ") || "the task folder could not be read";
  const how = !set.refusal || set.refusal === REFUSED_UNREADABLE ? "could not be read" : "yielded no tasks";
  return `the task ledger ${how} (${esc(detail)}) — the run cannot be called complete until the folder is fixed`
    + " and re-verified";
}

// The verdict is the CONJUNCTION over every gate the CLI exits 2 on — gate / structure / coverage / list read
// from `result`, the dispatch gate passed in from migrate.mjs — so the report can never read COMPLETE on a
// rejected run.
function gateReasons(result, gates) {
  const out = [];
  if (result?.gate?.blocked) out.push("the build gate is BLOCKED — the plan is not approvable");
  if (result?.structure && !result.structure.complete) out.push("the plan STRUCTURE is incomplete — not ready to build");
  if (result?.coverage && !result.coverage.complete) out.push("schema members are UNACCOUNTED — no Freedom artifact and no decision");
  if (result?.listGate?.blocked) out.push("the LIST page gate is BLOCKED — the list page is not approvable");
  if (gates?.dispatchFailed) out.push("the DISPATCH gate failed — a task was closed with no dispatch token");
  return out;
}
// A task computed `not-applicable` is the plan's own boundary: every row of it is a plan-boundary row, and the
// engine writes that outcome only from `r.na`. One with rows the plan did NOT mark that way is a person's
// decision written as a plan fact, so it has to cite a recorded decision and must not leave plan rows
// unaccounted while the run reads COMPLETE.
// A CLASSIC FEATURE A BUILDER DROPPED ON ITS OWN SAY-SO. Only a person drops a feature, through a recorded `D<N>`;
// a builder leaves the row `not-built — needs-decision`. So a `## Notes` entry that drops one (`Dropped:`, `won't do`,
// `not ported`) is an unanswered question the result must not pass over, unless it cites a decision ABOUT that
// feature: one that resolves and whose title shares a word with the entry — citing an unrelated `D<N>` authorises
// nothing. A claim that Freedom has no equivalent is the same unless the entry names its row and that row's plan item
// has a `Checked (row N)` line saying what was checked, in this task or any other task of the run (another task may also
// name the claim's own row: `Checked (row N of <task id>)`). An entry is a bullet with the lines wrapped under it. The question
// and check entries themselves are not drops (a question names its options), and neither is a negated one
// ("nothing was dropped"). A drop word counts only in an entry about the plan: one that names a row, opens with the
// drop as its label (`Dropped:`, `Not ported here …`) or names Classic — "dropped the stale import" is not one.
// Two kinds of entry name no Classic feature at all, each on positive evidence and never for an entry that names a row
// (a plan row's omission always goes to the decision check): an EXISTENCE CHECK, labelled so (`Existence check …:`),
// that reports a search for a page or schema found no Freedom counterpart; and a drop whose dropped items are all
// METADATA OR TOOLING by name, as the subject of the drop ("designer metadata (className, key) was dropped", "debug
// logging was dropped") — "the button was dropped due to tooling limitations" drops a button. The entry's list marker
// (`-`, `*`, `>`, `1.`, `1)`) is formatting, so a label is read after it.
// `Checked (row N): …`, or `Checked (row N of <task id>): …` for a row of the task it names.
const CHECKED_MARKER = /^[\s*>-]*Checked \(row (\d+)(?: of ([^()]+))?\)[\s:*]*[^\s:*]/i;
const DROP_WORDS = /\b(?:dropped|won'?t[\s-]do|wont-do|not ported|will not (?:build|port))\b/i;
const ENTRY_MARKER = /^[\s*>+-]*(?:\d+[.)]\s+)?[\s*]*/;
const entryBody = (entry) => entry.replace(ENTRY_MARKER, "");
const DROP_LABEL = /^(?:dropped|won'?t[\s-]do|wont-do|not ported|will not (?:build|port))\b/i;
const NEGATED_DROP =/\b(?:nothing|none|no)\b[^.;:]{0,40}\b(?:dropped|not ported|won'?t[\s-]do)\b/i;
// "no Freedom (list) equivalent" and "Freedom has no …": two small patterns, either one is the claim
const NO_FREEDOM_EQUIVALENT = /\bno\s(?:[\w-]+\s){0,3}?freedom\s(?:[\w-]+\s){0,2}?(?:equivalent|analog(?:ue)?|counterpart)\b/i;
const FREEDOM_HAS_NO = /\bfreedom\s(?:has|offers|provides)\sno\b/i;
const NO_EQUIVALENT = { test: (s) => NO_FREEDOM_EQUIVALENT.test(s) || FREEDOM_HAS_NO.test(s) };
// The one row a no-equivalent claim names, the row its `Checked (row N)` line must answer: `row N`, or `row N of <task id>`.
const ROW_REF = /\brow\s(\d+)\b(?:\s+of\s+((?:task\s+)?`?[\w-]+(?:\.md)?))?/i;
// Every row number an entry names: `row 8`, `rows 20-21` (or an en dash), `rows 3, 5 and 7`, `rows 1 and 3–5`. The
// whole list is one reference, whatever mix of commas, `and` and ranges it holds, so a range after `and` is read too.
// A range wider than any task's table is read as its two ends. `of <task id>` after the list names the task it is in,
// by its id or its file name (read without `.md`).
const ROW_REFS = /\brows?\s+(\d(?:[\d\s,–-]|and\b)*)(?:of\s+((?:task\s+)?`?[\w-]+))?/gi;
// A reference is read as tokens, numbers and dashes; a dash between two numbers makes a range.
const ROW_TOKEN = /\d+|[-–]/g;
const isDash = (t) => t === "-" || t === "–";
const MAX_ROW_RANGE = 500;
function rangeNumbers(from, to) {
  if (to < from || to - from > MAX_ROW_RANGE) return [from, to];
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}
function addRefNumbers(ref, out) {
  const tokens = ref.match(ROW_TOKEN) || [];
  let i = 0;
  while (i < tokens.length) {
    const to = tokens[i + 2];
    const range = !isDash(tokens[i]) && isDash(tokens[i + 1]) && to !== undefined && !isDash(to);
    if (range) rangeNumbers(Number(tokens[i]), Number(to)).forEach((n) => out.add(n));
    else if (!isDash(tokens[i])) out.add(Number(tokens[i]));
    i += range ? 3 : 1;
  }
}
function rowRefs(s) {
  return [...s.matchAll(ROW_REFS)].flatMap(([, list, ref]) => {
    const numbers = new Set();
    addRefNumbers(list, numbers);
    return [...numbers].map((n) => ({ n, ref }));
  });
}
const namesRow = (s) => rowRefs(s).length > 0;
// An existence check reports a lookup of a page or a schema, and only that claim is exempt. The claim is the first
// sentence after the label (`Existence check …:`): it opens with the lookup tool (any `get-` / `list-` / `find-`
// tool), says what the lookup found, and names the page or schema it looked up and nothing else — "`list-pages`
// package `Work` found no Freedom counterpart of `OrderPage`". Every plain lowercase word in it, inside parentheses
// too, is lookup vocabulary; names (backticked or Capitalized) are the targets. A feature named in it ("`get-page`
// confirmed the Classic print button has no Freedom counterpart", "… for (print button)") makes it no existence claim.
// Each name is the subject of the lookup — the tool's argument (a page tool's a page or a pattern), a name ending in
// `Page`, `Section` or `Schema`, or one followed by the word page, schema, section, entity or object — or what the
// lookup ran with: the tool, a package (`package <Name>`), the parent schema (`parent <Name>`), `Classic` or `Freedom`.
// The subjects are ONE target: at least one, every one that is not a pattern is the same name, at most one pattern,
// and a pattern matches the concrete name beside it — so a lookup that names no page or schema, or reaches a
// conclusion about a second identifier (`OrderPage` … for `PrintPage`, `OrderPage*` … for `PrintPage`), is no
// existence claim. Beside a pattern, a concrete name is a result of the lookup, and a name ending in `Page` that the
// pattern matches may name a control as well as a page: it is the subject only when it is what the lookup returned
// (`\`*Order*\` found only the Classic \`OrderPage\``) or the note says what it is (`… of the \`OrderPage\` page`).
// A control or any other part of a page (`PrintButton`) is a feature, backticked or not. The sentences after the claim are read as notes of
// their own.
const EXISTENCE_PREFIX = /^existence check\b[^:]*:\s*/i;
const LEADING_LOOKUP = /^`?(?:get|list|find)-[a-z]+(?:-[a-z]+)*`?\s/;
const LOOKUP_RESULT = /\b(?:found|returned|listed|lists|shows|showed)\b/;
const LOOKUP_NAMES = [/`[^`]*`/g, /[()]/g, /\b(?:get|list|find)-[a-z-]+/g, /\b[A-Z][\w*-]*/g, /[\d*]+/g];
const withoutNames = (s) => LOOKUP_NAMES.reduce((t, re) => t.replace(re, " "), s);
const LOOKUP_WORDS = new Set(["the", "a", "an", "and", "or", "of", "in", "for", "by", "on", "with", "no", "not", "any", "only",
  "found", "returned", "listed", "lists", "shows", "showed", "counterpart", "counterparts", "equivalent", "equivalents", "page",
  "pages", "schema", "schemas", "section", "sections", "entity", "entities", "object", "objects", "app", "apps",
  "application", "package", "packages", "name", "named", "that", "this", "match", "matches", "result", "results",
  "record", "records", "parent", "so", "nothing", "was", "were", "is", "it", "created", "duplicated", "twice", "again"]);
const SENTENCE_END = /[.;!?](?:\s+|$)/;
// The same end with closing formatting after the mark: `… built.** Rows 3–13 …`. A closing bracket is no end: the
// sentence goes on after `(tabs, buttons, etc.)`, and after the full stop of an abbreviation
// unless a capital letter starts the next word.
const SENTENCE_STOP = String.raw`(?<!\b(?:e\.g|i\.e|etc|vs|cf))[.;!?]`;
const STOP_BEFORE_CAPITAL = String.raw`\.(?=\s+[*_"“(]*[A-Z])`;
const CLAUSE_END = new RegExp(String.raw`(?:${SENTENCE_STOP}|${STOP_BEFORE_CAPITAL})[*_\x60"”]*(?:\s+|$)`);
// A clause that goes on with the drop before it: `row 8 stays won't-do; row 12 too`, `the print button goes the same way`.
// One that says the work is done does not.
const SAME_WAY = /\b(?:go|goes|went)\sthe\ssame\sway\b/i;
// `… the same way as row 8`: row 8 is what the drop is compared with. It has to be closed like a dropped row, but it does
// not say what the clause drops.
const SAME_WAY_AS_ROW = /\bsame\sway\sas\s(?:the\s)?rows?\b/i;
const BEFORE_COMPARED_ROWS = /\bsame\sway\sas\s(?:the\s)?$/i;
const withoutComparedRows = (s) => s.replace(ROW_REFS, (ref, _list, _task, at) => (BEFORE_COMPARED_ROWS.test(s.slice(0, at)) ? "" : ref));
const ENDS_AS_MORE = /\b(?:too|also|as well|likewise|ditto|same way)\W*$/i;
const LEADING_WORDS = /^\W*(?:and\s|the\s)*/i;
const STARTS_AS_MORE = /^(?:same|likewise|ditto|also):?\s(?:goes\s|applies\s|as\s)?(?:for|to|rows?)\b/i;
// The work is said to be done by the predicate of the clause: `row 12 is built`, `rows 3 and 4 checked`. A done word that
// describes the feature (`the built-in button`, `the button that was added in 2019`, `was built in Classic`) says nothing.
const DONE_PREDICATE = /\b(?:ROW|is|are|was|were)\s+(?:(?:also|now|already)\s+)?(?:built|added|ported|checked|verified|confirmed|works?)\b(?!-)/;
const DESCRIBES_FEATURE = /\b(?:which|that|classic)\b/i;
const saysDone = (s) => DONE_PREDICATE.test(s.replace(ROW_REFS, "ROW ")) && !DESCRIBES_FEATURE.test(s);
const CONTINUES_DROP = {
  test: (s) => (SAME_WAY.test(s) || SAME_WAY_AS_ROW.test(s) || ENDS_AS_MORE.test(s) || STARTS_AS_MORE.test(s.replace(LEADING_WORDS, ""))) && !saysDone(s),
};
// Two drops joined in one clause (`rows 3–13 stay won't-do, and the print button was dropped`) are judged one by one.
// So are two drops on either side of an abbreviation.
const DROP_JOIN = /,\s+(?:and|but|while)\s+/i;
const ABBREVIATION = /\b(?:e\.g|i\.e|etc|vs|cf)\.\s+/i;
function splitDrops(clause, at) {
  const parts = clause.split(at);
  return parts.filter((p) => DROP_WORDS.test(p) || CONTINUES_DROP.test(p)).length > 1 ? parts : [clause];
}
const joinedDrops = (clause) => splitDrops(clause, DROP_JOIN).flatMap((part) => splitDrops(part, ABBREVIATION));
// The clauses of an entry that drop something: each with a drop word, and each that continues one.
function dropClauses(text) {
  const dropping = [];
  let inDrop = false;
  for (const sentence of text.split(CLAUSE_END)) {
    const drops = DROP_WORDS.test(sentence);
    for (const clause of joinedDrops(sentence)) {
      inDrop = DROP_WORDS.test(clause) || ((inDrop || drops) && CONTINUES_DROP.test(clause));
      if (inDrop) dropping.push(clause);
    }
  }
  return dropping;
}
const lookupWordsOnly = (s) => (withoutNames(s).match(/[a-z][\w'-]*/gi) || []).every((w) => LOOKUP_WORDS.has(w.toLowerCase()));
const CLAIM_NAME = /`([^`]*)`|\b([A-Z][\w*-]*)/g;
const LOOKUP_TOOL = /^(?:get|list|find)-[a-z]+(?:-[a-z]+)*$/;
const PAGE_OR_SCHEMA_NAME = /(?:Page|Section|Schema)$/;
const NAMES_A_TARGET = /^\s+(?:page|pages|schema|schemas|section|sections|entity|object)\b/i;
const AFTER_PACKAGE = /\bpackages?\s+$/i;
const AFTER_PARENT = /\bparent\s+$/i;
const AFTER_TOOL = /`?((?:get|list|find)-[a-z]+(?:-[a-z]+)*)`?\s+$/;
const MARK_WORDS = new Set(["classic", "freedom"]);
// The words before a name the lookup returned: `found only the Classic `, `returned `, `listed the `.
const LOOKUP_RETURNED = /\b(?:found|returned|listed|lists|shows|showed)\s+(?:only\s+)?(?:the\s+)?(?:(?:Classic|Freedom)\s+)?$/i;
const SUBJECT = "subject", CONTEXT = "context";
// What one name of the claim is to the lookup — its SUBJECT, the CONTEXT it ran in, or null (a feature): see the rule above.
function lookupRole(name, before, after) {
  if (LOOKUP_TOOL.test(name) || MARK_WORDS.has(name.toLowerCase()) || AFTER_PACKAGE.test(before) || AFTER_PARENT.test(before)) return CONTEXT;
  if (PAGE_OR_SCHEMA_NAME.test(name) || NAMES_A_TARGET.test(after)) return SUBJECT;
  const tool = AFTER_TOOL.exec(before)?.[1];
  return tool && (!tool.includes("page") || name.includes("*")) ? SUBJECT : null;
}
// A lookup pattern (`Order*`, `*Order*`) as a whole-name matcher; Creatio schema names compare case-insensitively.
const REGEX_SPECIAL = /[.+?^${}()|[\]\\-]/g;
const ESCAPED_MATCH = String.raw`\$&`;
function patternMatcher(pattern) {
  const body = pattern.split("*").map((part) => part.replaceAll(REGEX_SPECIAL, ESCAPED_MATCH)).join(".*");
  return new RegExp(`^${body}$`, "i");
}
function namesOnlyTargets(claim) {
  const named = [...claim.matchAll(CLAIM_NAME)].map((m) => {
    const name = m[1] ?? m[2], after = claim.slice(m.index + m[0].length);
    const before = claim.slice(0, m.index);
    return { name, role: lookupRole(name, before, after), typed: NAMES_A_TARGET.test(after) || LOOKUP_RETURNED.test(before) };
  });
  if (!named.every((n) => n.role)) return false;
  const subjects = named.filter((n) => n.role === SUBJECT);
  const patterns = new Set(subjects.filter((n) => n.name.includes("*")).map((n) => n.name));
  const concrete = subjects.filter((n) => !n.name.includes("*"));
  const targets = new Set(concrete.map((n) => n.name));
  const [pattern] = patterns;
  const evidenced = !pattern || concrete.every((n) => n.typed && patternMatcher(pattern).test(n.name));
  return subjects.length > 0 && targets.size <= 1 && patterns.size <= 1 && evidenced;
}
// The text of the entry left after its existence claim, or null when the entry is no existence check.
function afterExistenceClaim(entry) {
  const body = entryBody(entry);
  if (!EXISTENCE_PREFIX.test(body) || namesRow(entry)) return null;
  const rest = body.replace(EXISTENCE_PREFIX, "");
  const end = SENTENCE_END.exec(rest);
  const claim = end ? rest.slice(0, end.index) : rest;
  const isClaim = LEADING_LOOKUP.test(claim) && LOOKUP_RESULT.test(claim) && lookupWordsOnly(claim) && namesOnlyTargets(claim);
  if (!isClaim) return null;
  return end ? rest.slice(end.index + end[0].length) : "";
}
// "<metadata or tooling> (…) was dropped": the subject of the drop is named as metadata or tooling.
const METADATA_DROP = /\b(?:designer\s+)?(?:metadata|classname)\s*(?:\([^)]*\)\s*)?(?:was|were|been)\s+dropped\b/gi;
const TOOLING_DROP = /\b(?:debug|tooling)\s+(?:code|log\w*|statements?|output)\s+(?:was|were|been)\s+dropped\b/gi;
// The text names a plan row or Classic, or opens with a drop label: it is about a Classic feature.
const namesPlanFeature = (s) => namesRow(s) || DROP_LABEL.test(entryBody(s)) || /\bclassic\b/i.test(s);
// Every drop in the entry is a named metadata or tooling drop, and the entry names no row.
function dropsOnlyMetadata(entry) {
  if (namesRow(entry)) return false;
  const rest = entry.replace(METADATA_DROP, "").replace(TOOLING_DROP, "");
  return rest !== entry && !DROP_WORDS.test(rest);
}
// A wrapped line is indented and opens no bullet, numbered item, quote or heading of its own.
const CONTINUATION = /^\s+(?![-*+>#]|\d+[.)]\s)\S/;
function noteEntries(notes) {
  const entries = [];
  for (const raw of String(notes || "").split(/\r?\n/)) {
    if (CONTINUATION.test(raw) && entries.length) entries[entries.length - 1] += " " + raw.trim();
    else if (raw.trim()) entries.push(raw.trim());
  }
  return entries;
}
// The cited answer approves the drop the note records: it is the user's own and its `Approves: omit:<feature>` names a
// feature the note names, word for word.
function approvesOmission(entry, features) {
  if (!features) return false;
  const note = ` ${featureKey(entry)} `;
  return [...features].some((f) => f && note.includes(` ${f} `));
}
// A `Checked (row N)` line is a fact of the run about a plan item: any task may hold the check of a claim another
// task made, since a closed task cannot be edited to add it. `row N` is the writing task's own row number (a repair
// task numbers its rows from 1), `row N of <task id>` a row of the task it names. Each line is read through that task's
// row table and keyed by page + row label; a number naming no row there, or a name that is no task of the run, clears
// nothing.
const namedTask = (tasks, ref) => findTaskByHandle(tasks, ref.replaceAll("`", "").trim().replace(/^task\s+/i, ""));
function checkedLines(task, tasks) {
  return String(task.notes || "").split(/\r?\n/).map((line) => CHECKED_MARKER.exec(line)).filter(Boolean)
    .map(([, n, ref]) => ({ task, n: Number(n), of: ref ? namedTask(tasks, ref) : task, namesTask: !!ref }));
}
function checkedPlanItems(tasks) {
  const items = new Map(), own = new Map();
  for (const t of tasks) {
    const lines = checkedLines(t, tasks);
    own.set(t, new Set(lines.filter((l) => l.of === t && (!l.namesTask || rowAt(t, l.n))).map((l) => l.n)));
    for (const line of lines) {
      const row = line.of && rowAt(line.of, line.n);
      if (!row) continue;
      const key = taskRowKey(line.of, row);
      if (!items.has(key)) items.set(key, []);
      items.get(key).push(line);
    }
  }
  return { items, own, tasks };
}
// The task's own `Checked (row N)` line for the claimed row number clears the claim by number, row table or not (one that
// names the task needs the row in its table); otherwise
// another task's line on the same plan item does, and is returned so the result can name it. A claim on a row of a task
// it names is answered by any line on that plan item, the writing task's own too.
const rowAt = (task, n) => (task.rows || [])[n - 1];
function checkOf(task, { n, of }, checked) {
  if (!of) return null;
  if (of !== task) {
    const namedRow = rowAt(of, n);
    return (namedRow && checked.items.get(taskRowKey(of, namedRow))?.[0]) || null;
  }
  if (checked.own.get(task).has(n)) return { task, n, of: task };
  const row = rowAt(task, n);
  return (row && checked.items.get(taskRowKey(task, row))?.find((c) => c.task !== task)) || null;
}
// A drop entry that only restates rows a person already closed is no drop: every clause that holds a drop word, or
// continues one, names rows, and each of them, read through the row table of the task it names (the writing task where it
// names none), is `wont-do`, `postponed` or `not-applicable`. A clause with no drop word drops nothing, so a row it names may also be `built`; a row with no
// recorded outcome, or a number the task has no row for, blocks there too. `open` lists the rows that block when the
// entry also names another row, so the result can say which one.
function decidedRowsOf(task, text, tasks) {
  const outcomes = new Map();
  const rowsIn = (s) => rowRefs(s).map(({ n, ref }) => {
    const of = claimedTask(task, ref, tasks);
    const row = of === task ? `${n}` : `${n} of ${ref}`;
    outcomes.set(row, of && rowAt(of, n)?.outcomeKind);
    return row;
  });
  const named = new Set(rowsIn(text));
  const dropping = dropClauses(text);
  const droppedRows = new Set(dropping.flatMap(rowsIn));
  const isOpen = (row) => !DECIDED_OUTCOMES.has(outcomes.get(row)) && (droppedRows.has(row) || outcomes.get(row) !== O_BUILT);
  const open = [...named].filter(isOpen);
  const cleared = !open.length && dropping.length > 0 && dropping.every((clause) => namesRow(withoutComparedRows(clause)));
  return { cleared, open: open.length < named.size ? open : [] };
}
function openRowsNote(open) {
  if (!open.length) return "";
  const noun = open.length > 1 ? "rows" : "row";
  return ` (open: ${noun} ${open.join(", ")})`;
}
// Whether the entry's drop words block: they drop something about the plan, and not only rows a person closed.
const NO_DROP = Object.freeze({ blocks: false, open: [] });
function dropWordsVerdict(task, text, tasks) {
  const aboutPlan = DROP_WORDS.test(text) && !NEGATED_DROP.test(text) && namesPlanFeature(text) && !dropsOnlyMetadata(text);
  if (!aboutPlan) return NO_DROP;
  const decided = decidedRowsOf(task, text, tasks);
  return { blocks: !decided.cleared, open: decided.open };
}
// The task whose row a claim names: null for a task reference (an id or a file name) that no task of the run has, the
// writing task when the claim names none or goes on in words (`row 3 of the plan`).
const TASK_REFERENCE = /(?:^`?task[\s-])|(?:^`?[0-9a-f]{8}$)|(?:\.md$)/i;
function claimedTask(task, ref, tasks) {
  if (!ref) return task;
  return namedTask(tasks, ref) || (TASK_REFERENCE.test(ref) ? null : task);
}
// A `Checked` line is no note about a drop. One that names a task is a `Checked` line only when that task is in the run
// and has the row; otherwise it is read as any other note.
function isCheckedLine(task, entry, tasks) {
  const [line] = checkedLines({ ...task, notes: entry }, tasks);
  return !!line && (!line.namesTask || (!!line.of && !!rowAt(line.of, line.n)));
}
function noteDrops(task, decisions, omissions, checked) {
  const drops = [], checkedElsewhere = [];
  for (const entry of noteEntries(task.notes)) {
    if (DECISION_MARKER.test(entry) || isCheckedLine(task, entry, checked.tasks)) continue;
    const text = afterExistenceClaim(entry) ?? entry;
    const rowRef = NO_EQUIVALENT.test(text) ? ROW_REF.exec(text) : null;
    const claim = rowRef && { task, n: Number(rowRef[1]), of: claimedTask(task, rowRef[2], checked.tasks) };
    const check = claim && checkOf(task, claim, checked);
    const words = dropWordsVerdict(task, text, checked.tasks);
    const dropped = words.blocks || (NO_EQUIVALENT.test(text) && !check);
    if (dropped && !decisionRefs(entry, decisions).resolved.some((d) => approvesOmission(entry, omissions.get(d.ref)))) drops.push({ entry, open: words.open });
    else if (!dropped && check && check.task !== task) checkedElsewhere.push({ ...claim, by: check });
  }
  return { drops, checkedElsewhere };
}
// The builders' note lines the result blocks on, and the no-equivalent claims another task's `Checked` line cleared.
function builderDrops(tasks, decisions, omissions = new Map()) {
  const checked = checkedPlanItems(tasks);
  const found = [], checkedElsewhere = [];
  for (const t of tasks) {
    const own = noteDrops(t, decisions, omissions, checked);
    found.push(...own.drops.map(({ entry, open }) => `${esc(t.file)}: “${brief(entry, 160)}”${openRowsNote(open)}`));
    checkedElsewhere.push(...own.checkedElsewhere);
  }
  const reasons = found.length
    ? [`${plural(found.length, "note line")} where a builder dropped a Classic feature, or said Freedom has no equivalent,`
      + ` with no answer of the user's approving it (\`Approves: omit:<feature>\`) and no \`Checked (row N)\` line (a later task writes \`Checked (row N of <task id>)\`) — leave the row \`not-built — needs-decision\` and ask the person: ${found.slice(0, 4).join(" · ")}${found.length > 4 ? " · …" : ""}`]
    : [];
  return { reasons, checkedElsewhere };
}
export function builderDropReasons(tasks, decisions, omissions = new Map()) {
  return builderDrops(tasks, decisions, omissions).reasons;
}
function naUnbackedReasons(tasks, decisions) {
  const naUnbacked = tasks.filter((t) => t.status === S_NOT_APPLICABLE
    && (!decisionRefs(t.notes || "", decisions).resolved.length || (t.rows || []).some((r) => !r.outcomeKind && !r.na)));
  return naUnbacked.length
    ? [`${plural(naUnbacked.length, "task")} closed not-applicable with no recorded decision (or with rows left unaccounted)`]
    : [];
}
// AC 13 — 🟡 IS GRANTED ONLY OVER DECISIONS THAT STILL RESOLVE. `collectPostponedRows` parses the cell TEXT,
// so it accepts a `(D<N>)` naming a decision renamed or deleted from decisions.md after the cell was written,
// and a cell carrying no destination at all. Neither is a person's answer: one points at nothing, the other
// names no debt to carry. Routing them here is what makes the verdict compute RED through the path every other
// shortfall already takes — and, because an unbacked row always lands on `reasons`, `complete` implies EVERY
// postponed row carries a resolvable decision and a destination, which is what makes the headline safe to
// interpolate without a guard.
function postponedUnbackedReasons(postponedRows, decisions) {
  const unbacked = postponedRows.filter((p) => !p.decision || !decisions.has(p.decision) || !p.destination);
  if (!unbacked.length) return [];
  const where = unbacked.map((p) => `\`${esc(p.task.file)}\` row ${p.n}`).join(", ");
  return [`${plural(unbacked.length, "row")} postponed without a resolvable \`D<N>\` and a destination`
    + ` (${where}) — a postponed row is a carry-over only when its decision resolves in decisions.md and it`
    + ` names a destination; otherwise nobody can act on the debt and nothing records who deferred it`];
}
// OPEN ITEMS, by what the reader does about each: decide or fix (only while something blocks the run), check by
// hand, or nothing (a postponed row already has its destination). Empty on a run with nothing left open.
function openItemsSection({ reasons, work, unexercised, partial, postponedRows, pageName }) {
  const decide = reasons.map((r) => `- ${r}`);
  const check = [
    ...work.browserRows.map((r) => `- ${pageName(r.pageKey)} — ${cell(r.deliverable)}: the design pass waits for a browser check of the built page`),
    ...work.gaps.map((g) => `- ${pageName(g.v.pageKey)} — ${cell(g.v.deliverable)}: verifier gap — ${cell(g.gap)}. Check on stand: ${cell(g.check)}`),
    ...work.acceptedImports.map((p) => `- ${pageName(p.pageKey)}: ${plural(p.rows.length, "code row")} not measured — ${cell(p.rows[0].evidence)}`),
    ...(partial ? unexercised : []).map((p) => `- ${pageName(p.pageKey)}: never opened in a browser after its last save — see the browser section`),
  ];
  const nothing = [
    ...postponedRows.map((p) => `- ${pageName(p.row.pageKey || p.task.pageKey)} — ${cell(p.row.label)}: postponed per ${p.decision || "?"} → ${renderDestination(p.destination)}`),
    ...work.supersededMarkers.map((m) => `- ${esc(m.task.file)} row ${m.n}: \`Verifier gap\` line superseded — a later decision closed the row (${cell(m.row.label)})`),
  ];
  const groups = [[`### Decide or fix — blocks the run (${decide.length})`, decide],
    [`### Check manually (${check.length})`, check], [`### Nothing to do — carried over (${nothing.length})`, nothing]]
    .filter(([, items]) => items.length);
  if (!groups.length) return [];
  return ["## Open items", "", ...groups.flatMap(([title, items], i) => [...(i ? [""] : []), title, "", ...items]), ""];
}
// The ◐ headline: the confirmed count first, then each kind of open item with its count, so a reader tells a
// nearly finished run from a failed one at a glance.
function partialHeadline({ rc, work, unexercised, postponedRows }) {
  const parts = [`${rc.machineOk + rc.judgeOk}/${rc.machine + rc.judge} confirmed`];
  if (work.browserRows.length) parts.push(`${work.browserRows.length} to check in a browser`);
  if (work.gaps.length) parts.push(plural(work.gaps.length, "verifier gap"));
  if (work.acceptedImports.length) parts.push(`${plural(acceptedRowCount(work), "code row")} on an unreadable import`);
  if (work.browserTasks.open) parts.push(`${plural(work.browserTasks.open, "task")} waiting for that check`);
  if (unexercised.length) parts.push(`${plural(unexercised.length, "page")} not opened in a browser`);
  if (postponedRows.length) parts.push(`${postponedRows.length} postponed`);
  return parts.join(" · ");
}
// The verdicts that leave nothing open for the run itself: 🟠 / 🟡 / 🟢.
const COMPLETE_COLOURS = new Set(["orange", "yellow", "green"]);
// THE VERDICT LADDER, text and colour from one place, first match wins: red, partial, orange, yellow, green.
function verdictOf({ reasons, nonBlocking, rc, work, unexercised, postponedRows, postponedNote, manualNote, pageName }) {
  if (reasons.length) {
    // One real miss makes the whole verdict red — postponed items are LISTED alongside, never a way to
    // hide a shortfall.
    return { verdictColour: "red", verdict: `⛔ **NOT COMPLETE** — ${reasons.join(" · ")}${postponedNote}` };
  }
  if (nonBlocking.length) {
    // Nothing blocks the run, and what is left is a person's check: it is not complete, and it is not a failure.
    return { verdictColour: "partial", verdict: `◐ **PARTIAL** — ${partialHeadline({ rc, work, unexercised, postponedRows })}`
      + ` — nothing blocks the run; a person checks the items under Open items, and the run is not complete until they do${manualNote}` };
  }
  if (unexercised.length) {
    // Built is not exercised: the run closed every task, but some page was never opened after a save. Ranked above
    // 🟡 because an unchecked page is work for a person now, a postponed row is work for later.
    return { verdictColour: "orange", verdict: `🟠 **BUILT, NOT EXERCISED** — ${plural(unexercised.length, "page")} never`
      + ` opened in a browser after its last save: ${unexercised.map((p) => pageName(p.pageKey)).join(", ")} — check them`
      + ` on the stand (see the browser section)${postponedNote}${manualNote}` };
  }
  if (postponedRows.length) {
    // The 🟡 wording names one decision + destination if every postponed row shares one (the common
    // case — a whole page deferred as one debt), else a plain "N items postponed" summary. The carry-over
    // section carries the full list; this line is the headline.
    const count = postponedRows.length;
    const grouped = postponedGroups(postponedRows);
    const headline = grouped.length === 1
      ? `${plural(count, "item")} postponed per ${grouped[0].decision} → ${grouped[0].destination}`
      : `${plural(count, "item")} postponed across ${plural(grouped.length, "decision")} — see the carry-over section`;
    return { verdictColour: "yellow", verdict: `🟡 **COMPLETE FOR THIS PHASE** — ${headline}${manualNote}` };
  }
  return { verdictColour: "green", verdict: `🟢 **COMPLETE** — every task closed, every machine-checked plan item present${manualNote}` };
}
// The decision titles the report resolves references against, read beside the task folder `dir`. A decisions.md or
// plan.md that exists but cannot be read does not stop the report: `unread` names it, and the report says so.
// The decision titles the report resolves references against, and one warning per record that cannot be read. Each
// file is read on its own, so a readable decisions.md keeps its titles when plan.md cannot be read, and the reverse.
const LOST_WITH = { "decisions.md": "every D<N> decision it names", "plan.md": "every Adjustment it names" };
function decisionsForReport(dir) {
  const { titles, unread } = readDecisionFolder(path.join(dir || ".", ".."));
  return { decisions: titles, unread: unread.map((u) => `${u.message} — ${LOST_WITH[u.file]} reads as not found in this report.`) };
}
export function renderFinalReport({ result, verifyRes, set, dir, built = null, repair = null, dirLabel = null, gates = null, source = null }) {
  const ledgerRefused = ledgerReason(set);
  const tasks = planTasks(set?.tasks);
  const tc = taskCounts(tasks);
  const { decisions, unread: decisionsUnread } = decisionsForReport(dir);
  const boundaries = assertedBoundaryRows(tasks).map((b) => ({ ...b, refs: decisionRefs(b.row.outcomeReason, decisions) }));
  const { open: openNotBuilt, decided: decidedNotBuilt } = splitDecided(notBuiltOpenItems(tasks), boundaries);
  const unbackedBoundaries = boundaries.filter((b) => !b.refs.resolved.length);
  const gaps = planGaps(result);
  const pageName = pageNamer(built);
  const vidx = verifyIndex(verifyRes);
  const work = openWork(tasks, verifyRes?.rows, vidx);
  const rc = rowCounts(verifyRes?.rows, work.personKeys);
  // key on the ROW's own page (a collapsed whole-run task's rows now carry it), so both this set and
  // taskRows' lookup join on (page, label) and state cannot bleed across same-labeled rows on different pages.
  const keyOf = (it) => taskRowKey(it.task, it.row);
  const withLabels = (items) => { const ks = new Set(items.map(keyOf)); ks.hasLabel = new Set(items.map((it) => labelKey(it.row.label))); return ks; };
  const keys = { notBuilt: withLabels(openNotBuilt), decided: withLabels(decidedNotBuilt), unbacked: withLabels(unbackedBoundaries) };
  const perTask = new Map(tasks.map((t) => [t.id, taskRows(t, vidx, keys)]));
  const repairBuilt = repairBuiltIndex(tasks);
  // Left by hand = confirm rows that are neither not-built nor boundaries, counted over the plan-vs-built rows so
  // a row in two tasks (a repair round re-lists its source row) is counted once.
  const flaggedLabels = new Set([...openNotBuilt, ...decidedNotBuilt, ...boundaries].map(keyOf));
  const handLeft = (verifyRes?.rows || []).filter((r) => r.kind === "confirm" && !flaggedLabels.has(verifyKey(r))).length;

  const reasons = verdictReasons({ openNotBuilt, unbackedBoundaries, rc, gaps, work });
  reasons.push(...unreadableLedgerReasons(tasks), ...driftedSettledReasons(tasks));
  if (ledgerRefused) reasons.unshift(ledgerRefused);
  const { records: decisionRecords, withoutYou, afterApproval, missed: missedPlanQuestions } = decisionLogSections(dir,
    (result?.planQuestions?.questions || []).map((q) => q.answer).filter(Boolean));
  const userIds = userAnswerIds(decisionRecords);
  const drops = builderDrops(tasks, decisions, approvedOmissions(decisionRecords));
  reasons.push(...naUnbackedReasons(tasks, decisions), ...drops.reasons, ...gateReasons(result, gates));
  // Postponed rows are a DEBT with a destination — not a real miss and not a done row — so the verdict can tell
  // "the machine has nothing left to do, the person has a debt" from "someone still has work here".
  const postponedRows = collectPostponedRows(tasks);
  reasons.push(...postponedUnbackedReasons(postponedRows, decisions));
  const answerRead = dir ? readWorklogBrowserAnswer(dir) : { line: null, unread: null };
  const worklogRead = dir ? answerRead : { unread: "no task folder was given" };
  const writes = approvedWrites(decisionRecords);
  const standChanges = readStandChanges(tasks, answerRead.text,
    (slot) => decisionRefs(slot, decisions).resolved.map((d) => ({ ...d, user: userIds.has(d.ref), approves: writes.get(d.ref) })),
    { pages: Object.values(built?.pages || {}) });
  // A decision record that cannot be read blocks the verdict: rows the report cannot match to their decisions are
  // not confirmed.
  reasons.push(...standChangeReasons(standChanges), ...decisionsUnread);
  const objectWide = objectWideItems(verifyRes, tasks, decisions, decisionRecords, standChanges, (key) => built?.pages?.[key]?.schemaName || null);
  const objectWideOpen = objectWide.filter((it) => it.open).length;
  if (objectWideOpen) reasons.push(`${plural(objectWideOpen, "object-wide change")} without a recorded decision — see Object-wide changes`);
  const nonBlocking = nonBlockingReasons(work);
  const manualNote = handLeft ? `; ${plural(handLeft, "plan item")} still to confirm manually on the stand (see Task details)` : "";
  const postponedCount = postponedRows.length;
  const postponedNote = postponedCount ? `; ${plural(postponedCount, "row")} postponed — see the carry-over section` : "";
  const exercise = browserExercise(tasks, browserAnswerOf(answerRead.line) === "none");
  // An unread answer is a finding only when a built page's verdict rests on it.
  const browserAnswer = { ...answerRead,
    unread: exercise.exercised.length || exercise.unexercised.length ? answerRead.unread : null };
  const { unexercised } = exercise;
  const { verdict, verdictColour } = verdictOf({ reasons, nonBlocking, rc, work, unexercised, postponedRows, postponedNote, manualNote, pageName });
  // `complete`: nothing left but what 🟠 / 🟡 / 🟢 already say; `partial`: nothing blocks, a person's check is left.
  const partial = verdictColour === "partial";
  const complete = COMPLETE_COLOURS.has(verdictColour);
  const openItems = openItemsSection({ reasons, work, unexercised, partial, postponedRows, pageName });
  // Titled like the plan it reports on. A process page has no entity of its own, and `result.entity` there is the
  // object its first detail lists, which titled a process page's report after a card it only opens.
  const entity = result?.entity || result?.processPage?.pageName ? ` — ${esc(pageTitleOf(result))}` : "";
  const machineOpen = openMachineSection(verifyRes?.rows, pageName);
  const carryOver = carryOverSection(postponedRows, pageName);
  const browser = browserSection(exercise, pageName, browserAnswer);
  const standData = standDataSection(result, tasks, worklogRead, pageName);
  let sec = 3;
  const declined = declinedRows(tasks, decisions);
  const md = [
    `# Migration result${entity}`, "",
    `**Verdict:** ${verdict}`, "",
    ...openItems,
    ...decisionsUnread.flatMap((u) => [`> ⚠ ${esc(u)}`, ""]),
    `> Plan \`${esc(String(set?.planVersion || result?.planVersion || "—"))}\` · task folder \`${esc(String(dirLabel || dir || ""))}\`. Written by`
      + ` \`migrate.mjs --verify ${source || "--from <migration-folder>"} --tasks <dir>\` from the task files AND the built pages — present it`
      + ` verbatim; it supersedes \`build-tasks/index.md\`.`,
    "", "## Summary", "",
    ...summaryTable({ tc, openNotBuilt, decidedNotBuilt, boundaries, declined, rc, repair, handLeft, checkedElsewhere: drops.checkedElsewhere }),
    "", ...decisionsSection(openNotBuilt, pageName, repairBuilt),
    "", ...boundariesSection(boundaries, decidedNotBuilt, pageName, declined),
    ...objectWideSection(objectWide, pageName),
    ...unreadableImportsSection(tasks, built),
    ...(carryOver.length ? ["", ...carryOver] : []),
    ...(withoutYou.length ? ["", ...withoutYou] : []),
    ...(afterApproval.length ? ["", ...afterApproval] : []),
    ...(browser.length ? ["", ...browser] : []),
    ...(standData.length ? ["", ...standData] : []),
    ...standChangesSection(standChanges, { unread: worklogRead.unread }),
    ...processRepointSection(result?.processPage, verifyRes?.rows, pageName),
    ...classicStepsSection(result?.classicProcessSteps),
    ...baseTabsSection(result, built, pageName),
    ...designerBindingsSection(built, pageName),
    ...(machineOpen.length ? ["", ...machineOpen] : []),
    "", ...tasksSection(tasks, perTask, pageName, machineOpen.length ? ++sec : sec),
    "", ...detailsSection(tasks, perTask, pageName, sec + 1),
  ].join("\n");
  return { markdown: md, complete, partial, reasons, nonBlocking, postponed: postponedRows, verdictColour,
    unexercisedPages: unexercised.map((p) => pageName(p.pageKey)), browserAnswerUnread: browserAnswer.unread,
    counts: { tasks: tc, rows: rc, openNotBuilt: openNotBuilt.length, decidedNotBuilt: decidedNotBuilt.length, boundaries: boundaries.length, unbackedBoundaries: unbackedBoundaries.length, handLeft, postponed: postponedCount,
      unexercised: unexercised.length, capBreaches: exercise.capBreaches.length, missedPlanQuestions,
      waitingTasks: work.browserTasks.open } };
}
