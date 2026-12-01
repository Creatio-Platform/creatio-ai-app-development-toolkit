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
//
// A token pass, not a parser (the engine takes no dependency: docs/engine-zero-dependency-decision.md): comments are
// dropped and string literals are kept apart from the code, which is all these rules read.
import { GUID_RE } from "./conventions.mjs";

export const CSHARP_RULES = Object.freeze({
  schemaPrefix: "csharp-schema-prefix",
  netFrameworkApi: "csharp-netframework-api",
  guidLiteral: "csharp-guid-literal",
  duplicateListener: "csharp-duplicate-listener",
});

// What each `Server code` row says it checks, in the order the rows are shown.
export const CSHARP_ROW_RULES = Object.freeze([
  { rule: CSHARP_RULES.schemaPrefix, label: "the schema and every type it declares carry the project prefix" },
  { rule: CSHARP_RULES.netFrameworkApi, label: "no `System.Web` or other .NET Framework-only API (the schema compiles on .NET 8 too)" },
  { rule: CSHARP_RULES.guidLiteral, label: "no hard-coded record id a constants class or module holds (other ids are noted, not blocking)" },
  { rule: CSHARP_RULES.duplicateListener, label: "no entity event listener on an object another schema already listens on, unless a decision keeps both" },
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
    const c = s[i];
    const next = s[i + 1];
    if (c === "/" && next === "/") { const end = s.indexOf("\n", i); const stop = end === -1 ? s.length : end; take(s.slice(i, stop)); i = stop; continue; }
    if (c === "/" && next === "*") { const end = s.indexOf("*/", i + 2); const stop = end === -1 ? s.length : end + 2; take(s.slice(i, stop)); i = stop; continue; }
    if (c === "'") { const stop = charLiteralEnd(s, i); take(s.slice(i, stop)); i = stop; continue; }
    const lit = stringLiteralAt(s, i);
    if (lit) {
      strings.push({ value: lit.value, line, at: code.length });
      code += '""';
      take(s.slice(i, lit.end).slice(2));
      i = lit.end;
      continue;
    }
    if (c === "\n") line += 1;
    code += c;
    i += 1;
  }
  return { code, strings, lineAt: lineIndex(code) };
}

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

// A string literal starting at `i` (after its `$`/`@` prefix), or null. `end` is the index past its closing quote.
function stringLiteralAt(s, i) {
  let j = i;
  let verbatim = false;
  while (j < s.length && j - i < 2 && (s[j] === "$" || s[j] === "@")) { if (s[j] === "@") verbatim = true; j += 1; }
  if (s[j] !== '"') return null;
  if (j > i && s[i] === "@" && s[i - 1] && /\w/.test(s[i - 1])) return null;
  // A raw string takes no `@`: `@""""` is a verbatim string holding one quote.
  if (!verbatim && s.startsWith('"""', j)) {
    const end = s.indexOf('"""', j + 3);
    return { value: s.slice(j + 3, end === -1 ? s.length : end), end: end === -1 ? s.length : end + 3 };
  }
  let k = j + 1;
  let value = "";
  while (k < s.length) {
    const ch = s[k];
    if (verbatim && ch === '"' && s[k + 1] === '"') { value += '"'; k += 2; continue; }
    if (ch === '"') return { value, end: k + 1 };
    if (!verbatim && ch === "\\") { value += s.slice(k, k + 2); k += 2; continue; }
    if (!verbatim && ch === "\n") return { value, end: k };
    value += ch;
    k += 1;
  }
  return { value, end: s.length };
}

// ---- facts ----

// The types a schema declares outside another type: `class`, `interface`, `struct`, `enum`, `record`, `record struct`
// or `record class` whose declaration is not nested (inside no braces but a block-scoped namespace's) and not private
// or protected. One pass carries the brace depth from one declaration to the next.
const TYPE_DECL = /\b(record\s+(?:struct|class)|class|interface|struct|enum|record)\s+([A-Za-z_]\w*)/g;
const NAMESPACE_BLOCK = /\bnamespace\s+[\w.]+\s*\{/;
export function declaredTypes(tokens) {
  const { code } = tokens;
  const nsLevels = NAMESPACE_BLOCK.test(code) ? 1 : 0;
  const out = [];
  let depth = 0;
  let at = 0;
  for (const m of code.matchAll(TYPE_DECL)) {
    for (; at < m.index; at += 1) depth += code[at] === "{" ? 1 : code[at] === "}" ? -1 : 0;
    const lead = code.slice(code.lastIndexOf("\n", m.index) + 1, m.index);
    if (/\b(private|protected)\b/.test(lead) || depth > nsLevels) continue;
    out.push({ kind: m[1].replace(/\s+/g, " "), name: m[2], line: tokens.lineAt(m.index) });
  }
  return out;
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
  const out = [];
  if (prefix) {
    if (!hasPrefix(name, prefix)) out.push(finding(CSHARP_RULES.schemaPrefix, name, 0, `schema \`${name}\` has no \`${prefix}\` prefix`));
    for (const t of declaredTypes(tokens)) {
      if (!typeHasPrefix(t, prefix)) out.push(finding(CSHARP_RULES.schemaPrefix, name, t.line, `${t.kind} \`${t.name}\` has no \`${prefix}\` prefix`, { name: t.name }));
    }
  }
  // One finding per line: `using System.Web.Mvc;` matches both System.Web patterns.
  const frameworkLines = new Set();
  for (const { re, what } of FRAMEWORK_ONLY) {
    for (const m of tokens.code.matchAll(re)) {
      const line = tokens.lineAt(m.index);
      if (frameworkLines.has(line)) continue;
      frameworkLines.add(line);
      out.push(finding(CSHARP_RULES.netFrameworkApi, name, line,
        `${what} compiles on .NET Framework only — use \`Terrasoft.Web.Http.Abstractions\` (\`HttpContextAccessor.GetInstance()\`) or the \`UserConnection\``));
    }
  }
  if (!isConstantsSchema(name)) {
    for (const s of tokens.strings) {
      const v = s.value.trim();
      if (GUID_RE.test(v)) out.push(finding(CSHARP_RULES.guidLiteral, name, s.line, `\`${v}\``, { advisory: !constantsGuids.has(v.toLowerCase()) }));
    }
  }
  return { findings: out, listens: listenedObjects(tokens) };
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
    if (!own) { unread.push(name); continue; }
    const findings = [...own.findings];
    for (const { object, line } of own.listens) {
      const others = [...new Set(listenersOf.get(object))].filter((o) => o !== name).sort();
      const text = others.length
        ? `\`${name}\` listens on \`${object}\`, which ${others.map((o) => "`" + o + "`").join(", ")} already listen(s) on — merge them, or record a decision that keeps both`
        : `\`${name}\` listens on \`${object}\`; no other listener on it was read back to compare — file the object's existing listeners under \`reads/schemas/\``;
      findings.push(finding(CSHARP_RULES.duplicateListener, name, line, text, { object, others, advisory: !others.length }));
    }
    byName.set(name, findings);
  }
  return { byName, unread };
}
