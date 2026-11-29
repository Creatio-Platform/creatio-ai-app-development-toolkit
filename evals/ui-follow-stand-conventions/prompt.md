---
name: ui-follow-stand-conventions
tags: [ui-guidelines, record-page, native-look]
runs: 3
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
---

We are extending an existing Creatio Freedom UI app on a customer's environment. The Vendor record page already exists, and so do the Contract and Delivery record pages of the same app. On all three pages:

- every expansion panel has its toggle after the title as a plain arrow (`togglePosition: "after"`, `toggleType: "material"`) and `fullWidthHeader: true`;
- islands use padding `large` and radius `large`;
- the status lookups (Vendor status, Contract status) show chips in the customer's brand colours: `#1B7F3B` for active, `#C77700` for on hold, `#B3261E` for blocked;
- side-column metrics are single tiles across the island, `fontSizeMode: "medium"`.

Add to the Vendor page: a related list of Vendor audits (date, auditor, score, result), a Result lookup with the values Passed, Conditional and Failed shown as chips, and a metric with the number of failed audits in the last year. I will build it with clio, so describe the configuration of each new element rather than writing code.
