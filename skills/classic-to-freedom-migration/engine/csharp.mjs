// SERVER CODE of the run: the C# source-code schemas its build tasks created (`Schema created:` in a task's notes),
// read back as `reads/schemas/<Schema>.cs`. A page's code is linted by clio's page lint; these rules hold the server
// code to the project's conventions and to every runtime Creatio ships on:
//
// - `csharp-schema-prefix`, `csharp-netframework-api`, `csharp-in-process-counter`: clio's C# schema lint
//   (`clio lint-page --schema`, the rules `create-schema` and `update-schema` run on save). clio reports each finding
//   as a warning; here a finding blocks unless clio marks it `advisory` (a guard clio cannot tie to a counter).
// - `csharp-guid-literal`: no record id typed into the code when a constants class or module already holds it.
// - `csharp-duplicate-listener`: an entity event listener the run created on an object that another schema read
//   back for the run already listens on. Two listeners on one object both run on every save, so it is a decision.
//
// The last two compare a schema with the run's other schemas and constants, so they stay here. They read a token
// pass, not a parse (the engine takes no dependency: docs/engine-zero-dependency-decision.md): comments are dropped
// and string literals are kept apart from the code.
import { GUID_RE } from "./conventions.mjs";
import { CLIO_SCHEMA_RULES, UNKNOWN_CLIO_RULE, clioSchemaGapOf, lintSchemasWithClio } from "../../_page-quality/engine/clio-lint.mjs";

export const CSHARP_RULES = Object.freeze({
  ...CLIO_SCHEMA_RULES,
  guidLiteral: "csharp-guid-literal",
  duplicateListener: "csharp-duplicate-listener",
  unknownClioRule: UNKNOWN_CLIO_RULE,
});
const CLIO_IDS = new Set(Object.values(CLIO_SCHEMA_RULES));
// Whether clio, not this file, reports the rule (a rule id clio reports that this file does not know included).
export const isClioSchemaRule = (rule) => CLIO_IDS.has(rule) || rule === UNKNOWN_CLIO_RULE;

// What each `Server code` row says it checks, in the order the rows are shown.
export const CSHARP_ROW_RULES = Object.freeze([
  { rule: CSHARP_RULES.schemaPrefix, label: "the schema and every type it declares carry the project prefix" },
  { rule: CSHARP_RULES.netFrameworkApi, label: "no `System.Web` or other .NET Framework-only API (the schema compiles on .NET 8 too)" },
  { rule: CSHARP_RULES.guidLiteral, label: "no hard-coded record id a constants class or module holds (other ids are noted, not blocking)" },
  { rule: CSHARP_RULES.duplicateListener, label: "no entity event listener on an object another schema already listens on, unless a decision keeps both" },
  { rule: CSHARP_RULES.inProcessCounter, label: "no number or counter kept unique by an in-process `lock`, `Monitor` or static field (one per server on a web farm)" },
  { rule: CSHARP_RULES.unknownClioRule, label: "a rule clio's C# lint reports that this table does not know (noted, never blocking)" },
]);

// What a clio finding does to the run: it blocks unless clio marks it `advisory`. A rule id this file does not know is
// noted under its own row, naming the rule, never dropped.
function clioPolicy(f) {
  if (!CLIO_IDS.has(f.rule)) return { ...f, clioRule: f.rule, rule: UNKNOWN_CLIO_RULE, text: "`" + f.rule + "`: " + f.text, advisory: true };
  return { ...f, advisory: f.advisory === true };
}

// ---- tokens ----

// The source split into `code` (string and char literals blanked to `""`, comments to spaces, line breaks kept so a
// line number still holds), the string literals with their line and the index of their `""` in `code` (`at`), and
// `lineAt(index)` for a position in `code`.
// Handles `//`, `/* */`, `"…"` with escapes, verbatim `@"…"` (`""` is a quote), interpolated `$"…"`/`$@"…"` (read as
// one string; a nested string in a hole ends it early, which costs a GUID check at most), raw `"""…"""` and char
// literals.
export function csharpTokens(src) {
  const s = String(src ?? "");
  let code = "";
  const strings = [];
  let line = 1;
  let i = 0;
  const take = (text) => { code += text.replace(/[^\n]/g, " "); line += (text.match(/\n/g) || []).length; };
  while (i < s.length) {
    const skipped = blankedEnd(s, i);
    const lit = skipped === -1 ? stringLiteralAt(s, i) : null;
    if (skipped !== -1) {
      take(s.slice(i, skipped));
      i = skipped;
    } else if (lit) {
      strings.push({ value: lit.value, line, at: code.length });
      code += '""';
      take(s.slice(i, lit.end).slice(2));
      i = lit.end;
    } else {
      if (s[i] === "\n") line += 1;
      code += s[i];
      i += 1;
    }
  }
  return { code, strings, lineAt: lineIndex(code) };
}

