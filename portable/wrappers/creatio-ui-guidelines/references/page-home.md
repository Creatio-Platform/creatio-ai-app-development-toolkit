# Home page and dashboard card

Read this card whole before the brief of a home page, a dashboard or an overview (step 1 of *Build a page: the steps* in `SKILL.md`). It says how to choose the kind of home page, what the brief answers, which clio guides to call before the first `update-page`, and what the check adds for this kind.

## Choose the kind

A home page has no single structure. **The kind follows the work of the person who opens it (default):** ask what they do in the first minutes after they sign in, and take the row that answers it. Two apps with the same home page are right only when their users do the same work.

| Kind | They come to | What leads the page | What it leaves out |
|---|---|---|---|
| **Decision center** | approve, assign, resolve what others cannot close | the queues, with the list behind them | large charts; numbers nobody acts on |
| **My day** | do their own work, one item after another | today's schedule or work list, with the current item beside it | charts, comparisons, other people's records |
| **State of affairs** | make sure nothing is wrong, and leave | metrics with a comparison, a trend, the list of what is off | queues and decision buttons: the decision is made on the record |
| **Flow** | keep records moving through stages | the stages in order, each with its count and what is late | separate metric tiles: the stages are the metrics |
| **Start page** | begin something, or return to it; they come rarely, or the app is small | the main actions, with what they left unfinished | analytics: a few dozen records answer nothing |

- **Write two kinds in the brief** and why one lost. When two fit, the work done most often wins; the other becomes a list on the page, not a second lead.
- **One role, one home page.** Roles that do different work get different home pages when each has its own workplace (clio `home-page`); on a shared one, choose for the role that opens it most and name the choice.
- **Check that the data exists before you choose.** Late in a stage needs a date by which the record should leave it; average time in a stage needs a history of stages; a comparison needs a date the measure is counted by; *My day* needs a start time or a due date and an owner. When the data is missing and the brief does not let you add it, leave that block out, or choose another kind when it was the lead.
- **An existing home page keeps its kind:** add to it by its own structure.
- **A dashboard** follows *State of affairs* or *Flow*, without the header's actions.

## What every kind shares

- **Three levels (default).** A low row across the top says where to look; one large block under it is where the user works or reads; the rest is smaller and stands beside or below it. Four blocks of equal size are a grid of widgets, not a page: nothing leads.
- **The header** holds the page's name (or the day, on *My day*), one line of facts about today (*33 returns in progress, 5 of them late*) and the actions at the right: one filled button at most, the rest outlined or text buttons with icons. A kind without a main action has no filled button.
- **Every count the user acts on has its list on the page.** Clicking a metric opens a list that shows only the record's name until someone adds columns (clio `indicator-widget`), so the click adds to the list on the page and never replaces it.
- **The first screen** shows the header, the top row, and the leading block with at least its first rows.
- **Islands end together:** blocks beside each other end on one line, and a list with few rows does not stretch into an empty island.

## The kinds in detail

The examples show one case each; the names, the counts and the number of blocks come from the brief. Sizes come from the grid (*Size from the grid* in `design-judgement.md`).

### Decision center

*A collections team lead: 6 broken promises to reassign, 3 disputes to settle, 2 write-offs to approve.*

- **Top row:** one equal island per queue, at most three, holding side by side the count, what waits said with a verb (*disputes to settle*), and an outlined button whose caption names that queue's work (*Settle*). Build it from clio `page-modification-metric-tiles`, *Queue island*. The button opens exactly the records its count counts, or there is no button.
- **Leading block, about three quarters of the width:** the queues' lists, one tab per queue in the order of the queues, each caption with its count. The columns give what the decision needs: whose it is, the amount, since when, the risk.
- **Beside it:** one island with one or two small charts that explain the queues (*Past due by age*).

### My day

*A cleaning team leader: four visits today, the second one in progress.*

- **No top row of numbers:** the header says the day and how much there is (*4 visits today, the last one ends at 17:00*).
- **Leading block, over half of the width:** the day in order. Work with start and end times goes on a calendar in its day view (`crt.Calendar`); work with only a due date goes in a list sorted by it.
- **Beside it, top:** the current or next item with what is needed to do it (place, contact, instruction) and its one main action (*Complete visit*), the page's only filled button.
- **Beside it, below:** what is left from earlier days, and what comes tomorrow, as short lists.
- **Not proven on a stand:** the calendar on a home page, and an island bound to one record there. Try each before you promise it in the brief. The fallbacks: a list sorted by start time; a list of one row, the next item, that opens its record.

### State of affairs

*A construction portfolio manager: a few minutes a day.*

- **Top row:** three or four metric tiles of one build, each with its comparison. A tile shows one number: *14 of 18* is not one. Compare only what is counted by a date (*Completed this quarter*, *Spent this month*); a count of the current state (*on track now*) has no earlier value to compare with, so it goes in the chart.
- **Middle row:** the trend over time, about two thirds of the width, and beside it the current state by status.
- **Leading list, full width:** only the records that are off, the worst first, with a column that says why (*Facade delivery moved to February*). It ends the visit: the user opens a record or leaves.

### Flow

*A returns coordinator: 33 returns in progress, 5 late.*

