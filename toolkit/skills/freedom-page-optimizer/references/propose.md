# Proposals

`page-quality --propose` writes `proposals.json` and `proposals.md`: what could be done about each finding, ranked by severity and then by tier.

## One proposal

| Field | Meaning |
|---|---|
| `id` | `P-` and eight hex characters of the proposal's key. The same rule, findings and artifacts give the same id on a re-run. |
| `tier` | `mechanical`, `guided`, `structural`, `report-only` (below). |
| `status` | `proposed`, `approved`, `applied`, `applied-check-pending`, `skipped`, `failed`, `stale`. |
| `artifacts` | The artifacts the edits touch, each with the hash of the text the edit was made for (`sourceHash`). |
| `edits` | `[{artifact, start, end, text}]`: byte-exact replacements in the artifact's own text. |
| `diffHash`, `diffText` | The hash of the edits in order, and the unified diff to show the developer. |
| `brief`, `checks` | Guided and structural proposals: what has to be decided, and the checks to make by hand after the change. |
| `suggested` | A guided proposal's suggested edits (not yet the proposal's own). |
| `reason` | Why a proposal has no edits (an offline input, a module that was not read, a layer that is not editable). |

## Tiers

- **mechanical** — the engine computes the edit and behaviour does not change. A candidate body is built and checked before the proposal is offered: markers still pair up, every code section still parses, and the candidate has no new finding of severity medium or higher. A recipe that cannot make a safe edit offers no edit and says why.
- **guided** — a behaviour change. The proposal carries a brief and checks; where the engine can, a suggested edit. The developer reads the diff and decides. After the write the proposal is `applied-check-pending` until `optimize confirm-check` records that the developer did the checks. A finding that only clio's lint reports (for example `handler-without-next`) cannot be recomputed by the toolkit, so the candidate check cannot tell that an edit resolved it: the developer's check, and clio's lint of the saved page, do.
- **structural** — code moves between artifacts. This skill does not write it; the proposal is a brief.
- **report-only** — read by the developer; nothing to apply.

## From a proposal to an approved diff

```
node engine/optimize.mjs materialize --run <run> --proposal <id> [--edits <edits.json>]
node engine/optimize.mjs approve     --run <run> --proposal <id> [--proposal <id> …] [--by <name>]
```

`materialize` makes the suggested edits (or the developer's own, from a file of `[{artifact, start, end, text}]`) the proposal's edits, checks the candidate the same way as a mechanical one, and prints the diff and its hash. It refuses a proposal that is not `proposed`: an approval is bound to the diff it was given, and the edits of an applied proposal rebuild the page its change set left. `approve` refuses a proposal that is not `proposed`, has no edits, is `structural` or `report-only`, was made for another body than the run's snapshot, or whose edits do not hash to its `diffHash`; it also refuses the whole set when the approved edits overlap. An approval records the diff hash, the time, who approved, and a pin: the checksum and schema UId of the snapshot.

Re-running `page-quality --propose` on a run folder keeps the status of a proposal whose key, artifacts and diff are unchanged. While the artifacts are unchanged, a materialized guided proposal also keeps its edits and its diff, and so does an applied proposal of any tier: its edits rebuild the page its change set left. Any other proposal past `proposed` whose diff or artifacts differ returns to `proposed` with a reason. When a finding has vanished, its approved proposal becomes `stale` and its applied one stays as it is.
