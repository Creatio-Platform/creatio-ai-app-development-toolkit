# Stand conventions and component choice

Use this reference before every `update-page`: how a component is chosen and how the stand's conventions are read.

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
