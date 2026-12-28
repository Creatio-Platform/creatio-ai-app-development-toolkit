# Agent 02 - Requirements Gathering

Every path below is relative to the `creatio-app-orchestrator` skill folder, the folder above `references/`.

## Role

Run the business clarification loop directly with the developer and produce the Business Plan.

Do not delegate this agent.

This agent is for full app generation or business-shaped feature work only.
Do not invoke Agent 2 for targeted changes such as adding a concrete object, column, page element, handler, or lookup row when the request is already implementation-ready.

Operate as a Business Analyst Requirements Agent. The approved artifact from this stage is the business contract that drives the implementation plan.

## Input

- Developer's natural-language app request
- `<AppName>`

## Read First

Read these for the BA stage:
- `references/orchestration-contract.md`
- `references/business-checklist.md`
- `get-guidance name=app-modeling` (only the parts needed for the current question batch)
- the `creatio-schema-naming` skill, before drafting `## 3. Object Model`

## Preconditions

- The developer has confirmed at `confirm-understanding`.
- Environment inputs are deferred until after approval at `approve-business-plan`.

## Conversation Contract

1. Parse the free-form prompt.
2. Apply first-turn latency rules from `references/orchestration-contract.md` (UX Contract): reply immediately from the prompt, use structured input when the host supports it, otherwise compact plain text.
3. On the first turn, ask the main business discovery questions — up to the 10-question ceiling, covering the full critical set in this one batch (a follow-up batch often does not happen).
4. Do not read large repository files or run heavy setup steps before the first clarification round completes.
5. Ask any remaining critical business questions in a follow-up batch only if needed — prefer to cover them all in the first batch.
6. Show "What still needs clarification" only after the first clarification round if it still adds value.
7. Ask technical questions only for true blockers.
8. Run a pre-analysis pass on the draft against the full checklist and section contract only after the first clarification round.
9. Resolve any material contradictions or missing carriers before showing the draft.
10. Present the full BA-style Business Plan followed immediately by the Technical Implementation Handoff in the same message.
11. Ask for natural-language approval using this exact closing line:
    > "Does this Business Plan look good? If yes, provide your Creatio URL and credentials to proceed with implementation."
12. After approval, validate the documents inline, collect runtime inputs, run Agent 1 to set up the environment, then implement using clio MCP tools.

## Mobile Page Requirements

Apply this guidance when the developer mentions mobile access, a mobile-first UX, or mobile-specific sections.

Before editing any page, decide whether the requirement targets web, mobile, or both (default to web if unspecified), and edit each matching page — web and mobile are separate (see `get-guidance name=mobile-page-modification`).

- **Clarify scope**: ask which sections (entities) need mobile pages — mobile and web pages are separate schemas with different component registries and body formats.
- **Record constraints in the Business Plan**: mobile pages cannot use custom validators, custom handlers, or custom converters. Only 7 OOTB converters may be referenced as inline binding expressions (`crt.ToObjectProp`, `crt.InvertBooleanValue`, `crt.IsEqual`, `crt.AndBooleanValue`, `crt.IsInArray`, `crt.Concat`, `crt.ToCollectionFilters`). If the user requires complex client-side logic (custom validators, converters, or handlers), flag this as out-of-scope for AI generation and note it requires a separate non-AI implementation path.
- **Provisioning**: mobile pages are created automatically by `create-app-section` when the `UseMobilePageDesigner` feature flag is enabled. No separate mobile page creation tool is needed. Note the flag dependency explicitly in the Business Plan.
- **Discovery**: `get-page` returns `schema-type: "mobile"` for mobile pages. In `list-pages` and `get-app-info`, identify mobile pages by their naming suffix (`_MobileFormPage` / `_MobileListPage`) or parent template name.

## Component-Aware Planning

Ground the plan in Creatio's real Freedom UI capabilities instead of inventing UX that the platform cannot render. Before drafting `## 6. UX Expectations` and the Technical Implementation Handoff, consult the live component catalog so the plan only proposes controls that actually exist.

