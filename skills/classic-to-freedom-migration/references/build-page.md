# Building a page

Handed, with `./references/build-task-execution.md`, to every page build and repair task, which is
also pointed at `./references/classic-to-freedom-mapping.md`. The mapping is a reference: look up by
heading (`grep -n '^#'` lists them) and read every section that applies to your page — a pointer
below names the section most tasks need, not the only one — but it is never read whole. The five
rules in `build-task-execution.md` override every convenience in this file. A task that writes page
code is also handed its shape, `./references/page-code-architecture.md`.

## Everything else about building a page

This file is the per-page build procedure. Read the parts that apply to your task's rows — the
state, scope and preflight rules in `build-task-execution.md` apply to every task, the
`creatio-ui-guidelines` done-gate applies to every task that touches a page's layout, and the
clio-safety rules apply to every write.

1. **The page TREE is sliced across tasks, not walked by you.** Each page — the record page, each
   typed page, the mini page, each `Rebuild (child)` — is its own artifact with its own task (or its
   own chain of them), and the queue already orders them leaf-first, so a child page's form exists
   by the time the parent's related list is built. Your `writesTo:` names the one artifact you may
   write. Build the page YOUR task names and no other, even when its spec mentions a child: reaching
   into another page's task is how two sub-agents write the same schema. Your page's own spec is the
   one under `### Child page mappings` when your page key is a child.
   **Your task file's `## Project conventions` block is the project's namespace and modules**: name custom
   requests, validators and converters in its prefix (over any guide that says `usr.`), reuse its helper
   modules, and reference record ids through its constants modules in SCHEMA_DEPS, never as pasted GUIDs.
   `--verify` checks both, on the form page and on the list page: a foreign name keeps the page open, and so
   does a declared module the CLASSIC page imported, or the plan maps your page's record ids to, that yours
   does not import (the other declared modules are informational rows).
