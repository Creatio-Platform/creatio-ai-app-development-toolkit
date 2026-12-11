# Lists

Use this reference for a list on any page. The rules for list columns, the related lists a record gets and how they add records, a list's panel and summary, and a read-only detail are clio `get-guidance name=page-modification-fields-and-lists`: read it before this file. What stays here is how to measure a list and the row-menu recipe of a read-only detail. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (clio `get-guidance name=page-modification-design`, *Rule strength*).

## List columns

Nothing cut, a width on every column, the columns filling the list, a horizontal scroll as the last resort, name and status first, height by rows: `page-modification-fields-and-lists`, *List columns*. Check the rendered list with demo data at the check window (*The minimum check* in `visual-check.md`), and measure the fill with `__vcListFill()`, not by eye.

## Related lists

A related list per 1:M child, inline editing plus a page for adding and editing, the small-list exception, the Designer's panel, the `+` of the column header, the summary: `page-modification-fields-and-lists`, *Related lists*. The wiring: clio `get-guidance name=related-list`; the pages: `get-guidance name=related-page-binding`. A list's own action in its panel header: clio `get-guidance name=page-modification-actions`, *Actions in a panel header*.

## Read-only detail

What a read-only detail must not offer (the add button, inline editing, a row menu beyond Open, a bulk action that changes records): `page-modification-fields-and-lists`, *Read-only detail*. The row-menu recipe on `crt.DataGrid`, from the component contract:

- **A read-only detail must be read-only on its rows too, not just have its add button hidden (pass/fail).** Hiding only the add (`+`) button leaves existing rows editable in place, and a row that still offers Copy or Delete still creates and destroys records. Rows still open, though: a read-only list is for looking records up. On a `crt.DataGrid` it takes three steps:
  1. Hide or remove the add (`+`) button.
  2. Set `features.editable` to `{ enable: false, itemsCreation: false }`.
  3. Set `rowToolbarItems` to exactly one `crt.MenuItem` that mirrors the platform's own Open item: a localized `caption` (a page resource string such as `#ResourceString(<List>_OpenMenuItem_caption)#`, never a hard-coded English `"Open"` literal), `icon: "edit-row-action"`, and `clicked` set to `{ request: "crt.UpdateRecordRequest", params: { itemsAttributeName: "<Items>", recordId: "$<Items>.<DS>_Id" }, useRelativeContext: true }` (`<Items>` is the list's items attribute, `<DS>` its data source; `get-request-info crt.UpdateRecordRequest` has the same shape). Keep the platform item's two guards: it is hidden when the list's entity has no edit page, so leave the item out then; and it is `disabled` while the parent record is still in create mode, bound as the platform binds its own item: `"$<Items>.PrimaryModelMode | crt.IsEqual : 'create'"`.
  The trap: the platform adds its default row actions (Open, Copy, Delete) only while `rowToolbarItems` is unset, and any value replaces all three, so `rowToolbarItems: []` or `features.rows.toolbar: false` leaves the rows with no Open at all, and leaving it unset keeps Copy and Delete. Before building, confirm the shape on the target version with `get-component-info` for the list component, or copy it from an out-of-the-box page whose list rows offer Open alone.

## Traps

- List traps: `page-modification-fields-and-lists`, *Typical mistakes*.
