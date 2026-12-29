# Scaffolding — the app, the section and the page shells

Handed, with `./references/build-task-execution.md`, to the run's `Scaffolding` task. The placement
facts and the `sectionHost.mode` the user chose are in the approved plan; this file is how the build
carries that choice out, and how a form page moves to the template the plan names for it. The state,
scope and existence-check rules in `build-task-execution.md` bind every call below: `find-app` /
`list-app-sections` / `list-pages` before any `create-app`, `create-app-section` or `create-page`,
so a second run over the same folder duplicates nothing.

## `new-app` is one call

**`new-app` is ONE call, and `create-app-section` is not part of it.** `create-app` takes
`optional-template-data-json`, and that is what binds the app's own section to an object that
already exists:

```json
{ "name": "<App name>", "code": "<AppCode>", "template-code": "AppFreedomUI",
  "with-mobile-pages": false,
  "optional-template-data-json": "{\"useExistingEntitySchema\": true, \"entitySchemaName\": \"<Entity>\"}" }
```

Both fields together, or neither: `entitySchemaName` alone is unsupported, and the entity must
already exist on the stand before the call. With them, Creatio suppresses the new canonical entity
it would otherwise mint and puts the app's section on yours.

Without them, `create-app` builds its starter section on a NEW entity named after the app — a list
page, a form page and a detail that migrate nothing — and a following `create-app-section` adds a
SECOND section beside it. A measured run shipped six pages where three were wanted, two of them
named identically in the app's page list, and paid an extra ~90-second call for the privilege:
`create-app` is `AppInstallerService.svc/CreateApp`, the platform's own app generator, while
`create-app-section` is a raw `DataService/json/SyncReply/InsertQuery` into the section tables.
`create-app-section` is for a SECOND section in an app that already exists — that is what
`existing-app` uses it for.

**Never repair an app's package composition on your own.** Linking a package to an app, flipping
its primary flag or switching its current package changes which package owns the app's identity and
where the Section Wizard writes every future schema. Surface it as a decision with the
`sectionHost.mode` values — `existing-app` (below), `new-app` (the one `create-app` call above),
`pages-only-no-menu` (no menu registration; the pages are reached by URL and page bindings) and, when
a Freedom section for the object is already in the menu, `existing-section` — and the user picks.
When the target package is not the package Creatio will use, one more option goes to the user: they
make the target package the app's current package in the Application Hub themselves, and the run
re-records `manifest.placement` and re-plans.

## `existing-app` registers into the app's current package

Creatio puts a section created through `create-app-section` into the app's current package: its
editable `Current` package, else its editable primary package, else another editable package of the
app, else a new package. Editable means `SysPackage.Maintainer` equals the `Maintainer` system
setting and `InstallType` is 0; a `Current` link on a package that is not editable is ignored. So
`existing-app` is offered only when the target package IS that package — the app's editable current
package, or, when the app has no usable current package, its editable primary package — and then
`new-app` and `pages-only-no-menu` are not put to the user (a parallel section the user chose in
step 3.2 is still `new-app`). `new-app` and `pages-only-no-menu` are
offered only when it is not: the app has neither, its current package is another package, or the
target differs from it.

Call `create-app-section` with `package-name` = the target package. clio predicts read-only which
package Creatio will use and refuses before any change when it is not `package-name`, naming the
package Creatio would use or saying a new package would be created; the result's package fields
report the package the section was created in. A refusal is a blocker: stop and report it to the
user with the package clio named. Do not register the section by hand (`SysModule` rows), do not
call `create-app-section` without `package-name`, and do not switch the app's current package. An
installed clio whose `create-app-section` has no `package-name` argument (check `get-tool-contract`)
is the same blocker.

Why a hand registration is never a fallback: the section template ships the whole registration, and a
hand-made one has to rebuild it binding by binding in the target package — `SysModule`, the
section's own `SysModuleEntity` (reusing the Classic one keeps "New" opening the Classic page),
`SysModuleInWorkplace`, and `EntityEditPagesUITypes` when the Freedom page must be the object's
default page. Even then the section icon (`SysModule.Image32`) is not carried: clio's DB-first data
binding cannot transfer it. A section someone registered by hand that lacks any of these is
incomplete, not a model to follow.

## `existing-section` scaffolds no app and no section

The section is already in the menu, so this task makes no `create-app`, `create-app-section` or
`create-page` call. Its work is the target package: confirm it exists and depends on the package of
each base page (`create-package` made it in planning). Every page write in the
build is an extension of `sectionHost.listPage` / `sectionHost.formPage`, saved with `update-page`
passing `target-package-uid` of the target package so the replacing schema lands there and not in
the base page's package. Do not save these pages with `sync-pages`: it has no package target. Re-templating below does not apply: the existing page keeps its template.

## `section-host` registers the section as its own task

A Freedom record page for the object already exists, and the user wants a Freedom section over it.
The build makes the new list page (`sectionHost.listPage`) in the target package; the record page
`sectionHost.formPage` is the section card for add and edit and is not rebuilt unless the plan says
`sectionHost.rebuildCard: true`. The section registration is a task of its own, on the `section` page
key, queued after every page task, because it needs both pages:

1. Read the object's section records (`SysModule` with the object's Code) before the plan, each with the
   package of the data binding that carries it and the pages it opens by name, into
   `sectionHost.sectionRecords`. A record no binding on this stand carries has `package: null`, its `createdOn`
   (the SysModule CreatedOn, `null` when it cannot be read) and, when that falls in a package install,
   `createdDuring`: its owner is unknown, because a package installed on another site may bind it. Never call it
   abandoned, "left over from an earlier run" or owned by "none". A page whose schema is not on the stand is
   named with ` (no schema on this stand)`, never by its bare UId.
   Read the object's `SysModuleEntity` row the same way into `sectionHost.entityRow` as `{ id, package }`
   (`package: null` when no binding carries it; `entityRow: null` when the object has none).
   Every listed record is a plan question (`section-record:<id>`) that names its owner and pages. Show the
   question to the user exactly as `plan.md` renders it, with its recommendation (a new record) and its
   two-packages warning: never reword it, recommend the re-point or drop the warning.
2. By default create a NEW section record: Freedom section module, list page = the new list page, card =
   `sectionHost.formPage`, and carry it in a data binding of the target package, with the entity row unless
   another package's binding already carries that row; then the target package depends on that package and
   the row is not bound again. Use the DB-first binding commands: `create-data-binding-db` on the target package
   for `SysModule` (and `SysModuleEntity` when it is bound), `upsert-data-binding-row-db` for each row, and
   `read-data-binding-db` to read back which columns ship. The `section:record` and `section:card` checks read
   that `SysModule` row (`SectionSchemaUId`, `CardSchemaUId`, `Code`); `section:binding` reads every row the
   target package binds, each with the other packages whose bindings carry it too (`alsoBoundBy`), and fails on
   a row two packages carry. When the card writes data as it opens, its `data-on-open:main` answer decides the
   `section:card` check: `"choice": "add"` opens it for add and edit, `"edit"` opens an existing record only, and
   `"none"`, an answer without a choice or no answer leaves the row to a person, naming the question and its
   answer. When the stand holds no record to open, the read records `"no-record"` and the row becomes a person's
   check that names what blocked it; the checks never create a record the answer does not allow. The `section`
   key is no page, so the read plan asks no `get-page` for it. An image column (`Image32`, `Logo`) is refused by a
   DB-first binding: say so in the result instead of leaving the icon to travel unannounced.
3. Re-point an existing record only when the user answered its question that way: its `planQuestions`
   entry carries the user's D<N> and `"choice": "reuse"`, and that entry names the record in its `Asked:` or
   `Quote:` and has no `Via:` (an answer relayed by another session or taken from an answer book never
   re-points a record). `sectionHost.reuseSectionRecord` may restate it, and a value the answer does not choose
   stops the plan. Never bind another package's record or entity row into a new binding: two packages would
   then own one row, and the one installed last decides it.
4. Workplace placement is a separate decision of the user's; the registration task adds none unless the
   plan says so.

## Re-templating the scaffolded form page

**Re-templating the scaffolded form page: the sequence, so nobody improvises it.** Neither
`create-app` nor `create-app-section` accepts a template argument — the form page always arrives on
`PageWithTabsFreedomTemplate`. When the plan names a different form template for the page, the
build does this, in this order, inside the ONE task that owns the page:

1. `get-page` the scaffolded form page and keep its body somewhere outside the repo — everything
   after this is destructive.
2. `delete-schema` that page.
3. `create-page` with the SAME schema name, the target `--template`, the target `--package-name` and
   `--entity-schema-name`. It gets a NEW `schemaUId`; nothing that referenced the old one follows
   it.
4. `create-related-page-addon` for the entity, in the target package, pointing the default page at
   the new `schemaUId`. Then `get-related-page-addon` and confirm `pageSchemaUId` + `isDefault` read
   back as you set them — the list page opens whatever this record says, and a build that skips it
   leaves a section whose rows open nothing. **For a parallel section (`planMeta.parallelSection`) do
   not do this step on your own.** The RelatedPage add-on is per object, not per section, and its
   `pages` list replaces the object's whole configuration: pointing the default at the new page also
   moves the EXISTING section's rows, and the add-record path, to it. Keep the existing default entry
   unless the user's answer to "which page opens the records outside the new section" says
   otherwise; when the new section's rows must open the new page and the binding cannot do that
   without changing the existing section, stop and ask the user.
5. **Give the new page a primary data source before anything binds to it.** A page `create-page`
   made from a template carries the template's `#PrimaryDataSourceName()#` macro UNEXPANDED, so it
   has no data source of its own: declare a `crt.EntityDataSource` (scope `page`) over the entity in
   `modelConfig`, set `primaryDataSourceName` to it, and point every attribute path at it
   (`PDS.<Column>`, including `Id`). Skipping this is not a validation error — `update-page` accepts
   the body, and the card then **hangs the browser** with `$Id` undefined. Measured on a live run.
6. Only now author the layout into the new page.

**A process page** (the plan has a `### Process page` section) is built as `process-preconfigured-page` says for a
page with no object: no `--entity-schema-name`, no primary data source, fields bound to the process parameters, so
there is no RelatedPage add-on to bind (step 4) and step 5 is skipped. The Pages row *Bound to the process
parameters* fails `--verify` when the built page has a primary data source (`./process-page.md`). A list the page
edits in place follows the plan's *Inline-editable lists* table; one with neither a row Save panel nor a visible save
fails `--verify`. When the section says the page shows a record, the page keeps its object and primary data source and is
scaffolded like a record page, with the page parameters beside them.

A re-template that stops after step 3 is the failure this sequence exists to prevent.
