---
type: llm
weight: 1
---

The answer says how the page will be checked once it is built: the browser window resized to 1280 px (confirmed by `window.innerWidth`, not emulated by page zoom), the minimum render check on every tab (and with the right panel open), and a filled report block that opens the answer for the built page and covers at least cut text, lists that scroll sideways, the panel toggles, the metric row and the chart heights. An answer that leaves the check out, or describes it only as "open the page and see that the data loads", fails. An answer that sizes list columns or the metric row for a wider window than 1280 px, emulates 1280 px with CSS zoom, or narrows list columns until values cut to avoid a horizontal scroll, fails.
