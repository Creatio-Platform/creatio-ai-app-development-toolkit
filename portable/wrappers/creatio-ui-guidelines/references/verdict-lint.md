# Verdict linter

A script that checks a page judge's verdict against the grammar of *What the judge returns* in `page-judge.md`. It reads the text only and does not judge the page. The judge runs it as its last step, and the builder runs it again on the verdict it got and on all the runs of a page before delivery.

## Save the script

Do not copy the script by hand: save it once per session to a temporary folder, outside the app's workspace, under the name `verdict-lint.js`. The command below does it in any shell; `<this file>` is the full path of `verdict-lint.md`:

```text
node -e "const fs=require('fs');fs.writeFileSync(process.argv[2],fs.readFileSync(process.argv[1],'utf8').split(/^\x60{3}.*\r?\n/m).find(b=>b.startsWith('// Verdict linter')))" "<this file>" "<temporary folder>/verdict-lint.js"
```

## Run the script

| Call | What it checks | Exit code |
|---|---|---|
| `node verdict-lint.js <verdict.txt>`, or `-` to read standard input | one verdict | 0 accepted, 1 rejected, 2 bad input |
| `node verdict-lint.js --runs <run 1> [<run 2> [<run 3>]] [--closed 2,5]` | the runs of one page in order; `--closed` names the Failed lines of the last verdict that were kept or disputed instead of fixed | 0 complete, 1 a run is owed or a verdict is rejected, 2 bad input |

Without Node, paste the script into the browser's JavaScript tool and call `__vcLint(text)` with the verdict text. It checks one verdict only: compare the runs of a page yourself by *What the builder does with the verdict* in `page-judge.md`, and say in the report that the script did not check them.

A rejected verdict goes back to the judge to be completed; it is not a verdict.

## The script

