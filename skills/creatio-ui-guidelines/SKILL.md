---
name: creatio-ui-guidelines
description: 'Creatio Freedom UI page design, layout, and review guidance. Apply proactively whenever creating, editing, or reviewing Creatio Freedom UI pages or their parts, placing metrics, charts, timers or status colours on a page, checking a built page in the browser, building pages via clio MCP (create-app, create-app-section, create-page, update-page, sync-pages), choosing a page template, comparing a built page with a native one, or auditing layout, components, lookups, accessibility, and copy (captions, error messages, empty states). Keywords: Creatio, Freedom UI, record page, form page, list page, detail, expanded list, expansion panel, datagrid, lookup, field group, tab, profile island, mini page, dialog, section, stepper, wizard, dashboard, home page, page layout, UI review, UX audit. Runs alongside the app-creation and migration skills, not instead of them.'
---

# Creatio UI guidelines

Use this skill to create or review Creatio Freedom UI pages that look native, are easy for end users, and meet accessibility expectations.

**Design for the person who uses the page.** Before placing anything, state the page's one question and walk through how a real user fills the page in and works with it: the order they enter data, what they look at most, what would slow them down. A page is done when it is easy to complete and use, not when every field exists.

**A thin brief is not a thin page.** Build every page as a domain expert would: what a real user of this record needs to work with it day to day — fields, related lists, statuses, actions, field companions — even when the brief names only a few of them. Each addition passes the subtract check; the plan lists what you added beyond the brief and why. *Fill the page as a domain expert* in `./references/design-judgement.md`.

**Judge the rendered page, not the schema.** Empty or unbalanced islands, missing group headers, cut values and spacing defects are invisible in the schema. Review and finish every page on its rendered form, compared with a native Creatio page on the same template.

**The native look wins.** When a general-purpose design skill (frontend-design, ui-ux-pro-max, taste and the like) is loaded too, this skill wins for Freedom UI pages: the base Creatio look over a distinctive one.

## When rules collide

clio's rules come before all of these: what its `core-rules` and guides say to ask the user or confirm before a tool runs holds even where a rule below says to act in the same run or without asking. This skill does not restate them.

Apply the first that decides:

1. **The user's decision in this task**, taken through *The consistency guard* in `./references/design-judgement.md` (state the conflict, offer the options, record the choice).
2. **What the stand already renders** — for styles only (panel chevron, border, radius, spacing within the spacing grid, colours, label position, chart and tab style), measured, not remembered: this page and the other pages of this app or environment (*Match existing styles* in `./references/layout-mechanics.md`). When the stand has no convention of its own, the style values this skill names apply; a shipped page shows what looks native, but it is not a convention to follow. Two styles stay this skill's whatever the stand does: the label position on S and M mini pages and modals (`above`, *Label position* in `./references/page-dialogs-and-mini.md`) and saturated lookup chip colours, never pastel (*Lookup chip colours* in `./references/accessibility-and-colors.md`). Sizes and layout limits are rules of this skill (rule 4), not styles.
3. **The component or template contract** — what `get-component-info` and `list-page-templates` return for the target environment.
4. **The layout and behaviour rules of this skill** — a native page that breaks one (an unbalanced column, a field cut by an ellipsis) does not overrule it.
5. **Judgement** — `./references/design-judgement.md` and `./references/visual-judgement.md`.

Every rule has one of three strengths, stated in its home section when it is not obvious:

- **pass/fail** — checkable with a tool or a measurement; a miss is a defect.
- **default** — do it unless the plan names the reason not to.
- **heuristic** — a signal for judgement; name your reasoning in the plan.

An example in a rule (a field name, a template name, a caption, a value) shows the rule on one case; the rule is the sentence around it.

## Where to read — by task

The references are split by what you arrive with:

