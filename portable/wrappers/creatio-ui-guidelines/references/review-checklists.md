# Review checklists and audit output

Use this reference for audits, acceptance criteria and the final check of a built page: the checks, the audit format, the severity model and the verdict file. The rules themselves live where each item points.

## Quick audit checklist

Each item is a yes/no check, then its ID, how it is checked and where its rule lives; an item without a pointer is its own home. A "no" is a finding. IDs are stable: a new item takes the next free number in its section, and a removed ID is not reused.

- **`[tool]`**: decided from the `get-page` bundle, the entity schema or another tool's output.
- **`[render]`**: needs the rendered page: a screenshot, the DOM or accessibility tree, a measurement (`visual-check.md`).
- **`[judgement]`**: needs reasoning about the user's task.

### Review method

- [ ] The review rests on the rendered page (screenshot, live DOM or accessibility tree), not only on the schema. **R-01** `[render]` (*Measure, do not eyeball* in `visual-check.md`)
- [ ] The user's fill scenario was walked on the render before the schema was read. **R-02** `[render]`
- [ ] No finding was dropped for looking intentional or temporary, such as a demo placeholder. **R-03** `[judgement]`
- [ ] The render was measured against a native page on the same template, and skipped measurements are named. **R-04** `[render]` (*Choose the native reference* in `visual-check.md`)

### Think like a user

- [ ] Field and section order follows how the user fills the page: required first, dependencies before dependents. **U-01** `[judgement]` (clio `page-modification-fields-and-lists`, *Field layout and order*; *Sort fields into critical, secondary and contextual* in `design-judgement.md`)
- [ ] What the user needs on most visits is the most prominent: header, profile island, first tab. **U-02** `[judgement]` (*Where information goes* in `design-judgement.md`)
- [ ] Nothing forces recall or avoidable effort: re-typing, hunting for a field, unexplained values. **U-03** `[judgement]`
- [ ] Mistakes are prevented up front (hints, defaults, validation, constrained inputs), not only caught after save. **U-04** `[judgement]` (*Errors: prevention, then recovery* in `ux-writing.md`)

### Scenario and consistency

