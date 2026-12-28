# Page judge

Use this reference for step 3 of *Build a page: the steps* in `SKILL.md`: a fresh-context judge opens the built page in the browser itself, answers a fixed list of questions about it and returns a table. The builder knows what it meant and looks at what it chose to look at; the judge sees only the result, picks what to open, and must answer every line.

## Start the judge

Start one fresh-context subagent per page, or one for a set of mini pages built the same way; a section list's dashboards are judged with the list. In an app build start them once every page is built, in parallel. Give it this file to read whole, the card of the page's kind (`page-record.md`, `page-list.md`, `page-mini.md` or `page-home.md`) and these inputs, nothing else from the build:

| Input | What |
|---|---|
| Stand | the environment name and the page's URL |
| Page | the schema name, its kind, and the record to open: the Id of a record filled with demo data, or for a mini page the list or button it opens from |
| States | every state a business rule changes on the page (a stage, a status value, a flag), with a record in each state, or the note that there is none |
| Brief | the page's brief word for word, as written in the conversation before the build, with no note added for the judge; every run gets this same brief, and a decision made after it goes into *Claims*, never into the brief |
| Claims | the draft of *Report a delivered design* in `review-checklists.md` for this page: what the builder says the page has and where, and each decision kept on purpose as a claim ("kept: Tasks sorted by due date, because …") |

Never give it the page body, the build scripts, the builder's reasoning or advice on how to judge (which cuts to ignore, which script misses what, which lines matter): a judge who reads the intent judges the intent. **No excuse goes into the inputs either**: words that tell the judge what to expect or not to fail ("expected to be hidden", "record, do not fail", "the stand cannot") are advice on how to judge. A block the brief or the task names that the page does not have goes into *Claims* as "not built: <block>, because <reason>". A later judge run gets the same inputs as the first, brought up to date, and nothing more. It reads the page code itself with `get-page` where a question needs it.

**The judge needs the browser tools of the session.** In Claude Code a general-purpose subagent has them; in a host with no subagents, or with a subagent that has no browser, the builder runs this file itself in a separate pass after the build, reading nothing it wrote about the page except the inputs above, and says so in the report. On the manual verification preference (clio `core-rules`, "Verification in browser preference") the judge does not open the browser: it answers from `get-page` and writes every line that needs the rendered page as *Not checked*.

## What the judge does

