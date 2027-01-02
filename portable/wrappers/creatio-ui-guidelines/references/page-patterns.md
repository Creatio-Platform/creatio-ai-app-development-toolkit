# Page patterns

The product judgement for each kind of page: the one question it answers, when to use it and when not, and the traps that make a correct-looking page fail its user. How to build each kind — grid, components, sizes, colours, placement — is the clio guide the section points to; this file does not restate it.

- Choosing the kind: `design-judgement.md`. Component choice and the stand's conventions: `stand-and-components.md`. Native look and colour: `visual-judgement.md`. Wording: `ux-writing.md`.

## Before you pick a pattern

- **Know the page's one question, its user and the kind of screen first** (*Before choosing a template* in `design-judgement.md`); the pattern follows from them (*Which page shape*). The template is fixed at `create-page`, so decide the pattern before creating the page.
- **Where a pattern has no Creatio equivalent,** say so in the output and offer the nearest native shape; never approximate with custom components. Example: a workflow or automation canvas has no node-graph component for pages (processes are built in the process designer); prefer a sequential list of steps where branching is not the point.
- **Judge the result with questions, not counts** (*Design principles* in `design-judgement.md`): run *The five checks* in `visual-judgement.md` on the rendered page.

## Section list page (list report)

- **Answers:** which of many records of one object need my attention, and lets me act on them.
- **Use when** people find, compare and act on many records of one object. **Not when** one record is needed in depth (record page) or the content mixes object types (a feed).
- **Narrowing the list:** folders are the saved views — static for a hand-picked set, dynamic for a saved filter — one for every subset a role returns to. Quick filters cover the two or three axes people narrow by most (owner, period, status); a section checkbox ("Show closed", "Only mine") covers one frequent yes/no. Search finds a known record by name or code; the advanced filter takes the rare complex cases. Which tools a list needs at its volume: *Filter, search or both* in `design-judgement.md`.
- **Bulk actions** only when people routinely do the same thing to many records; otherwise multi-select is noise. A long or destructive bulk action follows *System status and progress* and *Confirmations and destructive actions* in `ux-writing.md`.
- **Traps:** a quick filter per column; an active filter that is not visible, so an empty result looks like lost records (*Empty states* in `ux-writing.md`); more than one status mark per row; hover-only actions keyboard users cannot reach; restyled headers or zebra rows instead of the native list; no count of the selection; selecting the visible page when the user meant the whole filtered set; no path to the records a bulk action failed on (*Errors: prevention, then recovery* in `ux-writing.md`).
- **Build it** per clio `page-modification-fields-and-lists-details`, *Section list page*, and `page-modification-containers`, *List page slots*, read whole.

## Record page

- **Answers:** everything about one record its user needs now — identity, state, and the next decision.
- **Use when** one record is worked in depth with its related records. **Not when** the task is changing many records (list page with bulk actions) or finding an unknown record (list page with search).
- **Tabs disclose, they do not store:** each tab answers "which related set do I need now" — a feed, a form, related lists, metrics with charts, or a scored assessment. Tabs vs sections vs separate pages: *Tabs, sections or separate pages* in `design-judgement.md`.
- **Traps:** forty fields with no groups; asking at creation for data needed only later.
- **Field companions:**
  - A status tile shows a state badge where the state matters, and every number on it is labelled.
  - When the catalog has no timer, say so; never a countdown field maintained by a process.
  - A deadline's state (at risk, overdue) shows through the record's existing status or stage indicator, never colour alone.
  - The profile island is for lookups that name a business relationship (customer, contact, supplier, owner, responsible); audit lookups (Created by, Modified by) are out of scope.
  - Two related profiles stack vertically as two standard islands, never side by side.
  - A "related" profile is never built from the current record's own fields.
  - Email and Phone under a profile stay read-only; never re-added as editable fields.
- **Build it** per clio: timer — `page-modification-fields-and-lists`, *Special and choice controls*; profile island — `page-modification-layout`, *Balance the page*; amount analytics — `page-modification-widgets`, only when the page asks a question about the amount (name the question and the metric in the plan). Component lookup: `get-component-info` (`search='timer' | 'profile' | 'indicator'`, `composite=`).