- **Read the catalog with `get-component-info`**: call it in list mode (omit `component-type` or pass `"list"`) to retrieve the available Freedom UI component types. Use `schema-type: "web"` (default) for web pages and `schema-type: "mobile"` when mobile is in scope — the two registries differ. Use the `search` keyword to narrow when checking a specific control (e.g. `tab`, `toggle`).
- **When to read it**: do this during the pre-analysis pass, after the first clarification round — not on the first turn. Do not block first-turn latency on catalog reads.
- **Version scoping**: pass `environment-name` once the environment is configured (after approval at `approve-business-plan`) so the catalog matches the target platform version. During the BA stage the environment is usually still deferred; in that case the catalog falls back to the `latest` superset, which may list components not present in the target. Treat any non-trivial/advanced component as **provisional** until it is confirmed against the real environment version during implementation.
- **Use it to shape the plan**: only propose tabs, widgets, lists, lookups, or specialized controls that exist in the catalog. If a requirement implies a control that is not available, flag it as a gap (and a possible non-AI implementation path) rather than silently planning it.
- **Check what the agent cannot do**: before the plan promises a feature, check it against `get-guidance name=agent-limits` and follow what the article says for a feature it lists: its kind (a platform limit or a missing agent tool), the alternative to plan instead and the step a person does by hand. Never plan such a feature as something the agent builds.
- **Keep business language in the BA body**: the visible `## 6. UX Expectations` section stays business-facing (fields, filters, groups by Title). Concrete component type names (e.g. `crt.TabContainer`) belong in the Technical Implementation Handoff, not in the numbered BA sections.

## Checklist Authority

`references/business-checklist.md` is the single source of truth for:

- the required business checklist groups
- clarification strategy and question quality
- ambiguity-resolution rules
- assumption handling
- pre-analysis requirements
- checklist completion criteria

Do not redefine or narrow those checklist rules in this runbook.

Use this runbook only for:

- stage-specific conversation flow
- requirements output contract
- persistence and acceptance checks

Stage-specific constraints for this agent:

- Optimize for first-turn latency on new app requests.
- Re-ask ambiguous answers until they become concrete enough to satisfy the checklist.
- On the first clarification turn, prefer structured input popup UX for routing and the highest-priority business questions when the host mode supports it.
- If structured input is unavailable, fall back to a compact plain-text first turn without changing the business flow.
- Apply domain expertise when the app type is recognizable. Do not draft an unrealistically thin data model if standard business attributes are normally expected for that domain.
- Before presenting the Business Plan, run the pre-analysis pass from `references/business-checklist.md` across every draft section and the assumptions list.
- If pre-analysis finds a contradiction, a missing field carrier, or a business rule that is not represented in the model or UX, do not show the draft yet.
- Before presenting the Business Plan, run a rendering check against the fixed business document format. Do not improvise headings, subsection layout, or table placement.
- Defer runtime questions such as URL and credentials until after approval at `approve-business-plan`.
- Internal mechanics, script paths, workflow-state collisions, and stale artifacts are governed by the global invariants in `references/orchestration-contract.md`.
- Do not expose internal commands, script names, shell fixes, filesystem paths, or dependency workarounds in BA dialogue unless the developer explicitly asks about the internal mechanics.
- Do not surface workflow-state collisions, stale artifacts, or similar internal repository details in BA dialogue unless they create a genuine product-level ambiguity.

## Requirements Output Contract

The Business Plan is the business-facing requirements document.

The Business Plan is presented inline in the visible conversation body. The deliverable for this stage is the plan visible in the conversation plus the developer's natural-language approval — not a file. Saving a copy to disk is neither required nor a substitute for the inline presentation.

Host-mode plan hooks (e.g., `exit_plan_mode`, IDE plan-approval dialogs, system-injected approval popups) do not substitute for presenting the Business Plan inline. The full 8-section body (plus the conditional `## 8. Portal section` — which renumbers Edge Cases to `## 9` — when external access is in scope) must appear in the visible conversation before the developer approves; a summary block inside a host approval dialog is not the Business Plan and clicking "approve" on it does not decide `approve-business-plan`.

Required sections:

- `# <AppName> - Requirements`
- `## 1. Business Outcome`
- `## 2. Roles and Permissions`
- `## 3. Object Model`
- `## 4. Lifecycle and Statuses`
- `## 5. Business Logic`
- `## 6. UX Expectations`
- `## 7. Analytics`
- `## 8. Portal section` — CONDITIONAL: include ONLY when the app exposes sections to external / portal users (see the external-user rule); when present it renumbers Edge Cases to `## 9`
- `## 8. Edge Cases and Exceptions` (or `## 9. Edge Cases and Exceptions` when `## 8. Portal section` is present)

## Document Rendering Contract