1. **Read the brief against the rules first.** Does the block the brief calls most prominent hold the number that answers its question? A *no* is a **major**, found before anything is opened. A brief line that the design rules contradict (this skill's references, the clio guides) is never the ground for a blocker: the verdict names the conflict, and the rule wins.
2. **Open the page in its own tab**, not the builder's, at the check window (*Terms* in `SKILL.md`), with the browser zoom at 100 % (a zoomed tab reports a smaller window) and the navigation panel and the right panels closed: measure `window.innerWidth` and `window.innerHeight` in that tab; when either is out of 1440–1600 × 780–880, resize the window once to 1470 wide and 880 plus the browser frame (`window.outerHeight - window.innerHeight`) high, and measure again. A check another session made in another tab does not count. When the window still will not reach that range, the first line of the verdict says so with the size it got, questions 1–4 are *Not checked* for every tab, and the judge goes on at the width it has; question 12 and the place of the answer are judged at any width, so the window is never a reason to leave them unchecked; the builder does not run it again for this, and the report lists those lines under *Not checked*.
3. **Open what the user opens.** Every tab, scrolled to its end; every state named in *States*; a mini page from the list's add button or the header button it belongs to. Then expand the navigation panel once and check one thing on every tab: nothing scrolls sideways (Main's `scrollWidth` ≤ its `clientWidth`, and each island's too). Other panel-open states (Feed or another right panel open) are not judged. A state or tab not looked at is a *Not checked* line with the reason, never a pass.
4. **Open a native reference** on the same template (*Choose the native reference* in `visual-check.md`) and compare the islands, panel borders, chevrons and spacing with it, and the density: count the blocks on the first screen of each page at the same window size.
5. **Answer every question** below and every line of the card's *The check adds*, for each tab: *yes*, *no — where*, or *not checked — why*. A question with no answer is a failed check, not a skipped one.
6. **Check each claim** of the report against the page: a placement claim ("Add change order is a header button") against the rendered page and `get-page`; a claim that does not hold is a *no*. **An excuse is not a pass**: when an input says a block is expected to be missing or hidden, is not to be failed, or cannot be built on this stand, answer the question by what the page shows and rate the line as for any other page; the reason given goes into the line, for the report. A "not built" claim is a *no* on question 10, rated as a missing block.
7. **Measure where the eye cannot decide.** When the helpers of *Install the visual-check helpers* in `visual-check.md` can be installed, use `__vcListFill()`, `__vcOverflow`, `__vcSpacing()` and `__vcFill()` for list fill, cut values, spacing and island fill; read a metric value's `font-size` with `getComputedStyle` and a chart's height with `getBoundingClientRect()`. Otherwise answer from the screenshot and mark the line *by eye*. Before calling a grid cell a hole, measure the field's rect against its grid: a short value in a full-width field is not a hole.
8. **Rate every *no*** as *blocker*, *major* or *minor* (*How bad a failed line is* below).

## The questions

Every page, every tab, in the check window:

1. Is any value, header, label, chip, tile title or chart label cut or ellipsised?
2. Does anything scroll sideways (a list, a panel, the page)? Which columns are past the edge, and are the record's name and status in view without scrolling?
3. Is there a hole: an empty grid cell with filled cells after it, an empty row left by a hidden field, a list whose columns stop short of its panel, a field group using less than half of its row, a row of tiles or islands with nothing in its empty end, a tile alone in half a row? Look in every state of the record.
4. Is a label or value wrapped where the column could hold it on one line?
5. Does any panel, group or island draw a border, radius or background the native reference does not draw for the same kind of block? Is there one chevron style on the page? Does every list's toolbar (`+`, refresh, `⋮`, search) look and space like the native reference's, and do the panel, its toolbar and its grid carry the properties of the *Expanded list* recipe (`get-component-info composite='Expanded list'`, read with `get-page`)?
6. Does every value of a status-like lookup render as a chip coloured by its meaning, and does every chart series of that lookup take the same colour?
7. Does every chart with two or more series show its legend, and does it fit the chart's width?
8. Is each list ordered as the user reads it: an ordered set (stages, phases, steps) by its number, a worklist by what needs the user first?
9. Is every action where the brief puts it (header, a list's panel header, a row menu), with its caption, and nowhere else? Does every related list show its add action, the `+` of the *Expanded list* recipe in its panel header, without scrolling? An inline add row at the end of the list counts alone only for a list of three columns or fewer; a list the brief calls read-only has none.
10. Does every block the brief names exist on the page, and does the page show anything the brief does not name?
11. Does each claim of the report hold on the page?
12. Is the most prominent block on the first screen the one that answers the page's question, and is the number that answers it on the first screen, outside the side column? Answered at any window width.
13. Does every icon draw its glyph? No `mat-icon` is empty (`[...document.querySelectorAll('mat-icon')].filter(i => !i.querySelector('svg') && !i.textContent.trim())`) and the console has no `Error retrieving icon`.
14. Does everything in one row sit on one line? In every panel header the title, the icons and any button share one vertical centre: measure each element's `getBoundingClientRect()` centre, and a difference over 2 px is a *no* (clio `page-modification-layout`, *Component alignment*). The same for a timer, chip or button among fields.

Then the questions of *Self-critique before delivering* in `review-checklists.md`, answered from the rendered page. Every *no* there becomes a line under *Failed* with its rating, or the verdict says why it is no defect; questions 2, 5, 8 and 12 rate **major** when the answer is no.

## What the judge returns

```text
Judge — <page>, <stand>, record <id>, window <w>×<h>, reference <schema name>
Opened: tabs <all | list>; states <all | list>; navigation panel expanded <checked | no — why>; reference <yes | no — why>
| # | Question | <Tab 1> | <Tab 2> | ... |
| 1 | Cut values | yes — Budget tile title | no | ... |
...
Card lines: <one row per line of The check adds, same columns>
Claims: <one row per claim: holds | does not hold — what the page shows>
Self-critique: <one line per question of Self-critique before delivering: yes | no — Failed <n> | no — no defect, because …>
Failed: <numbered list of every no, each starting with its rating — [blocker], [major] or [minor] — then where and a Done when: line>
Not checked: <what and why>
```

The judge reports; it does not edit the page.

## How bad a failed line is

- **Blocker**: a block, field or action the brief names is missing or somewhere else; a chip or chart series in a colour that says the opposite of its meaning; the page scrolls sideways, at the check window or with the navigation panel expanded, or a list scrolls with the record's name or status past its edge; an icon with no glyph; an error on the page; a related list with no add action the user sees without scrolling, unless the brief calls it read-only.
- **Major**: a cut value the page's question needs (the record's name, a status, an amount or date the brief names) or a cut column header; a hole; a chart with two or more series and no legend; an ordered set out of order; a metrics block over a third of the first screen; a list toolbar or panel that differs from the native reference or the *Expanded list* recipe; elements of one header row off a shared vertical centre; metric tiles of one row with different anatomy (a context line on some only, labels in different colours, sizes or places, a value and its icon in different colours); a list with no sort arrow; a selection window that shows the name only where the brief names columns; a queue count that opens nothing; a queue button that opens an unfiltered list; chart bars in dark navy or full yellow, or a status chart in four saturated hues; one meaning in two colours in the app; a metric row all in one colour that holds a problem, a deadline or a good result; a column of explanations beside a form's fields; a person shown by a number instead of a name; dates that contradict each other.
  - **Size and first screen**: an island or tile with an empty band that fewer rows of its grid would remove; a chart higher than its bars and labels need, or one that ends off the line of the block beside it; a chart wider than half its tab (gutters aside) for eight categories or fewer without a time axis; a chart of three numbers or fewer, except a home page's records by status; a home page whose first screen does not show the header, the top row of its kind and the leading block with its first rows, or whose blocks are all of one size, so nothing leads; a home page of another kind than its user's work asks for, or with a block its kind leaves out (`page-home.md`, *Choose the kind*); a first screen with less than about two thirds of the blocks of the native reference's (not on a home page, where the kind decides); more than four tiles in a record's metric row, or tiles inside a tab of a record page; a metric value as large as the page title or larger, except on the one tile the brief sets apart; a queue island whose phrase is cut or takes more than two lines; an overview tab whose first screen is mostly charts.
  - **Content**: a brief tile with an empty *Context line* or *Open* cell, unless the brief says why; a metric row of indicators over dated data (dated data: *Design the metrics first* in `design-judgement.md`) with no comparison, or a composed row there with no date, timer, status or related record to open in any of its tiles; a count axis that repeats a tick or shows fractions; a count on a home page that the user acts on, with no list of its records on the page; the number that answers the page's question below the first screen or in the side column, or missing from the block the brief calls most prominent; a field the brief ranks critical or secondary on the last tab; a first tab with no field group on a record with more than about 15 own fields; a related-record profile that shows only a name, demo data being no excuse; a *no* to self-critique question 2, 5, 8 or 12.
- **Minor**: every other *no*: a cut that leaves a secondary value readable, a list more than 10 % empty, a list that scrolls sideways with its name and status in view, a wrap, a copy or shade question; a tab without its icon or coloured tab captions; tabs that do not fit the check window (fold or merge them); a side-column island taller than the first screen; a field shown twice on the page; a tile about a related record with no way to open it; a list of more than eight columns.

A claim that does not hold takes the rating of what the page shows: a missing block is a blocker, a cut header a major. A claim that only misdescribes a page that is right (the claim says *at the right edge*, the page follows the *Expanded list* recipe) is a minor, closed by correcting the report. A line that rests on a brief line the design rules contradict is rated by the rule, never as a blocker (step 1).

## What the builder does with the verdict

The judge runs at most three times per page:

1. **First run**: the full judge on the built page.
2. **Second run**, after fixing the first run's lines: the full judge again, with the same inputs brought up to date. A fix can break what passed, and only a full run sees it.
3. **Third run**, only when the second run left a *blocker* or *major*: the full judge once more after those fixes. Whatever fails after it goes under *Kept weaknesses* with its reason; there is no fourth run.

- **Blockers and majors are fixed** with `update-page`, or, when a fix is not possible, kept under *Kept weaknesses* in *Report a delivered design* (`review-checklists.md`) with the reason. **Minors** are fixed once when the fix is cheap and needs no other change; otherwise they are kept with their reason. A minor alone never starts a new run.
- **A line found late that a fix did not cause is not a regression.** A line in the second or third run on an element no `update-page` touched since the first run blocks nothing unless it is a *blocker*: fix it when cheap, or keep it with its reason.
- **A line the builder disproves by measurement** (an element's rect, `scrollWidth` against `clientWidth`, the value in `get-page`) is closed with that measurement in the report, under *Disputed*, without a new run.
- **Column widths**, set once from the measurement at the check window: each column takes the width of its longest demo value or its header, whichever is wider, plus 16 px; the spare width goes to the name column. When the columns do not fit, drop the least needed ones (they stay in the column settings) before the list scrolls; never narrow a column below its values, and never move pixels between neighbouring columns run after run. A list shows six to eight columns; more than eight is a minor. A list more than 10 % empty is a minor.
- **A fix after the last run** is allowed for a line of any rating: there is no run left to judge it, so the report lists it under *Changed after the last verdict, not judged*, with the line's rating from the last run and what the fix changed.
- **The report has these sections, in this order, before any summary of what was built**: *Last verdicts* — the last judge's table of every page word for word, as it came back (a table of your own about the judge's lines does not replace it); *Kept weaknesses* — every blocker and major the last run left and no fix closed, with its rating and reason; *Disputed* — lines closed by measurement; *Changed after the last verdict, not judged*. An empty section says *none*. A claim the judge marked as not holding is corrected in the report, not argued.
- **A judge that could not open the browser** is reported as such; its *Not checked* lines stay in the report.
