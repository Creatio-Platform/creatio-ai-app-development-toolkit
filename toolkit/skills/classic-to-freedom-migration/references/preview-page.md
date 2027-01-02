# Preview page — the Classic mini page view mode (hover card) → a Freedom UI `PreviewPage`

A Classic mini page serves up to three modes from ONE schema: **add** (the quick-add form — see
`./references/manifest-conditional-inputs.md` → *addRecordMiniPage*), **edit**, and **view**: the card Classic
shows when the user hovers over a link to a record. This reference covers the view mode. The engine reads it in
`engine/preview-page.mjs`; the plan shows it under `### Preview page (hover card)`.

The Freedom UI target is a **separate page**, not a mode of the add mini page:

| Part | Value |
| --- | --- |
| Schema | `<Entity>_PreviewPage` |
| Parent template | `BasePreviewPageTemplate` (UId `68600e93-bb6c-4ea9-a0ec-d4f7b30d4c30`) |
| Schema group | `PreviewPage` — taken from the parent; do not set it on the page |
| Binding | the object's RelatedPage addon, root key `PreviewPageSchemaUId` = the preview page's UId |
| Designer route | `#/PreviewPageDesigner/<uid>` |

**Bind it with `create-related-page-addon`** (clio 8.1.0.182 or later, through `clio-run`): pass the page as
`preview-page-schema-name`. The call replaces the object's whole page set, so call `get-related-page-addon` first and
send every entry and the type column back in the same write, under the argument names of the tool contract
(`page-schema-uid`, `is-default`, …): clio 8.1.0.182 silently drops the camelCase names of the response.
Every other RelatedPage write of the run (the add mini page's `+ New` binding, a typed page's route, a reused child
list) leaves the preview arguments out, which keeps the binding. The other rules of these tools are in `get-guidance name=related-page-binding`.

Confirm the binding row from a new `get-related-page-addon` read: `previewPageSchemaUId` is the preview page's UId and
the object's pages are the ones read before the write.

Before building, check that the stand has `BasePreviewPageTemplate` and that `get-tool-contract` lists
`preview-page-schema-name` for `create-related-page-addon`. A stand without the template is a blocker to report: do not
build the page on another template. With an older clio, ask the user to update it, and report the binding row as blocked
until then; do not write the addon some other way.

Creatio shows the card only with the feature `RecordPreviewOnHover` on, and it is off by default. Say so in the build
report. Turn it on only with the user's yes: it affects every object that has a preview page.

## Discovery

- **`manifest.previewPage`** = `{ "schema": "<ClassicMiniPage>", "modes"?: ["view", "edit", "add"] }` | `false`.
  `schema` is the Classic mini page whose view mode is migrated; put its bundle
  (`get-classic-page-sources --schema-name <ClassicMiniPage>`) into `manifest.miniPageSchemas["<ClassicMiniPage>"]`,
  the same map the add mini page uses. `modes` is the `miniPageModes` the object's registration declares
  (`list-entity-client-schemas`); it outranks the schema's own `MiniPageModes` attribute. Record `false` once you
  have verified the object has no hover card. The engine still reads the folded add mini page against it: when
  that bundle shows a card, `false` is contradicted and the structure is incomplete. When the schema shows a card but
  the object's registration does not list `view`, record `{ "schema", "modes" }` with the registration's modes instead.
- Left out, the engine still reads the folded add mini page: when that schema shows a card, the plan raises the
  hover-card question for it.
- A declared `schema` other than the folded add mini page wins; when the add mini page shows a card too, the plan
  names it in a ⚠ line and migrates only the declared one.
- A declared `schema` whose bundle is missing makes the structure incomplete (`preview mini page '<Schema>': NOT
  assembled`). So does a bundle with a body that cannot be loaded, does not parse or builds its `diff` in a call
  (`bundle NOT read`): the engine never takes it for a mini page with no card.

## The gate

A view-mode mini page named only in `previewPage` (not the folded add mini page) is read for its items, not folded:
its methods reach neither the coverage ledger nor the behaviour-analysis stubs. Read the page-code conditions of
its card rows from the bundle yourself.

