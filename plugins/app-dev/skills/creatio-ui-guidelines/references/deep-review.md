# Deep review of rendered pages

Run these fresh-context critics and reviewers on request or for the one block that carries the page, after the minimum check in `visual-check.md`, never instead of it; each costs several model calls.

## Ask a blind critic

The builder cannot judge its own page: it knows what it meant. A fresh-context subagent sees only the result.

- Give it exactly two images: a crop (or full page) of ours and the same crop of the native reference, at the same scale, **labels stripped and order randomised**. Record which is which yourself; do not tell it.
- Ask one question: *which of the two looks like a native Creatio page, and what is the single biggest gap in the other one?* Binary verdict, one gap — not a score, not a list.
- Never give it the page body, the code, the census, or which image is ours: reading the implementation makes a critic judge intent instead of result.
- Run it on the strongest model available, passed explicitly on the subagent call; a weak craft critic approves everything.
- If it picks the reference as native and names a gap, that gap is a finding: verify it on the page (critics hallucinate), then fix it or record why not. If it cannot tell them apart, record that as the result of this check.

## Run the design loop for a hero block

The checklist asks *is this right?* The loop asks *is this better than a named reference?* It runs on **one block that carries the page** — the side profile island, the page header and stage area, the key widget of a dashboard — and only when a named reference exists: a native Creatio page measured in the browser. Without one, the minimum check is what the page needs.

1. **Name the bar.** A specific page or frame that can be opened, not "modern" or "clean"; with a vague bar the critic invents a comparison and approves round one.
2. **Preflight.** Confirm the bar opens, the page under review renders, and the components resolve with `get-component-info`. If any is missing, say which critic goes blind and do not run it.
3. **Teardown.** Write 5–7 mechanisms of the bar to `bar.md`, each checkable by looking and read off the reference by measurement, as relationships and roles, never values to copy — for example "the header carries at most one primary action; the rest are quiet utilities", "the profile island and the content area share one gutter". Show `bar.md` to the user before continuing.
4. **Loop.** Per round, a builder changes the block through `update-page`; then three critics, each in fresh context, judge the rendered result:

The model tiers in the last column are heuristics, not requirements.

| Critic | Given | Never sees | Model |
|---|---|---|---|
| Brief | the rendered crop and the page's question in one sentence | the page body, the bar | a mid-tier model |
| System | the rendered crop, the census difference, the `get-component-info` output for the block's components, and this skill's rules | the bar, the question | a fast model is enough |
| Craft | the rendered crop and the reference crop, blind and unlabelled, plus `bar.md` | which one is ours | the strongest model available |

Verdicts are binary and all three must pass; a fail goes back to the builder with the single biggest gap. There is no fixed round count: the exit is winning, or the user stopping the run. Write each round's verdicts as a verdict file (*Verdict file* in `review-checklists.md`) and keep `bar.md`, the round log and the verdicts in the task's working directory, never in this skill.

What breaks it: a vague bar, the builder judging its own work, a soft critic, a fixed round count, a `bar.md` written from memory. It cannot see two radii that nest badly, the wrong image or icon, or anything outside the block, so run the checklist after the loop exits.

## Review a whole app with a multi-seat board

The loop judges one block repeatedly; a board judges a finished set of pages once, across dimensions, before handover. Run it on request after an app's pages are built: spawn the seats as parallel fresh-context subagents in one message, each with the page list (schema names and rendered screenshots), each page's question and user, and its own charter.

1. **Domain** — every number, deadline, status and workflow is plausible for the business.
2. **Data consistency** — the same figure shown twice matches; totals reconcile to their parts; dates and statuses agree with each other.
3. **Writing and localization** — every label is the application's own word, one term per concept across pages, formats fit the market (see *Copy and content* in `review-checklists.md`).
4. **UX** — each page answers its question; every control the copy promises is visible; no two actions share an icon; the largest block carries the page's main point.
5. **Freedom UI** — only native components, resolved with `get-component-info`; the census difference, the overflow check and the zoomed crops of `visual-check.md`, run and not eyeballed.
6. **Cross-page consistency** — the same function carries the same icon, label and position everywhere (WCAG SC 3.2.4); shared layout conventions hold across pages.

Merge the findings into one verdict file. When seats disagree: domain correctness, then data consistency, then UX clarity, then writing, then visual polish — a true page beats a polished wrong one. Verify every finding on the page before acting on it, record dismissals with their reason, and after fixing rerun the measurable checks and report the count that passed.
