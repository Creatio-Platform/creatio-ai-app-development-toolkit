// Edits to an artifact's text: applying a list of edits, the unified diff of the result, and the checks a candidate body must
// pass before anyone is asked to approve it. An edit replaces `text.slice(start, end)` with `text`; offsets are into the
// artifact as it was read.
import { parseJsExpression } from "../../classic-to-freedom-migration/engine/ast.mjs";
import { CODE_SECTIONS, splitBody } from "./sections.mjs";

// Edits that are in bounds and do not overlap, sorted by position; throws a message naming the first that is not.
export function checkedEdits(text, edits) {
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  let last = 0;
  for (const e of sorted) {
    if (!Number.isInteger(e.start) || !Number.isInteger(e.end) || e.start < 0 || e.end < e.start || e.end > text.length) {
      throw new Error(`edit [${e.start}, ${e.end}] is outside the artifact`);
    }
    if (e.start < last) throw new Error(`edit [${e.start}, ${e.end}] overlaps the one before it`);
    last = e.end;
  }
  return sorted;
}

export function applyEdits(text, edits) {
  let out = "";
  let at = 0;
  for (const e of checkedEdits(text, edits)) {
    out += text.slice(at, e.start) + e.text;
    at = e.end;
  }
  return out + text.slice(at);
}

// A unified diff of `before` to `after` with `context` lines around each change. Only the lines between the common head and
// tail are compared, so a local edit of a large body stays cheap.
export function unifiedDiff(before, after, name = "body.js", context = 3) {
  if (before === after) return "";
  const a = before.split("\n");
  const b = after.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  const ops = lcsOps(midA, midB);
  const lines = [...a.slice(Math.max(0, head - context), head).map((l) => [" ", l]), ...ops, ...a.slice(a.length - tail, a.length - tail + context).map((l) => [" ", l])];
  const startA = Math.max(0, head - context) + 1;
  const countA = lines.filter(([k]) => k !== "+").length;
  const countB = lines.filter(([k]) => k !== "-").length;
  const startB = startA;
  return [`--- a/${name}`, `+++ b/${name}`, `@@ -${startA},${countA} +${startB},${countB} @@`, ...lines.map(([k, l]) => `${k}${l}`)].join("\n") + "\n";
}

// The edit script of two short line lists by longest common subsequence.
function lcsOps(a, b) {
  const n = a.length;
  const m = b.length;
  if (n * m > 4_000_000) return [...a.map((l) => ["-", l]), ...b.map((l) => ["+", l])];
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push([" ", a[i]]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push(["-", a[i]]); i++; }
    else { ops.push(["+", b[j]]); j++; }
  }
  while (i < n) ops.push(["-", a[i++]]);
  while (j < m) ops.push(["+", b[j++]]);
  return ops;
}

// Problems a candidate page body has that the original does not: an unpaired marker, a section the original has and the
// candidate lacks, and a code section that does not parse. An empty list means the candidate keeps the original's structure.
export function structuralProblems(before, after) {
  const a = splitBody(before);
  const b = splitBody(after);
  const problems = [];
  for (const p of b.problems) if (!a.problems.some((q) => q.marker === p.marker)) problems.push(`marker ${p.marker} ${p.reason}`);
  for (const name of Object.keys(a.sections)) if (!b.sections[name]) problems.push(`section ${name} is gone`);
  for (const name of CODE_SECTIONS) {
    if (b.sections[name] && parseJsExpression(b.sections[name].text) === null) problems.push(`section ${name} does not parse`);
  }
  return problems;
}
