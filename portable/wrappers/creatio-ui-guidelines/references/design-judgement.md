# Design judgement

Use this reference to decide what a Freedom UI page is for, what goes on it first, how dense it is, and which page kind, template and container carry each part. Read it before `list-page-templates`, `create-page` or `update-page`, and when a request conflicts with a written rule. The other references say how to place a component correctly; this one says which, where and why.

Every part is a real Creatio construct (`get-component-info`, `list-page-templates`), never a mock. Where a pattern has no Creatio equivalent, this file says so: do not invent a component to fill the gap. A decision the target version cannot express is written in the handoff or audit as not implemented, never approximated with a component that means something else (a worklist's sort order may have no native setting).

## Before choosing a template

The template is fixed at `create-page` (clio `page-creation`, *Choosing the page template before creation*), so answer these questions first; if you cannot, you are not ready to pick one.

### State the page's one question

Write it in one sentence before choosing anything: "Which cases are about to breach their SLA." "Is this purchase request safe to approve." A page that answers nothing in particular shows everything with equal weight, and correct components do not fix that. If the page is reference material that supports no decision, say so; that is a valid answer, and it changes the layout.

### Who uses it, how often, at what data volume

- **Who** is a role with a job (a service team lead, an accounts payable clerk), never "the user". Two roles can need opposite pages from the same data: a manager checking the quarter reads a shape in neutral metrics; a rep looking for who to call today needs the items behind target coloured and sorted by urgency.
- **What they came to do**: decide something, work a queue down, or check that nothing is wrong — three different pages from one object.
- **How often.** Several times a day: density helps and every extra click is paid hundreds of times. Weekly: the layout is relearnable at a glance. Rarely: guide explicitly — helper lines, placeholders, a stepper a daily user would find patronising.
- **How much data** a list or related list will really hold, not the demo data. A handful shows as fields or a short related list; tens need sorting; hundreds and more need search, quick filters, folders and a starting view that is not all records (*Table, list or cards* and *Filter, search or both* below).

### Fill the page as a domain expert

**A thin brief is not a thin page (default).** A brief that names an object and a few fields describes what the requester remembered, not what the work needs. Build the page a domain expert would expect for daily work with this record:

- **Fill the gaps from the domain.** Take what a record of this kind carries in a mature product and on comparable shipped Creatio pages: the fields its users fill in and read, its status and stages, the related lists of its children, the actions its states call for, the companions its fields need (*Record page* in `page-patterns.md`).
- **Every addition earns its place.** It passes the subtract check (*Design principles* below): a field nobody fills, a list nobody opens or a widget that repeats a field is not completeness but decoration.
- **Stay within what you may change.** Where the brief or the user does not allow changes to the object, or clio's rules ask first (*When rules collide* in `SKILL.md`), propose the missing field or list in the plan instead of adding it.
- **Name what you added.** The plan and the report list what was added beyond the brief and why, so the user can drop what does not fit.

### Sort fields into critical, secondary and contextual

Rank every field before laying anything out; if everything is critical, nothing is.

- **Critical** fields are needed to answer the page's question. They go where the eye lands first: the header, the profile island, the first fields of the first tab. A critical bucket past a handful means the page is probably doing two jobs; split the jobs before splitting the fields.
- **Secondary** fields are needed often but not to decide: on the surface and quieter, in the first tab's groups below the critical block.
- **Contextual** fields are needed occasionally, by some people: behind one gesture — a collapsed expansion panel, a later tab, a tooltip, or the related record's own page.

Group by task, not by data model: fields read in the same moment share a group, a value sits with the action it provokes, things compared sit side by side (clio `page-modification-fields-and-lists`, *Field groups*). A case page grouped *Case · Contact · Account · SLA · Activities* mirrors the schema; the same fields grouped *What happened · Who is affected and what they are entitled to · What we have done · What happens next* serve the person resolving it.

### Name the kind: monitor, worklist or report

Not a page kind: it tells you which page kind to pick and how to fill it.

| | Monitor | Worklist | Report |
|---|---|---|---|
| Opened | All day | While there is work | Once, then discussed |
| The user wants | To know nothing is wrong | The next thing to do | To understand why |
| Attention colour goes | Only on news; often nowhere | On the item to work | On the comparison |
| A good day looks like | Nothing stands out | A short list | A clear shape |
| Usual Creatio form | Dashboard page or component, home page | Section list page with a starting view and default sort; a list widget | Analytics tab (four or more charts: clio `page-modification-widgets`, *Charts on a data tab*, *Metric rows*) or dashboard; a printable report |

The attention colour row is about red and amber only: they go only on what needs action. Other data keeps its own colours — status chips, metric tiles, chart series (*The colour budget and colour roles* in `visual-judgement.md`).

The kind also changes a record page: one opened from a worklist needs its next action and deadline (with the timer from *Record page* in `page-patterns.md`) above everything else; one opened to monitor needs its state readable without scrolling.

## Design principles

These principles decide the content and emphasis of a page. They never license restyling it: the look of base Creatio stays as it is (*Match existing styles* in `stand-and-components.md`). They are defaults, not pass/fail checks, except where a limit is named.

- **The most prominent block answers the question.** On a record page it is usually the stage progress bar, the metrics (*Where the metrics stand*) and the first tab's critical group, and it holds the number that answers the question (item 1 of *The brief answers* in `page-record.md`); on a dashboard, the widget set apart by place, colour or size. If the most prominent block is decoration and the answer is a number in a corner, the hierarchy is wrong however correct the components are.
- **Density is a decision.** Decide it from the task (*How dense* below). Whatever fills a region passes the subtract check: remove it; is anything lost? A side column padded with decorative widgets to look level fails it (clio `page-modification-layout`, *Balance the page*).
- **Colour is meaning.** It goes on the data components that carry it natively (stage progress bar, status chips, metric tiles, chart series), with the attention colour only on what needs action; chrome stays neutral. See *Colour or not* below and *The colour budget and colour roles* in `visual-judgement.md`.
- **Words are design.** An *OK* on a click that decides something, or a group titled *Other*, is a defect like a misaligned column; an *OK* that only acknowledges a message stays. See clio `page-modification-labels-and-text`, *Buttons and actions*, and `ux-writing.md`.
- **Deliberate beats consistent.** Six identical metric widgets say nothing: set the block that answers the question apart by colour, place or size and let the rest recede, within the platform's look. On a record page the tiles of one metric row stay one size (clio `page-modification-widgets`, *Charts on a data tab*, *Metric rows*).
- **Rules are not counts.** A rule is the question a page must answer: "is the left column level with the right?" holds on every page, "put three islands on the left" does not. Rules of thumb such as group sizes are signals to check against the page's question, not quotas to fill. The pass/fail limits the clio guides state are product decisions: keep them.
- **Native building blocks first.** Before creating a pattern, find the analogous base Creatio page and mimic its interaction model, placement, labels and states; build custom UI only when no standard pattern solves the use case.

## Two options for a complex page

When a page is complex — several roles, a staged lifecycle, many columns, more than one plausible template, or both data entry and monitoring — sketch two structurally different options before building, then choose one on criteria you write down.

- **Structurally different** means a different template or a different distribution: side profile with tabs against header above tabs with the stage progress bar; tabs by task against one tab of stacked expansion panels. Two colour or spacing variants are not two options.
- **Describe each option in Creatio terms** — template, header, profile column, tabs and panels, actions — and do not build both: the template is fixed at `create-page`.
- **Choose on written criteria**: which puts the answer first; which survives the real data volume and the longest realistic record; which degrades better when fields are empty; which matches the analogous base Creatio page; what each costs to change later. A layout chosen without written criteria cannot be defended or revisited.
- **With the user present, let them choose.** With nobody to ask, choose, and record the criteria, the rejected option and what would make it right in the handoff.

## Decision trees

Each tree is a quick call, and each answer maps to a Creatio construct. The component and placement rules live in the section named next to the answer, in the clio article named with it; this file does not repeat them.

### Which page shape

```
Is the person acting on MANY records of one type?
├─ yes → a queue to work DOWN in priority order?
│         ├─ yes → WORKLIST
│         └─ no  → LIST
└─ no  → is it ONE record, in depth?
          ├─ yes → moving record to record, staying oriented in the set?
          │         ├─ yes → MASTER–DETAIL
          │         └─ no  → RECORD
          └─ no  → checking the state of an area at a glance?
                    ├─ yes → DASHBOARD
                    └─ no  → sequential, rare, order-dependent task?
                              ├─ yes → STEP-BY-STEP
                              └─ no  → WORKSPACE
```

| Shape | Creatio page kind and template | Read |
|---|---|---|
| Worklist | Section list page starting on a "mine" or "open" folder or quick filter, sorted by urgency (*Worklist* in `page-patterns.md`) | clio `page-modification-containers`, *List page slots* |
| List | Section list page | clio `page-modification-containers`, *List page slots* |
| Record | Record (form) page on the template its composition needs | clio `page-creation`, *Choosing the page template before creation*; `page-modification-layout`, *Page composition* |
| Master–detail | No native split page; say so and use a list page that opens record pages, or a record page with related lists | clio `page-modification-fields-and-lists`, *Related lists* |
| Dashboard | Dashboard page, the section's Dashboard component, or a home or landing page | clio `page-modification-widgets`, *Placement*, clio `page-modification-containers`, *List page slots* |
| Step-by-step | Step-by-step page with a stepper, never the stage progress bar (*Stage bar is not a stepper* in `page-patterns.md`) | clio `page-creation`, *Choosing the page template before creation* |
| Workspace | One page whose work area is split into columns: queue, selected record, context (*Workspace and multi-pane screens* in `page-patterns.md`) | clio `page-modification-layout`, *Page composition* |
| Quick add or edit | Mini page | clio `page-modification-dialogs`, *Mini pages* |

Sanity check: name the decision a dashboard supports; if people always click the same thing on it, build that thing instead.

### Where information goes

```
How often does this person need it on a NORMAL visit?
├─ every time   → header, profile island, or first group of the first tab
├─ most visits  → on the surface, quieter: a group lower in the first tab
├─ some visits  → one gesture away: a collapsed expansion panel, a contextual side panel, a tooltip
├─ rarely       → a later tab, or the related record's own page
└─ never        → ask why it is on the page; leave it off (it stays on the object)
```

Decide by frequency, not importance: importance is an argument, frequency is a fact. A panel opened on every visit was never secondary, so surface it; forty fields laid flat across a tab is not transparency, it is unsorted. Required fields go early and visible whatever this tree says (clio `page-modification-fields-and-lists`, *Required fields*).

### Which container

```
Must it be finished before anything else can continue?
├─ yes → a small set of parameters for ONE operation?
│         ├─ yes → DIALOG (modal)
│         └─ no  → creating or editing a record with its starter fields?
│                   ├─ yes → MINI PAGE
│                   └─ no  → it is a PAGE (a form that needs its own groups is not a modal)
└─ no  → consulted WHILE working on the main content?
          ├─ yes → CONTEXTUAL SIDE PANEL (opened from the header, closable)
          └─ no  → what is it?
                    ├─ key stable identity or state of this record → PROFILE ISLAND (side column)
                    ├─ another record the user must reach          → RELATED-RECORD PROFILE ISLAND
                    ├─ metrics about this record                   → a row above the tabs or an island in the side column (*Where the metrics stand*; clio `page-modification-widgets`, *Metric rows*, *Side column*)
                    ├─ related fields read or filled together      → FIELD GROUP in an EXPANSION PANEL (collapsed if only some visits)
                    ├─ a peer set consulted one at a time          → TAB
                    └─ a short explanation tied to one control     → TOOLTIP (Freedom UI has no general popover; do not build one)
```

Read, by element:

- Dialog and mini page: clio `page-modification-dialogs`.
- Side panel, profile and extra left islands, related profile, expansion panel, tab: clio `page-modification-layout`, *Islands*, *Balance the page*; `page-patterns.md`, *Record page*.
- Widgets: clio `page-modification-widgets`.
- Tooltip: clio `page-modification-fields-and-lists`, *Field guidance*.

A dialog must earn blocking the page. An island is a card holding identity, key stable fields, metrics or a related profile; an expansion panel is a titled, collapsible group: full width inside a tab, or a whole collapsible island in the side column (clio `page-modification-layout`, *Balance the page*).

### How dense

```
What is the person doing with this?
├─ scanning for anomalies (a monitor, a status list) → DENSE: more rows and columns visible beats comfort
├─ reading and understanding (a record, a report)    → COMFORTABLE: readable groups, related fields paired
└─ filling it in (a form, a mini page, a step)       → GENEROUS: errors are expensive, and crowding causes them
```

In Creatio density is set through structure, not spacing: which columns a list shows, how many fields sit on the surface or behind a panel, the container's column count, how much one step holds. Spacing comes from the template, the standard island settings and clio `page-modification-layout`, *Spacing grid*, never from custom CSS; use a list's native density option where it has one, and do not build one where it has not. Long text goes in the reading column of *Page composition*, not across a wide grid.

### Table, list or cards

```
Do people COMPARE records across the same attributes?
├─ yes → LIST with columns (a section list or a related list). Cards cannot be compared column by column
└─ no  → is each record visual (a person with a photo, an image, a product)?
          ├─ yes → a card or tile view, only if the target catalog offers one natively; otherwise a list
          └─ no  → how many?
                    ├─ a handful → fields or a short related list without filters
                    └─ more      → LIST anyway
```

A grid of islands each holding one text-only record is a list chopped into pieces.

### Which chart

```
What is the question?
├─ "how has this changed over time?"  → LINE
├─ "how do these compare right now?"  → BAR (horizontal when the labels are long)
├─ "what is this made of?"            → a few parts (up to about six) that sum to a meaningful whole?
│                                        ├─ yes → DOUGHNUT
│                                        └─ no  → STACKED BAR, or a list
├─ "where does it drop off?"          → PIPELINE / FUNNEL widget
├─ "is there a relationship?"         → SCATTER, only if the target catalog has it; otherwise a list
└─ "what is the single number?"       → an INDICATOR widget, not a chart
```

**A chart is as high as its data needs (default).** A few categories need a low chart; its height comes from the container's grid and the block beside it (*Size from the grid*). A breakdown of three numbers is a metric row or chips on the list, not a chart (a home page's records by status may stay a chart: it shows the state beside the trend). No chart is wider than half the tab unless it has more than eight categories or a time axis; the other half holds a second block (a chart, a list, the metric stack), and a chart is never stretched to fill a hole. Each chart goes on the tab whose data it explains.

