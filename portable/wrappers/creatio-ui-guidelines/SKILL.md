---
name: creatio-ui-guidelines
description: 'Creatio Freedom UI page design, layout, and review guidance. Apply proactively whenever creating, editing, or reviewing Creatio Freedom UI pages or their parts, extending an existing app with a new part (object, section, page, tab, list), placing metrics, charts, timers or status colours on a page, checking a built page in the browser, building pages via clio MCP (create-app, create-app-section, create-page, update-page, sync-pages), choosing a page template, comparing a built page with a native one, or auditing layout, components, lookups, accessibility, and copy (captions, error messages, empty states). Keywords: Creatio, Freedom UI, record page, form page, list page, detail, expanded list, expansion panel, datagrid, lookup, field group, tab, profile island, mini page, dialog, section, stepper, wizard, dashboard, home page, page layout, UI review, UX audit. Runs alongside the app-creation and migration skills, not instead of them.'
---

# Creatio UI guidelines

Use this skill to create or review Creatio Freedom UI pages that look native, are easy for end users, and meet accessibility expectations.

**Design for the person who uses the page.** Before placing anything, state the page's one question and walk through how a real user fills the page in and works with it: the order they enter data, what they look at most, what would slow them down. A page is done when it is easy to complete and use, not when every field exists.

**A thin brief is not a thin page.** Build every page as a domain expert would: what a real user of this record needs to work with it day to day — fields, related lists, statuses, actions, field companions — even when the brief names only a few of them. *Fill the page as a domain expert* in `./references/design-judgement.md`.

## Build a page: the steps

Every page you create or rework goes through these four steps, in this order, inside an app build as well as alone. Each step ends in something written in the conversation; a step with nothing written did not happen. In an app build the briefs and builds go page by page, and the judge may run once every page is built, one judge per page in parallel. Keep two task-list items per page: one for its brief and build, one for its judge, named after the page (*Judge: Invoices home page*). The judge item closes only when the output of `verdict-lint.js --runs` for that page is in the conversation; your own look at the page in the browser never closes it.

1. **Brief.** Read the card of the page's kind whole — `./references/page-record.md`, `./references/page-list.md`, `./references/page-mini.md` or `./references/page-home.md`; another kind starts from the *Any new page* row of the table below. Answer the card's questions in your reply in the conversation, not in a file or in your reasoning, in the shape of `./assets/templates/page-design.md`, its *How it will be checked* section included: the page's one question, its user, the order they fill it in, the pattern and template, the *Answer* and *Signature*, every block with the reason it is there, every status-like lookup and its colours, every action and its place. **Read the brief back against the task text, sentence by sentence**: every sentence of the task's business goal maps to a block in the brief's *Read back* table ("see and edit everything about it in one place" needs the fields where the user works, not on the last tab), and no line of the brief matches the card's *A brief that fails question 0*. Nobody to ask (a delegated or headless run, or decisions handed to you) is no reason to skip the brief: write it, mark what you assumed with its status (`decided`, `delegated`, `platform`, `open`: *Claim statuses* in `./references/page-judge.md`), and go on; an `open` opt-out is asked of the person or orchestrator that runs the build before the build. **Then have question 0 answered on every brief before the first `create-page`** (*Question 0 before the build* in `./references/page-judge.md`): a fresh-context subagent reads the briefs against the task and the cards, and a brief that fails is corrected before anything is built. A page another tool already created (the list page of `create-app`) and a set of mini pages built the same way each get their brief too; one brief may cover the set.
2. **Build.** Call the clio guides the card lists with `get-guidance` right before the page's first `update-page`, even when you read them earlier: a context summary keeps tool contracts, not design rules. Build each block the brief names; a block you drop or change is noted against the brief. Build a standard part (an expanded list with its toolbar, a metric tile, a gauge) from its `get-component-info` recipe as written, the composite where one exists (`composite='Expanded list'`): a property you add or change is noted in the brief with its reason. An icon name comes from the recipe or a native page, never from memory. A related list keeps the recipe's `+` in its panel header even with inline add on; only a list of three columns or fewer may add by the inline row alone. A block you cannot build, for any reason, is reported as not built and stays a *no* for the judge: never write the judge an excuse.
3. **Judge.** After the page's last `update-page`, or once every page of the app build is built, start the page judge: a fresh-context subagent that opens the page in the browser itself and answers a fixed list of questions on every tab and state. Read `./references/page-judge.md` whole for what to give it and what it returns. Do not take its screenshots for it and do not judge the page yourself instead.
4. **Fix and report.** Close the failed lines of the judge's table as *What the builder does with the verdict* in `./references/page-judge.md` says: blockers and majors fixed and judged again by a full run with the same inputs, minors fixed once or kept, at most three runs per page, then whatever is left under *Kept weaknesses* with its reason. Then re-read the brief and write *Report a delivered design* (`./references/review-checklists.md`) from `get-page` and the judge's table, not from memory; your answer for the page starts with the judge's table.

