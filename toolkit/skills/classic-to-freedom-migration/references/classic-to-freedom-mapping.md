# Classic To Freedom Mapping

Use this reference when classifying Classic UI artifacts during migration planning.

## Classification Categories

| Category | Use When | Freedom Target |
| --- | --- | --- |
| Direct Freedom analog | The Classic element is a standard layout or data-bound control. | Freedom UI view item, data source, section list, form field, tab, expansion panel, grid, button, or action. |
| Configurable business rule | The behavior controls visibility, editability, required state, simple value setting, or dependent lookup filtering. | Page or entity business rule. |
| Handler, converter, or validator | The behavior needs request interception, async logic, custom formatting, non-trivial validation, or calculated UI state. | Freedom UI handler, converter, validator, or helper module. |
| Backend/service dependency | The behavior depends on process execution, web service calls, C# logic, SQL, integrations, or permission checks. | Reused or adapted backend schema/service plus Freedom UI caller. |
| Unsupported/manual decision | The behavior has no reliable Freedom equivalent or changes UX/product behavior. | Explicit product or architecture decision before implementation. |

## Package Placement Mapping

Decide package placement before page/template mapping. Do not assume a Classic section can be migrated into its original package.

| Package/Ownership Situation | Migration Placement | Notes |
| --- | --- | --- |
| Classic owning package is editable, source-owned, and matches the target app ownership | Same package | Preferred only when ownership and runtime editability are both clear. |
| Classic owning package is locked, installed, or vendor/base-owned, but Creatio can create replacing schemas in the design package | Replacing/extension package | Use for page replacements or additive Freedom artifacts that should not mutate the locked source package. |
| Classic owning package is read-only, unsafe to mutate, or user wants isolation | New package/app | Default safe option when ownership is uncertain or migration should be parallel. |
| Existing Freedom page for the same entity already exists in an editable app/package | Update existing Freedom package/page | Avoid duplicate sections/pages unless there is a documented reason. |
| Package lock/editability cannot be verified and implementation would touch shared/base assets | Manual decision or blocked | Planning can continue, but implementation must wait for package ownership confirmation. |

Evidence to collect:

- package name, UId, maintainer, install type or lock/read-only indicators
- installed app ownership and section ownership
- existing replacing schemas or Freedom pages for the same entity
- explicit user package strategy, if provided

## Section Host Mapping

A writable package answers *where pages go*. It does not answer *whether the section can be
registered in the menu* — those are two different questions, and conflating them is how a run builds
every page and only then finds that `create-app-section` cannot run.

**Creatio puts a section created through `create-app-section` into the application's current
package** — its editable `Current` package, else its editable primary package, else another editable
package of the app, else a new package — never into a package the caller names. clio's `package-name`
argument only refuses, before any change, when that package is not the one named. Everything below
follows from that one fact. Editable means `SysPackage.Maintainer` equals the `Maintainer` system
setting and `InstallType` is 0; a `Current` link on a package that is not editable is ignored.

| Application situation | Section host | Notes |
| --- | --- | --- |
| App's editable current package IS the target package | `existing-app` | The section lands where the plan says, whether or not the target is also the primary package. `new-app` is not offered. |
| App has no usable current package, and its editable primary package IS the target package | `existing-app` | Same: Creatio falls back to the primary package. `new-app` is not offered. |
| App's editable current package is NOT the target package | `new-app`, or the user makes the target the current package in the Application Hub and re-runs | Registering anyway writes the section into a package the migration does not own; `create-app-section` with `package-name` refuses. |
| No usable current package, and the primary package is NOT the target or is locked | `new-app`, or the Application Hub option above | Design-time writes into a locked package are refused; unlocking a vendor package is not a migration decision. |
| App has **no** current and **no** primary package | `new-app`, or the Application Hub option above | Typical of an app created by *installing* a package. An older clio's `get-app-info` fails with *"Primary package not found in response."* — that error IS the evidence, not a tool defect; a newer one returns the current package with `package-role`. |
| No app owns the entity's package | `new-app` | `create-app` gives the new app its own editable primary package. |
| User accepts URL/page-binding reachability only (offered only where `existing-app` is not) | `pages-only-no-menu` | Legitimate, but it must be an approved decision recorded in `decisions.md` — never a silent fallback after a failed registration. |
| A Freedom section for the object is already in the menu, and the user chose to extend it | `existing-section` | Nothing is registered and no app is created, so the app's primary package does not matter. The Classic customizations go as extensions of the existing list and form pages into a new package; `sectionHost` names both pages. Only by the user's choice, asked once before the plan. |
| A Freedom record page for the object exists but no Freedom section does, and the user wants a section over it | `section-host` | A new list page; the existing record page is the section card and is not planned again unless `sectionHost.rebuildCard: true`. The section record is its own deliverable on the `section` page key. `sectionHost` names `formPage`, optionally `listPage` and `code`, and `sectionRecords` — the object's existing section records, each `{ id, code, package, listPage, formPage }` (`[]` when none; `package: null` with `createdOn` for a record no binding carries, whose owner is unknown) — and `entityRow`, the object's `SysModuleEntity` row `{ id, package }` (`null` when none). Each listed record is a plan question, answered in `manifest.planQuestions` with the user's D<N> and the option chosen, `"choice": "new" | "reuse"`; the default is a new section record, and a record is re-pointed only on `reuse`. |
| A Freedom section for the object is already in the menu, and the user chose a parallel one | `new-app` + `planMeta.parallelSection: true` | A second section over the same object, built from the full Classic page; the existing section is not changed. Only by the user's choice, asked once before the plan. |

Record the answers in `manifest.placement` — `targetPackageEditable`, `application`, `currentPackage`,
`primaryPackage`, `targetPackageInApplication` and `sectionHost.mode`, each as
`{ "resolved": true, … }`; `migrate.mjs --plan` refuses to present a plan until they are resolved.
`existing-section` registers nothing, so it needs only `targetPackageEditable` and `sectionHost`
(with `listPage` / `formPage`). `section-host` registers a section record as a data binding of the target
package rather than through an app, so it needs the same two keys (with `formPage` and `sectionRecords`).

**`new-app` is ONE `create-app` call, never `create-app` followed by `create-app-section`.** Pass
`optional-template-data-json` with BOTH `useExistingEntitySchema: true` and `entitySchemaName: "<Entity>"`
(the entity must already exist), and the app's own section lands on your object. Omit them and Creatio
mints a new canonical entity named after the app and a starter section on it — three pages that migrate
nothing — and a following `create-app-section` then adds a second section beside that one. The two
tools are not the same mechanism: `create-app` calls `AppInstallerService.svc/CreateApp`, the platform's
app generator; `create-app-section` writes the section through `DataService/json/SyncReply/InsertQuery`,
which is why it takes ~90 s, contends with itself, and has no template argument. Use it for a SECOND
section in an app that already exists — the `existing-app` rows above, always with `package-name` = the target
package; a refusal is a blocker, never a cue to register the section by hand.

**Never repair an app's package composition unasked.** Linking a package to an application,
flipping its primary flag or switching its current package changes which package owns the app's identity and where the Section Wizard
writes every future schema. Surface it as a decision; the user picks the host mode — or makes the target
package the app's current package in the Application Hub themselves, and the facts are re-recorded.

## Layout Mapping

Start with the page template, then map child controls. Do not choose a Freedom form template only from the entity name or section caption.

## Template Mapping

| Classic Template/Parent Pattern | Freedom UI Analog | Notes |
| --- | --- | --- |
| `BaseSectionV2` section grid | `ListPageV3Template` or an existing Freedom list page for the same entity. | Preserve folders, import/export, tags, summaries, actions, and grid columns where applicable. |
| `BaseModulePageV2` edit page with tabs/details/files/notes | `PageWithTabsFreedomTemplate` or an existing form page. | Default choice for Classic cards with tabbed detail areas. |
| Classic card with important side/profile area and right panel behavior | `PageWithRightAreaAndTabsFreedomTemplate` or existing right-area form page. | Use when the side/right area is functional, not merely decorative. |
| Classic card organized around top header/status/stage region — **elements in the Header container** (not just the title) | `PageWithTopAreaAndTabsFreedomTemplate` (Tabbed page with area on top). | Use when the Classic `Header` container holds fields/controls. Place those header elements in **`TopAreaProfileContainer`** (the template's top `crt.GridContainer` under `MainContainer`), not the narrow left profile. |
| Card whose object HAS a DCM case (needs a case-stage progress bar) | **`PageWithTabsAndProgressBarTemplate`** — it SHIPS the progress bar in the right place. | **Prefer this over hand-adding `crt.EntityStageProgressBar`.** Pick it at plan time when the DCM check finds a case; after `create-page` the new page is bound to the template's demo object, so **re-bind it to your entity** (set the page's entity/data source to the target object). Hand-adding the bar into `MainContainer` is the FALLBACK for when you are already on a no-bar template or the page already exists. |
| Detail / child edit page with **MANY columns — `>= 15` inputs, OR it has tabs / related lists** (a wide record), or a simple edit page without tabs/details | `PageWithAreaFreedomTemplate` (Grid page), or `BlankPageTemplate` if no standard form region is needed. | A wide detail/child form → the full-width Grid page. Prefer a standard form template unless the Classic page is truly custom. **Block heights:** its content area `CardContentWrapper` ships `"rows": "1fr"` for ONE block; when you put blocks in more than one row, merge it with `"rows": "minmax(max-content, 32px)"`. `1fr` and `auto` give every block an equal part of the window, with an empty area under its fields. |
| Mini page, **or a detail / child edit page with FEW inputs — `< 15` inputs AND flat** (no tabs / related lists) | `BaseMiniPageTemplate` (Mini page), modal, side panel, or a manual UX decision. | Few-input child forms are better opened as a quick-add / mini card than a full record page. Record whether mini-page behavior is create/edit/preview/quick action. |
| Mini page **view mode** — the card shown on hover over a record link (`MiniPageModes` with `VIEW`, items bound to `isViewMode` / `getVisibility`) | `<Entity>_PreviewPage` on `BasePreviewPageTemplate` (group `PreviewPage`), bound through the RelatedPage addon key `PreviewPageSchemaUId`. | A separate page, not a mode of the add mini page. Gated by the `preview-page:<MiniPage>` plan question; mapping, binding and the rows without a target yet: `./references/preview-page.md`. |
| Classic detail based on `BaseGridDetailV2` or configuration grid | Freedom related list/detail data source with `crt.DataGrid`, existing detail component, or custom handler-backed list. | Preserve add/edit/delete restrictions, inline edit behavior, filters, and parent-column binding. |
| Custom Classic module or heavily customized parent schema | Existing Freedom page pattern, `BlankPageTemplate`, or manual decision. | Do not force-fit if the parent template provides behavior that has no Freedom equivalent. |

