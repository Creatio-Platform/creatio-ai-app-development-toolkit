# `ContactMiniPage` — layered mini-page fixture (base-layer-driven)

A second Classic **mini page** for the mapper golden (`run-mapper.mjs`, "layered mini page (Contact) …"), beside
`activityminipage/`. It exercises a **different fold path**: in `ActivityMiniPage` the fields come from customization
layers that `insert` them; here the fields live in the **base layout layer** (`CrtUIv2`) and a customization layer
(`DemoLeads`) `merge`s onto them.

## Provenance

`manifest.json` holds the fold input the engine consumes: `schemas` (the replacing-layer chain), `seed`, `entity`,
`entityColumns`, `resources`.

- **`CrtUIv2`**, a product layer, body verbatim: the base layout of the platform contact quick-add mini page
  (19 inserts / 3 merges: `Name`/`Account`/`JobTitle`/`Owner`/photo/job-info fields).
- **`DemoLeads`**, **synthetic** and hand-written: 1 insert and 11 merges that move the base fields down to make room
  for the inserted one.
- **Seed**, a small **representative** `BaseMiniPage`. The platform parent-template chain is about 96 KB and the same
  for every classic mini page. The seed defines the root containers the layers target (`MiniPage`/`HeaderContainer`),
  the base items they `merge` onto (`RequiredColumnsContainer`/`CloseMiniPageButton` for the base layer,
  `EditButtonsContainer`/`Phone` for the customization layer) and ≥5 methods (so it is not flagged skeletal).
- **entityColumns** lists only the columns the layers bind; `resources` is empty (captions resolve to keys and are
  not needed for the fold).

## Changing it

Keep the layers separate: the engine's base-suppression is layer-aware, so collapsing them into one body changes the
result. Write customization layers by hand with `Demo` names, never from a site's own packages. The golden asserts a
gate-clean, structure-complete fold in which the contact fields (`Name`, `Account`) survive into the Freedom layout.
