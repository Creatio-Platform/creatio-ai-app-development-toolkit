# Page judge

Use this reference for step 3 of *Build a page: the steps* in `SKILL.md`: a fresh-context judge opens the built page in the browser itself, answers a fixed list of questions about it and returns a table. The builder knows what it meant and looks at what it chose to look at; the judge sees only the result, picks what to open, and must answer every line.

## Start the judge

Start one fresh-context subagent per page, or one for a set of mini pages built the same way; a section list's dashboards are judged with the list. In an app build start them once every page is built, in parallel. Give it this file to read whole, the card of the page's kind (`page-record.md`, `page-list.md`, `page-mini.md` or `page-home.md`) and these inputs, nothing else from the build:

| Input | What |
|---|---|
| Stand | the environment name and the page's URL |
| Page | the schema name, its kind, and the record to open: the Id of a record filled with demo data, or for a mini page the list or button it opens from |
| States | every state a business rule changes on the page (a stage, a status value, a flag), with a record in each state, or the note that there is none |
| Brief | the page's brief as written in the conversation |
| Claims | the draft of *Report a delivered design* in `review-checklists.md` for this page: what the builder says the page has and where |

Never give it the page body, the build scripts or the builder's reasoning: a judge who reads the intent judges the intent. It reads the page code itself with `get-page` where a question needs it.

**The judge needs the browser tools of the session.** In Claude Code a general-purpose subagent has them; in a host with no subagents, or with a subagent that has no browser, the builder runs this file itself in a separate pass after the build, reading nothing it wrote about the page except the inputs above, and says so in the report. On the manual verification preference (clio `core-rules`, "Verification in browser preference") the judge does not open the browser: it answers from `get-page` and writes every line that needs the rendered page as *Not checked*.

## What the judge does

1. **Open the page in its own tab**, not the builder's, at the check window (*Terms* in `SKILL.md`): resize the window and confirm `window.innerWidth` 1440–1600 and `window.innerHeight` 780–880 before looking. When the window will not reach that range, the first line of the verdict says so with the size it got, and questions 1–4 and 12 are *Not checked* for every tab: the builder runs the judge again in a window that fits or keeps them under *Kept weaknesses*.
2. **Open what the user opens.** Every tab, scrolled to its end; every state named in *States*; a mini page from the list's add button or the header button it belongs to; a right panel open once. A state or tab not looked at is a *Not checked* line with the reason, never a pass.
3. **Open a native reference** on the same template (*Choose the native reference* in `visual-check.md`) and compare the islands, panel borders, chevrons and spacing with it.
4. **Answer every question** below and every line of the card's *The check adds*, for each tab: *yes*, *no — where*, or *not checked — why*. A question with no answer is a failed check, not a skipped one.
5. **Check each claim** of the report against the page: a placement claim ("Add change order is a header button") against the rendered page and `get-page`; a claim that does not hold is a *no*.
6. **Measure where the eye cannot decide.** When `../scripts/visual-check.js` can be installed (*Install the visual-check helpers* in `visual-check.md`), use `__vcListFill()`, `__vcOverflow` and `__vcSpacing()` for list fill, cut values and spacing; otherwise answer from the screenshot and mark the line *by eye*.

## The questions

Every page, every tab, in the check window:

1. Is any value, header, label, chip, tile title or chart label cut or ellipsised?
2. Does anything scroll sideways (a list, a panel, the page)? Which columns are past the edge?
3. Is there a hole: an empty grid cell with filled cells after it, an empty row left by a hidden field, a list whose columns stop short of its panel, a field group using less than half of its row?
4. Is a label or value wrapped where the column could hold it on one line?
5. Does any panel, group or island draw a border, radius or background the native reference does not draw for the same kind of block? Is there one chevron style on the page?
6. Does every value of a status-like lookup render as a chip coloured by its meaning, and does every chart series of that lookup take the same colour?
7. Does every chart with two or more series show its legend, and does it fit the chart's width?
8. Is each list ordered as the user reads it: an ordered set (stages, phases, steps) by its number, a worklist by what needs the user first?
9. Is every action where the brief puts it (header, a list's panel header, a row menu), with its caption, and nowhere else?
10. Does every block the brief names exist on the page, and does the page show anything the brief does not name?
11. Does each claim of the report hold on the page?
12. Is the most prominent block on the first screen the one that answers the page's question?

Then the questions of *Self-critique before delivering* in `review-checklists.md`, answered from the rendered page.

## What the judge returns

```text
Judge — <page>, <stand>, record <id>, window <w>×<h>, reference <schema name>
Opened: tabs <all | list>; states <all | list>; right panel <yes | no>; reference <yes | no — why>
| # | Question | <Tab 1> | <Tab 2> | ... |
| 1 | Cut values | yes — Budget tile title | no | ... |
...
Card lines: <one row per line of The check adds, same columns>
Claims: <one row per claim: holds | does not hold — what the page shows>
Self-critique: <one line per question of Self-critique before delivering>
Failed: <numbered list of every no, each with where and a Done when: line>
Not checked: <what and why>
```

The judge reports; it does not edit the page.

## What the builder does with the verdict

- **Every failed line closes** in one of two ways: a new `update-page` and a new judge run for that page, or a line under *Kept weaknesses* in *Report a delivered design* (`review-checklists.md`) with its reason. A failed line with neither is an open defect, and the page is not done.
- **A new judge run is a full run.** Give the new judge the same inputs as the first, with the brief and claims brought up to date, never a list of lines to re-check: a fix can break what passed, and only a judge that answers every question sees it.
- **A change after the last verdict needs a new verdict**, however small (a column 10 px wider). The last `update-page` of a page comes before its last judge run.
- **The report quotes the last judge's table** of every page word for word, as it came back, before any summary of what was built; a table of your own about the judge's lines does not replace it; a claim the judge marked as not holding is corrected in the report, not argued.
- **A judge that could not open the browser** is reported as such; its *Not checked* lines stay in the report.