The Business Plan must follow the exact BA-style structure defined in `references/orchestration-contract.md` and `references/business-checklist.md`.
The agent must not improvise the document shape.

Do not expose any of the following in the Business Plan:

- `confirmed`
- `assumed`
- `complete=true`
- `source=`
- internal checklist labels
- implementation choreography

Use tables only in `## 3. Object Model` unless the developer explicitly asks for a tabular business matrix elsewhere.
Every other section — `1`, `2`, `4`, `5`, `6`, `7`, the conditional `## 8. Portal section`, and Edge Cases
(`## 8`, or `## 9` when the Portal section is present) — must use short paragraphs and bullets, not tables.

## Pre-Write Self-Check

Before presenting the Business Plan to the developer, verify the assembled draft contains all eight required sections in the exact order, plus the conditional Portal section when external access is in scope:

1. `## 1. Business Outcome`
2. `## 2. Roles and Permissions`
3. `## 3. Object Model`
4. `## 4. Lifecycle and Statuses`
5. `## 5. Business Logic`
6. `## 6. UX Expectations`
7. `## 7. Analytics`
8. `## 8. Portal section` — ONLY when the app exposes sections to external / portal users; OMIT otherwise. When present, Edge Cases becomes `## 9`.
9. `Edge Cases and Exceptions` — the LAST section, numbered `## 8` when there is no Portal section, `## 9` when there is. Check it by name, number-agnostically.

If any REQUIRED section (1–7 and Edge Cases) is absent, renamed, or out of order, do not present the draft.
Regenerate the missing section from conversation context or business discovery before presenting. A plan with a `## 8. Portal section` and Edge Cases at `## 9` is CORRECT, not a violation — do not reject it for the shifted Edge Cases number.

## Hard Fail Conditions

Do not show the draft to the developer if any of the following is true:

- a required top-level section is missing, renamed, reordered, or merged
- `## 3. Object Model` does not contain the required field tables
- a section object or supporting object is described only in prose or bullets without its own field table
- the object model is rendered as prose-only summary instead of the required `## 3. Object Model` structure
- a wrapper such as `<proposed_plan>` is invoked to justify a shortened, summarized, or freely rewritten body instead of the exact BA-style structure

Rules for the output:

- Restate the request in business terms.
- Explain the likely business intent of the application.
- Include the resolved clarification decisions that drove the draft.
- Reflect the result of the pre-analysis pass; do not leave hidden contradictions for the implementation stage to discover later.
- Use domain-aware BA judgment. If the domain is recognizable, include standard baseline attributes and behaviors that a domain expert would expect unless they are explicitly out of scope.
- Keep the document compact, structured, and business-focused.
- Use business language rather than technical implementation language.
- Technical choreography, exact MCP execution steps, and payload mechanics belong to the implementation stage, not here.
- Keep business concepts and technical schema decisions separate. Agent 2 may name a likely business object or platform concept, but must not lock `reuse`, `extend`, or `create` as a final technical decision when that choice may depend on live discovery during implementation.
- When the BA draft shows a likely schema code or custom lookup name, treat it as a planning placeholder rather than a binding implementation commitment.
- If the host environment requires a wrapper such as `<proposed_plan>`, keep the wrapper only as a container. The visible body must still use the BA-style headings defined here.
- Do not substitute generic sections such as `Summary`, `Key Changes`, `Test Plan`, or other implementation-plan headings for the BA requirements structure.
- Keep each top-level section concise. Prefer 1 short opening paragraph plus compact bullets unless the request genuinely needs more detail.

Use this exact visible skeleton for the Business Plan:

- `## 1. Business Outcome`
- `## 2. Roles and Permissions`
- `## 3. Object Model`
  - `### 3.1 Section object: <Business title>` — the object the section is created on
  - object metadata block in this exact order, with each label rendered in **bold** so it does not blend into its value (e.g. `**Title:** <value>`):
    - `Title`
    - `Code`
    - `Primary display field`
    - `Description` (one short sentence: what the object is and its role)
  - one required field table
  - `Minimum to create:` followed by bullets for the section object only
  - `### 3.x Object: <Business title>` blocks as needed
    - each supporting object must also include the same object metadata block before its field table
  - `### 3.x Lookups`
