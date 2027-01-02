# Where a rule goes in `creatio-ui-guidelines`

The skill's references are split by what an agent arrives with: a kind of page, or one element on it. Each rule has one home, a section with its full text, reason and exceptions; every other place points to that section by name.

| The new rule is about | Home |
|---|---|
| What goes where on one kind of page, or on one element, and where a component goes | the clio `page-modification-*` articles |
| The steps of building a page, and for one kind of page (record, section list, mini page, home page) the brief's questions, the clio guides to call before the build and the lines the check adds | `SKILL.md`, *Build a page: the steps*, and the card of the kind: `references/page-record.md`, `page-list.md`, `page-mini.md`, `page-home.md`. A card asks and points; the rule's text stays in its home |
| Field companions of a record page (timer, profile island, amount metric) | `references/page-patterns.md`, *Record page* |
| Choosing a component, reading the stand's conventions | `references/stand-and-components.md` |
| Kinds of page without a file of their own, and when each kind fits | `references/page-patterns.md` |
| Whether to do something, which option, and why | `references/design-judgement.md` |
| How the page looks: hierarchy, colour budget, typography, native shapes | `references/visual-judgement.md` |
| Words: captions, messages, errors, empty states | `references/ux-writing.md` |
| Contrast, WCAG, status colour scale | `references/accessibility-and-colors.md` |
| Checking the rendered page in the browser | `references/visual-check.md` |
| Deep review of rendered pages on request (blind critic, design loop, multi-seat board) | `references/deep-review.md` |
| A check for audits | `references/review-checklists.md`: one item with an ID, a tag and a pointer to the home, never the rule's text |

A rule in its home is one bullet: the rule in bold with its strength in parentheses — **pass/fail** (a tool or a measurement decides), **default** (deviate only with a reason in the plan) or **heuristic** (a signal for judgement) — then why it matters, how to check it, and its exception if it has one. A pass/fail rule names a measurable check; a heuristic says it is judgement. An example in a rule (a field name, a template name, a caption, a value) illustrates it on one case and is not part of the rule: a grader or a checklist item checks the rule, never the example.

A new pass/fail rule gets an item in `references/review-checklists.md` with the next free ID of its group, and a rule a text case can see gets a grader (`evals/README.md`). A cross-reference names a section by its heading in italics and then its file, as in clio `page-modification-actions`, *Where an action goes*, and the heading must exist; `tests/test_ui_guidelines_contract.py` checks the headings of the skill's own files (clio section names are not checked by a test) and the shape of the `evals/ui-*` cases.

`SKILL.md` holds the precedence rules, the reading map, *Terms*, one-line core rules, the page creation workflow, *What to deliver* and product telemetry; each core rule is one line that points to its home. A number owned by a clio guide (chart sizes, tiles per row) is not restated: point to `get-guidance name=<guide>`, unless the skill caps it for a record page; the cap then names the guide value it overrides.

The insert `index` rule is clio `page-modification-containers`, *Insertion index*; `tests/test_insert_index_doc.py` checks that checklist item L-18 routes there.
