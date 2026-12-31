// The browser test of this folder: run it in the console of an open Creatio shell with the three pages of this folder
// saved. Each trial opens the parent record, makes ONE change of a row as the first action, and compares the total on
// the page and in the database with the sum of the rows, at once and after the parent is opened again. The actions of
// `BY_HAND` wait for you to make the change the console names. "Unrelated" sorts the list and adds a row to another
// parent: no total may change. Each trial keeps the page's log of events and recalculations. Keep the tab in front: a
// hidden tab slows its timers down.
(async (parentId, rounds = 3, actions = ["OwnPage", "MiniPage", "Add", "Delete", "DeleteInToolbar", "DeleteInRowMenu", "InListSaveAll", "InListPageSave", "Unrelated"], otherParentId = "7d1f7a52-0c1e-4b8e-9a51-000000000002") => {
  const WAYS = { UsrAmount: "event of the row", UsrAmountReload: "reload of the list", UsrAmountCompare: "comparison with the remembered list" };
  const BY_HAND = {
    DeleteInToolbar: "Select the last row of the list, delete it with the toolbar and answer Yes.",
    DeleteInRowMenu: "Delete the last row of the list with its own menu and answer Yes.",
    InListSaveAll: "Type a new total into the first row of the list and press Save all.",
    InListPageSave: "Type a new total into the first row of the list and press Save of the page."
  };
  const QUIET_MS = 2500;
  const sdk = await new Promise((resolve, reject) => window.require(["@creatio-devkit/common"], resolve, reject));
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = async (test, what) => {
    for (let i = 0; i < 120; i++) { const found = await test(); if (found) return found; await sleep(250); }
    throw new Error(`no ${what} after 30 s`);
  };
  const button = (caption) => [...document.querySelectorAll("button")].filter((b) => b.offsetParent && !b.disabled && b.innerText.trim() === caption).pop();
  const press = async (caption) => (await until(() => button(caption), `button ${caption}`)).click();
  const shown = (name) => {
    const text = document.querySelector(`[element-name="${name}"] input`)?.value;
    return text === undefined ? null : Number(text.replace(/[^\d.-]/g, ""));
  };
  let open = 0, lastEnd = 0;
  const original = window.fetch;
  window.fetch = async (...args) => {
    open++;
    try { return await original(...args); } finally { open--; lastEnd = performance.now(); }
  };
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function(...args) {
    open++;
    this.addEventListener("loadend", () => { open--; lastEnd = performance.now(); });
    return send.apply(this, args);
  };
  const quiet = async () => { lastEnd = performance.now(); await until(() => !open && performance.now() - lastEnd > QUIET_MS, "quiet page"); };
  const read = async (schema, column, attributes) => {
    const filter = new sdk.FilterGroup();
    filter.addSchemaColumnFilterWithParameter(sdk.ComparisonType.Equal, column, parentId);
    return (await sdk.Model.create(schema)).load({ attributes, parameters: [{ type: sdk.ModelParameterType.Filter, value: filter }] });
  };
  const sum = async () => (await read("UsrRowChangeItem", "UsrParent", ["Id", "UsrTotal"])).reduce((total, row) => total + row.UsrTotal, 0);

  const ways = async () => {
    const [stored] = await read("UsrRowChangeParent", "Id", ["Id", ...Object.keys(WAYS)]);
    return Object.fromEntries(Object.keys(WAYS).map((way) => [way, { page: shown(way), database: stored[way] }]));
  };
  const openParent = async () => {
    location.hash = `#Card/UsrRowChange_FormPage/edit/${parentId}`;
    await until(() => shown("UsrAmount") !== null && button("OwnPage"), "open parent page");
    await quiet();
  };
  const ACT = {
    async Delete() {
      await press("Delete");
      await press("Yes");
    },
    async Unrelated() {
      const model = await sdk.Model.create("UsrRowChangeItem");
      await model.insert({ UsrName: "Row of another parent", UsrTotal: 5, UsrParent: otherParentId });
      [...document.querySelectorAll("crt-data-grid [role=columnheader], crt-data-grid th")].find((h) => h.innerText.trim() === "Total")?.click();
    }
  };
  const byHand = async (action, before) => {
    console.log(BY_HAND[action]);
    await until(async () => (await sum()) !== before, "row changed by hand");
  };
  const edit = async (action) => {
    await press(action);
    await until(() => button("Plus 10"), "item page");
    await quiet();
    await press("Plus 10");
    await press("Save");
    await quiet();
    if (action !== "MiniPage" && button("Plus 10")) await press("Close");
  };

  async function trial(action) {
    location.hash = "#Desktop";
    await sleep(1500);
    const before = await sum();
    await (await sdk.Model.create("UsrRowChangeParent")).update(Object.fromEntries(Object.keys(WAYS).map((way) => [way, before])), [{ type: "primaryColumnValue", value: parentId }]);
    await openParent();
    window.rowChangeLog = [];
    if (ACT[action]) await ACT[action]();
    else await (BY_HAND[action] ? byHand(action, before) : edit(action));
    await until(() => button("OwnPage"), "parent page again");
    await quiet();
    const after = await sum(), atOnce = await ways(), log = [...window.rowChangeLog];
    location.hash = "#Desktop";
    await sleep(1500);
    await openParent();
    return { action, before, after, ways: atOnce, reopened: await ways(), log };
  }

  const trials = [];
  try {
    for (let i = 0; i < rounds; i++) for (const action of actions) trials.push(await trial(action));
  } finally {
    window.fetch = original;
    XMLHttpRequest.prototype.send = send;
    window.rowChangeTrials = trials;
  }
  for (const [way, title] of Object.entries(WAYS)) for (const action of actions) {
    const own = trials.filter((t) => t.action === action);
    const right = own.filter((t) => (action === "Unrelated") === (t.before === t.after)
      && [t.ways, t.reopened].every((w) => w[way].page === t.after && w[way].database === t.after)).length;
    console.log(`${right === own.length ? "PASS" : "FAIL"} ${title}, ${action}: the total is right in ${right} of ${own.length} trials`);
  }
  return trials;
})("7d1f7a52-0c1e-4b8e-9a51-000000000001");