For each Classic page/detail, record:

- parent schema chain and inherited template behavior
- structural slots used: header, side area, content area, tabs, details, files, feed, action menu, modal area
- candidate Freedom templates considered
- selected Freedom template or existing page
- reason for selection and rejected alternatives

## Control Mapping

| Classic UI Pattern | Freedom UI Analog |
| --- | --- |
| `diff` insert/merge/move/remove operations | `viewConfigDiff` items with stable names and explicit parent placement. |
| Field group or container | `crt.FlexContainer`, `crt.GridContainer`, expansion panel, or form section depending on existing page patterns. |
| Tabs | `crt.TabContainer` and tab items. |
| Details | Freedom detail/list component or related data source section. |
| Section grid | Freedom list page or list component bound to the target data source. |
| Actions menu | Freedom actions, buttons, or handler-backed commands. |
| Mini page | Freedom mini page, modal, side panel, or explicit UX decision if the Classic interaction has no direct analog. |
| Radio group (`ViewItemType.RADIO_GROUP`) | `crt.RadioGroup` with named `crt.RadioGroupItem` options where the target stand carries it, else `crt.IconRadioButton` — see *Radio groups* below. |

### Fields that are not entity columns

When the entity columns are supplied and a field's `bindTo` is not one of them, the engine reads the Classic view
model first:

- **A page attribute the Classic page declares** (`attributes: { UsrX: { dataValueType, value } }`) is the page's own
  state, so the field is an **editable** control over a page attribute: the attribute keeps its Classic default
  (`{ value }`, or `{}` with none), with no PDS path and no PDS column, and it raises no `attribute-virtual` decision
  (the ChangeSet creates it). The control comes from the attribute's `dataValueType` through the same selection as a
  column's type: Boolean → `crt.Checkbox`, text → `crt.Input`, numbers → `crt.NumberInput`, dates → a date picker. An
  attribute with no `dataValueType`, or a code the engine does not know, gets an editable `crt.Input` and is named in
  the `field-control` decision. Logic that computes the attribute stays on the imperative-logic worklist. Other
  bindings to the same attribute — a radio option's `disabled`, a radio group — read the same page attribute.
- **A page attribute field Classic disables statically** (`enabled: false` or `readonly: true` on the field) gets
  the same page attribute and control, but **read-only**. Only these static signals make it read-only, and only from
  the layer that states them last: a later layer that states `enabled` or `readonly` as a binding, or removes the key
  (`remove … properties`), clears the literal; removing `controlConfig` clears the masking the same way.
- **A page attribute the page's own methods write** (`this.set("UsrX", …)`), with no attribute `dependencies` entry
  listing it in its `columns`, stays **editable**, as Classic rendered it: an init method that sets a starting value
  the user then toggles looks the same as a computed value. Every such field is named, with the method(s) that write
  it, in one `field-attribute-computed` decision (each attribute once, however many fields bind it): if the value is
  one the page computes and only shows, make the field read-only by hand. A dependency on the attribute is the Classic "the user changes it and the page reacts" wiring,
  so such an attribute is not named.
- **A masked text field on a declared page attribute** (`controlConfig: { protect: true }`, a password-style input,
  on an attribute whose type gives a plain single-line `crt.Input`) is a `crt.PasswordInput`, a
  password-style masked input that stays editable as in Classic, and is named in a `secret-column` decision of its own
  (`(<n> masked fields)`). The masking is on screen only: the stored value is the real secret, not a hash or
  ciphertext. `crt.PasswordInput` is `compositeOnly` (no Designer toolbar entry), so verify on a stand that the built
  field masks its value. It is emitted only where the run's component registry shows the target stand carries it
  (a stand export, or a pinned `manifest.platformVersion` the vendored index carries it on, as for radio groups);
  otherwise (no registry or an unindexed pinned version, both the vendored union, or an export without it) the field
  is a **read-only** `crt.Input`, which shows the value unmasked, named in a `secret-column` row
  (`(<n> masked fields, not masked)`) that says so and how to re-run with the stand's registry or a pinned version.
- **A masked field on an entity column** is emitted exactly as if it were not masked, whatever its type, and is named
  in no `secret-column` row: the masking of entity columns is not migrated. On a process page, a masked text parameter
  of the page is a masked field like the attribute above, whether or not the page declares it. A masked non-text page attribute keeps the
  control its type gives, also with no row. A hashed or encrypted column keeps its read-only `crt.Input`. A masked name
  that is neither an entity column nor a declared attribute keeps the read-only linked value below unchanged.
- **A hashed or encrypted page attribute** (`HASH_TEXT` / `SECURE_TEXT`) is never made a page attribute, so its value
  is not put on screen: the field keeps the read-only linked value below, and the attribute is named in the hashed /
  encrypted `secret-column` row like such a column. On a process page, a page parameter of that type keeps its place on
  the page, but its field is read-only and bound to nothing, also when no step names the parameter.
- **A Lookup (or other non-scalar) page attribute** (Lookup, Guid, Enum, image lookup, a collection, `isLookup`, or a
  type with no field control) keeps the read-only linked value below and raises one `field-attribute-lookup` decision
  naming the attribute (one per attribute, however many fields bind it), also when the field is masked: its values
  source has to be built by hand.
- **A page attribute that maps a related column** (`columnPath`, or `type: Terrasoft.ViewModelColumnType.ENTITY_COLUMN`,
  numeric `0`)
  is that column's value, not page state: its field keeps the read-only linked value below, as an undeclared name.
- **A name the page does not declare** is a value shown from a related data source: a read-only field
  (`linkedValue`) over `PDS.<name>`, with the nearest entity columns as a hint for a renamed column.

### Radio groups

The engine builds a Classic `RADIO_GROUP` as `crt.RadioGroup` only when the run's component registry shows the target
stand carries `crt.RadioGroup` and a `crt.RadioGroupItem` with the `caption` input: a stand registry export
(`manifest.componentRegistry`) or a pinned `manifest.platformVersion` that has them. A build whose `crt.RadioGroupItem`
has no `caption` would show each option's raw value as its caption, so it keeps `crt.IconRadioButton` too, as does every
other run: every indexed version renders it, and an unpinned run never assumes the newer component. An unpinned run
raises a `registry-upgrade-available` decision naming the indexed versions that would get `crt.RadioGroup`. A folded
page (mini page, typed or child page) uses the root run's registry unless its own bundle names one.

- **Shape.** The group gets `control`, `label`, `valuesSource: "custom"` and `items: []`; each Classic option becomes
  its own `crt.RadioGroupItem` insert (`parentName` = the group, `propertyName: "items"`), named after the Classic
  option element, with `caption: "#ResourceString(<option name>_caption)#"`. Named options are what lets a business
  rule ("Hide elements", "Make read-only") or a package address one option.
- **Values keep their Classic type.** Boolean options are `true` / `false`, Integer options numbers, Text options
  strings: the group writes the option value back unchanged, so the bound column gets a value of its own type. A
  business rule that compares the column with an option value compares typed values too.
- **Designer.** The Page Designer cannot edit a group with custom values: change its options in the page schema.
- **Binding.** A group bound to an entity column keeps the PDS attribute and column. A group bound to a page
  attribute (including a ContentBuilder `$Attr`) gets a page attribute with no PDS path.
- **Disabled options.** A Classic `enabled: false` option is emitted with `disabled: true`. An option whose `enabled`
  is bound to a Boolean entity column or to a Boolean page attribute the Classic page declares gets a live
  `disabled: "$<name> | crt.InvertBooleanValue"`; the column gets its PDS attribute and column, the page attribute is
  created with its Classic default. Any other bound `enabled` (a view-model method, a name the page does not define, a
  non-Boolean column or page attribute, a declared page attribute with no `dataValueType`, or a binding with a Classic
  `bindConfig` converter) is emitted without `disabled` and raises a `radio-option-rule` decision: port that name as a
  converter or a page attribute and bind the option's `disabled` to it, inverted. When layers disagree, the highest
  layer that states `enabled` wins: a static `enabled: false` over a lower layer's binding stays `disabled: true`.
