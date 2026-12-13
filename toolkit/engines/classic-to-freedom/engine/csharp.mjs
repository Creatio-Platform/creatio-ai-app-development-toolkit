// SERVER CODE of the run: the C# source-code schemas its build tasks created (`Schema created:` in a task's notes),
// read back as `reads/schemas/<Schema>.cs`. A page's code is linted by quality.mjs; these rules hold the server code
// to the project's conventions and to every runtime Creatio ships on:
//
// - `csharp-schema-prefix`: the schema and every type it declares at namespace level carry the project prefix.
//   An unprefixed `Terrasoft.Configuration` class collides with a product or customer class of the same name, and
//   that breaks the compilation of the whole configuration.
// - `csharp-netframework-api`: no `System.Web` and no other .NET Framework-only API. Creatio also runs on .NET 8,
//   where such a schema does not compile; `Terrasoft.Web.Http.Abstractions` is the cross-runtime HTTP context.
// - `csharp-guid-literal`: no record id typed into the code when a constants class or module already holds it.
// - `csharp-duplicate-listener`: an entity event listener the run created on an object that another schema read
//   back for the run already listens on. Two listeners on one object both run on every save, so it is a decision.
// - `csharp-in-process-counter`: a number or counter kept unique by an in-process `lock`, `Monitor`, `Interlocked`
//   or static field, while the counter lives in a system setting or that field. Each server of a web farm has its own
//   lock, so two nodes can hand out the same number; a database sequence or an atomic database update cannot.
//
// A token pass, not a parser (the engine takes no dependency: docs/engine-zero-dependency-decision.md): comments are
// dropped and string literals are kept apart from the code, which is all these rules read.
import { GUID_RE } from "./conventions.mjs";

export const CSHARP_RULES = Object.freeze({
  schemaPrefix: "csharp-schema-prefix",
  netFrameworkApi: "csharp-netframework-api",
  guidLiteral: "csharp-guid-literal",
  duplicateListener: "csharp-duplicate-listener",
  inProcessCounter: "csharp-in-process-counter",
});

// What each `Server code` row says it checks, in the order the rows are shown.
export const CSHARP_ROW_RULES = Object.freeze([
  { rule: CSHARP_RULES.schemaPrefix, label: "the schema and every type it declares carry the project prefix" },
  { rule: CSHARP_RULES.netFrameworkApi, label: "no `System.Web` or other .NET Framework-only API (the schema compiles on .NET 8 too)" },
  { rule: CSHARP_RULES.guidLiteral, label: "no hard-coded record id a constants class or module holds (other ids are noted, not blocking)" },
  { rule: CSHARP_RULES.duplicateListener, label: "no entity event listener on an object another schema already listens on, unless a decision keeps both" },
  { rule: CSHARP_RULES.inProcessCounter, label: "no number or counter kept unique by an in-process `lock`, `Monitor` or static field (one per server on a web farm)" },
]);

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

