# `identity-by-name` — a built page whose elements are named for their columns

**Synthetic**, hand-written. The same made-up page as [`identity-by-binding`](../identity-by-binding/), named the
other way, so it is checked against that fixture's `expected.json`: 19 field columns and 5 business-rule targets.

## What it checks

The shape a name-only matcher already handles — and so the shape a binding-aware change must
not break:

- **Elements are named for their column** (`Contact`, `Room`, `Booking`) and **keep their
  `$PDS_` binding**, rather than dropping it.
- **Five bindings differ from the element name**, because the column is reached through a related
  record: `MobilePhone` → `$PDS_ContactMobilePhone`, `Email` → `$PDS_ContactEmail`,
  `Website` → `$PDS_ContactWebsite`, `Building` → `$PDS_BookingBuilding`,
  `Floor` → `$PDS_BookingFloor`. The name identifies the column and the binding does not,
  so the name leg is what closes these five.
- **Business rules target the column-named elements** (`items: ["CancelReason"]`) and come in the
  `{ count, rules }` envelope with typed expressions, where the other fixture has a bare array.

Expected verdict: 19/19 fields, 5/5 rules.

Every GUID is a numbered placeholder. No resolver reads them: rule tokens are identifiers starting with a letter or
`_`, which a GUID never contributes as a column form.