- **Split groups.** Several Classic groups on one attribute become separate `crt.RadioGroup` elements, each with its
  own options. After its own options, each group also carries a `visible: false` `crt.RadioGroupItem` copy of every
  other group's option whose value it does not have (named `<group>_<option>`, the other option's value and caption
  resource; a value several groups share is copied once). On a creatio-ui build that handles hidden option values, a
  value chosen in another group is then a known, hidden option, so the group shows nothing selected, as in Classic.
  Limit: a creatio-ui build without hidden-value handling still shows the other group's value as an extra
  "no longer available" option. The copies add no Layout rows. A Classic option that is hidden (`visible: false`) is
  not built, so it is not copied either.
- **Required.** No required validator is added for a Boolean / Integer group: a new record already holds `false` /
  `0`, which preselects an option exactly as in Classic, and the required validator treats that value as filled
  anyway.
- **Not migrated, reported.** A group whose options are not in the schema (built in code), whose child items carry no
  literal option value (the legacy card format), or that is bound to a lookup (Guid) column is reported as a typed
  `RADIO_GROUP` warning and no element is emitted. Port it by hand (a lookup group: Values source Lookup).

## Standard features, widgets & actions

The single source of truth for the components agents most often mis-map. When you ran the engine, every
`standardFeatures` entry carries a `uiShape`, widgets arrive under `widgets`, and process launches under
`cardActions` / `needsDecision` (`process-launch`) — the generated design spec already renders each in the
right shape. Honor that shape; do not invent a generic Expanded-list.

> **Keep this in sync with the engine.** These rows encode the same standard-feature / widget knowledge as the
> shared mapping table `engine/mapping-table.mjs` in the skill folder (the FEATURE, WIDGET, PROFILE_CARD and CARD_ACTION rows —
> the four hand catalogs that would otherwise live in `mapper.mjs` are absorbed into it). The engine is what actually
> emits `standardFeatures` / `widgets` / `cardActions` at runtime; this table is the human-readable guidance and
> the hand-mapping fallback when Node is unavailable. When you add, rename, or reclassify a feature/widget,
> change **both in the same commit** — they must not drift.
>
> Two halves of that rule are now CHECKED rather than trusted (`toolkit/engines/classic-to-freedom/tests/run-infra.mjs` in the source repository):
> every `crt.*` type named anywhere in this file must exist in the vendored component registry index, and every
> feature/widget the table carries must be named in this section. What stays hand-curated is everything a
> registry cannot answer: the build recipes, the on-stand checks, and the **Do NOT** column.

