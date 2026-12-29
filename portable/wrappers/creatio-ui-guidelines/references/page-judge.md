# Page judge

Use this reference for step 3 of *Build a page: the steps* in `SKILL.md`: a fresh-context judge opens the built page in the browser itself, answers a fixed list of questions about it and returns a table. The builder knows what it meant and looks at what it chose to look at; the judge sees only the result, picks what to open, and must answer every line.

## Question 0 before the build

A brief that misses its question costs a rebuild when the judge finds it on the built page. So before the first `create-page`, start one fresh-context subagent for all the briefs of the build. Give it this file, the cards of the pages' kinds, the task text and the briefs word for word, nothing else. It opens no browser, answers step 1 of *What the judge does* for each brief and returns one line per page: `Question 0: pass` or `Question 0: fail — <what the brief misses>`. A fix it suggests stays inside the kind the brief names: it never adds a block that kind leaves out.

- **A fail is fixed in the brief**, and the corrected briefs are checked once more. What still fails then goes to the person or orchestrator that runs the build as an `open` line, before the build; there is no third check.
- **This check is not one of the page's three runs.** The judge of the built page answers question 0 again, on the corrected brief.
- **No subagents in the host** → answer step 1 yourself in a separate pass, line by line, and say so in the report.

## Start the judge

Start one fresh-context subagent per page, or one for a set of mini pages built the same way; a section list's dashboards are judged with the list. In an app build start them once every page is built, in parallel. Give it this file to read whole, the card of the page's kind (`page-record.md`, `page-list.md`, `page-mini.md` or `page-home.md`) and these inputs, nothing else from the build:

| Input | What |
|---|---|
| Stand | the environment name and the page's URL |
| Page | the schema name, its kind, and the record to open: the Id of a record filled with demo data, or for a mini page the list or button it opens from |
| States | every state a business rule changes on the page (a stage, a status value, a flag), with a record in each state, or the note that there is none |
| Brief | the page's brief word for word, as written in the conversation before the build, with no note added for the judge; every run gets this same brief, and a decision made after it goes into *Claims*, never into the brief. Save it to a file when question 0 before the build is closed, and give every run that file: a metric table or colour rewritten to match the built page hides the departure from the judge |
| Colour map | the app's one map of meaning, colour and icon, from the app brief (*Colour or not* in `design-judgement.md`) |
| Claims | the draft of *Report a delivered design* in `review-checklists.md` for this page, one numbered claim per line, each with its status (*Claim statuses* below): what the builder says the page has and where (`placement`), and each departure from the brief or a rule — a brief opt-out, a block not built, a judge line kept after the last run — with the status the builder may give it ("C4 [open] kept: Tasks sorted by due date, because …") |

Never give it the page body, the build scripts, the builder's reasoning or advice on how to judge (which cuts to ignore, which script misses what, which lines matter): a judge who reads the intent judges the intent. **No excuse goes into the inputs either**: words that tell the judge what to expect or not to fail ("expected to be hidden", "record, do not fail", "the stand cannot") are advice on how to judge. A block the brief or the task names that the page does not have goes into *Claims* as "C<n> [open | platform: <evidence> | decided: "<the user's words>"] not built: <block>, because <reason>". A later judge run gets the same inputs as the first, the claims brought up to date, and nothing more. It reads the page code itself with `get-page` where a question needs it.

### Claim statuses

Every departure carries one status; a claim that only says where something is takes `placement`.

| Status | Meaning | Who sets it |
|---|---|---|
| `decided` | the user accepted the departure; the claim quotes the user's words | the builder, only with the quote — never on its own judgement |
| `delegated` | someone the user handed the decision to made it: the orchestrator of the run, or the builder where the user's words hand it such decisions; the claim names who decided and quotes the words that hand it over: `[delegated: the orchestrator, on "<the user's words>"]`. A task that only says what to build hands over nothing | the builder, only with both |
| `platform` | Creatio cannot do it; the claim names the limit and its evidence: the same finding on the native reference (its schema name), or the limit quoted from `get-component-info` or a clio guide by name. The size of a block is never `platform`: the reference being as tall shows its style, not a limit, and the rows of the grid can be changed | the builder, with the evidence |
| `conflict` | a line of the builder's own brief and a design rule disagree; the page follows the rule, and the claim names both: "brief line <X> conflicts with <rule, file>; the page follows the rule" | the judge, instead of rating a line against the rule; the builder, when it corrects a brief line |
| `open` | nobody has decided | anyone; every departure without one of the four above |

