# Record page

Use this reference for what a record page holds beyond its layout: the template, field groups and the companions some fields need. Read it whole when you build or review a record page. The layout itself (what the first screen carries, islands and their recipe, balance, the spacing grid, expansion panels, component alignment) is clio `get-guidance name=page-modification-layout`: read it before this file. Grid mechanics are in `layout-mechanics.md`, single elements in the `block-*.md` files. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (clio `get-guidance name=page-modification-design`, *Rule strength*).

## What the page must do

The template fits the composition, the header carries the decision, state is on the first screen, each tab answers its own question, and a long page is split into tabs and groups: `page-modification-layout`, *What the page must do*. The template is chosen before `create-page`: *Choosing the page template* below.

## Page composition

Ready templates, controls in proper containers (buttons: *Button placement* in `block-actions.md`): `page-modification-layout`, *Page composition*. A dense or overloaded layout is a fix or a question for the user: `page-modification-design` principle 4; the recheck also covers *Field groups* below. How dense the page should be: `design-judgement.md`, *How dense*.

### Choosing the page template (before you create the page)

The template decides which slots exist and where. It is fixed at `create-page` and cannot be swapped afterwards; changing it means a new page and a re-authored body. So derive the template from the intended composition before `create-page` (pass/fail).

- **Choose from `list-page-templates` on the target environment (pass/fail).** Template names are version- and environment-specific; do not author one from memory or assume the default form page.
- **A record with stages needs the template that ships the stage progress bar (DCM) (pass/fail).** Create it from that template so the bar sits in its native slot; hand-placing a bar into a default page rebuilds a template slot and drifts from the native look. On a recent build it is `PageWithTabsAndProgressBarTemplate` ("Tabbed Page with Progress Bar"); look up the exact name on the stand, and confirm with the developer when several look similar.
- **A record with stages gets its stages set up in the same run (pass/fail).** The bar renders from a DCM case of the object, so set up the case (stages from the record's status) together with the page. When the set-up waits for the user under clio's rules (*When rules collide* in `SKILL.md`) or the user does not want it now (for example, declines to install a package it needs), keep the progress-bar template and its bar component as they are: the user sets up the case later. Never swap to a template without the bar for this reason; the report says the bar fills once the DCM case is set up.
- The template also decides header above tabs vs a side profile (*Balance the page*), record vs list vs dashboard page, and the mini-page template for quick add.
- **Scaffolded pages are fixed to their template too.** `create-app-section` and `create-app` generate list and form pages on a default template. When the record needs another one, decide it at planning time: create the record page with `create-page` on the right template and register it as the section's page, or recreate the scaffolded page on it.
- If the page already exists on the wrong template, say so and offer the recreate path with its cost (new page, body re-authored, add and edit registrations updated) instead of silently patching it.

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

- Use field groups to divide information, nested at most two levels; tabs and groups for large datasets.
- Put related fields next to each other (same group, adjacent rows), so the two columns read as pairs.
- A process with clear steps gets a stepper (*Step-by-step page (stepper)* in `page-step-by-step.md`) or business rules that reveal later fields as earlier ones are filled.

### Field groups

- **A group is a meaningful block (heuristic, except the single-field case).** A group, tab or island holds a coherent block of related fields; three or four fields is a signal to check against the page's question, not a quota (`design-judgement.md`, *Design principles*, "Rules are not counts"). A group with one data-entry field is a defect: merge it or add the fields of its block. A two-field group is a warning sign: combine it with a related group or pull in the rest of the block. Never split one business block into tiny groups. The same holds for an island: a side island with one field fails, except a related-record profile island (*A Contact or Account field gets that record's profile island*), which shows the record's profile, not only its lookup.
- **A long group is split by meaning (heuristic).** A group of more than about ten fields, or one that takes more than a screen, becomes several groups named by what they hold (*Term and renewal*, *Commercial terms*, *Signature*): a long group scrolls its own caption away while the user fills it, and a caption per block lets the user find a field without reading the whole list.
- **A group caption never repeats its tab's name (pass/fail).** A tab *General information* holding a panel *General information* says the same thing twice. Caption each group by its content; a tab that holds one group drops the group caption.
- **Fill out the main information block (default).** The profile island plus the first tab carry the core attributes a user expects for the record type: owner, type or status, key dates, not `Name` alone.

## Field-driven companions