| Classic thing | Engine signal | Freedom target | Do NOT |
| --- | --- | --- | --- |
| Approvals / Visa | `standardFeatures` `uiShape: "component"` (by the `VisaDetailV2` schema suffix, or inferred from a `<detailColumn>Visa` entity — e.g. `UsrContractVisa` keyed by `UsrContract` — when the detail schema is custom-named; an entity that merely ends in `Visa` stays a related list, and so does a `<detailColumn>Visa` detail whose read columns (`manifest.detailSchemas`) carry none of `VisaOwner` / `Objective` / `IsCanceled` — e.g. an employee's travel visas, `UsrEmployeeVisa` keyed by `UsrEmployee`. With no columns read, the match is an inference the plan asks you to confirm) | **TWO components — add BOTH, and `--verify` gates BOTH:** the approval **module/widget** (`crt.Approval`) as a **separate container ABOVE the profile island**, and the approval **list** (`crt.ApprovalList`, native — brings its own approve/reject actions, needs no child edit page). Gating only `crt.ApprovalList` would leave the other half unmachine-checked, so a build that added just the list read the same as one that added both — see the build recipe below. | rebuild as a plain list/DataGrid; **add only the list and stop** (the module above the island is missing — this now reads ❌ MISSING under `--verify`, not a proposal to raise). A Visa's records live in a `*Visa` entity (e.g. `ApplicantVisa`) with an FK to the master — that is *how Creatio stores Approvals*, NOT a reason to reclassify it as "a related list over ApplicantVisa". |
| Attachments / Feed | Attachments: `standardFeatures` `uiShape: "component"`. Feed: `widgets`, on every page that does not hide the Feed tab it inherits from the Classic base page | the native Attachments (`crt.FileList`) / Feed (`crt.Feed`) component. Read the chosen template: `PageWithTopAreaAndTabsFreedomTemplate` and `PageWithAreaFreedomTemplate` ship neither, so insert it there; merge onto it where the template ships it | rebuild as a generic list. **On a RECONCILE where the Freedom page already ships the component, KEEP it as-is and do NOT migrate the Classic counterpart** (`FileDetailV2` / `ESNTab`); close its row with `--decide <rowKey> --wont-do` (reason: `standard Freedom component kept — counterpart not migrated`). See `existing-freedom-reconcile.md`. |
| Activities / Emails | `standardFeatures` `uiShape: "list"` | a **filtered related list** — a DataGrid of the child records (Activity/Task, Email) filtered to the master. This IS their native form, not a downgrade. | turn them into a `crt.Timeline` or an email-client component. |
| Means of communication (`ContactCommunication` — "Средства связи контакта") | `standardFeatures` `uiShape: "component"` (inferred by the `ContactCommunication` entity) | the native **Communication-options component** (`crt.CommunicationOptions`, the compositeOnly component the "Communication options" composite assembles — NOT `crt.ContactCommunication`, which is the ENTITY name; `get-component-info` for its contract — it requires the `CrtCustomer360App` package AND the `CommonCommunicationsBehavior` feature). | rebuild it as a plain Expanded-list / DataGrid over `ContactCommunication` (loses the typed add-communication UI, type icons). If the component/package is unavailable on the stand, RAISE it as a decision (add the dependency / confirm) — do NOT silently fall back to a grid. |
| Timeline | `widgets` only when the page's own code edits the Timeline tab; a tab it only inherits is named in the plan and the result report as not migrated | `crt.Timeline` | invent a Timeline for Activities/Emails — those are lists (row above). **On a RECONCILE where the Freedom page already ships Timeline, KEEP it as-is and do NOT migrate the Classic `TimelineTab`** (close the row with `--decide <rowKey> --wont-do`, reason: `standard Freedom component kept — counterpart not migrated`). |
| Action Dashboard = **Case progress bar** + **Next steps** (two components) | `widgets` (`Case progress bar` / `Next steps`) | **The default Freedom form template ships NEITHER — you must ADD them** when the object has a configured DCM case: the **progress bar** on the page top, and **Next steps** as a **NEW tab in the tab container, next to the Feed tab**. Both **auto-populate from the object's case** — do not hand-author stages/steps. **Check on-stand whether the object has a DCM case:** DCM cases are `SysSchema` records with **`ManagerName = 'DcmSchemaManager'`** (the case-schema manager) — query `SysSchema` filtered by `ManagerName eq 'DcmSchemaManager'` and find the case for your entity (match via the case caption/metadata and the object's own `Stage`/case-stage column; a DCM-driven object carries one). Some cases have an active + previous version sharing one caption (e.g. `Recruiting_v11` active, `Recruiting_v1` previous) — take the active one. **A hit ⇒ add both components; no hit ⇒ nothing to add.** ⚠ Do NOT filter by `ManagerName = 'CaseSchemaManager'` — that name is wrong, returns 0 rows, and reads as a false "no case". | treat them as template-provided / "nothing to migrate", or hand-author stage/step lists per page. Conclude "no case" from a query that returned 0 without confirming the filter used `DcmSchemaManager` (not `CaseSchemaManager`). |
| Duplicates (side widget) | `widgets` (`Duplicates`) | the Freedom duplicates widget — surface it only when the classic page actually carried the `DuplicatesWidgetContainer` **with** its own layer evidence (an inherited-but-empty base container is chrome). No registry component is published under a duplicates name, so resolve the exact target on-stand (`get-component-info`, search "duplicate") before building. | assume the target is NOT `crt.Duplicates` — nothing in the component registry is named that; and do not migrate the widget from an inherited base container with no evidence the classic page used it. |
| Recommendations (side widget) | `chromeWidgets` (hidden by default) | inherited base-template container (`BasePageV2`), **empty by default**, filled at runtime by `RecommendationModuleUtilities` (the **Next-Best-Offer / product recommendations**, `RecommendedProduct`). The engine classifies it as base **chrome and HIDES it from the plan** (kept in `chromeWidgets`). Surface it manually ONLY if the live page actually renders recommendations (NBO rules configured for the entity) → then wire the Freedom product-selection / recommendations component. | treat it as page content just because it is in the schema — it's always present but usually empty. |
| **Embedded profile card** — a compact card of a LINKED record dropped into the page by `modules` config (a "requester" block on a request page; `AccountProfile` on `ContactPageV2`) | `profileCards[]` + a `profile-card` ⚠ item | the native Freedom **compact profile** in the **side profile**, keyed by the PROFILED entity: Contact → `crt.ContactCompactProfile`, Account → `crt.AccountCompactProfile`, user → `crt.UserCompactProfile` (the first two need the `CrtCustomer360App` package). Wire it with `referenceColumn: "$<masterColumnName>"` + `readonly: true`. No native component for that entity ⇒ rebuild the card as its own read-only-fields island. Full recipe below. | treat it as an "unknown embedded module" and drop the card (that is exactly the gap this rule closes); mistake the **actions/DCM dashboard** module for a profile card (it carries `masterColumnName` too, but nested under `dashboardConfig`); assume the native card shows everything the classic one did — it does **not** render Phone/Email/JobTitle-style columns, which must be added beside it. |
| **Card widget** — a record-scoped indicator/chart embedded by `modules` config, its data stored per record in **`SysWidgetDashboard`** (e.g. the KPI charts on a Campaign page). The module carries `widgetKey` (which widget) + `recordId` (its `SysWidgetDashboard` record). | `cardWidgets[]` + a `card-widget` ⚠ item (carries `widgetKey`, `recordId`, `region`) | **converted by the migrator, never hand-built.** Group the widgets by `recordId`; per group make ONE `ConvertCardWidgetsProcess` call (batch the group's `widgetKeys`) and place the returned `freedomElementConfig` in the widget's `region`. Full recipe below. | hand-build a chart/list as a substitute; make one process call per widget instead of one per `recordId`; confuse it with a **section dashboard** (`SysDashboard`, the analytics section) — that is a different store and out of scope here. |
| Ordinary related lists | `details[]` | a Freedom related list bound to the child data source | confuse them with the standard features above. |
| Connected to (object connections, `EntityConnectionsDetailV2` / `EmailEntityConnectionsDetailV2` / «Связи объекта») | `standardFeatures` (feature `Connections`) when the run's registry carries `crt.Connections`; otherwise `withheldFeatures` + a `feature-component-unavailable` item | ONE `crt.Connections` element, named after the Classic detail (`EntityConnections`), in the Classic detail's tab, its `caption` the Classic detail title. The platform builds a field per connection of the object at run time: the page stores NO child element and NO `crt.ComboBox` per connection. Tips the Classic page sets in `onGetPageTips` become `connections` entries `{ code, tooltip: "#ResourceString(<Element>_<Code>_tooltip)#" }`; the component shows listed connections first. It renders only with the `UseConnectionsComponent` feature ON (OFF by default) | **Built only on positive evidence** — `manifest.componentRegistry` (the stand's export) or a pinned `platformVersion` that carries `crt.Connections`; a union of versions is not evidence. Without it nothing is built in the detail's place — NOT a related list over `EntityConnection`, which holds the object's connection settings, not the record's connections — it keeps a `⚠ not built` Layout row in its Classic tab. Record the answer as ONE `manifest.deliverableStatus` entry on `<pageKey>#feature:Connections` (or its confirm item): `wont-do` + `D<N>` closes the row; `build` + `D<N>` builds it as if the registry carried it, gated by `--verify`. Never in `decisionsWithoutDeliverable`. **On a RECONCILE where the Freedom page already shows "Connected to" (a `crt.Connections` or a group of connection lookups), KEEP it and close the row with `--decide <rowKey> --wont-do`** (reason: `standard Freedom component kept — counterpart not migrated`). See `existing-freedom-reconcile.md`. |
| Run process (record page) | `needsDecision` `process-launch` / `cardActions` | a Freedom "Run process" card action — **only if a process is connected to the section**. Check `ProcessInModules` filtered by the section's `SysModule` (`SysModule/Id eq <id>`) — that is what fills the menu (Section Wizard → Business Processes); resolve each row's `SysSchemaUId` via `VwSysProcess` by `Id` for the name. None connected ⇒ **drop the button**; if some are, name each in the plan. | fabricate a process name, or migrate the button when nothing is connected. The base `ProcessButton` names none; only a literal `executeProcess`/`RunProcessRequest` name in a method is captured directly. `SysProcessEntity`/`VwSysProcessEntity` ("Object in process") are runtime process↔record instances — NOT the section config. |
| Print (record page) | `cardActions` (Print) | a Freedom print action — **only if printables/reports exist** for the section. Check `SysModuleReport` filtered by the section's `SysModule` (`SysModule/Id eq <id>`) + `ShowInSection eq true` (section Print menu) / `ShowInCard eq true` (record card); read each `Caption`/`Type`/`SysReportSchemaUId`\|`FileName`. None ⇒ **drop the button** — unless a step-5.1 behaviour card says a client layer binds the print button's menu to a collection its own code fills (`controlConfig.menu.items`): `SysModuleReport` does not describe that menu, so the card decides the button. | migrate the Print button when the section has no printables (it would be a dead button); drop a print menu a client layer builds itself because `SysModuleReport` returned nothing. |
| Standard page chrome — View options, Tag, Reload, Save/Close/Discard | `cardActions` / base buttons | native Freedom capabilities: **ViewOptions is not migrated**; **Tag is provided by the default template**; Save/Close/Discard/Reload are standard page chrome. The checklist folds only these into one `Card actions — native` row; a custom `getActions` action gets its own `Card action — <name>` row, closed by a built element whose name, caption or `clicked.request` spells the action name as whole words, ignoring case and separators (`CalculateSaasMetricsMenuItem`, caption "Calculate SaaS metrics" and `usr.CalculateSaaSMetricsRequest` all close `calculateSaaSMetrics`; `RecalculateSaaSMetricsMenuItem` does not). A word boundary is a separator, a lower→upper case step or the end of an acronym; a digit right after a letter is not one. When the card declares a longer hint that contains this one (`approve` / `approveAll` / `massApprove`), `ApproveAllMenuItem` closes only `approveAll` and `MassApproveMenuItem` only `massApprove`. Only a crt.Button, a crt.MenuItem or an element with a `clicked` request counts — a field, tab or label named after the action (`PostDate` for `post`) does not. A `remove` op is not evidence, and only ASCII letters and digits are compared, so a localized caption cannot close the row — name the menu item (or its `clicked.request`) after the action. | present them as bespoke actions to build. |
| Section actions / add-record mini page / list columns | manifest `section` → the spec's `### List page` block | Freedom list-page actions / a mini page / confirmed list columns | treat these as record-page concerns — they are a *separate* list-page surface the record-page migration does not cover. |

Keep an engine-matched standard feature AS its shape unless you confirm on-stand it genuinely does not use
that feature's infrastructure. Build the native component up front — never build a generic list first and
"switch" it later.

### Verify-side role/analog acceptance (the interim hand table)

A migration builds the **native Freedom component**, not a literal of the Classic name — so when a plan row
expects a Classic-derived component type, `--verify` (`migrate.mjs`, `resolveComponentVk`) must accept the
Freedom **analog** that a correct build actually produces, or a built page reads ❌ MISSING against its own
plan. The accepted pairs are a small **curated hand table** (`COMPONENT_ANALOGS` in
`engine/designspec.mjs` in the skill folder), sourced from the rows above; fetch the analog's documentation
(`get-component-info`) before building, and `--verify` matches either one.

| Planned (Classic-derived) type | Accepted Freedom analog | Source row |
| --- | --- | --- |
| `crt.ContactCommunication` (the `ContactCommunication` entity name with a `crt.` prefix — never a real component) | `crt.CommunicationOptions` (the native Communication-options component) | *Means of communication*, above |

> **Interim, and deliberately so.** This table is the **hand-maintained** role/analog source until the
> component registry lands; at that point `resolveComponentVk` / `componentTypesOf` repoint to the
> registry (same expected set, one call site) and this table is retired. Until then, keep it in sync with the
> rows above **in the same commit** — the engine constant and this table must not drift. Match STRICTLY against
> a curated pair; a Freedom analog is never inferred from a name family, so a wrong component cannot falsely
> satisfy a planned row.

### Build recipes for the components agents get wrong (verified on-stand)

**Approvals = TWO components, not one.** `get-component-info` for the approval feature returns **two** parts and
the page needs **both**: (1) the approval **module/widget** — add it as its **own separate container ABOVE the
profile island** (top of the left/side area), and (2) the approval **list** (`crt.ApprovalList`, which brings its
own approve/reject actions). Agents typically add only the list — that is incomplete; the module above the island
is what shows the current approval state/actions. Read `get-component-info` for the exact component types + their
required config before building, and add both.

**Resolve the conditional checks BEFORE building — do not defer.** DCM case, connected processes,
printables, section dashboards, and the on-save duplicate check are marked "⚠ ADD only if present" precisely because the schema
alone doesn't say. Run each query at plan time and act on the result; never build "faithful to the classic
body" while a `⚠` on-stand check is still pending — the classic body having no dashboard/button does NOT mean
the section has no case/process.

**On-save duplicate check → does this entity have one, and will it survive?** Two separate facts,
because they fail differently.

1. **Is there a rule?** `odata-read DuplicatesRule` (a `BaseLookup` in `CrtDeduplication`); select
   `Name`, `IsActive`, `UseAtSave`, `ProcedureName`. The rows that matter are the ones whose `Object` is your
   entity with **`IsActive` AND `UseAtSave` both true** — `UseAtSave` is the "Use this rule on save" checkbox.
   None ⇒ nothing to lose, record `present: false` and move on. List the matching rule names under **`names`**
   — the CANONICAL key for this signal, and an **array** even for a single rule (`"names": ["Contact
   duplicates. Contact name"]`; a bare string is tolerated but lists nothing). `items` is accepted only because
   the sibling signals use it; no other alias is read.
2. **Can the Freedom flow run on the target stand?** `get-sys-setting DeduplicationWebApiUrl` must be
   non-empty AND the features `ESDeduplication` + `BulkESDeduplication` must be enabled (read
   `AdminUnitFeatureState` via `execute-esq`, columns `Feature.Code` / `FeatureState` — **no state row means
   OFF**). Record the answer as `signals.deduplication.serviceConfigured` (a **boolean**). This one is
   **required whenever `present: true`** — the `--plan` gate treats a rule with no recorded service answer as
   unresolved and exits non-zero, because that is the half-answer that would otherwise ship an approvable plan
   whose own text says the key question is unanswered. With `present: false` it is not needed.

Why both: **Classic has two paths, Freedom has one.** The Classic hook is an `asyncValidate` override in
`CrtDeduplication.BaseEntityPage` that branches on
`if (this.getIsFeatureEnabled("ESDeduplication") && !this.isNewMode())`; with that feature off it falls back to
the rule's own SQL procedure (e.g. `tsp_FindContactDuplicateByName`), so Classic keeps working with no service
at all. The Freedom side is the platform's `crt.ValidateDuplicatesOnSaveHandler` (registered on
`crt.SaveDataRequest`, scoped to `BasePageTemplate` / `BaseMiniPageTemplate`, so entity-generic) plus the
`DuplicateNotificationPage` dialog — and it goes through the deduplication service. Measured 2026-08-21 on a
stand newer than 8.3.4: Classic posted `DeduplicationService/FindDuplicatesOnSave` and showed its duplicates
screen, while the Freedom form page issued only `InsertQuery` and saved the duplicate silently, with
`DeduplicationWebApiUrl` empty and the ES features off.

So a rule **with** the service configured ⇒ verify the dialog on the built page. A rule **without** it ⇒ the
check stops at migration, silently; that is a decision for the operator (configure the service, keep the
Classic page for this entity, install the `Deduplication Freedom UI enhancements` marketplace app, or accept
the loss). Never write this up as "Freedom cannot check duplicates" — it can, and the wording must stay true
the day the service is turned on. Note the rules themselves live on the ENTITY, not the page, so they survive
the page migration untouched — only the check is at risk.

**Scope of the answer: one entity.** The recorded answer describes the entity of the page it was resolved for,
so the engine carries it to every fold of the SAME entity — each per-type form of a typed entity and the
add-record mini page each get their own row. A **child edit page** is a different entity: it gets a
child-scoped row telling you to run step 1 for THAT entity, never the parent's verdict (the same convention as
the section-level Print / Run-process notes). Record the child's own answer as `signals.deduplication` **on that
child's bundle** and the instruction is replaced by the real verdict for its entity — an operator who runs the
query must have a way to close the row, and `present: false` there closes it with no row at all.

