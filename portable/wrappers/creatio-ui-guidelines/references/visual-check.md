# Visual check of the rendered page

Use this reference to check a built or edited Freedom UI page in the browser for visual defects that no rule names: a border the native page does not draw, a padding one step off, a caption cut by its container, a tab marker a pixel off its rule. The checklists in `review-checklists.md` catch what is written down; this file catches what is not, by comparing the rendered page with a native Creatio page on the same template and by measuring instead of looking. The helpers in *Install the visual-check helpers* below read the page without changing it and run in the browser tool's JavaScript execution (for example `javascript_tool`); browser surfaces name their tools differently, so the tool names are examples.

## Measure, do not eyeball

Three facts decide how a rendered page is checked:

- **A screenshot finds the big surfaces; a measurement and a difference overlay find the craft.** A full-page look catches a missing island or a page that reads as one flat sheet, not letter-spacing, a marker off its rule, a radius one step too large, or a hairline present on one page and absent on the other.
- **Clipping hides overflow, and a screenshot confirms the lie.** Content wider than its container looks perfect when an ancestor clips it. Overflow is a measurement (`scrollWidth` against `clientWidth`), never a look.
- **A measurement is evidence, not a target.** Values the helpers print (pixels, `rgb()` colours) describe what the native page renders. Never type them into a page body: the fix is the component's native input or the removal of a custom style (clio `page-modification-design` principle 3).

## The minimum check (the measurements of the judge and of an audit)

These five are what the page judge measures with (`page-judge.md`) and what a full audit runs; each is a measurement or a look with a result to report. The criteria come from `get-guidance name=page-modification-layout` (balance, islands, spacing grid, alignment) and the files of this skill; this section is how to measure them.

1. **Style census** against a native reference on the same template, and against the stand page a followed convention came from — *Choose the native reference*, *Compare computed styles with the reference*.
2. **Overflow** at the check window (*Terms* in `SKILL.md`), with the navigation panel and the right panels closed — *Measure overflow and clipping*; of the panel-open states, only the navigation panel expanded is checked, for sideways scroll alone (`page-judge.md`). Every check of the rendered page runs at this width (`window.innerWidth` 1440–1600, never 1920 px; `window.innerHeight` 780–880): cut values and headers, horizontal scroll, list fill, metric titles on one line, the first screen. A page that fits only a wider window fails; size columns, tiles and titles so values stay whole, and scroll a list sideways only as the last resort, values whole (clio `page-modification-fields-and-lists`, *List columns*).
   - **Get the width** by resizing the browser window (`resize_window` or its equivalent) and confirming `window.innerWidth` before measuring, at 100 % browser zoom (`Math.round(outerWidth / innerWidth * 100)`; reset it with Ctrl/Cmd+0, since a zoomed tab reports a smaller window); CSS `zoom`, a page scale or a narrowed container do not count. **Cannot resize** → the width line is *Not checked* with the reason.
3. **Zoomed crops of each island**, its header and its button row, next to the same crops of the reference — *Inspect zoomed crops*.
4. **Holes and empty width**, looked for on the screenshot of each tab, in every state a rule changes; a defect your own screenshot shows is a defect, even when no measurement flags it. Look for:
   - a gap or empty grid row left by a hidden field — put a record in each state a rule hides or shows (clio `page-modification-containers`, *Flex or grid*);
   - an empty cell with filled cells after it, or a conditional field alone in its row while its partner sits elsewhere (clio `page-modification-fields-and-lists`, *Field layout and order*);
   - a list whose columns stop short of its panel (read it with `__vcListFill()`, not by eye), or a record-page field group whose values use less than half of its row (clio `page-modification-fields-and-lists`, *List columns*, *Field layout and order*);
   - a label or value wrapped where the column could hold it on one line (field label, timer, chip); an island, group or panel with one field (clio `page-modification-fields-and-lists`, *Field groups*); a timer on an empty date;
   - an island or tile mostly empty: fewer rows of its grid would show it whole (`__vcFill()` points to it, *Measure spacing*).
5. **Spacing on the grid**, measured with `__vcSpacing()` (*Measure spacing*): every gap and padding of a container you added is a step of the scale, and every island you added has the padding of its recipe (clio `page-modification-layout`, *Spacing grid*; `page-modification-layout`, *Islands*). A line for a tab or template container you did not add or change is noted, not fixed.

**A finding on anything that was on the page before this task is reported, not fixed**, also when the task changed something else on the same component: change it only after the user's yes (clio `page-modification-design`, principle 2). This holds for every check in this file.

Run them on every tab of the page, not only the first one: lists and charts sit on the other tabs. Opening the page to see that its data loaded is not this check.

