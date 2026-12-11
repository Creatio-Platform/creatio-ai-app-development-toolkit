# Fields

Use this reference for one field or field-like control. The rules for fields, field groups, required fields, lookups, field hints and special and choice controls are clio `get-guidance name=page-modification-fields-and-lists`: read it before this file. What stays here is what that guide leaves to the component contract or to other guides. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (clio `get-guidance name=page-modification-design`, *Rule strength*).

## Fields

### Field layout and order

Two columns, width by value length, labels, the fill order, checkboxes last, related fields side by side, metrics instead of fields: `page-modification-fields-and-lists`, *Field layout and order*. A mini page or a modal follows its own column rule (*Mini pages* in `page-dialogs-and-mini.md`).

### Required fields

`page-modification-design` principle 5 and `page-modification-fields-and-lists`, *Required fields*. The first screen is what the check window shows before any scroll (*The minimum check* in `visual-check.md`).

### Lookups and status chips

- **A lookup to a small fixed catalog opens as a dropdown; other lookups open the selection window (pass/fail).** Which lookups, the filter to relevant values and the status-like chips: `page-modification-fields-and-lists`, *Lookups*; the chip colours: clio `get-guidance name=lookup-colors`. What decides it on the page: the `mode` of the `crt.ComboBox` (`"List"` or `"SelectionWindow"`) wins over the column in both directions; without `mode` the column's `IsSimpleLookup` decides, not the registry's default `List`. Set it where the Page Designer does: on a column of your own, `IsSimpleLookup` (clio `simple-lookup: true` on a `modify` or `add` column operation), so other pages and the bulk edit dialog take it too; on a column inherited from a base object, `mode` on the field.
- After colouring a lookup, confirm the chips render on the page and in a list; the rendered contrast check: *Non-text contrast, placeholders, and disabled controls* in `accessibility-and-colors.md`.

### Field guidance

When a field needs guidance, which channel carries it (placeholder, tooltip, description line), a placeholder as a format or a sample, the read-only tooltip: `page-modification-fields-and-lists`, *Field guidance*. How to word it: clio `get-guidance name=page-modification-labels-and-text`, *Field labels and helper text*.

### Special field controls

The stage progress bar instead of a status combo box, the date-only picker, the slider: `page-modification-fields-and-lists`, *Special and choice controls*. The template with the progress bar: *Choosing the page template (before you create the page)* in `page-record.md`.

### Choice controls

Switch or checkbox, a radio group or cards for a consequential choice: `page-modification-fields-and-lists`, *Special and choice controls*.

### Record connections

**Record connections are one `crt.Connections` element, not a ComboBox per link (pass/fail)**: the Classic **Connected to** block, or several links of the record to other records shown together. Build it as clio says (`get-guidance name=page-modification-field-contract`, *CONNECTIONS ARE NOT INSERTED FIELDS*, then `get-component-info crt.Connections`); which connections exist is the object's list (`get-guidance name=process-activity-connections`). A column shown by `crt.Connections` gets no second ComboBox.

## Traps

- A small-catalog lookup opens a selection window → check the field's `mode` first, then the column's `IsSimpleLookup` (*Lookups and status chips*).
- Other field traps: `page-modification-fields-and-lists`, *Typical mistakes*.
