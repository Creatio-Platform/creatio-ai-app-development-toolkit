# Record page card

Read this card whole before the brief of a record page (step 1 of *Build a page: the steps* in `SKILL.md`). It says what the brief answers, which clio guides to call before the first `update-page`, and what the check adds for this kind. The judgement behind each question lives in the section it names; read that section when the answer is not obvious.

## The brief answers

1. **The page's one question** and the block that answers it, the most prominent one on the first screen (*State the page's one question* in `design-judgement.md`). Where a number answers the question, that block holds it: the record's main progress number (completion, a score, the share of steps done) is a metric tile the user sees on the first screen without scrolling (*Completion 42 %*), in the place item 8 chooses, never at the end of a long side column. A record whose answer is one value (a points balance, an amount due) is no exception: that value is the first metric tile, not one more field of the profile island, and the other tiles explain it.
2. **Who opens it, how often, at what volume**, and whether it is a monitor, a worklist or a report (*Who uses it, how often, at what data volume* and *Name the kind: monitor, worklist or report* in `design-judgement.md`).
3. **What a domain expert would put on it** beyond what the task names: fields, related lists, statuses, actions, companions (*Fill the page as a domain expert* in `design-judgement.md`).
4. **The order the user fills it in**, and the field groups that follow that order; which fields are critical, secondary or contextual, and where each goes (*Sort fields into critical, secondary and contextual* and *Where information goes* in `design-judgement.md`).
5. **The template**: a record with ordered stages takes the template with the progress bar, chosen before `create-page`.
6. **Tabs**: the first tab holds the critical and secondary field groups, with at most one chart; then one related set per tab, and why each exists, in the order of the work, each chart on the tab whose data it explains; *Details* last, with only the contextual fields; no field repeated from the side column. Each tab has an icon and the neutral caption colour (`tabTitleColor: "label-500"`), and the tabs fit the check window (*Tabs, sections or separate pages* in `design-judgement.md`). **A small record** (about ten fields, no related list) gets no tab for the tab's sake: first add what the decision on it needs — the related profile in the side column, that party's latest records as a related list — and when one set is still all there is, show its groups without a tab where the template allows it.
7. **Companions**: a deadline the user acts on soon gets a timer, a business Account or Contact its profile island (*Record page* in `page-patterns.md`). The side column holds only the record's own island, the metrics island when item 8 puts the metrics there, and the profile of the one related record the user deals with (the partner contact of a partnership, the account of a meeting), with its picture, local time and country, phone and email. The record's island keeps the fields read first, about 6–8; the rest go to the first tab, or to *Details* when contextual. A person shows by name, everywhere: an object that stands for a person (a member, a patient) has the name as its display value, and the card or file number is a field beside it. The demo data gives the related record the fields its profile shows (job title, account, phone, email, city or country, a photo where the object has one), and its dates run in the order of the work: requested before decided, ordered before delivered, none after today unless it is planned.
8. **Metrics**: a table with one line per tile and all seven columns — question, value, context line, good direction, meaning, open, build — each cell filled or saying why (*Design the metrics first* in `design-judgement.md`). **The place, chosen for this page and named in the brief with its reason**: a row of three or four tiles above the tabs, an island in the side column, or no metrics at all (*Where the metrics stand* in `design-judgement.md`). Each tile answers a question the page asks; the metrics stand in one place, never in both and never inside a tab. Each tile is as high as its content in the grid it sits in (*Size from the grid* in `design-judgement.md`), its value quieter than the page title, and every number is an indicator widget, the record's own numbers too; a composed tile is only for a date, a timer, a status or a related record to open, never in one row with indicators and never with code of its own (*Design the metrics first* in `design-judgement.md`). A count or amount that accrues over time shows its comparison in a row of indicators. Where the record's state changes what the user asks, the table names the tiles for each state (before and after a decision).
9. **Charts**: the question each chart answers, its type, its height by its data, the tab whose data it explains, and whether it needs a legend (*Which chart* in `design-judgement.md`).
10. **Status-like lookups** (status, stage, priority, health, risk, result) and the colour of each value by its meaning; they are coloured as part of the build.
11. **Every action and its one place**: header by the record's state, a list's panel header, a row menu.
12. **Every list's default sort**: the column and direction, chosen by what the user handles first (newest submission, nearest due date, highest priority). A stage column of an object with a case shows its progress line by itself; do not build one for a status (clio `related-list`, *Default sort*; `page-modification-fields-and-lists-details`, *Stage progress in a list*).
13. **Every lookup that opens a selection window**: the columns, besides the name, that tell two records apart — an account's city and type, a contact's account and job title, a product's code and price. Adding them replaces the field's own filter and the window's *New* button: copy the filter, and say in the brief whether the user loses *New* (clio `page-modification-fields-and-lists-details`, *Selection window columns*).

