# Lists

Use this reference for a list on any page. The rules for list columns, the related lists a record gets and how they add records, a list's panel and summary, and a read-only detail are clio `get-guidance name=page-modification-fields-and-lists`: read it before this file. What stays here is how to measure a list and the row-menu recipe of a read-only detail. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (clio `get-guidance name=page-modification-design`, *Rule strength*).

## List columns

Nothing cut, a width on every column, the columns filling the list, a horizontal scroll as the last resort, name and status first, height by rows: `page-modification-fields-and-lists`, *List columns*. Check the rendered list with demo data at the check window (*The minimum check* in `visual-check.md`), and measure the fill with `__vcListFill()`, not by eye.

## Related lists

A related list per 1:M child, inline editing plus a page for adding and editing, the small-list exception, the Designer's panel, the `+` of the column header, the summary: `page-modification-fields-and-lists`, *Related lists*. The wiring: clio `get-guidance name=related-list`; the pages: `get-guidance name=related-page-binding`. A list's own action in its panel header: clio `get-guidance name=page-modification-actions`, *Actions in a panel header*.

## Read-only detail

What a read-only detail must not offer (the add button, inline editing, a row menu beyond Open, a bulk action that changes records): `page-modification-fields-and-lists`, *Read-only detail*. How to set each on `crt.DataGrid` (`features`, `rowToolbarItems`, `bulkActions`): `get-component-info crt.DataGrid`.

- **On a `crt.DataGrid`, a read-only detail takes four steps (pass/fail):** the add (`+`) button and the import are gone, `features.editable` is off, `rowToolbarItems` keeps Open alone, and `bulkActions` holds nothing that changes records. Read the shape of each from the component contract; confirm it on the target version before building.

## Traps

- List traps: `page-modification-fields-and-lists`, *Typical mistakes*.
