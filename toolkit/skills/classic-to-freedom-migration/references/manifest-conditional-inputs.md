# Conditional manifest inputs (step 4.2)

Each section is a step-4.2 manifest input that applies only when its surface signal exists. SKILL.md
step 4.2 names the signal and sends you here; the inputs every run needs stay there.

## profileSchemas — the page embeds a profile card

- **`profileSchemas` (required once the page embeds a profile CARD — the compact card of a LINKED
  record)** — a classic page can embed a small profile page of a linked record (a "requester" block
  on a request page; `AccountProfile` on `ContactPageV2`). The engine recognises it from the
  `modules` config (`config.schemaName` + `config.parameters.viewModelConfig.masterColumnName`) and
  emits it under `changeSet.profileCards` — but it needs the profile schema's OWN body to know the
  **profiled entity** and **which columns the card displayed**: fetch it with
  `get-client-unit-schema --schema-name <ProfileSchema>` and pass
  `{ "AccountProfileSchema": { "body": "<define(...)>" } }`. **The bundle (4.0) does NOT gather
  these** — add them yourself, exactly like `detailSchemas`. The only other resolved answer is
  `{ "<SchemaName|moduleName>": false }` — record it once you have VERIFIED there is no separate
  profile schema to read (the config names none, or it is unreadable), then rebuild the card by hand
  per the reference. **The structure gate BLOCKS** until each recognised card is resolved one way or
  the other (without it the Freedom side profile would be built empty). Build guidance:
  `./references/classic-to-freedom-mapping.md` → *Embedded profile cards*.

## addRecordMiniPage — the section's quick-add mini page