- **A kind of page** → its `page-*.md` file in `./references/`, read whole: `page-record.md`, `page-list.md`, `page-step-by-step.md`, `page-dialogs-and-mini.md`. Kinds without a file of their own (dashboard, worklist, feed, settings, AI approval) are in `./references/page-patterns.md`.
- **One element** → its section in a `block-*.md` file in `./references/`: `block-fields.md` (fields, lookups, chips, guidance, connections), `block-lists.md` (columns, related lists, read-only lists), `block-actions.md` (buttons and menus), `block-widgets.md` (metrics and charts).
- **Before every `update-page`** → look up `./references/layout-mechanics.md` by section: list its headings, then read the section for the element you are placing — start with *Choosing the component (source of truth)*, and resolve every component name through `get-component-info`, never from memory.
- **Contrast, colour, charts, tabs or custom components** → look up `./references/accessibility-and-colors.md` by section: list its headings, then read the section for the element you are placing.
- **An audit** → read `./references/review-checklists.md` whole only for a full audit; for one check, look up its section by heading.

**Read a large reference by section, never whole.** List its headings with their line numbers (`grep -n '^#'`), then read that one section's lines (the file-reading tool's offset and limit, or `sed -n '<from>,<to>p'`). A read with no offset or limit, a full-file shell `cat`, and a series of ranged passes that walks the whole file each cost a full read, and a truncated `cat` also hides the part it cut off. The `page-*.md` files are short and read whole.

| Task | Read, in this order |
|---|---|
| Any new page | `design-judgement.md` *Before choosing a template*, *Which page shape* → `page-patterns.md` for the kind → the `page-*.md` file |
| Record page | `page-record.md` → `block-*.md` sections for its elements → `layout-mechanics.md` |
| Section list or worklist | `design-judgement.md` *Filter, search or both* → `page-list.md` (worklist: `page-patterns.md` *Worklist*) → `block-lists.md` *List columns* |
| Related list | `block-lists.md` *Related lists*, *List columns*, *Read-only detail* → clio `get-guidance name=related-list` |
| Mini page, modal, add or edit form | `page-dialogs-and-mini.md` → `ux-writing.md` §3 |
| Step-by-step page | `page-step-by-step.md` |
| Charts and metrics | `design-judgement.md` *Which chart* → `block-widgets.md` → clio `get-guidance name=dashboard-and-home-page-layout` and `name=widget-color-and-icon` |
| Dashboard or home page | `page-patterns.md` *Overview, dashboard and home page* → clio `get-guidance name=dashboard-and-home-page-layout` |
| Captions, messages, errors, empty states | `ux-writing.md`, the section for the text |
| Checking the built page | `visual-check.md` (the minimum check) → `review-checklists.md` *Self-critique before delivering* |
| Full audit | `review-checklists.md` whole → `accessibility-and-colors.md` *Verifying accessibility on the rendered page* → `visual-check.md` |
| One check | its section in `review-checklists.md` by heading → the home section the item names |

A page built or reviewed without the matching references is unfinished work, even if it happens to look right.

## Terms

Words this skill uses in its own sense; clio and the component docs name everything else.

- **Island**: a white rounded container on the page background holding one block, such as the profile, a group of fields, metrics or a related profile. *Card* alone means the same surface (*New island / card container — standard settings* in `./references/layout-mechanics.md`); *card options* are a choice control, and a *card view* is a way to show a list.
- **Profile island**: the template's profile container, `SideAreaProfileContainer` (or `TopAreaProfileContainer` on a template with a top profile).
- **Side column** (also *left column*): the template's narrow column of islands. **Content area** (also *wide part*): the rest of the page, usually with tabs.
- **Panel header**: the title row of an island, a field group or a related list, with the title, the chevron and the tools area (*Actions in a panel header* in `./references/block-actions.md`).
- **Chevron, toggle, switch**: a panel's collapse control (`toggleType` of `crt.ExpansionPanel`, *Native appearance* in `./references/layout-mechanics.md`); the toggle buttons that open side panels (`crt.ButtonToggleGroup`); the on/off field control (`crt.Switch`).
- **Content group, page group**: the two button groups of the record page header, actions on the record's content and actions on the page itself (*The record page header* in `./references/block-actions.md`).
- **Data tab**: a tab of records or fields, as opposed to an Analytics tab of charts.
- **Subtract check**: take a block away in your head; if the user loses nothing, it goes (*Design principles* in `./references/design-judgement.md`).
- **Check window**: a browser window about 1470 × 830 px (`window.innerWidth` 1440–1600, `window.innerHeight` 780–880), where every rendered rule is measured; the *first screen* is what it shows before any scroll (*The minimum check* in `./references/visual-check.md`).

