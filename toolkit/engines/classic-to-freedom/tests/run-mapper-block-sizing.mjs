// BLOCK HEIGHTS (fixture `mbcontract-v4-recorded`: the delivery-note and return-note pages built from
// `PageWithAreaFreedomTemplate`, three blocks in three rows of a content area that keeps the template's `1fr`). A block
// of fields is as high as its fields unless its row shares the window's height. Checked through the plan text, the
// `--verify` table and the row-size rule itself.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures.
import fs from "node:fs";
import path from "node:path";
import { CONTENT_ROWS, stretchedBlocks } from "../engine/block-sizing.mjs";

export function runBlockSizingChecks({ check, verifyCtx, resolveVk, renderVerify, result, opts, childPlan, FIX }) {
  const load = (f) => JSON.parse(fs.readFileSync(path.join(FIX, f), "utf8"));
  const DN = load("mbcontract-v4-recorded/bundle-child-mbdeliverynote.json").viewConfig;
  const RN = load("mbcontract-v4-recorded/bundle-child-mbreturnnote.json").viewConfig;
  const TABBED = load("applicants-recorded/built-main.json");
  const isField = (n) => /^crt\.(Input|ComboBox)$/.test(n.type || "");
  const wrapperOf = (node) => {
    for (const n of Array.isArray(node) ? node : node.items || []) {
      if (n.name === "CardContentWrapper") return n;
      const inner = wrapperOf(n);
      if (inner) return inner;
    }
    return null;
  };
  const withRows = (viewConfig, rows) => { const copy = structuredClone(viewConfig); wrapperOf(copy).rows = rows; return copy; };
  const row = (viewConfig) => resolveVk({ type: "blockheight" }, verifyCtx({ pages: { main: { viewConfig } } }, "main"));

  check("block heights: the recorded delivery-note and return-note pages keep the template's `1fr` over three rows — the row is open, names the container, both blocks above the list, and the value to set",
    () => [DN, RN].every((v) => { const r = row(v); return r[2] === "unverified" && r[1].includes("`CardContentWrapper` (`rows: \"1fr\"`)")
      && r[1].includes("`TopAreaProfileContainer`, `HeaderContainer`") && !r[1].includes("`Tabs`") && r[1].includes(CONTENT_ROWS); }),
    () => [row(DN), row(RN)]);
  check("block heights: the same pages with content-sized rows are ✅, and with `auto` rows stay open, because the content area is stretched",
    () => [DN, RN].every((v) => row(withRows(v, CONTENT_ROWS))[2] === "ok" && row(withRows(v, "auto"))[2] === "unverified"),
    () => [row(withRows(DN, CONTENT_ROWS)), row(withRows(DN, "auto"))]);
  check("block heights: a list of row sizes that lets only the last row take the rest of the window is ✅; one that lets the first row take it is not",
    () => row(withRows(DN, ["max-content", "max-content", "1fr"]))[2] === "ok"
      && row(withRows(DN, ["minmax(max-content, 1fr)", "max-content", "max-content"]))[1].includes("stretches `TopAreaProfileContainer` "),
    () => [row(withRows(DN, ["max-content", "max-content", "1fr"])), row(withRows(DN, ["minmax(max-content, 1fr)", "max-content", "max-content"]))]);
  const tabbed = TABBED.viewConfig || Object.values(TABBED.pages || {})[0]?.viewConfig;
  check("block heights: a tabbed page keeps `1fr` over one row, and is ✅",
    () => wrapperOf(tabbed).rows === "1fr" && row(tabbed)[2] === "ok", () => row(tabbed));

  const block = (name, layoutConfig) => ({ name, type: "crt.FlexContainer", layoutConfig, items: [{ name: name + "F", type: "crt.Input" }] });
  const found = (grid) => stretchedBlocks([{ name: "G", type: "crt.GridContainer", ...grid }], isField).flatMap((f) => f.blocks);
  const two = [block("A", { row: 1 }), block("B", { row: 2 })];
  check("block heights: `auto` rows and rows left out stretch a block only when the grid itself is stretched; an `fr` row does in any grid",
    () => found({ rows: "auto", items: two }).length === 0 && found({ items: two }).length === 0
      && found({ stretch: true, items: two })[0] === "A" && found({ rows: "1fr", items: two })[0] === "A",
    () => [found({ rows: "auto", items: two }), found({ stretch: true, items: two }), found({ rows: "1fr", items: two })]);
  check("block heights: a side block that runs to the last row, and a row with no field in it, are not reported",
    () => found({ rows: "1fr", items: [block("Side", { row: 1, rowSpan: 2 }), block("End", { row: 1, rowSpan: -1 }), block("B", { row: 2 })] }).length === 0
      && found({ rows: "1fr", items: [{ name: "Chart", type: "crt.ChartWidget", layoutConfig: { row: 1 } }, block("B", { row: 2 })] }).length === 0,
    () => found({ rows: "1fr", items: [block("Side", { row: 1, rowSpan: 2 }), block("End", { row: 1, rowSpan: -1 }), block("B", { row: 2 })] }));

  check("block heights: a field under another array of the block than `items` counts, a list's `columns` do not",
    () => found({ rows: "1fr", items: [{ name: "Card", type: "crt.FlexContainer", layoutConfig: { row: 1 }, tools: [{ name: "F", type: "crt.Input" }] }, block("B", { row: 2 })] })[0] === "Card"
      && found({ rows: "1fr", items: [{ name: "List", type: "crt.DataGrid", layoutConfig: { row: 1 }, columns: [{ name: "F", type: "crt.Input" }] }, block("B", { row: 2 })] }).length === 0);

  const table = (pages) => renderVerify(result, opts, { pages });
  const layoutRows = (v) => v.rows.filter((r) => r.vkType === "blockheight");
  const open = table({ main: { viewConfig: DN } });
  const fixed = table({ main: { viewConfig: withRows(DN, CONTENT_ROWS) } });
  check("block heights: `--verify` carries one row per page, open for the builder on a stretched page and closed once the rows follow the content",
    () => layoutRows(open).find((r) => r.pageKey === "main")?.outcome === "unverified" && layoutRows(open).find((r) => r.pageKey === "main")?.owner === "builder"
      && layoutRows(fixed).find((r) => r.pageKey === "main")?.outcome === "ok" && open.unverified === fixed.unverified + 1
      && layoutRows(open).every((r) => r.pageKey !== "list"),
    () => ({ open: layoutRows(open), fixed: layoutRows(fixed) }));
  check("block heights: a page that was not read back or not built leaves the row unchecked, never ✅ and never open",
    () => [{}, { main: false }].every((pages) => {
      const main = layoutRows(table(pages)).filter((r) => r.pageKey === "main");
      return main.length === 1 && main[0].outcome === "skip" && main[0].kind === "info";
    }),
    () => layoutRows(table({})));
  check("block heights: the plan of a child page on the grid template states the container and the exact row size",
    () => childPlan.includes("`CardContentWrapper`") && childPlan.includes(`"rows": "${CONTENT_ROWS}"`), () => childPlan.slice(0, 1500));
}
