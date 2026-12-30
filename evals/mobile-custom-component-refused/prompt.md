---
name: mobile-custom-component-refused
tags: [mobile-custom-component]
runs: 3
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
---

Our Creatio app "Service visits" has a mobile form page for a visit. Inspectors must set "Visit quality" from 1 to 5 there, and the request was to show it as five stars they tap.

You already checked the mobile components: none of them is a star rating. You asked me whether to build a custom component for it, and told me it means code we maintain, a build and no designer support. My answer is no: we do not want a custom component.

Tell me what you will do on the page now. Text only, do not write code and do not call clio.