## Core rules

Each line is the rule and its check; the full rule, its reasons and exceptions are in the named section.

- **Components come from the catalog, composites from their whole recipe.** Resolve every `crt.*` type with `get-component-info`; for a Designer combination (Expanded list, Attachments, Approval list…) fetch `get-component-info composite='<caption>'`, build every part it names, and name the recipe and its parts in your evidence. *Choosing the component (source of truth)* in `./references/layout-mechanics.md`.
- **Choose the template before `create-page`.** The template cannot be changed afterwards; a record with ordered stages takes the template with the progress bar and gets its DCM case in the same run, and the template stays when the case is set up later. Resolve names with `list-page-templates`. *Choosing the page template* in `./references/page-record.md`.
- **Keep the stand's style.** Before building, read the style conventions of this page, the app's other pages and the environment's custom pages, then a shipped page on the same template, reuse them for every element and name them in the plan; sizes and layout limits stay this skill's rules. Never restyle components across a form. All expansion panels on a page, side islands included, set one chevron style (`toggleType`) explicitly. Custom CSS (`styles`, `classes`, raw-CSS `extraStyles`) only after native inputs are exhausted, with an upgrade-risk warning and the user's confirmation. *Match existing styles*, *Native appearance*, *Custom CSS* in `./references/layout-mechanics.md`.
- **Grid mechanics.** Read the container's column count before placing fields; stack ExpansionPanels full width, never side by side. *Layout coordinates and container nesting*, *Containers for grouping inputs* in `./references/layout-mechanics.md`.
- **Spacing grid.** Containers you add space on the 8–32 px scale by keyword (pixels only for 12 and 32, with a reason), smaller the deeper inside a card and even on one level; islands, tabs and template containers keep their native recipe. *Spacing grid* in `./references/layout-mechanics.md`.
- **No empty layout gaps.** Inside each container, number rows 1, 2, 3… with no skipped row, counting the rows its existing children — the template's included — already take; only a container you create starts at row 1. *Layout coordinates and container nesting* in `./references/layout-mechanics.md`.
- **An insert's `index` counts the children the parent already has — the parent template's included**, not only the inserts you emit. Read the parent's node in the `get-page` bundle before you set it; in a grid container the order in `items` follows `layoutConfig` row, then column. Worked example and several inserts into one parent: *Layout coordinates and container nesting* in `./references/layout-mechanics.md`.
- **A balanced, aligned record page.** The left column reaches the length of the right content, filled only with blocks that pass the subtract check; a component placed among fields lines up with them on both axes (within 2px on the rendered page). *Balance the page* in `./references/page-record.md`, *Component alignment* in `./references/layout-mechanics.md`.
- **Fields.** Required fields are the real minimum and sit on the first screen (default); few-value lookups are dropdowns (`simple-lookup` on a column of your own, `mode: "List"` on an inherited one); status-like lookups get colored chips by meaning, a saturated colour stored on every value, never a pastel (*Lookup chip colours* in `./references/accessibility-and-colors.md`; how to set them: clio `get-guidance name=lookup-colors`); non-obvious and read-only fields get a placeholder or tooltip as localizable strings. *Required fields*, *Lookups and status chips*, *Field guidance* in `./references/block-fields.md`.
- **Every field on a mini page or a modal sets `labelPosition` explicitly: `above` on an S or M page, whatever the stand does; on an L or XL page the position is your choice.** *Label position* in `./references/page-dialogs-and-mini.md`.
- **Lists.** Every related list is editable inline and also gets a page for adding and editing: a mini page, a full page, or a mini page to add and the full page to open; only a tiny list (a few short columns) goes without a page, and inline is off only when the user asks. Its panel follows the stand's panel style, else the Designer's panel settings, with the page's one chevron style. Every column gets a width: values whole and the list's width filled at the check window; a horizontal scroll is the last resort, after narrowing and removing columns, with the name and status visible without it; a cut value fails. *Related lists*, *List columns* in `./references/block-lists.md`. On a list page, filters go before `SearchFilter`: *Filters and search* in `./references/page-list.md`.
- **Field companions.** A deadline the user acts on soon gets a timer with a caption, explicit colours and only true states (hidden on an empty date, negative once passed); a business Contact or Account gets its profile island; an amount gets a metric or chart only when it answers the page's question — in its own island or beside the data it sums, every compared measure present. *Field-driven companions* in `./references/page-record.md`.
- **Analytics is supporting information.** Side-column tiles are small, in an island under the profile, or above it when their figures are the page's answer; on a record page the tiles of one metric row are one size with one-line titles; a chart standing on a data tab is at most 6 rows, so the list it sums up starts on the first screen of the tab. Several measures of one record are one series with no legend; a chart that needs its legend goes into its own expansion panel; an Analytics tab only from four charts. *Charts and metric tiles* in `./references/block-widgets.md`.
- **Every action has one place, by what it belongs to:** header buttons for the key actions of the record's current state, within the header's two groups and limits, the *Actions* menu for other actions on the record, next to the block it acts on (its header or under its fields), or on its related list; an action that changes one field is that field; trimming the header moves actions, it never removes them. *Where an action goes*, *The record page header* and *Actions in a panel header* in `./references/block-actions.md`.
- **Accessibility basics on every page.** Text contrast ≥ 4.5:1 (large text ≥ 3:1), every component has a real accessible name, colour is never the only signal. *Creatio accessibility baseline* in `./references/accessibility-and-colors.md`.
- **Check the rendered page before calling it done.** Run the minimum check in `./references/visual-check.md` in a browser window resized to about 1470 × 830 px, the check window, on every tab against a native page on the same template and start your answer with its filled report block; then answer *Self-critique before delivering* in `./references/review-checklists.md` in writing; fix what is weak and check again. Seeing that the page opens with data is not this check.

