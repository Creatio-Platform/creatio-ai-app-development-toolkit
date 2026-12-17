# Record page: field companions

Use this reference when a record page has a deadline, a business Contact or Account, or an amount. Read clio `get-guidance name=page-modification-layout` and `page-modification-fields-and-lists` before this file: they own the page itself (template, composition, islands, balance, field groups).

## Field-driven companions

Some fields imply a component beside them. A deadline's timer and a business contact's profile are part of "the field is done" (default): without them the user does date math or navigation the page should do. An amount's analytics depends on the page's question (heuristic).

Resolve each with `get-component-info` (`search='indicator' | 'gauge' | 'chart' | 'timer' | 'profile'`, `composite=` for ready combinations).

### An amount field: the page's question and its status tiles

- Name in the plan first whether the page asks a question about an amount, and the metric that answers it.
- Which widget, where it goes and how it is sized: clio `page-modification-widgets`, *Charts on a data tab*, *Metric rows*.
- The widget's payload: clio `get-guidance name=indicator-widget`.
- **A status tile shows a state badge where the state matters, and every number is labeled (default)**: a block of unlabeled numbers is the anti-pattern.

### A deadline field gets a timer beside it

- A deadline gets a timer beside the date. When it applies, how it is captioned and coloured, and what it shows: `page-modification-fields-and-lists`, *Special and choice controls*.
- The timer's properties and the `Cases_FormPage` example: `get-component-info crt.Timer`.
- When the target catalog has no timer (`get-component-info search='timer'`), say so and offer the closest native alternative, not a countdown field maintained by a process.
- Where the deadline drives state (at risk, overdue), show it through the record's existing status or stage indicator, never color alone (`accessibility-and-colors.md`).

### A Contact or Account field gets that record's profile island

- Audit lookups (Created by, Modified by) are out of scope: the rule is for lookups that name a business relationship (responsible, primary contact, customer, supplier, owner).
- **The island, its profile component, the three or more key fields under it, the lookup that stays in the form and the visibility bound to it**: clio `get-guidance name=page-modification-layout`, *Balance the page*.
- Two related profiles stack vertically as two standard islands, never side by side. They are the natural way to fill the left column (*Balance the page*).
- Anti-patterns: a Contact lookup and nothing else; `Email` and `Phone` re-added as editable fields instead of read-only ones under the profile; a "related" profile built from the current record's own fields.