- **A claim keeps its number through the runs of a page.** A new claim takes the next free number. An `open` claim comes back in the next run under its own number, as `open`, or closed by `decided`, `delegated`, `platform` or `conflict` with what each needs. It becomes `placement` only when the page changed: `C5 [placement: was open, fixed: Import is in the header menu] holds`, or when a quoted line of the brief asks for what the page shows: `C5 [placement: was open, the brief says "import in the menu"] holds`. `verdict-lint.js --runs` rejects an open claim that disappears or turns into `placement` without either

- **Demo data is never `platform`.** The builder creates it, so a block that reads poorly because of its data (a profile with a name only, six chart bars of 1) is rated as on any page; the builder fills the record and the chart data so the block reads as on the reference.
- **A platform limit excuses only the part it names.** "A timer cannot be an indicator widget" explains the component, not its grey label, its size or its place beside the other tiles: what the builder can still set is rated as on any page.
- **A recipe that states a limit is evidence for the limit, not a licence for a control for show**: when the limit stops a control from doing what it says (a button that cannot open what its count counts), the control goes.
- **A brief line that carries the user's words is not the builder's to correct.** When it contradicts a design rule, the user's decision comes first (*When rules collide*, rule 1, in `SKILL.md`): the claim is `open` and goes to the person.

**The judge needs the browser tools of the session.** In Claude Code a general-purpose subagent has them; in a host with no subagents, or with a subagent that has no browser, the builder runs this file itself in a separate pass after the build, reading nothing it wrote about the page except the inputs above, and says so in the report. On the manual verification preference (clio `core-rules`, "Verification in browser preference") the judge does not open the browser: it answers from `get-page` and writes every line that needs the rendered page as *Not checked*.

## What the judge does

