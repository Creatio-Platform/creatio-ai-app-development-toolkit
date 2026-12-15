# Layout mechanics

Use this reference before every `update-page`: how a component is chosen and how the stand's conventions are read. The layout rules (the island recipe, the spacing grid, expansion panels, component alignment) are clio `get-guidance name=page-modification-layout`; where a component goes (the container of a field group, flex or grid, grid coordinates, the insert `index`) is `get-guidance name=page-modification-containers`; the native look and custom CSS are principles 2 and 3 of `get-guidance name=page-modification-design`. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (`page-modification-design`, *Rule strength*).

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

  When none shows a convention, the values of `page-modification-layout` and of this skill apply. Everything you add takes a step of the spacing scale: the step nearest the stand's own value where the stand shows one (tell the user when it differs).

  Note each style convention you find, for example: panel chevron type and position (`toggleType`, `togglePosition`), `fullWidthHeader` and title width, island colour, padding, radius and gaps, field `labelPosition`, column count, tab style, button styles and icons inside components, chart style (fully filled, say), chip colours of the stand's lookups, widget colours, the theme. Reuse them for every new element, and name them in the plan with the page they came from. A differently styled component next to existing ones is a defect.
- **The style values this skill names apply on a stand with no convention of its own.** `toggleType: "default"` with `togglePosition: "before"`, `fullWidthHeader: false`, the chip colours of clio `get-guidance name=lookup-colors`: when the stand's pages consistently do it differently, follow the stand and say so in the plan.
- **The stand owns styles, not sizes.** Sizes and layout limits are rules of `page-modification-layout` (the spacing grid, the field grid, balance, alignment) and of this skill, and a stand's pages do not override them: tile and chart sizes, at most 6 rows for a chart open on a data tab, one size per metric row on a record page (*Charts and metric tiles* in `block-widgets.md`), the header's button limits (*The record page header* in `block-actions.md`). Layout and behaviour rules (nothing cut, no gaps, balanced columns, an action in one place) hold too. A stand that breaks them is not a convention to copy (*When rules collide* in `SKILL.md`).
- **Compare the rendered page with a native page on the same template before calling it done** when the saved verification preference (clio `core-rules`, "Verification in browser preference") is automatic: `visual-check.md`. On manual, tell the user what to compare (`page-modification-design` principle 8).

### Native appearance

Native components and the template's look; a look from a component's native inputs needs no confirmation, and only the component the task needs changes, never every field of a form: `page-modification-design` principle 2. One chevron per page, with `toggleType` set explicitly: `page-modification-layout`, *Expansion panels on a page*.

### Custom CSS

No-code first; a `styles` object, a `classes` CSS class or an `extraStyles` hook only after telling the user no native option exists, with the upgrade-risk warning and their explicit confirmation: `page-modification-design` principle 3.

## Containers

### Containers for grouping inputs

The container of a field group (a `crt.ExpansionPanel` or the profile island, a grid or a flex inside): clio `get-guidance name=page-modification-containers`, *Containers for a field group*. Panels at full width: `page-modification-layout`, *Expansion panels on a page*.

### Flex vs Grid

`page-modification-containers`, *Flex or grid*.

### Spacing grid

The scale (8, 12, 16, 24 or 32 px), the `gap` and `padding` keywords and what each renders, the 12 and 32 px pixel exception, the field grid, even spacing on one level and the native recipe of islands and template containers: `page-modification-layout`, *Spacing grid*. Measure it with `__vcSpacing()`: *The minimum check* and *Measure spacing* in `visual-check.md`.

- The component types also list `extra-large`, `xxl` and `xxxl`; on 10.3.1281 they rendered no spacing class, and they are off the scale anyway: do not use them.

### New island / card container — standard settings

The island recipe with the properties the page code writes, the collapsible island (the recipe on the `crt.ExpansionPanel` itself) and the plain grid for inputs: `page-modification-layout`, *Islands*. How a panel renders each `padding`, `borderRadius` and `color` value: `get-component-info crt.ExpansionPanel`.

## Placement

### Layout coordinates and container nesting (avoiding gaps)

The column count, rows numbered per container, containers sized to content, the check before saving: clio `get-guidance name=page-modification-containers`, *Grid coordinates*. The insert `index`, counting the template's children, and several inserts into one parent: *Insertion index* there.

### Component alignment

A component among fields aligns with them on both axes, within 2 px on the rendered page: `page-modification-layout`, *Component alignment*.
