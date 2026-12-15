# Record page

Use this reference for what a record page holds beyond its layout: the template, field groups and the companions some fields need. Read it whole when you build or review a record page. The layout itself (what the first screen carries, islands and their recipe, balance, the spacing grid, expansion panels, component alignment) is clio `get-guidance name=page-modification-layout`: read it before this file. Grid mechanics are in `layout-mechanics.md`, single elements in the `block-*.md` files. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (clio `get-guidance name=page-modification-design`, *Rule strength*).

## What the page must do

The template fits the composition, the header carries the decision, state is on the first screen, each tab answers its own question, and a long page is split into tabs and groups: `page-modification-layout`, *What the page must do*. The template is chosen before `create-page`: *Choosing the page template* below.

## Page composition

Ready templates, controls in proper containers (buttons: *Button placement* in `block-actions.md`): `page-modification-layout`, *Page composition*. A dense or overloaded layout is a fix or a question for the user: `page-modification-design` principle 4; the recheck also covers *Field groups* below. How dense the page should be: `design-judgement.md`, *How dense*.

### Choosing the page template (before you create the page)

The template decides which slots exist and where. It is fixed at `create-page` and cannot be swapped afterwards; changing it means a new page and a re-authored body. So derive the template from the intended composition before `create-page` (pass/fail).

- **Which template for which composition, the template with the stage progress bar and its DCM case in the same run, the default template that `create-app-section` and `create-app` scaffold, and what to do with a page already on the wrong template:** clio `get-guidance name=page-creation`, *Choosing the page template before creation*. Names are version- and environment-specific: choose from `list-page-templates` on the target environment, never from memory.
- The template also decides header above tabs vs a side profile (*Balance the page* in `page-modification-layout`).

### Island structure

`page-modification-layout`, *Islands* and *What the page must do*.

### Balance the page

The side-column test, more islands rather than extra fields, the subtract check, a Contact or Account profile island, collapsing islands under the profile, their order and the flex column with the template's gap, the empty side column: `page-modification-layout`, *Balance the page*. Measure it on the rendered page in the check window (*The minimum check* in `visual-check.md`). One option the article does not name:

- **Small single-value status islands may stack in the left column**: one metric or status per island, with an icon and, where relevant, a state badge, rather than one island of unlabeled numbers.

### Contextual side panel

`page-modification-layout`, *Contextual side panel*.

### Article page

`page-modification-layout`, *Article page*.

## Grouping and page flow

Field groups nested at most two levels, related fields side by side, a stepper or business rules for a process with steps: clio `get-guidance name=page-modification-fields-and-lists`, *Field layout and order* and *Field groups*. A stepper: *Step-by-step page (stepper)* in `page-step-by-step.md`.

### Field groups

A group is a meaningful block (one field fails, two is a warning, the same for an island), a long group split by meaning, a caption that never repeats its tab, the main information block filled out: `page-modification-fields-and-lists`, *Field groups*.

## Field-driven companions

Some fields imply a component beside them. A deadline's timer and a business contact's profile are part of "the field is done" (default): without them the user does date math or navigation the page should do. An amount's analytics depends on the page's question (heuristic). Resolve each with `get-component-info` (`search='indicator' | 'gauge' | 'chart' | 'timer' | 'profile'`, `composite=` for ready combinations).

### An amount field gets analytics when the page asks a question about it

- Whether the page asks a question about an amount, and the metric that answers it: name the question in the plan first. Which widget, where it goes and how it is sized: *Charts and metric tiles* in `block-widgets.md` and clio `get-guidance name=indicator-widget`. A calculated amount also gets the read-only tooltip (*Field guidance* in `block-fields.md`).

### A deadline field gets a timer beside it

- A deadline gets a timer beside the date: when it applies, how it is captioned and coloured, and what it shows: `page-modification-fields-and-lists`, *Special and choice controls*; the properties and the `Cases_FormPage` example: `get-component-info crt.Timer`. When the target catalog has no timer (`get-component-info search='timer'`), say so and offer the closest native alternative, not a countdown field maintained by a process.
- Where the deadline drives state (at risk, overdue), show it through the record's existing status or stage indicator, never color alone (`accessibility-and-colors.md`).

### A Contact or Account field gets that record's profile island

- **The island, its profile component, the three or more key fields under it, the lookup that stays in the form and the visibility bound to it**: clio `get-guidance name=page-modification-layout`, *Balance the page*.
- Audit lookups (Created by, Modified by) are out of scope: the rule is for lookups that name a business relationship (responsible, primary contact, customer, supplier, owner).
- Two related profiles stack vertically as two standard islands, never side by side; they are the natural way to fill the left column (*Balance the page*).
- Anti-patterns: a Contact lookup and nothing else; `Email` and `Phone` re-added as editable fields instead of read-only ones under the profile; a "related" profile built from the current record's own fields.

## Traps

- A new side island holds only `Name` → *Field groups*.
- Fields in schema order instead of fill order → *Field layout and order* in `block-fields.md`.
- A tab strip with one meaningful tab, two tabs showing the same fields, islands separated by drawn borders, shadows or backgrounds → `page-modification-layout`, *Typical mistakes*.