// The end of a comment or a char literal starting at `i`, or -1: the code no rule reads.
function blankedEnd(s, i) {
  if (s.startsWith("//", i)) return endOr(s, s.indexOf("\n", i), 0);
  if (s.startsWith("/*", i)) return endOr(s, s.indexOf("*/", i + 2), 2);
  if (s[i] === "'") return charLiteralEnd(s, i);
  return -1;
}
// `found + extra`, or the end of the source when nothing was found.
const endOr = (s, found, extra) => (found === -1 ? s.length : found + extra);

// `index -> line` by a binary search over the line starts, built once per source.
function lineIndex(code) {
  const starts = [0];
  for (let i = code.indexOf("\n"); i !== -1; i = code.indexOf("\n", i + 1)) starts.push(i + 1);
  return (index) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= index) lo = mid; else hi = mid - 1; }
    return lo + 1;
  };
}

function charLiteralEnd(s, i) {
  let j = i + 1;
  while (j < s.length && s[j] !== "'" && s[j] !== "\n") j += s[j] === "\\" ? 2 : 1;
  return Math.min(s.length, j + 1);
}

// A string literal starting at `i` (at its `$`/`@` prefix or its quote), or null. `end` is the index past its
// closing quote.
function stringLiteralAt(s, i) {
  const { quote, verbatim } = literalPrefix(s, i);
  if (s[quote] !== '"') return null;
  // `@"…"` right after a word character is not a literal's start (`a@"b"` does not occur in C#; be safe).
  if (quote > i && s[i] === "@" && /\w/.test(s[i - 1] || "")) return null;
  // A raw string takes no `@`: `@""""` is a verbatim string holding one quote.
  if (!verbatim && s.startsWith('"""', quote)) {
    const end = s.indexOf('"""', quote + 3);
    return { value: s.slice(quote + 3, end === -1 ? s.length : end), end: endOr(s, end, 3) };
  }
  return verbatim ? verbatimBody(s, quote + 1) : regularBody(s, quote + 1);
}

// Up to two prefix characters (`$`, `@`, in either order) before the quote; `verbatim` when one is `@`.
function literalPrefix(s, i) {
  let quote = i;
  let verbatim = false;
  while (quote - i < 2 && (s[quote] === "$" || s[quote] === "@")) {
    if (s[quote] === "@") verbatim = true;
    quote += 1;
  }
  return { quote, verbatim };
}

// A verbatim body: `""` is one quote, a backslash is text, a line break is part of the string.
function verbatimBody(s, start) {
  let value = "";
  let k = start;
  while (k < s.length) {
    if (s[k] === '"' && s[k + 1] !== '"') return { value, end: k + 1 };
    value += s[k];
    k += s[k] === '"' ? 2 : 1;
  }
  return { value, end: s.length };
}

// A regular body: a backslash escapes the next character, and the line ends an unterminated string.
function regularBody(s, start) {
  let value = "";
  let k = start;
  while (k < s.length && s[k] !== '"' && s[k] !== "\n") {
    const step = s[k] === "\\" ? 2 : 1;
    value += s.slice(k, k + step);
    k += step;
  }
  return { value, end: s[k] === '"' ? k + 1 : k };
}

// ---- facts ----

// The objects an `[EntityEventListener(… SchemaName = "X" …)]` attribute subscribes the schema to, also when the
// attribute spans lines or names other arguments: the string is the one whose `""` the match ends on.
const LISTENER_ATTR = /\[\s*(?:Terrasoft\.Core\.Entities\.Events\.)?EntityEventListener(?:Attribute)?\s*\([^)\]]*?\bSchemaName\s*=\s*""/g;
function listenedObjects(tokens) {
  const byAt = new Map(tokens.strings.map((s) => [s.at, s]));
  const out = [];
  for (const m of tokens.code.matchAll(LISTENER_ATTR)) {
    const s = byAt.get(m.index + m[0].length - 2);
    if (s) out.push({ object: s.value, line: tokens.lineAt(m.index) });
  }
  return out;
}

