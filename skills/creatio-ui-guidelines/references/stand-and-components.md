# Stand conventions and component recipes

Use this reference before every `update-page`: how a component is chosen, how the stand's conventions are read, and the two recipes the clio guides leave to the component contract.

What other guides own:

- Where a component goes (the container of a field group, flex or grid, grid coordinates, the insert `index`): clio `get-guidance name=page-modification-containers`.
- The layout rules (islands, spacing grid, expansion panels, alignment): `page-modification-layout`.
- The native look and custom CSS: principles 2 and 3 of `page-modification-design`.

## Choosing the component (source of truth)

This reference names components by UX concept: profile island, field group, detail list, lookup, metric widget. Resolve every concept through `get-component-info` against the target environment, never from memory (pass/fail: the type exists in the target catalog).

### Composites

**A pre-built combination is a composite: build every part its recipe names (pass/fail).** Designer-listed combinations (Expanded list, Attachments, Next steps, Communication options, Approval list) assemble several components.

- Get the recipe with `get-component-info composite='<caption>'` and build each part.
- Never hand-build a composite from raw types or insert only the part you recognize.
- When a plan lists a composite's parts, each part is its own deliverable.

**Record the recipe of every `compositeOnly` type you insert (pass/fail).** When `get-component-info` reports a type as `compositeOnly`, write in your worklog or evidence, not only in your reasoning, the `composite='<caption>'` recipe you fetched and every part it named. A reviewer then compares the build with the recipe and catches a partial composite.

## Native look

### Match existing styles

- **Read the stand's conventions before building, and follow them (default).** The order of sources (this page, the app's other pages, a shipped page on the same template) and the step of the spacing scale for what you add: `page-modification-layout`, *Precedence*.
- On a customer environment also read one or two of its other custom record and list pages (`list-pages`, then `get-page`).
- Note each style convention you find, reuse it for every new element, and name it in the plan with the page it came from. A differently styled component next to existing ones is a defect. Conventions to look for:
  - panel chevron type and position (`toggleType`, `togglePosition`), `fullWidthHeader` and title width;
  - island colour, padding, radius and gaps;
  - field `labelPosition`, column count, tab style;
  - button styles and icons inside components;
  - chart style (fully filled, say), widget colours, the chip colours of the stand's lookups, the theme.
- **Copy the stand's look, not its broken limits (pass/fail).** A size or a limit is a rule, not a style: when an existing page breaks one, do not repeat it. Example: a stand page has a 10-row chart on a data tab or eight header buttons; the new page still keeps the clio limit.
  - Chart and tile sizes: clio `page-modification-widgets`, *Charts on a data tab*, *Metric rows*.
  - Header buttons: clio `page-modification-actions`, *The record page header*.
  - Layout and behaviour (nothing cut, no gaps, balanced columns): the clio `page-modification-*` guides.

## Component recipes the guides leave to the contract

### A button beside an existing one

- **A button you add beside an existing one takes that button's size (default)**, in the record page header, a panel toolbar or a dialog alike, whether the neighbour is native, from the template or the stand's own.
- Before writing your button, read the neighbour's `size` in the page schema or the template bundle (`get-page` `bundle.json`). A neighbour without `size` renders the component default (`get-component-info crt.Button`), so give yours the same value or none.
- Do not set a size of your own choosing: one row of buttons shares one height, and a filled button a step lower shows at once.
- On a list panel's toolbar this means no `size` at all (clio `page-modification-fields-and-lists`, *Related lists*).

### Read-only detail on a crt.DataGrid

What a read-only detail must not offer: clio `page-modification-fields-and-lists`, *Read-only detail*. How each is set on the component: `get-component-info crt.DataGrid`.

- **On a `crt.DataGrid`, a read-only detail takes four steps (pass/fail):** the add (`+`) button and the import are gone, `features.editable` is off, `rowToolbarItems` keeps Open alone, and `bulkActions` holds nothing that changes records. Read the shape of each from the component contract; confirm it on the target version before building.
