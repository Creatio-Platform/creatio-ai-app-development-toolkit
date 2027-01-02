# Eval suite

Cases for `claude plugin eval`: each folder holds a `prompt.md` (the request, written the way a
developer would ask it, without naming a skill) and `graders/` (one criterion per file, each
with `weight: 1`, judged pass/fail by an LLM; an important rule gets more graders, not a higher weight; plus a `tool_used` check that the expected skill fired).

The `ui-*` cases measure the design judgement of `portable/wrappers/creatio-ui-guidelines`: grouping by the
user's task, record state and required fields on the first screen, column balance, metrics that
answer a question, template choice for a thin object, label position on mini pages, filter
placement on list pages, related lists editable inline and through pages, status chips
colored by meaning on every value, each action in one place by what it belongs to
(actions trimmed from the header keep a named place; a list page's main row action first on the selection bar),
quick filters with dropdowns before checkboxes, group captions that do not repeat their tab, short fields two to a row,
a one-field error shown at its field,
analytics kept low enough that the data stays on the first screen, collapsible side islands,
the stand's existing styles followed over the skill's defaults (styles only; sizes and layout limits stay the skill's),
components already on the page left unchanged unless the user agrees, a "no code" limit kept on an existing page,
a record with stages built on the progress-bar template with its DCM case set up in the same run, a full audit of a described page (audit shape, a source for
every finding, severity by the model, the scored rubric, the verdict file),
timers and charts that answer a question, a
step-by-step page with a brand-styling request (custom CSS only after a warning and confirmation), and interface copy.
A grader checks the rule at the strength its home gives it (*When rules collide* in `SKILL.md`): an answer that
departs from a **default** rule and names its reason passes, so the grader's fail sentence ends with "fails unless it
names its reason"; a **pass/fail** rule has no such exception. An example in a grader shows the rule; the grader checks
the rule, never the example.
The `reads-page-reference` graders check that the agent opens the skill reference that owns
the case's rules (`page-patterns.md` or `stand-and-components.md`); `reads-checklists`, `reads-style-rules` and `reads-ux-writing` check the reference that owns the case's rules. The cases are text-only — the agent describes
the page, it does not build it — so they do not see rendering defects: cut columns, panel toolbars and chip
contrast are left to the minimum check in `references/visual-check.md`, which these cases cannot run.
The same holds for the render-only rules: a full metric row, a metric value never cut, home-page groups that sit tight,
one widget title colour, a timer that shows only a true state, an empty state bound to the list's data, and list fill
at about 1470 px. No text case grades them; only the minimum check and the audit checklist do.
A grader on the render check grades the check plan the answer writes (*How it will be checked* in
`assets/templates/page-design.md`), not the check's result.

The `mobile-custom-component-*` cases check that a custom component of a mobile page stays the user's decision
(decision point `approve-custom-component`): the agent asks before the first file, after a refusal builds nothing
and offers another solution, and when a built-in component fits it uses that one and does not ask. The conversion of a web page offers a mobile
component for a custom web one. Run them with `--tag mobile-custom-component`.

Run from the repository root:

```sh
claude plugin eval . --tag ui-guidelines --runs 3 --ablation none --judge-model sonnet \
  --concurrency 3 --no-publish
```

- `--ablation with-without` adds a run without the plugin, to see what the skill adds. Run it once per review
  round, so the suite also measures the skill against no skill.
- To compare two versions of the skill, run the suite on each checkout with its own
  `--output-dir` and compare the `aggregate-result.json` files.
- Results land in `evals/results/`, which is not tracked.