1. **Question 0: does the brief answer its question?** Read the brief against the rules and the card before anything is opened:
   - the block the brief calls most prominent answers the page's question on the first screen, and holds the number when a number answers it (*Answer* in the brief);
   - on a record page the brief names where the metrics stand with a reason of this page, or says why it has none (*Where the metrics stand* in `design-judgement.md`); the metric table is asked only of a page with metrics;
   - the brief says what makes the page this record's page (*Signature*);
   - the metric table has all seven columns, each cell filled or saying why;
   - no line of the brief matches a line of the card's *A brief that fails question 0*;
   - every sentence of the task's business goal maps to a block (the brief's *Read back*).

   A *fail* is a **major**, rated before the page and written as the `Question 0:` line of the verdict. A brief line that a design rule contradicts (this skill's references, the clio guides) is never the ground for a failed line against the page: the judge writes it as a `conflict` claim (*Claim statuses*), and the page is judged by the rule.
2. **Open the page in its own tab**, not the builder's, at the check window (*Terms* in `SKILL.md`), with the browser zoom at 100 % and the navigation panel and the right panels closed. Measure in that tab: `({w: innerWidth, h: innerHeight, zoom: Math.round(outerWidth / innerWidth * 100)})`. A zoom other than 100 % (a zoomed tab reports a smaller window) is reset with Ctrl/Cmd+0 and measured again. When the width or height is out of 1440–1600 × 780–880, resize the window once to 1470 wide and 880 plus the browser frame (`window.outerHeight - window.innerHeight`) high, and measure again. A check another session made in another tab does not count. The last measurement is the verdict's `Window:` line, never a size the judge was told. When the window still will not reach that range, the judge answers every question at the window it has, questions 1–4 and 12 included: **the window is never a reason for *not checked***. The floor is 720 px of height: under it the judge does not judge. It takes the browser out of full screen (there `outerHeight` equals `innerHeight` and a resize changes nothing), or sets the viewport size through the browser tool, and measures again; still under 720 px → it returns no verdict and asks for a taller window, and that is not a run. A line found below the check window stands until the builder disproves it by measurement at the check window (*Disputed*).
3. **Open what the user opens.** Every tab, scrolled to its end; every state named in *States*; a mini page from the list's add button or the header button it belongs to. Then expand the navigation panel once and check one thing on every tab: nothing scrolls sideways (Main's `scrollWidth` ≤ its `clientWidth`, and each island's too). Other panel-open states (Feed or another right panel open) are not judged. A state or tab not looked at is a *Not checked* line with the reason, never a pass.
4. **Open a native reference** on the same template (*Choose the native reference* in `visual-check.md`) and compare the islands, panel borders, chevrons and spacing with it, and the density: count the blocks on the first screen of each page at the same window size. The reference shows style, never a size to reach: a tile as tall as the reference's is still too tall when fewer rows of its grid show it whole. On a page added to an existing app, the app's own pages say where its metrics stand (*The consistency guard* in `design-judgement.md`): never ask to move them to the place a card names for a new app.
5. **Answer every question** below and every line of the card's *The check adds*, one row per line, its words copied and not shortened (a check left out of the row is a check not made), for each tab: *pass*, *fail — where — F<n>* (the number of its line under *Failed*), *not checked — why*, or *n/a — why*. A question with no answer is a failed check, not a skipped one; *partly*, *mostly* and *weak* are a *fail*.
6. **Check each claim** of the report against the page: a placement claim ("Add change order is a header button") against the rendered page and `get-page`; a claim that does not hold is a *fail*. Then check its status (*Claim statuses*). **An excuse is not a pass**: when an input says a block is expected to be missing or hidden, is not to be failed, or cannot be built on this stand, answer the question by what the page shows and rate the line as for any other page; the reason given goes into the line, for the report. An excuse is accepted only as `platform` with its evidence, which the judge checks: the same finding on the reference it opened, or the limit in `get-component-info` or the named guide. A `platform` claim without that evidence, or about demo data, keeps the rating of what the page shows, and the judge writes it as `open`. A "not built" claim is a *fail* on question 10, rated as a missing block, whatever its status.
7. **Measure where the eye cannot decide.** When the helpers of *Install the visual-check helpers* in `visual-check.md` can be installed, use `__vcListFill()`, `__vcOverflow`, `__vcSpacing()` and `__vcFill()` for list fill, cut values, spacing and island fill; read a container's rows from its `rows` in `get-page`, and settle a doubt about two blocks by comparing them (`getBoundingClientRect()`, `font-size` against the page title's). Otherwise answer from the screenshot and mark the line *by eye*. Before calling a grid cell a hole, measure the field's rect against its grid: a short value in a full-width field is not a hole.
8. **Rate every *fail*** as *blocker*, *major* or *minor* (*How bad a failed line is* below).
9. **Lint the verdict** as the last step: save the script of `verdict-lint.md` as its *Save the script* says and run `node verdict-lint.js <file>` on the verdict text. A *REJECTED* verdict is not returned: complete the lines it names, from the page, and lint again. Return the verdict with the linter's last line under it.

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
12. Is the most prominent block on the first screen the one that answers the page's question, and is the number that answers it whole on the first screen? The metrics stand where the brief puts them, a row above the tabs or an island in the side column: the side column alone is never a *fail*, and never ask to move metrics that are whole on the first screen. Answered at any window width.
13. Does every icon draw its glyph? No `mat-icon` is empty (`[...document.querySelectorAll('mat-icon')].filter(i => !i.querySelector('svg') && !i.textContent.trim())`) and the console has no `Error retrieving icon`.
14. Does everything in one row sit on one line? In every panel header the title, the icons and any button share one vertical centre: measure each element's `getBoundingClientRect()` centre, and a difference over 2 px is a *no* (clio `page-modification-layout`, *Component alignment*). The same for a timer, chip or button among fields.

15. Seen as a whole, is the page composed? Look at the first screen of every tab and state from a distance: one block leads, and it is the one the user needs in this state; columns beside each other carry comparable weight (no column of plain text beside a column of fields, no half of the page empty while the other half scrolls); the rows of a form keep one step. Then compare the sizes, each a yes or a no, by eye and against the grid the block sits in (*Size from the grid* in `design-judgement.md`), never against a fixed number of pixels:
    - Would any island or chart still show whole in fewer rows of its own grid? Then it is too tall (tiles: question 17).
    - Do blocks side by side have one height, or end on one line?
    - Is every metric value quieter than the page title, except the one tile the brief sets apart?
    - Does the biggest block hold what matters most here, rather than a single number or a chart of a few bars?

    One wrong answer is a *fail* of this question: name the block and the answer. "A bit large, but acceptable" is a *fail*. A page can pass every other question and fail this one.