## A brief that fails question 0

The judge rates a brief line like these a **major** before it opens the page (question 0 in `page-judge.md`); redo the line before the build.

| The brief says | Why it fails | Redo |
|---|---|---|
| a most prominent block that lists counts (open tasks, team members, open risks) but not the record's progress number | the block does not answer the page's question | put the number that answers it (*Completion 42 %*) in the first metric tile, and name it under *Answer* |
| metrics with no place named, or a place with no reason (*a row above the tabs, as on the other pages*) | every page comes out by one template | ask the three questions of *Where the metrics stand* in `design-judgement.md` for this page and write the place with its reason (item 8) |
| a metric table without the *Context line* and *Open* columns, or with fewer than seven | the tiles get built with no context and open nothing | all seven columns, each cell filled or saying why (item 8) |
| the critical or secondary fields on the last tab, while the task says the user sees and edits the record in one place | the read-back fails: the user edits on the first screen and the first tab | critical and secondary field groups on the first tab, *Details* last with contextual fields only (item 6) |
| an opt-out the builder settled alone ("no selection-window columns") | an opt-out is a decision for the user | the line under *Assumptions* with status `open`, asked before the build, or the columns (item 13) |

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
- every metric tile of a row has the same build and anatomy: the label in one colour, size and place, the value in one size and on one line, a context line on each or on none;
- the value and its icon take one colour, the one the brief's meaning gives them, at zero too;
- every tile that shows a number is a `crt.IndicatorWidget` in `get-page`; a composed tile shows a date, a timer, a status or a related record, and its value goes through no converter or handler written on the page;
- each tile shows the context line and the open action the brief gives it, and a tile about a related record opens it;
- every list shows its sort arrow on the column the brief names;
- the tabs run in the brief's order, each with an icon, the captions neutral (`tabTitleColor: "label-500"`) and only the active tab coloured; they fit the check window, or the line says to fold or merge them;
- the first tab holds the critical and secondary field groups, at most one chart, and its first screen is not mostly charts; *Details*, last, holds only contextual fields; no field shows twice on the page;
- a lookup's selection window shows the columns the brief names;
- every value of a status-like lookup renders as a coloured chip, by its meaning;
- a chart with two or more series shows its legend;
- the required fields of a new record are on its first screen;
- a person shows by name, not by a number, and the record's dates run in the order of the work;
- on a settings page, no column of explanations stands beside the fields (*Settings and administration* in `page-patterns.md`);
- the metrics stand in the one place the brief names: one row of three or four tiles above the tabs, under the stage bar, or an island in the side column with two or three tiles stacked or four in two rows of two (clio `page-modification-widgets`, *Metric rows*, *Side column*); on a page added to an existing app they stand where that app keeps them;
- metrics in the side column are whole on the first screen;
- the metrics, on a page that has them, hold the number that answers the page's question;
- a metric row starts and ends on the same two vertical lines as the stage bar above and the islands below it, in every state of the record, with no island around it;
- the metrics take at most a third of the first screen's height;
- each tile takes the fewest rows of its grid that show it whole, its context line on one line;
- no metric value is as large as the page title, except on the one tile the brief sets apart;
- the side column holds only the record's island, the metrics island when the brief puts it there, and the related profile, none taller than the first screen, and the profile shows more than a name;
- no chart is higher than its bars and labels need;
- a chart ends level with the block beside it;
- no chart is wider than half its tab for eight categories or fewer without a time axis, or drawn for three numbers or fewer;
- a count axis shows whole numbers, each once.
