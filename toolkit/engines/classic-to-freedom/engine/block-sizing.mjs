// BLOCK HEIGHTS ON A BUILT PAGE. The platform applies a grid's string `rows` as `grid-auto-rows`, so one value sizes
// every row, and a container with `stretch: true` fills the window. Some row sizes then share height between the rows
// instead of following their content: an `fr` row is as high as every other `fr` row, and an `auto` row of a stretched
// grid takes an equal part of what is left. A block of fields in such a row is higher than its fields, with an empty
// area under them. `PageWithAreaFreedomTemplate` ships its content area that way (`rows: "1fr"`, `stretch: true`)
// around ONE block, where it does no harm; the template's other blocks are the ones a migration adds.
// Pure: reads a merged `viewConfig`, imports nothing.

// The row size that follows the content, and the one the platform's own field containers use.
export const CONTENT_ROWS = "minmax(max-content, 32px)";
// The content area of the template, the container the rule is about on a page built from it.
const AREA_TEMPLATE_CONTENT = "CardContentWrapper";
// The rule as the plan states it for a page on that template.
export const BLOCK_ROWS_RULE = `merge \`${AREA_TEMPLATE_CONTENT}\` with \`"rows": "${CONTENT_ROWS}"\``
  + " as soon as it holds blocks in more than one row: the template's `1fr` (and `auto`) stretches every block to an equal part of the window";

// Whether a page can hold blocks of fields: every page but the list.
export const holdsBlocks = (pageKey) => pageKey !== "list";

const GRID = "crt.GridContainer";
const isNode = (n) => !!n && typeof n === "object";
const childrenOf = (n) => (Array.isArray(n.items) ? n.items.filter(isNode) : []);
// The maximum of a track size: the second argument of `minmax()`, else the size itself.
function trackMax(size) {
  const s = String(size ?? "auto").trim();
  if (!s.startsWith("minmax(")) return s;
  return s.slice(s.indexOf(",") + 1, s.lastIndexOf(")")).trim();
}
// Whether a row of this size takes height its content does not need. `auto` does so only in a stretched container.
function sharesHeight(size, stretched) {
  const max = trackMax(size);
  return max.endsWith("fr") || (stretched && max === "auto");
}
// The size of row `n` (1-based): a string sizes every row, an array sizes its own rows and leaves the rest `auto`.
const rowSize = (rows, n) => (Array.isArray(rows) ? rows[n - 1] : rows) ?? "auto";
// The rows a child covers as `{ first, last }`, or null for a child that states no row. A span of -1 runs to the end.
function rowsOf(child) {
  const { row, rowSpan = 1 } = child.layoutConfig || {};
  if (!Number.isInteger(row)) return null;
  return { first: row, last: rowSpan === -1 ? Infinity : row + rowSpan - 1 };
}
// Components sit under any array of a node (`items`, `tools`, `actions`), except `columns`, which is a list's data.
function holdsField(node, isField) {
  return isField(node) || Object.entries(node).some(([key, v]) => key !== "columns" && Array.isArray(v)
    && v.filter(isNode).some((c) => holdsField(c, isField)));
}
// The stretched blocks of one grid. The last row is left out: a page may give its list or tabs the rest of the window.
function stretchedIn(grid, isField) {
  const placed = childrenOf(grid).map((node) => ({ node, rows: rowsOf(node) })).filter((c) => c.rows);
  const end = Math.max(0, ...placed.map((c) => (c.rows.last === Infinity ? c.rows.first : c.rows.last)));
  return placed.filter(({ node, rows }) => {
    if (rows.last >= end || isField(node) || !holdsField(node, isField)) return false;
    for (let n = rows.first; n <= rows.last; n++) if (sharesHeight(rowSize(grid.rows, n), grid.stretch === true)) return true;
    return false;
  }).map(({ node }) => node.name || "?");
}
// Every grid of the page that stretches a block of fields, as `{ grid, rows, blocks }`. `isField` says whether a node is
// a field control.
export function stretchedBlocks(viewConfig, isField) {
  const found = [];
  const visit = (node) => {
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (!isNode(node)) return;
    if (node.type === GRID) {
      const blocks = stretchedIn(node, isField);
      if (blocks.length) found.push({ grid: node.name || "?", rows: node.rows ?? "auto", blocks });
    }
    Object.values(node).forEach(visit);
  };
  visit(viewConfig);
  return found;
}
