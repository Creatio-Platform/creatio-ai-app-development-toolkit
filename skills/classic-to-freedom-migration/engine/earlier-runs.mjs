// DASHBOARDS AN EARLIER MIGRATION ALREADY DECIDED. One application is often migrated in several runs — a record page
// first, its section later — and each run keeps its own migration folder beside the others. A section's dashboards can
// come up in both: the record-page run rebuilds them on the card, the section run plans them for the list page. The
// second run must not overrule the first without the user seeing both, so the plan reads the folders beside its own
// and raises one `earlier-run:<folder>@<evidence key>` question per folder that already decided one of this run's
// dashboards.
//
// A folder decided a dashboard when:
//   - a page its `built.json` records carries a resource string that IS the dashboard's caption (a tab or a widget
//     built for it), or
//   - an entry of its `decisions.md` that speaks about dashboards names the dashboard's id or its caption.
// Nothing here is a guess the user has to undo: a match only asks the question, and the answer is the user's.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { readDecisionLog } from "./directives.mjs";
import { builtStringsOf, reEsc } from "./designspec.mjs";
import { EARLIER_RUN_PREFIX, dashboardLabel } from "./plan-questions.mjs";

const SPEAKS_OF_DASHBOARDS = /dashboard|дашборд|панел[ьіи]|pulpit/i;
const RESOURCE_VALUE_CAP = 200;
// The `decisions.md` lines an entry is matched on besides its title and decision: its question and the user's words.
const ENTRY_FIELDS = ["asked", "quote"];