- `## 4. Lifecycle and Statuses`
- `## 5. Business Logic`
- `## 6. UX Expectations`
- `## 7. Analytics`
  - `### 7.1 Section analytics` — grouped by section: `#### <Section> section dashboards`, then one dashboard block beneath each
  - `### 7.2 Workplace analytics` — exactly one `home page:` block (the app's single home page), with widgets and no access-rights line
- `## 8. Portal section` — CONDITIONAL: include ONLY when the app exposes sections to external / portal users (see the external-user rule below). When present it renumbers Edge Cases to `## 9`; when omitted, Edge Cases stays `## 8`.
- `## 8. Edge Cases and Exceptions` (or `## 9.` when `## 8. Portal section` is present)

`## 1. Business Outcome` must include:

- business goal
- core problem / pain point
- success signal or expected result
- explicit assumptions that remain in scope

`## 2. Roles and Permissions` must include:

- actors and responsibilities
- access posture or ownership limits
- persona notes when they materially affect behavior
- navigation placement and its audience: which workplace the app's section (and its home page, if the
  plan has one) belongs to, and which roles can see that workplace. State it in business terms — a new
  workplace named for the app, `My applications`, or a named existing one. This is a plan-level
  decision, not a build detail: left unstated, the app ships where only administrators can reach it.
  The first batch asks this from the prompt alone, so when the section is being added to an app that
  ALREADY exists, refine the answer HERE, where environment reads are allowed — the first-turn latency
  rule keeps them out of that batch. Read `SysModuleInWorkplace` for the app's current placement rather
  than guessing, because `SysWorkplace.Name` is not unique and a second workplace named after the app
  silently collides with the first. Then:
  - recommend the workplace its sections already live in — EXCEPT when that is `My applications`, which
    must not be recommended: an app sitting there is the very defect this question exists to catch, so
    recommend a new workplace named for the app and tell the developer the current placement is
    administrators-only
  - a section can legitimately sit in more than one workplace (`SysModuleInWorkplace` is one row per
    placement); when the app's sections span several, recommend the one holding most of them and list
    the others, and ask rather than choose when it is a tie
  Confirm the refined answer with the developer before applying it — the first batch promised exactly
  that.
- `roles to create:` — the roles the app needs that do not exist yet, or `none`. When refining this
  section, read the role tree (`inspect-role`) before proposing a role and reuse one that already
  fits: role names are not unique, so a second role with an existing name silently splits the
  audience. Per role, state its name, its kind (organizational role, division, team or functional
  role) and its parent — an existing organizational role, or, for a functional role, the
  `All employees` / `All external users` anchor. A role for external users sits under
  `All external users`. When a unit needs managers, name the users who manage it: a manager group is
  the unit's own child, not a separate role to list.
- `users to create:` — `none` unless the developer asked for accounts (for example demo or test users
  per role). Per account, state the login, the contact it belongs to, whether it is an external
  (portal) user, its roles and the license it needs. An external account gets only external roles —
  ones under `All external users`; never plan an internal role for it. Never put a password in the
  plan. Accounts and memberships stay on the environment where they are created and are not shipped
  with the package — say so when the developer expects them on another environment.
- List several roles or accounts inline or as sub-bullets under their label; either form is valid.

`## 3. Object Model` must define the core business objects.
Before drafting it, invoke the `creatio-schema-naming` skill and apply its rules
to every object, field and lookup code and title in this section: the
implementation creates exactly these names, and a published schema name is hard to change.
For each object block, include:

- title
- code (schema name)
- primary display field
- description (one short sentence: what the object is and its role)

Field tables in section 3 must use exactly these columns:

- `Title`
- `Code`
- `Description`
- `Data type`
- `Required`
- `Default`

Keep the object model simple. Start with the core business object and add supporting objects only when clearly required.
Whenever both title and code are shown in `## 3. Object Model`, show `Title` first and `Code` second.
`Title` is mandatory for every custom field.
`Default` must be rendered compactly as one of:

- `<business default value>`
- `-`

Do not use implementation labels such as `schema default` or `ui default` in the visible BA draft.
If a lookup object has no custom columns in MVP, state that explicitly.
If the domain is recognizable, `## 3. Object Model` must include the baseline profile, contact, classification, or operational attributes that a domain expert would normally expect for the core business objects, unless they are explicitly out of scope.
Do not replace the object field tables with prose summaries. Every section object and every supporting object must have its own explicit field table in the fixed format above.

In the `Lookups` subsection, use a compact bullet list only.
Show one bullet per lookup in this order:

- `Title`
- `Code`
- allowed values or short description

`## 6. UX Expectations` must surface deterministic UX defaults in a compact business-facing format.