**DCM case → does the object have one?** `SysSchema` WHERE `ManagerName = 'DcmSchemaManager'` (the case-schema
manager). Match the case to the entity by its caption + the object's own stage column (`Stage`); active +
previous versions can share a caption (`Recruiting_v11` active, `Recruiting_v1`) — take the active one. A hit
⇒ the object IS case-driven, add BOTH components below, EVEN IF the classic page tracked stage only via a
`Stage` lookup + a history detail. ⚠ Do NOT filter by `ManagerName = 'CaseSchemaManager'` — wrong name,
0 rows, false "no case" (this is exactly the miss that dropped the stage bar on a real Applicant migration).

**Case-stage progress bar** — when the DCM check finds a case, the BEST route is to build the form page from
**`PageWithTabsAndProgressBarTemplate`** (it ships the progress bar already placed) instead of hand-adding the
widget — decide this at plan time (`planMeta.formTemplate`). After `create-page`, that new page is bound to the
template's demo object, so **re-bind it to your entity** (point the page's entity / data source at the target
object) before building the rest. FALLBACK (already on a no-bar template, or the page exists): hand-add
`crt.EntityStageProgressBar` (`entityName`, `recordId: $Id`, `value: $PDS_<stage>`, `saveOnChange: true`) in
**`MainContainer`** (the content container BELOW the header) at the **top of the content** (first child, above
the tabs) — NOT in `MainHeader`, and NOT as a bare child of `Main`. Wire no handler for it: the platform wires
the bar's load and stage handlers to every `crt.EntityStageProgressBar`, and a page that adds some of them itself
breaks its rendering. A bar stuck in a loading spinner is a binding to fix (`entityName`, `recordId`, `value`), read
against the component doc (`get-component-info crt.EntityStageProgressBar`).

