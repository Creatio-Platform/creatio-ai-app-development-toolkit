// THE SKILL'S OWN "CORRECT" EXAMPLES PASS THE SKILL'S OWN LINT. A reference that teaches code the page gate blocks
// sends a builder into a repair round it cannot win: the builder copies the example, the gate refuses it. Every
// fenced `js` block under `references/` that holds a `// Correct` line is cut at that line, up to the next
// `// Incorrect` line or the end of the block, placed the way a page holds it (a handlers-array entry, or the body
// of a handler), and linted by
// `lintPageQuality`; a blocking (non-advisory) finding fails the check and names the file and line.
// Imported and run by `run-mapper.mjs`, which hands it its `check` so the tally stays one number.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lintPageQuality } from "../../skills/classic-to-freedom-migration/engine/quality.mjs";

const REFERENCES = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../skills/classic-to-freedom-migration/references");
const FENCE = /^```(\w*)\s*$/;
const CORRECT = /^\s*\/\/\s*Correct\b/;
const INCORRECT = /^\s*\/\/\s*Incorrect\b/;

// Every "Correct" fragment of one markdown text: `{ line, code }`, `line` being the 1-based line of its `// Correct`.
export function correctExamples(markdown) {
  const out = [];
  let lang = null, cur = null;
  const close = () => {
    if (cur) out.push({ line: cur.line, code: cur.lines.join("\n") });
    cur = null;
  };
  markdown.split(/\r?\n/).forEach((text, i) => {
    const fence = FENCE.exec(text);
    if (fence) {
      if (lang === null) { lang = fence[1].toLowerCase(); return; }
      close(); lang = null; return;
    }
    if (lang !== "js" && lang !== "javascript") return;
    if (CORRECT.test(text)) { close(); cur = { line: i + 1, lines: [] }; return; }
    if (INCORRECT.test(text)) { close(); return; }
    if (cur) cur.lines.push(text);
  });
  close();
  return out;
}

// The fragment the way a page holds it: a `{ request, handler }` entry is one element of the handlers array; any
// other fragment is the body of a handler, which then passes the request on.
const asEntry = (code) => ({ handlers: `[\n${code}\n]` });
const asBody = (code) => ({ handlers: `[{ request: "usr.Example", handler: async (request, next) => {\n${code}\nreturn next?.handle(request);\n} }]` });
const lintFragment = (code) => {
  const entry = lintPageQuality(asEntry(code));
  return entry && !entry.unreadable.length ? entry : lintPageQuality(asBody(code));
};

export function runCorrectExampleChecks({ check }) {
  const examples = fs.readdirSync(REFERENCES).filter((f) => f.endsWith(".md")).sort()
    .flatMap((file) => correctExamples(fs.readFileSync(path.join(REFERENCES, file), "utf8")).map((e) => ({ file, ...e })));
  check("correct examples: the references hold \"Correct\" examples to lint", () => examples.length > 0, () => examples.length);
  for (const e of examples) {
    const lint = lintFragment(e.code);
    const blocking = (lint?.findings || []).filter((f) => !f.advisory);
    check(`correct examples: references/${e.file}:${e.line} parses and raises no blocking finding`,
      () => lint && !lint.unreadable.length && blocking.length === 0,
      () => ({ unreadable: lint?.unreadable, findings: blocking.map((f) => `${f.rule}: ${f.text}`) }));
  }
  // The cut itself: a fragment ends at `// Incorrect` and at the end of its block, and only `js` blocks are read.
  const cut = correctExamples("```js\n// Incorrect\nbad();\n// Correct\ngood();\n// Incorrect\nbad();\n```\n```text\n// Correct\nnot code\n```\n");
  check("correct examples: a fragment runs from `// Correct` to the next `// Incorrect` or the end of a js block",
    () => cut.length === 1 && cut[0].code === "good();" && cut[0].line === 4, () => cut);
}