**A count axis reads in whole numbers.** An axis that repeats a tick (*0, 0, 1, 1*) or steps by a half on a count says the data is too thin for a chart. Seed the demo data so that the bars differ and the largest is well above the number of ticks, then look at the axis on the rendered page; where real use will hold only a handful of records too, use a metric or a list instead.

Resolve the chart, indicator, gauge, list and pipeline widgets with `get-component-info` (`search='chart' | 'indicator' | 'gauge' | 'pipeline'`). Size and place them, a status split into series included, per clio `page-modification-widgets`, *Charts on a data tab*, *Metric rows*. Series colours: clio's `widget-color-and-icon` guide (`get-guidance`). Before adding any chart, ask whether a list widget would answer better — it is readable, sortable and accessible by default.

### Size from the grid

**No size fits every grid (default).** `rowSpan` and `colSpan` count the rows and columns of the one container the block sits in, and every container has its own: a dashboard's rows, a home page's rows, a tab's and an island's all differ, so the same span is compact in one and huge in another. Decide a size in this order:

1. **Read the container's grid** with `get-page` before placing anything in it: its `columns`, its `rows`, its gap. `Main`, each tab and each island are read apart. The brief notes the grid beside the blocks it holds.
2. **Take the span from the content**: the fewest rows and columns in which the block shows whole — the title, the value, the icon, and the context line or comparison it carries. Never copy a span from another grid, another page or an example.
3. **When the grid does not suit the content, change that grid's rows.** One row hides the value and two leave the tile mostly empty → let the rows of the grid the tile sits in grow with their content (clio `dashboard-and-home-page-layout`, *Metric tile size*). A second container inside a row of fixed height does not help: the row clips it. Dropping the comparison or stretching the tile is not the answer.
4. **Blocks side by side end together.** A chart ends level with the block beside it. Where no block sets its height it takes what its bars and labels need, and no more: if it would read as well with fewer rows, it has too many.
5. **Then look at the rendered page** and compare the blocks with each other: the size of each says how much it matters.

