# Visual check of the rendered page

Use this reference to check a built or edited Freedom UI page in the browser for visual defects that no rule names: a border the native page does not draw, a padding one step off, a caption cut by its container, a tab marker a pixel off its rule. The checklists in `review-checklists.md` catch what is written down; this file catches what is not, by comparing the rendered page with a native Creatio page on the same template and by measuring instead of looking. The helpers in `../scripts/visual-check.js` read the page without changing it and run in the browser tool's JavaScript execution (for example `javascript_tool`); browser surfaces name their tools differently, so the tool names are examples.

## Measure, do not eyeball

Three facts decide how a rendered page is checked:

- **A screenshot finds the big surfaces; a measurement and a difference overlay find the craft.** A full-page look catches a missing island or a page that reads as one flat sheet, not letter-spacing, a marker off its rule, a radius one step too large, or a hairline present on one page and absent on the other.
- **Clipping hides overflow, and a screenshot confirms the lie.** Content wider than its container looks perfect when an ancestor clips it. Overflow is a measurement (`scrollWidth` against `clientWidth`), never a look.
- **A measurement is evidence, not a target.** Values the helpers print (pixels, `rgb()` colours) describe what the native page renders. Never type them into a page body: the fix is the component's native input or the removal of a custom style (clio `page-modification-design` principle 3).

## The minimum check (pass/fail, after every built page)

Run these five on every page you build or change, before calling it done, as the saved verification preference says (*Core rules* in `SKILL.md`); each is a measurement or a look with a result to report. The criteria come from `get-guidance name=page-modification-layout` (balance, islands, spacing grid, alignment) and the files of this skill; this section is how to measure them.

1. **Style census** against a native reference on the same template, and against the stand page a followed convention came from — *Choose the native reference*, *Compare computed styles with the reference*.
2. **Overflow** at the check window (*Terms* in `SKILL.md`), and again with a right panel open — *Measure overflow and clipping*. Every check of the rendered page runs at this width (`window.innerWidth` 1440–1600, never 1920 px; `window.innerHeight` 780–880): cut values and headers, horizontal scroll, list fill, metric titles on one line, the first screen. A page that fits only a wider window fails; size columns, tiles and titles so values stay whole, and scroll a list sideways only as the last resort, values whole (clio `page-modification-fields-and-lists`, *List columns*).
   - **Get the width** by resizing the browser window (`resize_window` or its equivalent) and confirming `window.innerWidth` before measuring; CSS `zoom`, a page scale or a narrowed container do not count. **Cannot resize** → the width line is *Not checked* with the reason.
3. **Zoomed crops of each island**, its header and its button row, next to the same crops of the reference — *Inspect zoomed crops*.
4. **Holes and empty width**, looked for on the screenshot of each tab, in every state a rule changes; a defect your own screenshot shows is a defect, even when no measurement flags it. Look for:
   - a gap or empty grid row left by a hidden field — put a record in each state a rule hides or shows (clio `page-modification-containers`, *Flex or grid*);
   - an empty cell with filled cells after it, or a conditional field alone in its row while its partner sits elsewhere (clio `page-modification-fields-and-lists`, *Field layout and order*);
   - a list whose columns stop short of its panel (read it with `__vcListFill()`, not by eye), or a record-page field group whose values use less than half of its row (clio `page-modification-fields-and-lists`, *List columns*, *Field layout and order*);
   - a label or value wrapped where the column could hold it on one line (field label, timer, chip); an island, group or panel with one field (clio `page-modification-fields-and-lists`, *Field groups*); a timer on an empty date.
5. **Spacing on the grid**, measured with `__vcSpacing()` (*Measure spacing*): every gap and padding of a container you added is a step of the scale, and every island you added has the padding of its recipe (clio `page-modification-layout`, *Spacing grid*; `page-modification-layout`, *Islands*). A line for a tab or template container you did not add or change is noted, not fixed.

Run them on every tab of the page, not only the first one: lists and charts sit on the other tabs. Opening the page to see that its data loaded is not this check.

The check ends with this block, and your answer for the page starts with it (pass/fail): copy it and fill every line, one line per tab, numbers measured, not estimated. Checking in your own way and describing it in prose does not replace the block.

After the measurements on a tab, run `__vcReport('<tab>')`: it prints the block with the measured lines filled from what the helpers stored (window width, cuts, clipped containers, scrolling elements, list fill, spacing, census) and a warning when a measurement was taken at the wrong width, not at all, or is the one already reported for another tab; paste it and fill every `<look>` field from the screenshots.