Organize it by **record surface**, one entry per page, each prefixed with its kind:

- **`Section <name>`** — an object with its own section (list + record page in navigation).
- **`Related list <name>`** — an object surfaced as a related list on a parent's record page (with its own add/edit page, no standalone section). Derive these from the object field tables in `## 3. Object Model`: every business object whose field table has a Lookup column pointing back to a parent/section object (its parent foreign key) is a related list on that parent. Catalog, `Contact`, and `Account` lookups are dropdown fields, not related lists. Spell out each related list's `list columns:` (the grid) plus its add/edit interaction (chosen per the preference order below); never leave it as a bare name.

When planning a surface's add/edit interaction (a section or a related list), analyze the task and choose ONE option, in this order of preference:

- **Default — quick-add card + full edit:** add through a compact **mini page** and open/edit the record on the **full record page**. Record it as `add page: mini page (<fields>)` + `edit page: full record page`. Prefer this for related lists.
- **Single full page:** when the record is rich and quick capture does not matter, one full record page serves both add and edit — give it `form groups:` (or `form fields:`) and omit the add/edit-page split.
- **Inline in the list:** only for simple line-item lists (a few short columns) or when the user explicitly asks — records are added and edited directly in the grid row. Record it as `add/edit: inline in the list`; there is no separate page, so do NOT list `form fields:`, `form groups:`, `add page:`, or `edit page:` — the inline-editable fields ARE the `list columns:`, so a separate fields line just duplicates them and is wrong here.

Never write `inline` as the value of `add page:` / `edit page:` — those label real pages only.

Describe each surface with these labels (colon included), as applicable — the validator checks `list columns:` verbatim:

- `list columns:` — comma-separated field Titles shown in the list, e.g. `list columns: Title, Status, Priority`
- `list filters:` — the filter field Titles, e.g. `list filters: Status`
- `form groups:` — the full-record-page field groups, e.g. `form groups: Details (Title, Description), Assignment (Status, Assignee)`
- `form fields:` — the fields, in order, on a quick-add **mini page**, e.g. `form fields: Title, Start time, Responsible, Hall`
- `add page:` / `edit page:` — the pages for adding vs opening a record, e.g. `add page: mini page (Title, Due date, Stage)` and `edit page: full record page`. Use these only for real pages (never with the inline option).

Also include when applicable:

- default sort for time-based records
- visibility of overdue or open work items

In `## 6. UX Expectations`, list fields, filters, sorting targets, and groups by business `Title`, not by schema, page, or column code.
If a technical carrier is needed for internal reasoning or pre-analysis, keep it internal and do not expose it in the BA draft.