An audit that runs these ends with this block (pass/fail): copy it and fill every line, one line per tab, numbers measured, not estimated. Checking in your own way and describing it in prose does not replace the block.

After the measurements on a tab, run `__vcReport('<tab>')`: it prints the block with the measured lines filled from what the helpers stored (window width, cuts, clipped containers, scrolling elements, list fill, spacing, island fill, census) and a warning when a measurement was taken at the wrong width, not at all, or is the one already reported for another tab; paste it and fill every `<look>` field from the screenshots.

```text
Minimum check — <page>, reference <schema name>, window.innerWidth <1440–1600>, height <780–880>, panels closed
<Tab>: cut values/headers <n> (<where>); clipped <n> (<where>); lists that scroll sideways <none | names and hidden columns>;
       list fill <all fill | names and empty px from __vcListFill>; panel toolbar buttons <width px each>;
       spacing <on the scale, islands on the recipe | containers off the scale or islands off the recipe, from __vcSpacing>;
       holes <none | where>; rule-driven states looked at <all | which not>; wrapped labels/values <none | which>;
       chips <every value coloured by meaning | values with no colour or off their meaning>; panel chevrons <one style | styles found>;
       metric row <tiles equal width yes/no; titles on one line yes/no; values level yes/no>; island fill <every island at least half full | islands under 50 %, from __vcFill>;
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

Paste the script below into the browser's JavaScript tool (for example `javascript_tool`) once in the open Creatio tab. It defines `__vcCensus`, `__vcOverflow`, `__vcListFill`, `__vcSpacing`, `__vcButtons`, `__vcFill`, `__vcReport`, `__vcRects`, `__vcOverlay` and `__vcOverlayOff` on `window`, keeps full results in `window.__visualCheck`, and returns the list of installed helpers; it changes nothing on the page except the temporary frame `__vcOverlay` adds. The functions survive an in-app route change (clicking through, or setting `location.hash`), so open the reference and the page under review by route in the same tab; a reload or a typed URL discards them, and then the script is pasted again.

Output is paged at twelve lines because browser tools cut long results; read the rest with the `slice(12)` expression the output prints.

```js
// Visual-check helpers for a rendered Freedom UI page (see *Install the visual-check helpers* below).
// Paste the whole file into the browser's JavaScript tool on an open Creatio tab. It defines
// __vcCensus, __vcOverflow, __vcListFill, __vcSpacing, __vcButtons, __vcFill, __vcReport, __vcRects, __vcOverlay and __vcOverlayOff on window, keeps full results in
// window.__visualCheck, and returns the list of installed helpers. It changes nothing on the page except
// the temporary overlay frame that __vcOverlay adds and __vcOverlayOff removes.
(() => {
  const store = window.__visualCheck = window.__visualCheck || {};
  // The shell is the same on both pages; the page body and any open dialog are what differ.
  const roots = () => {
    const s = document.querySelectorAll('crt-navigation-schema-outlet, .cdk-overlay-container');
    return s.length ? [...s] : [document];
  };
  const each = (root, fn) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) each(el.shadowRoot, fn);
      fn(el);
    }
  };
  // Tool output is often cut after a few thousand characters: print one page, keep the rest.
  const page = (key, head, lines) => {
    store[key] = lines;
    const more = lines.length > 12 ? [`... ${lines.length - 12} more: __visualCheck.${key}.slice(12)`] : [];
    return [head, ...lines.slice(0, 12), ...more].join('\n');
  };
  const blank = v => !v || v === 'none' || v === 'normal' || v === 'transparent'
    || /^(0px ?)+$/.test(v) || /rgba\([^)]*,\s*0\)$/.test(v) || /\/\s*0\)$/.test(v);
  const sides = f => {
    const v = ['top', 'right', 'bottom', 'left'].map(side => f(side));
    return v.every(x => x === v[0]) ? v[0] : v.join(' ');
  };
  const PROPS = ['border', 'radius', 'shadow', 'background', 'padding', 'gap'];
  const styleOf = el => {
    const cs = getComputedStyle(el), g = p => cs.getPropertyValue(p);
    const edge = side => {
      const width = g(`border-${side}-width`), style = g(`border-${side}-style`);
      return style === 'none' || width === '0px' ? '-' : [width, style, g(`border-${side}-color`)].join(' ');
    };
    const border = sides(edge);
    const img = g('background-image');
    const out = {
      border: border === '-' ? '' : border,
      radius: g('border-radius'),
      shadow: g('box-shadow'),
      background: [g('background-color'), img === 'none' ? '' : img.slice(0, 60)].filter(x => !blank(x)).join(' + '),
      padding: sides(s => g(`padding-${s}`)),
      gap: g('row-gap') === g('column-gap') ? g('row-gap') : `${g('row-gap')} / ${g('column-gap')}`,
    };
    for (const p of PROPS) if (blank(out[p])) delete out[p];
    return out;
  };
  const shown = el => {
    const b = el.getBoundingClientRect();
    return b.width > 0 && b.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };

  window.__vcCensus = (MODE, INNER = false) => {
    const rows = [];
    for (const root of roots()) each(root, el => {
      const name = el.getAttribute('element-name');
      if (!name || !shown(el)) return;
      const tag = el.tagName.toLowerCase();
      rows.push({ tag, name, style: styleOf(el) });
      if (INNER) for (const c of el.querySelectorAll('*')) {
        if (c.closest('[element-name]') !== el || !shown(c)) continue;
        const s = styleOf(c);
        if (Object.keys(s).length) rows.push({ tag: `${tag} > ${c.tagName.toLowerCase()}`, name, style: s });
      }
    });
    const sigs = {};
    for (const r of rows) for (const p of PROPS) if (r.style[p]) {
      const k = `${r.tag} | ${p}: ${r.style[p]}`;
      if (!sigs[k]) sigs[k] = [];
      sigs[k].push(r.name);
    }
    store[`census_${MODE}`] = sigs;
    const ref = store.census_reference;
    if (MODE === 'ours' && ref) {
      const extra = Object.keys(sigs).filter(k => !ref[k]).map(k => `+ ${k}   <- ${sigs[k].slice(0, 4).join(', ')}`);
      const lack = Object.keys(ref).filter(k => !sigs[k]).map(k => `- ${k}`);
      return page('census_diff', `ours vs reference: ${extra.length} only in ours (+), ${lack.length} only in the reference (-)`, [...extra, ...lack]);
    }
    const styleText = r => PROPS.filter(p => r.style[p]).map(p => `${p}: ${r.style[p]}`).join(' | ');
    const table = rows.filter(r => Object.keys(r.style).length).map(r => `${r.tag} ${r.name} | ${styleText(r)}`);
    return page(`census_${MODE}_lines`, `${MODE}: ${rows.length} named components, ${table.length} styled`, table);
  };

  window.__vcOverflow = (MODE, MIN = 8) => {
    const found = [];
    for (const root of roots()) each(root, el => {
      if (/^(svg|mat-icon|img)$/i.test(el.tagName)) return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || el.clientWidth < 4 || el.clientHeight < 4) return;
      const dx = el.scrollWidth - el.clientWidth, dy = el.scrollHeight - el.clientHeight;
      let kind = '';
      if (dx > 4 && cs.textOverflow === 'ellipsis') kind = 'text cut by ellipsis';
      else if (dx >= MIN && /hidden|clip/.test(cs.overflowX)) kind = 'clipped horizontally';
      else if (dx >= MIN && /auto|scroll/.test(cs.overflowX)) kind = 'scrolls horizontally';
      else if (dy >= MIN && /hidden|clip/.test(cs.overflowY)) kind = 'clipped vertically';
      if (!kind) return;
      const h = el.closest('[element-name]'), tag = el.tagName.toLowerCase();
      found.push({ key: `${kind} | ${h ? h.tagName.toLowerCase() : '-'} > ${tag}`,
        line: `${kind} | ${h ? h.getAttribute('element-name') : '-'} > ${tag} | shows ${el.clientWidth}x${el.clientHeight} of ${el.scrollWidth}x${el.scrollHeight} | "${(el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"` });
    });
    store[`overflow_${MODE}`] = found;
    store[`overflow_${MODE}_width`] = innerWidth;
    store[`overflow_${MODE}_seq`] = store.seq = (store.seq || 0) + 1;
    const ref = MODE === 'ours' && store.overflow_reference;
    const keep = ref ? found.filter(f => f.key.startsWith('text cut') || !ref.some(r => r.key === f.key)) : found;
    return page(`overflow_${MODE}_lines`, `${MODE}: ${found.length} overflowing, ${keep.length} listed`
      + (ref ? ' (every ellipsis cut, other kinds only where the reference has none)' : ''), keep.map(f => f.line));
  };

  // A list whose columns stop short of its width gets a filler column (mat-column-autoResized) that holds
  // the empty part between the last data column and the toolbar column. Its width is the unused width.
  // The class is internal to the grid, so without it the empty part is the list's width minus its columns:
  // a renamed class must not turn every list into a silent "fills".
  const gridFill = (grid, MAX_SHARE) => {
    const g = grid.getBoundingClientRect();
    const h = grid.closest('[element-name]');
    const name = h ? h.getAttribute('element-name') : '-';
    const head = grid.querySelector('tr.mat-mdc-header-row');
    if (!head) return `UNKNOWN | ${name} | no header row, fill not measured`;
    const cells = [...head.children];
    const filler = cells.find(th => th.classList.contains('mat-column-autoResized'));
    const data = cells.filter(th => th !== filler && !th.classList.contains('crt-toolbar-cell') && shown(th));
    const used = cells.filter(th => th !== filler && shown(th)).reduce((s, th) => s + th.getBoundingClientRect().width, 0);
    const empty = Math.round(filler ? filler.getBoundingClientRect().width : Math.max(0, g.width - used));
    const share = g.width ? empty / g.width : 0;
    return `${share > MAX_SHARE ? 'EMPTY WIDTH' : 'fills'} | ${name} | `
      + `list ${Math.round(g.width)} px, ${data.length} columns, empty ${empty} px (${Math.round(share * 100)}%)`
      + (filler ? '' : ', no filler column: width minus columns');
  };
  window.__vcListFill = (MAX_SHARE = 0.1) => {
    const out = [];
    for (const root of roots()) for (const grid of root.querySelectorAll('crt-data-grid')) {
      if (shown(grid)) out.push(gridFill(grid, MAX_SHARE));
    }
    store.listFill_width = innerWidth;
    store.listFill_seq = store.seq = (store.seq || 0) + 1;
    return page('listFill', `${out.length} lists at window.innerWidth ${innerWidth}; a share over `
      + `${Math.round(MAX_SHARE * 100)}% is a finding`, out);
  };


  // The spacing grid: every gap and padding of a layout container is on one scale, and a card keeps the
  // island recipe's padding (page-modification-layout, Spacing grid and Islands). Containers
  // only: a component's own inner spacing is the platform's. A crt.ExpansionPanel counts too, because a
  // collapsible island in the side column is the panel itself; it puts its padding, colour and radius classes
  // on its first inner div, not on the host (whose own 8px radius every panel has), so that div is what is read.
  const SCALE = [0, 8, 12, 16, 24, 32];
  const underColour = node => {
    for (let p = node.parentElement; p; p = p.parentElement) {
      const b = getComputedStyle(p).getPropertyValue('background-color');
      if (!blank(b)) return b;
    }
    return '';
  };
  const edges = g => ({
    radius: !/^(0px ?)+$/.test(g('border-radius') || '0px'),
    border: ['top', 'right', 'bottom', 'left'].some(side => g(`border-${side}-style`) !== 'none' && g(`border-${side}-width`) !== '0px'),
  });
  // Every panel's host paints the theme's base colour with an 8 px radius (10.3.1338), so a panel is an island
  // wherever that colour differs from what it sits on: the grey side column, not a white tab. On a tab the host
  // already draws the card: a borderRadius keyword only adds a 1 px inner border, and a colour equal to the card
  // is invisible, so only an edge or a tint that shows is reported.
  const panelLook = (el, g) => {
    const host = getComputedStyle(el).getPropertyValue('background-color'), under = underColour(el);
    if (!blank(host) && host !== under) return { island: true, drawn: '' };
    const { radius, border } = edges(g), bg = g('background-color');
    const tint = !blank(bg) && bg !== (blank(host) ? under : host);
    const drawn = [border && 'a border', radius && `radius ${g('border-radius')}`, tint && `background ${bg}`];
    return { island: false, drawn: drawn.filter(Boolean).join(' and ') };
  };
  window.__vcSpacing = (RECIPE = [16, 24, 16, 24]) => {
    const out = [];
    for (const root of roots()) each(root, el => {
      const name = el.getAttribute('element-name');
      const panel = /^crt-expansion-panel$/i.test(el.tagName);
      if (!name || !(panel || /-container$/i.test(el.tagName)) || !shown(el)) return;
      const box = panel ? el.firstElementChild : el;
      if (!box || (panel && box.tagName !== 'DIV')) return;
      const cs = getComputedStyle(box), g = p => cs.getPropertyValue(p);
      const px = v => (v === 'normal' || v === '' ? 0 : Number.parseFloat(v));
      const pad = ['top', 'right', 'bottom', 'left'].map(side => px(g(`padding-${side}`)));
      const vals = { 'padding-top': pad[0], 'padding-right': pad[1], 'padding-bottom': pad[2], 'padding-left': pad[3],
        'row-gap': px(g('row-gap')), 'column-gap': px(g('column-gap')) };
      const off = Object.entries(vals).filter(([, v]) => !SCALE.includes(Math.round(v))).map(([k, v]) => `${k} ${v}px`);
      const tag = el.tagName.toLowerCase();
      if (off.length) out.push(`OFF SCALE | ${name} (${tag}) | ${off.join(', ')}`);
      const look = panel ? panelLook(el, g) : null;
      if (look?.drawn) out.push(`PANEL BORDER | ${name} (${tag}) | ${look.drawn} inside the host's card; compare with `
        + 'the native panel in the same place and drop what it does not draw (borderRadius, color, island padding)');
      const { radius, border } = edges(g);
      const card = panel ? look.island : (!blank(g('background-color')) || radius || border);
      const ps = a => a.map(v => `${v}px`).join(' ');
      if (card && pad.some((v, i) => v !== RECIPE[i])) out.push(`OFF RECIPE | ${name} (${tag}) | padding ${ps(pad)}, recipe ${ps(RECIPE)} (top right bottom left)`);
    });
    store.spacing_seq = store.seq = (store.seq || 0) + 1;
    return page('spacing', `${out.length} spacing findings; the scale is ${SCALE.join(', ')} px`, out);
  };

  // Buttons of one row render at one height; a button given a size of its own stands a step off its neighbours.
  window.__vcButtons = () => {
    const rows = new Map();
    for (const root of roots()) each(root, el => {
      const name = el.getAttribute('element-name');
      if (!name || !/^crt-button$/i.test(el.tagName) || !shown(el)) return;
      const row = el.parentElement;
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row).push([name, Math.round(el.getBoundingClientRect().height)]);
    });
    const out = [...rows.values()].filter(items => new Set(items.map(([, h]) => h)).size > 1)
      .map(items => `UNEVEN BUTTONS | ${items.map(([n, h]) => n + ' ' + h + 'px').join(', ')}`);
    return page('buttons', `${out.length} button rows of uneven height`, out);
  };

  // Island fill: an island or tile mostly empty is too big for what it holds. Its content is every visible leaf
  // (text, icon, image, chart, input), text measured tight with a Range; the share is the height its content rows
  // cover times the width from its leftmost to its rightmost content, both inside the island's padding.
  const LEAF = /^(svg|img|canvas|input|textarea|mat-icon)$/i;
  const tight = el => {
    if (LEAF.test(el.tagName) || typeof document.createRange !== 'function') return el.getBoundingClientRect();
    const r = document.createRange();
    r.selectNodeContents(el);
    return r.getBoundingClientRect();
  };
  const ownText = el => [...(el.childNodes || [])].some(n => n.nodeType === 3 && n.textContent.trim());
  const leaves = (node, out = []) => {
    for (const c of [...(node.children || []), ...(node.shadowRoot ? node.shadowRoot.children : [])]) {
      if (!shown(c)) continue;
      const nested = (c.children && c.children.length) || c.shadowRoot;
      if (LEAF.test(c.tagName) || (!nested && (c.innerText || c.textContent || '').trim()) || (nested && ownText(c))) out.push(c);
      if (nested && !LEAF.test(c.tagName)) leaves(c, out);
    }
    return out;
  };
  const surface = b => {
    const cs = getComputedStyle(b), g = p => cs.getPropertyValue(p), bg = g('background-color');
    return (!blank(bg) && bg !== underColour(b)) || edges(g).border;
  };
  const fillOf = (box, items) => {
    const cs = getComputedStyle(box), px = p => Number.parseFloat(cs.getPropertyValue(p)) || 0;
    const b = box.getBoundingClientRect();
    const inner = { left: b.left + px('padding-left'), right: b.right - px('padding-right'),
      top: b.top + px('padding-top'), bottom: b.bottom - px('padding-bottom') };
    const w = inner.right - inner.left, h = inner.bottom - inner.top;
    if (w <= 0 || h <= 0) return null;
    const rs = items.map(tight).map(r => ({ left: Math.max(r.left, inner.left), right: Math.min(r.right, inner.right),
      top: Math.max(r.top, inner.top), bottom: Math.min(r.bottom, inner.bottom) }))
      .filter(r => r.right > r.left && r.bottom > r.top).sort((x, y) => x.top - y.top);
    let rows = 0, top = null, bottom = null;
    for (const r of rs) {
      if (bottom !== null && r.top <= bottom) { bottom = Math.max(bottom, r.bottom); continue; }
      if (bottom !== null) rows += bottom - top;
      top = r.top; bottom = r.bottom;
    }
    if (bottom !== null) rows += bottom - top;
    const width = rs.length ? Math.max(...rs.map(r => r.right)) - Math.min(...rs.map(r => r.left)) : 0;
    return { share: (rows / h) * (width / w), rows, h, width, w, box: b };
  };
  window.__vcFill = (MIN_SHARE = 0.5) => {
    const out = [];
    let measured = 0;
    for (const root of roots()) each(root, el => {
      const name = el.getAttribute('element-name');
      if (!name || !shown(el) || /^crt-tab-panel/i.test(el.tagName)) return;
      const box = [el, el.firstElementChild].find(b => b && surface(b));
      const f = box && fillOf(box, leaves(el));
      if (!f) return;
      measured += 1;
      const r = Math.round;
      if (f.share < MIN_SHARE) out.push(`MOSTLY EMPTY | ${name} (${el.tagName.toLowerCase()}) | island ${r(f.box.width)}x${r(f.box.height)} px, `
        + `content fills ${r(f.share * 100)}% (rows ${r(f.rows)} of ${r(f.h)} px, width ${r(f.width)} of ${r(f.w)} px)`);
    });
    store.fill_seq = store.seq = (store.seq || 0) + 1;
    return page('fill', `${measured} islands measured, ${out.length} under ${Math.round(MIN_SHARE * 100)}%`, out);
  };

  // The measured part of the report block is printed from what the helpers stored, with a warning for a
  // measurement that is missing, taken at the wrong width or already reported for another tab; only an eye fills <look>.
  const NOT_MEASURED = '<not measured>';
  // The store keeps only the last run of each helper, so a tab whose measurements were skipped would
  // otherwise print the previous tab's numbers under its own name. Each measurement run belongs to the
  // first tab it was reported for until its helper runs again; on any other tab it is warned and left
  // unmeasured, however many times that tab is reported.
  const MEASURES = [
    ['overflow', 'overflow_ours_lines', 'overflow_ours_seq', "__vcOverflow('ours')"],
    ['list fill', 'listFill', 'listFill_seq', '__vcListFill()'],
    ['spacing', 'spacing', 'spacing_seq', '__vcSpacing()'],
    ['island fill', 'fill', 'fill_seq', '__vcFill()'],
  ];
  const staleCheck = TAB => {
    const owners = store.owners || (store.owners = {}), warn = [], stale = new Set();
    for (const [what, key, seqKey, run] of MEASURES) {
      if (!store[key]) continue;
      const owner = owners[key], seq = store[seqKey];
      if (owner && owner.seq === seq && owner.tab !== TAB) {
        warn.push(`${what} is the measurement already reported for ${owner.tab}: run ${run} on this tab`);
        stale.add(key);
      } else owners[key] = { tab: TAB, seq };
    }
    return { warn, stale };
  };
  // About 1470 px is the common laptop width; a little wider is fine, a 1920 px desktop is not the check.
  const offWidth = w => w < 1440 || w > 1600;
  const widthWarning = (what, measured, width, run) => {
    if (!measured) return `${what} not measured: run ${run} at a window about 1470 px wide`;
    if (offWidth(width)) return `${what} measured at window.innerWidth ${width}, not about 1470: resize the window (not the zoom) and run it again`;
    return null;
  };
  const measureWarnings = () => [
    widthWarning('overflow', store.overflow_ours_lines, store.overflow_ours_width, "__vcOverflow('ours')"),
    widthWarning('list fill', store.listFill, store.listFill_width, '__vcListFill()'),
    innerHeight < 780 || innerHeight > 880
      ? `window.innerHeight ${innerHeight}, not about 830: the first-screen rules are measured at this height; resize the window (not the zoom) and run it again`
      : null,
    store.spacing ? null : 'spacing not measured: run __vcSpacing()',
  ].filter(Boolean);
  const where = l => l.split(' | ')[1];
  const counted = (measured, list) => {
    if (!measured) return NOT_MEASURED;
    return list.length ? `${list.length} (${list.map(where).join(', ')})` : '0';
  };
  const fillText = fill => {
    if (!fill) return NOT_MEASURED;
    const gaps = fill.filter(l => !l.startsWith('fills'));
    return gaps.length ? gaps.join('; ') : 'all fill';
  };
  const spacingText = spacing => {
    if (!spacing) return NOT_MEASURED;
    if (!spacing.length) return 'on the scale, islands on the recipe';
    return spacing.map(l => l.split(' | ').slice(0, 2).join(' ')).join('; ');
  };
  const islandText = fill => {
    if (!fill) return NOT_MEASURED;
    return fill.length ? fill.map(l => l.split(' | ').slice(1).join(' ')).join('; ') : 'every island at least half full';
  };
  window.__vcReport = (TAB = '<tab>') => {
    const look = '<look>';
    const { warn: staleWarn, stale } = staleCheck(TAB);
    const fresh = key => (stale.has(key) ? null : store[key]);
    const cuts = fresh('overflow_ours_lines'), census = store.census_diff;
    const warn = [...staleWarn, ...measureWarnings()];
    const cut = (cuts || []).filter(l => l.startsWith('text cut'));
    const clip = (cuts || []).filter(l => l.startsWith('clipped'));
    // Every element that scrolls sideways is named, also where the reference scrolls the same way:
    // each list that scrolls is named in the report, so the reference filter does not apply here.
    const scroll = (cuts ? store.overflow_ours || [] : []).map(f => f.line).filter(l => l.startsWith('scrolls horizontally'));
    const scrolling = cuts ? (scroll.map(where).join(', ') || 'none') : NOT_MEASURED;
    const censusText = census ? census.length + ' differences from the reference' : '<not run>';
    return [
      ...warn.map(w => `WARNING: ${w}`),
      `Minimum check — <page>, reference <schema name>, window.innerWidth ${store.overflow_ours_width ?? NOT_MEASURED}, height ${innerHeight}, panels closed`,
      `${TAB}: cut values/headers ${counted(cuts, cut)}; clipped ${counted(cuts, clip)}; `
        + `lists that scroll sideways ${look} names and hidden columns (elements scrolling: ${scrolling});`,
      `       list fill (innerWidth ${store.listFill_width ?? NOT_MEASURED}) ${fillText(fresh('listFill'))}; panel toolbar buttons ${look};`,
      `       spacing ${spacingText(fresh('spacing'))};`,
      `       holes ${look}; rule-driven states looked at ${look}; wrapped labels/values ${look};`,
      `       chips ${look}; panel chevrons ${look};`,
      `       metric row ${look}; island fill ${islandText(fresh('fill'))};`,
      `       chart heights ${look}; legends ${look}; components among fields aligned ${look};`,
      `       first-screen: ${look}`,
      `Style census: ${censusText}`,
      `Crops compared: ${look}`,
      `Not checked: ${look}`,
    ].join('\n');
  };

  window.__vcRects = (SHOT_WIDTH = innerWidth) => {
    const k = SHOT_WIDTH / innerWidth, out = [];
    for (const root of roots()) for (const el of root.querySelectorAll('[element-name]')) {
      const cs = getComputedStyle(el), b = el.getBoundingClientRect();
      const card = !blank(cs.backgroundColor) || cs.borderTopStyle !== 'none'
        || /^crt-(expansion-panel|tab-panel-container)$/i.test(el.tagName);
      if (!card || b.width < 4 || b.height < 4 || b.bottom < 0 || b.top > innerHeight) continue;
      const r = [b.left, Math.max(b.top, 0), b.right, Math.min(b.bottom, innerHeight)].map(v => Math.round(v * k));
      out.push(`${el.getAttribute('element-name')} (${el.tagName.toLowerCase()}): [${r.join(', ')}]`);
    }
    return page('rects', `zoom regions in a ${SHOT_WIDTH}-wide screenshot frame (visible part only)`, out);
  };

  window.__vcOverlay = async (REF_URL, OURS_NAME, REF_NAME = OURS_NAME) => {
    document.getElementById('__vc_overlay')?.remove();
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const find = (doc, name) => doc.querySelector(`[element-name="${name}"]`);
    const ours = find(document, OURS_NAME);
    if (!ours) return `no element-name="${OURS_NAME}" on this page`;
    ours.scrollIntoView({ block: 'center' });
    const f = Object.assign(document.createElement('iframe'), { id: '__vc_overlay', src: REF_URL });
    Object.assign(f.style, { position: 'fixed', left: '0', top: '0', width: `${innerWidth}px`, height: `${innerHeight}px`,
      border: '0', mixBlendMode: 'difference', pointerEvents: 'none', zIndex: '2147483647' });
    document.body.appendChild(f);
    let theirs = null;
    for (let i = 0; i < 60 && !theirs; i++) {
      await sleep(500);
      try { theirs = find(f.contentDocument, REF_NAME); } catch (e) { f.remove(); return `frame refused: ${e.message}`; }
    }
    if (!theirs) { f.remove(); return `no element-name="${REF_NAME}" in the reference after 30 s`; }
    await sleep(1500);
    theirs.scrollIntoView({ block: 'center' });
    await sleep(500);
    const a = ours.getBoundingClientRect(), b = theirs.getBoundingClientRect();
    f.style.left = `${Math.round(a.left - b.left)}px`;
    f.style.top = `${Math.round(a.top - b.top)}px`;
    const box = r => `${Math.round(r.width)}x${Math.round(r.height)}`;
    return `overlay on: ours ${box(a)} at ${Math.round(a.left)},${Math.round(a.top)} (CSS px), reference ${box(b)}; `
      + 'zoom on that box, then remove it: __vcOverlayOff()';
  };
  window.__vcOverlayOff = () => { document.getElementById('__vc_overlay')?.remove(); return 'overlay removed'; };

  return 'installed: __vcCensus, __vcOverflow, __vcListFill, __vcSpacing, __vcButtons, __vcFill, __vcReport, __vcRects, __vcOverlay, __vcOverlayOff';
})();
```

## Compare computed styles with the reference

The style census lists, for every component that carries an `element-name`, the computed border, border radius, box shadow, background, padding and gap, and compares the two pages by **signature**: component tag + property + value. Element names are ignored in the comparison, so two native pages on the same template compare clean, and every line that does appear is a real difference in how a kind of component is drawn.

1. Install the helpers (previous section) on the reference page and run `__vcCensus('reference')`. Read the table once: it is the native vocabulary of this template — which containers are cards, which carry a hairline, which only space their children.
2. Open the page under review by in-app route and run `__vcCensus('ours')`. It prints the difference:
   - **`+` lines — only in ours.** Each is a finding: a border, shadow, radius, background or spacing the native page never draws on that kind of component. When this task wrote it, remove it (set the component's native input back, drop the `styles`/`classes`/`extraStyles` that carry it) or justify it as a deliberate, confirmed decision under clio `page-modification-design` principle 3. The names after `<-` are the page-body elements to fix; find them in `get-page`. A `+` line that matches a stand convention named in the plan (*Match existing styles* in `stand-and-components.md`) is expected, not a finding: list it as such, with the stand page it came from.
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
6. Rerun after every column width change, at the check window with the panels closed (step 2 of the minimum check; reload by in-app route, run again). Raise `MIN` (the second argument, in CSS pixels) only to silence sub-glyph noise, never to make a real cut disappear.
7. **Lookup chips.** After colouring a lookup (clio `lookup-colors`), confirm the chips render on the page and in a list, and run the rendered contrast check of *Non-text contrast, placeholders, and disabled controls* in `accessibility-and-colors.md`.

## Measure spacing

Spacing one step off the grid does not show in a screenshot. Measure it.

1. On the page under review run `__vcSpacing()`. It reads the computed padding and gaps of every named layout container (a tag ending in `-container`) and of every `crt-expansion-panel`, since a collapsible island in the side column is the panel itself; on a panel it reads the first inner element, which carries the panel's padding and colour, and it counts the panel as a card only where the panel's own white differs from what it sits on (the grey side column, not a white tab). A panel on a tab (a field group, a related list) is not an island: the host already draws its card. Components' own inner spacing is left to the platform.
2. `OFF SCALE` lines name a container with a gap or padding that is not 0, 8, 12, 16, 24 or 32 px. `OFF RECIPE` lines name a card (a container or panel with a background, a border or a radius) whose padding is not the island recipe, 16 px top and bottom and 24 px left and right (clio `page-modification-layout`, *Islands*); pass another recipe as `__vcSpacing([top, right, bottom, left])` when the stand's convention measures otherwise. `PANEL BORDER` lines name a panel on a tab whose inner element draws a border, a radius or a background that shows against its card: a `borderRadius` keyword on it adds a 1 px border inside the host's card that native tab panels do not have. Drop the keyword, the `color` and the island padding unless the reference panel in the same place draws them; a side-column island keeps its recipe.
3. Fix a finding through the container's `gap` and `padding` keywords (clio `page-modification-layout`, *Spacing grid*), never by typing the measured pixels. Run it on every tab and again after every fix.
4. **Button heights.** Run `__vcButtons()` on every tab. It groups the named buttons by row and prints `UNEVEN BUTTONS` with each height where one row mixes heights: a button you added at another size than its neighbours (clio `page-modification-actions`, *How a button stands*). Give your button the neighbour's `size`, or none where the neighbour has none, never a height in pixels.
5. **Island fill.** Run `__vcFill()` on every tab. For every island and tile (a named component, or its first inner element, that draws a background or a border on what it sits on), it measures how much of the box inside its padding the content fills: the height its content rows cover times the width from its leftmost to its rightmost content. `MOSTLY EMPTY` names each one under 50 %: a tile two rows high for one line of content, a queue island taller than its phrase. The line points to a place to look at, it is not a verdict: it is a defect when fewer rows of that grid would show the block whole, or when the row has content to give it. Fix it through the component's grid size (`rowSpan`, the grid's `rows`) or by moving content into it, never by padding.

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
