# Layout mechanics

Use this reference before every `update-page`: how a component is chosen, how the stand's conventions are read, and how a component is placed on the grid. The layout rules themselves (the island recipe, the spacing grid, expansion panels, component alignment) are clio `get-guidance name=page-modification-layout`; the native look, restyling and custom CSS are principles 2 and 3 of `get-guidance name=page-modification-design`. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (`page-modification-design`, *Rule strength*).

## Choosing the component (source of truth)

This reference names components by UX concept: profile island, field group, detail list, lookup, metric widget. Concrete `crt.*` names drift between versions, and a wrong or renamed type fails to render, so resolve every concept with `get-component-info` against the target environment, never from memory (pass/fail: the type exists in the target catalog).

- **Browse**: list mode returns every type with a description; detail mode adds `whenToUse` / `whenNotToUse` / `synonyms` / `useCases` to choose between similar components.
- **Find** by concept: `search='tab' | 'lookup' | 'chart' | 'profile' | 'list'`.
- **Scope** to the target version with `environment-name`. When the version cannot be resolved (`requiresVersionConfirmation`), tell the user and confirm before building.

**A pre-built combination is a composite: build every part its recipe names (pass/fail).** Designer-listed combinations (Expanded list, Attachments, Next steps, Communication options, Approval list) assemble several components; approvals, for one, take the *Approval list* composite plus the approval widget `crt.Approval` above the profile island, which the composite's recipe does not include. Get the recipe with `get-component-info composite='<caption>'` and build each part. Never hand-build a composite from raw types or insert only the part you recognize. When a plan lists a composite's parts, each part is its own deliverable.

**Record the recipe of every `compositeOnly` type you insert (pass/fail).** When `get-component-info` reports a type as `compositeOnly`, write in your worklog or evidence, not only in your reasoning, the `composite='<caption>'` recipe you fetched and every part it named, so a reviewer can compare the build with the recipe and catch a partial composite.

## Native look

### Match existing styles

- **Read the stand's conventions before building, and follow them (default).** Before the first `update-page`, look at what this environment already does, in this order, and stop at the first source that shows the convention (`page-modification-layout`, *Precedence*):
  1. **this page** (`get-page`), when it exists;
  2. **the other pages of this app or package**, and on a customer environment one or two of its other custom record and list pages (`list-pages`, then `get-page`);
  3. **a shipped page on the same template**.

  When none shows a convention, the style values of `page-modification-layout` and of this skill apply. A stand value off the spacing scale is not copied: take the nearest step and tell the user.

  Note each style convention you find, for example: panel chevron type and position (`toggleType`, `togglePosition`), `fullWidthHeader` and title width, island colour, padding, radius and gaps, field `labelPosition`, column count, tab style, button styles and icons inside components, chart style (fully filled, say), chip colours of the stand's lookups, widget colours, the theme. Reuse them for every new element, and name them in the plan with the page they came from. A differently styled component next to existing ones is a defect.
- **The style values this skill names apply on a stand with no convention of its own.** `toggleType: "default"`, `fullWidthHeader: false`, the chip colours of clio `get-guidance name=lookup-colors`: when the stand's pages consistently do it differently, follow the stand and say so in the plan.
- **The stand owns styles, not sizes.** Sizes and layout limits are rules of `page-modification-layout` (the spacing grid, the field grid, balance, alignment) and of this skill, and a stand's pages do not override them: tile and chart sizes, at most 6 rows for a chart open on a data tab, one size per metric row on a record page (*Charts and metric tiles* in `block-widgets.md`), the header's button limits (*The record page header* in `block-actions.md`). Layout and behaviour rules (nothing cut, no gaps, balanced columns, an action in one place) hold too. A stand that breaks them is not a convention to copy (*When rules collide* in `SKILL.md`).
- **Compare the rendered page with a native page on the same template before calling it done** when the saved verification preference (clio `core-rules`, "Verification in browser preference") is automatic: `visual-check.md`. On manual, tell the user what to compare (`page-modification-design` principle 8).

### Native appearance

Native components and the template's look; a restyle, even with a component's native inputs, is named to the user and confirmed before the write, and touches only that component: `page-modification-design` principle 2. One chevron per page, with `toggleType` set explicitly: `page-modification-layout`, *Expansion panels on a page*.

### Custom CSS

No-code first; a `styles` object, a `classes` CSS class or an `extraStyles` hook only after telling the user no native option exists, with the upgrade-risk warning and their explicit confirmation: `page-modification-design` principle 3.

## Containers

### Containers for grouping inputs