**Next steps** — a **tab in the card toggle panel, beside the Feed and Attachments tabs**, built EXACTLY like
them (read a working page such as an Account page for the reference shape): the tab `caption` via
`#ResourceString(<Key>)#` **not** `$Resources.Strings.*` (the toggle-panel caption won't render otherwise); set
the tab `icon` to **`flag-icon`** (+ `iconPosition`) — do not guess an icon name (an invented `next-steps-icon`
renders empty); put the header — a `crt.Label` "Next steps" (headline-3) + a `crt.Button` "+" (menu: Create task
/ Create email) — in the tab's **`tools`** slot, and the `crt.NextSteps` widget in `items` (a GridContainer).
Header in `items` instead of `tools` = a tab you can't drop into and a hidden caption. Each step renders as
icon + title + button (the widget's own item shape — do not hand-author steps).

**Run process (record vs list) — read the BINDING, then place on the surface(s) it is connected to.**
`ProcessInModules` filtered by the section's `SysModule/Id` says which module(s) a process is bound to. A
process can be connected to the section's **list/registry** module, to the **record card/edit-page** module,
or to **BOTH** — do not assume list-only or form-only; place it on **each** surface it is bound to (checking
list-only, as the Applicant test did, is correct *only* when the binding is list-only). Never a standalone
button; always a **menu item in the template's existing `Actions` button**, one Actions button per page, label
= the process **display Caption** (from `VwSysProcess`), never the technical code. Launch via
`crt.RunBusinessProcessRequest`, passing the record Id into the record parameter from the process signature
(e.g. `Applicant1`):

- **List page** → the list's `Actions` button (`ActionButton` in ListPageV3), `processRunType: ForTheSelectedRecords`, `dataSourceName: PDS` (runs for the selected row(s)).
- **Form / record page** → the form page's OWN `Actions` button in the header action area (the header action-buttons container the template provides, e.g. `ActionButtonsContainer` in `PageWithTabsFreedomTemplate` — mirror the list-page Actions pattern, do NOT invent a new button and do NOT drop a bare button in the content). **Place it at the END of that container, next to the `CloseButton`** (last position — the standard spot for record actions), not first/mid-container. Run for the CURRENT record: pass `$Id` (`processRunType` = the current record, not `ForTheSelectedRecords`). If the template exposes no Actions menu on the form, that gap is a manual decision to raise, not a reason to place a loose button.

None connected on a surface ⇒ nothing on that surface. None connected anywhere ⇒ drop the button entirely.

### Section dashboards (7x analytics → the Freedom list page)

**Storage model — why the schemas look empty.** A classic `*Section` schema contains **no dashboard code**. The
analytics view is inherited from `BaseSectionV2` in `CrtUIPlatform7x`, and the dashboards themselves are *rows*:

| What | Where it lives | Key columns |
| --- | --- | --- |
| The dashboard | `SysDashboard` (a data row, not a schema) | `Caption` (its title — there is **no `Name`**), `Section` → `SysModule`, `Items`, `ViewConfig`, `Position` |
| Which section owns it | `SysDashboard.Section` → `SysModule` | a section's `SysModule` is found by `SectionSchemaUId` |
| Section schema ↔ module | `SysModule.SectionSchemaUId` → `SysSchema.UId` | a plain **Guid** column, not a lookup |
| Whether it ships in a package | `SysPackageSchemaData` (a data binding) | `Name`, `SysPackage`, `SysSchema`, `Data` (the bound rows, as JSON) |

Two consequences drive everything below: the dashboards can only be discovered **on the stand** (nothing in the
schema chain reveals them), and their *delivery* — packaged vs stand-only — is a property of the **bindings**,
not of the section's own package. A single section routinely owns one of each.

**Where a migrated dashboard lands — the two delivery routes.** The migrator writes the 8x dashboard as a
client unit schema, and *which store* it uses is decided by the `TargetPackageName` process parameter:

| `TargetPackageName` | The migrated schema lands in | Named |
| --- | --- | --- |
| passed | `SysSchema`, inside that package | prefixed with the `SchemaNamePrefix` system setting — e.g. `UsrTest01_0957AC8FB1_8x` |
| omitted | `SysUserLevelSchema`, in **no** package | unprefixed — e.g. `Test10_D4FA19580A_8x` |

**Which package, and who chooses.** The package passed is always **`manifest.targetPackage`** — the one this
migration builds everything else into, and the only one `placement` proved writable. Never the package the 7x
dashboard happens to ship from today: that is usually a product package, locked against design-time writes, and
nothing in the plan ever checked it. Which dashboards take the packaged route is a DECISION recorded per item
(`saveInPackage`, defaulting to "it shipped in a package before"), approved with the plan, and changed only
when the user asks — the discovered `sourcePackage` picks the default and decides nothing else.

**Absence from `SysSchema` is NOT absence.** A stand-only migrated dashboard is in a different table, so
checking `SysSchema` alone reports a *successful* migration as a no-op. Read the per-dashboard
`DashboardMigrationLog` first: a `Success` row with a schema you cannot find means you are looking in the
wrong store.

**Resolution order.** Two chains run at PLAN time and their answers are recorded in `manifest.signals.dashboards`,
which the engine gates the plan on: the section's dashboards, and the package that ships each one.

The executable form of both chains — which layer's `UId` the module actually points at, the shape of a
binding's `Data` JSON, and the per-check caveats (strict `Section` filter, record-level administration, no
`HasAnalytics`/`CreatedOn` heuristics, an errored query is not a "none") — lives with the recipe in the
skill's `signals` step.

**Why the binding scan must be package-agnostic.** A section's dashboards and its schema layers can sit in
entirely unrelated packages, so step 4 scans *every* `SysDashboard` binding **package-agnostically** rather than
probing the section's own packages. On one reference stand the ML models section's layers live in `ML`, whose
only `SysDashboard` binding carries an unrelated page-level dashboard, while that section's genuinely packaged
dashboard is bound from a different package altogether. Narrowing the scan does not fail loudly — it returns a
*wrong* answer, reporting a packaged dashboard as stand-only and stripping its delivery on migration.

**The target surface.** The migration writes into the section's Freedom **list** page. `ListPageV3Template`
already ships the whole structure — `MainTabPanel` → `DashboardsTabContainer` → `DashboardsContainer` → an
element named **`Dashboards`** of type `crt.Dashboards`. On any other list template you add that tab, container
and element to the same page yourself, and a hand-added element carries the designer's own name —
`Dashboards_<slug>` — rather than the template's `Dashboards`.

**Run contract.** `MigrateDashboardsProcess` (from `CrtDashboardsMigratorApp`) does the migration. Its five parameters carry the section's `SysModule.Id`, the built list page's
`SysSchema.Id`, a serialized ESQ filter selecting the dashboards to migrate, the `crt.Dashboards` element's
name, and the target package. Resolving each of them, and the order the runs go in, is the skill's
dashboards hand-off step.

**What this migration does NOT cover** — state this explicitly rather than letting it be assumed:

- **`SysWidgetDashboard` record-page card widgets.** Dashboard-like widgets embedded in a *record page* are not
  section analytics; they stay a `needsDecision` item for a human to place.
- **`SysDashboard` rows with an empty `Section`.** Page-level dashboards, out of scope even when their widgets
  reference the section being migrated.
- **Installing the migrator.** `CrtDashboardsMigratorApp` must already be on the stand; nothing here installs it.
- **Anything the migrator itself gets wrong.** The widgets are moved by the platform app, so a mis-migrated
  widget is a `CrtDashboardsMigratorApp` issue, not something to patch by hand-authoring the Freedom dashboard.

### Embedded profile cards (linked-record blocks) → the Freedom side profile

A Classic page can embed a **compact card of a linked record**: a request page shows a "requester" block with
the person's name and contacts, `ContactPageV2` shows the contact's account, `AccountPageV2` shows its primary
contact. It is a page-within-a-page — and it is **not custom code**: a small declarative profile schema plus
three config properties. The engine recognises it and emits `changeSet.profileCards`; this section is the
manual recipe (and the fallback for the cases the rule does not cover).

**Recognise it — the Classic side.** In the page's `modules` block, a module whose `config` carries
`parameters.viewModelConfig.masterColumnName`:

```js
modules: /**SCHEMA_MODULES*/{
    "RequesterProfile": {
        "config": {
            "schemaName": "RequesterProfilePage",       // the embedded profile schema
            "parameters": { "viewModelConfig": {
                "masterColumnName": "Requester",        // lookup ON THIS page whose value IS the profiled record
                "profileColumnName": "Contact"          // column on the PROFILED entity pointing back at the master
                // … display flags (IsPhoneVisible, …)
            } }
        }
    }
}
```

plus its host item in the `diff` — `{ name: "RequesterProfile", parentName: "LeftModulesContainer", values: { itemType: Terrasoft.ViewItemType.MODULE } }`.
That host item is what an un-taught converter reports as an unknown embedded module.

Read the two wiring properties correctly (verified against `BaseProfileSchema`, not inferred):

- `masterColumnName` — the lookup **on the master page**; its value **is the profiled record's Id**
  (`BaseProfileSchema.loadEntity` loads the profile entity from it). This is the one binding the card needs.
- `profileColumnName` — a column on the **profiled** entity pointing back at the master. It is used **only**
  when the classic blank slate CREATED a new linked record (to pre-fill the back-reference), never for display.
- The **profiled entity** is the profile schema's own `entitySchemaName` (`RequesterProfilePage` → `Contact`) —
  read it from the schema body, or from the master lookup's referenced schema. Do not guess it from the name.

**The Freedom side.** Native compact-profile components live in the side profile and take the master lookup as
`referenceColumn` (a GUID attribute, not a display value):

| Profiled entity | Freedom component | Package |
| --- | --- | --- |
| `Contact` | `crt.ContactCompactProfile` | `CrtCustomer360App` |
| `Account` | `crt.AccountCompactProfile` | `CrtCustomer360App` |
| `SysAdminUnit` / user | `crt.UserCompactProfile` | — |
| anything else | *no native card* → read-only-fields island (steps below) | — |

**Ordered manual steps.**

1. **Read the classic card.** From the `modules` config take `schemaName`, `masterColumnName`,
   `profileColumnName` and the display flags; fetch the profile schema
   (`get-client-unit-schema --schema-name <ProfileSchema>`) and list its `bindTo` columns — those are the values
   the card actually displayed. Do this first: everything below depends on it (and the engine's structure gate
   blocks the plan until that body is in `manifest.profileSchemas`, or the entry is recorded as `false` once you
   have verified there is no separate profile schema to read — the same verified-none vs never-checked
   distinction as `editPage: false` / `addRecordMiniPage: false`).
2. **Pick the target** from the table above, using the profile schema's `entitySchemaName`.
3. **Confirm the package** on the target environment (`list-packages`) and add it as a dependency of the page's
   package. Without `CrtCustomer360App` the Contact/Account cards do not render at all.
4. **Insert the component into the side profile** (`SideAreaProfileFieldFlexContainer` / the template's
   side-profile container), read-only, with `referenceColumn` pointing at a view-model attribute over the master
   lookup. This is the shape the OOTB `Opportunities_FormPage` uses for its account/contact cards — copied from
   it, not invented:

   ```jsonc
   // viewModelConfigDiff — the attribute that carries the profiled record's Id
   { "operation": "merge", "path": ["attributes"], "values": {
       "RequesterRef": { "modelConfig": { "path": "PDS.Requester" } }
   } }

   // viewConfigDiff
   {
     "operation": "insert",
     "name": "RequesterCompactProfile",
     "parentName": "SideAreaProfileFieldFlexContainer",
     "propertyName": "items",
     "index": 0,
     "values": {
       "type": "crt.ContactCompactProfile",
       "referenceColumn": "$RequesterRef",  // attribute over the MASTER lookup — the profiled record's Id
       "readonly": true,                    // embedded on a related-entity page: a view of another record
       "layoutConfig": {}
     }
   }
   ```

   `referenceColumn` must resolve to a **GUID**, never a `{ value, displayValue }` lookup object or a display
   value — a card wired to a display value renders empty.

5. **Add back the values the native card does not render.** It covers photo + name (+ country/city/time zone,
   birth date). Classic cards routinely also showed Phone, Email, JobTitle, Web, Industry — for each such
   column add a **read-only field over a lookup-path data-source attribute** beside the card. The shape
   (verified on-stand — this is exactly how the OOTB `Chats_FormPage` reads `Channel.Provider`):

   ```jsonc
   // modelConfigDiff
   { "operation": "merge", "path": ["dataSources", "PDS", "config", "attributes"], "values": {
       "RequesterMobilePhone": { "path": "Requester.MobilePhone", "type": "ForwardReference" }
   } }
   ```

   `type: "ForwardReference"` is required for a path that traverses a lookup — without it the attribute does
   not resolve. Dropping these values is the usual fidelity loss. (For a value that is NOT a column of the
   profiled entity at all, use the companion-field pattern below — a view-model attribute filled by the
   lookup's on-change handler.)
6. **Reproduce the create-from-blank-slate flow only if needed.** The classic card offered Add/Find when the
   lookup was empty; Find is the lookup's own select. Only if the page must also CREATE the linked record, wire
   that and pre-fill `profileColumnName` with the master record.
7. **Keep the record link.** The classic header was a hyperlink opening the profiled record — confirm the
   Freedom card (or an adjacent field) still gets the user there.

**No native component for the profiled entity** (a custom entity): rebuild the card as its **own
`crt.GridContainer` island** in `SideAreaProfileContainer` (single-column, styled like the island the template
already provides — see *Profile islands* below) holding one **read-only** field per displayed column, each over
a `{ path: "<masterColumn>.<column>", type: "ForwardReference" }` PDS attribute as in step 5, plus the record
link. Never drop the card, and never flatten its fields into the master record's own group.

**A POLYMORPHIC client profile maps to TWO cards.** When the profile schema declares **no**
`entitySchemaName` (it profiles an Account *or* a Contact depending on the record — `ClientProfileSchema`,
`BaseMultipleProfileSchema`, as `OpportunityPageV2` · `"ClientProfile"` · `masterColumnName: "Client"` does),
there is no single Freedom counterpart: build **both** native cards, each over its own lookup and shown
conditionally. The OOTB `Opportunities_FormPage` does exactly that — `crt.AccountCompactProfile` over
`PDS.Account` plus `crt.ContactCompactProfile` over `PDS.Contact`, both `readonly: true`. The engine reports
this card with an unresolved profiled entity, which is the signal to check for this case before falling back to
hand-built fields.

**Example pairs (OOTB, all three verified on-stand).**

| Classic | Freedom |
| --- | --- |
| `ContactPageV2` · `"AccountProfile"` → `AccountProfileSchema`, `masterColumnName: "Account"` (no `profileColumnName`); card showed Type, Owner, Web, Phone, AccountCategory, Industry | `crt.AccountCompactProfile` in the side profile, `readonly: true`, `referenceColumn` over `PDS.Account` + read-only `Account.Web` / `Account.Phone` / `Account.Industry` … fields beside it |
| `AccountPageV2` · `"ContactProfile"` → `ContactProfileSchema`, `masterColumnName: "PrimaryContact"`, `profileColumnName: "Account"`; card showed JobTitle, MobilePhone, Phone, Email | `crt.ContactCompactProfile`, `readonly: true`, `referenceColumn` over `PDS.PrimaryContact` + read-only `PrimaryContact.JobTitle` / `.MobilePhone` / `.Phone` / `.Email` fields beside it |
| `OpportunityPageV2` · `"ClientProfile"` → `ClientProfileSchema` (no `entitySchemaName` — polymorphic), `masterColumnName: "Client"` | **both** cards on `Opportunities_FormPage`: `crt.AccountCompactProfile` over `PDS.Account` and `crt.ContactCompactProfile` over `PDS.Contact`, each `readonly: true` — plus the denormalized companion fields (`AccountWeb`, `AccountIndustry`, `ContactJobTitle`, …) |

**Profile islands — build EVERY one the plan shows; do not collapse "for simplicity".** When the classic
left area groups fields into more than one island, the plan lists them — each as a `Side profile › <island>`
region and in the `[profile-island]` confirm item (e.g. `ContactContainer` + `InternalRequestContainer`).
Build **each island as its own `crt.GridContainer` under `SideAreaProfileContainer`** (single-column grid),
preserving the split. **Any island container you ADD must match the styling of the one the template already
provides** — copy its `color`/`backgroundColor`, `padding`, `borderRadius` (and other card settings) from the
template's profile island so the added container looks identical, not a bare/differently-styled box. Merging
several islands into one container is a **silent plan deviation** — if a single card is genuinely better,
propose it, don't apply it unannounced. (A single island stays flat, no wrapper — that is the one case with no
separate container.)

**Auto-filled companion fields — build them read-only, don't drop them (this is what leaves a lone-field
island).** A field in the plan whose column is NOT on the entity is usually **auto-filled from a selected
lookup**: e.g. the InternalRequest island has `Request` (a lookup) plus `Department` and `Job title` that are
loaded from the chosen Request by an `onInternalRequestChange` / `setInternalRequestInfo` handler — they are
NOT `Applicant` columns. Build each such companion as a **read-only field bound to a VIEW-MODEL attribute**
(not a data-source column), and wire the lookup's on-change handler to load its value from the selected record
(and clear on deselect). Do NOT drop a planned field just because it has no real entity column — dropping the
companions is exactly what collapses the island to a single lookup. If an island/group ends up with **one
field**, treat it as a red flag (ui-guidelines flags the lone-field anti-pattern) and recover its
auto-filled/companion fields before shipping.