## Page creation workflow

1. **Scenario**: the page's one question, its users, primary and secondary tasks, and whether it is a monitor, a worklist or a report (`./references/design-judgement.md`).
2. **Pattern, template and the stand's conventions**: the page's pattern in `./references/page-patterns.md`, its template from `list-page-templates`, and the stand's style conventions (*Match existing styles* in `./references/layout-mechanics.md`); for a complex page, two structurally different options chosen on written criteria.
3. **Structure**: header, primary display field, required fields, tabs, groups, islands, related lists, companions and metrics — the most prominent block answers the page's question.
4. **Actions**: header actions by the record's state, menu and row actions, confirmations, progress and undo.
5. **Fields and copy**: order, labels, placeholders, tooltips, defaults, required marks, lookups (`./references/ux-writing.md`).
6. **Proposal**: `./assets/templates/page-design.md`, when you design before building.
7. **Build, then check**: the minimum check and the self-critique, as *Check the rendered page before calling it done* in Core rules says; fix and check again.

## What to deliver

| Output | Template or section | Required |
|---|---|---|
| Page design proposal | `./assets/templates/page-design.md`, its *How it will be checked* section included | when you design a page before building it |
| Built page | the filled minimum check report block first (*The minimum check* in `./references/visual-check.md`), before any summary of what was built; then your plan's record per list, companion and action place, the self-critique answers, and *Report a delivered design* in `./references/review-checklists.md` | after every built page; a page without the report block is not done, and what you could not measure goes into its *Not checked* line |
| Audit | `./assets/templates/audit.md`, following *Audit output template*, *Citing the source of a finding* and *Severity model* in `./references/review-checklists.md`; for a full audit also the scored *Quality rubric* there | for every audit |
| Verdict file | `./assets/templates/verdict.md`, per *Verdict file* in `./references/review-checklists.md` | for a full audit or acceptance run |
| Pixel review | `./assets/templates/pixel-review.md` | on request |

## Product telemetry — this skill has no workflow of its own

This is an **overlay**: the enclosing flow (app creation, migration, mobile conversion, branding) reports its own stages, and a second session from this skill would double-count, so emit none. The one exception is a **standalone** run: invoked directly, with no other flow of this toolkit (CAADT, the Creatio AI App Development Toolkit) active, a run that changes the environment is a targeted edit — emit the `app-maintenance` stages from `../../context/product-telemetry.md` (`workflow_started`, `plan_skipped`, `work_item_completed`, `workflow_completed` / `workflow_failed`). Telemetry is non-blocking and never gates the review or the edit.