// The migration folders beside `migrationDir`, in name order, each with what it decided:
// `{ name, decisions: [{ id, title, decision, text }], captions: Map<lower-cased caption, Set<page>> }`. A folder with neither a
// `decisions.md` nor a `built.json` is left out: it decided nothing this run can see. A file that exists but cannot be
// read or parsed is thrown with its path: a locked or corrupt record must not pass for a folder that decided nothing.
// `absent` when `file` does not exist; any other failure is thrown, naming the file.
function absentOrThrow(e, file, absent) {
  if (e?.code === "ENOENT") return absent;
  throw new Error(`cannot read ${file}: ${e?.message || e}`, { cause: e });
}
export function readEarlierRuns(migrationDir) {
  if (!migrationDir) return [];
  const own = path.resolve(migrationDir);
  const parent = path.dirname(own);
  let names;
  try { names = fs.readdirSync(parent, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort(); }
  catch (e) { return absentOrThrow(e, parent, []); }
  return names.filter((name) => path.join(parent, name) !== own)
    .map((name) => ({ name, decisions: decisionEntries(path.join(parent, name)), captions: builtCaptions(path.join(parent, name)) }))
    .filter((run) => run.decisions.length || run.captions.size);
}

function decisionEntries(dir) {
  let log;
  try { log = readDecisionLog(dir); } catch (e) { return absentOrThrow(e, path.join(dir, "decisions.md"), []); }
  return log.records.map((r) => ({ id: r.id, title: r.title, decision: r.decision || "", text: [r.title, r.decision || "", ...ENTRY_FIELDS.map((f) => r.fields[f] || "")].join("\n") }));
}

// Every resource string of every page `built.json` records, in every culture, keyed by its lower-cased text, with
// the pages (named by their schema) that carry it.
function builtCaptions(dir) {
  const out = new Map();
  let built;
  const file = path.join(dir, "built.json");
  try { built = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")); }
  catch (e) { return absentOrThrow(e, file, out); }
  const pages = built?.pages && typeof built.pages === "object" ? built.pages : {};
  for (const [key, entry] of Object.entries(pages)) {
    const page = typeof entry?.schemaName === "string" && entry.schemaName ? entry.schemaName : key;
    for (const text of pageTexts(entry)) {
      const k = text.trim().toLowerCase();
      if (!out.has(k)) out.set(k, new Set());
      out.get(k).add(page);
    }
  }
  return out;
}
const DASHBOARD_KEY = /dashboard|tab/i;
// The resource strings of one built page, in every culture, short enough to be a caption. A one-word string ("Limits",
// "Overview") is any field's or tab's label too, so it counts only under a key that names a dashboard or a tab.
const pageTexts = (entry) => Object.entries(builtStringsOf(entry) || {})
  .flatMap(([key, cultures]) => Object.values(cultures).map((text) => ({ key, text })))
  .filter(({ key, text }) => typeof text === "string" && text.length <= RESOURCE_VALUE_CAP && (/\s/.test(text.trim()) || DASHBOARD_KEY.test(key)))
  .map(({ text }) => text);

// How one dashboard is looked for, built once per plan: its id, its caption as a whole phrase with its case (so the
// dashboard "Limits" is not found in a sentence about "limits"), and the longer captions of the plan that hold it (so
// "Partner apps" is not found inside the dashboard "Partner apps - ARR").
function matcherOf(d, captions) {
  const caption = typeof d.caption === "string" ? d.caption.trim() : "";
  return {
    id: String(d.id || "").trim().toLowerCase(),
    caption,
    phrase: caption ? new RegExp(String.raw`(?:^|[^\p{L}\p{N}])${reEsc(caption)}(?=$|[^\p{L}\p{N}])`, "u") : null,
    longer: captions.filter((c) => c.length > caption.length && c.includes(caption)),
  };
}

function namedIn(text, m) {
  if (!SPEAKS_OF_DASHBOARDS.test(text)) return false;
  if (m.id && text.toLowerCase().includes(m.id)) return true;
  return !!m.phrase && m.phrase.test(m.longer.reduce((t, c) => t.replaceAll(c, " "), text));
}

// Where one earlier run decided one dashboard: the decision ids, the decision entries themselves and the pages it
// built, or null.
function evidenceFor(run, m) {
  const entries = run.decisions.filter((e) => namedIn(e.text, m));
  const pages = m.caption ? [...(run.captions.get(m.caption.toLowerCase()) || [])] : [];
  return entries.length || pages.length ? { decisions: entries.map((e) => e.id), entries, pages } : null;
}
// One earlier decision as a question quotes it: its id, the run that took it and its words exactly as that run's
// `decisions.md` records them (the heading title and the `Decision:` line), so it is never answered on a paraphrase.
export function quotedDecision(runName, e) {
  const words = [e.title, e.decision].map((x) => String(x || "").trim()).filter(Boolean);
  const quoted = words.length ? words.map((x) => '"' + x + '"').join(" — ") : "(recorded with no title and no Decision: line)";
  return `${e.id} of "${runName}": ${quoted}`;
}

// What this run's plan does with one dashboard, in the user's terms.
function plannedFate(d) {
  if (d.skip) return typeof d.skip === "string" && d.skip.trim() ? `stays in Classic (${d.skip.trim()})` : "stays in Classic";
  const saved = typeof d.saveInPackage === "boolean" ? d.saveInPackage : !!d.sourcePackage;
  return `migrated to the section's Freedom list page, ${saved ? "saved into the target package" : "as a stand-only dashboard"}`;
}

// The `earlier-run:` questions the manifest answers when no migration folder was read beside which to look for the
// earlier runs (a mode run without `--out`, `--tasks` or a `--built` file in the folder): each answer is taken as the
// one the plan recorded, so a question answered at plan time stays answered.
export function unreadEarlierRunQuestions(entries, pageKeys = []) {
  return (Array.isArray(entries) ? entries : [])
    .filter((e) => typeof e?.id === "string" && e.id.trim().startsWith(EARLIER_RUN_PREFIX))
    .map((e) => ({ id: e.id.trim(), kind: "earlier-run", pages: pageKeys,
      question: `Asked at plan time about the dashboards the migration in "${earlierRunFolder(e.id.trim())}" decided (that folder is not read in this mode).` }));
}

// What one earlier run decided, as a short key: the dashboards it decided, with the decisions and pages that show it.
// The question's id carries it (`earlier-run:<folder>@<key>`), so an answer holds only for the evidence it was given
// on: a folder that later decides another dashboard, or records another decision or build, asks the question again,
// and the plan version moves with it.
const inOrder = (list) => [...list].sort((a, b) => a.localeCompare(b));
function evidenceKey(hits) {
  const parts = inOrder(hits.map(({ d, ev }) => [String(d.id || dashboardLabel(d)).trim().toLowerCase(), inOrder(ev.decisions).join(","), inOrder(ev.pages).join(",")].join(":")));
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 8);
}
// The folder an `earlier-run:` id names, without its evidence key.
export const earlierRunFolder = (id) => id.slice(EARLIER_RUN_PREFIX.length).split("@")[0];

// One question per earlier run that decided any of `dashboards` (`signals.dashboards.items`), listing each dashboard
// with where that run decided it and what this plan does with it.
export function earlierRunQuestions(dashboards, runs, pageKeys = []) {
  const items = (Array.isArray(dashboards) ? dashboards : []).filter((d) => dashboardLabel(d));
  const captions = items.map((d) => (typeof d.caption === "string" ? d.caption.trim() : "")).filter(Boolean);
  const matchers = items.map((d) => ({ d, m: matcherOf(d, captions) }));
  const out = [];
  for (const run of Array.isArray(runs) ? runs : []) {
    const hits = matchers.map(({ d, m }) => ({ d, ev: evidenceFor(run, m) })).filter((h) => h.ev);
    if (!hits.length) continue;
    const lines = hits.map(({ d, ev }) => {
      const where = [...ev.decisions, ...ev.pages.map((p) => `built on ${p}`)].join(", ");
      return `"${dashboardLabel(d)}" (${where}; this plan: ${plannedFate(d)})`;
    });
    const cited = [...new Map(hits.flatMap(({ ev }) => ev.entries).map((e) => [e.id, e])).values()];
    const quotes = cited.length ? ` The decisions, as "${run.name}" recorded them: ${cited.map((e) => quotedDecision(run.name, e)).join("; ")}.` : "";
    out.push({ id: `${EARLIER_RUN_PREFIX}${run.name}@${evidenceKey(hits)}`, kind: "earlier-run", pages: pageKeys,
      question: `The migration in "${run.name}" already decided ${hits.length} of these dashboards: ${lines.join("; ")}.${quotes} Keep what that migration decided and built, or replace it with this plan — and if you replace it, what happens to what it built?` });
  }
  return out;
}