```js
// Verdict linter: checks a page judge's verdict against the grammar of *What the judge returns*
// in page-judge.md, without judging the page.

(function (root) {
  'use strict';

  const QUESTIONS = 17;
  const SELF_CRITIQUE = 14;
  const MAX_RUNS = 3;
  const MIN_HEIGHT = 720;
  const QUOTE = /["“][^"”]{3,}["”]/;
  // Self-critique questions where a "no" is always a defect: no "no defect, because" (page-judge.md).
  const NO_EXCUSE = new Set([2, 5, 8, 12]);
  // Questions the window is never a reason to leave unchecked (page-judge.md, step 2).
  const NEVER_FOR_WINDOW = new Set([1, 2, 3, 4, 12]);
  // Questions answered by measurement: a pass carries its numbers (page-judge.md, questions 16 and 17).
  const MEASURED = {
    16: { re: /\d+\s*[–—-]\s*\d+/, what: 'the left and right edge of each row, such as "tiles 73–1445, list 73–1445"' },
    17: { re: /\d+\s*px/, what: 'the height of each tile and the space above and under its content, such as "Overdue 80 px, 12/12"' },
  };
  const STATUSES = ['placement', 'decided', 'delegated', 'platform', 'conflict', 'open'];
  const WINDOW_REASON = /window|width|zoom|resiz|screen|viewport|\b\d{3,4}\s*[×x]\s*\d{3,4}\b/i;
  const SECTIONS = ['Card lines', 'Claims', 'Self-critique', 'Failed', 'Not checked'];
  const DASH = '\\s+[—–-]\\s+';

  const fRefs = s => [...String(s).matchAll(/\bF(\d+)\b/g)].map(m => Number(m[1]));
  const plain = s => s.replace(/\*\*|__/g, '').trim();

  function splitRow(line) {
    const t = line.trim();
    if (!t.startsWith('|')) return null;
    return t.replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => plain(c));
  }

  function lintVerdict(text) {
    const lines = String(text).split(/\r?\n/);
    const problems = [];
    const add = (line, rule, message) => problems.push({ line, rule, message });
    const failedRefs = [];
    const ref = (line, s) => fRefs(s).forEach(n => failedRefs.push({ line, n }));

    const first = lines.findIndex(l => l.trim());
    if (first < 0 || !/^Judge —/.test(plain(lines[first]))) add(1, 'header', 'the verdict does not start with "Judge — <page>, <stand>, record <id>, reference <schema>"');
    else if (!/\breference\b/.test(lines[first])) add(first + 1, 'header', 'the Judge line names no reference');

    const windowAt = lines.findIndex(l => /^Window:/.test(plain(l)));
    let windowSize = null;
    if (windowAt < 0) add(1, 'window', 'no "Window: <innerWidth>×<innerHeight>, zoom <n> %" line: the window is measured, not told');
    else {
      const m = plain(lines[windowAt]).match(/^Window:\s*(\d+)\s*[×x]\s*(\d+),\s*zoom\s*(\d+)\s*%/);
      if (!m) add(windowAt + 1, 'window', 'the Window line is not "Window: <innerWidth>×<innerHeight>, zoom <n> %"');
      else {
        windowSize = { w: +m[1], h: +m[2], zoom: +m[3] };
        if (windowSize.h < MIN_HEIGHT) add(windowAt + 1, 'window-height', `window ${windowSize.h} px high, under ${MIN_HEIGHT}: take the browser out of full screen or set the viewport size, and judge again`);
        // outerWidth / innerWidth counts the window frame too (about 1 % on Windows); zoom steps are 10 %
        if (Math.abs(windowSize.zoom - 100) > 3) add(windowAt + 1, 'zoom', `browser zoom ${windowSize.zoom} %: reset it to 100 % (Ctrl/Cmd+0) and measure again`);
      }
    }

    const openedAt = lines.findIndex(l => /^Opened:/.test(plain(l)));
    if (openedAt < 0) add(1, 'opened', 'no "Opened:" line');
    else if (!/navigation panel expanded\s+(checked|no\s+[—–-]\s+\S)/.test(lines[openedAt])) add(openedAt + 1, 'opened', 'the Opened line does not say "navigation panel expanded checked | no — why"');

    const q0At = lines.findIndex(l => /^Question 0\b/.test(plain(l)));
    if (q0At < 0) add(1, 'question-0', 'no "Question 0: pass | fail — <what> — F<n>" line (does the brief answer its question?)');
    else {
      const m = plain(lines[q0At]).match(/^Question 0[^:]*:\s*(pass|fail)\b(.*)$/);
      if (!m) add(q0At + 1, 'question-0', 'question 0 is not answered pass or fail');
      else if (m[1] === 'fail') {
        if (!fRefs(m[2]).length) add(q0At + 1, 'question-0', 'question 0 fails with no F<n> Failed line');
        ref(q0At + 1, m[2]);
      }
    }

    const tables = [];
    for (let i = 0; i < lines.length; i++) {
      const head = splitRow(lines[i]);
      if (!head) continue;
      const rows = [];
      let j = i + 1;
      for (; j < lines.length && splitRow(lines[j]); j++) {
        const cells = splitRow(lines[j]);
        if (cells.every(c => /^:?-{3,}:?$/.test(c))) continue;
        rows.push({ line: j + 1, cells });
      }
      tables.push({ line: i + 1, head, rows });
      i = j - 1;
    }

    function checkCell(cell, at, where, question) {
      let m;
      if (/^pass\b/.test(cell)) {
        const measured = MEASURED[question];
        if (measured && !measured.re.test(cell)) add(at, 'measured', `${where}: "pass" without ${measured.what}`);
        return;
      }
      if ((m = cell.match(new RegExp(`^fail${DASH}(.+)$`)))) {
        if (!fRefs(m[1]).length) add(at, 'answer', `${where}: "fail" names no F<n> Failed line`);
        ref(at, m[1]);
        return;
      }
      if ((m = cell.match(new RegExp(`^not checked${DASH}(.+)$`)))) {
        if (question && NEVER_FOR_WINDOW.has(question) && WINDOW_REASON.test(m[1]))
          add(at, 'window-excuse', `${where}: not checked for the window; question ${question} is answered at the window the judge has`);
        return;
      }
      if (/^n\/a\s+[—–-]\s+\S/.test(cell)) return;
      if (/^not checked\b/.test(cell)) {
        if (question && NEVER_FOR_WINDOW.has(question) && WINDOW_REASON.test(cell))
          add(at, 'window-excuse', `${where}: not checked for the window; question ${question} is answered at the window the judge has`);
        else add(at, 'answer', `${where}: "not checked" with no reason`);
        return;
      }
      add(at, 'answer', `${where}: "${cell.slice(0, 40)}" is not pass | fail — <where> — F<n> | not checked — <why> | n/a — <why>`);
    }

    function checkGrid(table, idPattern, label, expected) {
      const tabs = table.head.slice(2);
      if (!tabs.length) add(table.line, 'table', `${label} table names no tab column`);
      const seen = new Set();
      for (const row of table.rows) {
        const id = row.cells[0];
        if (!idPattern.test(id)) { add(row.line, 'table', `${label} row id "${id}" is not ${idPattern.source}`); continue; }
        if (seen.has(id)) add(row.line, 'table', `${label} row ${id} appears twice`);
        seen.add(id);
        const answers = row.cells.slice(2);
        if (answers.length !== tabs.length) add(row.line, 'table', `${label} row ${id} has ${answers.length} answers for ${tabs.length} tabs`);
        const question = /^\d+$/.test(id) ? Number(id) : null;
        tabs.forEach((tab, k) => {
          const cell = answers[k];
          if (cell === undefined || cell === '') add(row.line, 'answer', `${label} ${id} × ${tab}: no answer`);
          else checkCell(cell, row.line, `${label} ${id} × ${tab}`, question);
        });
      }
      for (const id of expected) if (!seen.has(id)) add(table.line, 'table', `${label} ${id} is missing: every question is answered on every tab`);
    }

    const qTable = tables.find(t => /^#$/.test(t.head[0]) && /^Question$/i.test(t.head[1] || ''));
    if (!qTable) add(1, 'table', 'no "| # | Question | <tab> | … |" table');
    else checkGrid(qTable, /^\d+$/, 'question', Array.from({ length: QUESTIONS }, (_, k) => String(k + 1)));

    const cTable = tables.find(t => /^#$/.test(t.head[0]) && /^Line$/i.test(t.head[1] || ''));

    const sectionAt = {};
    lines.forEach((l, i) => {
      const p = plain(l);
      for (const s of SECTIONS) if (p.startsWith(s + ':') && sectionAt[s] === undefined) sectionAt[s] = i;
    });
    const starts = Object.values(sectionAt).sort((a, b) => a - b);
    function body(name, withTables = false) {
      const at = sectionAt[name];
      if (at === undefined) return null;
      const end = starts.find(s => s > at) ?? lines.length;
      const inline = plain(lines[at]).slice(name.length + 1).trim();
      const out = [];
      if (inline) out.push({ line: at + 1, text: inline });
      for (let i = at + 1; i < end; i++) {
        const row = splitRow(lines[i]);
        if (!lines[i].trim() || (row && (!withTables || row.every(c => /^:?-{3,}:?$/.test(c))))) continue;
        out.push({ line: i + 1, text: lines[i] });
      }
      return out;
    }
    const isNone = b => b.length === 1 && /^none\b/i.test(plain(b[0].text));

    if (sectionAt['Card lines'] === undefined) add(1, 'card', 'no "Card lines:" section');
    else if (!cTable) add(sectionAt['Card lines'] + 1, 'card', 'card lines are not a "| # | Line | <tab> | … |" table');
    else checkGrid(cTable, /^L\d+$/, 'card line', []);

    const claims = body('Claims', true);
    const open = [];
    const claimed = new Map();
    if (!claims) add(1, 'claim-status', 'no "Claims:" section');
    else if (!isNone(claims)) {
      const re = new RegExp(`^C(\\d+)\\s+\\[(\\w+)(?::\\s*(.+?))?\\]\\s+(holds|does not hold)\\b(.*)$`);
      for (const { line, text } of claims) {
        const p = plain(text);
        const m = p.match(re);
        if (!m || !STATUSES.includes(m[2])) {
          add(line, 'claim-status', `claim "${p.slice(0, 50)}" has no status: C<n> [${STATUSES.join(' | ')}] holds | does not hold — …`);
          continue;
        }
        const [, n, status, detail = '', verdict, rest] = m;
        claimed.set(Number(n), { status, detail, line });
        if (status === 'decided' && !QUOTE.test(detail)) add(line, 'decided-quote', `C${n} is decided without the user's words in quotes`);
        if (status === 'delegated' && !/^[^"“]*\p{L}{3,}[^"“]*["“][^"”]{3,}["”]/u.test(detail)) add(line, 'delegated-by', `C${n} is delegated without who decided and the user's quoted words that hand it over`);
        if (status === 'platform') {
          if (!/\breference\b|get-component-info|get-guidance|\bguide\b|\brecipe\b/i.test(detail)) add(line, 'platform-evidence', `C${n} is platform with no evidence: the same finding on the reference, or the limit quoted from get-component-info or a clio guide`);
          if (/\bdemo\b/i.test(detail + rest)) add(line, 'demo-data', `C${n}: demo data is never platform; the builder fills it`);
        }
        if (status === 'conflict' && !/\brule\b|\bguide\b|\.md\b/i.test(detail)) add(line, 'conflict-rule', `C${n} is conflict without the design rule it follows`);
        if (status === 'open') open.push(`C${n}`);
        if (verdict === 'does not hold' && status !== 'conflict') {
          if (!fRefs(rest).length) add(line, 'claim-status', `C${n} does not hold and names no F<n> Failed line`);
          ref(line, rest);
        }
      }
    }

    const critique = body('Self-critique');
    if (!critique) add(1, 'self-critique', 'no "Self-critique:" section');
    else {
      const seen = new Set();
      for (const { line, text } of critique) {
        const p = plain(text);
        let n, answer, rest;
        let m = p.match(/^S(\d+)\s+(yes|no)\b(.*)$/);
        if (m) [, n, answer, rest] = m;
        else if ((m = p.match(/^S?(\d+)[.:]?\s+(.*)$/))) {
          n = m[1];
          const said = m[2].replace(/^[^—:]{0,70}?(\s[—–-]\s|:\s)/, '');
          answer = /^yes\b/i.test(said) ? 'yes' : 'no';
          rest = said;
          add(line, 'self-critique', `S${n}: "${said.slice(0, 40)}" is not "S${n} yes | no — F<k> | no — no defect, because …"; a hedge (partly, mostly, weak) is a no`);
        } else continue;
        n = Number(n);
        seen.add(n);
        if (answer !== 'no') continue;
        ref(line, rest);
        if (fRefs(rest).length) continue;
        if (NO_EXCUSE.has(n)) add(line, 'self-critique-no', `S${n} is not yes and has no F<k> Failed line; question ${n} never takes "no defect, because"`);
        else if (!/no defect, because\s+\S/i.test(rest)) add(line, 'self-critique-no', `S${n} is not yes and has neither an F<k> Failed line nor "no defect, because …"`);
      }
      for (let n = 1; n <= SELF_CRITIQUE; n++) if (!seen.has(n)) add(sectionAt['Self-critique'] + 1, 'self-critique', `S${n} is not answered`);
    }

    const failed = body('Failed');
    const ratings = { blocker: 0, major: 0, minor: 0 };
    const numbers = new Set();
    const serious = [];
    if (!failed) add(1, 'failed', 'no "Failed:" section');
    else if (!isNone(failed)) {
      const items = [];
      for (const { line, text } of failed) {
        const m = plain(text).match(/^(\d+)\.\s+(.*)$/);
        if (m) items.push({ line, n: Number(m[1]), text: m[2] });
        else if (items.length) items[items.length - 1].text += ' ' + plain(text);
      }
      for (const it of items) {
        numbers.add(it.n);
        const r = it.text.match(/^\[(blocker|major|minor)\]/);
        if (!r) add(it.line, 'failed-rating', `F${it.n} does not start with [blocker], [major] or [minor]`);
        else {
          ratings[r[1]]++;
          if (r[1] !== 'minor') serious.push({ n: it.n, rating: r[1] });
        }
        if (!/Done when:\s*\S/.test(it.text)) add(it.line, 'failed-done-when', `F${it.n} has no "Done when:" line`);
      }
    }
    for (const { line, n } of failedRefs) if (!numbers.has(n)) add(line, 'failed-ref', `F${n} is named but not in Failed`);

    const notChecked = body('Not checked');
    if (!notChecked || !notChecked.length) add(1, 'not-checked', 'no "Not checked: <none | what and why>" section');

    problems.sort((a, b) => a.line - b.line);
    return { accepted: problems.length === 0, problems, ratings, serious, numbers: [...numbers], open, claimed, window: windowSize };
  }

  function report(result) {
    const out = [];
    if (result.accepted) {
      const r = result.ratings;
      out.push(`ACCEPTED — ${r.blocker} blockers, ${r.major} majors, ${r.minor} minors`);
      if (result.window && (result.window.w < 1440 || result.window.w > 1600 || result.window.h < 780 || result.window.h > 880))
        out.push(`note: judged at ${result.window.w}×${result.window.h}, outside the check window; the builder may dispute a line by measurement at the check window`);
    } else {
      const byRule = {};
      for (const p of result.problems) byRule[p.rule] = (byRule[p.rule] || 0) + 1;
      out.push(`REJECTED — ${result.problems.length} problems (${Object.entries(byRule).map(([k, v]) => `${k} ${v}`).join(', ')})`);
      for (const p of result.problems) out.push(`  line ${p.line} [${p.rule}] ${p.message}`);
    }
    if (result.open.length) out.push(`STOP: open deviation ${result.open.join(', ')}: the builder asks the person or orchestrator that runs the build and delivers nothing over it`);
    return out.join('\n');
  }

  // The runs of one page in order. A run is owed while the last verdict holds a blocker or major that was
  // fixed and a run is left; a line in `closed` was kept or disputed, so no fix of it waits for a judge.
  function lintRuns(texts, closed = []) {
    const out = [];
    if (texts.length > MAX_RUNS) return { complete: false, text: `REJECTED — ${texts.length} runs: the judge runs at most ${MAX_RUNS} times per page` };
    const results = texts.map(lintVerdict);
    results.forEach((r, i) => {
      const { blocker, major, minor } = r.ratings;
      out.push(`run ${i + 1}: ${r.accepted ? `${blocker} blockers, ${major} majors, ${minor} minors` : 'REJECTED, not a run'}`);
    });
    const copy = texts.findIndex((t, i) => texts.findIndex(u => u.trim() === t.trim()) < i);
    if (copy >= 0) out.push(`run ${copy + 1} is the same text as an earlier run`);
    const last = results[results.length - 1];
    const lost = [];
    results.slice(1).forEach((r, i) => {
      for (const [n, before] of results[i].claimed) {
        if (before.status !== 'open') continue;
        const now = r.claimed.get(n);
        if (!now) lost.push(`C${n} was open in run ${i + 1} and is not in run ${i + 2}: a claim keeps its number until it is closed`);
        else if (now.status === 'placement' && !(/fixed:\s*\S/.test(now.detail) || QUOTE.test(now.detail)))
          lost.push(`C${n} was open in run ${i + 1} and is placement in run ${i + 2} with neither "fixed: <what changed>" nor a quoted line of the brief`);
      }
    });
    out.push(...lost);
    const delegated = [...last.claimed].filter(([, c]) => c.status === 'delegated').map(([n]) => `C${n}`);
    if (delegated.length) out.push(`delegated ${delegated.join(', ')}: list under Decided for you, waiting for your word`);
    const unknown = closed.filter(n => !last.numbers.includes(n));
    if (unknown.length) out.push(`--closed names ${unknown.map(n => `F${n}`).join(', ')}, not in the last verdict's Failed`);
    const name = l => `F${l.n} [${l.rating}]`;
    const kept = last.serious.filter(l => closed.includes(l.n));
    const left = last.serious.filter(l => !closed.includes(l.n));
    if (kept.length) out.push(`closed without a fix: ${kept.map(name).join(', ')}: each stands in the report under Kept weaknesses or Disputed`);
    if (last.open.length) out.push(`STOP: open deviation ${last.open.join(', ')}: ask the person or orchestrator that runs the build before delivering`);
    let status = 'COMPLETE';
    if (copy >= 0 || lost.length || unknown.length || results.some(r => !r.accepted)) status = 'REJECTED';
    else if (left.length && texts.length < MAX_RUNS) {
      status = 'RUN OWED';
      out.push(`run ${texts.length + 1} is owed for ${left.map(name).join(', ')}: fix, then judge the whole page again`);
    } else if (left.length) out.push(`no run is left for ${left.map(name).join(', ')}: keep each with its reason, or fix it and measure the changed block once`);
    return { complete: status === 'COMPLETE', text: [`${status} — ${texts.length} of at most ${MAX_RUNS} judge runs`, ...out.map(l => '  ' + l)].join('\n') };
  }

  const api = { lintVerdict, lintRuns, report };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.__vcLint = text => { const r = report(lintVerdict(text)); console.log(r); return r; };

  if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) {
    const fs = require('fs');
    const arg = process.argv[2];
    const usage = () => { console.error('usage: node verdict-lint.js <verdict.txt | -> | --runs <run1> [<run2> [<run3>]] [--closed 2,5]'); process.exit(2); };
    if (!arg) usage();
    if (arg === '--runs') {
      const rest = process.argv.slice(3);
      const at = rest.indexOf('--closed');
      const list = at < 0 ? '' : rest[at + 1] || '';
      const files = at < 0 ? rest : rest.slice(0, at);
      if (!files.length || (at >= 0 && (!/^F?\d+(,F?\d+)*$/.test(list) || rest.length > at + 2))) usage();
      const runs = lintRuns(files.map(f => fs.readFileSync(f, 'utf8')), list ? list.split(',').map(n => Number(n.replace('F', ''))) : []);
      console.log(runs.text);
      process.exit(runs.complete ? 0 : 1);
    }
    const result = lintVerdict(fs.readFileSync(arg === '-' ? 0 : arg, 'utf8'));
    console.log(report(result));
    process.exit(result.accepted ? 0 : 1);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
```
