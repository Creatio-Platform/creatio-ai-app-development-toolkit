# `identity-by-binding` — a built page whose element names drop their columns

**Synthetic**, hand-written. `built-main.json` has the shape of a built main page an agent hands to `--verify`:
a card with a side profile, tabs, a related list and business rules, over the made-up object `DemoStay`.
`expected.json` is the plan side: the 19 expected field columns and the 5 distinct business-rule target attributes.
[`identity-by-name`](../identity-by-name/) is checked against the same file.

`rows-digests.base.json` is unrelated to the payload: it pins `<task id>:<rowsDigest>` for the
ten tasks of `run-tasks.mjs`'s standard run, so rendering a `Closed by` cell is proven not to
reach the digest.

## What it checks

Every expected column is built and bound on this page, and **five of the elements carry a name
that does not contain their column**, so their binding is their only identity:

| built element | binding | column |
| --- | --- | --- |
| `SuiteField` | `$PDS_Room` | `Room` |
| `ZoneField` | `$PDS_Region` | `Region` |
| `PriceListField` | `$PDS_Tariff` | `Tariff` |
| `RequestField` | `$PDS_Booking` | `Booking` |
| `ResponsibleField` | `$PDS_Owner` | `Owner` |

Two properties of the payload make that binding the deciding leg:

1. **No binding carries a hash.** An agent writes the bare `$PDS_<Column>`; the hashed
   `PDS_<Column>_<hash>` is what the Interface Designer mints. So an unwrap that recognises only
   the hashed form resolves none of these five.
2. **Bindings are not uniformly prefixed.** `$PDS_Contact` sits beside `$Email`, `$Website`,
   `$Building` and `$Floor`, so the prefix is optional — a binding without it is compared as
   written. `LevelField` → `$Floor` is the case that shows it: the name drops the column
   and the unprefixed binding resolves on its own.

The business rules target those same element names (`actions[].items: ["RequestField"]`). A string
rule over the token cannot know `RequestField` governs `Booking`; only the page's
element → bound-column map can, which is what `elementColumnsOf` supplies to the rules check.

The page also holds bindings that are **not** fields: `$Id` in a button's default values, `$HeaderCaption` on a label
and the related list's own `$TasksGrid`. They must not count.

Expected verdict: 19/19 fields, 5/5 rules.

## What it does not carry

No `viewModelConfig`: the page-scope `PDS` data source declares its `entitySchemaName` with no `attributes` map.
Every identity leg exercised here therefore reads the node's own binding. A payload that carries `viewModelConfig`
takes the richer path.

## Derived variants

The unbound shape and the wrong-column / wrong-target shapes are derived from this file
in `run-mapper.mjs`, each by one visible edit, rather than committed as near-duplicate copies.
