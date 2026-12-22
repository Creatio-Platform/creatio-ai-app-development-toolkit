# Home page and dashboard card

Read this card whole before the brief of a home page, a dashboard or an overview (step 1 of *Build a page: the steps* in `SKILL.md`). It says what the brief answers, which clio guides to call before the first `update-page`, and what the check adds for this kind.

## The brief answers

1. **What state of the area the user checks** and what would need them — the page answers it on one screen (*Overview, dashboard and home page* in `page-patterns.md`).
2. **Three bands, top to bottom**, the first two one line high so the work gets the height:
   - **the header island**: a greeting by the user's name and one line of what the page covers (*Partner channel: deal registrations, conflicts, marketing funds and rebates*) on the left; on the right, on the same line, the actions in three weights — one filled primary action (what the user creates most), the other create or start actions outlined with their icons, and the links to the user's own lists (*My tasks*, *My partners*) as icon text buttons;
   - **the queue strip**, for someone who decides or approves: one equal island per queue, at most three, each saying left to right the count, what waits said with a verb (*registrations to decide*, *open conflicts*), and at its right edge one outlined button with an icon (*Review*, *Resolve*). The count opens the filtered list (the indicator's drill-down); the button opens the queue's page, since no request opens a section list with a filter (clio `page-modification-metric-tiles`); a count the user does not act on is a metric, not a queue;
   - **the work area**: a tab container that takes the rest of the page, the work first (*Action center*), the analytics second (*Channel performance*), each tab with an icon.
3. **The work tab**: the metrics that warn (due or overdue, expiring, to review) stacked in a column a quarter wide, beside them the one or two charts that explain the queues, ending level with the stack; under that row, the lists the user acts on, one per inner tab with its icon, one tab per queue or metric above, so every number on the page has its list one click away.
4. **The analytics tab**: a metric row across the top, then chart rows (clio `dashboard-and-home-page-layout`).
5. **The metrics**: one line per tile, as on a record page (*Design the metrics first* in `design-judgement.md`); a metric included only because it was available goes.
6. **The colour of each widget by its meaning** from the app's one map: a problem metric takes a negative or attention colour, a neutral count never does; a chart that explains a warning metric takes its colour; chart bars stay a medium tone (*Colour or not* in `design-judgement.md`).
7. **Chart sizes** and whether each chart shows a legend or its values on the bars, so that both fit the chart's width; horizontal bars for long category names.
8. **Each list's default sort** and the columns it shows, as on a section list (`page-list.md`).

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
- every metric tile has its icon and a colour by meaning, and the tiles of a row share one anatomy;
- the header shows one filled button; each queue island has its count, its phrase and its button on one line; the count opens its filtered list;
- every count and warning metric on the page has its list on the page;
- no chart is drawn in dark navy or full yellow blocks;
- the whole page reads on one screen, or the report says what is below it and why.