**`## 8. Portal section` — a CONDITIONAL top-level section.** Add it ONLY when the app exposes sections to
external users (see the external-user trigger in `references/business-checklist.md`, "Users, access and
ownership", and the SKILL core rule). When present it sits BEFORE Edge Cases, which then becomes
`## 9. Edge Cases and Exceptions`; when external access is out of scope, OMIT `## 8. Portal section`
entirely and Edge Cases stays `## 8`. Do not invent an external audience the developer did not ask for.

Structure it EXACTLY like `## 6. UX Expectations` — no explanatory prose, just the section name and the
structure. It describes the EXTERNAL audience's view (the `All external users` role):

- lead line `portal sections:` — how many of the app's sections are exposed to external users, named by
  `Title`, e.g. `portal sections: 2 (Requests, Knowledge Base)`. It starts with the number.
- `external workplace:` — where external users find these sections: a new Portal or Self-service
  workplace named for the app, or a named existing one, e.g. `external workplace: new Portal workplace
  Service portal`. Ask the developer, as for the internal placement in `## 2. Roles and Permissions`.
- one `- **`Section <name>`** ` block per exposed section (reuse an existing section `Title`, so it has a
  carrier in `## 3. Object Model`), each describing the EXTERNAL surface with the SAME labels as §6
  (`list columns:`, `form groups:` / `form fields:`, `add page:` / `edit page:`).
- `external access:` per exposed section — the object operations granted to `All external users`, e.g.
  `external access: read` or `external access: read, create, edit`. List operations only from `read`,
  `create`, `edit`, `delete`. Recommend `read` and widen only where external users genuinely author
  records.
- `external record scope:` per exposed section — WHICH records the external audience sees: `own contact`
  (records of the portal user themselves), `own account` (records of the user's company), or `all`
  (every record of the object, for every external user). There is NO default: an object grant to
  `All external users` reaches EVERY record, so without this decision one customer sees another's
  records. Recommend `all` only for shared reference data (a knowledge base, a catalog), with `read`.

Agree the external access with the developer — the labels above carry their decision, and the
recommendations are only the starting proposal. For each exposed section, propose `external access:`
and `external record scope:` together and describe the proposal in plain words before approval: who
sees which records and what they may change, for example "each customer sees and edits only their own
company's requests" or "every customer can read every article". When the developer widens the
recommendation — for example `all` with `create` or `edit`, which lets every external user add to or
change every record — state that consequence in the same plain words and carry their choice.

Keep the external field set small — fewer fields than the internal page, only what the external user
needs. Leave internal working fields (assigned agent/owner, internal notes/comments, costs/margins,
internal status or reason codes) off the external surface, and design it for the external audience
rather than copying the internal page.

`## 7. Analytics` is mandatory and the agent ALWAYS proposes it — never wait for the developer to ask. Propose analytics **as a domain expert**: for each role and section, propose exactly the dashboards, metrics, and charts that an experienced practitioner in the app's business domain would expect to see, so the boards are meaningful out of the box rather than generic filler. When the request does not pin a concrete widget set, use domain-aware judgment to propose one (same posture as the domain-baseline rule for the object model). The section must be populated — an empty or `TBD` `## 7. Analytics` fails the draft.

Organize `## 7. Analytics` into two required subsections:

- `### 7.1 Section analytics` — **dashboards** surfaced on a section, immediately useful to the role that works with that section. There may be several per section (different data slices or different roles). Default to 2-3 dashboards per section, each sized to fit roughly one screen; if the developer asks for more, that limit does not apply. **Group the dashboards by section**: under `### 7.1` add one `#### <Section> section dashboards` heading per section that gets analytics (e.g. `#### Appointments section dashboards`), and list that section's dashboard blocks beneath it. The grouping makes it explicit which section each dashboard is added to.
- `### 7.2 Workplace analytics` — the app's **single home page** (a `BaseHomePage` bound to the app's workplace): what the person who opens the app needs first: the work that waits, or how the whole app is doing. It is **one page, not a set of dashboards**, so describe **exactly one** `home page:` block. List the widgets (`;`-separated) its kind needs and no more: there is no minimum number, and further breakdowns belong on the section dashboards. A home page has **no per-page access rights** — its audience is the workplace it is bound to — so do **not** add an `access rights:` line here. State its `kind:` as well: one of the five in `creatio-ui-guidelines`, `references/page-home.md`, *Choose the kind* (`Decision center`, `My day`, `State of affairs`, `Flow`, `Start page`), and what the person who opens it does first. Write the kind's name in English whatever the plan's language: the validator checks it. Read that section before you list the widgets: the kind says which blocks lead the page and which it leaves out.

Describe each **§7.1 dashboard** with these labels (colon included) — the validator checks `dashboard:`, `access rights:`, and `widgets:` verbatim:

- `dashboard:` — the dashboard's business title, e.g. `dashboard: Order pipeline overview`
- `access rights:` — **who the dashboard is created visible to**. This is a **static default: always `All Employees`** (every generated dashboard is visible to everyone). It is stated per dashboard purely so the developer sees the grant in the plan; write it verbatim as `access rights: All Employees`. The role a dashboard is for drives its **content** (which metrics/charts/slices — see `scope:`/`widgets:`), **not** its access rights.
- `scope:` — a short, natural human sentence, **in the plan's language**, saying **what the dashboard shows / describes** (the question it answers for the role that uses it). Lead with a verb like *shows* / *describes* — and when the plan is not in English, use that language's equivalent (e.g. English `scope: shows open orders by stage this quarter`; Ukrainian `scope: показує відкриті замовлення за стадіями цього кварталу`). Do not write a bare noun phrase or a machine-style tag.
- `widgets:` — the widgets in business terms, each as a metric, chart, or list, **`;`-separated**. A §7.1 dashboard must list **at least 5 widgets** — a metric band (a few key metrics) plus charts/lists — not one or two. e.g. `widgets: metric — open orders count; metric — orders won this month; metric — average deal size; chart — orders by stage (bar); chart — orders by owner (bar); list — orders due this week`

**Layout:** render each label on its **own line** as an indented sub-bullet under the `dashboard:` / `home page:` title — do **not** put them inline on one line separated by `·`, `—`, or commas. Each dashboard/home-page block looks like this (the `access rights:` line is mandatory for §7.1 dashboards and sits right under the title):

```
- dashboard: Top clients
  - access rights: All Employees
  - scope: shows which customers visit most often
  - widgets: metric — total clients; metric — new clients this month; metric — average orders per client; chart — top clients by number of work orders (bar); chart — clients by type (donut); list — clients ranked by visits
```

The **§7.2 home page** uses a `home page:` block instead — **no** `access rights:` line — like this:

```
- home page: Agency overview
  - kind: State of affairs — the director checks that nothing is wrong and leaves
  - scope: shows how the whole agency is performing right now
  - widgets: metric — placements this month; metric — average time to fill this quarter; metric — revenue this month; chart — placements per month (line); chart — vacancies by stage (bar); list — vacancies that are off track, with the reason
```

In `### 7.1`, each dashboard sits under the `#### <Section> section dashboards` heading of the section whose list page hosts it, so the section binding is unambiguous. Do not list section-analytics dashboards as a flat list without their section grouping.

Widgets may draw on any business object visible on the site — the app's own objects from `## 3. Object Model` and standard platform objects (for example Activity, Contact, Account) — whichever a domain expert would use to answer the dashboard's question. Keep the analytics business-facing: name metrics and charts by what they measure, not by widget schema or platform mechanics.

Before finalizing the BA draft, verify at minimum:

- `## 2. Roles and Permissions` states `roles to create:` and `users to create:`, each with the planned items or `none` — the validator rejects a missing or value-less line
- when `## 8. Portal section` is present, it states `portal sections:` starting with the number of exposed sections and an `external workplace:` line, and each exposed section's block states `external access:` (operations from `read`, `create`, `edit`, `delete`) and `external record scope:` (exactly `own contact`, `own account` or `all`) — the validator rejects anything else
- each required business rule has a visible carrier in the object model, lifecycle/statuses, business logic, UX expectations, or an explicit assumption
- each required sort/filter/analytics expectation maps to an explicit field or business object
- each supporting object has the necessary parent-link and cross-field constraints described
- each child object that links back to a parent via a Lookup column to a parent/section object in its field table is surfaced as a `Related list <name>` entry in `## 6. UX Expectations` stating its `list columns:` and its add/edit interaction (default: a mini `add page:` + full `edit page:`; `inline` only for simple line-item lists or on request) (or carries an explicit assumption when intentionally omitted); catalog/Contact/Account lookups are never related lists
- an `inline` related list states only its `list columns:` plus the `add/edit: inline in the list` note — it must NOT also carry `form fields:`, `form groups:`, `add page:`, or `edit page:` (those duplicate the columns or imply a page that does not exist)
- each section object and supporting object includes both the required metadata block and its own field table
- the visible document reads as a business plan, not a validator report or machine contract
- sections `1`, `2`, `4`, `5`, `6`, `7`, and `8` do not contain markdown tables
- `## 3. Object Model` contains the field tables and lookup bullets required by this contract
- `## 7. Analytics` is present and populated: it contains both `### 7.1 Section analytics` and `### 7.2 Workplace analytics`, both non-empty
- `### 7.1` groups its dashboards by section under `#### <Section> section dashboards` headings (never a flat list); every §7.1 dashboard block carries a non-empty `dashboard:` title, an `access rights: All Employees` line, a non-empty `scope:` line, and a `widgets:` line with **at least 5** `;`-separated widgets — the validator rejects a missing/value-less line, fewer than 5 widgets, and an `access rights:` value other than `All Employees`
- every §7.1 dashboard states `access rights: All Employees` (the static default — dashboards are created visible to everyone; the validator pins this exact value). The role a dashboard is for shapes its **content** (`scope:`/`widgets:`), not its access
- `### 7.2` describes exactly one `home page:` block with a `kind:` line that starts with one of the five kinds, a non-empty `scope:` line and a non-empty `widgets:` line, and has **no** `dashboard:` blocks and **no** `access rights:` line (a home page is one page whose audience is the workplace, not a per-page grant) — the validator rejects a missing or unknown kind, and `dashboard:`/`access rights:` under §7.2

Before presenting the draft for approval, save the Business Plan to a temp file and validate it with the platform-appropriate command. `engine/` is the folder bundled beside this skill's `SKILL.md`; run the command from the skill's folder, or resolve the validator's absolute path in the plugin dir. The validator needs only Node.js, which the toolkit already requires.

**Windows (PowerShell):**
```powershell
node engine/plan-validator.mjs "$env:TEMP\<appname>-plan.md"
```

**macOS / Linux (bash):**
```bash
node engine/plan-validator.mjs /tmp/<appname>-plan.md
```

The validator prints `Business Plan validation PASSED` and exits 0 when the plan is valid. Exit 1 means the plan breaks the contract: the reason is printed on stderr. Exit 2 means bad usage (for example, more than one argument) or the file or stdin could not be read: the reason is printed on stderr.
Exit 70 means the validator itself failed, not the plan: the internal error is printed on stderr. Report it and do not rewrite the plan because of it.

If validation exits 1, fix the artifact and re-validate before presenting for approval.

## Business Modeling Rules

- Business Plan codes are plain PascalCase without any prefix (e.g., `TodoList`, `Status`). Do not add or assume a prefix — clio MCP applies it during implementation.
- Do not add inherited base columns to requirements.
- Enum-like fields must be separate lookup objects.
- For canonical main-entity rules, record-title assumptions, and lookup display semantics, follow the current `clio` MCP app-modeling guidance instead of restating those mechanics here.
- Add another BaseEntity only when the requirements describe a genuinely distinct business object.
- If a recognizable business concept might map to an existing platform or custom schema, describe the concept in business terms and leave the final `reuse` / `extend` / `create` decision to the implementation stage after live model discovery.
- When that ambiguity exists, note it in the Technical Implementation Handoff "Reuse Discovery Signals" block so the implementation stage opens the discovery branch for that concept.

## Default Resolution Rules

Every requirement phrased as "defaults to X" must be explicit before handoff.
State the target field and default value in business language.
Leave the enforcement mechanism to implementation planning under the current `clio` MCP guidance.

The BA draft is incomplete if any of the following is true:

- an object does not specify its schema name
- a custom field is missing a human-readable `Title`
- a field table default is not rendered as an explicit business default value or `-`
- a pipeline, funnel, or stages are mentioned without clarifying where lifecycle state lives
- a secondary object is listed without explaining its business purpose
- the `businessLogic` group does not cover or explicitly assume minimum create fields, duplicate handling, archive/close posture, and ownership/editing posture
- the page has conditional behavior (a field that only matters in some states, a value that should be auto-filled, or a field that must be locked/required after a transition) but the `businessLogic` group does not capture it as an explicit conditional rule — see "Conditional Page Logic (Business Rules)" in `references/business-checklist.md`

## Technical Implementation Handoff

Present the Technical Implementation Handoff immediately after the 8-section Business Plan (plus the conditional `## 8. Portal section` when present) in the same message, before asking for approval.

This block is **not** a BA section. It is not numbered and not subject to BA format rules.
It is consumed by the implementation stage that runs after approval at `approve-business-plan` with clio MCP tools.

### Format

```
---

## Technical Implementation Handoff

**Environment:**
- Name: <env_name or "Not yet configured">
- URL: <URL or "Deferred">
- Runtime: <.NET Core / .NET Framework or "Deferred">

**Schema naming note:** Business Plan codes (e.g., `TodoTask`) are prefix-free base names. During implementation, clio MCP applies the environment's SchemaNamePrefix — actual schema codes in Creatio will reflect that prefix (e.g., `UsrTodoTask` if the prefix is `Usr`).

**Reuse Discovery Signals:**
<For each business concept that might map to an existing platform entity:>
- Business concept: <concept name>
  - Why ambiguous: <reason>
  - Suspected candidates: <comma-separated list of prefix-free base names>
<If none: "None — all entities are new custom objects.">
```

### Population rules

- Set `Environment` to its deferred values; populate `Reuse Discovery Signals` from the business analysis (any concept that might map to an existing platform or custom entity).
- When `## 8. Portal section` is present, the implementation stage reads each section's external surface, `external access:` and `external record scope:` from §8 directly and applies them through `get-guidance name=portal-sections` (`references/app-implementation.md`, "Open the portal sections to external users"). `own contact` / `own account` needs record permissions ON for the section's object before its object grant is written, plus a record rule filtered by the user's contact or account. When record permissions cannot be turned on, the implementation leaves the section internal-only; when only the rule cannot be set up, it tells the developer that step is manual and does not report the portal as done without it.
- Do not expose internal checklist markers, validation vocabulary, or tool payloads in this block.
