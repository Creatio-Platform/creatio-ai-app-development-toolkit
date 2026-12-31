# Checking a built Freedom UI page in the browser

`validate-page` passing and `update-page` returning `success: true` say the body is well-formed. They say nothing
about whether the page renders. Two live migrations shipped pages that failed at runtime with every API-level
check green — one threw out of the platform's column preprocessor, one blocked the main thread. The browser is
the only thing that catches this class, and the runs that used it spent most of the time in the wrong order.

Measured, one run: **18.6 minutes** in the browser to find one defect, of which **~8 minutes were six consecutive
`Request timed out` calls into a page whose main thread was already blocked.** Nothing in those eight minutes
could have returned anything. This file exists to make that loop impossible to repeat.

## Which tool runs the check

The `Browser:` line the orchestrator recorded with the user before the first page-writing task decides it, and the
builder's prompt quotes it:

- **`page-smoke`** — clio `page-smoke` opens a Freedom **form** page headless, waits for it to be ready and
  returns its `buttons`, its `fields` (`required`, `readonly`, `value`, `error`) and its `consoleErrors`. Pass
  `record-id` — the `Id` of one existing record of the page's entity, read first with clio `odata-read` (top 1, `Id`
  only) — to open it in edit mode; without it the page opens in ADD mode, which on a page that writes data when it
  opens (the plan's **Pages that write data when opened**) consumes a number or a counter. A page that list marks as
  writing *every time it opens* is not opened at all unless its task file says the user agreed to the check. That is
  the render check and the state of each rule-driven field in one call, with no browser surface and no approval
  prompt, so a builder can run it. It is read-only by default; `click` presses one button and is a WRITE (Save
  can create a record), and its reply reports the toasts, dialogs and records the click produced. It cannot open
  a list page or capture the data requests: those checks use a browser surface when one is available, and the
  task's `## Notes` say which check could not run without one.
- **`surface`** — an agent browser surface, by the evidence order below.
- **`none`** — no check; the run ends with the page unexercised.

## Cheap evidence first

Browser checks are at most TWO per task: a build task opens the browser once, after its last save — not after
each edit — and a second time only to confirm the fix of a defect the first check found, never a third. Between
edits the evidence is the saved schema read back with `get-page`. What the one check costs is decided by the
evidence it reads: on one measured section, page-build tasks that verified through screenshots and DOM reads
cost about 4.5× the ones that did not. Browser surfaces name
their tools differently, so the kind of evidence is the rule and the tool names are examples. Read the cheapest
kind that answers the question, and stop when it has:

1. **The data requests the page sends** — the `SelectQuery` / `UpdateQuery` bodies, captured by the request hook
   below, installed before the page loads. One read answers the data checks: a ForwardReference field, each
   detail's filters, the columns a save writes.
2. **The console** (e.g. `read_console_messages`, or the collector under *The order: console, then error
   boundary, then structure* on a surface that cannot read it) — a render or binding error names its own cause there.
3. **DOM reads** (e.g. `find`, `javascript_tool`) — one targeted string per question, such as a caption or a
   component that must be present; never a page dump.
4. **A screenshot** (e.g. `computer` → screenshot) only where the layout is the thing checked — island order,
   spacing, a panel's toggle — at most one per page, and that screenshot is the one the `creatio-ui-guidelines`
   review reuses, not a second.

A rule or handler is behaviour, and it is checked in the same order. Read its wiring in `get-page` first: the
rule or handler is present, bound to the field the AC names, and sets the attribute or column it should. On the
stand, inside the one check, exercise each AC with one value change per AC — e.g. `form_input` setting the
field's value, not a click-and-type sequence through the control — then read the result off the cheapest
evidence: the captured `UpdateQuery` of the save for the columns a save wrote, or one DOM read for what the page
shows (the field's `required`/`readonly` state or its presence). Where the handler writes data, read the record
back with a data read. An AC that says something must NOT happen is still exercised: make its value change and
show the request or the record without the effect. Where a surface's value setter does not fire the page's
change handler (the field shows the value, the dependent field does not react), that is a surface limit, not
a defect: type that one value instead, and say so in the task's `Browser checks:` line.

**The request hook.** Install it in the Creatio tab that is already open, then open the page by an in-app route
change (click through to it, or set `location.hash`). A reload or a typed URL is a full page load and discards
the hook; a hook installed after the page rendered sees nothing until the next save.

```js
// install BEFORE opening the page; a full page load removes it
window.__dq = [];
(function () {
  const watched = /\/(SelectQuery|UpdateQuery|InsertQuery|BatchQuery)\b/;
  const record = (url, body) => {
    if (!watched.test(url)) return null;
    let parsed;
    try { parsed = JSON.parse(body); } catch (e) { parsed = String(body).slice(0, 2000); }
    const entry = { op: url.split('?')[0].split('/').pop(), body: parsed };
    window.__dq.push(entry);
    return entry;
  };
  const keep = (entry, value) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    try { entry.response = JSON.parse(text); } catch (e) { entry.response = text; }
  };
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__url = String(url);
    return open.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    const entry = record(this.__url || '', body);
    if (entry) this.addEventListener('load', () => keep(entry, this.response));
    return send.apply(this, arguments);
  };
  const nativeFetch = window.fetch;
  window.fetch = function (input, init) {
    const entry = record(String((input && input.url) || input), init && init.body);
    const result = nativeFetch.apply(this, arguments);
    if (entry) result.then(r => r.clone().text()).then(t => keep(entry, t), () => {});
    return result;
  };
})();
'request hook installed';
```

Read it back narrowed to the one schema you are checking — the page's entity, or one detail's — never the whole
array. A `BatchQuery` is unpacked into the queries it carries in `items`, and each one is paired with its own
entry of the batch response's `queryResults`; a result's rows are cut to the first five, never its values:

```js
// replace <Entity> with the schema you are checking
const rowsOf = r => (r && typeof r === 'object' && Array.isArray(r.rows))
  ? { success: r.success, rowCount: r.rows.length, rows: r.rows.slice(0, 5) } : r;
JSON.stringify(window.__dq
  .flatMap(q => {
    const subs = q.body && (Array.isArray(q.body.items) ? q.body.items : q.body.queries);
    if (!Array.isArray(subs)) return [q];
    const results = (q.response && Array.isArray(q.response.queryResults)) ? q.response.queryResults : [];
    return subs.map((b, i) => ({ op: String((b && b.__type) || q.op).split('.').pop(), body: b, response: results[i] }));
  })
  .filter(q => q.body && q.body.rootSchemaName === '<Entity>')
  .map(q => ({
    op: q.op,
    columns: Object.entries((q.body.columns && q.body.columns.items) || {})
      .map(([alias, c]) => (c && c.expression && c.expression.columnPath) || alias),
    written: Object.keys((q.body.columnValues && q.body.columnValues.items) || {}),
    filters: q.body.filters,
    response: rowsOf(q.response),
  })));
```

What each check reads off it:

- **A ForwardReference field is populated on open** when its column path (`Account.Owner`) is among `columns` of
  the page entity's `SelectQuery` and the response row carries a value for it. A path missing from `columns`
  means the field is not loaded through the data source; a path present with an empty value is an empty record —
  open one where it is set before calling it a defect.
- **Each detail's filters** are in the `filters` of that detail's `SelectQuery` (`rootSchemaName` is the detail
  entity): the link to the open record — the master column compared to its `Id` — and every further filter the
  plan names. A detail with no `SelectQuery` at all did not load; read the console next.
- **A save** shows as an `UpdateQuery` (an `InsertQuery` for a new record) whose `written` columns are what the
  save sent — a handler that must set a column shows it there.

Where the surface lists network requests together with their bodies (e.g. `read_network_requests`), that list
answers the same questions without the hook; the hook works on every surface that runs page script. When the
console or a missing request says the page did not render, the order below takes over.

## Measure the block heights

A block higher than its fields leaves an empty area under them and pushes the next block down. The page renders
without an error, so nothing above shows it. `--verify` reads the row sizes off the saved schema; what the running
page makes of them is measured here, with one DOM read inside the task's one check, once the page shows its data.
A measurement, not a look: a script returns the same numbers every time, and a screenshot costs more.

```js
(function () {
  const TOLERANCE = 48; // one block's bottom padding and one row gap
  const CONTAINERS = ['crt-grid', 'crt-flex'];
  const kids = (el) => [...el.children, ...(el.shadowRoot ? el.shadowRoot.children : [])];
  const all = (el) => kids(el).flatMap((k) => [k, ...all(k)]);
  const box = (el) => el.getBoundingClientRect();
  const nameOf = (el) => el.getAttribute('element-name') || el.getAttribute('data-item-marker');
  // what fills the block: elements with nothing inside; an empty DIV is a stretched wrapper, not content
  const leaves = (el) => all(el).filter((e) => !kids(e).length && box(e).height > 0
    && (e.tagName !== 'DIV' || e.textContent.trim()));
  const cellsOf = (grid) => kids(grid).map((el) => ({ el, box: box(el), leaves: leaves(el) }))
    .filter((c) => c.box.height > 0 && c.leaves.length)
    .map((c) => ({ ...c, content: Math.max(...c.leaves.map((l) => box(l).bottom)) }))
    .map((c) => ({ ...c, empty: Math.round(c.box.bottom - c.content) }));
  const sameRow = (a, b) => a.box.top < b.box.bottom - 1 && b.box.top < a.box.bottom - 1;
  let measured = 0;
  const stretched = [];
  for (const grid of all(document.documentElement).filter((e) => CONTAINERS.includes(e.tagName.toLowerCase()))) {
    const cells = cellsOf(grid);
    const end = Math.max(...cells.map((c) => c.box.bottom));
    for (const c of cells.filter((x) => x.box.bottom < end - 1)) {
      measured++;
      // a block as high as a taller neighbour in its row is not stretched
      if (cells.some((n) => sameRow(c, n) && n.empty <= TOLERANCE)) continue;
      const named = [c.el, ...all(c.el)].find(nameOf);
      stretched.push(`${named ? nameOf(named) : 'unnamed block'} ${Math.round(c.box.height)}px, ${c.empty}px of it empty`);
    }
  }
  if (!measured) return 'nothing measured: no block above another one was found';
  return stretched.length ? `STRETCHED: ${stretched.join('; ')}` : `${measured} blocks, none stretched`;
})();
```

- **`STRETCHED: …`** is a defect. Set `"rows": "minmax(max-content, 32px)"` on the grid that holds the named block (on
  `PageWithAreaFreedomTemplate` that is `CardContentWrapper`), and confirm it in the second check.
- **`N blocks, none stretched`** closes the check.
- **`nothing measured`** is not a pass: the page has one block, or it had not rendered yet. Say which.

Copy the answer into the task's `## Notes`: `Layout check: measured — <the answer>`. `page-smoke` reports fields and
buttons, not sizes, so a run on it writes `Layout check: not checked — page-smoke cannot measure sizes`; a run with no
browser, or a page that did not open, writes `not checked` with that reason. The result report lists every page whose
answer is not `none stretched`, so copy the answer word for word.

## The order: console, then error boundary, then structure

**1. READ THE CONSOLE FIRST.** A Freedom page that fails to render almost always says why, once, in the console,
before anything is painted. Both known cases named their own cause there:

```
TypeError: … is not iterable
    at …_setPredefinedColumnDefinitions      → a crt.FileList / crt.DataGrid with no `columns`
The type 'undefined' of items attribute binding value is not supporting.   → a collection with no `items` binding
```

One console read would have replaced a DOM census. Counting `crt-*` elements tells you the page is *not* there;
the console tells you *why*, which is the only thing you can act on.

The in-app browser surface (`read_console_messages`, `read_network_requests`) reads the console directly. The
Chrome-control surface does not — with that one you must install a collector BEFORE the page loads, because
errors thrown during bootstrap are gone by the time you ask. Install it the way the request hook is installed: in
the Creatio tab that is already open, then open the page by an in-app route change — a reload or a typed URL is a
full page load and discards it:

```js
// run this in the open Creatio tab, THEN open the page by in-app route — not after the page is already broken
window.__err = [];
addEventListener('error', e => window.__err.push(String(e.message)));
addEventListener('unhandledrejection', e => window.__err.push('rejection: ' + String(e.reason)));
'collector installed';
```

**2. THE ERROR BOUNDARY.** Creatio renders a "Something went wrong" boundary for a caught render failure. It is
one string and it is cheap:

```js
/something went wrong/i.test(document.body.innerText) ? 'BOUNDARY' : 'no-boundary';
```

**3. STRUCTURE, LAST.** Only once the page is known to render is a component census worth a round trip. Freedom
puts everything in shadow DOM, so a flat `querySelectorAll` finds nothing — walk it once, with this, rather than
writing a new walker each time:

```js
(function () {
  const seen = {};
  (function walk(root) {
    for (const el of root.querySelectorAll('*')) {
      const t = el.tagName.toLowerCase();
      if (t.startsWith('crt-')) seen[t] = (seen[t] || 0) + 1;
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  })(document);
  return JSON.stringify({ url: location.href, types: Object.keys(seen).length, seen });
})();
```

## The same record before and after an action that reloads the page

An action that writes data and then refreshes the page (post, approve, recalculate, cancel) can leave ANOTHER record
on the page: a reload that loses its load parameters reads the first record of the object, and the next save goes
into that one. The URL keeps the `Id` of the record that was opened, so the URL proves nothing. Whenever a check
clicks such an action, compare the record itself:

1. Open a record that is NOT the first of its object — on the first one the defect does not show.
2. Before the click, note its `Id` and the values that identify it (name, number).
3. After the page has refreshed, read those values from the page again. With the request hook, also read the last
   `SelectQuery` of the page's entity: its response row has the same `Id`. With `page-smoke`, the read before the
   `click` and the reply of the `click` both list the `fields`.

A different value the action does not set, or a different `Id`, is a defect of the page, and nothing is saved on it.
Fix the reload as the clio guide `page-schema-handlers` says for `crt.LoadDataRequest`, then check again. `--verify`
reports the code form of it on the `record-reload-loses-parameters` row. Record the two values in the task's
`Browser checks:` line.

## When the check script fails, not the page

A script that clicks or reads through a browser surface fails for reasons of its own. Each of these cost one
migration several checks against a single item; rule them out before calling the page broken.

**A snack bar takes the click.** A save leaves a snack bar over the lower part of the page for several seconds,
and a click aimed at a grid cell or a button under it lands on the snack bar. Dismiss every open one, wait, then
click:

```js
document.querySelectorAll('simple-snack-bar button, .mat-mdc-snack-bar-container button, crt-snack-bar button')
  .forEach((b) => b.click());
```

Before calling a click lost, read what is under the point: `document.elementFromPoint(x, y)` naming a snack bar
or a `.cdk-overlay-container` child is this trap. With `page-smoke`, `click` already reports the toasts and
dialogs it met; read them off its reply.

**The page is not ready yet.** A Freedom page renders its shell before its data, so reading fields right after the
route change reads empty values. Poll for an element the page itself declares, once a second, up to a limit,
and read only after it is there:

```js
// replace SaveButton with an element name from the page body
!!document.querySelector('[data-item-marker="SaveButton"], crt-button[element-name="SaveButton"]');
```

`page-smoke` waits for readiness itself.

**The selector names the wrong class.** Freedom renders its own components, so a class taken from the underlying
library is often not on the page: an expansion panel's header is `crt-expansion-panel-header`, not
`mat-expansion-panel-header`, and a script using the second never expands a panel, so nothing inside it mounts.
Find elements by what the page body declares: `[data-item-marker="<element name>"]` or
`[element-name="<element name>"]` for a field, a button or a grid; a column header by its caption inside the grid
found that way; a row by the record's value in one of its cells. When a class still has to be named, take it from
the rendered page (the census walker above lists every `crt-*` element) instead of from memory.

## A TIMEOUT IS THE ANSWER, NOT A REASON TO RETRY

`execute_javascript` runs on the page's main thread. If the page blocks that thread, **no script can ever
return** — including `'probe:' + document.title`. So:

> One `Request timed out` from a tab that answered a moment ago **is the diagnosis**: the main thread is blocked,
> the page is broken, and no further script will tell you anything. Stop probing and go read the code you just
> saved.

The run that did not know this sent six more probes over eight minutes, one of which answered (the tab briefly
recovered), which encouraged two more. Retrying reads a coin, not a page.

What to do instead, in order: reload the tab once (a blocked thread can survive a soft navigation, because the
SPA never tears down); if it blocks again, the page is the problem — diff what you last wrote against a page that
works.

## The same list rows before and after an action that changes them

An action that writes rows of a list on the page (deactivate selected, close lines, set a status) can leave the list
with one row while the data is correct: a list reload that competes with the page's own re-read of the written rows is
cancelled, and the list is emptied. The rows come back only when the page is reopened, so the database proves nothing
about the list. Whenever a check clicks such an action, compare the rows on the page:

1. Open a record whose list has more than one row. Before the click, note how many rows the list shows and which ones.
2. Run the action with ONE row selected, then with ALL rows selected: the two differ in how the re-reads and a reload
   meet, so one passing proves little about the other. Use test records, because the action writes data.
3. After the list has settled, read the rows from the page again, not from the database.

The same rows must be there, with the changed values. A row that stops matching the list's own filter may leave the
list: that is not a defect. Any other missing row is one. It depends on timing, so one passing click does not clear a
page whose code reloads a list after writing its rows. Fix it as the clio guide `page-schema-code-architecture` says
for a bulk action, then check again. `--verify` reports the code form of it on the `list-reload-after-row-update` row.
Record both row counts in the task's `Browser checks:` line.

## The three failures worth suspecting first

Each is real, each shipped, each passed `validate-page`:

| Symptom | Cause | Check |
| --- | --- | --- |
| main thread blocks, `$Id` undefined | the page has no primary data source — `create-page` leaves the template's `#PrimaryDataSourceName()#` unexpanded (the Interface Designer expands it, not the CLI; `--entity-schema-name` only records a dependency) | `get-page` → `bundle.modelConfig.primaryDataSourceName` |
| `TypeError: … is not iterable` at `_setPredefinedColumnDefinitions` | a `crt.FileList` / `crt.DataGrid` with no `columns` array | the element's own `columns` in the merged `viewConfig` |
| `items attribute binding value is not supporting` | a collection component with no `items` binding and no `isCollection` attribute | the element's `items`, and the attribute it names |

All three are visible in `get-page` output — reading the schema back is faster than reading the DOM, and it works
while the tab is frozen. Both of the first two are now machine-checked by `--verify`; this table is what to do
when a page still fails and the gate is green.

## What a render check is evidence OF

A page that renders proves the body is loadable. It does not prove a deliverable is present: a field can be on
the page and bound to nothing, and the feed can be absent without an error. The `--verify` table stays the gate;
the browser closes the `☐ render` rows and nothing else.

Do not report "renders fine" as a verification result. Report what you opened, what the console said, and which
rows it closed.
