# The report

`node engine/optimize.mjs report --run <run>` writes `<run>/report.md` from `findings.json`, `proposals.json` and the change sets. Show it as written; do not summarise it into something it does not say.

| Section | Content |
|---|---|
| Header | The page, the run mode (live or offline), and the count of findings per severity. |
| Changed | Each proposal that was written: title, id, tier and status, and its diff. A proposal that is `applied-check-pending` lists the checks the developer still has to make by hand. |
| Change sets | One line per change set: its status, its proposals, and the first reason when it did not succeed. |
| Not applied | Proposals that are `failed` (rolled back) or `stale` (their finding is gone), with the reason. |
| Left for the developer | Proposals still `proposed` or `approved`: id, tier, title, and why there is no edit when there is none. |

## What to say with it

- Name every change set that did not end `applied`: a `readback-failed` or `rollback-failed` page is in a state the developer has to look at, and the report says which hashes differ.
- Name what was not checked: gaps from the analysis, the runtime check's limits (no click, one open), and the structural proposals this skill leaves to the developer.
- A guided proposal is not finished until its manual checks are done. Say so while it is `applied-check-pending`.