- **Top row:** one island across the full width with the stages in the order of the process, each with an icon, its name, its count and, only where there is something late, a red mark with the number (*3 late*). The closed ones of this period may come last, with a comparison. Counts are indicators without a background, separated by `crt.Divider`, which turns vertical in a row. No arrows and no chevron shapes: the order says the direction.
- **Leading block, about three quarters of the width:** the list of what has to move, with the tabs *Late* and *Due today*, sorted by the date the record should leave its stage; the stage is a chip.
- **Beside it:** one island with one or two small bar charts: the average time in each stage, the reasons.
- **When the stages do not fit** one line with the navigation panel open, show them as one bar chart with a bar per stage and the late ones as a second series, in the same place.
- **A sales pipeline** has its own widget (`crt.FunnelWidget`); use it there, not for another object.
- **Not proven on a stand:** the island of stages. Measure it with the navigation panel open and closed.

### Start page

*A vendor auditor who comes a few times a month.*

- **Top row:** two to four equal islands, one per main action, the most frequent first: an icon, the action said with a verb (*Plan an audit*), one line of what it does. The first icon is filled with the accent colour, the others take a light tint. When an island cannot be clicked as a whole, it holds a button instead.
- **Leading block, about two thirds of the width:** the user's unfinished records, the last changed first, with a column that says what is left to do.
- **Beside it:** what comes next by date, and one or two links that help.

## The brief answers

1. **Who opens the page and what they do in the first minutes**; the kind, the second kind considered and why it lost.
2. **The three levels**: what stands in the top row, what leads, what stands beside or below it, and what the kind leaves out.
3. **The data behind each block**: the object, the filter, the date it is counted by. A block whose data does not exist is named as left out.
4. **The metrics**: one line per tile or stage with all seven columns, as on a record page (*Design the metrics first* in `design-judgement.md`); a metric included only because it was available goes. A row over dated data (defined in *Design the metrics first*) is built all of indicators and has a comparison; queue islands and stages are counts of now and need none.
5. **The colour of each widget by its meaning** from the app's one map: a problem metric takes a negative or attention colour, a neutral count never does, and the colour stays at zero; a chart that explains a warning metric takes its colour; chart bars stay a medium tone (*Colour or not* in `design-judgement.md`).
6. **Chart sizes** by their data (*Which chart* in `design-judgement.md`), and whether each chart shows a legend or its values on the bars, so that both fit the chart's width; horizontal bars for long category names.
7. **Each list's default sort** and the columns it shows, as on a section list (`page-list.md`).

## A brief that fails question 0

The judge rates a brief line like these a **major** before it opens the page (question 0 in `page-judge.md`); redo the line before the build.

| The brief says | Why it fails | Redo |
|---|---|---|
| "kept: no list" on a home page with numbers | every count the user acts on needs its list on the page | the list as the leading block, one tab per queue or state (*What every kind shares*) |
| a queue island whose button opens the whole list, not what its count counts | a control for show: the button does not do what it says | a button that opens the filtered records, or no button (*Decision center*) |
| a metric table without the *Context line* and *Open* columns, or with fewer than seven | the tiles get built with no context and open nothing | all seven columns, each cell filled or saying why (item 4) |
| a most prominent block that does not hold the number the user checks the area for | the page does not answer its question | name that number under *Answer* and put it in the top row or the leading block of the kind |
| no kind, or a kind with no reason and no second one considered | every home page then comes out the same, whoever opens it | what the person does in the first minutes, the kind that answers it, and why the second one lost (item 1) |
| a block the kind leaves out, or four blocks of equal size | nothing leads the page | one top row, one leading block, the rest smaller (*What every kind shares*) |

## Call before the first `update-page`

`get-guidance` with these names, right before the build even when read earlier:

- `home-page` — for a home page and its workplace binding;
- `dashboard-and-home-page-layout`;
- `widget-color-and-icon`;
- `chart-widget` and `indicator-widget`;
- `page-modification-metric-tiles` — the queue islands and the tiles with a context line;
- `lookup-colors` — when a chart's series are values of a status-like lookup.

And `get-component-info` for `crt.Calendar` (*My day*) and `crt.Divider` (*Flow*) on the target environment.

## The check adds

In the check window, the page judge answers these besides its own questions (`page-judge.md`):

- the kind named in the brief fits the person it names, the page has that kind's leading block, and nothing its *What it leaves out* cell excludes;
- one block leads: a low top row where the kind has one, one large block, the rest smaller; no page of equal blocks;
- the first screen shows the header, the top row where the kind has one, and the leading block with at least its first rows;
- every count the user acts on has its list on the page;
- the header shows one filled button at most, and the page has no second one;
- *Decision center*: each queue island has its count, its verb phrase on two lines at most and its button, the caption naming its queue; the button opens exactly what the count counts or is not there;
- *Flow*: the stages stand in the order of the process and fit with the navigation panel open; a late mark only where something is late;
- *State of affairs*: a row of indicators over dated data shows a comparison, and a composed row says in the brief why it is composed; *n/a* names the object that has no date column (dated data: *Design the metrics first* in `design-judgement.md`); the list holds only what is off and says why;
- no chart label, legend, tile title or value is cut (`__vcOverflow`, *Measure overflow and clipping* in `visual-check.md`);
- the series of a status-like lookup match its chip colours: Red is not drawn in green;
- every metric tile has its icon and a colour by meaning, kept at zero, and the tiles of a row share one build and one anatomy;
- every metric tile and island takes the fewest rows of its grid that show it whole, its context line on one line; no metric value is as large as the page title, except on the one tile the brief sets apart; every row spans the full width, by its islands or tiles on a home page and with a neighbouring block, such as a chart, on a dashboard; a chart ends level with the block beside it and has no more height than its bars and labels need;
- no chart is wider than half its tab or page for eight categories or fewer without a time axis, or drawn for three numbers or fewer, except the chart that shows a home page's records by status; a count axis shows whole numbers, each once;
- no chart is drawn in dark navy or full yellow blocks;
- the whole page reads on one screen, or the report says what is below it and why.
