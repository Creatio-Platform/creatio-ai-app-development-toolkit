# `ActivityMiniPage` — layered mini-page fixture

A Classic **mini page** of five replacing layers, used by the mapper golden (`run-mapper.mjs`, "layered mini page
(Activity) …") to prove the engine folds a chain with the shape a site has, not only one-layer toy bodies
(mini pages → Freedom quick-add / mini cards).

## Provenance

`manifest.json` holds the fold input the engine consumes: `schemas` (the replacing-layer chain), `seed`, `entity`,
`entityColumns`, `resources`.

- **Product layers**, bodies verbatim: `IntegrationV2` and `SSP`.
- **Customization layers**, **synthetic** and hand-written: `DemoRooms` (a lookup shown by an edit field and a view
  field in its own container), `DemoOverride` (one field, a lookup filter, a service call) and `DemoSales` (merges
  onto base items, a nested grid with `StartDate`, a files block, a conditional required rule).
- **Seed**, a small **representative** `BaseMiniPage`. The platform parent-template chain is about 96 KB and the same
  for every classic mini page. The seed defines the containers the layers target
  (`MiniPage`/`HeaderContainer`/`ProfileContainer`), the base items they `merge` onto
  (`DetailedResult`/`CancelButton`/`OpenCurrentEntityPage`/`OpenEditMode`) and ≥5 methods (so it is not flagged
  skeletal).
- **entityColumns** lists only the columns the golden reads (`DemoRoom`, `StartDate`, `DetailedResult`); `resources`
  is empty (captions resolve to keys and are not needed for the fold).

## Changing it

Keep the layers separate: the engine's base-suppression is layer-aware, so collapsing them into one body changes the
result. Write customization layers by hand with `Demo` names, never from a site's own packages. The golden asserts a
gate-clean, structure-complete fold in which the customization fields (`DemoRoom`, `StartDate`) survive into the
Freedom layout.
