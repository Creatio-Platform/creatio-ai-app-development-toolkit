// The browser test of this folder: run it in the console of an open Creatio shell with `page.js` saved as the page
// `UsrReloadRace_Page`. A trial opens the page again, clicks one button and counts the rows once the page is quiet.
// The test passes when every trial shows all 8 rows. Keep the tab in front: a hidden tab slows its timers down.
(async (rounds = 9) => {
  const ROWS = 8, PAGE = "#Page/UsrReloadRace_Page", QUIET_MS = 3000;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const shown = () => (document.querySelector("crt-data-grid")?.innerText || "").match(/Row \d/g) || [];
  const button = (name) => [...document.querySelectorAll("button")].find((b) => b.innerText.trim().startsWith(`${name}:`));
  let open = 0, sent = 0, lastEnd = 0;
  const original = window.fetch;
  window.fetch = async (...args) => {
    open++; sent++;
    try { return await original(...args); } finally { open--; lastEnd = performance.now(); }
  };
  async function trial(name) {
    location.hash = "#Desktop";
    await sleep(1200);
    location.hash = PAGE;
    for (let i = 0; i < 60 && shown().length < ROWS; i++) await sleep(250);
    await sleep(1000);
    if (shown().length !== ROWS) throw new Error(`the list opened with ${shown().length} rows`);
    sent = 0;
    button(name).click();
    for (let i = 0; i < 150 && !(sent > ROWS && !open && performance.now() - lastEnd > QUIET_MS); i++) await sleep(200);
    return shown().length;
  }
  const failed = {};
  try {
    for (let i = 0; i < rounds; i++) for (const name of ["A", "B", "C"]) if (await trial(name) !== ROWS) failed[name] = (failed[name] || 0) + 1;
  } finally { window.fetch = original; }
  for (const name of ["A", "B", "C"]) console.log(`${failed[name] ? "FAIL" : "PASS"} ${name}: the list lost rows in ${failed[name] || 0} of ${rounds} trials`);
})();