Some fields imply a component beside them. A deadline's timer and a business contact's profile are part of "the field is done" (default): without them the user does date math or navigation the page should do. An amount's analytics depends on the page's question (heuristic). Resolve each with `get-component-info` (`search='indicator' | 'gauge' | 'chart' | 'timer' | 'profile'`, `composite=` for ready combinations).

### An amount field gets analytics when the page asks a question about it

- **Applies to** any money or quantity field (total, amount, price, cost, budget, revenue, hours, quantity), entered or calculated, on a record or section page.
- **First name the question (heuristic)** the user brings to the page about the value: within the limit? how much paid and how much remains? plan vs actual? Add a metric only to answer such a question, and name it in the plan. With no such question (a line amount on an add mini page, a price the user only reads), the field stays alone.
- **The metric says something the field does not (heuristic):** a rollup across child records, paid vs remaining, plan vs actual, an average per unit or period, a share of a larger total, a count with its sum for a related list.
- **Placement (default):** *Charts and metric tiles* in `block-widgets.md`. A calculated amount also gets the read-only tooltip (*Field guidance* in `block-fields.md`). An amount that belongs to a set of records also gets its aggregate on the section page's Dashboard component, where users compare records.
- Anti-patterns: a page that exists to judge an amount (a budget, an invoice against its limit) with no rollup, comparison or trend; a metric repeating the field's value; a metric on a page that asks no question about the amount; a wall of icon-less amount widgets at zero spacing.

### A deadline field gets a timer beside it

- **Applies to** a point in time the user must act before within the page's working horizon: due date, expiry, valid-until, SLA response or solution time, next inspection, expected close date. A far date months away (a project's planned end) is not one and gets no timer. When the page's question needs the time left to such a date and the target version has no native way to show it, the date stands alone, with no timer and no field kept current by a process, and the plan marks the time left as not implemented.
- **Add a timer next to the date (default)**, in the same island or group on its own row under it, aligned per *Component alignment* in `layout-mechanics.md`, bound to the date column, so the user reads time left or overdue at a glance. Keep the date visible: the timer complements it.
- **The timer says what it counts and shows its state in color (pass/fail):** a visible caption (*Time to inspection*), `positiveTextColor` green while there is time, `negativeTextColor` red when overdue, and a `negativeTextValue` such as *Overdue*, so the state does not rest on color alone. Check that the caption renders. The reference for placement, format and copy is the `Cases_FormPage` example in `get-component-info crt.Timer`. If the target catalog has no timer (`get-component-info search='timer'`), say so and offer the closest native alternative, not a countdown field maintained by a process.
- **A timer shows only a true state (pass/fail on the rendered page).** It is hidden while its date is empty (a visibility rule on the date): *0hr 0min left* on an empty date is false. Once the date has passed it shows the negative text in the negative colour: *Time is up* in green fails. Check both states on the rendered page.
- Where the deadline drives state (at risk, overdue), show it through the record's existing status or stage indicator, never color alone (`accessibility-and-colors.md`).
- Anti-patterns: a bare `Due date` on a page whose purpose is to act before it; a "Days left" field kept current by a scheduled process; a timer without its date, or on another tab.

### A Contact or Account field gets that record's profile island

- **Applies to** Contact, Account and comparable lookups that name a business relationship (responsible, primary contact, customer, supplier, owner): someone the user needs to reach. Audit lookups (Created by, Modified by) are out of scope.
- **Add a related-record profile island (default)**: the linked record's name (with photo where available), job title, company, phone, email and the platform's communication options, read-only, in its own island in the side column, captioned for the relationship (`Primary contact`, `Customer`). Get the assembly from `get-component-info` (`search='profile'`, `composite=` for communication options).
- **Keep the lookup field (pass/fail)** in the form. The island is its read-only expanded view, not a second place to edit it and not editable copies of the related record's fields.
- **Bind the island's visibility to the lookup (pass/fail)**, so an unfilled record shows no blank profile.
- Two related profiles stack vertically as two standard islands, never side by side; they are the natural way to fill the left column (*Balance the page*).
- Anti-patterns: a Contact lookup and nothing else; `Email` and `Phone` re-added as editable fields; a "related" profile built from the current record's own fields.

## Traps

- A new side island holds only `Name` → *Field groups*.
- Fields in schema order instead of fill order → *Field layout and order* in `block-fields.md`.
- A tab strip with one meaningful tab, two tabs showing the same fields, islands separated by drawn borders, shadows or backgrounds → `page-modification-layout`, *Typical mistakes*.