**No delivery while a built page has no full judge's verdict, a blocker or major of its last run that is neither fixed nor kept with its reason, or an `open` deviation on a blocker or major.** On an `open` deviation, stop and ask the person or orchestrator that runs the build (in a test round, the test orchestrator); deliver over it only once they decide, and quote their words: `decided` when the user answered, `delegated` when an orchestrator did. A kept line is `open` unless it is `decided`, `delegated` or `platform` with its evidence (*Claim statuses* in `./references/page-judge.md`); demo data is never `platform`. A verdict is full when the judge answered every question on every tab, not only the lines you sent it, and the script of `./references/verdict-lint.md` accepts it. A page whose `verdict-lint.js --runs` says *RUN OWED* is not delivered. A fix after the last run, of any rating, is measured once, undone when it made something worse, and named in the report under *Changed after the last verdict, not judged*; it never starts a fourth run. A question to the user mid-build (a missing package, a choice) does not wait for the judge; the answer that delivers the page or the app does.

**No `create-page` or `update-page` for a page whose brief is not in the conversation.** A page built straight from the task text skips the method that makes it easy to use; the clio guides tell you how to build each element, the brief decides which elements the page needs and why.

## When rules collide

clio's rules come before all of these. What its `core-rules` and guides say to ask the user or confirm before a tool runs holds even where a rule below says to act in the same run or without asking; this skill does not restate them.

Apply the first that decides:

1. **The user's decision in this task**, taken through *The consistency guard* in `./references/design-judgement.md` (state the conflict, offer the options, record the choice).
2. **What the stand already renders**, for styles only, measured, not remembered:
   - Styles: panel chevron, border, radius, spacing within the spacing grid, colours, label position, chart and tab style.
   - Order: this page, then the other pages of this app or environment, then a shipped page on the same template (*Match existing styles* in `./references/stand-and-components.md`). When none shows a convention, the style values of the `page-modification-*` guides and of this skill apply.
   - Exception: the label position on S and M mini pages and modals stays this skill's whatever the stand does (`above`; the rule's home: clio `page-modification-dialogs`, *Label position*).
   - Sizes and layout limits are rules (rule 4), not styles.
3. **The component or template contract** — what `get-component-info` and `list-page-templates` return for the target environment.
4. **The layout and behaviour rules** of the clio `page-modification-*` guides and of this skill — a native page that breaks one (an unbalanced column, a field cut by an ellipsis) does not overrule it.
5. **Judgement** — `./references/design-judgement.md` and `./references/visual-judgement.md`.

Rule strengths (pass/fail, default, heuristic), what a product decision is and when the user may override one: clio `get-guidance name=page-modification-design`, *Rule strength*.

**The native look wins.** When a general-purpose design skill (frontend-design, ui-ux-pro-max, taste and the like) is loaded too, this skill wins for Freedom UI pages: the base Creatio look over a distinctive one.

## Where to read — by task

**This skill owns how a page is designed; clio's guides own how each element is built.** The design method — the brief, the pattern, the judge and the report — is *Build a page: the steps* above and the files it names. `get-guidance name=page-modification-design` owns the principles every page follows, the rule strengths, the first screen and the table of design guides; the card of your page's kind names the rows of that table to read (a review: every row whose element is on the page).