// A C# constants class: a schema whose name ends in `Const`, `Consts` or `Constants`. Its record ids are the ones a
// typed copy elsewhere should read instead.
const isConstantsSchema = (name) => /Consts?$|Constants$/.test(String(name));
const guidsIn = (tokens) => tokens.strings.map((s) => s.value.trim()).filter((v) => GUID_RE.test(v));

// ---- one schema ----

const finding = (rule, schema, line, text, extra = {}) => ({ rule, schema, section: `schema ${schema}`, line, text, ...extra });

// The findings of this file's rules on one schema, and the objects it listens on. `constantsGuids` are the record ids
// a constants class or module holds. `tokens` may be passed when the caller already split the source.
export function lintServerSchema(name, src, { constantsGuids = new Set() } = {}, tokens = csharpTokens(src)) {
  return { findings: guidFindings(name, tokens, constantsGuids), listens: listenedObjects(tokens) };
}

function guidFindings(name, tokens, constantsGuids) {
  if (isConstantsSchema(name)) return [];
  return tokens.strings.map((s) => ({ ...s, value: s.value.trim() })).filter((s) => GUID_RE.test(s.value))
    .map((s) => finding(CSHARP_RULES.guidLiteral, name, s.line, `\`${s.value}\``, { advisory: !constantsGuids.has(s.value.toLowerCase()) }));
}

// ---- the run ----

// Every created schema's findings, keyed by schema name. `schemas` is `{ name: source }` (the read-back's
// `reads/schemas/<Schema>.cs`, created and compared schemas alike); `created` names the run's own. A created schema
// with no source is listed in `unread`. A listener the run created on an object another filed schema listens on is
// a `csharp-duplicate-listener` finding; one with no other listener read back is noted, because only what was read
// can be compared. clio lints the created schemas that were filed, with the project prefix `opts.prefix`; when it
// gives no findings, `clioGap` says why and the rows of its rules hold.
export function lintServerSchemas(schemas, created, opts = {}) {
  const src = schemas && typeof schemas === "object" ? schemas : {};
  const tokensOf = new Map(Object.entries(src).filter(([, body]) => typeof body === "string").map(([name, body]) => [name, csharpTokens(body)]));
  const guids = heldGuids(tokensOf, opts.constantsGuids);
  const lint = new Map([...tokensOf].map(([name, tokens]) => [name, lintServerSchema(name, src[name], { constantsGuids: guids }, tokens)]));
  const listenersOf = listenersByObject(lint);
  const filed = [...new Set(created || [])].filter((name) => lint.has(name));
  const clio = filed.length ? lintSchemasWithClio(Object.fromEntries(filed.map((name) => [name, src[name]])), opts.prefix)
    : { status: "ok", bySchema: new Map() };
  const byName = new Map();
  const unread = [];
  for (const name of created || []) {
    const own = lint.get(name);
    if (!own) { unread.push(name); continue; }
    const fromClio = (clio.bySchema?.get(name) || []).map(clioPolicy);
    byName.set(name, [...own.findings, ...own.listens.map((x) => listenerFinding(name, x, listenersOf)), ...fromClio]);
  }
  return { byName, unread, clioGap: clio.status === "ok" ? null : clioSchemaGapOf(clio) };
}

// The record ids a constants module (`constantsGuids`) or a filed C# constants class holds, in lower case.
function heldGuids(tokensOf, constantsGuids) {
  const guids = new Set([...(constantsGuids || [])].map((g) => String(g).toLowerCase()));
  for (const [name, tokens] of tokensOf) {
    if (isConstantsSchema(name)) for (const g of guidsIn(tokens)) guids.add(g.toLowerCase());
  }
  return guids;
}

// The filed schemas that listen on each object.
function listenersByObject(lint) {
  const listenersOf = new Map();
  for (const [name, l] of lint) for (const { object } of l.listens) listenersOf.set(object, [...(listenersOf.get(object) || []), name]);
  return listenersOf;
}

// A created listener's finding: blocking when another filed schema listens on the same object, noted when none does.
function listenerFinding(name, { object, line }, listenersOf) {
  const others = [...new Set(listenersOf.get(object))].filter((o) => o !== name).sort((a, b) => a.localeCompare(b));
  const text = others.length
    ? `\`${name}\` listens on \`${object}\`, which ${others.map((o) => "`" + o + "`").join(", ")} already listen(s) on — merge them, or record a decision that keeps both`
    : `\`${name}\` listens on \`${object}\`; no other listener on it was read back to compare — file the object's existing listeners under \`reads/schemas/\``;
  return finding(CSHARP_RULES.duplicateListener, name, line, text, { object, others, advisory: !others.length });
}
