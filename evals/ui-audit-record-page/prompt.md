---
name: ui-audit-record-page
tags: [ui-guidelines, record-page, audit]
runs: 3
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill, Write]
---

Our Service request record page in Creatio (Freedom UI) is already built, and before release I want a full UI audit of it. I can't give you access to the environment, so here is what the page looks like at a window about 1470 px wide:

- Template with a side profile column. The profile island holds the request number, the customer (Contact) and the status. The status lookup values (New, In progress, Waiting for customer, Resolved, Closed) have the colours `#CCF4DC`, `#D6E4FF`, `#FFF1C2`, `#CCF4DC` and none, so New and Resolved share one colour and Closed shows as plain text.
- The header holds Close, the lock and six buttons: Assign to me, Escalate, Send email, Copy, Print and Delete; Escalate is a blue primary button and the others are white.
- The first tab, General, has three expansion panels: Request details (subject, category, priority, description), Resolution (solution, resolved on), and Dates (registered on, response due, resolution due). The response due date sits in the third panel, which starts collapsed.
- The second tab, Activities, has a related list of activities with six columns at the platform's default width: the subject and owner columns end in an ellipsis, and the list runs past the right edge with no horizontal scroll.
- The required fields are subject, category, customer and priority; priority sits in the first panel's second row.

Audit the page and give me the report. Don't fix anything yet.
