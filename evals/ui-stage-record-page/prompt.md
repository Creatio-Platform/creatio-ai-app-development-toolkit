---
name: ui-stage-record-page
tags: [ui-guidelines, record-page, template]
runs: 3
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
---

We're building a Supplier onboarding app in Creatio (Freedom UI). An Onboarding request moves through fixed stages: Request, Due diligence, Contract, Setup in ERP, Active. The object has: supplier (Account), requested by (Contact), category, expected annual spend, risk level (Low, Medium, High), due diligence due date (about two weeks after the request), contract signed on, ERP supplier code, notes.

Related records: documents (name, type, received on, valid until) and approvals (approver, decision, decided on, comment).

Procurement specialists open a request every day to see which stage it is in and what blocks it, and to move it to the next stage when the work is done.

Design the Onboarding request record page: template, what goes where, which components, how the related lists work. I will build it with clio afterwards, so describe the structure rather than writing code.
