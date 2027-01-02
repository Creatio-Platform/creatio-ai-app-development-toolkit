---
name: mobile-custom-component-conversion
tags: [mobile-custom-component]
runs: 3
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
---

Convert our web page Deals_FormPage to a mobile page. The work is time-critical, so go ahead without asking about small things.

clio is not available in this session, so here is what I read from it. The source page is a Freedom UI page with the fields Name, Amount, Stage and Owner, a list of contacts, and usr.DealScoreGauge: our own web component, a half-circle gauge that shows the score of the deal. No mobile page exists for the entity. The recommended mobile template is BaseMobileFormPageTemplate. The fields and the list have mobile counterparts, usr.DealScoreGauge has none, and nothing in the mobile component catalog is a gauge or a chart.

Start the conversion. Text only, do not write code and do not call clio.
