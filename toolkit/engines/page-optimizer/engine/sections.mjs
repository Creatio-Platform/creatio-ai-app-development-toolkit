// The editable body of a Freedom page split into its marked sections, with each section's offsets into the whole body.
// A body is `define(..., /**SCHEMA_DEPS*/[...]/**SCHEMA_DEPS*/, function/**SCHEMA_ARGS*/(...)/**SCHEMA_ARGS*/ { return {
// viewConfigDiff: /**SCHEMA_VIEW_CONFIG_DIFF*/[...]/**SCHEMA_VIEW_CONFIG_DIFF*/, ... } })`: every marker appears twice and the
// text between the two is the section. Every offset this module returns is an index into the body it was given.

export const SECTION_BY_MARKER = Object.freeze({
  SCHEMA_DEPS: "deps",
  SCHEMA_ARGS: "args",
  SCHEMA_VIEW_CONFIG_DIFF: "viewConfigDiff",
  SCHEMA_VIEW_MODEL_CONFIG_DIFF: "viewModelConfigDiff",
  SCHEMA_MODEL_CONFIG_DIFF: "modelConfigDiff",
  SCHEMA_HANDLERS: "handlers",
  SCHEMA_CONVERTERS: "converters",
  SCHEMA_VALIDATORS: "validators",
});
export const CODE_SECTIONS = Object.freeze(["handlers", "validators", "converters"]);

// A marker only a page body has: a client module may carry those of its dependencies and arguments.
const PAGE_MARKER = /\/\*\*SCHEMA_(?:VIEW_CONFIG|VIEW_MODEL_CONFIG|MODEL_CONFIG|HANDLERS|CONVERTERS|VALIDATORS)(?:_DIFF)?\*\//;
// Is `text` the body of a page? One marker is enough: a page whose markers do not pair up is still a page.
export const isPageBody = (text) => PAGE_MARKER.test(String(text ?? ""));

const MARKER = /\/\*\*(SCHEMA_[A-Z_]+)\*\//g;

// Offsets of the first character of each line of `text`. The last answer is kept: every finding of a page asks for the same body.
let lastLines = { text: null, starts: null };
export function lineStartsOf(text) {
  if (lastLines.text === text) return lastLines.starts;
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.codePointAt(i) === 10) starts.push(i + 1);
  lastLines = { text, starts };
  return starts;
}

// The 1-based line that holds `offset` of `text`.
export function lineOfOffset(text, offset) {
  const starts = lineStartsOf(text);
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}

// `{ sections: { name: { start, end, text } }, problems }`. A marker that does not appear exactly twice is a problem and
// its section is left out.
export function splitBody(body) {
  const text = String(body ?? "");
  const seen = new Map();
  for (const m of text.matchAll(MARKER)) {
    if (!seen.has(m[1])) seen.set(m[1], []);
    seen.get(m[1]).push({ open: m.index, close: m.index + m[0].length });
  }
  const sections = {};
  const problems = [];
  for (const [marker, at] of seen) {
    if (at.length !== 2) { problems.push({ marker, reason: `appears ${at.length} time(s), expected 2` }); continue; }
    const start = at[0].close;
    const end = at[1].open;
    sections[SECTION_BY_MARKER[marker] || marker] = { start, end, text: text.slice(start, end), marker };
  }
  return { sections, problems };
}

// The bundle entry the shared lint reads: each section's source under the name the lint knows it by.
export function entryOf(split, { resources = null, schemaName = null } = {}) {
  const s = split.sections;
  const entry = { schemaName };
  const text = (name) => (s[name] ? s[name].text : undefined);
  const set = (key, value) => { if (value !== undefined) entry[key] = value; };
  set("deps", text("deps"));
  set("args", text("args"));
  set("viewConfig", text("viewConfigDiff"));
  set("viewModelConfig", text("viewModelConfigDiff"));
  set("modelConfig", text("modelConfigDiff"));
  for (const name of CODE_SECTIONS) set(name, text(name));
  if (resources) entry.resources = resources;
  return entry;
}

// The absolute offset of the first character of `line` (1-based) of a section's text.
export function sectionLineOffset(section, line) {
  const starts = lineStartsOf(section.text);
  return section.start + (starts[Math.max(0, Math.min(line, starts.length) - 1)] ?? 0);
}

// The span of line `line` (1-based) of `text`, without its leading white space and its line break.
export function lineSpanOf(text, line, base = 0) {
  const starts = lineStartsOf(text);
  if (!Number.isInteger(line) || line < 1 || line > starts.length) return null;
  const from = starts[line - 1];
  let end = line < starts.length ? starts[line] - 1 : text.length;
  if (end > from && text.codePointAt(end - 1) === 13) end -= 1;
  let start = from;
  while (start < end && /[ \t]/.test(text[start])) start += 1;
  return start < end ? [base + start, base + end] : null;
}

// The text of a span.
export const textOfSpan = (text, span) => text.slice(span[0], span[1]);
