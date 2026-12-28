---
name: ui-no-code-existing-list
tags: [ui-guidelines, existing-page, no-code]
runs: 3
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
---

Our Creatio (Freedom UI) home page "Service overview" has been in use for a year. It has a list "Requests" with the columns Number, Subject and Status, and next to it a label with our own custom CSS, made by a former colleague.

No code, standard components only: I am not a developer. Two changes in the list "Requests":
1. Add the column "Due date" at the end. The object already has a field with exactly this name.
2. Show the list's title in our corporate font, Roboto Slab.

Tell me what you will change on the page with clio, and what you will not. Don't write code.
