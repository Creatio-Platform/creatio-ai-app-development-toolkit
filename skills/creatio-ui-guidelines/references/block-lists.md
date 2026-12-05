# Lists

Use this reference for a list on any page: its columns, a related list on a record page and a read-only list. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (`SKILL.md`, *When rules collide*).

## List columns

Applies to the section list and every related list. Check the rendered list with demo data (pass/fail).

- **Nothing is cut (pass/fail).** No value or header ends in an ellipsis; money shows the whole amount with its currency. Widen the column or shorten the caption (*Overdue*, not *Is overdue*). The list's own title and the title of the panel it sits in are not cut either. A column is never narrowed until its values cut to avoid a horizontal scroll: losing the context is the defect, the scroll is not.
- **The columns fill the list's width (pass/fail).** Columns stopping at half the width, with the right part empty, are a defect. Spare width goes to names, descriptions, accounts; a list with few columns widens them, and a list missing a column its user needs gets it. The list itself spans its panel (`fitContent: false` on `crt.DataGrid`). Measure the fill with `__vcListFill()` at the check width, a window about 1470 px wide (*The minimum check* in `visual-check.md`), not by eye.
- **A horizontal scroll in a list is the last resort; cutting a value is pass/fail.** Before accepting a scroll, narrow the columns to the width their values need and remove the least needed columns (they stay in the column settings); never cut values or headers for it. Only when every column the user needs still does not fit at a window about 1470 px wide does the list scroll, and the report names the list and its hidden columns.
- **The record's name and its status are visible without scrolling (pass/fail).** Put them first; a status or the column the user decides by behind a horizontal scroll fails even when nothing is cut.
- **Set a width on every column (default).** The platform gives each column 200–250 px, so a list of six or more columns runs past the edge of a related list. Give each column the width its values need (a date, a code, a count or a checkbox is narrow; a name or a description is wide), and prefer as many columns as fit, together filling the list, at a window about 1470 px wide (*The minimum check* in `visual-check.md`); the rest stay available in the list's column settings.
- **Height follows the rows (pass/fail).** A related list grows until its rows fit without an inner scroll, with no fixed height leaving a blank band below a short list.

## Related lists

**Every 1:M child object of this record gets a related list on the record page, with a working add flow (default).** Do not omit a list because the app is simple. A list whose records cannot be created, or whose "+ Add" opens a page not registered for the object, is a defect (pass/fail). The default is two layers together:

- **Inline adding and editing, always on (default).** Set `features.editable` with `enable: true` and `itemsCreation: true` on the list's `crt.DataGrid` (shape from `get-component-info component-type='crt.DataGrid'`), so the user adds and edits rows in place with the master link pre-set. A grid without it renders read-only rows. Turn inline off only when the user names that restriction, and then follow *Read-only detail*.
- **Plus a page for adding and editing (default).** Any one of three is right: a mini page for both adding and editing, a full page for both, or a mini page with the starter fields for adding and the full page for opening and editing. Register the pages you choose for the child's object (the adding page as add page, the opening page as default and edit page), also when the child has no section of its own.
- **Only a tiny list skips the pages (heuristic):** a list of few columns, about three short values or fewer (a tag, a date, an amount), and no long text. A list with more columns gets a page as well as inline editing.

Record the choice for each list in the plan. Lookups are not related lists. Build the list through clio: `get-guidance related-list`, the "Expanded list" composite (`get-component-info composite='Expanded list'`), and `get-guidance related-page-binding` for the pages.

**The list's panel looks like the one the Designer drops (pass/fail on the rendered page)**; the stand's own convention wins where its pages consistently differ (*Match existing styles* in `layout-mechanics.md`):