**Read the page cards and clio articles whole; read a large reference by section.** The cards (`page-record.md`, `page-list.md`, `page-mini.md`, `page-home.md`) and the clio articles are short and read whole. For the other references, list the headings with their line numbers (`grep -n '^#'`), then read that one section's lines (the file-reading tool's offset and limit, or `sed -n '<from>,<to>p'`); a full-file read, a full-file shell `cat` or a series of ranged passes over the whole file each cost a full read, and a truncated `cat` hides the part it cut off.

The references are split by what you arrive with:

- **One element** → the clio guide of the element first (the table below), then `get-component-info` for the component and `./references/visual-check.md` for how each result is measured on the rendered page.
- **Before every `update-page`** → `./references/stand-and-components.md`: list its headings, then read the section for the element you are placing; start with *Choosing the component (source of truth)*, and resolve every component name through `get-component-info`, never from memory.
- **Contrast and WCAG** → `./references/accessibility-and-colors.md`: list its headings, then read the section for the element you are placing. Where each colour is set: `page-modification-layout-details`, *Creatio colours*.

| Task | Read, in this order |
|---|---|
| Any new page | `design-judgement.md` *Before choosing a template*, *Which page shape* → `page-patterns.md` for the kind → the clio article for that kind |
| Record page | `page-record.md`, whole: the brief questions, the clio guides to call and the check lines |
| Section list | `page-list.md`, whole |
| Worklist | the Section list row, plus `page-patterns.md` *Worklist* |
| Related list | clio `page-modification-fields-and-lists` *Related lists*, *List columns*, *Read-only detail* → clio `get-guidance name=related-list` → `get-component-info crt.DataGrid` |
| Mini page, modal, add or edit form | `page-mini.md`, whole |
| Step-by-step page | clio `page-creation`, *Choosing the page template before creation* → clio `page-modification-labels-and-text-details` |
| Charts and metrics | `design-judgement.md` *Which chart* → clio `page-modification-widgets` → clio `get-guidance name=dashboard-and-home-page-layout` and `name=widget-color-and-icon` |
| Dashboard or home page | `page-home.md`, whole |
| Captions, messages, errors, empty states | clio `page-modification-labels-and-text` for captions, labels and hints; `ux-writing.md`, the section for errors, empty states, confirmations and status |
| Checking the built page | `page-judge.md`, whole → clio `page-modification-design` principles 4 and 8, `page-modification-layout` → `visual-check.md` for a measurement |
| Full audit | clio `page-modification-design`, its review row and every row for an element on the page → `review-checklists.md` whole → `accessibility-and-colors.md` *Verifying accessibility on the rendered page* → `visual-check.md` |
| One check | its section in `review-checklists.md` by heading → the home section the item names |
| Deep review on request (blind critic, design loop, multi-seat board) | `deep-review.md`, read only when the user asks or for a hero block |

## Terms

Words this skill uses in its own sense; clio and the component docs name everything else.

- **Island**: a white rounded container on the page background holding one block, such as the profile, metrics or a related profile, in the side column or on the page background. A field group or related list on a tab is an expansion panel, not an island: it takes no `borderRadius` or island padding unless the native reference draws them. *Card* alone means the same surface (the island recipe: `page-modification-layout`, *Islands*); *card options* are a choice control, and a *card view* is a way to show a list.
- **Profile island**: the template's profile container, `SideAreaProfileContainer` (or `TopAreaProfileContainer` on a template with a top profile).
- **Side column** (also *left column*): the template's narrow column of islands. **Content area** (also *wide part*): the rest of the page, usually with tabs.
- **Panel header**: the title row of an island, a field group or a related list, with the title, the chevron and the tools area (clio `page-modification-actions`, *Actions in a panel header*).
- **Chevron, toggle, switch**: a panel's collapse control (`toggleType` of `crt.ExpansionPanel`, one per page: `page-modification-layout`, *Expansion panels on a page*); the toggle buttons that open side panels (`crt.ButtonToggleGroup`); the on/off field control (`crt.Switch`).
- **Content group, page group**: the two button groups of the record page header, actions on the record's content and actions on the page itself (clio `page-modification-actions`, *The record page header*).
- **Data tab**: a tab of records or fields, as opposed to an Analytics tab of charts.
- **Subtract check**: take a block away in your head; if the user loses nothing, it goes (*Design principles* in `./references/design-judgement.md`).
- **Check window**: a browser window about 1470 × 830 px at 100 % zoom, with the navigation panel and the right panels closed, where every rendered rule is measured; the one exception is the check for sideways scroll with the navigation panel expanded (`./references/page-judge.md`, step 3); the *first screen* is what it shows before any scroll, the window `page-modification-design` defines (*The minimum check* in `./references/visual-check.md`).

