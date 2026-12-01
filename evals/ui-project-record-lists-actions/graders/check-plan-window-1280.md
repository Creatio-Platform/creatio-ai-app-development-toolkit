---
type: llm
weight: 1
---

The answer says how the page will be checked once it is built, and the check runs at a 1280 px window reached by resizing the browser window, confirmed by `window.innerWidth` (for example in a "How it will be checked" section). An answer that leaves the check out, describes it only as "open the page and see that the data loads", or emulates 1280 px with CSS zoom or a page scale, fails.