```text
Minimum check — <page>, reference <schema name>, window.innerWidth <1440–1600>, height <780–880>; right panel open: <same | differences>
<Tab>: cut values/headers <n> (<where>); clipped <n> (<where>); lists that scroll sideways <none | names and hidden columns>;
       list fill <all fill | names and empty px from __vcListFill>; panel toolbar buttons <width px each>;
       spacing <on the scale, islands on the recipe | containers off the scale or islands off the recipe, from __vcSpacing>;
       holes <none | where>; rule-driven states looked at <all | which not>; wrapped labels/values <none | which>;
       chips <every value coloured by meaning | values with no colour or off their meaning>; panel chevrons <one style | styles found>;
       metric row <tiles equal width yes/no; titles on one line yes/no; values level yes/no>;
       chart heights <px each; where: open on the tab | in a panel | Analytics tab>; legends <none | which>; components among fields aligned <yes | which and offset px>;
       first-screen: <what the first screen shows, left and right>
Style census: <n> differences from the reference (<components>)
Crops compared: <islands>
Not checked: <what and why>
```

Then add to the report: the reference (schema name, template, how it was opened); each instrument, ran or not, with the reason when not (census with or without inner elements, crops and their regions, overflow widths and panel states, overlay components, any deep review); findings as numbered issues in *Pixel review format* in `review-checklists.md`. "Looks native" with no method behind it is not a result. **A verdict follows its own report (pass/fail):** a *pass* next to a line that names a cut value, a hole or a scroll the report does not justify is a fail, and *OK* without the measured lines is no check.

The difference overlay is the next step when a crop pair leaves a difference unclear. Deep review (blind critic, design loop, multi-seat board) runs only on request or for a hero block → `deep-review.md`. Inside a migration build task, the browser budget of that skill's build brief governs how often the browser opens; run the minimum check in the review pass, reusing the page that is already open.

## Choose the native reference

The reference is a shipped Creatio page of the same kind, on the **same template** as the page under review. A page on another template is not a reference: its containers, gutters and header differ by design.

1. Read the page under review with `get-page` and note its template (the parent schema) and the containers it inherits.
2. Resolve the templates with `list-page-templates` and pick a shipped page built on the same one (for a side-profile record page, for example the Accounts or Contacts form page where the product ships them). Read its structure with `get-page`: which containers it uses and which properties it sets on them.
3. Open both pages in the browser in the same state: the same window size, the navigation panel and the right panels in the same state (collapsed or open), a record filled to a comparable degree, the same tab selected. A difference in state shows up as a difference in pixels.

Every page kind takes a shipped page of the same kind: a record page on the same template, a section list page, a dashboard page. A mini page is compared with a shipped mini page opened from a related list's add action, a dialog with a native dialog of the same size, a home page with a shipped home page of the same workplace type. A stepper page with no shipped step-by-step page in the environment is compared component by component against the defaults from `get-component-info`.

When the plan follows a stand convention (*Match existing styles* in `stand-and-components.md`), run the census a second time against the stand's page that convention came from; its lines tell a convention you followed from a defect.

When no shipped page of the kind exists, do not substitute another page of ours: a page of ours is the thing being checked, not the bar. Say the reference comparison was not run and why.

## Read the DOM as the component map

Freedom UI renders as custom elements whose tag is the component's name: `crt-flex`, `crt-grid`, `crt-expansion-panel`, `crt-tab-panel-container`, `crt-button`, `crt-label`, `crt-data-grid`. When a screenshot leaves it unclear what a box is, read its tag.

- **`element-name` is the bridge to the page body.** A rendered component carries the name the page body gives it in its `element-name` attribute (`SideAreaProfileContainer`, `MainHeader`, the names of your own inserts). A finding on the rendered page therefore maps straight to the node in `get-page` that causes it.
- **Container intent is in the class.** Classes such as `container-gap-small`, `container-gap-medium`, `fit-content` and `stretch` show which native setting produced a spacing.
- **The page body sits under `crt-navigation-schema-outlet`; an open dialog sits in `.cdk-overlay-container`.** The shell (toolbar, navigation panel, right panels) is outside both and is identical on any two pages of one site, so the helpers below skip it.
- **Read geometry with `getBoundingClientRect`, never from screenshot pixels.** The browser pane scales the viewport, and a fractional device-pixel ratio can make a native hairline compute as a fraction of a CSS pixel.

## Install the visual-check helpers

