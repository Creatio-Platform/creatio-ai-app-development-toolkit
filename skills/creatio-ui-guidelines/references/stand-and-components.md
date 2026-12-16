# Stand conventions and component recipes

Use this reference before every `update-page`: how a component is chosen, how the stand's conventions are read, and the two recipes the clio guides leave to the component contract. Where a component goes (the container of a field group, flex or grid, grid coordinates, the insert `index`) is clio `get-guidance name=page-modification-containers`; the layout rules (islands, spacing grid, expansion panels, alignment) are `page-modification-layout`; the native look and custom CSS are principles 2 and 3 of `page-modification-design`. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (`page-modification-design`, *Rule strength*).

## Choosing the component (source of truth)

This reference names components by UX concept: profile island, field group, detail list, lookup, metric widget. Concrete `crt.*` names drift between versions, and a wrong or renamed type fails to render, so resolve every concept with `get-component-info` against the target environment, never from memory (pass/fail: the type exists in the target catalog).

- **Browse**: list mode returns every type with a description; detail mode adds `whenToUse` / `whenNotToUse` / `synonyms` / `useCases` to choose between similar components.
- **Find** by concept: `search='tab' | 'lookup' | 'chart' | 'profile' | 'list'`.
- **Scope** to the target version with `environment-name`. When the version cannot be resolved (`requiresVersionConfirmation`), tell the user and confirm before building.

**A pre-built combination is a composite: build every part its recipe names (pass/fail).** Designer-listed combinations (Expanded list, Attachments, Next steps, Communication options, Approval list) assemble several components. Get the recipe with `get-component-info composite='<caption>'` and build each part. Never hand-build a composite from raw types or insert only the part you recognize. When a plan lists a composite's parts, each part is its own deliverable.

**Record the recipe of every `compositeOnly` type you insert (pass/fail).** When `get-component-info` reports a type as `compositeOnly`, write in your worklog or evidence, not only in your reasoning, the `composite='<caption>'` recipe you fetched and every part it named, so a reviewer can compare the build with the recipe and catch a partial composite.

## Native look

### Match existing styles

- **Read the stand's conventions before building, and follow them (default).** Before the first `update-page`, look at what this environment already does, in this order, and stop at the first source that shows the convention (`page-modification-layout`, *Precedence*):
  1. **this page** (`get-page`), when it exists;
  2. **the other pages of this app or package**, and on a customer environment one or two of its other custom record and list pages (`list-pages`, then `get-page`);
  3. **a shipped page on the same template**.

  When none shows a convention, the values of `page-modification-layout` and of this skill apply. Everything you add takes a step of the spacing scale: the step nearest the stand's own value where the stand shows one (tell the user when it differs).

  Note each style convention you find, for example: panel chevron type and position (`toggleType`, `togglePosition`), `fullWidthHeader` and title width, island colour, padding, radius and gaps, field `labelPosition`, column count, tab style, button styles and icons inside components, chart style (fully filled, say), chip colours of the stand's lookups, widget colours, the theme. Reuse them for every new element, and name them in the plan with the page they came from. A differently styled component next to existing ones is a defect.
- **The style values the guides name apply on a stand with no convention of its own** (the panel chevron and header: `page-modification-layout`, *Expansion panels on a page*; the chip colours: `lookup-colors`): when the stand's pages consistently do it differently, follow the stand and say so in the plan.
- **The stand owns styles, not sizes.** Sizes and layout limits are rules of `page-modification-layout` (the spacing grid, the field grid, balance, alignment) and of this skill, and a stand's pages do not override them: tile and chart sizes, at most 6 rows for a chart open on a data tab, one size per metric row on a record page (clio `page-modification-widgets`, *Charts on a data tab*, *Metric rows*), the header's button limits (clio `page-modification-actions`, *The record page header*). Layout and behaviour rules (nothing cut, no gaps, balanced columns, an action in one place) hold too. A stand that breaks them is not a convention to copy (*When rules collide* in `SKILL.md`).
- **Compare the rendered page with a native page on the same template before calling it done** when the saved verification preference (clio `core-rules`, "Verification in browser preference") is automatic: `visual-check.md`. On manual, tell the user what to compare (`page-modification-design` principle 8).

## Component recipes the guides leave to the contract

### A button beside an existing one

- **A button you add beside an existing one takes that button's size (default)**, in the record page header, a panel toolbar or a dialog alike, whether the neighbour is native, from the template or the stand's own. Before writing your button, read the neighbour's `size` in the page schema or the template bundle (`get-page` `bundle.json`); a neighbour without `size` renders the component default (`get-component-info crt.Button`), so give yours the same value or none. Do not set a size of your own choosing: one row of buttons shares one height, and a filled button a step lower shows at once. On a list panel's toolbar this means no `size` at all (clio `page-modification-fields-and-lists`, *Related lists*).

### Read-only detail on a crt.DataGrid

What a read-only detail must not offer: clio `page-modification-fields-and-lists`, *Read-only detail*. How each is set on the component: `get-component-info crt.DataGrid`.

- **On a `crt.DataGrid`, a read-only detail takes four steps (pass/fail):** the add (`+`) button and the import are gone, `features.editable` is off, `rowToolbarItems` keeps Open alone, and `bulkActions` holds nothing that changes records. Read the shape of each from the component contract; confirm it on the target version before building.
