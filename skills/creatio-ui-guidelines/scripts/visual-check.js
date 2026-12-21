// Visual-check helpers for a rendered Freedom UI page (see references/visual-check.md).
// Paste the whole file into the browser's JavaScript tool on an open Creatio tab. It defines
// __vcCensus, __vcOverflow, __vcListFill, __vcSpacing, __vcButtons, __vcReport, __vcRects, __vcOverlay and __vcOverlayOff on window, keeps full results in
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
  // A panel on a tab (a field group, a related list) is not an island: the host already draws its card, and a
  // borderRadius keyword only adds a 1 px inner border there, so a radius or border on that div is a finding.
  const SCALE = [0, 8, 12, 16, 24, 32];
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
      // Every panel's host paints the theme's base colour with an 8 px radius (10.3.1338), so a panel is an island
      // wherever that colour differs from what it sits on: the grey side column, not a white tab.
      const under = node => {
        for (let p = node.parentElement; p; p = p.parentElement) {
          const b = getComputedStyle(p).getPropertyValue('background-color');
          if (!blank(b)) return b;
        }
        return '';
      };
      const host = panel ? getComputedStyle(el).getPropertyValue('background-color') : '';
      const island = panel && !blank(host) && host !== under(el);
      const radius = !/^(0px ?)+$/.test(g('border-radius') || '0px');
      const border = ['top', 'right', 'bottom', 'left'].some(side => g(`border-${side}-style`) !== 'none' && g(`border-${side}-width`) !== '0px');
      // A colour equal to the card it sits on is invisible, so only a tint that shows is a finding.
      const bg = g('background-color'), base = panel && (blank(host) ? under(el) : host);
      const tint = panel && !blank(bg) && bg !== base;
      if (panel && !island && (radius || border || tint)) {
        const drawn = [border && 'a border', radius && `radius ${g('border-radius')}`, tint && `background ${bg}`]
          .filter(Boolean).join(' and ');
        out.push(`PANEL BORDER | ${name} (${tag}) | ${drawn} inside the host's card; a panel on a tab is not an island: `
          + 'drop its borderRadius, color and island padding (a side-column island keeps them)');
      }
      const card = panel ? island : (!blank(g('background-color')) || radius || border);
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
      `Minimum check — <page>, reference <schema name>, window.innerWidth ${store.overflow_ours_width ?? NOT_MEASURED}, height ${innerHeight}; right panel open: ${look}`,
      `${TAB}: cut values/headers ${counted(cuts, cut)}; clipped ${counted(cuts, clip)}; `
        + `lists that scroll sideways ${look} names and hidden columns (elements scrolling: ${scrolling});`,
      `       list fill (innerWidth ${store.listFill_width ?? NOT_MEASURED}) ${fillText(fresh('listFill'))}; panel toolbar buttons ${look};`,
      `       spacing ${spacingText(fresh('spacing'))};`,
      `       holes ${look}; rule-driven states looked at ${look}; wrapped labels/values ${look};`,
      `       chips ${look}; panel chevrons ${look};`,
      `       metric row ${look};`,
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

  return 'installed: __vcCensus, __vcOverflow, __vcListFill, __vcSpacing, __vcButtons, __vcReport, __vcRects, __vcOverlay, __vcOverlayOff';
})();