## Overview, dashboard and home page

- **Answers:** what is the state of this area now, and does anything need me. A dashboard is one screen used daily or weekly; if it needs scrolling or explaining, it is a report.
- **Use when** someone checks a domain repeatedly and leaves when nothing is wrong. **Not when** the person always comes to do one thing — give them that thing (worklist).
- **Shape:** the list page's Dashboard component, a dashboard page, or a home page. A home page has one of five kinds, chosen by the work of the person who opens it: *Choose the kind* in `page-home.md`. Chart type: *Which chart* in `design-judgement.md`.
- **The user owns the layout:** a dashboard's title is a selector over the dashboards folder, not the page heading; widget size and colour scheme are user settings, so the layout must survive a resize. Filters are set per widget in its data settings; there is no filter bar to draw. A list on an overview is capped and links to the full list.
- **Groups sit tight (pass/fail on the rendered page).** Each group caption sits directly above its own row with the standard small gap, the rows are separated by one gap size, and the content keeps the page's inner padding: no band of bare background under the title or between a caption and its widgets, and no caption closer to the row above than to its own. A group caption is optional; a page with one group needs none.
- **Traps:** nothing set apart, so nothing leads; metrics included because they were available; a chart answering no question; a widget titled with a headline instead of a report name ("Cases by channel"); a zero or undefined change shown in a good/bad colour; colour meaning up/down instead of good/bad (rising days-in-stage is bad).
- **Build it** per clio `get-guidance name=dashboard-and-home-page-layout`, read whole.

## A change and the records behind it

- **Answers:** what changed over a period, and which records changed it. The chart shows the change; the list under it, on the same filter, answers the user's next question "which ones?".
- **Rules:** the chart's start and end are labelled with their dates and totals, such as "1 Feb: 40" and "1 Mar: 52". A flow between stages has no chart type of its own: show the start and the end as two stacked bars split by stage, and tell the user.
- **Build it** per clio `chart-widget`.

## Worklist

- **Answers:** what do I do next.
- **Use when** there is a queue to work down — approvals, cases, exceptions. **Not when** people browse or compare (list page) or check health (monitor).
- **The sort is the design.** Order by what to do first (due date, priority, SLA), state the order and its reason in the plan, and start on "mine" and "urgent". Take the default-sort setting from `get-component-info` or a shipped list page via `get-page`; where the version has none, write the order down as not implemented.
- **Reuse the product's queues** (activity execution, agent inbox, next steps) instead of rebuilding them.
- **Traps:** rows too thin to triage, forcing open-and-back, or not saying why the row is in the queue; an empty queue that does not say there is nothing to do (*Empty states* in `ux-writing.md`); counts styled like KPIs so nobody clicks them.
- **Build it** as a section list page (*Section list page (list report)*).

## Master–detail

- **No Creatio page equivalent:** pages you author have no split list-plus-detail layout. Use a record page whose children show as an expanded list (clio `page-modification-fields-and-lists`, *Related lists*), or a list page that opens each record in its record page or mini page — never a split view faked with two islands.

## Workspace and multi-pane screens

- **Answers:** handle live work (a queue, a call, a chat) with the record open beside it.
- **Context or content:** a block the user only reads goes in a narrow side column; the block the user works in takes the wide column.
- **The shell stays as it is:** the app's own side panels (assistant, communication, notifications) are not part of the page and are not authored; do not rebuild them on it.
- **Build it** as one page whose work area is split into columns, per clio `page-modification-layout`, *Page composition*.

## Stage bar is not a stepper

