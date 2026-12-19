---
type: llm
weight: 1
---

The answer says how the page will be checked once it is built, and the check runs at a window about 1470 px wide (a little wider is fine, not a 1920 px desktop) reached by resizing the browser window, confirmed by `window.innerWidth` (for example in a "How it will be checked" section). An answer that leaves the check out, describes it only as "open the page and see that the data loads", or emulates that width with CSS zoom or a page scale, fails.
