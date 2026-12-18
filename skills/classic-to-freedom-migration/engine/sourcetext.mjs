// Source-text helpers shared by the engine's readers of client-module code: a pattern-safe string, the code with its
// comments and literals blanked, and whether a name is called in it. They read text; nothing is evaluated.

export const reEsc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

// Comments and string/template literals blanked, so a method name that appears only in prose cannot close a row.
// Approximate (template ${} expressions are blanked too) — a false negative there is the safe direction (⚠, not ✅).
export const codeOnly = (s) => String(s)
  .replace(/\/\*[\s\S]*?\*\//g, " ")
  .replace(/\/\/[^\n]*/g, " ")
  .replace(/"(?:[^"\\]|\\.)*"/g, '""')
  .replace(/'(?:[^'\\]|\\.)*'/g, "''")
  .replace(/`(?:[^`\\]|\\.)*`/g, "``");

// The index just past the `)` that closes the `(` at `open`, or -1 when the source ends first. Run over `codeOnly`
// output, so a parenthesis inside a string or a comment is already blanked.
function closingParen(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "(") depth++;
    else if (code[i] === ")" && --depth === 0) return i + 1;
  }
  return -1;
}

// Is `name` CALLED in `code` (a `codeOnly` output)? `name(…)`, `this.name(…)` and `obj.name(…)` are calls;
// `function name(…)` and the method shorthand `name(…) { … }` are definitions, and a function that is only defined
// does nothing on the page. A dotted `name` (`Helpers.format`) matches its dotted call.
const ESCAPED_DOT = String.raw`\.`;

const SPACED_DOT = String.raw`\s*\.\s*`;

// `bare` asks for a call of the name itself, never `obj.name(…)` / `obj . name(…)` — another object's method of the
// same name. Only a member access before the name rules it out: `await name(…)` and `return name(…)` are bare calls.
export const NOT_IN_WORD = String.raw`(?<![\w$])`;

export const NOT_A_MEMBER = String.raw`(?<!\.\s*)`;

export function calledIn(code, name, bare = false) {
  const callee = reEsc(name).replaceAll(ESCAPED_DOT, SPACED_DOT);
  const before = bare ? NOT_IN_WORD + NOT_A_MEMBER : NOT_IN_WORD;
  const re = new RegExp(String.raw`(function\s+)?${before}${callee}\s*\(`, "g");
  for (const m of code.matchAll(re)) {
    if (m[1]) continue;
    const end = closingParen(code, m.index + m[0].length - 1);
    if (end >= 0 && /^\s*\{/.test(code.slice(end, end + 8))) continue;
    return true;
  }
  return false;
}

// An identifier, as a pattern fragment.
export const IDENT = String.raw`[A-Za-z_$][\w$]*`;