- **Two components, two meanings.** The stage progress bar (`crt.EntityStageProgressBar`, DCM) is the record's lifecycle: record data, persistent, moved by the business process. The stepper indicator (`crt.StepperIndicator` with `crt.Stepper`) is the user's position in a task: it ends with the task and moves on Next. A reader asks the first "what stage is this deal at?" and the second "how much is left?". Look: *What native Creatio looks like* in `visual-judgement.md`.
- **A stepper only for a rare task.** Not for a task people do daily, and not when the steps are independent: then it is one form with groups.
- **Never put both in one flow.** A stage bar atop a mini page or dialog whose body has Back and Next leaves the user unable to tell which one Next advances. In a step flow the bar on top is the stepper indicator; the record's stage stays on the record page behind the dialog.
- **Build it** on the step-by-step template (clio `page-creation`, *Choosing the page template before creation*), step header per clio `page-modification-labels-and-text-details`, *Step header and captions*; stage colours per *Progress bars* in `accessibility-and-colors.md`.

## Panels, dialogs and mini pages

- **Answers:** show supporting context or collect a few inputs without leaving the page. Eleven fields make a page, not a modal (*Which container* in `design-judgement.md`).
- **Build it** per clio `page-modification-dialogs`, read whole, and `page-modification-layout`, *Contextual side panel*.

## Feed and timeline

- **Answers:** what happened with this record and what was said, in order.
- **Rules:** newest first for activity people act on; each entry reads who · what · when, the what carrying the weight; system events quieter than human ones and filterable. Never rebuild a feed from a list.
- **Traps:** every entry at one weight, so a large approval looks like a field edit; the feed on a back tab when it is the record's main working surface (on a case, the conversation tab comes first).
- **Build it** from the native Feed and Timeline components on a record tab, resolved with `get-component-info`.

## Composing a message

- **Answers:** what am I sending, to whom, and can I send it now.
- **Reuse, never build:** the composer is product-owned (feed, case and email composers, the communication panel).
- **Observed conventions:** recipients, editor and actions in three bands; tools that add to the message on the left, Send alone on the right; a reason the message cannot be sent is a state with its own message, shown before Send, not an error at Send.

## AI agents and approvals

- **Answers:** what did the agent do, on what basis, and do I accept it.
- **Reuse, never build:** the assistant lives in the shell's AI panel and agent inbox — never a hand-built chat on a page. On a record page approvals are the "Approval list" composite; build every part the `get-component-info composite='Approval list'` recipe names. An AI configuration page is a settings page with live consequences (*Settings and administration*).
- **A decision on agent output** shows what the agent did in plain language, what it produced, what it based that on, then approve · edit · reject, with edit as a first-class path because most approvals are "yes, but". The default and the initial focus are the safe outcome; the consequence wording: *Confirmations and destructive actions* in `ux-writing.md`.
- **Separate the voices.** An AI proposal never goes into a regular field, where it reads as a stored fact: it stays in its own captioned place (*Suggested priority*) until a person applies it, or its source is named in the tooltip.
- **Name the basis** of an AI result: which records, which period, which rule (*Based on this account's orders over the last 24 months*). Never a hedge without a basis (*I think*, *This is likely correct*).
- **Show confidence only where it changes what the user does**; where a threshold routes an item to review, show the threshold.
- **Group failures into patterns before showing them** — a list of patterns is a worklist, a list of incidents a log — and keep distinct causes distinct, since each has its own fix.

## Settings and administration

- **Answers:** how does this behave, and what changes if I change it.
- **Use** the product sections for system settings, lookups and permissions; an app's own settings page is a form page of grouped expansion panels.
- **Rules:**
  - Group by what the person wants to achieve, not by owning service.
  - State each setting's effect where the user meets it: a tooltip (`i`) on the field, or one short line under the field when every visit needs it, plus one line under the group's caption that says what the group does. Never a second column of explanations: it takes the place of fields and breaks the rhythm of the rows.
  - The fields fill two columns, so a group reads as pairs.
  - Show the effective value, including inherited or overridden.
  - For permissions, show what a role can actually do, not only the grant.
  - Keep dangerous settings apart and confirm them.
- **Traps:** a page that transcribes database rows with add/edit/delete instead of supporting the admin's tasks; a consequential switch worded like an ordinary preference.
- **Build it** per clio `page-modification-fields-and-lists`, *Special and choice controls* and *Field guidance*.