- **`addRecordMiniPage` + `miniPageSchemas` (required for a section — the quick-add mini page,
  folded + gated)** — the section's **add-record mini page** is often registered at the
  module/edit-page level (`SysModuleEdit` → `miniPageSchema` with `miniPageModes` containing `add`),
  **NOT** in the section body — so the engine will NOT find it from the section body alone and must
  not assume "none". Resolve it from `list-entity-client-schemas` (a per-type `editPages` entry
  carrying `miniPageSchema` + an `add` mode) and record `manifest.addRecordMiniPage` =
  `{ "schema": "<MiniPage>" }`, then **fold it** by assembling its bundle
  (`get-classic-page-sources --schema-name <MiniPage>`) into
  `manifest.miniPageSchemas["<MiniPage>"]` so the engine emits its FULL layout under
  `### Add mini-page mapping`. If there is genuinely none, record
  `manifest.addRecordMiniPage: false`. **The structure gate BLOCKS** until the mini page is folded
  or explicitly `false` — leaving it unresolved makes the engine flag `⚠ NOT verified` (it will not
  silently claim "no mini page"). **Building the mini page is NOT enough — WIRE it to `+ New`:** in
  Freedom "this section adds records via this page" is a configuration record (a RelatedPage binding
  with the **add** purpose), NOT part of the page body — so `create-page` alone leaves the mini page
  an ORPHAN schema that nothing opens and `+ New` still shows the full form. Creating that
  add-binding is a gated deliverable (the Plan-vs-Done checklist carries a "Mini page wired to '+
  New'" row); verify on-stand that `+ New` opens the mini page, not the full form.
- **`previewPage` (the same mini page's VIEW mode — the card shown on hover over a record link)** —
  the add path above folds only the quick-add form. When the object's registration lists `view` in
  `miniPageModes`, record `manifest.previewPage` = `{ "schema": "<MiniPage>", "modes": [...] }` with
  its bundle in `manifest.miniPageSchemas`; record `false` once you have verified there is no hover
  card. Do NOT record a view-only mini page as `addRecordMiniPage: false` and stop there: its card
  then has no target. The engine raises the `preview-page:<MiniPage>` question when the schema shows
  a card (also from the folded add mini page). What to read, the gate and the mapping:
  `./references/preview-page.md`.

## Dashboard delivery mode — `signals.dashboards` found dashboards

Chain 2 of `signals.dashboards` (SKILL.md step 4.2): run it once chain 1 has returned the section's
dashboards.

**The delivery mode, PER dashboard** (a section can own a packaged and an unpackaged dashboard at
once, so the section's own package does NOT predict it — read the actual bindings).
`SysPackageSchemaData` where `SysSchema.Name = 'SysDashboard'`, select `Name`, `SysPackage.Name`,
`Data`. `Data` comes back as JSON — `{"PackageData":[{"Row":[{"SchemaColumnUId":…,"Value":…}]}]}`.
**Strip a leading BOM before parsing** — `Data` frequently starts with `﻿` and `JSON.parse` throws
on it. Do NOT catch that and skip the row: a skipped row reports its dashboard as stand-only. A
dashboard is **packaged** when its `Id` is the `Value` of the entry whose `SchemaColumnUId` is
`SysDashboard`'s `Id` column (`get-entity-schema-properties`) — an INHERITED base column, so that
UId recurs across schemas and identifies nothing by itself. The owning package is that binding's
`SysPackage.Name`; present in **no** binding ⇒ **stand-only**. Match on the dashboard's `Id` across
**every** binding that query returns. **Do NOT narrow the scan by package:** a dashboard's binding
is unrelated to where its section's schema lives, so that shortcut returns a *wrong* answer rather
than an empty one — a packaged dashboard reads as stand-only. Worked example:
`./references/classic-to-freedom-mapping.md` → *Section dashboards*.

**Who sees each dashboard (its access rights).** Read each dashboard's read rights as `dashboard-rights`
says, as a user who sees all, and record who may read the
dashboard in the item's `rights`, in the user's terms (`"rights": "Finance managers only"`); `true`
when the rights limit it but you cannot name the audience; `false` when every user who can open the
section reads the dashboard. Write `rights` on every item, as for the dashboards shown inside a page
below. For every moved dashboard whose `rights` limit it, the engine asks
the plan question `dashboard-rights:<id>` (kind `access-rights`): a Freedom dashboard is shown to
everyone who opens its page, so keeping or dropping the Classic audience is the user's answer —
never an orchestrator decision (`--plan` refuses one that decides rights on its own).

**What an earlier migration already decided.** The plan reads the migration folders beside its own
(keep the runs of one application side by side). When one of them built a tab or widget captioned
like one of these dashboards, or its `decisions.md` decided about one, the engine asks
`earlier-run:<folder>@<key>` (kind `earlier-run`): the user keeps what that run built or replaces it,
and the answer names what happens to the earlier build. Never plan the same dashboards a second way
without that answer. The key follows what that folder decided, so when it decides or builds more,
the plan names the old answer stale and asks again: record the new answer under the new id.

## Card dashboards — a page loads a dashboards module inside itself

A Classic card can show dashboards from its code: a method calls
`this.loadModule("SectionDashboardsModule", "<container>", …)` (or `sandbox.loadModule`), or its
`modules` block declares a dashboards module. Its body names no dashboard, so the engine cannot see
which ones it shows or who may see them, and `--plan` stops on the gap `card-dashboards:<pageKey>`.

Read them the way `signals.dashboards` reads a section's: the module's parameters name the section or
record whose dashboards it shows; read `SysDashboard` for that section with `execute-esq`, as a user
who sees every record, and read each dashboard's access rights. Record per page key:

```json
"cardDashboards": {
  "child:UsrLicence": { "items": [
    { "id": "<SysDashboard.Id>", "caption": "<title>", "rights": "Finance managers only" },
    { "id": "<SysDashboard.Id>", "caption": "<title>", "rights": false }
  ] }
}
```

`rights` is required on every item: who the dashboard is shown to, in the user's terms; `true` when
rights exist and name no audience; `false` when everyone who opens the page sees it. `items: []` is a
read that found none. The plan lists each dashboard under `### Dashboards shown inside pages` and asks
`card-dashboards:<pageKey>` (how the page carries them, and what happens to a widget that cannot be
narrowed to the record) and `dashboard-rights:<id>` for every dashboard, also one shown to everyone:
Freedom widgets are shown to everyone who can open the page, and only the user decides that. An
answer is the user's own `Kind: answer` entry; the orchestrator never answers it.

## typedPages — the entity opens a different page per Type

- **`typedPages` + `typedPageSchemas` (required for a typed entity — each per-type form is a FULL
  deliverable, folded at PLAN time, gated)** — for a **typed entity** (records open a DIFFERENT edit
  page per Type — e.g. `Document` →
  `DocumentICPage`/`DocumentOCPage`/`DocumentRegistryPage`/`ActPageV2`), the per-type Classic edit
  pages ARE the form deliverables (the base `*PageV2` is only their shared parent/seed, **not** a
  separate form). Get the list from `list-entity-client-schemas` (`editPages` carry per-type
  `typeColumnValue` AND `typeColumnDisplayValue` — the Type's resolved display NAME) →
  `manifest.typedPages` (`[{ schema, type, typeName }]`): map `typeColumnValue` → `type` and
  **`typeColumnDisplayValue` → `typeName`**, so the plan names the Type (e.g. "Retirement plan")
  instead of a raw GUID — a bare GUID tells the approver nothing about which Type each form is for.
  If the tool could not resolve the name (`typeColumnDisplayValue` empty — no rights / no display
  column), the plan falls back to the GUID with a ⚠ to resolve it on-stand; the engine also accepts
  `typeColumnDisplayValue` verbatim on the entry. Then **fold EACH**: assemble its own bundle
  (`get-classic-page-sources --schema-name <TypedPage>`) into
  `manifest.typedPageSchemas["<TypedPage>"]` (a nested manifest, exactly like `childPageSchemas`) so
  the engine emits its FULL per-type design spec under `### Typed page mappings`. The ONLY escape is
  `{ "bindOnly": true }` on the entry — use it **strictly** when you have VERIFIED that type's
  layout is **identical to the base** (a type-specific binding, no separate form). **`bindOnly` is
  NEVER a way to get past a typed page that won't fold cleanly.** If its fold BLOCKS (its own gate:
  `unresolvedParents` / merge warnings / skeletal seed) or shows a real per-type delta, that is a
  **BLOCKER to RESOLVE** — re-assemble its bundle / fix the input and fold it as a full form — not a
  reason to mark it `bindOnly`. Marking a type `bindOnly` when it actually has its own layout delta
  **silently loses that delta** (the engine then renders only the shared base form for it). Rule of
  thumb: `bindOnly` requires positive evidence of "identical", not the absence of a working fold.
  **The structure gate BLOCKS the plan until every typed page is folded or `bindOnly`** — "per-type
  field mapping done at build" is not a valid resolution (it is exactly what shipped 1 of 4 typed
  forms). Fetching all N typed bodies is inherent: you cannot build a form whose body you never
  read. **The gate also checks the folded tables are actually FILLED:** a typed fold with an **empty
  Layout** (0 fields — bad bundle/seed), or one whose body **declares business rules but maps none
  into the Logic table** (rules dropped/unread), is INCOMPLETE and blocks — you do not proceed on an
  empty per-type table. (The base `*PageV2` is not rendered as a "general mapping"; only the List
  page + the per-type forms appear, and the Overview counts the typed forms, not the base's
  fields/0-rules.) **Building the per-type forms is NOT enough — ROUTE each Type to its form:**
  Classic keeps the type→page map in per-type `SysModuleEdit` rows; Freedom needs the equivalent
  RelatedPage binding **per Type** (by the Type column). Without the routing, only ONE Type ever
  opens its form and the other N−1 are built-but-unreachable dead schemas. The routing is a single
  gated deliverable for the whole typed entity (the Plan-vs-Done checklist carries a "Per-type page
  routing" row) — do not leave it to be noticed; verify on-stand that opening/`+ New` on each Type
  routes to its own form.

## opensClassicPage — a child entity owns another section

**`"opensClassicPage"` — the SECTION BOUNDARY, and it has to be asked BEFORE the fold.** The moment
`list-entity-client-schemas` / `list-pages` tells you the child entity has a section of its own (its
own `SysModule`), stop and ask ONE question: *"`<Entity>` is its own section — keep its Classic card
and just open it from this detail, or migrate it too?"* Asked here it costs one turn; asked after
the fold it costs the whole fold and everything downstream of it. **Recommend an answer instead of
asking blind, and let the SCOPE decide which.** A single-section run (`planMeta.scope` names one
section) → recommend keeping it Classic: the other section is not what the user asked to migrate,
and its card works unchanged. A whole-package run → today's behaviour, migrate it: there the other
section genuinely IS in scope. The recommendation is a recommendation — the user's answer settles it
either way, and the engine does not auto-default (it cannot: nothing in the manifest says
machine-readably which scope this run is, nor whether the child entity owns a `SysModule`). Answer
"keep it Classic" → record `"opensClassicPage": "<the Classic page it keeps opening>"` on that
detail's entry, `"ownSection": "<Section>"` when you know the section's name (never invent one).
What the engine then does: the child is RESOLVED for the structure gate, its page is **never
folded** (no `childPageSchemas` entry, no recursive mapping, no child gate — so that page's own
warnings cannot reach this plan), it **publishes no deliverable at all** (an
`N/A — cross-section boundary (approved)` row in `--checklist`/`--verify`, so nothing about it can
ever read MISSING), and the plan states the boundary in the user's terms in both the Main scope
(`Reuse (Classic)`) and the child section. Record the decision in `decisions.md` like every other
answer. Two guard-rails: this is the USER's line to draw, never yours to declare (Contract rule 4
stands — "big / shared / view-only / follow-on" are still not skip reasons), and if the child entity
already ships a Freedom form, `reuseFreedomPage` is the better answer and wins. Widening the scope
later is just dropping the key and supplying the schema — a re-plan, not a defect.

## siblingOf — this page matches one an earlier migration built

Record it at discovery when either holds:

- the user says this page matches a page migrated before ("the same rules as page X", "the two pages
  are identical except for the buttons");
- an earlier migration folder in the project rebuilt a page with the same **custom** Classic parent
  schema as this one. Platform templates (`BasePageV2`, `BasePageProcessTemplate`, …) do not count.

```json
"siblingOf": { "folder": "<earlier migration folder>", "page": "<the Freedom page it built>",
               "reason": "<the user's words, or the shared parent schema>" }
```

The engine turns it into a `sibling-page` ⚠ Confirm that names the earlier page and offers three answers:

- **reuse** the built page from this page's process steps, building nothing here;
- move the shared logic into one **shared module** that both pages import;
- build a **separate page**.

Ask it like any decision and record the answer in `decisions.md`. Reuse never edits the earlier page or
the process silently: the rebinding and the differences go to the user. A shared module changes the
earlier page, so say that in the option. `page` is required: a `siblingOf` without one is reported as a
malformed ⚠ item, never ignored. It is this bundle's own fact, and a fold does not inherit it. The code
that follows each answer is `./references/page-code-architecture.md` → *A page that matches an earlier one*.

The row closes like every ⚠ Confirm row: the build files an evidence record under
`<pageKey>#confirm:sibling-page:<page>` (`referencePage` = the earlier page, `components` = the modules the
answer built or imports, or the earlier page itself for reuse, `findings` = the answer and its `decisions.md`
entry), and the page's judge rules on it.

## warningDispositions — a remove or merge of a name nothing in the supplied chain defines

A `remove` or a `merge` of a name nothing in the supplied chain defines (no layer and no seed
inserts, moves, sets, parents under or aliases it; typically a stray, mistyped or copied name — a
block copied from a record page into a section whose chain never had that element is the common
merge case) is `fidelity`, not `correctness`: the Classic runtime ignores a remove of a name it does
not have, and a merge onto one returns `false` without an error, so schema order (F1) cannot clear it
and it does not block. A merge of the name is not a definition, so a name only merges mention counts
as undefined, and a remove of it is a no-op too. The engine drops a no-op merge's stub, so the
element is not on the folded page and the `parentName` the merge carried is no unresolved parent. A
merge is settled only over a supplied, non-skeletal seed: with no seed (a section run without
`section.seed` included) or a skeletal one it stays `correctness` — it is most likely the missing base
element — and the remedy is to supply the seed.
Its hint says "no effect in Classic **unless the chain is incomplete**": absence from the SUPPLIED chain proves absence in Classic only if the seed is the
full parent-template chain, so confirm the base seed when it is partial (F2) — the hint says so
outright when the seed is absent or `possiblyPartial` — then close it with `n/a`. The same applies
to a layer that removes or merges a name and inserts it in the same layer (its hint says
"re-inserted" or "defined by the same layer": the layer's merges and removes run before its inserts), even when a
later layer customises the inserted element. A seed layer's own no-op remove or merge arrives already
CLOSED by the engine when the seed looks complete (the plan lists it as "CLOSED by
the engine" — nothing to record). Otherwise, if ANY layer defines that name (lower, the same
without inserting it, or later — the hint says which), it stays `correctness`: a later one means
schema order (F1), a lower or same-layer one means the base element is missing from the seed (F2).
A `remove` that carries `properties` is not this case: it patches an element, so on a name nothing in
the supplied chain defines it stays `correctness` and blocks.

## Related-list behaviour — what `detailSchemas` bodies must carry

Classic replacing schemas are read PER-LAYER (not merged like Freedom's full hierarchy), and behaviour that
governs the related list — **read-only** (`getAddRecordButtonVisible: return false`, the system-maintained
stage-history pattern), a disabled or custom add, fixed list filters — is often declared in a BASE layer while the
customer's top override only tweaks columns. A top-only `body` misses it, and the detail is wrongly shown as
add/edit/delete; so supply the whole chain as `bodies`.

The same scan finds what users do with each row, and makes each a row of the list's own block under the plan's *Child page mappings* (the `--spec` *Detail features* table) and a ⚠ Confirm
question (`detail-feature`) that a build task owns until it is built or a person decides it:

- **row colour** — `prepareResponseCollectionItem` sets `customStyle` (*Row styling*);
- **per-row lock** — a row-action getter (`getCopyRecordMenuItem`, `getEditRecordMenuItem`,
  `getDeleteRecordMenuItem`) that binds `Enabled` to the row's data rather than to the selection, or an
  `onActiveRowChange` that sets state (*Row lock*);
- **bulk edit** — the `RecordsGroupEditing` mixin, or code built around `editSelectedRecords`
  (*Tools menu: + Edit selected records*).

When that behaviour lives in a mixin the detail mixes in (an order-status mixin that re-adds "Edit selected
records"), add the mixin's body to `bodies` too. A related list you analyse by hand instead (a main-page detail
with no bundled schema) owes the same rows in the plan's *Adjustments*, each asked with `AskUserQuestion`, never
left to a builder to drop.

## Texts — the page and its details carry localizable strings

- **`resourceStrings` (page) and `detailSchemas.<Detail>.resourceStrings`** — the same strings as
  `resources`, in every Classic culture (`{ "Key": { "en-US": "…", "fr-FR": "…" } }`). The engine
  echoes the en-US text of each string the page uses on `changeSet.resources` and its values in the
  other cultures on `changeSet.resourceCultures`
  (key → { culture → text }), with the Classic string each came from on `changeSet.resourceSources`.
  Authoring those values is part of the build. A folded child, typed or mini page carries the same
  three fields on its own `changeSet` in the result.
- **A detail's `title` is the detail schema's internal caption**, never the title the page shows. The
  related list's title is, in Classic's order: the page string named by the page's
  `details.<X>.captionName`, then the page string `<X>DetailCaptionOnPage`, then the detail's own
  `Caption` in its `resourceStrings` (e.g. `{ "DocumentDetailV2": { "body": "<define(...)>",
  "resourceStrings": { "Caption": { "en-US": "Documents" } } } }`). When none of them is readable, the
  plan asks for the title in ⚠ Confirm. Standard lists (Activities, Emails) are titled the same way.
- **A field with no entity column behind it** is labelled, in every culture, by the page string its
  own caption names (`caption`, then `labelConfig.caption`), else the page string of the field's
  name, else `<Field>Caption`; a column-bound field auto-labels from the column title.

## enumVocabulary — the drift guard's only input

the TARGET STAND's own enum values, as `{ "ViewItemType": {…}, "ContentType": {…}, "DataValueType": {…} }` (member name → number). The engine pins these three enums from core `sysenums.js` and reads them to identify every Classic element, so a stand on a different platform line can disagree. Supply this and the engine diffs it against its pinned tables: a **value mismatch BLOCKS** (every element of that kind would be mis-identified), a member only the **stand** carries surfaces as the non-blocking `enum-drift-advisory` (so a release that merely adds a member cannot halt every migration), and a member only the engine carries is not a finding. clio's `get-classic-page-sources` writes this key into the manifest it assembles, read from the stand's own `sysenums.js`; it leaves out a table it could not read and says so in its warnings. **Omit it, or supply only some of the three tables (a table left out), and the guard reports nothing for what is missing** — that is the documented behaviour, not a silent pass. **A malformed key BLOCKS**: a key other than the three above (a misspelling such as `ViewItemTyp`), a table that is present but not an object (`null` included), a vocabulary that is present but not an object (`"enumVocabulary": null` included), or a member that is not a number fails the gate with a reason naming its path, because a broken echo would otherwise read exactly like an absent one. Re-collect it with `get-classic-page-sources` rather than editing it by hand.
