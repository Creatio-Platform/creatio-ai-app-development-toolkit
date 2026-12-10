# List page

Use this reference for a section list page: its slots, filters and dashboards. Columns of the list: *List columns* in `block-lists.md`. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (`SKILL.md`, *When rules collide*).

## What the page must do

- **One list fills the work area (default)** under the title with the New action and a toolbar: folders, filters and search on the left; summaries, view switch and list actions on the right. A shipped section page is a plain list or a section home of titled groups (*Overview, dashboard and home page* in `page-patterns.md`), never content tabs; the view switch moves between the list and its dashboards.
- **It opens on a useful starting view (default).** A list of hundreds or more records gets a default folder, a quick filter or "Show closed" off.
- **It is sorted by what users scan for (default)**, not by creation date or code.
- **A count above the list is a subset the user opens (heuristic)**; a KPI nobody acts on here belongs on the dashboard.

## List (section) page layout

A section page has its own container slots; put things in the right one.

- **Additional list actions (pass/fail)** go in `ActionButtonsContainer` (top right; *Button placement* in `block-actions.md`).
- **Analytics and dashboards (pass/fail)** go into the Dashboard component (`crt.Dashboards`), or `DashboardsTabContainer` when you are unsure how to configure it; never into the grid or filter areas.

### Filters and search

- **Additional filters go into the filter row before the search (pass/fail).** The row is `LeftFilterContainerInner` (inside `LeftFilterContainer`): folder actions, the filter menu, the quick filters, `SearchFilter` last. Insert ahead of `SearchFilter`, reading the row's children in the `get-page` bundle to set the `index`; anything after the search field jumps while the user searches. `RightFilterContainer` holds the list's own tools (summaries, refresh, view switch), not filters; no filter goes inline in the grid.
- **Each quick filter has its own icon (pass/fail)**, distinct and fitting its meaning; filters sharing an icon cannot be told apart.
- **Dropdown filters first, then checkbox filters (default)**, then the search: the dropdowns narrow the list by its main attributes, so they come where the eye starts reading the row. A checkbox filter's caption is one to three words (*Paid and written off*, not *Show paid and written off*), so the row stays short enough to scan.

### Actions on the list

- **The list's main per-record action is one selection away (default).** The action users take on most rows (*Log call* on a collector's worklist) stands first on the selection bar, the bar that opens when rows are selected; the row menu may offer it too, as a second way to the same row action. Only in the row menu, beside *Open*, it hides the page's main work.
- **An action the user needs every day is visible without a selection (heuristic).** Actions that live only on the selection bar are invisible until a row is checked: give the daily one a visible place as well (a button in `ActionButtonsContainer`, *List (section) page layout*, or the list's toolbar), and leave the rare ones on the bar.

## Traps

- Every column the object has → *List columns* in `block-lists.md`.
- No starting view on a large list, or a sort by creation date → *What the page must do*.
- Metrics above the list that nobody acts on → *What the page must do*.