16. Do the rows of the page share their two outer edges? Measure the left and the right edge (`getBoundingClientRect()`) of what is drawn in each row: the first and the last tile of the metric row, the stage bar, the tab strip, a list's white card, the first and the last island or chart of a row; and inside a tab, its panels. Compare the rows with each other, never with a fixed number. A difference over 2 px on either side is a *fail*, and so is a strip of tabs with its list as a separate, narrower card under it. Write the measured edges in the cell, *pass* too: `pass — tiles 73–1445, tabs 73–1445, list 73–1445`.
17. Is every metric tile as high as its own content? Look at each tile alone, not at the row. For each measure the free space above its title and under its last line, and write the tile's height and both numbers: `pass — Overdue 80 px, 12/12; Paid 80 px, 12/14`. An empty band that shorter rows would remove is a *fail* even when a neighbour with a comparison needs the height; the rows grow with their content instead (clio `dashboard-and-home-page-layout`, *Metric tile size*). Measure the band between the title and the value as well: a widget stretched over too many rows keeps its first and last line at the edges and hides the empty space between them. The tile to aim for is about 80 px on a record page, a home page and a dashboard; 100 px or more is a *fail*, also when the native reference is as tall, because the rows of the grid can be changed. A last line pressed to the tile's bottom edge, clearly closer to it than the title is to the top, is a *fail* too, except the comparison of an indicator widget, which the widget itself places near the edge at any height. The tiles of a section list's dashboards are measured the same way, dashboard by dashboard. *n/a* only on a tab with no metric tile.

Then the questions of *Self-critique before delivering* in `review-checklists.md`, answered from the rendered page with *yes* or *no*; anything short of *yes* is a *no*. Every *no* becomes a line under *Failed* with its rating, or the verdict says why it is no defect ("no defect, because …"). **Questions 2, 5, 8 and 12 never take "no defect, because"**: a *no* there is always a Failed line, rated **major**.

## What the judge returns

The verdict follows this grammar line for line, so that the script of `verdict-lint.md` can check it:

```text
Judge — <page>, <stand>, record <id>, reference <schema name>
Window: <innerWidth>×<innerHeight>, zoom <n> %
Opened: tabs <all | list>; states <all | list>; navigation panel expanded <checked | no — why>; reference <yes | no — why>
Question 0: <pass | fail — what the brief misses — F<n>>
| # | Question | <Tab 1> | <Tab 2> | ... |
|---|---|---|---|---|
| 1 | Cut values | fail — Budget tile title — F3 | pass | ... |
... one row for each of questions 1–17; 16 and 17 with their measurements, `pass` too
Card lines:
| # | Line | <Tab 1> | <Tab 2> | ... |
|---|---|---|---|---|
| L1 | Related list + in its panel header | pass | n/a — no list | ... |
... one row per line of The check adds
Claims:
C1 [placement] holds
C2 [platform: same cut on the reference Tasks_FormPage] holds
C3 [open] does not hold — the island shows the name only — F5
C4 [conflict: brief "KPI row in the first tab" vs page-record.md, The brief answers, 8] holds
Self-critique:
S1 yes
S2 no — F4
S3 no — no defect, because <reason>
... one line for each of S1–S14
Failed:
1. [blocker | major | minor] <where> — <what>. Done when: <observable end state>
Not checked: <none | what and why>
verdict-lint: ACCEPTED — <b> blockers, <m> majors, <n> minors
```

- **Questions 16 and 17 carry numbers**: a `pass` without the measured edges or heights is not an answer.
- **Every answer cell** is `pass`, `fail — <where> — F<n>`, `not checked — <why>` or `n/a — <why>`; every tab has a cell in every row.
- **Every `F<n>`** names a line under *Failed*; a *fail*, a self-critique *no* without "no defect, because …" and a claim that does not hold each name one.
- **Every claim** is one line `C<n> [<status>] holds | does not hold — …`, its status one of *Claim statuses*: `decided` with the user's words in quotes, `delegated` with who decided and the quoted words that hand it over, `platform` with its evidence, `conflict` with the rule it follows, `open`, or `placement`.
- **Every Failed line** starts with its rating and has a `Done when:` part. It names an end state the design rules allow, never a remedy that breaks another rule: a hole beside a chart is done when the row holds a second block next to the chart, never when the chart spans the row. It asks for one end state, not a choice that includes a defect: never a half-empty row, a narrower island, one colour for all metrics, or a number the record's state has made pointless. A metric's colour is judged by the colour map, at zero too: never ask for a neutral colour because the count is 0.
- **Section headings and the order of the lines are as above**; a section with nothing in it says `none`.

