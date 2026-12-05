# Record page

Use this reference for what goes where on a record page: template, islands, balance, groups and the companions some fields need. Read it whole when you build or review a record page; components and grid mechanics are in `layout-mechanics.md`, single elements in the `block-*.md` files. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (`SKILL.md`, *When rules collide*).

## What the page must do

- **The template fits the composition (default)** — side profile column, header above tabs, or the progress-bar template for a staged record (*Choosing the page template (before you create the page)*). Native shapes and island look: *What native Creatio looks like* in `visual-judgement.md`.
- **The header carries the decision (default).** If the page exists to make a decision (Approve, Escalate), that decision is in its header buttons for the record's current state, both outcomes of a two-outcome decision included (*Where an action goes*, *The record page header* in `block-actions.md`). An action on the record may instead sit in the profile island that shows it (*Button placement* in `block-actions.md`).
- **State is in the first screenful (default)** — stage, overdue, at risk, approved — via the stage progress bar or a status in the profile island, never in a later tab.
- **Each tab answers its own question (heuristic)**, so two tabs never show the same grid of fields; a tab strip needs two or more meaningful tabs (*Tabs, sections or separate pages* in `design-judgement.md`).

## Page composition

- Use ready page templates; they carry standard spacing and alignment. Spacing: *Spacing grid* in `layout-mechanics.md`.
- Put controls in proper containers, not loose on a grid where alignment breaks (buttons: *Button placement* in `block-actions.md`).
- **A dense or overloaded layout is a fix or a question for the user, never an optional refinement (default).** Before calling a page done, reread the rendered page against *Balance the page*, the spacing in *New island / card container — standard settings* in `layout-mechanics.md` and *Field groups*. How dense the page should be: `design-judgement.md`, *How dense*.

### Choosing the page template (before you create the page)

The template decides which slots exist and where. It is fixed at `create-page` and cannot be swapped afterwards; changing it means a new page and a re-authored body. So derive the template from the intended composition before `create-page` (pass/fail).

- **Choose from `list-page-templates` on the target environment (pass/fail).** Template names are version- and environment-specific; do not author one from memory or assume the default form page.
- **A record with stages needs the template that ships the stage progress bar (DCM) (pass/fail).** Create it from that template so the bar sits in its native slot; hand-placing a bar into a default page rebuilds a template slot and drifts from the native look. On a recent build it is `PageWithTabsAndProgressBarTemplate` ("Tabbed Page with Progress Bar"); look up the exact name on the stand, and confirm with the developer when several look similar.
- **A record with stages gets its stages set up in the same run (pass/fail).** The bar renders from a DCM case of the object, so set up the case (stages from the record's status) together with the page. When the set-up waits for the user under clio's rules (*When rules collide* in `SKILL.md`) or the user does not want it now (for example, declines to install a package it needs), keep the progress-bar template and its bar component as they are: the user sets up the case later. Never swap to a template without the bar for this reason; the report says the bar fills once the DCM case is set up.
- The template also decides header above tabs vs a side profile (*Balance the page*), record vs list vs dashboard page, and the mini-page template for quick add.
- **Scaffolded pages are fixed to their template too.** `create-app-section` and `create-app` generate list and form pages on a default template. When the record needs another one, decide it at planning time: create the record page with `create-page` on the right template and register it as the section's page, or recreate the scaffolded page on it.
- If the page already exists on the wrong template, say so and offer the recreate path with its cost (new page, body re-authored, add and edit registrations updated) instead of silently patching it.

### Island structure

- On a complex record page, prefer islands: record header; profile island for key stable data; metrics, widgets and charts; related record profiles; progress bar; tabs and collapsible expansion panels for secondary information.
- **Avoid long, unstructured record pages (default).** When reaching an area takes more than about two screens of scrolling, split the information into tabs and groups so the user reaches it in one click.
- Avoid mixing one-column and two-column fields in one group unless it improves reading flow.

### Balance the page

**The left and right areas are proportional in length (default, checked on the rendered page).** Test with the first tab open: the left column ends roughly level with the bottom of the right area's content; it fails when it ends above the right area's middle. Judge the rendered height, not the schema.

- **Fill the left column with more islands, not one or two extra fields (default).** The record template ships one left island. When the right area is long, add a second (and if needed a third) left island below it with the same settings (*New island / card container — standard settings* in `layout-mechanics.md`) and distribute key stable fields into them until the test passes.
- **Fill it only with what the user needs on this page (heuristic):** key stable fields, a related-record profile, a metric that answers the page's question. Every block passes the subtract check: remove it; is anything lost? Decorative widgets, a metric that repeats a field and placeholder groups fail it.
- **With more than two islands in the left column, collapse the longer ones under the profile until every island's title is on the first screen (default).** The first screen is what the check window shows before any scroll (*Required fields* in `block-fields.md`); the user folds away what is not needed now and reaches the next island without scrolling. The profile island never collapses, and an island of a few lines stays open as a plain titled island: a metrics island of a few tiles, or an island of a few key fields.
  - The order is the profile island first, the metrics island directly under it (or above it, *Charts and metric tiles* in `block-widgets.md`), then the other islands.
  - The island itself is the collapsible block: one island, one `crt.ExpansionPanel` with the island's own recipe set on the panel (*New island / card container — standard settings* in `layout-mechanics.md`), its title and chevron the same as every other panel on the page (one chevron style per page, *Native appearance* in `layout-mechanics.md`).
  - Its header takes icon buttons only, and only while the title and the icons fit one line (*Actions in a panel header* in `block-actions.md`).
  - Stack the islands in a flex column with the template's own gap between them: the side container's default `small`, 8 px, measured between the three side islands of the shipped `Tasks_FormPage` on `PageWithTabsFreedomTemplate` (10.3.1281); a stand whose template measures otherwise wins (*Match existing styles* in `layout-mechanics.md`). The flex column lets a collapsed island give its space back (*Flex vs Grid* in `layout-mechanics.md`).
- **Small single-value status islands may stack in the left column**: one metric or status per island, with an icon and, where relevant, a state badge, rather than one island of unlabeled numbers.
- **An empty side column is filled first, then dropped (default).** When the side column holds one or two fields (a lone `Name`), move the record's key stable fields into it from the content area (status, owner, key dates, the amount the page is about) until it passes the test above. Only when the object has nothing worth moving does the template change: take the one with the profile island on top, above the tabs (resolved with `list-page-templates`).

### Contextual side panel

**Reference information or tools that accompany a record go in a contextual side panel, not in the page body or a modal (default).** Use a right-docked panel the user opens from the header and can close (a customer summary while handling a case). Reuse the platform's ready panels (attachments, communication) instead of rebuilding them.

### Article page

**A content page uses a full-width reading column, not the record field grid (default).** Long-form text (knowledge-base article, note, digest) is one full-width rich-text column with a short meta row above it (type, last updated, author), in the predefined typography presets; no side profile islands.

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
- A tab strip with one meaningful tab, or two tabs showing the same grid of fields → *What the page must do*.
- Borders, shadows or backgrounds drawn on islands to separate them → *Native appearance* in `layout-mechanics.md`.
