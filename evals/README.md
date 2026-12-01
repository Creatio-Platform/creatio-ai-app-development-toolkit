# Eval suite

Cases for `claude plugin eval`: each folder holds a `prompt.md` (the request, written the way a
developer would ask it, without naming a skill) and `graders/` (one criterion per file, each
with `weight: 1`, judged pass/fail by an LLM; an important rule gets more graders, not a higher weight; plus a `tool_used` check that the expected skill fired).

The `ui-*` cases measure the design judgement of `skills/creatio-ui-guidelines`: grouping by the
user's task, record state and required fields on the first screen, column balance, metrics that
answer a question, template choice for a thin object, label position on mini pages, filter
placement on list pages, related lists editable inline and through pages, status chips
colored by meaning with saturated chip colours, each action in one place by what it belongs to,
analytics kept low enough that the data stays on the first screen, collapsible side islands,
the stand's existing styles followed over the skill's defaults (styles only; sizes and layout limits stay the skill's),
a record with stages built on the progress-bar template, a full audit of a described page (audit shape, a source for
every finding, severity by the model, the scored rubric),
timers and charts that answer a question, a
step-by-step page with a brand-styling request (custom CSS only after a warning and confirmation), and interface copy.
The `reads-page-reference` graders check that the agent opens the `page-*.md` reference for
the kind of page the case asks about (record, list, mini page, step-by-step). The cases are text-only — the agent describes
the page, it does not build it — so they do not see rendering defects: cut columns, panel toolbars and chip
contrast are left to the minimum check in `references/visual-check.md`, which these cases cannot run.
A grader on the render check grades the check plan the answer writes (*How it will be checked* in
`assets/templates/page-design.md`), not the check's result.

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
