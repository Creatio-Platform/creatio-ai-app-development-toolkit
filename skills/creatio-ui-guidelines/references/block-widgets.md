# Widgets, metrics and charts

Use this reference for indicators, gauges and charts on a page. Whether a field needs analytics at all: *Field-driven companions* in `page-record.md`. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (`SKILL.md`, *When rules collide*).

## Analytics and metric widgets

- Widgets: a single metric or count (`crt.IndicatorWidget`), a value on a scale (`crt.GaugeWidget`), charts (`crt.ChartWidget`), an embedded list (`crt.ListWidget`); confirm each with `get-component-info`.
- **Place widgets where they are seen first (default):** at the top of the `SideAreaProfileContainer` (or its template analog), or first in the tab that holds their data.
- **A widget gets its own island (default).** A gauge or a block of tiles does not share an island with input fields; a field joins it only when it explains that metric and the plan says so.
- **Metric color follows meaning (pass/fail).** A metric that signals a problem (overdue, failed, over the limit) takes the negative or attention color when its value needs action; neutral counts stay neutral. Colors, banned low-contrast colors and icons come from clio's `widget-color-and-icon` guide (`get-guidance`); the title carries the meaning too.
- **A small summary widget may be the first cell of the content field grid**: `column: 1` of the first field band, size XS or S, with the fields in the remaining columns and their `colSpan` math kept correct.

### Charts and metric tiles

- **Every chart answers a question named in the plan and shows all the data it compares (pass/fail on the rendered page).** A comparison chart (budget against actual) carries every series it names, each with data. A chart that answers no question is removed. Chart type: `design-judgement.md`, *Which chart*.
- **The chart tells its values apart on the demo data (pass/fail on the rendered page).** When every bar or slice is the same (seven categories at 1 each), the chart says nothing: change the slice (risks by probability × impact instead of by category) or remove it. A group of records with an empty grouping column (*Value is not defined*) is filtered out unless "not set" is the answer.
- **Numbers on a chart read like the field they come from (default):** thousands separators and the currency's decimals, not raw values such as *12500000*.
- **A chart grouped by a status-like lookup uses that lookup's meaning colours (default):** the same scale as its chips (*Freedom UI color guidance* in `accessibility-and-colors.md`), so *Red* is never drawn green. Chart colours otherwise come from clio's `widget-color-and-icon`.
- **A chart goes beside the data it sums up (default):** at the top of the tab that holds its records, not on a separate tab. A dedicated Analytics tab is only for analytics spanning several areas of the record, and holds enough charts to fill a screen; with fewer than three such charts, place them on their data tabs.
- **Sizes and arrangement come from clio (pass/fail):** `get-guidance name=dashboard-and-home-page-layout` owns the chart and tile sizes, how many per row and the order of metrics and charts, and applies to a record page's chart area too.
- **On a record page a chart is supporting information, so it is low (pass/fail on the rendered page).** Take the guide's minimum chart height (6 grid rows), not its standard 9. A row of charts takes at most a third of the first screen, and the list the charts sum up starts on the first screen of the tab.
- **The side profile column holds only small metrics (pass/fail)**: XS or S tiles with an icon, or one tile across the island for a long value. Large charts go in the content area. In the page config, XS or S means an indicator with `rowSpan: 2` and `text.fontSizeMode: "small"`, two tiles per row; the stand's own convention wins where its pages consistently differ (*Match existing styles* in `layout-mechanics.md`). A gauge belongs there only when its percentage is the page's answer, at no more than 3–4 rows; otherwise the value is a tile. The whole metrics block takes at most a third of the first screen, so the islands the user works with (a customer's or a manager's profile) start on the first screen too.
