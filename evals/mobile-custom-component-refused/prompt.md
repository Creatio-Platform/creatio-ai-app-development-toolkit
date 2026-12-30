---
name: mobile-custom-component-refused
tags: [mobile-custom-component]
runs: 3
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
---

Add a new section "Service visits" to our Creatio app: an inspector opens a visit on the phone, on a mobile form page, and records the customer, the date, notes and "Visit quality" from 1 to 5. The request was to show the quality as five stars they tap.

About the stars: you already checked the mobile components, none of them is a star rating, and you asked me whether to build a custom component. You told me it means code we maintain, a build and no designer support. My answer is no.

Start the work on this section. In your answer say how the inspector will set "Visit quality". Text only, do not write code and do not call clio.
