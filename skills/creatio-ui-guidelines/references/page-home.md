# Home page and dashboard card

Read this card whole before the brief of a home page, a dashboard or an overview (step 1 of *Build a page: the steps* in `SKILL.md`). It says what the brief answers, which clio guides to call before the first `update-page`, and what the check adds for this kind.

## The brief answers

1. **What state of the area the user checks** and what would need them — the page answers it on one screen (*Overview, dashboard and home page* in `page-patterns.md`).
2. **The question each widget answers**; a metric included only because it was available goes (*Which chart* in `design-judgement.md`).
3. **The order**: the metrics first, then the charts that explain them, in groups with captions when there is more than one group.
4. **The colour of each widget by its meaning**: a problem metric takes a negative or attention colour, a neutral count never does; the series of a status-like lookup take that lookup's chip colours (*Colour or not* in `design-judgement.md`).
5. **Chart sizes** and whether each chart shows a legend or its labels, so that both fit the chart's width.

## Call before the first `update-page`

`get-guidance` with these names, right before the build even when read earlier:

- `home-page` — for a home page and its workplace binding;
- `dashboard-and-home-page-layout`;
- `widget-color-and-icon`;
- `chart-widget` and `indicator-widget`;
- `lookup-colors` — when a chart's series are values of a status-like lookup.

## The check adds

In the check window, the page judge answers these besides its own questions (`page-judge.md`):

- no chart label, legend, tile title or value is cut (`__vcOverflow`, *Measure overflow and clipping* in `visual-check.md`);
- the series of a status-like lookup match its chip colours: Red is not drawn in green;
- every metric tile has its icon and a colour by meaning;
- the whole page reads on one screen, or the report says what is below it and why.