### Card widgets (record-scoped SysWidgetDashboard indicators) → the migrator, never hand-built

A Classic page can embed **card widgets** — small record-scoped indicators/charts whose data is stored **per
record in `SysWidgetDashboard`** (e.g. three KPI charts on a Campaign page). This is **not** the analytics
**section dashboard** (`SysDashboard`, a whole dashboard section) and **not** the DCM action dashboard (rows
above) — it is a different store, and only these `SysWidgetDashboard` card widgets are in scope here. The engine
recognises each one and emits `changeSet.cardWidgets[]` plus a `card-widget` ⚠ item; this section is the build
recipe.

> The migrator process `ConvertCardWidgetsProcess` (crt-dashboards-migrator-app) and the clio
> `run-process` MCP tool are separate, sibling subtasks. The contract below is **verified against the released
> migrator** — re-confirm the field names on each migrator release. If either dependency is not yet
> available on the stand, the whole `card-widget` set stays `TODO`/`BLOCKED` — do NOT hand-build a substitute.

**Recognise it — the Classic side.** In the page's `modules` block, a `CardWidgetModule` whose
`config.parameters.viewModelConfig` carries **both** `widgetKey` and `recordId`:

```js
modules: /**SCHEMA_MODULES*/{
    "KpiChart": {
        "moduleName": "CardWidgetModule",
        "config": { "parameters": { "viewModelConfig": {
            "widgetKey": "KpiChart",                              // which widget in the dashboard record
            "recordId": "b1e2c3d4-0000-4000-8000-000000000001"   // its SysWidgetDashboard record
        } } }
    }
}
```

A module missing **either** coordinate cannot be converted, so the engine deliberately leaves it as the old
generic `component` ⚠ item (no silent drop) — do not treat that as a card widget.

**Recognition is by the two coordinates, not by the module name.** `CardWidgetModule` is the module that carries
`recordId` + `widgetKey` on `viewModelConfig` in a real classic body, but the engine keys off the **coordinates**,
not off `moduleName` — a module carrying both (without `masterColumnName`, not in the widget catalog) is a card
widget whatever it is named. If you are chasing why a differently-named module became a card widget, that is the
reason; grepping the engine for `CardWidgetModule` will not explain it. An **inherited** card widget (carried in
from a base/seed layer, `fromTemplate`) is base-template chrome and is **not** emitted — only a card widget the
page's own layer declares becomes a decision.

**Ordered steps (contract verified against the released migrator).**

1. **Take the engine's output.** Work `changeSet.cardWidgets[]` (each `{ key, widgetKey, recordId, region }`)
   / the `card-widget` ⚠ items. Do not re-derive the coordinates by hand.
2. **Group by `recordId`.** All widgets that share one `recordId` are one `SysWidgetDashboard` record, so they
   convert in **one** process call — batch their `widgetKeys` together. N distinct `recordId`s ⇒ N calls.
3. **Call the migrator once per group** via the clio `run-process` MCP tool: run `ConvertCardWidgetsProcess`
   with inputs `SysWidgetDashboardId` = the group's `recordId` and `WidgetKeys` = the group's keys as a
   **comma-separated string** (empty ⇒ the migrator converts every widget on the record), requesting the
   `["ConversionResult"]` output parameter. The caller must hold the **`CanMigrateDashboard`** operation right
   (a denied call comes back as a whole-call failure — see step 4).
4. **Read `ConversionResult`** — a camelCase JSON envelope (null fields omitted):

   ```
   { success, error, stack, widgets: [ { widgetKey, status, freedomElementConfig, issues[], stack } ] }
   freedomElementConfig = { viewConfigDiff, viewModelConfigDiff, modelConfigDiff, localizableStrings[], issues[] }
   ```

   - **Whole-call failure — `success:false`** (empty/unknown `recordId`, invalid `Items`, no widgets on the
     record, access denied, or an unhandled error): `widgets` is empty. **Mark every requested widget in this
     group `TODO`/`BLOCKED`** in `worklog.md` with the top-level `error`. Nothing is placed; do not retry by hand.
   - Otherwise iterate `widgets[]`. Each widget's `status` is one of **`Success` / `Failed` / `Skipped`** (there
     is no `Partial` for card widgets):
     - **`Success`** → **place `freedomElementConfig`**: merge its `viewConfigDiff` / `viewModelConfigDiff` /
       `modelConfigDiff` into the widget's `region` **and apply its `localizableStrings[]`** (localized captions).
       Placement follows `creatio-ui-guidelines`; you **build nothing by hand**. (A non-empty per-element
       `issues[]` on a `Success` is advisory — note it, still place.)
     - **`Failed`** (widget key absent from the record, missing widget type, converter error, or record-context
       could not be bound) or **`Skipped`** (widget type unsupported on the platform version, or unknown type) →
       leave the widget **`TODO`/`BLOCKED`** in `worklog.md` with its `issues[]` (and `stack` for diagnosis).
       **Never substitute a hand-built chart/list.**
     - A **requested `widgetKey` that is absent from `widgets[]`** is likewise **`TODO`/`BLOCKED`** — it was not
       converted.
5. **Record evidence.** Per widget, set `built.json`'s `cardWidget:<recordId>:<widgetKey>` to `true` (placed on a
   `Success`) or `false` (blocked — `Failed`/`Skipped`/whole-call failure/absent) so
   `node engine/migrate.mjs <manifest> --verify --built <built-file>` gates each one. The key is scoped by **both**
   `recordId` and `widgetKey` — the same `widgetKey` can legitimately recur under different `recordId`s, so keying
   by `widgetKey` alone would let one widget's evidence satisfy another's gate.

## Data And Binding Mapping