The judge reports; it does not edit the page.

## How bad a failed line is

- **Blocker**: a block, field or action the brief names is missing or somewhere else; a chip or chart series in a colour that says the opposite of its meaning; the page scrolls sideways, at the check window or with the navigation panel expanded, or a list scrolls with the record's name or status past its edge; an icon with no glyph; an error on the page; a related list with no add action the user sees without scrolling, unless the brief calls it read-only.
- **Major**: a cut value the page's question needs (the record's name, a status, an amount or date the brief names) or a cut column header; a hole; a chart with two or more series and no legend; an ordered set out of order; a metrics block over a third of the first screen; a list toolbar or panel that differs from the native reference or the *Expanded list* recipe; elements of one header row off a shared vertical centre; a page that is not composed (question 15); metric tiles of one row with different anatomy (a context line on some only, labels in different colours, sizes or places, a value and its icon in different colours); a list with no sort arrow; a selection window that shows the name only where the brief names columns; a queue count that opens nothing; a queue button that opens an unfiltered list; chart bars in dark navy or full yellow, or a status chart in four saturated hues; one meaning in two colours in the app; a metric row all in one colour that holds a problem, a deadline or a good result; a column of explanations beside a form's fields; a person shown by a number instead of a name; dates that contradict each other.
  - **Size and first screen**: rows of one page that end on different lines (question 16); a tile with an empty band, or with its last line pressed to the bottom edge (question 17); an island with an empty band that fewer rows of its grid would remove; a chart higher than its bars and labels need, or one that ends off the line of the block beside it; a chart wider than half its tab (gutters aside) for eight categories or fewer without a time axis; a chart of three numbers or fewer, except a home page's records by status; a home page whose first screen does not show the header, the top row of its kind and the leading block with its first rows, or whose blocks are all of one size, so nothing leads; a home page of another kind than its user's work asks for, or with a block its kind leaves out (`page-home.md`, *Choose the kind*); a first screen with less than about two thirds of the blocks of the native reference's (not on a home page, where the kind decides); more than four metric tiles on a record page, in the row or in the side column, or tiles inside a tab of it, or in both places; a side-column metrics island that is not whole on the first screen; a metric value as large as the page title or larger, except on the one tile the brief sets apart; a queue island whose phrase is cut or takes more than two lines; an overview tab whose first screen is mostly charts.
  - **Content**: a brief tile with an empty *Context line* or *Open* cell, unless the brief says why; a metric row of indicators over dated data (dated data: *Design the metrics first* in `design-judgement.md`) with no comparison; a number shown by a composed tile instead of an indicator widget, or a tile text put together by a converter or handler of the page (read the tile's `type` and `caption` in `get-page`), except in a part the app already had; a count axis that repeats a tick or shows fractions; a count on a home page that the user acts on, with no list of its records on the page; the number that answers the page's question below the first screen, or missing from the block the brief calls most prominent; a field the brief ranks critical or secondary on the last tab; a first tab with no field group on a record with more than about 15 own fields; a related-record profile that shows only a name, demo data being no excuse; a *no* to self-critique question 2, 5, 8 or 12.
- **Minor**: every other *fail*: a cut that leaves a secondary value readable, a list more than 10 % empty, a list that scrolls sideways with its name and status in view, a wrap, a copy or shade question; a tab without its icon or coloured tab captions; tabs that do not fit the check window (fold or merge them); a side-column island taller than the first screen; a field shown twice on the page; a tile about a related record with no way to open it; a list of more than eight columns.

A claim that does not hold takes the rating of what the page shows: a missing block is a blocker, a cut header a major. A claim that only misdescribes a page that is right (the claim says *at the right edge*, the page follows the *Expanded list* recipe) is a minor, closed by correcting the report. A line that rests on a brief line the design rules contradict is not rated against the page: it is a `conflict` claim, and the page is judged by the rule (step 1). A `platform` claim without its evidence, or about demo data, takes the rating of what the page shows.

## What the builder does with the verdict

**Lint it first.** Run the script of `verdict-lint.md` on the verdict as it came back, before fixing anything. A *REJECTED* verdict is not a verdict: send it back to the same judge with the linter's lines, or start a new judge run; it does not count as a run.

The judge runs at most three times per page:

1. **First run**: the full judge on the built page.
2. **Second run**, after fixing the first run's lines: the full judge again, with the same brief and the claims brought up to date. A fix can break what passed, and only a full run sees it.
3. **Third run**, only when the second run left a *blocker* or *major*: the full judge once more after those fixes. Whatever fails after it goes under *Kept weaknesses* with its reason; there is no fourth run.

**Prove the runs before you deliver.** Save each accepted verdict to a file and run `node verdict-lint.js --runs <run 1> [<run 2> [<run 3>]]` for every page. *RUN OWED* means the last verdict left a blocker or major and a run is still left: fix and judge again, do not deliver. A line you did not fix, kept or disputed, is named with `--closed <F numbers>`, for example `--closed 2,5`, and stands in the report under *Kept weaknesses* or *Disputed*; a line you fixed is never closed this way. *REJECTED* is not a new run: it names a claim or a verdict that is incomplete, so correct your claim line, have the same judge confirm it, and run the check again.

- **Blockers and majors are fixed** with `update-page`, or, when a fix is not possible, kept under *Kept weaknesses* in *Report a delivered design* (`review-checklists.md`) with the reason and a status (*Claim statuses*). **A kept blocker or major is `open`** unless the user decided it (`decided`, their words quoted), someone they handed it to did (`delegated`) or the platform cannot do it (`platform`, with its evidence); the builder never closes it alone. **An `open` deviation stops the work**: the builder asks the person or the orchestrator that runs the build (in a test round, the test orchestrator), and does not deliver the page until they decide. **Minors** are fixed once when the fix is cheap and needs no other change; otherwise they are kept with their reason. A minor alone never starts a new run.
- **A `conflict` line is closed by the brief, never by the page.** The page stays as the rule says; the brief stays word for word as the judge's input, and the correction goes into *Claims*: "C<n> [conflict: brief line <X> vs <rule>] …; the page follows the rule". A later judge reads the claim and does not fail the page for it.
- **A line found late that a fix did not cause is not a regression.** A line in the second or third run on an element no `update-page` touched since the first run blocks nothing unless it is a *blocker*: fix it when cheap, or keep it with its reason.
- **A line the builder disproves by measurement** (an element's rect, `scrollWidth` against `clientWidth`, the value in `get-page`) is closed with that measurement in the report, under *Disputed*, without a new run.
- **Column widths**, set once from the measurement at the check window: each column takes the width of its longest demo value or its header, whichever is wider, plus 16 px; the spare width goes to the name column. When the columns do not fit, drop the least needed ones (they stay in the column settings) before the list scrolls; never narrow a column below its values, and never move pixels between neighbouring columns run after run. A list shows six to eight columns; more than eight is a minor. A list more than 10 % empty is a minor.
- **A fix after the last run** is allowed for a line of any rating, and is measured once, not judged. Run `__vcOverflow('ours')`, `__vcListFill()` and `__vcFill()` (`visual-check.md`) on the tab before the fix and again after it, and compare the changed block and the blocks that share its row or list. **A new cut, an emptier list or an island that fell under half full → undo that fix** and put its line back under *Kept weaknesses* with its reason and status. Do not fix the fix, look for new findings or start another run. The report lists every fix that stayed under *Changed after the last verdict, not judged*, with the line's rating from the last run, what the fix changed and the measurement before and after.
- **The report has these sections, in this order, before any summary of what was built**: *Judge runs* — for every page, the output of `verdict-lint.js --runs` word for word; *Last verdicts* — the last judge's table of every page word for word, as it came back (a table of your own about the judge's lines does not replace it); *Kept weaknesses* — every blocker and major the last run left and no fix closed, with its rating, reason and status, the `platform` lines apart with their evidence; *Decided for you, waiting for your word* — every `delegated` claim, who decided it and what changes if the user says no; *Disputed* — lines closed by measurement; *Changed after the last verdict, not judged*. An empty section says *none*. A claim the judge marked as not holding is corrected in the report, not argued.
- **A judge that could not open the browser** is reported as such; its *Not checked* lines stay in the report.
