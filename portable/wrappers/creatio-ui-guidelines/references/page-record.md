# Record page card

Read this card whole before the brief of a record page (step 1 of *Build a page: the steps* in `SKILL.md`). It says what the brief answers, which clio guides to call before the first `update-page`, and what the check adds for this kind. The judgement behind each question lives in the section it names; read that section when the answer is not obvious.

## The brief answers

1. **The page's one question** and the block that answers it, the most prominent one on the first screen (*State the page's one question* in `design-judgement.md`).
2. **Who opens it, how often, at what volume**, and whether it is a monitor, a worklist or a report (*Who uses it, how often, at what data volume* and *Name the kind: monitor, worklist or report* in `design-judgement.md`).
3. **What a domain expert would put on it** beyond what the task names: fields, related lists, statuses, actions, companions (*Fill the page as a domain expert* in `design-judgement.md`).
4. **The order the user fills it in**, and the field groups that follow that order; which fields are critical, secondary or contextual, and where each goes (*Sort fields into critical, secondary and contextual* and *Where information goes* in `design-judgement.md`).
5. **The template**: a record with ordered stages takes the template with the progress bar, chosen before `create-page`.
6. **Tabs**: one related set per tab, and why each exists; their order follows the work, with Details last, and each has an icon (*Tabs, sections or separate pages* in `design-judgement.md`).
7. **Companions**: a deadline the user acts on soon gets a timer, a business Account or Contact its profile island (*Record page* in `page-patterns.md`). The side column holds the record's own island and, under it, the profile of the one related record the user deals with (the partner contact of a partnership, the account of a meeting), with its picture, local time and country, phone and email.
8. **Metrics**: one line per tile — question, value, context line, good direction, meaning, open, build (*Design the metrics first* in `design-judgement.md`). Three or four tiles; each answers a question the page asks.
9. **Charts**: the question each chart answers, its type, and whether it needs a legend (*Which chart* in `design-judgement.md`).
10. **Status-like lookups** (status, stage, priority, health, risk, result) and the colour of each value by its meaning; they are coloured as part of the build.
11. **Every action and its one place**: header by the record's state, a list's panel header, a row menu.
12. **Every list's default sort**: the column and direction, chosen by what the user handles first (newest submission, nearest due date, highest priority). A stage column of an object with a case shows its progress line by itself; do not build one for a status (clio `related-list`, *Default sort*; `page-modification-fields-and-lists-details`, *Stage progress in a list*).
13. **Every lookup that opens a selection window**: the columns, besides the name, that tell two records apart — an account's city and type, a contact's account and job title, a product's code and price. Adding them replaces the field's own filter and the window's *New* button: copy the filter, and say in the brief whether the user loses *New* (clio `page-modification-fields-and-lists-details`, *Selection window columns*).

## Call before the first `update-page`

`get-guidance` with these names, in this order, right before the build even when read earlier:

- `page-creation` — before `create-page`, for the template;
- `page-modification-design` — principles and the table of design guides;
- `page-modification-layout`, `page-modification-fields-and-lists`, `page-modification-actions`;
- `page-modification-widgets` — when the page has a metric, a gauge or a chart;
- `lookup-colors` — when the record has a status-like lookup;
- `page-modification-labels-and-text` — captions, labels, hints;
- `related-list` — for each related list.

## The check adds

On every tab, in the check window, the page judge answers these besides its own questions (`page-judge.md`):

- every related list shows the `+` of the *Expanded list* recipe in its panel header, or the brief calls it read-only; an inline add row at the end of the list counts alone only for a list of three columns or fewer (clio `page-modification-fields-and-lists`, *Only a small list skips the pages*);
- every related list shows six to eight columns at most, fills its width and cuts no value (`__vcListFill()`, *Measure overflow and clipping* in `visual-check.md`);
- metric tiles, timers and chart labels are not cut (`__vcOverflow`);
- every metric tile of a row has the same anatomy: a context line on each or on none, the value and its icon in one colour, the colour the brief's meaning gives it; a tile about a related record opens it;
- every list shows its sort arrow on the column the brief names;
- the tabs run in the brief's order, Details last, each with an icon; only the active tab is coloured;
- a lookup's selection window shows the columns the brief names;
- every value of a status-like lookup renders as a coloured chip, by its meaning;
- a chart with two or more series shows its legend;
- the required fields of a new record are on its first screen;
- the metrics block takes at most a third of the first screen's height (260 px of a 780 px window, measured even when the window is shorter), and the side column holds at most four tiles: two rows of two, or two or three stacked. More tiles go to a metric row at the top of the first tab or to the tab that holds their data (clio `page-modification-widgets`, *Metric rows*).