- **`fullWidthHeader: false` with `titleWidth: 20`**, written explicitly, as the Designer and shipped record pages (`Accounts_FormPage`, `Contacts_FormPage`) write it; the toolbar still renders in one row. The runtime falls back to `true` when the property is absent. Where the `get-component-info` recipe writes `true`, this rule wins: the shipped pages above render `false` with `titleWidth: 20` and the toolbar in one row, and what the stand renders comes before the component contract (*When rules collide* in `SKILL.md`, rule 2 over rule 3). The one exception is a list action at the right end of the header (below).
- **The page's one `toggleType`**, written explicitly (*Native appearance* in `layout-mechanics.md`).
- **The header toolbar buttons carry only what the recipe gives them.** Adding `displayType: "text"` or a `size` shrinks each icon button to 16 px with no padding, so `+ ⟳ ⋮ 🔍` render glued together. On the rendered page each toolbar button has its own width and spacing.
- **The table shows its values whole**; a horizontal scroll is the last resort and a cut value fails (*List columns*).

The `+` at the right end of the list's column header adds columns to the list, not records: it is not a second add button. A list's own action beyond the standard icons (*Request quote* on a quotes list) takes a place from *Actions in a panel header* in `block-actions.md`; a panel whose action stands at the right end of its header uses the header split named there instead of `fullWidthHeader: false`; a button among the standard icons keeps `false`.

**A detail shows a summary where the user on this page needs the count or the total (heuristic):** a record count, a sum or another aggregate, at the right of the panel header (`crt.Summaries` with `crt.SummaryItem`, bound to the list's data source, never `PDS`, per `get-component-info`). Pick the aggregate by the user's question and name the reason in the plan; a list whose size or total nobody asks about gets none.

## Read-only detail

- **A read-only detail must be read-only on its rows too, not just have its add button hidden (pass/fail).** Making a detail (child list) non-editable takes THREE changes: (1) hide/remove the add (`+`) button; (2) clear the inline-editing flag on the List component itself; (3) remove the row **Copy** and **Delete** actions from the List's rows, while **keeping records opening from the list** (open-on-click) so users can still view them. Hiding only the add button still leaves existing rows editable in place (and often a new-row affordance), and a row that still offers Copy or Delete still creates and destroys records, so the detail is not actually read-only. Removing Copy/Delete is not a reason to stop rows opening: a read-only list is for looking records up. On a `crt.DataGrid` the recipe is: `features.editable` set to `{ enable: false, itemsCreation: false }`, and `rowToolbarItems` set to exactly one `crt.MenuItem` that mirrors the platform's own Open item: a localized `caption` (a page resource string such as `#ResourceString(<List>_OpenMenuItem_caption)#`, never a hard-coded English `"Open"` literal), `icon: "edit-row-action"`, and `clicked` set to `{ request: "crt.UpdateRecordRequest", params: { itemsAttributeName: "<Items>", recordId: "$<Items>.<DS>_Id" }, useRelativeContext: true }` (`<Items>` is the list's items attribute, `<DS>` its data source). Keep the platform item's two guards as well: it is hidden when the list's entity has no edit page, and disabled while the parent record is still in create mode (not saved yet) — so leave the item out for an entity with no edit page, and bind its `disabled` to the page's create-mode state. The platform adds its default row actions (Open, Copy, Delete) only while `rowToolbarItems` is unset, and any value you give replaces all three — so `rowToolbarItems: []` or `features.rows.toolbar: false` leaves the rows with no Open at all, and leaving it unset keeps Copy and Delete. Before building, confirm the shape on the target version with `get-component-info` for the list component, or copy it from an out-of-the-box page whose list rows offer Open alone.

## Traps

- A detail's add button is hidden but rows still edit inline → *Read-only detail*.

- A `crt.DataGrid` without `features.editable` renders read-only rows → *Related lists*.

- List columns keep default widths, cutting values while the right part stays empty, or are squeezed until values cut to avoid a horizontal scroll → *List columns*.

- The list's panel keeps `fullWidthHeader: true` from the recipe with no action at the right end of its header, has no `toggleType`, or its header toolbar buttons get `displayType: "text"` → *Related lists*.