2. Subtask order INSIDE your task, in the order the platform requires: template creation or
   existing-page selection → entity/data-source adjustments → layout → business rules →
   details/related lists/standard features → handlers/converters/validators → backend/service →
   localization/bindings. (App/package/section scaffolding and the switch-over are not yours: the
   scaffolding is its own task, ahead of every page, and a switch-over happens only when the user
   approved one.) The existence re-check before every create (`build-task-execution.md`) holds for
   each subtask here too.
   - **Object-wide changes are built only as approved, never by analogy.** An entity business rule,
     an object column's setting, a RelatedPage add-on entry and a system setting reach every page and
     list of the object, not only the page you build. Build the ones the plan lists, under the answer
     its ⚠ Confirm item recorded, and no other: a rule that "would fit the same decision" is a new
     object-wide change. Ask the user first; record the answer as its own `D<N>`, and for an entity
     rule add `` - Approves: `entity-rule:<Entity>.<Attribute>` `` to it (the user's own answer, quoted).
     For a change the engine cannot read — a column's setting, a system setting — write
     `Object-wide (row N): <what changed, on which object> — D<N>` under `## Notes`, citing that
     answer; entity rules, add-on entries and edit cards are listed from the plan and the stand and
     get no line. `--verify` reads the object's rules and fails the run on any rule the plan does
     not list and no `Approves:` names, and the result report lists every object-wide change with the
     user's answer behind it.
   - **On a RECONCILE (existing Freedom page), apply the `reconcileMode:` in your task's front matter.**
     `overlay` (or no key) — add the client delta onto the existing Freedom layout, keeping base
     positions and base "extra" elements. `classic-layout` — re-lay the page so every FIELD and DETAIL
     sits at its plan **`Position`** cell (`r · c · w`, the last column of the Layout table): **`move`**
     a base field the plan places elsewhere (do NOT skip it as "already native": a base field the plan
     puts in a different region must be moved there, not left where the base page renders it),
     **insert** a plan field that is absent, and **`remove`** a base LAYOUT element that is NOT in the
     plan (the on-page control only — never the entity column or its data), while **KEEPING** every
     Freedom-only value-add component with no Classic analog (charts, DCM progress bar, Account/Contact
     compact profile cards, Next steps) AND every standard Freedom component the page already ships
     (Feed, Attachments, Connected to, Timeline). The standard components are kept as-is (not re-laid),
     and their Classic counterparts (`ESNTab` / `FileDetailV2` / `EntityConnectionsDetailV2` /
     `TimelineTab`) are NOT migrated — close that row with `--decide <rowKey> --wont-do` (reason:
     `standard Freedom component kept — counterpart not migrated`), which the engine records as a
     decision and `--verify --tasks` reads back (both modes). Field status (read-only / hidden) follows
     the plan's `Rule` cell; a Classic field whose `Position` is held by a kept value-add element goes
     in the nearest container and is recorded in `decisions.md`. Full procedure (both modes) →
     `references/existing-freedom-reconcile.md`.
     - **Remove base extras by ACTUALLY diffing — asserting it is not doing it.** In `classic-layout`,
       do NOT write "base non-plan elements removed" in `## Notes` without the ops that do it:
       `get-page` the Freedom page, list every FIELD control it renders (the input components —
       `crt.Input`/`crt.ComboBox`/`crt.DateTimePicker`/`crt.NumberInput`/`crt.Checkbox`/…), then match
       each against the plan the SAME way the `--verify` gate does — NOT by element label alone. A built
       control is "in the plan" when its element name, its `<Name>Field` form, OR its **bound column**
       matches a plan field: compare the control's `$PDS_<Column>` / `$PDS_<Column>_<hash>` binding
       against the plan's **Source** cell (`PDS.<Column>` in the Layout table), because the Element cell
       is only a display label — a base control such as `ComboBox_ab12cd` bound to a column the plan
       keeps matches by column, never by label. A base control that matches a plan field by ANY of these
       is **MOVED** to its plan `Position`, never removed. Emit a `remove` op in your `update-page` ONLY
       for a base field control that matches NO plan field AND sits in a region the plan manages
       (Overview / side profile / a plan group). **Never remove a field that lives inside a native
       Freedom TAB** (Products, Opportunity Insights, History, …): native tabs and their content are
       KEPT — they are standard functionality the user relied on, often a reimagined analog of a Classic
       tab (names differ), so enumerate every native tab from `get-page`, keep them all, and confirm the
       list with the user; remove a native tab only on an explicit `--decide`. Three kinds of component
       are NOT in this field diff: value-add widgets with no Classic analog (Feed, Dashboards,
       ApprovalList, compact profile, DCM bar) — kept as-is; details / related lists (their
       `crt.DataGrid`) — reconciled on their OWN plan rows (moved/removed per the plan's detail rows),
       not here; and anything inside a native tab — kept. The `--verify` gate (run with `--tasks`, which
       carries the frozen mode) enforces the FIELD diff only: it flags a FIELD control in a plan-managed
       region that is not in the plan as **❌ EXTRA** and blocks completion, so an
       asserted-but-not-emitted field removal fails the gate rather than shipping the base fields. It
       does NOT flag fields inside a native (non-plan) tab — those are kept. Detail/related-list and
       value-add removal, and which native tabs to keep, are NOT machine-decided — diff and reconcile
       them by hand against the plan, confirm native tabs with the user, and the UI-guidelines
       region-parity review is what confirms placement.
   - **Build every native feature UP FRONT as its native component — never build a generic
     Expanded-list/DataGrid first and "switch" it later.** A Visa = Approvals *because it is an
     Approval* — and Approvals is **TWO** components (`get-component-info` returns both): the
     approval **module** as a container **above the profile island** + the approval **list**
     (`crt.ApprovalList`, brings its own approve/reject actions). Add BOTH — list-only is
     incomplete. "The child has no edit page / it's view-only" does not reclassify a
     `standardFeatures` entry into a list. Confirm the components on-stand (`get-component-info`)
     before building. → the mapping reference → *Build recipes for the components agents get wrong*.
   - **Card widgets (`card-widget` decisions) are converted by the migrator, never hand-built.**
     Each `needsDecision` of `kind:"card-widget"` (also listed in `changeSet.cardWidgets[]`) carries
     `widgetKey`, `recordId`, and a target `region`. **Group the widgets by `recordId`** and make
     **ONE `ConvertCardWidgetsProcess` call per distinct `recordId`** — via the clio `run-process`
     MCP tool (the caller must hold the **`CanMigrateDashboard`** right), passing
     `SysWidgetDashboardId` = `recordId` and `WidgetKeys` = the group's keys as a **comma-separated
     string**, requesting the `["ConversionResult"]` output parameter. In the returned result,
     **place** the `freedomElementConfig` of every **`Success`** widget into its `region` (merge its
     view/viewModel/model diffs **and `localizableStrings`**; placement follows
     `creatio-ui-guidelines`, and you **build nothing by hand**). `region` is the plan-level
     **target zone** the widget occupied on the Classic page — a resolved Freedom container (a tab,
     or `SideAreaProfileContainer` = the side profile), or the top-area sentinel `Header / top` when
     its host did not resolve; choose the actual parent container from that zone per
     `creatio-ui-guidelines` — the returned config's own `layoutConfig`/`parentName` is a **stub**,
     not authoritative. A **`Failed`/`Skipped`** widget, a **whole-call failure** (`success:false` —
     e.g. access denied, bad record, no widgets), or a requested `widgetKey` **missing from the
     result** stays **`TODO`/`BLOCKED`** in `worklog.md` with the migrator's message — **never** a
     hand-built chart/list. Record each widget's evidence flag
     **`cardWidget:<recordId>:<widgetKey>`** (`true` placed / `false` blocked; keyed by BOTH
     coordinates so the same `widgetKey` under two records can't collide) in `built.json` so
     `--verify` gates it. If the migrator or `run-process` is not available on the stand, the whole
     `card-widget` set stays `TODO`/`BLOCKED`. **Full result-envelope contract + field breakdown:**
     the mapping reference → *Card widgets* (`references/classic-to-freedom-mapping.md`) — the
     single canonical description.
   - **A widget you build by hand on a record page shows the OPEN record.** When a decision has you
     rebuild a Classic dashboard's widgets on a record page, a Classic filter on one record of the
     page's object (a sample record the dashboard was set up with) becomes the page's record: bind it
     through the widget's `dependencies` (`attributePath` = the column, `relationPath` = `PDS.Id`),
     never a literal record id. When the Classic filter cannot be told apart from a deliberate one
     (the widget really is about one record), record the row `not-built — needs-decision`. `--verify`
     blocks on `widget-filter-pinned-record`. Every element id you generate (`columns[].id`, an
     expression schema's `uId`) comes from `crypto.randomUUID()`, once: keep it on every later save
     of the page, and never type ids in sequence (`generated-id-not-unique`). Per-dashboard access
     rights are the user's to drop, never yours: the plan asks them (`access-rights`).
   - Resolve any `detail-unresolved` (auto-named `SchemaNDetail`) by fetching the detail schema
     first. For every `detail-editpage` flag, confirm a Freedom form exists for the child entity or
     migrate it as a follow-on page.
   - **A `Child page wiring` task binds a page's related lists to the child pages they open.**
     Which page a list opens on Add and on open-record is the child entity's RelatedPage add-on in
     the target package — a config record, not part of either page body — so a built child page that
     no add-on names is a page nothing opens. The task writes `wiring:<page>`, never the page body,
     and waits on the last build task of each child page and of the page holding the lists, so both
     exist when you start. Read the add-on first: `get-related-page-addon` with
     `entity-schema-name` = the child entity and `package-name` = the target package.
     **The add-on is per object, not per page:** whatever it names as default or add page opens the
     records of that entity from EVERY related list, section and lookup, not only from the page you
     built. When the add-on you read already has a general default or add entry naming ANOTHER page
     (Freedom or Classic), stop and ask the user before moving it, naming that page; record the answer
     as its own `D<N>` in `decisions.md`. An add-on with no such entry is written without asking.
     Then read the entity's `SysModuleEdit` cards: `list-entity-client-schemas` with `entity-name` =
     the child entity. Each `editPages[]` entry is one card: `cardSchema` is the page it opens,
     `kind` is `classic` or `freedom`, and `typeColumnValue` names the Type a per-type card serves.
     The read is all you do there — **never write `SysModuleEdit`**, a system table. When any entry
     has `kind: classic`, the binding leaves navigation mixed: the related list opens the Freedom
     page while other entry points open Classic. The plan asks this before the build, as the
     `[mixed-navigation] <Entity>` item of ⚠ Confirm; the user's answer keeping it is a `D<N>` with
     `` - Approves: `mixed-navigation:<Entity>` ``. Build on that answer and cite it in the row's outcome.
     **No such answer — the item was missed, or the read finds a Classic card the plan did not ask
     about — means you do not bind:** record the row
     `not-built — needs-decision` with a `Decision needed (row N):` line naming the card. A note
     "for the final report" is not an answer.
     `create-related-page-addon` REPLACES the whole configuration, so send back every entry you read
     plus your change: the BUILT child page as the general default entry (`is-default`, no
     `type-column-value`, the `All employees` role or none), a separate `is-add` entry only when a
     different page must serve Add, and the portal and per-type entries as you found them. Read it
     back and confirm `pageSchemaUId` (`pageSchemaName` when there is no UId) and `isDefault`.
     `--verify` closes the row from that same read, matched against the built child page by schema
     UId, or by `schemaName` when either side has no UId. A row the plan marks `no page to wire` is
     an inline-editable list: there is nothing to bind. When the plan reports a **Wiring conflict** — two pages, rebuilt or reused, for one
     entity and one add-on — bind the page the user chose and record the other
     row `not-built — needs-decision`.
   - **Nothing is silently skipped:** anything you cannot build is that row's `not-built — <cause>`
     in the `Outcome` column plus the specifics under `## Notes` — and, per the documentation
     standard, a `worklog.md` entry too. A page that migrated fields and rules but dropped its
     details, features or their edit pages is NOT done; recording the drop against its row is what
     carries it to the user, and leaving the cell blank is the same as claiming it.

## A process page

When the plan has a `### Process page` section, build each process button exactly as its table row says: a
completing button declares no `clicked` request (the template's `SaveButton` stays for the Classic save), an exit
that keeps the step open uses `crt.ClosePageRequest`, and no process button gets a custom request handler. Keep the
template's `BackButton` / `CloseButton` visible — a hide rule never removes the page's only way out. Bind fields to
the page parameters under their Classic names. Re-pointing the process element is not a builder's task: the
orchestrator does it after consent (`./process-page.md`).

## Porting a step-5.1 behaviour card

- **Port every condition the card states — a "stronger equivalent" is a DEVIATION you propose, never
  one you approve for yourself.** A card's conditions are conjunctive: dropping one because another
  "already covers it" is a behaviour change, however it reads in isolation. A substitution is
  equivalent only if it holds for **every** AC of the card, negative ones included — that is where a
  plausible one breaks. When the Freedom mechanism for a condition is uncertain, settle it
  (`get-guidance`, `get-request-info`, the component contract) or put the deviation to the user;
  never invent a workaround and self-certify it. Contract rule 7's "no simplifying" applies to
  logic, not just layout.

## What a builder owes the step-8 close report

**The Plan-vs-Done checklist (skeleton) — the human-readable control table.** The checklist is NOT
part of the `--plan` you present for approval (a control table there is premature). AFTER
implementing, generate it with `node engine/migrate.mjs <manifest> --checklist` (add `--out <file>`
to write it): a **`### ✅ Plan-vs-Done checklist`** the engine derives from the plan — one pre-seeded
`☐ pending` row per deliverable — each page **including the mini page**, each tab/region of the
form, each detail / standard feature (Approvals, Attachments, Activities, Communication options…),
each **handler** (one row each), each business-rule set (folded to a count), each card action (Run
process, Print) — and one row per ⚠ Confirm item. Copy it into your final report and `worklog.md`
and fill **Status** (`✅ Done` / `⚠ Partial` / `❌ Not done` / `N/A` — with reason) + **Evidence**
(schema saved · render checked · on-stand query) for EVERY row. **Never delete a row, and never
demote a deliverable into loose prose** — that is exactly how a built mini page and the whole
handlers section went missing from the control table (an un-migrated `init`/`onSaved` then hid in
prose beneath it). A row left `☐` or not-`Done` needs its reason. Do NOT summarise "all done" in
prose — and note the **`--verify` table above is the actual CLOSE report** (same grouped structure,
Status auto-filled from the built page + a hard ⛔ verdict); `--checklist` is the pre-build skeleton
of that same table. It also seeds **two Quality gates rows** ("a record was filed" and "an
independent judge found it convincing" are different facts, so each gets its own row off the SAME
`#quality-gates` id) for the **page-design** guideline — the `creatio-ui-guidelines` skill (how to
CREATE/lay out a Freedom page: components, colSpan/gaps, captions, islands, contrast). This is the
UI **page-creation** guideline specifically, NOT the clio build `get-guidance` contracts
(page-modification / field-contract / related-list …) you read to write the schema — that one is the
gate agents skip. Apply it WHILE designing the page, and if you didn't, run it as a review pass and
FIX the findings (style parity with the reference page). The first row is build work: the page's
LAST build task carries it as its last row and files the `<pageKey>#quality-gates` record, after
every other write to the page. The second row belongs to the page's read-only review task, which
judges that record. Add any further evidence rows without removing generated ones.

**Every non-`mapped` Member-ledger member ALREADY has a generated row — find it, don't add it.** The
table covers the whole ledger, just under two different group headings, so do **not** append
duplicates: a **`method`** appears as a **`Handler — <name>`** row under *Form — Custom methods*; an
**`attribute`** (virtual, imperative lookup filter, dependency), a **`message`**, a **`mixin`**, a
**`referenced-module`** and the aggregated **`module-dep`** appear under
**`⚠ Other declared logic worklist`**, each tagged with its kind (`[attribute-lookup-filter] Owner`,
`[message] CalcTotal`, `[mixin] PrintUtils`). That checklist group is deliberately one kind BROADER
than the plan's `⚠ Other declared logic` table: `attribute-dependency` has no plan row (the handler
method it triggers carries it there) but keeps a checklist row, because the attribute is a member in
its own right and the method's row reports the method. **`⚠ Confirm worklist`** holds only the open
questions — the kinds with no card behind them. A member you closed with
`manifest.memberDispositions` keeps its row too — recording a disposition is not the same as
reporting it built. So the obligation is to FILL every one of those rows, never to re-list them: an
imperatively filtered lookup or a sandbox message left `☐ pending` is a visible unmet row, which is
exactly what stops it disappearing between the plan's ledger and the close report.

**A ported behaviour's Evidence lists every AC of its card, one line each.** For a `Handler` /
`⚠ Other declared logic` row that came from a step-5.1 card, the **Evidence** cell carries one line
per acceptance criterion — the AC and what you did that shows it holds:
`✅ Done — AC-1 new record → 1 lead (on-stand); AC-2 mapped fields read back; AC-3 edit-save → 0 leads (on-stand)`.
An AC with no line means the row is `⚠ Partial`, naming that AC. **Test each AC, don't argue it.**
An AC is already a test case; the ones saying a behaviour must NOT happen are the ones that break
silently, so go and try that case. "Wired, saves cleanly" verifies the schema, not the behaviour. A
page handler is client-side: it fires on a UI save in the browser, not on an OData insert. The proof
of that save is its captured `UpdateQuery` (the columns it wrote); where a behaviour writes data, read
the record back and check the mapped values; a detail's link shows in its captured `SelectQuery` filter
— each with one value change per AC, as `build-task-execution.md` → *Evidence, cheapest first* says.
The AC lines go in the checklist row's Evidence cell. A bare `AC-n` there is read against one card:
the row's **Deliverable** names the handler or member, and that item's row in the plan's
`⚠ Custom methods` / `⚠ Other declared logic` table names the card in its **Described in** cell.
When that cell names more than one card, or in the task's Notes, cite card-qualified
(`<card id>·AC-n`). The page's code
carries no card id, AC number, decision id or task id — not in a comment, a name or a string
(`classic-ui-expert` → `08-card-contract.md`, *Shipped code cites nothing*).

**Lock and permission flags fail closed.** A flag that locks fields, hides an action or grants an
operation (`CanEditFields`, `IsReadOnly`, `CanApprove`, …) starts at its RESTRICTIVE value and
becomes permissive only after a check returns a clear positive answer. When the check throws, is
denied, or returns nothing (no record, no rights to read it, an empty response), the flag stays
restrictive and the page tells the user why, with a localizable message. No `try/catch` that only
logs around such a check.

```js
// Incorrect — permissive default, the error is only logged: a failed read leaves the page editable.
// viewModelConfig: attributes: { "CanEditFields": { "value": true } }
try { await setCanEditFieldsByStatus(request); } catch (e) { console.error(e); }

// Correct — restrictive default, permissive only on a positive answer, the failure is shown.
// viewModelConfig: attributes: { "CanEditFields": { "value": false } }
let canEdit = false;
try {
  const status = await readStatus(request);          // null when the record cannot be read
  canEdit = status != null && editableStatuses.includes(status);
  if (status == null) await showLockMessage(request, "NoData");
} catch (e) {
  await showLockMessage(request, "CheckFailed");
}
request.$context.CanEditFields = canEdit;
```

`readStatus`, `setCanEditFieldsByStatus` and `showLockMessage` are stand-ins, not platform APIs:
show the message the way the page shows any other dialog or notification, with its text a
localizable resource string.

The rule covers lock and permission flags only. Any other read — a tooltip, a counter, a
default value — may still fail without blocking the page. Test the closed path as one of the row's
ACs: one record in a status the lock does not allow shows that the field stays locked on a negative
answer. That record does not exercise a check that throws or comes back empty, so confirm that path
in the code: the flag's default is restrictive and every `catch` and empty branch shows the message.
Setting up a user without read rights is not required.

**A handler passes the request on; a failed write reaches the user; a total is one query.** These
hold for the page and its module alike — `./references/page-code-architecture.md` → 2, 5 and 6 has
the rules and their examples, and `--verify` checks them in the page's Code quality rows, in the
page's own code and in every client module it imports.

**A filter test needs a positive control.** A filter, a lookup filter or a list's fixed filter is
verified only when a record that MUST match it comes back, and — for each AC that says a record
must NOT be shown — when an existing record that must not match does not come back. Pick the
controls from the filter's own rule (for a date range: one record inside the range, one just
outside it). Each of these leaves the row **unverified**, reported as `⚠ Partial — unverified` with its reason, never `✅ Done`:

- the query returns 0 rows — an empty result proves nothing about a filter, it is what a wrong
  operator returns too;
- the query fails (a SQL or request error);
- the stand has no record that should match, so no positive control exists;
- the card has a negative AC ("an expired record must NOT be shown") and the stand has no record
  that must not match — that AC gets no Evidence line, and the row is `⚠ Partial — unverified`
  naming it. Do not create a record to fill the gap.

The row's Evidence line names the control records (their ids or display values) and what each
returned: `✅ Done — AC-2 inside range → returned; just after the end date → not returned`.

**Gate-toggle safety (shared stand).** If a **system setting** gates the behaviour, name the exact
`SysSettingsValue` row you are testing — its culture/user/role — since a per-role override beats the
All-Users default. Hold that row's pre-toggle value in session, and log its identity and **resolved
effective state** (`gate <code>/<row> — on`) in `worklog.md` — never the literal value. **Only a
Boolean row is toggled:** any other type may hold a secret that no metadata flags as encrypted, and
overwriting it leaves the only copy in a context window that can be compacted — name the row and
leave it `⚠ Partial — unexercised`. **A row you CREATE restores by deletion:** if no override row
exists for the named culture/user/role and the AC needs one, creating it is its own logged step —
restore means deleting that row (there is no held value to write back), and the confirming re-read
checks the row is gone, not that a value matches. A `getIsFeatureEnabled` gate has no
`SysSettingsValue` row, and on a customized stand it is the *more* common gate — so it gets the same
four steps with its own tools, never a blanket refusal: capture the flag's current state, toggle it
and `refresh-feature-cache`, restore unconditionally, re-read to confirm. Whichever kind it is, if
you cannot toggle it at all, name it and leave the row `⚠ Partial — unexercised`. Every AC behind
the same row shares **one** toggle window — toggle once, run them all, restore once — kept as short
as those tests allow and never held open across unrelated work. **Announce the window before opening
it:** state it in the run output — which gate, which row — because a flipped gate changes behaviour
for every concurrent user of the stand while it is open. Within it,
`toggle → test → restore → re-read`, and **restore runs unconditionally**: a test that fails, errors
or times out does not exempt you from restoring and re-reading — treat it as try/finally, with the
restore in the `finally`. **Confirm the restore, don't assume it:** compare the re-read of that same
named row against the pre-toggle value you held; if it doesn't match, or the run is interrupted
before that comparison is made, the shared stand may be left altered for every other user of it —
surface that as a blocking risk in your report rather than moving on silently.

**Where the evidence goes.** You do not assemble the AC list by hand: with `manifest.behaviourIndex`
supplied by the behaviour analysis, the plan's own **Described in** cell already names the card + AC
list to walk for each row — walk that list, and treat a row still reading `⚠ not described` as one
the behaviour analysis has not covered yet. The Evidence column carries your per-AC result lines,
never the **Described in** citation copied across; a hand-authored summary table in its place is the
rule-1 violation.

**What the generated `Quality gates` rows must contain (the `creatio-ui-guidelines` done-gate —
`./references/build-task-execution.md`, run inside the page's last build task).** They are
TWO of the pre-seeded rows above — not extra rows you add — sharing ONE evidence id: the page's last
build task files ONE record in `<built-file>.evidence[<id>]` naming the shipped reference page you
diffed against AND the components you checked via `get-component-info` (e.g.
`referencePage: "AccountPage"`, `components: ["crt.ExpansionPanel", "crt.GridContainer"]`), and the
page's review task — a SEPARATE context wherever the host allows a sub-agent — rules on it in
`judge[<id>]`; a record reviewed by its own author is a weaker verdict, so say in `worklog.md` which
it was. The first row closes when that record is
complete; the second closes only when the judge entry marks it convincing — a record nobody reviewed
leaves the second row open even if the first reads ✅. Either row left `☐`/not-`Done`, or the first
marked `Done` with no reference-page + component evidence (a surface review), means **that page is
NOT done** — mark the page's own row `⚠ Partial` and do not report the task complete.

**The evidence record, field by field.** Records live in `evidence.json` in the migration folder
(the parent of `build-tasks/`), one per evidence id. The engine derives every id and keeps the file
current from the first slice on: every `--tasks`, `--next` and `--start` adds each id the plan
publishes as a key and never changes or drops a value already filed, so the key your row names is
there when your task starts. Fill the value under that key — never type a key from a row's label,
which is escaped for display, and never shorten or rename one.

The ids come in six shapes, for telling which id is yours: `<pageKey>#quality-gates` (the
page-design pass), `<pageKey>#confirm:<kind>:<item>` (one per ⚠ Confirm item), `<pageKey>#childpage`,
`list#listpage:<kind>:<item>`, `<pageKey>#datasource:<name>` and
`<pageKey>#directive:D<N>` (one per user directive on that page), where `<pageKey>` is `main`, `list`, `child:<Entity>`,
`typed:<Schema>` or `mini:<Schema>` (with an `@…` or `#n` suffix where two pages would otherwise
share a key). A record is complete only when its fields have the right shape:

- `referencePage` — a non-blank string: the shipped page you diffed against.
- `components` — a non-empty list of non-blank strings: the components you checked with
  `get-component-info`. On a `#quality-gates` record only, `components: []` is complete when it sits
  beside a non-blank `noChangesReason` saying why the pass needed no change; the empty list alone
  proves nothing and leaves the row unverified.
- `findings` — what the pass found and settled. It owes nobody a decision.
- `findingsRaised` — what the pass found and did NOT fix. Only a non-empty list raises a finding
  (prose here raises nothing). On a `#quality-gates` record, a raised finding keeps the judged row
  open until `decisions.md` or `findings.md` names the record's exact id as a whole token — a
  verdict alone does not close it.

A `#directive:D<N>` record takes two fields instead of `referencePage`: `howFollowed` (a non-blank
string: how the page does what the user asked) and `components` (the elements that carry it). Your
task file lists the user directives for its pages, with the user's words and the expected result: build
to them in every task, not only the one holding the directive's rows. When the page cannot do what the
user asked, do not build something else in its place — leave the directive's filed row `not-built —
needs-decision` and write `Decision needed` under `## Notes`.

A wrong shape — a blank page, a list that is empty or holds a non-string — is an incomplete record,
and the row reads unverified whatever the judge rules.

**Two platform residues a run can leave on the stand, and neither is yours to remove silently (C1,
C2).** Both are defects on the platform side: REPORT them and stop there — deleting records on a
customer's stand is the operator's decision. Know they exist, because the Applicant run had to clear
both by hand on top of a green build:

## Known Traps — the build-time half

Real failures from prior builds, each enforced by a gate or a reference — a memory aid, not new
rules.

- **Feature downgraded to a list.** Rebuilding a Visa (Approvals) as a plain `ApplicantVisa`
  DataGrid, or Activities/Emails as a `crt.Timeline`. → the mapping reference → *Standard features, widgets & actions*.
- **DCM widgets mis-placed / mis-built — and the wrong form template.** When a DCM case is present
  the form page needs a stage **progress bar**, so PREFER building the form on
  **`PageWithTabsAndProgressBarTemplate`** (it ships the bar placed + the top profile island) and
  re-bind the page to the entity; hand-adding `crt.EntityStageProgressBar` into a plain template's
  `MainContainer` is the FALLBACK. This steer applies to NON-typed pages too, not only typed ones —
  the engine emits a `Template — DCM case present` note and flags a chosen template that has no
  progress bar (e.g. `FormPageTemplate`). If you do hand-add: the **progress bar** goes in
  `MainContainer` (top of content, below the header) — NOT `MainHeader`, not a bare child of `Main`.
  **Next steps** is a tab BESIDE Feed/Attachments, built like them (caption via `#ResourceString#`,
  icon = `flag-icon`, header in the tab's `tools` slot, widget in `items`) — not a bare widget and
  not an ExpansionPanel. Both auto-populate from the case; don't hand-author stages/steps. →
  the mapping reference → *Build recipes for the components agents get wrong*.
- **Added container doesn't match the template's.** An island/container you ADD (e.g. a second
  profile island) must copy the template island's `color`/`padding`/`borderRadius`/card settings —
  not a bare, differently-styled box. → the mapping reference → *Embedded profile cards*.
- **Run-process button mis-placed / missing on a surface.** Read the process BINDING
  (`ProcessInModules` by SysModule): it may be bound to the **list**, the **form/record card**, or
  **both** — add it as a menu item in the existing `Actions` button on EACH bound surface (list →
  run for selected rows; form → run for the current record via `$Id`), labelled with the process
  **Caption** (not its code). Never a standalone button; don't assume list-only or form-only. →
  the mapping reference → *Build recipes for the components agents get wrong*.
- **Plan layout simplified at build.** Collapsing the plan's profile islands (or groups/tabs) into
  one "for simplicity" is an unannounced plan deviation — build EVERY island the plan shows (each is
  its own `crt.GridContainer` in the side profile) and every group/tab. A genuinely better
  simplification is a proposal to raise, not a change to apply silently. →
  the mapping reference → *Embedded profile cards*.
- **UI-guidelines gate deferred or run shallow.** Two failure shapes, both = page NOT done: (1)
  marking the gate `PENDING` and reporting the page done anyway; (2) running `creatio-ui-guidelines`
  only as a surface review (screenshot + schema) and skipping the
  **style-parity-with-the-reference-page** step — so `toggleType`, `title`-instead-of-`caption`, and
  island card settings get caught only after the user asks about styles on other pages. The gate
  runs when the page is saved, its core is the tool-based style diff (reference page +
  `get-component-info` per added component), and its evidence is a mandatory row in the step-8
  Plan-vs-Done table. → the guidelines skill's "Style parity" checklist item.
- **Means-of-communication downgraded to a grid.** A `ContactCommunication` detail is the native
  **Communication-options** component (`crt.CommunicationOptions`, the compositeOnly component the
  "Communication options" composite assembles — NOT `crt.ContactCommunication`, which is the ENTITY
  name, not a component type), not a plain Expanded-list — if its component/`CrtCustomer360App`
  package is missing on-stand, RAISE it, don't silently build a grid. →
  the mapping reference → *Standard features, widgets & actions*.
- **Auto-filled companion fields dropped → lone-field island.** An island/group field whose column
  is NOT on the entity (e.g. `Department`/`Job title` loaded from the selected `Request` by an
  `on<Lookup>Change`/`set<Lookup>Info` handler) must be built as a **read-only field on a view-model
  attribute** + the on-change handler — not dropped because it has no real column. Dropping them is
  what leaves a one-field island. → the mapping reference → *Embedded profile cards*.
- **`success` mistaken for "works".** clio returns `success` for bodies that fail at runtime —
  render in the browser.
- **Browser checked after each edit.** Opening the page after every save, with screenshots and DOM
  walks as the evidence, made one section's page-build tasks cost about 4.5× those that skipped it.
  One browser check per task, after the last save; between edits read the saved schema back with
  `get-page`; and read the cheap evidence first — the data requests, then the console, then the
  DOM, a screenshot only for layout — as `build-task-execution.md` → *Evidence, cheapest first*
  ranks it.
- **The save-check-fix loop.** Save, open the page, fix what it shows, save, open it again — four
  of one section's seven page tasks ran that cycle three to five times, and clicked and typed
  through the form to exercise each rule. Browser checks are at most two per task, the second only
  confirming a fix the first found; a question between saves is a `get-page` read-back; a rule is
  exercised with one value change per AC; and the task's `Browser checks:` Notes line shows the count.
- **Browser capability assumed instead of checked.** A run that promises automatic render
  verification without ever calling `list_connected_browsers` finds out at the END that it had no
  surface — and the built-in pane is no substitute, because its per-action approval gate survives a
  bypass-permissions session. The orchestrator settles it with the user before the first build
  task and your prompt quotes the outcome as the `Browser:` line; with
  `page-smoke` the check needs no surface at all. A stored preference that later proves
  unachievable is RE-ASKED, never silently downgraded while still reporting itself as automatic.
- **One answer widened into a policy.** "I'll check it myself" about one page became "Browser
  checks: 0" for every task of a four-day build, and nothing was ever opened. Only the `Browser:`
  line decides whether you check; a remark about one page in your prompt or in `decisions.md` does
  not switch the check off for yours.
- **Registry filter bar / section actions dropped.** The Classic section body carries **quick
  filters** (`initFixedFiltersConfig`) and **custom section actions** (`getSectionActions`) — the
  engine now surfaces both in the plan's `### List page` block. They are page-CENTRIC blind spots
  (the folded form page has neither), so build them on the Freedom LIST page: the quick filters as
  the list's filter controls, the section actions as list-page actions. A list page that migrated
  columns but dropped the filter bar / its `createRegistry`-style actions is NOT done. →
  the mapping reference → *Standard features, widgets & actions*.
- **A card's condition replaced by a "stronger equivalent", and the row still marked ported.** One
  of three conjunctive gates (the new-record check) was swapped for a guard the agent judged
  strictly stronger. It inverted the card's negative AC — editing any pre-existing record now
  created a record Classic never created — and the row passed as *ported* because its Evidence cited
  the card without walking its criteria. Closed by two rules: a condition substitution is a
  deviation to propose, equivalent only if it holds for every AC; and Evidence carries
  one entry per AC with negative ACs exercised on-stand, else `⚠ Partial` (Plan-vs-Done). →
  Plan-vs-Done evidence / Contract rule 7.
- **Imperative lookup filter read as "no filter".** A lookup filtered in
  `attributes.<Col>.lookupListConfig.filters` is the SAME user-visible behaviour as a declarative
  `businessRules` FILTRATION, but it is not a business rule and does not come across as one — it
  needs a Freedom filter handler. Same for `attributes.<Col>.dependencies` (the classic "recompute
  when these columns change" wiring → an on-change handler) and for a **virtual** attribute with no
  entity column behind it (page UI state — an editability/mode flag, a collection backing a menu —
  which no field insert carries). All three are now members with their own decisions; none of them
  may be reported as absent. →
  the mapping reference → *Distinguish declarative business rules from imperative logic*.
- **Detail add flow ≠ plain related list.** Many details are NOT a default add-new list: they ADD
  via a **lookup** (pick existing), call a backend **service** to link/insert, and/or are an
  **inline-editable grid**. The engine detects this from the detail body
  (`openLookup`/`addFromLookup`/`openLookupWithMultiSelect`/`openProductLookupToLink`,
  `serviceName`/`callService`,
  `ConfigurationGrid`/`getCellControlsConfig`) and raises a `detail-add-mechanism` ⚠ naming the
  lookup/service/editable-columns. An **editable-grid** detail is emitted as an **`Editable list`**
  (target `crt.DataGrid` + `features.editable.enable`, carrying the editable columns) — not a
  read-only Expanded list; build the inline edit, resolving the exact `features.editable.*` keys via
  `get-component-info` on the target version. For the lookup/service add flow, reproduce with a
  **custom add request-handler** (open the lookup → create the link records / call the service), NOT
  a naive add-new — and if a service is named, **verify it is deployed on-stand** (else port its
  logic). Do not ship a plain read-only related list for such a detail.
- **Removed row actions are their own line.** A Classic detail that overrides
  `addRecordOperationsMenuItems` without `callParent` (e.g. `Terrasoft.emptyFn`), or overrides
  `getCopyRecordMenuItem` / `getEditRecordMenuItem` / `getDeleteRecordMenuItem` to return nothing,
  removes those row actions from existing records. The engine raises a separate
  `detail-row-actions` ⚠ (and a `⚠ no row Copy/Delete` note in the Layout table), independent of
  the add flow: an add-disabled detail can keep its row actions and vice versa. Build the Freedom
  list rows without the named Copy/Delete actions and keep records opening from the list on
  click: set `rowToolbarItems` to only the actions the Classic detail keeps — Open alone when both
  Copy and Delete are gone, as one `crt.MenuItem` (localized caption, icon `edit-row-action`)
  whose `clicked` fires `crt.UpdateRecordRequest` for the row's record. Never set it to `[]` and
  never set `features.rows.toolbar: false`: any value replaces all the platform's default row
  actions, so both leave the rows with no Open. The full recipe (the exact `clicked` params and
  the Open item's guards) is the read-only detail rule in the `creatio-ui-guidelines` reference
  `page-layout-and-controls.md`. A
  removed Classic Edit maps to nothing: Freedom has no separate Edit row action, so it never means
  "stop records opening". When the override is in a form the engine cannot read (a reference to
  another function, an over-long body), the same ⚠ says its effect is **UNKNOWN** and the Layout
  note reads `⚠ row-action override unread — check by hand`: read that Classic member and drop
  every Copy/Delete it leaves out.