### Design the metrics first

**The metrics carry the page (default).** On a well-designed Creatio page everything else is quiet — white islands, grey labels, neutral tabs — and the character comes from a few metric tiles that each answer a question. Design them before the layout, one line per tile in the brief:

| Field | Asks |
|---|---|
| Question | what the user decides from this number |
| Value | the number, date or count with its noun, and where it comes from: this record, a related record, an aggregate |
| Context line | what the number is against. On an indicator: its comparison (*+23 % ↑ vs last quarter*), or *none: indicator* and where the page says the rest (a field, a list). On a composed tile: a state (*In progress*) or the related record's key facts (*Proposal · 63% · closes Jan 10, 2027*) |
| Good direction | for a comparison: which change is good for this measure (a fall in overdue cases is good) |
| Meaning | its colour and icon from the app's one map (*Colour or not*) |
| Open | the related record the number comes from, opened from the tile, or none |
| Build | the indicator widget for every number: a count, a sum, an average, an amount or a number of days of the record itself; a composed tile only for a date, a timer, a status or a related record to open |

Every cell is filled; an empty *Context line* or *Open* cell says why.

- **A tile without a question goes.** A number shown because it could be counted is not a metric.
- **Every tile of a row has the same parts.** A comparison on each tile that can have one, a context line on every composed tile of a row or on none. The indicator widget has no context line: what the number is against goes into its title (*Overdue invoices*), its comparison, or a field or list the page already has. Never build a number from labels to win a line of text.
- **A number is an indicator widget (default; product decision of 2026-12-29).** The user can then change its title, colour, filter and format in the Interface Designer. A number put together from labels is not a metric there: its value shows only on an open record. The record's own number is an indicator too, over the record's object and tied to the open record (clio `page-modification-metric-tiles`, *Choose the build*). It reads saved data, so an unsaved edit is not in it.
- **One build per row.** A row is all indicators; it is all composed tiles only when every tile in it shows a date, a timer, a status or a related record to open. A date, a status or a related record beside numbers does not turn the numbers into composed tiles: it goes to the profile island, the stage bar or a related profile. One build among the other shows its seams: another label colour, another size, the value on another line.
- **A composed tile takes no code of its own.** Its values come through the platform's converters, which follow the user's language and formats; never a converter or a handler written on the page to join words, a currency sign or a date format. Text written in code cannot be translated or changed without a developer. When the platform's converters cannot say it, leave it out. The report names every composed tile and says that the Interface Designer shows its parts, not a metric.
- **A composed tile reads as one.** A tile that carries a date, a timer, a status or an open action is one island of a small label, the value in its meaning colour, a small grey context line and an icon in a tinted circle of the same colour at its top right, spaced like the native metric tile. The value and its icon share one colour; the label and the context line stay neutral, in the same grey, size and place on every tile of the row. Build it per clio `page-modification-metric-tiles`, *Composed metric tile*.
- **A tile is as high as its content.** It takes the fewest rows of its grid that show it whole (*Size from the grid*), with no empty band above or under what it says, and no island around the row that adds a box to each box. Nor is it too low: the space under its last line is about the space above its title. The tallest tile sets the height of its row, so one tile with a comparison never costs the others a second row of the grid: let the rows grow with their content (*Size from the grid*, item 3). **The size to aim for is about 80 px**, on a record page, a home page and a dashboard alike: three lines close together, the title, the value and the context line or comparison. Come as near to it as the grid allows, by the grid's rows and the span, not by a height set on the tile; a tile of 100 px or more has a grid that does not suit it. The context line is a few words on one line; a sentence that wraps is an explanation and goes into a tooltip.
- **The value stands out from its label and stays quieter than the page title (default):** about the size of a group caption, semibold at most. Set it by token, not in pixels: `fontSizeMode: "small"` on an indicator, `headline-3` on a composed tile (`headline-1` is the page title's size). Only the one headline number the brief sets apart is larger.
- **Stacked tiles set the chart's height.** When tiles stand stacked beside a chart, the stack's compact height sets the chart's height, not the other way round.
- **A number that accrues over time shows its comparison.** A tile whose value is an amount or count that grows over time (invoiced, paid, created, closed) shows its change against the previous period through the indicator widget's own `config.comparison` (clio `page-modification-metric-tiles`, *Comparison chip*), with the period and the good direction named in the brief. Each row of indicators over dated data has at least one such tile, and the demo data spans at least two periods, so the comparison shows a real change.
- **Dated data** is a count or sum of records whose object has a date the user works by: created, due, planned, paid, closed. *Overdue invoices*, *Total budget* and *Active projects* are all dated: invoices have a due date, projects a start and an end. The comparison is the same measure for the period before. *n/a* is the answer only when no column of the object is such a date; name the object and say so.
- **A composed row has no comparison.** The change is the indicator's own, so a composed row says in its *Good direction* cells which date, timer, status or related record each tile shows, and its context lines carry the state.
- **The metrics follow the record's state.** A record that waits for a decision shows what the decision changes: the balance now, the change, the balance after. Once decided, today's number answers nothing: the row shows what the decision changed, or the page has no row in that state. The brief names the tiles for each state, and no state leaves one tile alone in a row.
- **A row spans the page.** The tiles or islands of a row share the full width, and what they hold fills them: the icon at the right edge, a context line, a comparison, a button. An island is never narrowed to look fuller: the empty end of the row is a hole. **The rows of a page share their two outer edges:** the metric row, the tab strip, a list and the charts all start on one vertical line and end on one, whatever padding each container needs for that. Compare the rendered edges of the rows with each other, not the padding values. Tiles stand as far apart as the islands around them. On a dashboard the tiles keep the widths of clio `dashboard-and-home-page-layout`, *Row widths*, and a neighbouring block, such as a chart, completes the row.
- **A comparison names its period and its good direction.** It is the indicator widget's own comparison (a composed tile cannot compute it): the change sits in a small tinted pill with its arrow, followed by the period in grey (*vs last year*). The pill's colour says good or bad for this measure, never up or down, and it never recolours the value. The indicator with its comparison has another anatomy than a composed tile (a bigger title, no context line, the icon left of the number), so every tile of that row is built as an indicator (*One build per row*).
- **A tile about a related record opens it.** When the number comes from another record (the meeting's opportunity, the account's last activity), the context line gives that record's key facts and an icon-only open button at the tile's top right opens it. A tile about the page's own record has none.
- **One row, one anatomy, different kinds of value.** Three or four tiles, the same height and padding, each a different question; mix kinds of value (an amount, a probability, a number of days, a count): four amounts in a row is a table cut into pieces.

### Where the metrics stand

**Choose the place for each record page; neither place is the default.** What must hold is the result: the number that answers the page's question is on the first screen. Ask in this order and write the place and its reason in the brief:

1. **Does a number answer a question here?** A simple record (a contact card, a lookup-like record, a staff member with a few fields) may have none. Then the page has no metrics: never invent three to fill a row.
2. **Does a tile need width?** A comparison, a long amount, a date, a timer or a related record to open does → **a row above the tabs**, under the stage bar, three or four tiles of one build.
3. **Are they short numbers, a title and a value each?** → **an island in the side column**, under the profile island, or above it when its number is the page's answer: two or three tiles stacked, or four in two rows of two; one number alone stands there too. It fits when the profile island is short enough to leave the metrics whole on the first screen, and it leaves the height to the tabs, which a page of long lists needs. When the metrics end below the first screen, shorten the profile (the rest of its fields go to the first tab) or take the row.

A template without a side column takes the row. On a page added to an existing app the metrics stand where that app keeps them (*The consistency guard*). Pages of one new app may differ: a customer with sales, visits and claims compared with last year takes the row, while the crew's own page with two counts takes the side column. When every record page of an app came out with the same row, ask the three questions again for each.

### Colour or not

```
Does the colour answer a question the reader is asking?
├─ "what state is this in?"       → yes: the stage progress bar or the status colour scale, always with words
├─ "can I interact with it?"      → yes: the native button and link styles, nothing custom
├─ "is this the problem?"         → yes, but only if it can be acted on NOW
├─ "which series is this?"        → yes: a chart series colour, plus a label or legend
└─ none of these                  → NO. Leave it neutral
```

Then two checks. Would it still be coloured tomorrow? A signal that never changes is wallpaper (a metric's meaning colour is no signal: see the map below). Is the colour on the data, not on headers, and does a coloured tab or area background have a role you can name? Status colours follow clio `lookup-colors`; tab and area colours need *Tab and title colors* and *Area backgrounds* (all in `accessibility-and-colors.md`); the primary button follows clio `page-modification-actions`, *Primary and coloured buttons in any context*.

**Strong colour on small marks only (default).** A saturated colour goes on a value, an icon, a thin progress line, a chip's text, the active tab's underline. Large areas — chart bars, tile and area grounds — take a medium tone: no dark navy or full yellow blocks. A chart draws its series in one neutral blue and gives a second hue only to the series that warns (expiring, lost). A chart split by status draws the normal flow in shades of one hue and only the bad outcome in the accent, not a traffic light of four saturated hues; a chart that explains a warning metric takes that metric's colour.

**One meaning, one colour and one icon, across the app (default).** Decide the map once in the app brief and keep it on every page: a neutral amount or count — blue, with its object's icon; a date or time left — violet, with a calendar; waiting or ageing — burnt coral, with an hourglass (clio allows no orange on a widget); a good result — green, with a check or a gauge; overdue or a problem — red, with a flag. The same meaning never takes two colours in one app, and a warning colour never goes on a neutral number. A metric's colour says what it measures, not how much there is, so it stays at zero: *Overdue tasks 0* is still red. A row that holds a problem, a deadline or a good result is therefore never all one colour. Palette names and contrast: clio `widget-color-and-icon`.

### Confirm, undo or neither

```
Is it reversible?
├─ yes → NEITHER. Just do it (offer undo where the platform has one and redoing is tedious)
└─ no  → bulk, expensive, or visible outside (money, email, an external system)?
          ├─ yes → CONFIRM, stating the count and that it cannot be undone
          └─ no  → a lightweight confirmation dialog whose buttons name both outcomes
```

A confirmation on a reversible action is a tax people learn to click through — and then they click through the one that mattered. A field the user can edit back is reversible; a sent email, a started bulk process, a deleted record or a call to an external system is not. Do not build a custom undo. Rules: *System status and progress* in `ux-writing.md` and clio `page-modification-dialogs`, *Dialogs and modals*; the dialog's wording: *Confirmations and destructive actions* in `ux-writing.md`.

### Tabs, sections or separate pages

```
Is the content consulted ONE SET AT A TIME, not compared across?
├─ no  → SECTIONS on one tab: stacked expansion panels
│         (values the user compares go side by side as fields in one group, never as side-by-side panels)
└─ yes → how many sets, and are they peers?
          ├─ two or more peers of the same record → TABS
          ├─ one is used almost every visit       → show it; the rest goes in a collapsed panel or a later tab
          └─ different objects entirely          → SEPARATE PAGES: the child's own record page,
                                                    reached from a related list
```

**Tabs follow the work (default).** The first tab holds the record's critical and secondary field groups, in the order the user fills them (*Where information goes*). It may carry one chart that answers the page's question, and it is never a chart page; name it after the work (*Project*, *Overview*), not *Analytics*. The working tabs follow in the order the work uses them (a meeting: Brief, Prep, Recap), and each chart goes on the tab whose data it explains (a project's tasks and hours on *Schedule*, its budget and invoices on *Procurement and billing*). The timeline comes near the end. *Details* comes last and holds only the contextual fields: location, physical data, description, audit. A field shown in the side column is not repeated on a tab. Every tab caption has an icon that says its content; captions stay the neutral text colour (`tabTitleColor: "label-500"`), and only the active tab carries the accent underline (clio `page-modification-layout-details`, the tabs' title colour). The tabs fit the check window; when they do not, fold or merge them.

Do not nest a tab strip inside a tab on a record page you build; use expansion panels inside the tab (a nested strip that ships with the product is not a finding). A tab that is empty on most records is a candidate for removal, not for an empty state. **A tab that holds one related list and nothing else is a defect (default)**: the list goes as an expansion panel on the tab whose content it belongs with, so the user does not switch tabs for one list. Panel stacking: clio `page-modification-containers`, *Containers for a field group*; tab placement: *Record page* in `page-patterns.md`.

### Filter, search or both

```
How many records, and do people arrive knowing which one they want?
├─ few                        → neither
├─ tens, browsing             → QUICK FILTERS where rows differ in a way people act on
├─ any size, knows the record → SEARCH (the list page's native search)
└─ hundreds and more          → BOTH, plus sorting, folders, and a starting view that is not all records
```

Placement of custom and quick filters: clio `page-modification-containers`, *List page slots*. Use only the platform's own filter behaviour; do not build a separate apply-filter mechanism.

## The consistency guard

Before changing anything, check the request against what is written. "Written" means this skill's rules (SKILL.md and its references), the conventions already on the target page (`get-page`), the base product as it renders natively, and rulings the user already made in this task. When the rendered native product and a written rule disagree, report both and say which governs this page (*When rules collide* in `SKILL.md`) — do not quote a document at someone when the product does something else.

**If the request contradicts nothing written, just do it** — no gate, no ceremony, unless a rule with its own confirmation flow (the end of this section) applies. Most requests are this.

**If it contradicts a written rule, stop.** Do not apply or refuse it silently, and never soften it into something that technically fits. Report in this shape:

1. **What it contradicts** — the rule quoted verbatim, with its location: file and section, page schema and element, or the user's earlier ruling in their own words.
2. **Why the rule exists** — the reasoning in the rule, the native page it was observed on, the earlier ruling. If it gives no reason, say so; an unsourced rule is weaker, and the user should know which kind they are overruling.
3. **The options**, stated plainly and left open:
   - **Change the rule.** For a convention of this app, the change applies everywhere it holds — list the pages and elements it touches (`get-page`) before agreeing. For a rule of this skill, follow the user's ruling on this page.
   - **One-off exception.** Apply it on this page only and record it with its reason in the worklog and the handoff or audit, so the next check reads it as a known exception, not a new defect.
   - **Withdraw.** Drop it; if it was a considered call, note it so the idea is not argued again from zero.

Then wait for the user's choice — choosing for them is the failure this guard exists for, and "do both" is not an option. When the same exception comes up a second time, say so and recommend changing the rule: either the rule is wrong, or the exception is a pattern nobody has written down.

Rules with their own confirmation flow keep it: a change to a component already on the page that the user did not name, custom CSS and a "no code" limit follow clio `page-modification-design`, principles 2 and 3; the template's irreversibility follows clio `page-creation`, *Choosing the page template before creation*.

Credit: the consistency guard is adapted from design-spec-framework (github.com/denysosadchyi/design-spec-framework, MIT).