- [ ] The main user role and task are clear, and the page answers one named question. **S-01** `[judgement]` (*State the page's one question* in `design-judgement.md`)
- [ ] The page follows the analogous Creatio pattern where one exists. **S-02** `[judgement]` (*Before you pick a pattern* in `page-patterns.md`)
- [ ] A new user understands the page without explanation from the project team. **S-03** `[judgement]`

### Navigation and object setup

- [ ] The section has a unique icon that stays recognisable in collapsed navigation. **N-01** `[render]`
- [ ] The primary display column is text, required, unique where possible, and auto-composed from key fields when derivable, still editable. **N-03** `[tool]` (a data-model rule, not a page rule: the `creatio-schema-naming` skill, *Primary display column*)
- [ ] The primary display value reads well in the page title, lookups, lists and record links. **N-04** `[judgement]`

### Layout and structure

- [ ] The page uses the template its composition needs (`list-page-templates`); a record with stages uses the progress-bar template, not a hand-placed bar, and keeps it while its DCM case is not set up yet. **L-01** `[tool]` (clio `page-creation`, *Choosing the page template before creation*)
- [ ] The header's first row holds the content buttons, then the page buttons; their limits: B-19. **L-02** `[render]` (clio `page-modification-actions`, *The record page header*)
- [ ] A record page whose areas take more than about two screens of scrolling to reach is split into tabs and groups. **L-03** `[render]` (clio `page-modification-layout`, *What the page must do*)
- [ ] The tab row starts on the first screen. **L-55** `[render]`
- [ ] The first tab of a record page holds the critical and secondary field groups, with at most one chart; each chart sits on the tab whose data it explains; *Details*, last, holds only contextual fields; no field shows twice on the page. **L-64** `[render]` (*Tabs, sections or separate pages* in `design-judgement.md`)
- [ ] The tabs fit the check window, or are folded or merged until they do; their captions stay neutral (`tabTitleColor: "label-500"`), only the active tab coloured. **L-65** `[render]` (*Tabs, sections or separate pages* in `design-judgement.md`)
- [ ] Every field group has a clear name: no lone-field container, no group titled like its only field; a tab's single group is named by the tab instead (L-42). **L-04** `[render]` (clio `page-modification-fields-and-lists`, *Field groups*)
- [ ] No group or panel caption repeats the name of the tab it sits on; a tab holding one group shows no group caption. **L-42** `[tool]` (clio `page-modification-fields-and-lists`, *Field groups*)
- [ ] No tab holds one related list and nothing else; that list is a panel on the tab it belongs with. **L-49** `[tool]` (*Tabs, sections or separate pages* in `design-judgement.md`)
- [ ] Fields are grouped by business meaning, related fields side by side. **L-05** `[judgement]` (clio `page-modification-fields-and-lists`, *Field groups*)
- [ ] The profile island and first tab carry the record's who, what, when and status, not just Name. **L-06** `[judgement]` (clio `page-modification-fields-and-lists`, *Field layout and order*, *Field groups*)
- [ ] Every 1:M child object in the plan is a related list on the parent page; lookups are not related lists. **L-07** `[tool]` (clio `page-modification-fields-and-lists`, *Related lists*)
- [ ] Each related list has inline adding and editing on, and + Add opens a registered page; exceptions are named in the plan. **L-08** `[tool]` (clio `page-modification-fields-and-lists`, *Related lists*)
- [ ] Every related list is the Expanded list composite, matching `get-component-info composite='Expanded list'` and `get-guidance name=related-list`. **L-09** `[tool]` (clio `page-modification-fields-and-lists`, *Related lists*)
- [ ] Each list panel takes the stand's panel settings, else looks like the one the Designer drops. **L-10** `[render]` (clio `page-modification-fields-and-lists`, *Related lists*)
- [ ] Left and right columns are balanced. **L-11** `[render]` (clio `page-modification-layout`, *Balance the page*)
- [ ] The side column's island order and collapsing follow their rules. **L-38** `[render]` (clio `page-modification-layout`, *Balance the page*; clio `page-modification-widgets`, *Placement*)
- [ ] The profile block and every extra block of the side column (metrics, a related profile) sit in a card island (white, rounded, padded), never on bare background. A field group or related list on a tab is a `crt.ExpansionPanel` with no `borderRadius`, `color` or island padding, since the panel host already draws its card, unless the native reference draws them. **L-12** `[render]` (clio `page-modification-layout`, *Islands*)
- [ ] A stepper page has indicator and stepper in separate islands, indicator on top, one navigation button set, an instruction header per step. **L-13** `[render]`
- [ ] Standard record fields use two columns; one- and two-column mixes keep the reading flow. **L-14** `[render]` (clio `page-modification-fields-and-lists`, *Field layout and order*; clio `page-modification-layout`, *Islands*)
- [ ] Each container's column count was read, not assumed to be 12; every `column` and `colSpan` fits it. **L-15** `[tool]` (clio `page-modification-containers`, *Grid coordinates*, *Insertion index*)
- [ ] No layout gaps: no skipped row indices, no fixed `rows` count or oversized `rowSpan`. **L-16** `[tool]` (clio `page-modification-containers`, *Grid coordinates*, *Insertion index*)
- [ ] Every field's `parentName` is its intended group, with coordinates local to that container. **L-17** `[tool]` (clio `page-modification-containers`, *Grid coordinates*, *Insertion index*)
- [ ] Every insert's `index` counts the parent's existing children, the template's included (its node in `get-page`); grid order follows row, then column. **L-18** `[tool]` (clio `page-modification-containers`, *Grid coordinates*, *Insertion index*)
- [ ] Expansion panels are full width and stacked vertically, never side by side or with a partial `colSpan`. **L-19** `[tool]` (clio `page-modification-layout`, *Expansion panels on a page*)
- [ ] A read-only detail changes no record from any control; on a `crt.DataGrid` its row menu keeps Open alone (`get-component-info crt.DataGrid`). **L-20** `[tool]` (clio `page-modification-fields-and-lists`, *Read-only detail*)
- [ ] Side-column metrics, on a page that has them, are tiles sized and arranged per the guide (two or three stacked, or four in two rows of two), whole on the first screen. **L-21** `[render]` (clio `page-modification-widgets`, *Side column*; `get-component-info crt.IndicatorWidget`)
- [ ] The side-column metrics block takes at most a third of the first screen. **L-39** `[render]` (clio `page-modification-widgets`, *Placement*)
- [ ] A chart standing on a data tab sits above the data it sums up and within the guide's height, so that data starts on the first screen; a chart is no higher than its bars and labels need and ends level with the block beside it; one of eight or fewer without a time axis takes at most half the tab; a count axis shows whole numbers, each once. **L-22** `[render]` (clio `page-modification-widgets`, *Charts on a data tab*)
- [ ] Each measure a comparison chart names is its own series with its own data, read against a legend. **L-35** `[tool]` (clio `page-modification-widgets`, *Charts on a data tab*)
- [ ] A chart that needs its legend and more than 6 rows is in its own expansion panel on its data tab. **L-36** `[tool]` (clio `page-modification-widgets`, *Charts on a data tab*)
- [ ] An Analytics tab exists only where the guide allows one, and then holds all the charts. **L-37** `[tool]` (clio `page-modification-widgets`, *Charts on a data tab*)
- [ ] Every chart answers a named question: every measure has data, values differ, numbers are formatted, status colours follow meaning. **L-23** `[render]` (clio `page-modification-widgets`, *Charts on a data tab*; clio `widget-color-and-icon`, *Color*; *Which chart* in `design-judgement.md`)
- [ ] A problem metric (overdue, failed) takes the negative or attention colour from clio's `widget-color-and-icon`; neutral metrics never take it. **L-24** `[tool]` (clio `widget-color-and-icon`, *Color*)
- [ ] A timer, badge or button among fields aligns with them on both axes. **L-25** `[render]` (clio `page-modification-layout`, *Component alignment*)
- [ ] Every list's values, column headers and title are whole at the check window (about 1470 px wide) with its demo data and the panels closed, and its columns fill its width (`__vcListFill`); columns squeezed until values cut fail. **L-26** `[render]` (clio `page-modification-fields-and-lists`, *List columns*)
- [ ] A list scrolls sideways only as the last resort, after its least needed columns were moved to the column settings, with its hidden columns named in the report and never the record's name or status; a list shows six to eight columns. **L-56** `[render]` (clio `page-modification-fields-and-lists`, *List columns*)
- [ ] Every list has a default sort the brief names, and its header shows the sort arrow. **L-60** `[render]` (clio `related-list`, *Default sort*; `page-modification-overview`, the section list's `sortingConfig`)
- [ ] The metric tiles of a row share one build and anatomy: labels alike, values alike, the value and its icon in one colour by meaning that stays at zero, a tile about a related record opens it. Every number is an indicator widget; a composed tile shows a date, a timer, a status or a related record, with no converter or handler written for it. **L-61** `[render]` (`design-judgement.md`, *Design the metrics first*; clio `page-modification-metric-tiles`, *Composed metric tile*)
- [ ] A record page's metrics stand in the one place its brief names with a reason: one row of three or four tiles above the tabs, or an island in the side column; never in both, never inside a tab. They hold the number that answers the page's question; a page without such a number has no metrics. **L-63** `[render]` (*Where the metrics stand* in `design-judgement.md`)
- [ ] A metric row of indicators over dated data (dated data: *Design the metrics first* in `design-judgement.md`) shows a comparison; a composed row names in the brief the date, timer, status or related record each tile shows. **L-67** `[render]` (*Design the metrics first* in `design-judgement.md`; clio `page-modification-metric-tiles`, *Comparison chip*)
- [ ] Strong colour sits on small marks only; chart bars are a medium tone; one meaning keeps one colour and icon across the app. **L-62** `[render]` (`design-judgement.md`, *Colour or not*; clio `widget-color-and-icon`)
- [ ] On a list page, custom filters sit before `SearchFilter` in `LeftFilterContainerInner`, actions in `ActionButtonsContainer`, analytics in the Dashboard component. **L-27** `[tool]` (clio `page-modification-containers`, *List page slots*)
- [ ] **Style parity:** added components' props (colour, padding, radius, gap, `toggleType`, `labelPosition`, chart style) match the stand's existing pages, else the style values of `page-modification-layout` and this skill. **L-28** `[tool]` (clio `page-modification-layout`, *Precedence*)
- [ ] Spacing fits the content: inputs have column but no row spacing, widgets proportional spacing, never zero; no island has an empty band that fewer grid rows would remove (`__vcFill` points to it), and every row of islands spans the full width. **L-29** `[render]` (clio `page-modification-layout`, *Islands*)
- [ ] Reference context (customer summary, connected accounts) opens in a closable contextual side panel, not inline or in a modal. **L-30** `[judgement]` (clio `page-modification-layout`, *Contextual side panel*)
- [ ] A long-form content page uses a full-width reading column with a meta row, not the field grid. **L-31** `[render]` (clio `page-modification-layout`, *Article page*)
- [ ] Every `crt.ExpansionPanel` sets `toggleType`. **L-32** `[tool]` (clio `page-modification-layout`, *Expansion panels on a page*)
- [ ] All panels on the page, side islands included, share one `toggleType` and `togglePosition` (the stand's, else `"default"`). **L-57** `[tool]` (clio `page-modification-layout`, *Expansion panels on a page*)
- [ ] No list title or title of a list's panel is cut by an ellipsis on the rendered page. **L-33** `[render]` (clio `page-modification-fields-and-lists`, *List columns*)
- [ ] On a record page, tiles in one metric row have the same size, their titles fit one line at a window about 1470 px wide, and their values sit at one height; each tile takes the fewest rows of its own grid that show it whole, and no value is as large as the page title, except the one the brief sets apart. **L-34** `[render]` (clio `page-modification-widgets`, *Metric rows*)
- [ ] Every metric row is full: no row left half empty. **L-40** `[render]` (clio `page-modification-widgets`, *Metric rows*)
- [ ] No metric value is cut by an ellipsis (`__vcOverflow`). **L-41** `[render]` (clio `page-modification-widgets`, *Metric rows*)
- [ ] On a home page or dashboard, each group caption sits right above its own row, with no band of bare background, and the content keeps the page's inner padding. **L-44** `[render]` (*Overview, dashboard and home page* in `page-patterns.md`)
- [ ] A home page is of the kind its user's work asks for, and one block leads it; the first screen shows the header, the top row of the kind and the first rows of the leading block; each queue button opens exactly what its count counts, or there is none; every count the user acts on has its records on the page. **L-66** `[render]` (`page-home.md`)
- [ ] Containers you added space on the spacing grid, and islands you added keep their recipe's padding (`__vcSpacing`). **L-46** `[render]` (clio `page-modification-layout`, *Spacing grid*)
- [ ] Fields a business rule hides or shows sit in a `crt.FlexContainer`, so hiding them leaves no gap. **L-47** `[render]` (clio `page-modification-containers`, *Flex or grid*)
- [ ] A related list shows a count or total only where the user needs it on this page, with the reason in the plan. **L-48** `[judgement]` (clio `page-modification-fields-and-lists`, *Related lists*)
- [ ] A list on a record page shows as many rows as the free space allows; it is not held to a few rows with empty space below it. **L-51** `[render]` (clio `page-modification-fields-and-lists`, *List columns*)
- [ ] Counters and totals on a page (tiles, badges, list counts) change after a record is added to or removed from the list they count, without a page reload. Where the change cannot be made in the session, the check is reported as not done, never as passed. **L-52** `[render]`
- [ ] Chart axes of counts step in whole numbers, with no repeated label; numbers on tiles and metric widgets are readable at their size. **L-53** `[render]`
- [ ] A number field with no value shows as empty, not as 0, in lists, tiles and pages. **L-54** `[render]`

### Fields and data entry

- [ ] Non-obvious fields (abbreviations, units, codes, formats) have a placeholder or tooltip; the form is no wall of bare inputs. **F-01** `[render]` (clio `page-modification-fields-and-lists`, *Field guidance*)
- [ ] Lookup fields are filtered to relevant values. **F-02** `[tool]` (clio `page-modification-fields-and-lists`, *Lookups*)
- [ ] The record's connections are one `crt.Connections`, not a ComboBox per link, and no column shows in both. **F-03** `[tool]` (clio `page-modification-field-contract`, *CONNECTIONS ARE NOT INSERTED FIELDS*)
- [ ] Small fixed catalogs (status, type, category) open as dropdowns; Contact, Account and parent keep the selection window. **F-04** `[tool]` (clio `page-modification-fields-and-lists`, *Lookups*)
- [ ] Every lookup that opens a selection window shows, besides the name, the columns that tell two records apart. **F-23** `[render]` (clio `page-modification-fields-and-lists-details`, *Selection window columns*)
- [ ] Status-like lookups show chips by meaning on every value, on the page and in lists. **F-05** `[render]` (clio `page-modification-fields-and-lists`, *Lookups*; colours: clio `get-guidance name=lookup-colors`)
- [ ] Date-only business fields have no time picker. **F-06** `[tool]` (clio `page-modification-fields-and-lists`, *Special and choice controls*)
- [ ] Read-only fields have a tooltip saying why and how they are filled. **F-07** `[tool]` (clio `page-modification-fields-and-lists`, *Field guidance*)
- [ ] Inputs in one group share one `labelPosition`, explicit where possible, without restyling components to force it. **F-08** `[tool]` (clio `page-modification-dialogs`, *Label position*)
- [ ] Required fields are on the first screen (header, top island, profile column, first tab), visible without scrolling at the check window (about 1470 × 830 px), or the plan says why not. **F-09** `[render]` (clio `page-modification-fields-and-lists`, *Required fields*)
- [ ] Required fields are marked. **F-22** `[render]` (clio `page-modification-fields-and-lists`, *Required fields*)
- [ ] Only fields the record cannot be created without are required. **F-10** `[judgement]` (clio `page-modification-fields-and-lists`, *Required fields*)
- [ ] Checkboxes and logical fields follow the fields they relate to. **F-11** `[tool]` (clio `page-modification-fields-and-lists`, *Field layout and order*)
- [ ] Each field's guidance uses one fitting channel: placeholder for format, tooltip on demand, description line for must-see. **F-12** `[tool]` (clio `page-modification-fields-and-lists`, *Field guidance*)
- [ ] Every placeholder is a format or a short sample value, never a sentence of instructions or a call to action. **F-21** `[tool]` (clio `page-modification-fields-and-lists`, *Field guidance*)
- [ ] Switches serve settings and modes; checkboxes serve plain record booleans. **F-14** `[tool]` (clio `page-modification-fields-and-lists`, *Special and choice controls*)
- [ ] A consequential two- or three-way choice shows every option at once, as a radio group or as cards by the page's context; ordinary value picks stay dropdowns. **F-15** `[judgement]` (clio `page-modification-fields-and-lists`, *Special and choice controls*)
- [ ] A bounded numeric set by feel uses a slider; an exact value keeps a numeric input. **F-16** `[judgement]` (clio `page-modification-fields-and-lists`, *Special and choice controls*)
- [ ] Every amount the page asks a question about has analytics named in the plan, not a repeat of its own value. **F-17** `[judgement]` (clio `page-modification-widgets`, *Amount fields*; clio `page-modification-layout`, *Balance the page*)
- [ ] Every deadline acted on within the page's working horizon has a timer beside it, as its rule sets it. **F-18** `[tool]` (clio `page-modification-fields-and-lists`, *Special and choice controls*)
- [ ] Every timer shows only a true state: hidden while its date is empty, the negative text and colour once the date has passed. **F-20** `[render]` (`get-component-info crt.Timer`)
- [ ] Every business-relationship Contact or Account lookup has a profile island, captioned for the relationship, shown when filled, with three or more key fields of the linked record read-only under the profile (two only when the user is told why). **F-19** `[tool]` (clio `page-modification-layout`, *Balance the page*)

### Buttons, actions, and dialogs

- [ ] Page-level actions sit in `ActionButtonsContainer` top right; a context action sits beside the component showing its result. **B-01** `[tool]` (clio `page-modification-actions`, *Where an action goes*)
- [ ] Buttons sit in a `crt.FlexContainer`, not on a grid; a button beside an input shares its flex. **B-02** `[tool]` (clio `page-modification-actions`, *Where an action goes*)
- [ ] Each context has at most one Primary button; a split button counts as that one. **B-03** `[tool]` (clio `page-modification-actions`, *Primary and coloured buttons in any context*)
- [ ] Each action has one place: the state's header buttons, the header's *Actions* menu, its block, or its list; on a list page, only the second ways *Actions on the list* allows. **B-04** `[judgement]` (clio `page-modification-actions`, *Where an action goes*; clio `page-modification-actions`, *Lists*)
- [ ] A mini page keeps the template caption (*New <object>*, no `caption` merged into `PageTitle`), holds the defining fields, suggests no duplicate number, and pairs only short fields. **B-05** `[tool]` (clio `page-modification-dialogs`, *Mini pages*)
- [ ] Buttons, menu items and multiple filters have distinct, consistent icons where icons aid recognition. **B-06** `[render]` (clio `page-modification-actions`, *Icons*)
- [ ] Buttons are visible or active only when their action applies. **B-08** `[render]` (clio `page-modification-actions`, *Where an action goes*)
- [ ] Destructive or irreversible actions ask for confirmation, offer undo, or can be cancelled (SC 3.3.4). **B-09** `[render]` (*Confirm, undo or neither* in `design-judgement.md`)
- [ ] The record page header holds its two button groups within the guide's limits; its second row holds only the toggle buttons that open side panels (Feed, Attachments). **B-19** `[tool]` (clio `page-modification-actions`, *The record page header*)
- [ ] Every working action trimmed from the header has a new place named in the plan and the report; none was dropped as a side effect of the layout. **B-20** `[judgement]` (clio `page-modification-actions`, *The record page header*)
- [ ] Long-running actions warn and show progress; over 30 seconds or of unknown duration they run asynchronously and notify. **B-10** `[judgement]` (*System status and progress* in `ux-writing.md`)
- [ ] Dialogs follow Creatio mini-page styling and place instructions before controls. **B-11** `[render]` (clio `page-modification-dialogs`, *Dialogs and modals*)
- [ ] Every field on a mini page or modal sets `labelPosition` explicitly, by the page's size. **B-12** `[tool]` (clio `page-modification-dialogs`, *Label position*)
- [ ] A text-heavy modal or dialog, message dialogs included, whose text is longer than two lines has visible structure (headings, spaced blocks), not one paragraph. **B-13** `[render]` (clio `page-modification-dialogs`, *Text-heavy modals*)
- [ ] Long or conditional explanations sit in an `i` tooltip next to the control, not inline. **B-14** `[render]` (clio `page-modification-dialogs`, *Text-heavy modals*)
- [ ] A profile island's action buttons follow their rule and are not repeated in the header. **B-15** `[tool]` (clio `page-modification-actions`, *Where an action goes*)
- [ ] Report printing uses the platform's Print button, placed as its rule says; no custom report button. **B-16** `[tool]` (clio `page-modification-actions`, *The record page header*)
- [ ] Button colours follow their rule: Focus or Warning only where clio `page-modification-actions` (*The record page header*, *Primary and coloured buttons in any context*) allows them, with the label carrying the meaning. **B-17** `[tool]` (clio `page-modification-actions`, *Primary and coloured buttons in any context*)
- [ ] A focused set of operation parameters is gathered in a modal (needed fields, required marked, instructions above), not a page. **B-18** `[judgement]` (clio `page-modification-dialogs`, *Dialogs and modals*)
- [ ] A panel header's own actions fit their place: in the side column icon buttons only, the title and icons on one line uncut; in the wide part set apart from the title. **B-22** `[render]` (clio `page-modification-actions`, *Actions in a panel header*)
- [ ] An action that only changes one field is that field, editable in the states that allow it, not a button beside it. **B-24** `[judgement]` (clio `page-modification-actions`, *Where an action goes*)
- [ ] A button the page adds beside an existing one has that neighbour's size (the same `size`, or none where the neighbour has none); the buttons of one row render at one height (`__vcButtons`). **B-25** `[tool]` (clio `page-modification-actions`, *How a button stands*)

### Copy and content

- [ ] Labels and headings are short, clear and in Sentence case, not Title Case or all caps. **C-01** `[tool]` (clio `page-modification-labels-and-text`, *Style basics*)
- [ ] Button and dialog button labels are short, consistent and name the result. **C-02** `[tool]` (clio `page-modification-labels-and-text`, *Buttons and actions*)
- [ ] Checkbox captions name the state (*Overdue*), not a question (*Is overdue*); tab captions name their content, never *Other*, and *Details* only for the last tab of contextual fields. **C-03** `[tool]` (clio `page-modification-labels-and-text`, *Field labels and helper text*, *Terminology*)
- [ ] A problem with one field is shown at that field (a page validator or a business rule), not in a dialog on save. **C-09** `[tool]` (*Errors: prevention, then recovery* in `ux-writing.md`)
- [ ] A list's empty state is bound to the list's own data, not to a flag a handler sets. **C-10** `[tool]` (*Empty states* in `ux-writing.md`)
- [ ] Regular users see no admin technical details unless they need them. **C-05** `[judgement]` (clio `page-modification-labels-and-text`, *Style basics*)
- [ ] All user-facing text is localized to every enabled language, with no unintended language mix (SC 3.1.1, 3.1.2). **C-06** `[render]` (clio `page-modification-labels-and-text`, *Writing for localisation*; *Localization, links & status* in `accessibility-and-colors.md`)
- [ ] Tooltip, placeholder and description texts are localizable resource strings, not inline literals. **C-07** `[tool]` (clio `page-modification-fields-and-lists`, *Field guidance*)
- [ ] A non-obvious section or tab has a one-line localizable intro under its heading. **C-08** `[judgement]` (clio `page-modification-labels-and-text`, *Style basics*)

### Typography and visual style

- [ ] Text uses Montserrat and only the Freedom UI scale: Headline 1–4, Body, Caption. **T-01** `[render]` (*Typography relationships* in `visual-judgement.md`)
- [ ] Colours are few and come from the predefined palette. **T-02** `[render]` (clio `lookup-colors`, clio `widget-color-and-icon`)
- [ ] Components keep the default Creatio appearance: no global restyle, and no restyle made only to satisfy another rule. **T-03** `[tool]` (clio `page-modification-design` principle 2)
- [ ] Any custom CSS, global style or theme has a business reason and the user's confirmation. **T-04** `[judgement]` (clio `page-modification-design` principle 3)
- [ ] Rating and temperature chips (Hot / Warm / Cold) use distinct hues in the scale's order, judged from a picture of the rendered page. Chip text below 4.5:1 on its background is reported to the user with the ratio and the more contrasting option, and the user decides; it is not a fail. **T-05** `[render]` (clio `lookup-colors`, *Palette*; *Contrast rules* in `accessibility-and-colors.md`)
- [ ] Every change this task made to a component that was already on the page was named or approved by the user, except a shift or resize that an addition or a named change could not avoid (no free place for it), and a "no code" or "standard components only" limit held until the user lifted it. Not applicable when the task changed nothing (an audit). **T-06** `[judgement]` (clio `page-modification-design` principles 2 and 3)

### Accessibility

- [ ] `accessibility-and-colors.md` was opened and applied in this run, not recalled from memory. **A-01** `[judgement]`
- [ ] Text contrast is at least 4.5:1, or 3:1 for large text (SC 1.4.3). **A-02** `[render]` (*Contrast rules* in `accessibility-and-colors.md`)
- [ ] Custom tab, Area, chart, glass and wallpaper colour pairs were contrast-checked. **A-03** `[render]` (*Contrast rules* in `accessibility-and-colors.md`)
- [ ] Colour is never the only carrier of a status or meaning (SC 1.4.1). **A-04** `[render]` (clio `page-modification-design` principle 6; clio `lookup-colors`)
- [ ] Every interactive element is reachable and usable by keyboard. **A-05** `[render]` (*Screen-level decisions: order, focus, and keyboard* in `accessibility-and-colors.md`)
- [ ] Every component's accessibility parameters (title, caption, `aria-label`, tooltip) hold meaningful text, icon-only actions included, never "Button 1" (SC 4.1.2). **A-06** `[tool]` (*Inputs, forms & validation* and *Robust* in `accessibility-and-colors.md`)
- [ ] Informative images have alt text; decorative images are hidden from screen readers. **A-07** `[tool]` (*Images, icons, and non-text content* in `accessibility-and-colors.md`)
- [ ] Charts and diagrams have a text alternative or data table where needed. **A-08** `[judgement]` (*Images, icons, and non-text content* in `accessibility-and-colors.md`)
- [ ] Status changes are announced; key actions such as Save give a status message (SC 4.1.3). **A-09** `[render]` (*Localization, links & status* in `accessibility-and-colors.md`)
- [ ] Input errors are identified and say what the user can do next, without an apology (SC 3.3.1, 3.3.3); required fields: F-09, F-22. **A-10** `[render]` (*Inputs, forms & validation* in `accessibility-and-colors.md`; *Errors: prevention, then recovery* in `ux-writing.md`)
- [ ] Known or linked values are pre-filled, not asked for again (SC 3.3.7). **A-11** `[judgement]` (*Inputs, forms & validation* in `accessibility-and-colors.md`)
- [ ] Interactive targets are at least 24×24 px or spaced by a gap of 8 px or more (SC 2.5.8). **A-12** `[render]` (*Element size & appearance* in `accessibility-and-colors.md`)
- [ ] Navigation, inline help and repeated functions keep one icon, label and position across pages (SC 3.2.3, 3.2.4, 3.2.6). **A-13** `[render]` (*Element size & appearance* and *Page structure* in `accessibility-and-colors.md`)
- [ ] `PageTitle` is kept; each page or modal has exactly one H1 and a logical heading order (SC 2.4.2, 1.3.1). **A-14** `[tool]` (*Page structure* in `accessibility-and-colors.md`)
- [ ] The shell (`BaseShell`, `MainShell`) is unchanged, so skip links work (SC 2.4.1). **A-15** `[tool]` (*Page structure* in `accessibility-and-colors.md`)
- [ ] Link text is descriptive in context, never a bare "Click here" (SC 2.4.4). **A-16** `[render]` (*Localization, links & status* in `accessibility-and-colors.md`)

## Audit output template

Write the audit in the shape of `assets/templates/audit.md`:

- **Category** is **Accessibility** (WCAG, contrast, keyboard, alt text, announcements) or **UX improvement** (layout, grouping, copy, components, flow); the rule behind each finding goes in its Issue cell (*Citing the source of a finding*), its level follows *Severity model*.
- A full audit or acceptance run also writes a verdict file (*Verdict file*).

## Citing the source of a finding

Each finding names its rule's source in parentheses at the end of the Issue cell, so a reader can check it without trusting the auditor:

- **a Nielsen heuristic**: H1 visibility of system status · H2 match between the system and the real world · H3 user control and freedom · H4 consistency and standards · H5 error prevention · H6 recognition rather than recall · H7 flexibility and efficiency of use · H8 aesthetic and minimalist design · H9 help users recognize, diagnose and recover from errors · H10 help and documentation;
- **a WCAG success criterion**, by number: `SC 1.4.3`, `SC 2.5.8`;
- **a rule of this skill**, by checklist ID or section title: `F-04`, `visual-check: style census`.

Example: `| Medium | UX improvement | Lookups | Status opens a selection window for six values (H7; F-04) | Set simple-lookup on the column, or `mode: "List"` on an inherited one |`. A finding that names no source is an opinion: keep it only if you can say which user task it slows, and mark it as such.

## Severity model

- **High**: the issue can prevent task completion, make required information inaccessible, create a WCAG failure, trigger an irreversible action without protection, or cause serious misunderstanding of record state.
- **Medium**: the issue slows users, creates ambiguity, adds unnecessary scrolling, causes inconsistent behavior, weakens validation, or makes the page hard to scan.
- **Low**: the issue is mostly visual polish, copy refinement, minor spacing, icon consistency, or an optional improvement.

## Page design output template

Before building a page, write the proposal in the shape of `assets/templates/page-design.md`; its acceptance checklist cites item IDs from *Quick audit checklist*.

## Self-critique before delivering

The page judge answers these **in writing** for every built page (`page-judge.md`), looking at the rendered page; an audit answers them too; "yes, probably" is how a weak page survives.

1. **Is the most important information immediately recognisable?** Squint: is what survives the answer to the page's question?
2. **Is the space used deliberately?** No region is stretched to fill or left holed, and the columns are balanced (clio `page-modification-layout`, *Balance the page*).
3. **Is the density right for the task?** (*How dense* in `design-judgement.md`)
4. **Does the layout follow the user's priorities rather than the data model's?**
5. **Is every block sized for how much it matters?** None too large or too small for its content (*Design the metrics first* and *Which chart* in `design-judgement.md`).
6. **Are related things grouped by the native containers** (islands, field groups, expansion panels) rather than by extra borders or colour?
7. **Is the primary action unmistakable**, the only one competing for that role in its context?
8. **Is the hierarchy strong without being noisy?** Could you promote one thing by demoting others instead of adding emphasis?
9. **Is colour used consistently and semantically**, on data and status rather than on chrome?
10. **Are the labels and messages specific?** Any *Manage*, *Process*, an *OK* on a click that decides something, *An error occurred*? Any button caption of three words or more?
11. **Does it hold at real data volume**: thousands of rows, long names, empty optional fields?
12. **Does it look deliberate rather than assembled?** Could you explain why each block has its size and place?
13. **Is every pre-built composite the brief calls for on the page?** An approval step in the brief means the *Approval list* composite built from its whole recipe (*Choosing the component (source of truth)* in `stand-and-components.md`), not a hand-built island of approver fields. When a composite cannot be placed, say so and why in the report.
14. **Would a domain expert find this page complete for daily work, or only for the fields the brief named?** What the work needs and the brief left out is on the page, or proposed in the plan when you may not add it (*Fill the page as a domain expert* in `design-judgement.md`).

A *no* is a weak answer, and so is *partly* or *mostly*. The page judge turns each *no* into a failed line with its rating, or says why it is no defect; questions 2, 5, 8 and 12 never take that explanation: a *no* there is always a failed line, rated major (`page-judge.md`). **If two or more answers are weak, revise what this task added or changed before delivering**, and report a weakness of what was there before instead of fixing it. A weakness you keep is a decision: name it under *Kept weaknesses* in *Report a delivered design*, with its reason.

## Quality rubric

Score the rubric in every full audit, in the audit's *Quality rubric* section (`assets/templates/audit.md`). Use it to find **which** dimension is weak, not to produce a total. Score each dimension 1–5, then write **one line for every dimension scoring 3 or below**, saying what specifically is wrong. That list is the revision plan; a score with no line is not a finding. The 1, 3 and 5 anchors describe levels to judge by; they are not pass/fail.

| Dimension | 1 — broken | 3 — acceptable | 5 — excellent |
|---|---|---|---|
| **Purpose** | no discernible question answered | a purpose can be inferred | one question, answered by the most prominent block |
| **Hierarchy** | everything the same weight | a title leads, the rest is flat | the main item set apart by size, colour or place; clear second and third tiers |
| **Composition** | arbitrary placement, holes, orphans, unbalanced columns | consistent grid, nothing set apart | the main block set apart (a larger one first in its row), one size per metric row on a record page; edges line up; columns balanced |
| **Density** | consumer-airy or packed beyond reading | consistent, unexamined | matched to the task and defensible |
| **Grouping** | many thin groups, or one undifferentiated wall | groups exist but split related fields | native containers carry the grouping; each group is a logical block |
| **Colour** | decorative, inconsistent, custom | semantic but overused | on data and status only; one role per hue; theme colours only |
| **Typography** | many sizes, custom fonts, weak contrast | the Freedom UI scale, inconsistently used | the Freedom UI scale only; values lead and labels recede |
| **States** | missing empty, error, read-only or loading states | present, not all considered | every applicable state handled: empty, loading, error, read-only, disabled, no rights |
| **Writing** | *OK* where the click decides / *Manage* / "An error occurred" | clear, inconsistent terminology | specific business terms; errors say what to do next |
| **Patterns** | invented shape or hand-built composite | right page kind, mishandled | right page kind and template, native components and composites |
| **Accessibility** | fails AA visibly | the components' built-in basics only | AA in full, verified by keyboard and zoom |
| **Realism** | demo data, demo volume | plausible data | real volume, totals that add up, empty and error states seen |

## Verdict file

**Every full audit or acceptance run writes one verdict file** in the shape of `assets/templates/verdict.md`, in the task's working directory, never in this skill. A single check or a quick look reports findings without one.

| Verdict | Meaning |
|---|---|
| **pass** | verified, with evidence: a `get-page` node and property, a tool's real output, a measured number, a census or overflow line |
| **fail** | verified absent or wrong, with the same kind of evidence |
| **human** | confirmable only by eye on the rendered page; say exactly what to look at |
| **not applicable** | the page has nothing the item checks (no stepper, no list page) |

- **Every item appears once, by ID.** A row is required for every `fail`, every `human` and every `[judgement]` item, with its reason. Passes go in one line, `Passed: <IDs>`; items that do not apply in `Not applicable: <IDs>`. A pass may get a row when its evidence is worth keeping, such as the census line behind L-28 *Style parity*.
- **The tag bounds the verdict.** A `[tool]` item passes or fails on tool output; a `[render]` item on a measurement, or is `human` when only an eye can settle it.
- **Evidence is a path or an output, not a claim.** "Styles match" is not evidence; the census line is. Paste real output, never a paraphrase.
- **A stub or a partial result is `fail`**, with the remainder named.
- **The result is `pass` only when no item fails and a person confirmed every `human` item in the same session.**
- **The header names the toolkit version** (`version` in the toolkit's `.claude-plugin/plugin.json`, or `unknown`); IDs are stable, so verdicts compare by ID across versions.
- **Open** lists one line per failure, naming what closes it.
- **Finding and fixing are separate passes.** Write the verdict file before editing anything; name a trivial fix and apply it in the next pass, because a reviewer who is also repairing stops reading.

## Pixel review format

A pixel review reports visual findings as the page under review against its native reference (`visual-check.md`), in the shape of `assets/templates/pixel-review.md`, instead of a comment thread.

- **Every finding has a stable id**, `<PAGE>-01`, `<PAGE>-02` …, so "`<PAGE>-07` is fixed" can be verified in the next check.
- **Every finding is a labelled pair of crops**, *Now — build* beside *Should be — native*: the same region at the same scale.
- **Where the defect is a number, the measured numbers are in the labels**; two pixels are invisible in a picture and unarguable in a label.
- **Every finding ends in a `Done when:` line**: an observable end state naming native components and properties, not appearance. For accessibility, cite the criterion: *Done when: Tab reaches every row action and the focused one shows the focus ring (WCAG 2.4.7).*
- **Colour findings name roles and relationships, never hex values**; a relationship survives a theme change.
- **Nice-to-have findings say *optional*.**
- **A platform gap is noted on the finding** where no native component achieves the look (clio `page-modification-design` principle 3).

Write the `Done when:` line first, for your own decisions too: a decision without an observable outcome is not specific enough to build.

## Report a delivered design

When delivering a page design or a built page, state:

1. **The page's question**, and who it is for.
2. **The layout decision and why**, with the rejected alternative and the criterion it lost on ("progress-bar template rejected: the record has no ordered stages").
3. **What you assumed** where you could not ask, each opt-out with its status.
4. **Not checked** — what you did not verify: "keyboard pass done, no screen reader; one window width, panels closed".
5. **Kept weaknesses** — what you saw was weak and left, and why (*Self-critique before delivering*), in two lists:
   - **builder**: each line with its rating, reason and status — `open` unless the user decided it (`decided`, their words quoted) or someone they handed it to did (`delegated`);
   - **platform (evidence)**: each line with the evidence that Creatio cannot do it — the same finding on the native reference (its schema name), or the limit quoted from `get-component-info` or a clio guide. A line without that evidence, or about demo data, belongs to the builder's list.
6. **Not built yet** — what the brief asked for that the page does not have yet, why, and its status: a stage bar that fills once its DCM case is set up (clio `page-creation`, *Choosing the page template before creation*), a composite that could not be placed (question 13 above). Actions moved out of the header are named in the plan's record of action places.

Every departure in items 3, 5 and 6 — a brief opt-out, a block not built, a judge line kept after the last run — carries one status, and this draft is the judge's *Claims* input, one numbered claim per line (*Claim statuses* in `page-judge.md`):

| Status | When |
|---|---|
| `decided` | the user accepted it; quote their words |
| `delegated` | someone the user handed the decision to made it; name who, and quote the user's words that hand it over. The report lists it under *Decided for you, waiting for your word* |
| `platform` | Creatio cannot; name the evidence. Demo data is never `platform`: the builder fills it |
| `conflict` | a line of your own brief contradicts a design rule; the page follows the rule, and the claim names both |
| `open` | nobody has decided. **An `open` deviation on a blocker or major stops the delivery**: ask the person or orchestrator that runs the build, and deliver once they decide |
