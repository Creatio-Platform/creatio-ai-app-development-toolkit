# Home page and dashboard card

Read this card whole before the brief of a home page, a dashboard or an overview (step 1 of *Build a page: the steps* in `SKILL.md`). It says what the brief answers, which clio guides to call before the first `update-page`, and what the check adds for this kind.

## The brief answers

1. **What state of the area the user checks** and what would need them — the page answers it on one screen (*Overview, dashboard and home page* in `page-patterns.md`).
2. **Three bands, top to bottom**, the first two one line high so the work gets the height; the first screen shows the header, the queue strip, the tab captions and the first row of the work tab in full:
   - **the header island**: a greeting by the user's name and one line of what the page covers (*Partner channel: deal registrations, conflicts, marketing funds and rebates*) on the left; on the right, on the same line, the actions in three weights — one filled primary action (what the user creates most), the other create or start actions outlined with their icons, and the links to the user's own lists (*My tasks*, *My partners*) as icon text buttons;
   - **the queue strip**, for someone who decides or approves: one equal island per queue, at most three, each saying left to right the count, what waits said with a verb on one line (*registrations to decide*, *open conflicts*), and at its right edge one outlined button with an icon whose caption names that queue's work (*Review*, *Resolve*), not one caption on every island. Build it from the recipe (clio `page-modification-metric-tiles`, *Queue island*): a transparent indicator, a label and a button on one line, as high as that line, not an indicator's title above its number. The islands share the strip's full width. The count opens the filtered list (the indicator's drill-down). The button opens exactly the records its count counts, or there is no button and the count is the click. A count the user does not act on is a metric, not a queue;
   - **the work area**: a tab container that takes the rest of the page, the work first (*Action center*), the analytics second (*Channel performance*), each tab with an icon.
3. **The work tab**: the metrics that warn (due or overdue, expiring, to review) stacked in a column a quarter wide, each tile as high as its content (*Size from the grid* in `design-judgement.md`); beside them the one or two charts that explain the queues, ending level with the stack, so the stack's compact height sets the charts' height; under that row, the lists the user acts on, one per inner tab with its icon, one tab per queue or metric above, so every number on the page has its list one click away.
4. **The analytics tab**: a metric row across the top, then chart rows (clio `dashboard-and-home-page-layout`).
5. **The metrics**: one line per tile with all seven columns, as on a record page (*Design the metrics first* in `design-judgement.md`); a metric included only because it was available goes. A row over dated data (defined in *Design the metrics first*) is built all of indicators and has a comparison.
6. **The colour of each widget by its meaning** from the app's one map: a problem metric takes a negative or attention colour, a neutral count never does, and the colour stays at zero; a chart that explains a warning metric takes its colour; chart bars stay a medium tone (*Colour or not* in `design-judgement.md`).
7. **Chart sizes** by their data (*Which chart* in `design-judgement.md`), and whether each chart shows a legend or its values on the bars, so that both fit the chart's width; horizontal bars for long category names.
8. **Each list's default sort** and the columns it shows, as on a section list (`page-list.md`).

## A brief that fails question 0

The judge rates a brief line like these a **major** before it opens the page (question 0 in `page-judge.md`); redo the line before the build.

| The brief says | Why it fails | Redo |
|---|---|---|
| "kept: no list" on a home page with numbers | every count and warning metric needs its list one click away | the lists under the work tab's top row, one inner tab per queue or metric (item 3) |
| a queue island whose button opens the whole list, not what its count counts | a control for show: the button does not do what it says | a button that opens the filtered records, or no button and the count is the click (item 2) |
| a metric table without the *Context line* and *Open* columns, or with fewer than seven | the tiles get built with no context and open nothing | all seven columns, each cell filled or saying why (item 5) |
| a most prominent block that does not hold the number the user checks the area for | the page does not answer its question | name that number under *Answer* and put it in the queue strip or the first metric row |

## Call before the first `update-page`

`get-guidance` with these names, right before the build even when read earlier:

- `home-page` — for a home page and its workplace binding;
- `dashboard-and-home-page-layout`;
- `widget-color-and-icon`;
- `chart-widget` and `indicator-widget`;
- `page-modification-metric-tiles` — the queue islands and the tiles with a context line;
- `lookup-colors` — when a chart's series are values of a status-like lookup.

## The check adds

In the check window, the page judge answers these besides its own questions (`page-judge.md`):

- no chart label, legend, tile title or value is cut (`__vcOverflow`, *Measure overflow and clipping* in `visual-check.md`);
- the series of a status-like lookup match its chip colours: Red is not drawn in green;
- every metric tile has its icon and a colour by meaning, kept at zero, and the tiles of a row share one build and one anatomy;
- the header shows one filled button; each queue island has its count, its verb phrase and its button on one line, the caption naming its queue; the count opens its filtered list, and the button opens exactly what the count counts or is not there;
- the first screen shows the header, the queue strip, the tab captions and the first row of the work tab in full;
- each queue island is one line; every metric tile takes the fewest rows of its grid that show it whole, its context line on one line; no metric value is as large as the page title, except on the one tile the brief sets apart; every row spans the full width, by its islands or tiles on a home page and with a neighbouring block, such as a chart, on a dashboard; a chart ends level with the block beside it and has no more height than its bars and labels need;
- a row of indicators over dated data shows a comparison, and a composed row says in the brief why it is composed; *n/a* names the object that has no date column (dated data: *Design the metrics first* in `design-judgement.md`);
- no chart is wider than half its tab for eight categories or fewer without a time axis, or drawn for three numbers or fewer; a count axis shows whole numbers, each once;
- every count and warning metric on the page has its list on the page;
- no chart is drawn in dark navy or full yellow blocks;
- the whole page reads on one screen, or the report says what is below it and why.
