// DASHBOARDS AN EARLIER MIGRATION ALREADY DECIDED. One application is often migrated in several runs — a record page
// first, its section later — and each run keeps its own migration folder beside the others. A section's dashboards can
// come up in both: the record-page run rebuilds them on the card, the section run plans them for the list page. The
// second run must not overrule the first without the user seeing both, so the plan reads the folders beside its own
// and raises one `earlier-run:<folder>` question per folder that already decided one of this run's dashboards.
//
// A folder decided a dashboard when:
//   - a page its `built.json` records carries a resource string that IS the dashboard's caption (a tab or a widget
//     built for it), or
//   - an entry of its `decisions.md` that speaks about dashboards names the dashboard's id or its caption.
// Nothing here is a guess the user has to undo: a match only asks the question, and the answer is the user's.
import fs from "node:fs";
import path from "node:path";
import { readDecisions, readDecisionTexts } from "./report.mjs";
import { EARLIER_RUN_PREFIX } from "./plan-questions.mjs";

const SPEAKS_OF_DASHBOARDS = /dashboard|дашборд|панел[ьіи]|pulpit/i;
const RESOURCE_VALUE_CAP = 200;

// The migration folders beside `migrationDir` that hold a `decisions.md` or a `built.json`, in name order, each with
// what it decided: `{ name, decisions: [{ id, title, text }], captions: [{ page, value }] }`. Empty when the folder has
// no readable parent. A file that cannot be read or parsed contributes nothing: the question is then not raised for
// it, the same as for a folder that never decided the dashboard.
export function readEarlierRuns(migrationDir) {
  if (!migrationDir) return [];
  const own = path.resolve(migrationDir);
  const parent = path.dirname(own);
  let names;
  try { names = fs.readdirSync(parent, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort(); }
  catch { return []; }
  const runs = [];
  for (const name of names) {
    const dir = path.join(parent, name);
    if (dir === own) continue;
    const hasDecisions = fs.existsSync(path.join(dir, "decisions.md"));
    const hasBuilt = fs.existsSync(path.join(dir, "built.json"));
    if (!hasDecisions && !hasBuilt) continue;
    runs.push({ name, decisions: hasDecisions ? decisionEntries(dir) : [], captions: hasBuilt ? builtCaptions(dir) : [] });
  }
  return runs;
}

function decisionEntries(dir) {
  const titles = readDecisions(dir);
  const texts = readDecisionTexts(dir);
  return [...titles.keys()].filter((id) => /^D\d+$/.test(id))
    .map((id) => ({ id, title: titles.get(id) || "", text: texts.get(id) || "" }));
}

// Every resource string value of every page `built.json` records: `{ page, value }`, the page named by its schema.
function builtCaptions(dir) {
  let built;
  try { built = JSON.parse(fs.readFileSync(path.join(dir, "built.json"), "utf8").replace(/^\uFEFF/, "")); }
  catch { return []; }
  const pages = built?.pages && typeof built.pages === "object" ? built.pages : {};
  const out = [];
  for (const [key, entry] of Object.entries(pages)) {
    if (!entry || typeof entry !== "object" || !entry.resources || typeof entry.resources !== "object") continue;
    const page = typeof entry.schemaName === "string" && entry.schemaName ? entry.schemaName : key;
    for (const value of Object.values(entry.resources)) {
      for (const text of resourceTexts(value)) out.push({ page, value: text });
    }
  }
  return out;
}
// A resource is a string, or one string per culture.
function resourceTexts(value) {
  if (typeof value === "string") return value.length <= RESOURCE_VALUE_CAP ? [value] : [];
  if (!value || typeof value !== "object") return [];
  return Object.values(value).filter((v) => typeof v === "string" && v.length <= RESOURCE_VALUE_CAP);
}

const normal = (s) => String(s).trim().toLowerCase();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// The caption as a whole phrase: not inside a longer word. Case is kept, so the dashboard "Limits" is not found in a
// sentence about "limits".
const namesCaption = (text, caption) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRe(caption)}(?=$|[^\\p{L}\\p{N}])`, "u").test(text);

const captionOf = (d) => (typeof d.caption === "string" ? d.caption.trim() : "");
// The text with every longer caption that holds this one blanked out, so "Partner apps" is not found inside the
// dashboard "Partner apps - ARR".
function withoutLonger(text, caption, captions) {
  return captions.filter((c) => c.length > caption.length && c.includes(caption))
    .reduce((t, c) => t.replaceAll(c, " "), text);
}

// Where one earlier run decided one dashboard: the decision ids and the pages it built, or null. `captions` are the
// captions of every dashboard this run plans.
function evidenceFor(run, d, captions) {
  const caption = captionOf(d);
  const id = normal(d.id || "");
  const decisions = run.decisions.filter((e) => {
    const text = withoutLonger(`${e.title}\n${e.text}`, caption, captions);
    if (!SPEAKS_OF_DASHBOARDS.test(text)) return false;
    return (id && text.toLowerCase().includes(id)) || (caption && namesCaption(text, caption));
  }).map((e) => e.id);
  const pages = caption ? [...new Set(run.captions.filter((c) => normal(c.value) === normal(caption)).map((c) => c.page))] : [];
  return decisions.length || pages.length ? { decisions, pages } : null;
}

// What this run's plan does with one dashboard, in the user's terms.
function plannedFate(d) {
  if (d.skip) return typeof d.skip === "string" && d.skip.trim() ? `stays in Classic (${d.skip.trim()})` : "stays in Classic";
  return "moves to the section's Freedom list page";
}

// One question per earlier run that decided any of `items` (`signals.dashboards.items`), listing each dashboard with
// where that run decided it and what this plan does with it.
export function earlierRunQuestions(items, runs, pageKeys = []) {
  const dashboards = (Array.isArray(items) ? items : []).filter((d) => d && typeof d === "object" && (d.id || d.caption));
  const captions = dashboards.map(captionOf).filter(Boolean);
  const out = [];
  for (const run of Array.isArray(runs) ? runs : []) {
    const hits = dashboards.map((d) => ({ d, ev: evidenceFor(run, d, captions) })).filter((h) => h.ev);
    if (!hits.length) continue;
    const lines = hits.map(({ d, ev }) => {
      const where = [...ev.decisions, ...ev.pages.map((p) => `built on ${p}`)].join(", ");
      return `"${d.caption || d.id}" (${where}; this plan: ${plannedFate(d)})`;
    });
    out.push({ id: `${EARLIER_RUN_PREFIX}${run.name}`, kind: "earlier-run", pages: pageKeys,
      question: `The migration in "${run.name}" already decided ${hits.length} of these dashboards: ${lines.join("; ")}. Keep what that migration decided and built, or replace it with this plan — and if you replace it, what happens to what it built?` });
  }
  return out;
}