| Classic UI Pattern | Freedom UI Analog |
| --- | --- |
| Entity schema column field | Data-source-bound view model attribute and field control. |
| Virtual attribute | View model attribute, converter, handler-loaded value, or backend-calculated field. |
| Lookup list config/filter | Lookup attribute and business rule/filter handler. |
| Default value in `methods` | Entity business rule, page handler, or backend default depending on scope. |
| Localizable strings | Freedom UI resources only for custom captions/messages that are not auto-provided by data-source attributes. |

## Business Logic Mapping

| Classic UI Pattern | Preferred Freedom Target |
| --- | --- |
| `businessRules` visibility/editability/required | Page or entity business rule. |
| Simple dependent lookup | Entity business rule with `apply-filter` when supported. A Classic FILTRATION filters the lookup on ONE page, but Freedom page rules have no lookup filter, so the entity rule applies on ALL pages and lists of the object. Ask the user first (the plan's `object-wide-scope` ⚠ Confirm row). If they decline, do not build it: record the answer as its own `D<N>` (not migrated — add manually: Freedom page rules have no lookup filter) and close the `Entity business rules × N` row `wont-do` under it — `manifest.deliverableStatus` key `<pageKey>#entity-rules` at plan approval, `--decide D<N> --wont-do --row <task>:<n>` on that row during the build. The page's own `Business rules × N` row (`<pageKey>#business-rules`) is a separate deliverable and is still built. |
| `onEntityInitialized`, `init`, `onSaved`, `save` overrides | Freedom request handlers for equivalent lifecycle requests. |
| `onDetailChanged`, a detail's `subscriber` | The handlers of *A detail row changes* below; never a reaction to the list's reload. |
| Button click methods | Freedom button bound to a request handler. |
| Sandbox messages | Handler-mediated communication, shared service, or explicit event replacement design. |
| Process launch | Freedom handler calling the existing process/service. |
| Service call | Freedom handler using the approved service/client pattern. |
| Permission-driven UI | Backend permission check plus Freedom handler/rule state; do not rely only on hidden controls. |
| Complex validation | Freedom validator or backend validation, depending on whether it must block persistence globally. |

### A detail row changes

Classic calls `onDetailChanged` (and the detail's `subscriber`) after a row of a detail was saved, added or deleted. The
page typically recalculates a total there. The plan lists each such detail under *Pages that recalculate when a row of a
list changes*, and the page owes two rows for it.

**The handlers.** Read `get-guidance name=page-schema-list-row-changes` (clio) and build them as it says. If the installed
clio does not have it, build these:

| The user | The page handles |
|---|---|
| saves a row on its page or mini page, adds a row | `crt.HandleModelEventRequest`, with `modelName` = the list's data source |
| deletes rows with the list's toolbar | `crt.DeleteRecordsRequest`, with `dataSourceName` = the list's data source |
| edits rows in the list and saves them there | `crt.SaveRecordsRequest`, with `itemsAttributeName` = the list's attribute |
| edits rows in the list and saves the page | `crt.SaveRecordRequest`, when a row's `HasUnsavedData` was true before `next` |

- Call `next` first and recalculate after it. Read the total from the database, write it to the record, then show it with
  `$context.set("PDS_<Column>", value, { silent: true })`.
- Always check `modelName`: writing the total sends the event for the record itself.
- The event of an added row also comes for the rows of other records. Check that the row belongs to this one.
- Do NOT react to `crt.LoadDataRequest`: the read of a changed row never reaches the page's handlers. Do NOT compare the
  list with a remembered one: it misses the rows edited in the list.
- `validate-page` warns `undocumented-platform-api` for two of these requests. That warning is accepted here: name it in
  the task's notes.

**The live check.** Open the record and make ONE change as the first action. Compare the value on the page and in the
database with the rows, and write both to `recorded.json` under the key the row names:

```json
{ "attribute": "PDS_UsrAmount",
  "change": { "before": 100, "page": 110, "database": 110 },
  "add": { "before": 110, "page": 120, "database": 120 },
  "delete": { "before": 120, "page": 110, "database": 110 },
  "editInList": { "before": 110, "page": 125, "database": 125 } }
```

Open the record again for each action. Delete with the list's toolbar. `editInList` is owed only by a list edited in place.
An action the list does not offer is `{ "notApplicable": "<why>" }`.

## Planning Rules

- Prefer declarative Freedom configuration over custom JavaScript when behavior is equivalent.
- Preserve business behavior before preserving pixel-level Classic layout.
- Mark every Classic method that affects user-visible behavior as mapped, intentionally dropped, or blocked.
- Treat security, permission, and data-integrity logic as migration-critical.
- Treat unsupported Classic UX patterns as product decisions, not implementation details.

## Classic layout & business rules: read ALL package schemas, not just the top one

> **Preferred: run the bundled deterministic engine (`node engine/migrate.mjs <manifest>`) instead of merging schemas by hand.** It implements exactly the procedure below — enumerate the chain and merge `diff` / `details` / `businessRules` across schemas with provenance and symbolic-enum-safe rule decoding — deterministically and instantly, and emits the Freedom ChangeSet + `needsDecision[]`. The manual procedure here is the reference for what the engine does and the fallback when Node is unavailable.

`get-client-unit-schema` (and any single-schema read) returns only the OWN body of the
top-most replacing schema for that name. For a base-product Classic page that top schema is
frequently a thin override whose `diff`, `details`, and `businessRules` blocks are EMPTY
(`/**SCHEMA_DIFF*/[]`, `/**SCHEMA_BUSINESS_RULES*/{}`). The real layout, details, and
business rules live in ANCESTOR package schemas.

Hard rule: an empty `diff` / `businessRules` / `details` in one schema is NOT evidence that
the page has none. NEVER state "the Classic page has no business rules / no layout / no
details" based on a single schema's body. Doing so is a discovery defect, not a finding.

Correct discovery procedure for every Classic page/section/detail:
1. Enumerate ALL replacing schemas for the name across packages (e.g. `list-pages` /
   `list-entity-client-schemas` by schema-name) and record the full package chain,
   base → top.
2. Read each schema's own body. If the read tool only resolves the top schema, obtain the
   lower schemas by:
   - pulling package source with `download-configuration-by-environment` and grepping
     `businessRules` / `SCHEMA_DIFF` across every `*PageV2` / `*SectionV2` body, or
   - reading the schema directly in the Client Unit Schema designer.
3. Merge `diff`, `details`, and `businessRules` across schemas to reconstruct the effective
   Classic page. Attribute each item to the schema it came from.
4. In the plan's discovery-evidence table, add a "schema coverage" row: list which schemas
   were actually read and which were not. Mark any business rule / field / detail as
   CONFIRMED only when its source schema body was read; otherwise mark it INFERRED and list
   it as a missing-source risk.

## Distinguish declarative business rules from imperative logic — they map differently

When reading a Classic page body, classify behavior by WHERE it is defined, because the
Freedom target differs:

- Declarative `businessRules` block → migrate with `create-page-business-rules` /
  `create-entity-business-rules`.
  - `ruleType: 0` = BINDPARAMETER, with `property`: 0=Visible, 1=Enabled, 2=Required,
    3=Readonly; `conditions[]` hold `leftExpression` (attribute + attributePath) /
    `comparisonType` / `rightExpression` (constant or attribute). Example:
    `Parent` required when `Type.IsSlave == true`.
  - `ruleType: 1` = FILTRATION, filters a lookup by `baseAttributePatch` + `comparisonType`
    + `value`. Example: filter `Owner` by `Account`.
- Imperative logic in `attributes` (`lookupListConfig.filters`, `dependencies`) and
  `methods` (ESQ queries, `on*Changed`, `onEntityInitialized`, save overrides) → migrate as
  Freedom handlers (`crt.HandlerChainService`), converters, or virtual attributes, NOT as
  business rules.
  - `lookupListConfig.filters` is the IMPERATIVE twin of a FILTRATION rule: the same
    user-visible behaviour ("this lookup is filtered"), but it needs a filter handler, not
    `create-entity-business-rules`. Reporting the page as "no lookup filters" because the
    `businessRules` block has none is the error this distinction exists to prevent.
  - `dependencies: [{ columns, methodName }]` names the TRIGGER of a method directly — use it
    instead of reading intent out of the method's name.
  - An attribute with NO entity column behind it is page UI state (an editability/mode flag, a
    collection backing a menu). No field insert carries it, so it must be created as a Freedom
    view-model attribute with its default, and whatever read it re-wired.
- `messages` (the sandbox contract, with `mode`/`direction`) and `mixins` are members too:
  a message's counterpart lives in ANOTHER schema, and a mixin's members are defined outside the
  page body entirely. Neither is visible in the page's own `diff`/`methods`, and neither may be
  reported as absent — resolve the counterpart, then choose the Freedom shape (handler-mediated
  request / shared service / ported behaviour).
- A method written as `name: SomeModule.Method` has no body in this schema at all. The behaviour
  to port lives in that `define()` dependency; read it there.

The engine enforces all of the above through its `coverage` gate (the member ledger): every
`diff` op, method, attribute, message, mixin, `define()` dependency and details entry is either
mapped, on a `⚠` worklist, recorded as base-template context, or the plan is blocked.

Report the two categories separately in the Business Logic Analysis section so declarative
rules are not silently converted into custom handlers (or vice versa).