Paste the content of `../scripts/visual-check.js` into the browser's JavaScript tool (for example `javascript_tool`) once in the open Creatio tab. It defines `__vcCensus`, `__vcOverflow`, `__vcListFill`, `__vcSpacing`, `__vcButtons`, `__vcReport`, `__vcRects`, `__vcOverlay` and `__vcOverlayOff` on `window`, keeps full results in `window.__visualCheck`, and returns the list of installed helpers; it changes nothing on the page except the temporary frame `__vcOverlay` adds. The functions survive an in-app route change (clicking through, or setting `location.hash`), so open the reference and the page under review by route in the same tab; a reload or a typed URL discards them, and then the script is pasted again.

Output is paged at twelve lines because browser tools cut long results; read the rest with the `slice(12)` expression the output prints.

## Compare computed styles with the reference

The style census lists, for every component that carries an `element-name`, the computed border, border radius, box shadow, background, padding and gap, and compares the two pages by **signature**: component tag + property + value. Element names are ignored in the comparison, so two native pages on the same template compare clean, and every line that does appear is a real difference in how a kind of component is drawn.

1. Install the helpers (previous section) on the reference page and run `__vcCensus('reference')`. Read the table once: it is the native vocabulary of this template — which containers are cards, which carry a hairline, which only space their children.
2. Open the page under review by in-app route and run `__vcCensus('ours')`. It prints the difference:
   - **`+` lines — only in ours.** Each is a finding: a border, shadow, radius, background or spacing the native page never draws on that kind of component. Remove it (set the component's native input back, drop the `styles`/`classes`/`extraStyles` that carry it) or justify it as a deliberate, confirmed decision under clio `page-modification-design` principle 3. The names after `<-` are the page-body elements to fix; find them in `get-page`. A `+` line that matches a stand convention named in the plan (*Match existing styles* in `stand-and-components.md`) is expected, not a finding: list it as such, with the stand page it came from.
   - **`-` lines — only in the reference.** Native styling ours lacks: typically a side-column block holding content on the page background with no card (see the island item in `review-checklists.md` → *Layout and structure*). Every panel's host draws the base colour with its radius on its own, so a missing radius on a panel is never fixed with a `borderRadius` keyword: that adds a 1 px inner border, a `+` line. Check whether ours has a component of that kind at all before calling it a defect; a page without related lists legitimately lacks the panel lines.
3. When a component's look comes from its inner parts (an expansion panel's header row, a data grid's header), rerun both sides with `__vcCensus('reference', true)` and `__vcCensus('ours', true)`; inner elements are then listed under `<tag> > <inner tag>`.
4. Fix through the page body, never by copying a printed value: compare the offending node's properties in `get-page` with the reference node's properties and with `get-component-info`, and change the property that differs.

A component the census does not list has no `element-name` or is not visible; scroll it into view or open the tab that holds it and run the census again.

## Inspect zoomed crops

A full-page screenshot is downscaled, and loses exactly what this check is for: one-pixel lines, dotted field underlines, small radii, focus rings, a marker on or off its rule. Judge those on crops only.

1. Take one screenshot and note its coordinate-frame width (the tool reports it).
2. Run `__vcRects(<that width>)`. It prints a zoom region for every visible island, card, expansion panel and tab container, already converted from CSS pixels into the screenshot's frame.
3. Zoom (for example `computer` → `zoom` with the printed region) on each island, each group or panel header, the tab strip, the page header, and the footer or button row of each island. Scroll and repeat for the parts below the fold; regions are printed for the visible part only.
4. Zoom the same region on the reference at the same scale and compare the two crops. Name a difference in numbers where it is a number (measured with `getBoundingClientRect` or the census, not by eye), and as a role or relationship where it is a colour. A crop pair is also how a finding is reported (*Pixel review format* in `review-checklists.md`).

## Measure overflow and clipping

1. On the reference run `__vcOverflow('reference')`; on the page under review run `__vcOverflow('ours')`.
2. Native pages overflow in their own ways (a tab strip that clips vertically, a grid caption a few pixels wider than its cell), so for ours the helper lists **every ellipsis cut** and **other overflow kinds only where the reference has none** on that component type. `__vcReport` still names every element of ours that scrolls sideways, also where the reference scrolls the same way: each list that scrolls is named in the report.
3. Each line names the component (`element-name`), the inner element, how much shows against how much exists, and the start of its text. Findings: a caption or value cut by an ellipsis where the native page shows it whole, a cut button label, a container that clips its children, a horizontal scrollbar inside an island or field group. In a related list or section list a cut value or header is a finding, and so is a last column cut by the panel edge without a scroll to reach it; a list that scrolls sideways with its values whole is not a cut, and the report names it with its hidden columns (sizing: step 2 of the minimum check).
4. **Lists that do not fill their width.** Run `__vcListFill()`. A list whose columns stop short of its width renders a filler column between the last data column and the toolbar column; the helper prints its width per list and marks `EMPTY WIDTH` when it takes over 10% of the list. That is a finding under clio `page-modification-fields-and-lists`, *List columns*, which also says how to fix it.
5. **A metric value that may be cut (pass/fail on the rendered page).** Check each metric value with `__vcOverflow` after every step of *A metric value is never cut* in clio `page-modification-widgets`; a value cut by an ellipsis where the native page shows it whole is a finding.
6. Rerun after every width change, because overflow appears at a width, not on a page: with a right panel open and with the navigation panel expanded, each at the check width (step 2 of the minimum check; reload by in-app route, run again). Raise `MIN` (the second argument, in CSS pixels) only to silence sub-glyph noise, never to make a real cut disappear.
7. **Lookup chips.** After colouring a lookup (clio `lookup-colors`), confirm the chips render on the page and in a list, and run the rendered contrast check of *Non-text contrast, placeholders, and disabled controls* in `accessibility-and-colors.md`.

## Measure spacing

Spacing one step off the grid does not show in a screenshot. Measure it.

1. On the page under review run `__vcSpacing()`. It reads the computed padding and gaps of every named layout container (a tag ending in `-container`) and of every `crt-expansion-panel`, since a collapsible island in the side column is the panel itself; on a panel it reads the first inner element, which carries the panel's padding and colour, and it counts the panel as a card only where the panel's own white differs from what it sits on (the grey side column, not a white tab). A panel on a tab (a field group, a related list) is not an island: the host already draws its card. Components' own inner spacing is left to the platform.
2. `OFF SCALE` lines name a container with a gap or padding that is not 0, 8, 12, 16, 24 or 32 px. `OFF RECIPE` lines name a card (a container or panel with a background, a border or a radius) whose padding is not the island recipe, 16 px top and bottom and 24 px left and right (clio `page-modification-layout`, *Islands*); pass another recipe as `__vcSpacing([top, right, bottom, left])` when the stand's convention measures otherwise. `PANEL BORDER` lines name a panel on a tab whose inner element draws a border, a radius or a background that shows against its card: a `borderRadius` keyword on it adds a 1 px border inside the host's card that native tab panels do not have. Drop the keyword, the `color` and the island padding unless the reference panel in the same place draws them; a side-column island keeps its recipe.
3. Fix a finding through the container's `gap` and `padding` keywords (clio `page-modification-layout`, *Spacing grid*), never by typing the measured pixels. Run it on every tab and again after every fix.
4. **Button heights.** Run `__vcButtons()` on every tab. It groups the named buttons by row and prints `UNEVEN BUTTONS` with each height where one row mixes heights: a button you added at another size than its neighbours (clio `page-modification-actions`, *How a button stands*). Give your button the neighbour's `size`, or none where the neighbour has none, never a height in pixels.

## Overlay the reference in difference mode

Laying one rendering on top of the other in *difference* blend turns identical pixels black and leaves only the differences lit: tracking that makes a tab strip drift, a marker two pixels off its rule, an inner padding one step off. Use it on comparable components — the same template container on both pages (page header, side profile container, tab strip), or the same component kind passed by name on each side — and judge the chrome (edges, corners, header rows, spacing), not the text, which differs between records anyway.

1. On the page under review, with the helpers installed, run `await __vcOverlay('<full URL of the reference page, same site>', '<element-name in ours>', '<element-name in the reference>')` (the third argument defaults to the second). The reference loads in a temporary same-origin frame laid over the page and shifted so the two components align.
2. Zoom on the component (its box is printed in CSS pixels; take the region from `__vcRects` or scale the box by the screenshot ratio). Black is identical; anything lit differs.
3. Name each lit difference, measure it on both pages, and report it as a crop pair.
4. Remove the frame with `__vcOverlayOff()` before doing anything else on the page.

If the helper answers `frame refused`, the site does not allow same-origin framing; fall back to crop pairs at the same scale and the census.

## What these checks cannot see

Say so in the report under *Not checked*; the eye still matters:

- **Whether it is the right page** (composition, balance, fill order, template fit) → `review-checklists.md`, `design-judgement.md`, clio `page-modification-*`. **Relationships between parts** — radii nesting badly, two native greys wrong together, a colour role reused for another meaning. **Choice of content** — wrong icon or image, an accurate but unclear label, valid but implausible data.
- **States not on screen** (hover, focus, disabled, read-only, empty, error, loading) unless you put the page in that state and rerun; **other contexts** (themes, languages with longer captions, widths and panel states not measured); **components outside the census** (no `element-name`, inner styling without the inner run).

Look at the whole page at full resolution at least once, the way a user meets it, after the measurements.