// The types a schema declares outside another type: `class`, `interface`, `struct`, `enum`, `record`, `record struct`
// or `record class` whose declaration is inside no braces but block-scoped namespaces' (nested ones too) and is not
// private or protected. A `class` or `struct` right after `:` or `,` is a generic constraint (`where T : class`), not a
// declaration. One pass carries the brace depth and the open namespace blocks from one declaration to the next.
const TYPE_DECL = /\b(record\s+(?:struct|class)|class|interface|struct|enum|record)\s+([A-Za-z_]\w*)/g;
const NAMESPACE_BLOCK = /\bnamespace\s+[\w.]+\s*\{/g;
const BRACE_DELTA = { "{": 1, "}": -1 };
export function declaredTypes(tokens) {
  const { code } = tokens;
  const namespaceBraces = new Set([...code.matchAll(NAMESPACE_BLOCK)].map((m) => m.index + m[0].length - 1));
  const scan = { depth: 0, at: 0, namespaces: [] };
  const out = [];
  for (const m of code.matchAll(TYPE_DECL)) {
    advanceTo(code, m.index, scan, namespaceBraces);
    const lead = code.slice(code.lastIndexOf("\n", m.index) + 1, m.index);
    if (/\b(private|protected)\b/.test(lead) || /[:,]\s*$/.test(code.slice(Math.max(0, m.index - 40), m.index))) continue;
    if (scan.depth > scan.namespaces.length) continue;
    out.push({ kind: m[1].replace(/\s+/g, " "), name: m[2], line: tokens.lineAt(m.index) });
  }
  return out;
}

// Moves the scan to `index`: the brace depth, and the stack of namespace blocks still open (a namespace's `{` opens
// one, the `}` that brings the depth back below it closes it).
function advanceTo(code, index, scan, namespaceBraces) {
  for (; scan.at < index; scan.at += 1) {
    const ch = code[scan.at];
    scan.depth += BRACE_DELTA[ch] || 0;
    if (ch === "{" && namespaceBraces.has(scan.at)) scan.namespaces.push(scan.depth);
    if (ch === "}" && scan.namespaces.at(-1) > scan.depth) scan.namespaces.pop();
  }
}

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

// .NET Framework-only API: what a schema compiled on .NET 8 cannot reference.
const FRAMEWORK_ONLY = [
  { re: /\busing\s+(?:static\s+)?System\.Web(?:\.[\w.]+)?\s*;/g, what: "`using System.Web`" },
  { re: /\bSystem\.Web\.(?!Http\.Abstractions)\w+/g, what: "`System.Web.*`" },
  { re: /\bHttpContext\.Current\b/g, what: "`HttpContext.Current`" },
  { re: /\bHttpRuntime\.\w+/g, what: "`HttpRuntime`" },
  { re: /\bSystem\.Runtime\.Remoting\b/g, what: "`System.Runtime.Remoting`" },
  { re: /\bSystem\.EnterpriseServices\b/g, what: "`System.EnterpriseServices`" },
  { re: /\bAppDomain\.CreateDomain\b/g, what: "`AppDomain.CreateDomain`" },
];

// A C# constants class: a schema whose name ends in `Const`, `Consts` or `Constants`. Its record ids are the ones a
// typed copy elsewhere should read instead.
const isConstantsSchema = (name) => /Consts?$|Constants$/.test(String(name));
const guidsIn = (tokens) => tokens.strings.map((s) => s.value.trim()).filter((v) => GUID_RE.test(v));

// ---- one schema ----

const finding = (rule, schema, line, text, extra = {}) => ({ rule, schema, section: `schema ${schema}`, line, text, ...extra });
// `Dw` for the prefix `dw`: the prefix matches case-insensitively, and the name goes on with a capital, a digit or `_`.
export const hasPrefix = (name, prefix) => {
  const p = String(prefix || "");
  const n = String(name || "");
  return !!p && n.length > p.length && n.slice(0, p.length).toLowerCase() === p.toLowerCase() && /[A-Z0-9_]/.test(n[p.length]);
};
// An interface carries the prefix after its conventional `I` (`IAbOrderService`), or first (`AbIOrderService`).
const typeHasPrefix = (t, prefix) => hasPrefix(t.name, prefix) || (t.kind === "interface" && /^I[A-Z]/.test(t.name) && hasPrefix(t.name.slice(1), prefix));

// The findings of one schema. `prefix` is the project's (null skips the prefix rule), `constantsGuids` the record ids
// a constants class or module holds. `tokens` may be passed when the caller already split the source.
export function lintServerSchema(name, src, { prefix = null, constantsGuids = new Set() } = {}, tokens = csharpTokens(src)) {
  const findings = [...prefixFindings(name, tokens, prefix), ...frameworkFindings(name, tokens), ...guidFindings(name, tokens, constantsGuids),
    ...counterFindings(name, tokens)];
  return { findings, listens: listenedObjects(tokens) };
}

// The counters an in-process guard would have to protect: a system setting written back, or a static numeric field
// incremented (also through `Interlocked`, which is atomic on one server only).
// `SysSettings.SetValue`, also through an alias such as `CoreSysSettings`.
const SETTING_WRITE = /SysSettings\.(?:SetValue|SetDefValue)\b/;
const STATIC_NUMBER = /\bstatic\s+(?:volatile\s+)?(?:int|long|uint|ulong)\s+([A-Za-z_]\w*)/g;
// A name incremented in place: `x++` (the `++` right after the name, so `return ++x` is not `return++`), `x += …`,
// `++x`, or handed to `Interlocked` as `ref x`.
const INCREMENTED = /\b([A-Za-z_]\w*)(?:\+\+|\s*\+=)|\+\+\s*([A-Za-z_]\w*)|\bref\s+([A-Za-z_]\w*)/g;
function staticCounter(code) {
  const incremented = new Set([...code.matchAll(INCREMENTED)].map((m) => m[1] || m[2] || m[3]));
  return [...code.matchAll(STATIC_NUMBER)].map((m) => m[1]).find((name) => incremented.has(name)) || null;
}
// The counter is kept unique in-process when a system-setting write sits INSIDE the code the lock guards: a
// `lock (…) { … }` block, the code from `Monitor.Enter` to `Monitor.Exit`, or a method marked
// `MethodImplOptions.Synchronized`, together with the schema's own methods called from there. It blocks only when
// that guarded code also steps a number (`x++`, `x += n`, `x + n`, `Interlocked.Increment`) outside a `for` header:
// a guarded write of another kind of value (a Boolean preference) is noted for a look. A static numeric field
// incremented is such a counter on its own (one per server). A lock and a setting write that never meet are noted too:
// the lock may guard something else.
const COUNTER_STEP = /\+\+|\+=|\+\s*\d|Interlocked\.(?:Increment|Add)\b/;
const FOR_HEADER = /\bfor\s*\([^)]*\)/g;
const stepsNumber = (code, ranges) => ranges.some((r) => COUNTER_STEP.test(code.slice(r.start, r.end).replace(FOR_HEADER, "")));
const SAFE_FORM = "on a web farm each server has its own, so two nodes can hand out the same number; use a database sequence (`SequenceMap`) or an atomic database update, or record a decision";
function counterFindings(name, tokens) {
  const { code } = tokens;
  const field = staticCounter(code);
  const counters = [...code.matchAll(new RegExp(SETTING_WRITE.source, "g"))].map((m) => m.index);
  const guarded = guardedRanges(code);
  const methods = methodBodies(code);
  const writing = guarded.map((g) => ({ ...g, ranges: coveredRanges(code, g, methods) }))
    .filter((g) => g.ranges.some((r) => counters.some((at) => at > r.start && at < r.end)));
  const guard = writing.find((g) => stepsNumber(code, g.ranges));
  if (guard) {
    return [finding(CSHARP_RULES.inProcessCounter, name, tokens.lineAt(guard.start),
      `keeps the counter in a system setting unique with \`${guard.how}\` inside one process — ${SAFE_FORM}`)];
  }
  if (field) {
    return [finding(CSHARP_RULES.inProcessCounter, name, tokens.lineAt(code.search(STATIC_NUMBER)),
      `keeps the static field \`${field}\` as a counter inside one process — ${SAFE_FORM}`)];
  }
  if (writing.length) {
    return [finding(CSHARP_RULES.inProcessCounter, name, tokens.lineAt(writing[0].start),
      `\`${writing[0].how}\` guards a system-setting write, but no number is stepped there — check the setting is not a counter kept unique by it`, { advisory: true })];
  }
  if (guarded.length && counters.length) {
    return [finding(CSHARP_RULES.inProcessCounter, name, tokens.lineAt(guarded[0].start),
      `\`${guarded[0].how}\` and a system-setting write are in this schema but the write is outside the guarded code — check the setting is not a counter kept unique by it`, { advisory: true })];
  }
  return [];
}

