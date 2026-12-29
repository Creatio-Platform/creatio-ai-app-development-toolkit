# Visual judgement

How to judge the RENDERED page, and what native Creatio looks like, so that a deviation reads as a defect.

Run it after the structural rules in the clio `page-modification-*` articles and before calling a page done; the audit format and severity model are in `review-checklists.md`.

## What judgement decides

Judgement decides **what goes on the page**: which blocks exist, which one leads, what is grouped with what, what is left out. It never decides **how a component is drawn**.

## The five checks

Run them on the rendered page before showing it or closing a review. Each is pass/fail.

1. **Say it.** State the page's one sentence (*Design principles* in `design-judgement.md`). Cannot say it → that is the defect, not the spacing.
2. **Squint.** Zoom the screenshot out until text is unreadable. What still stands out must answer the sentence (state, amount, stage). Two survivors → competition. None → the user sorts it every time.
3. **Subtract.** Remove an element in your head. Nothing lost → it is decoration; remove it. Applies to islands, widgets, icons, helper lines, colour fills and whole tabs.
4. **Tomorrow.** A tile always red, an indicator that never changes, a chart the same on every record → wallpaper; remove it.
5. **Two readings.** Two users could read a colour or icon differently (a red chip: "lost deal, normal" or "something broke") → wrong colour for that meaning.

## Fragmentation and monotony

Both mean no decision about relative importance was made.

- **Fragmentation**: many small islands or panels of two or three fields, copied from the data model's column list. Fix: regroup into the real business blocks (a dozen panels are usually three), not restyle.
- **Monotony**: identical blocks in a row, such as four islands of one height. Fix: set apart the block that answers the page's question by colour, place (first, or a row or island of its own) or size; the rest recede. On a record page the tiles of one metric row stay one size; a dashboard tile is never widened to fill a row.

See clio `page-modification-fields-and-lists` (*Field layout and order*, *Field groups*), `page-modification-widgets` (*Metric rows*) and `dashboard-and-home-page-layout`.

## Hierarchy and the focal point

Use the quietest lever that works, in this order: position and space, weight, a darker or lighter neutral ink, size, a semantic colour, a filled ground. Colour or a filled tile used where position would do → nothing left for the real exception.

- **De-emphasise to emphasise.** Make the neighbours quieter rather than the main block louder.
- **Space before size.** A block with room around it reads as important at the same size.
- **A caption need not be large.** Position, weight and space make it a caption.
- **Check in greyscale.** Hierarchy gone in greyscale → colour is propping it up.
- **The first screen** and what it must carry: clio `page-modification-design` and `page-modification-layout` (*State is in the first screenful*).

## Proportion, density and grouping

**Fixed plus fluid.** A native record page has one fixed-width side column and one content area that takes the remaining width. Exactly one area absorbs the slack, and the content area must still read at its narrowest, with a right panel open.

- Form beside a chart at equal width, three equal columns of unrelated content, or labels wrapping in a narrow content column → wrong proportions.
- Cannot say in one line why a block is its size and place ("that is the cell it landed in") → nobody decided; decide.

**Grouping, in order of preference.** Space inside a group is smaller than space around it (clio `page-modification-layout`, *Spacing grid*). Then:

1. **Proximity**: related fields adjacent in one grid.
2. **A shared surface**: fields inside one island, no border of their own.
3. **A titled expansion panel or divider**: when the block needs a caption, folding, or a clear edge.
4. **A separate island**: when the block is a separate thing in the side column or on the page background (a related record's profile, a metric). A related list or field group on a tab takes step 3, a plain panel.

Each step down adds noise; take the last one last. **Containers follow content**: an island with four fields is not stretched to match one with twelve; a related list ends where its rows end.

## Whitespace: decision or hole

- **A decision** separates groups, gives the focal block room, holds a readable measure, or leaves room for runtime content (a list that fills, a panel that expands).
- **A hole** is layout residue: an island stretched to a cell it did not need, a group with one field, a blank third widget cell, a side column ending a few fields in beside a long content area.

**Test:** say what the empty region is for. "Room around the stage bar" passes; "where the column ran out" is a hole. Fix the structure, not with filler.

The record page's side column is the exception: its balance is a layout rule, never a judgement call (clio `page-modification-layout`, *Balance the page*).

## Restraint: surfaces, borders and elevation

- **A border or a tone step, never both, never with a shadow.** A native island stands apart by its white surface on the page ground; never add your own line (clio `page-modification-design` principle 2).
- **Space before borders.** Delete a border and fix the spacing before adding one.
- **Shadow only on what floats**: menus, dropdowns, popovers, dialogs, dragged items. A resting island, panel or widget has none.
- **Two or three surface levels**: page ground, island, floating layers. A tinted box inside an island inside a panel → remove a level.
- **Icons with jobs**: the platform's icon family, where the native component carries one or a glyph beats a word. One per caption for decoration → remove.
- **No gradients** unless the theme ships them.

Island appearance: copy it from the stand's page that sets the convention (*Match existing styles* in `stand-and-components.md`), else a shipped page on the same template (clio `page-modification-layout`, *Islands*).

## The colour budget and colour roles

**Most of the page is neutral; colour sits on the data (default).** Native working pages carry a few percent of coloured pixels. Colour goes on:

- **data components that carry it natively:** the stage bar; status chips by meaning (clio `page-modification-fields-and-lists`, *Lookups*); metric tiles, with colours from clio `widget-color-and-icon` and the attention colour on a problem metric (clio `page-modification-widgets`, *Placement*); chart series; a `crt.Label` that carries a status;
- **the primary action, the one coloured second action of the same decision, and interactive affordance** (links, selection; clio `page-modification-actions`, *Primary and coloured buttons in any context*).

Red and amber go only on what needs action; what is fine never borrows them.

Never coloured: list rows and headers; group captions, island headers, decorative icons, accent bars; a background without a nameable role and a pair that passes *Contrast rules* in `accessibility-and-colors.md`.

**One nameable role per colour**, the same on every page of the app. Cannot name it → the element needs no colour. Amber means two things in two places → it means neither. Status scale: clio `lookup-colors`; contrast: *Contrast rules* in `accessibility-and-colors.md`.

**Business status is not system feedback.**

| | business status | system feedback |
|---|---|---|
| describes | the state of a record | the result of an action |
| lives | in the data, until the record changes | for seconds, or until dismissed |
| shown as | a stage, a chip, a field value | a message, a notification, inline validation |
| examples | Overdue, Approved, Lost | Saved, Could not connect, 3 records failed |

A "Lost" or "Rejected" that is a normal process outcome styled as an error → make it quiet; users learn to panic at red, then ignore it. System feedback may be louder because it is transient.

**Emphasis is not severity.** Where a message component has several emphasis levels of one hue (`get-component-info`), hue and icon carry severity and the level carries loudness. The loudest level appears at most once per page.

**Selection is not an alarm.** A selected tile or filter must not look like a warning; two filled tiles in unrelated hues read as two alarms.

**Some colours are data.** Stage, priority and tag colours live on lookup records, so a chip may show a colour in no theme palette. Check the lookup before calling it drift; stage colour choice: *Progress bars* in `accessibility-and-colors.md`.

## Typography relationships

The font is Montserrat; sizes and weights come from the theme presets: Headline 1–4, Body, Caption. Judgement owns the relationships:

- **Labels recede, values lead.** Label grey and smaller, value darker. Two equal lines → wrong.
- **The page title is the largest text, and it is not large.** A working page is not a landing page.
- **A group caption differs from body text by weight before size.**
- **Metadata** (created by, modified on, ids) sits a step down in contrast and size and still meets *Contrast rules* (`accessibility-and-colors.md`).
- **At most one headline figure per page.**
- **Few styles, each with a job.** A style used once on the rendered page is usually a mistake.
- **Secondary text is a lighter colour, not a thinner weight.** Thin small type fails contrast.
- **"It looks heavier" is usually tracking or colour.** Compare with the native element first; a custom weight or letter-spacing is custom CSS.

## The state matrix

Native components draw most states; the page sets the state and gives it words.

| state | the question it answers | check on the page |
|---|---|---|
| default | what is this | the label is the application's own noun |
| hover | can I click it | never the only carrier of information |
| focus | where am I on the keyboard | visible, never suppressed |
| selected | is this the one I chose | survives scrolling; visible without hover |
| disabled | why can't I use this | legible; the reason is discoverable |
| read-only | is this just information | differs from disabled; the value stays in full ink |
| loading | is it working | the platform's loading state, not a blank island |
| empty | is it broken or just empty | says which of the four empty states it is |
| error | what went wrong and what now | in words next to the problem, not only red |

**Read-only is not disabled.** Read-only keeps full-ink value plus a lock; disabled greys the value. A read-only field styled as disabled → users hunt for a permission problem that does not exist.

Empty and failed-state wording: *Empty states* and *Errors: prevention, then recovery* in `ux-writing.md`.

## What native Creatio looks like

Measured on running pages (computed styles and geometry). Not values to type in; a deviation reads as a defect. Confirm against a shipped page of the same kind on the target environment. A stand's own style convention wins (*Match existing styles* in `stand-and-components.md`).

**Islands and the page ground**

- White islands on the page ground, set apart by the ground between them. Whether a container also has a hairline border depends on the template: measure the native page (`visual-check.md`, *Compare computed styles with the reference*).
- Channels between islands and at the page edge are equal; the header sits on the same plate.
- The ground is the page showing through, never a painted band; a custom grey band reads as foreign.
- Radius: islands medium; buttons, inputs, navigation tiles small; chips fully rounded. Radius, border or shadow differing from the native island in the same place → defect.

**Fields**

- A resting input has a **dotted** underline; hover, focus and validation make it solid (focus in the link colour, validation in the error colour with the message beneath).
- An empty value line keeps its height.
- Labels grey and quieter than values; placeholders lighter grey.
- A long text such as Description is one full-width field.
- Read-only: dotted rule, full-ink value, lock.

**Chips, tabs, panels, tooltips**

- A status or tag chip is a pale tint with dark text of the same hue, from the value's stored colour (clio `get-guidance name=lookup-colors`); white text on a solid fill is not native.
- Tab strip: active label in ink with an accent underline on the strip's rule; inactive labels in the link colour.
- Expansion panel header: small chevron, caption, standard bare icons (search, more, add); a list's own action is a Plain button among them (clio `page-modification-actions`, *Actions in a panel header*).
- Tooltip: dark ground, white text.

**Stage bar and page kinds**

- Stage bar: reached stages in the stage's lookup colour with white text; unreached stages neutral grey. Stage bar versus stepper: *Stage bar is not a stepper* in `page-patterns.md`.
- A record page has three native shapes: a form with a side column; a full page with its own right-side panel; a person-style page with no left column and no stage bar. Section pages and shell panels: *Section list page (list report)* and *Workspace and multi-pane screens* in `page-patterns.md`.

## The tells of generated work

Seen on the page → native fix:

- **A welcome line or explanatory sentence as the title** → a noun title (the primary display value).
- **An indicator per field repeating the field's value** → label and value in the field; analytics only where they answer the page's question.
- **Demo records named "Test 1" with totals that do not add up** → plausible data whose totals add up from their rows.

## Seeing what is really on the page

Structure (`get-page`, page validation, the accessibility tree) finds structural defects. Craft defects (a radius a step off, a leftover border, a label a shade too dark) show only side by side with a shipped page of the same kind; compare before calling anything finished.

- **A style name is not a colour.** "primary", "interaction" or "accent" can resolve to a near-white tint that hides text. Render and look; a variant named for a state may change the ground, a marker or the ink, so read which.
- **Words too:** copy pointing at a moved block: *Copy that depends on what sits beside it* in `ux-writing.md`. Labels that narrate: clio `page-modification-labels-and-text`, *Terminology*.
- **One page kind passing says nothing about another.** Check each changed kind (record, section, mini page, stepper) on the stand that will be used.