When the Classic mini page shows a card, the engine raises the plan question `preview-page:<ClassicMiniPage>`
(kind `preview-page`). Ask the user; record the answer in `decisions.md` and answer it in `manifest.planQuestions`
with `{ "id": "preview-page:<ClassicMiniPage>", "answer": "D<N>", "choice": "build" | "skip" }`. The choice is
required. Unanswered, the plan is not approvable.

- `build` — the checklist carries three on-stand rows: `page:preview-template` (evidence
  `previewTemplatePresent`), `page:preview` (`previewPageBuilt`: the page exists in the target package and its
  parent is `BasePreviewPageTemplate`) and `page:preview-binding` (`previewPageWired`: the addon carries
  `PreviewPageSchemaUId` = the page's UId, `Pages` unchanged).
- `page:preview-open` (no evidence key, `☐ confirm`) lists the card elements without a Freedom UI target and the
  elements page code shows or fills, so the build report accounts for each one; a page with only its fields built does
  not close it.
- `skip` — nothing is built; the plan records that the Freedom app has no hover preview.

A schema "shows a card" when its modes include `view` and an item is left for the view mode. When the modes come
from neither the registration nor the schema (the Classic default `[VIEW]`), only an item bound to the view mode
itself counts, because the registration usually narrows a quick-add mini page to `add`.

## Which items belong to the card

`MiniPageViewGenerator` builds a view control next to every edit control and switches them by `visible`
bindings. A container hides everything below it, so an item answers to every `visible` binding up its parent chain:
one that never shows in view mode keeps it off the card, and each page-code condition applies to it.

| Binding | Shown |
| --- | --- |
| `isViewMode`, `getVisibility` | in the card only |
| `isNotViewMode`, `isEditMode`, `isAddMode`, `getAdditionalColumnVisibility` | in add / edit only — never in the card |
| none | in every mode the schema serves |
| literal `visible: false` | never |
| any other method (`isOwnerExist`, …) | when the page's own code says so — page code |

Fields opt in with `isMiniPageModelItem: true`; an item with no `bindTo` binds the column of its own name. A control a
container declares inline in its own `items` is read by the same rules as an item of the `diff`. The base template's own
items belong to `BasePreviewPageTemplate` and are not mapped.

## Mapping

| Classic (view mode) | Freedom UI target | Status |
| --- | --- | --- |
| Field (`isMiniPageModelItem`, view-visible) — rendered as `Terrasoft.Label` or, for the primary column and lookups with a page, `Terrasoft.Hyperlink` | `crt.FieldView` bound to the column (shape below) in the page's main container | provisional |
| Field bound to a virtual attribute (`type: VIRTUAL_COLUMN`, such as `JobViewValue`) | `crt.FieldView`; no column of the object holds the value, so port the method that sets it | page code |
| Any element of this table shown by a page-code method, or by an attribute through a converter (`isNotEmptyColumnVisibleInViewMode`: show X, or Y when X is empty) | its own target; carry the condition through the behaviour analysis | page code (an open element stays open and names the condition) |
| Web link (`HYPERLINK` item with `onExternalLinkClick`) | `crt.FieldView` bound to the column; the field view contract does not say whether a web value opens as a link | provisional |
| Empty fields: the generator hides every card cell whose columns are all empty (`Ext.isEmpty`), in view mode only, live | `crt.FieldView` itself: an empty value hides, and a container whose field views are all empty hides | provisional |
| Header: record name (`NameInHeader` / primary display column, a link to the record) | — | open |
| Header: avatar (`MiniPageViewGenerator.generateRoundImageControl`) | — | open |
| Open the full record page (button with `openCurrentEntityPage`) | `OpenRecordButton` of `BasePreviewPageTemplate`, already icon-only (`open-button-icon`); add no button of your own | provisional |
| The record's Call / Email menu button (`extendedMenu` with a `Current<Entity>` `PropertyName`) | icon-only `crt.CommunicationMenuButton` in `ActionButtonsContainer`, `recordId: "$Id"` (`kind: "email"` for Email) | provisional |
| The record's Linked records button (`extendedMenu` `LinkedEntities`) | icon-only `crt.Button` in `ActionButtonsContainer`, `clickMode: "menu"`; its menu items have no target | open |
| A lookup's Call / Email button (`extendedMenu` with the lookup column as `PropertyName`) | icon-only button with `recordId: "$<Lookup>"`; where it sits next to the field has no target | open |
| Extended menu Call / Email / LinkedEntities (`init…MenuButtonCollections`) for a column no declared menu button serves; the others belong to their buttons above | — | open |
| Activity status actions Complete / Cancel (`onChangeStatusButtonClick`, tag `Done` / `Cancel`) | icon-only `crt.Button` in `ActionButtonsContainer`; its action has no target | open |
| Any other header button | icon-only `crt.Button` in `ActionButtonsContainer`; its action has no target | open |
| Local time (`TimezoneGenerator.generateTimeZone`, `TimezoneMixin`) | — | open |
| Label, related list, module, a link with another click handler, any other control | — | open |
| Controls declared inline in a container's own `items` | each one is mapped by its own row above; a list that cannot be read statically is named by its container | open |

**Card fields are field views, not inputs.** Map each card field to one `crt.FieldView` element:

```json
{
  "type": "crt.FieldView",
  "label": "$Resources.Strings.<Attr>",
  "labelPosition": "above",
  "control": "$<Attr>",
  "dataValueType": 1,
  "referenceSchemaName": "<LookupObject>"
}
```

- `labelPosition` is `"above"`, or `"hidden"` where the Classic item sets `labelConfig: { visible: false }`.
- `dataValueType` is the `DataValueType` number of the bound column.
- `referenceSchemaName` is written for lookups only; it makes the value open its record.
- Add nothing else per field: no `visible` binding, no "is not empty" converter, no view styling. The field view
  hides an empty value itself.
- The grid that holds the field views uses rows `"max-content"`, so a hidden field leaves no gap;
  `BasePreviewPageTemplate`'s `MainContainer` sets it.

`crt.FieldView` is provisional: it is not in the vendored component index and exists only on a stand that carries
the creatio-ui field view change. Before building, confirm the stand has it (`get-component-info`); a stand without
it is a blocker to report, not a reason to fall back to inputs.

**Header buttons are icon-only.** Classic draws every mini page header button as an image with no caption
(`imageConfig`). Map each one to a button that shows only its icon and keeps its caption as the tooltip:

```json
{
  "type": "crt.Button",
  "caption": "#ResourceString(<Name>_caption)#",
  "icon": "email-button-icon",
  "iconPosition": "only-icon",
  "size": "medium"
}
```

- Set `iconPosition: "only-icon"` and `icon` on **every** button: no container setting makes its buttons icon-only.
- Keep `caption`: `crt.Button` shows it as the tooltip. `crt.CommunicationMenuButton` passes `iconPosition` to its
  inner button, with the same tooltip.
- Take the icon from the Classic image:

  | Classic image | Freedom UI icon |
  | --- | --- |
  | `OpenCurrentEntityPageImage` | `open-button-icon` (the template's `OpenRecordButton`) |
  | `CallButtonImage` | `call-button-icon` |
  | `EmailButtonImage` | `email-button-icon` |
  | `AddButtonImage` | `add-button-icon` |

  A button that runs a business process takes `process-button-icon`. For a Classic image not in the table, such as
  `CompleteResultButtonImage`, pick an existing Freedom UI icon and confirm it on the stand. Never invent an icon
  name, and never leave the button captioned.
- `ActionButtonsContainer` wraps the buttons that do not fit onto a second row; no button is hidden.

**Open rows.** TODO(preview-view-contract): the Freedom UI preview contract does not define the target component
of these rows yet. Build the page with its fields, list every open row in the build report as not built, and do
not substitute a component of your own.

**Modes other than view.** Edit mode inside the card (the Classic pencil) has no Freedom target; the add mode stays
with the add mini page.