## Core rules

Each line is the rule and its check; the full rule, its reasons and exceptions are in the named section. A rule's strength (pass/fail, default, heuristic) is set in the guide it names: clio `page-modification-design`, *Rule strength*.

- **Components come from the catalog, composites from their whole recipe.** Resolve every `crt.*` type with `get-component-info`; for a Designer combination (Expanded list, Attachments, Approval list…) fetch `get-component-info composite='<caption>'`, build every part it names, and name the recipe and its parts in your evidence. *Choosing the component (source of truth)* in `./references/stand-and-components.md`.
- **Choose the template before `create-page`.** The template cannot be changed afterwards; a record with ordered stages takes the template with the progress bar and gets its DCM case in the same run, and the template stays when the case is set up later. Resolve names with `list-page-templates`; the rest is clio `get-guidance name=page-creation`, *Choosing the page template before creation*.
- **Keep the stand's style.** Before building, read the style conventions of this page, the app's other pages and the environment's custom pages, then a shipped page on the same template; reuse them for every element and name them in the plan (*Match existing styles* in `./references/stand-and-components.md`).
  - A change to a component already on the page that the user did not name, and any custom CSS, needs the user's yes first; "no code" or "standard components only" limits every write: `page-modification-design` principles 2 and 3.
  - One chevron style (`toggleType`) on every panel, set explicitly: `page-modification-layout`, *Expansion panels on a page*.
- **Grid mechanics.** The column count, rows numbered per container with no gap, the insert `index` counting the template's children: clio `get-guidance name=page-modification-containers`, *Grid coordinates* and *Insertion index*.
  - ExpansionPanels stack full width: `page-modification-layout`, *Expansion panels on a page*.
- **Spacing grid and island recipe.** `page-modification-layout`, *Spacing grid* and *Islands* (property names are in *Islands*).
  - Measure with `__vcSpacing()`: *Measure spacing* in `./references/visual-check.md`.
- **A balanced, aligned record page.** `page-modification-layout`, *Balance the page* and *Component alignment*, checked on the rendered page.
- **Fields.** `page-modification-fields-and-lists`; chip colours `lookup-colors`.
  - Required fields: `page-modification-design` principle 5.
  - A few-value lookup is a dropdown: `page-modification-fields-and-lists`, *Lookups*, and `page-modification-field-contract`, *Lookup: dropdown or selection window*.
- **Lists.** Columns, related lists and their add flow, the list's panel, a read-only detail: `page-modification-fields-and-lists`.
  - A section list page: `page-modification-fields-and-lists-details`.
  - Measure the fill with `__vcListFill()`: *Measure overflow and clipping* in `./references/visual-check.md`.
- **Field companions.** A deadline the user acts on soon gets a timer, a business Contact or Account its profile island, and an amount a metric only when it answers the page's question. *Record page* in `./references/page-patterns.md`.
- **Analytics is supporting information.** Metric tiles, gauges and charts follow clio `get-guidance name=page-modification-widgets` (placement, the side column, metric rows, chart size and series, the data tab against an Analytics tab).
  - Measure a value that may be cut with `__vcOverflow`: *Measure overflow and clipping* in `./references/visual-check.md`.