// The code each in-process guard covers, as `{ start, end, how }` offsets into `code`.
function guardedRanges(code) {
  const out = [];
  for (const m of code.matchAll(/\block\s*\(/g)) {
    const open = code.indexOf("{", m.index);
    if (open !== -1) out.push({ start: m.index, end: blockEnd(code, open), how: "lock" });
  }
  for (const m of code.matchAll(/\bMonitor\.(?:Enter|TryEnter)\b/g)) {
    const exit = code.indexOf("Monitor.Exit", m.index);
    out.push({ start: m.index, end: exit === -1 ? code.length : exit, how: "Monitor.Enter" });
  }
  for (const m of code.matchAll(/MethodImplOptions\.Synchronized/g)) {
    const open = code.indexOf("{", m.index);
    if (open !== -1) out.push({ start: m.index, end: blockEnd(code, open), how: "MethodImplOptions.Synchronized" });
  }
  return out.sort((a, b) => a.start - b.start);
}

// The schema's own method bodies by name: `Name(…) {` that is not a statement keyword (`if (…) {`, `lock (…) {`).
const NOT_METHODS = new Set(["if", "for", "foreach", "while", "switch", "catch", "using", "lock", "fixed", "return", "new", "when", "nameof", "typeof"]);
function methodBodies(code) {
  const out = new Map();
  for (const m of code.matchAll(/\b([A-Za-z_]\w*)\s*\([^;{}()]*(?:\([^;{}()]*\)[^;{}()]*)*\)\s*\{/g)) {
    if (NOT_METHODS.has(m[1]) || out.has(m[1])) continue;
    const open = m.index + m[0].length - 1;
    out.set(m[1], { start: open, end: blockEnd(code, open) });
  }
  return out;
}

// The code a guard covers: its own range and, transitively, the bodies of the schema's methods called inside it
// (a `lock` around `TakeNext()` guards what `TakeNext` writes).
function coveredRanges(code, guard, methods) {
  const ranges = [guard];
  const seen = new Set();
  // An array iterator reads the length on every step, so the bodies pushed below are walked in turn.
  for (const range of ranges) {
    for (const m of code.slice(range.start, range.end).matchAll(/\b([A-Za-z_]\w*)\s*\(/g)) {
      const body = methods.get(m[1]);
      if (body && !seen.has(m[1])) { seen.add(m[1]); ranges.push(body); }
    }
  }
  return ranges;
}

// The index of the `}` that closes the block opened at `open`, or the end of the code.
function blockEnd(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i += 1) {
    depth += BRACE_DELTA[code[i]] || 0;
    if (depth === 0) return i;
  }
  return code.length;
}

function prefixFindings(name, tokens, prefix) {
  if (!prefix) return [];
  const out = hasPrefix(name, prefix) ? [] : [finding(CSHARP_RULES.schemaPrefix, name, 0, `schema \`${name}\` has no \`${prefix}\` prefix`)];
  for (const t of declaredTypes(tokens).filter((x) => !typeHasPrefix(x, prefix))) {
    out.push(finding(CSHARP_RULES.schemaPrefix, name, t.line, `${t.kind} \`${t.name}\` has no \`${prefix}\` prefix`, { name: t.name }));
  }
  return out;
}

// One finding per line: `using System.Web.Mvc;` matches both System.Web patterns.
function frameworkFindings(name, tokens) {
  const byLine = new Map();
  for (const { re, what } of FRAMEWORK_ONLY) {
    for (const m of tokens.code.matchAll(re)) {
      const line = tokens.lineAt(m.index);
      if (!byLine.has(line)) byLine.set(line, what);
    }
  }
  return [...byLine].sort((a, b) => a[0] - b[0]).map(([line, what]) => finding(CSHARP_RULES.netFrameworkApi, name, line,
    `${what} compiles on .NET Framework only — use \`Terrasoft.Web.Http.Abstractions\` (\`HttpContextAccessor.GetInstance()\`) or the \`UserConnection\``));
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
// can be compared.
export function lintServerSchemas(schemas, created, opts = {}) {
  const src = schemas && typeof schemas === "object" ? schemas : {};
  const tokensOf = new Map(Object.entries(src).filter(([, body]) => typeof body === "string").map(([name, body]) => [name, csharpTokens(body)]));
  const guids = new Set([...(opts.constantsGuids || [])].map((g) => String(g).toLowerCase()));
  for (const [name, tokens] of tokensOf) if (isConstantsSchema(name)) for (const g of guidsIn(tokens)) guids.add(g.toLowerCase());
  const lint = new Map([...tokensOf].map(([name, tokens]) => [name, lintServerSchema(name, src[name], { prefix: opts.prefix, constantsGuids: guids }, tokens)]));
  const listenersOf = new Map();
  for (const [name, l] of lint) for (const { object } of l.listens) listenersOf.set(object, [...(listenersOf.get(object) || []), name]);
  const byName = new Map();
  const unread = [];
  for (const name of created || []) {
    const own = lint.get(name);
    if (own) byName.set(name, [...own.findings, ...own.listens.map((x) => listenerFinding(name, x, listenersOf))]);
    else unread.push(name);
  }
  return { byName, unread };
}

// A created listener's finding: blocking when another filed schema listens on the same object, noted when none does.
function listenerFinding(name, { object, line }, listenersOf) {
  const others = [...new Set(listenersOf.get(object))].filter((o) => o !== name).sort((a, b) => a.localeCompare(b));
  const text = others.length
    ? `\`${name}\` listens on \`${object}\`, which ${others.map((o) => "`" + o + "`").join(", ")} already listen(s) on — merge them, or record a decision that keeps both`
    : `\`${name}\` listens on \`${object}\`; no other listener on it was read back to compare — file the object's existing listeners under \`reads/schemas/\``;
  return finding(CSHARP_RULES.duplicateListener, name, line, text, { object, others, advisory: !others.length });
}