- **Input groups go in a `crt.ExpansionPanel` or a profile island (default).** An ExpansionPanel is a titled, collapsible field group (it also wraps a list to form a detail); a profile island (`SideAreaProfileContainer`) holds key stable data. Inside either, lay fields out with a `crt.GridContainer` or `crt.FlexContainer` (*Flex vs Grid*). Prefer a panel over a bare grid when a group needs a title or should collapse.
- **Expansion panels stack vertically at full width**: `page-modification-layout`, *Expansion panels on a page*.

### Flex vs Grid

**Choose by whether the content changes at runtime (default).** A `crt.GridContainer` pins items to fixed `row` / `column` coordinates, so a hidden field or a collapsing panel leaves its slot empty. A `crt.FlexContainer` has no fixed slots; siblings close the gap.

- A group with a field that a business rule can hide or show goes in a flex.
- Collapsible panels, and whatever follows them, stack in a flex.
- Buttons go in a flex because they resize to their label (*Button placement* in `block-actions.md`).
- A grid is for static layouts whose visible items do not change at runtime.

### Spacing grid

The scale (8, 12, 16, 24 or 32 px), the `gap` and `padding` keywords and what each renders, the 12 and 32 px pixel exception, the field grid, even spacing on one level and the native recipe of islands and template containers: `page-modification-layout`, *Spacing grid*. Measure it with `__vcSpacing()`: *The minimum check* and *Measure spacing* in `visual-check.md`.

- The component types also list `extra-large`, `xxl` and `xxxl`; on 10.3.1281 they rendered no spacing class, and they are off the scale anyway: do not use them.

### New island / card container — standard settings

The island recipe, the collapsible island (the recipe on the `crt.ExpansionPanel` itself, keywords only) and the plain grid for inputs: `page-modification-layout`, *Islands*. Property names come from `get-component-info`:

- On `crt.GridContainer`, *Column spacing* and *Row spacing* are the `gap.columnGap` / `gap.rowGap` object (there are no `columnSpacing` / `rowSpacing` properties); the card look is `color`, `borderRadius` and the per-side `padding` object.
- On `crt.ExpansionPanel`, write the recipe as keywords: `color: "primary"` (white), `borderRadius: "medium"`, `padding: { top: "medium", bottom: "medium", left: "large", right: "large" }`. The panel applies them on its first inner element (`crt-expansion-panel > div`); its body adds its own 8 px above the plain grid of fields inside.

## Placement

### Layout coordinates and container nesting (avoiding gaps)

- **Read the container's column count `N` before placing fields (pass/fail).** It is a property of each container (`columns` / `columnsCount`). Full width is `colSpan: N` at `column: 1`; a two-column row is `column: 1` and `column: N/2 + 1`, each `colSpan: N/2`. Do not hardcode `12`, `6` or `7`.
- **Why a gap appears:** `layoutConfig` is relative to the immediate parent container, and rows/columns restart at `1` in each nested container; in a container that already has children (a template container) those children keep the rows they declare, and a new child takes the row its place in the layout needs — a free row between them (row 2 between template children at rows 1 and 3) or the next row after them. A field at `row: 3` while `row: 2` is empty reserves a blank row → vertical gap; a `column`/`colSpan` beyond the container's column count wraps to a new row and leaves a blank half.
- **Rows are numbered per container (pass/fail)**, never with global numbers reused across groups.
- **Let containers size to content (default):** `rows: "auto"` with `gap`; no fixed `rows` count or oversized `rowSpan`. One titled group is one container; stack groups with `gap`, not empty rows.
- **An insert's `index` counts the parent's existing children, the template's included (pass/fail):** read them from the parent's node in the `get-page` bundle (`bundle.viewConfig`; `childCount` in `bundle.containers` gives the count). Example: on `PageWithAreaFreedomTemplate`, `CardContentWrapper` already holds the template's `TopAreaProfileContainer` at `row: 1`, so an island inserted into it at `row: 2` gets `index: 1` — `index: 0` would put it ahead of the profile container in `items`. In a grid container the order in `items` follows `layoutConfig` row, then column; the grid still renders by `layoutConfig`, so a wrong `index` does not show on the page, but the Designer and every later insert that relies on the order see the mismatch. The diff mechanics themselves (`operation`, `parentName`, `propertyName`) are owned by clio's `page-modification-components` guide.
- **Several inserts into one parent in one diff (pass/fail):** each insert's `index` is its position, by `layoutConfig` row then column, among the template's children and the other inserts of the diff that land before it in that order — not necessarily the end of `items`. Example: template children at rows 1 and 3 and a new element at row 2 give it `index: 1`, not 2.
- **Sanity-check before saving (pass/fail):** in each container, `row` runs 1..N with no skips, every `column` / `colSpan` is within the column count, every field's `parentName` is its real group container, and `items` order matches row, then column.

### Component alignment

A component among fields aligns with them on both axes, within 2 px on the rendered page: `page-modification-layout`, *Component alignment*.