- **Every action has one place, by what it belongs to.** `page-modification-actions`; the caption: `page-modification-labels-and-text`, *Buttons and actions*.
- **Accessibility basics on every page.** `page-modification-design` principles 6 and 7; how to verify: *Verifying accessibility on the rendered page* in `./references/accessibility-and-colors.md`.
- **Check the rendered page before calling it done.** The saved verification preference decides how (clio `core-rules`, "Verification in browser preference"; `page-modification-design` principle 8). Empty or unbalanced islands, missing group headers, cut values and spacing defects are invisible in the schema, so judge the rendered page against a native page on the same template. What the page code shows is checked with `get-page` every time (clio `page-modification-design`, *How a check runs*). Seeing that the page opens with data is not this check.
  - **On automatic, and whenever the page is opened in the browser** (the task asks to see it, or no preference is saved and nobody can answer): the page judge opens it in the check window (*Terms*), on every tab and state, against a native page on the same template (`./references/page-judge.md`). Opening the page only to see that its data loaded does not replace the judge. Fix what fails within the limit that *Self-critique before delivering* in `./references/review-checklists.md` sets, and report the rest.
  - **On manual**: the judge does not open the browser. Give the user the list of what to compare; the judge writes those lines as *Not checked*, never as passed, and answers the rest from `get-page`.

## What the brief decides

The brief of step 1 of *Build a page: the steps* settles these, in this order; the page cards ask them for each kind.

1. **Scenario**: the page's one question, its users, primary and secondary tasks, and whether it is a monitor, a worklist or a report (`./references/design-judgement.md`).
2. **Pattern, template and the stand's conventions**: the page's pattern in `./references/page-patterns.md`, its template from `list-page-templates`, and the stand's style conventions (*Match existing styles* in `./references/stand-and-components.md`); for a complex page, two structurally different options chosen on written criteria.
3. **Structure**: header, primary display field, required fields, tabs, groups, islands, related lists, companions and metrics — the most prominent block answers the page's question.
4. **Actions**: header actions by the record's state, menu and row actions (clio `page-modification-actions`), confirmations, progress and undo.
5. **Fields and copy**: order, labels, placeholders, tooltips, defaults, required marks, lookups (clio `page-modification-fields-and-lists` and `page-modification-labels-and-text`).

Then build, judge and report the page as steps 2–4 of *Build a page: the steps* say, and hand over what *What to deliver* lists.

## What to deliver

| Output | Template or section | Required |
|---|---|---|
| Page brief | `./assets/templates/page-design.md`, its *How it will be checked* section included, in the conversation | before the first `create-page` or `update-page` of every page you build or rework |
| Built page | the judge's table first (`./references/page-judge.md`), before any summary of what was built; then how each failed line closed, your plan's record per list, companion and action place, and *Report a delivered design* in `./references/review-checklists.md` | in the answer that delivers the page or the app, one per built page |
| Audit | `./assets/templates/audit.md`, following *Audit output template*, *Citing the source of a finding* and *Severity model* in `./references/review-checklists.md`; for a full audit also the scored *Quality rubric* there | for every audit |
| Verdict file | `./assets/templates/verdict.md`, per *Verdict file* in `./references/review-checklists.md` | for a full audit or acceptance run |
| Pixel review | `./assets/templates/pixel-review.md` | on request |

A page built without its brief, or delivered without the judge's table, is not done. What the judge could not open or measure, or left to the user on the manual verification preference, goes into the report's *Not checked* line.

## Product telemetry — this skill has no workflow of its own

This is an **overlay**: the enclosing flow (app creation, migration, mobile conversion, branding) reports its own stages, and a second session from this skill would double-count, so emit none.

The one exception is a **standalone** run: invoked directly, with no other flow of this toolkit (CAADT, the Creatio AI App Development Toolkit) active. A run that changes the environment is a targeted edit; emit the stages from `get-guidance name=product-telemetry` under `workflow: "app-maintenance"`:

- `workflow_started` and `plan_skipped` at the start;
- `work_item_completed` for each verified change;
- `workflow_completed` / `workflow_failed` at the end.

Telemetry is non-blocking and never gates the review or the edit.
