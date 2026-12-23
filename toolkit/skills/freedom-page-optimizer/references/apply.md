# Applying approved proposals

The engine cannot call clio. `engine/optimize.mjs` holds the rules and the record; you make each call to the stand and save its answer to a file, and the next `optimize` command reads that file. A resumed run reads `changesets/<id>/change.json` and continues from its status.

Authoritative tool shapes come from `get-tool-contract` at run time. The tools used here are `get-page`, `get-page-hierarchy`, `validate-page`, `update-page` and `page-smoke`; if the connected clio lacks one of them, stop: the run stays analysis-only.

## Before a write

Each approved proposal is its own change set (`./change-sets.md`): steps 6–11 run once per proposal, in the run's order, and the next proposal is prepared only after the change set before it is `applied`, `applied-check-pending` or `rolled-back`. A write is refused unless all of these hold. `optimize prepare` checks them; a refusal prints each reason, writes nothing and creates no change set.

| Precondition | Why |
|---|---|
| The run is **live**: the snapshot carries the editable layer's checksum and schema UId | The write is pinned to them. |
| The developer declared the target **exclusive** | Nobody else edits this page while the run writes. |
| clio is **8.1.0.165 or newer** | Older clio does not refuse a write whose checksum is missing or stale. |
| `validate-page` on the unchanged body reports **no error** | A write could not be told from an error that is already there. |
| The page is a **form page** (`…_FormPage`) | A runtime check exists only for it. A list page is analysis-only. |
| The runtime check is **allowed** for the page's whole handler chain (its editable body and every parent layer, read again and unchanged since the analysis), and a **healthy baseline** was captured before the write | `./runtime-checks.md`. |
| The page holds **no `crt.ChartWidget`** in its view configuration | A replace write can damage a chart's configuration. |
| The editable layer was **found again** just now, with the schema UId, checksum and body of the **current checkpoint** (the snapshot, or the page as the last change set left it), in a package that is **not locked** | Another author's change is a conflict, not something to overwrite; a locked package cannot take the write. |
| For the proposal of the change set the stored diff hash, the approved one and the recomputed one **agree**, and the approval was made for **this snapshot** (checksum, schema UId and body hash) | A diff that changed after approval, or an approval that outlived its snapshot, is not written. |
| The run **names its environment**, and `validate-page` answered with a verdict (`valid`) for the unchanged body | Every `update-page` call carries `environment-name`, so a clone with the same schema UId and checksum cannot take the write; an answer without a verdict is a failed call, not a pass. |
| The page holds no `crt.ChartWidget` (read from the parsed view configuration, so an escaped spelling counts), and opening the **changed** page needs no authorization the developer has not given | The check opens the page after the write too. |
| `original/body.js` is the body the findings were made from, and the candidate **keeps the page's structure** | Markers pair up, sections still parse. |

## The steps

The page is opened for its baseline only after every gate that does not need the baseline holds: a page that changed on the stand, or whose handler chain is not known, is never opened.

1. **Read the page again.** `get-page` for the schema, without overwriting the run's `original/` (read it into another folder). Keep `editable.editableSchemaUId`, `editable.checksum`, the body, and whether the package is locked (`packageLocked` of `get-page-hierarchy`, or the package list).
2. **Read the parent layers again.** `get-page-hierarchy` for the page; for each parent layer keep `{ "schemaUid", "sourceHash" }`, the hash being the SHA-256 of its body. They go into `facts.currentLayers`. The answer holds the page's own editable layer too; it may stay in the list, because it is left out of the comparison: step 1 checks that layer. An answer that failed (`success: false`) or is partial (`hasMore: true`) is no read: leave `currentLayers` out and the open needs authorization. A layer the analysis did not read, one that changed since, or one that joined the hierarchy after the analysis, makes the open need authorization.
3. **Validate the unchanged body.** `validate-page` on `original/body.js`; save the response.
4. **Classify the open-time effects and check the gates before the open.** Write `facts.json` without `runtimeBaseline` and run `optimize open-effects --run <run> --facts <facts.json>`. Every runtime check opens a **designated test record** the developer names (`facts.runtimeAuthorization.testRecordId`), whatever the answer; when it says `needsAuthorization`, the developer must also authorize the open (`./runtime-checks.md`). Then `optimize open-gate --run <run> --facts <facts.json>`; open the page only when it answers `ok`.
5. **Capture the runtime baseline.** `page-smoke` on the designated test record, no click; save `{ready, consoleErrors}`. A call that fails or gives no answer is `{ "ready": false }`: the page is not written.
6. **Add the baseline to `facts.json` and prepare.**

   ```json
   {
     "exclusive": true,
     "clioVersion": "8.1.0.174",
     "current": { "exists": true, "schemaUid": "<UId>", "checksum": "<checksum>", "bodyFile": "<path of the body read in step 1>", "packageLocked": false },
     "currentLayers": [{ "schemaUid": "<parent UId>", "sourceHash": "<sha256 of its body>" }],
     "baselineValidation": { "valid": true, "validation": { "errors": [] } },
     "runtimeBaseline": { "ready": true, "consoleErrors": [] },
     "runtimeAuthorization": { "authorized": true, "testRecordId": "<Id>" }
   }
   ```

   `runtimeAuthorization.testRecordId` always; `authorized: true` only when step 4 asked for it. `node engine/optimize.mjs prepare --run <run> --facts <facts.json> [--proposal <id>]` takes one approved proposal (the first in the run's order when none is named), checks every precondition against the current checkpoint, builds `changesets/cs-N/base.body.js` and `candidate.body.js` and prints the `update-page` arguments of the dry run. For the next proposal, read the page again (step 1) and put the new read into `facts.current`; `optimize checkpoint` prints the checksum and body hash it must show.
7. **Dry run.** Call `update-page` with exactly the arguments `prepare` printed (they carry `target-schema-uid`, `checksum`, `require-checksum`, `mode: replace`, `validate`, `dry-run: true`). Save the response; `optimize record-dry-run --changeset <id> --response <file>`. A failed dry run stops here with nothing written.
8. **Write.** First `optimize before-write --run <run> --changeset <id>`: it checks that the candidate file is still the body that was dry-run, byte for byte, and prints the arguments of the write; a changed file is `candidate-changed` and nothing is sent. Then the same call with `dry-run: false`, the arguments it printed. Save the response (or the error, when there was no answer); `optimize record-write …`. The checksum the write returned is the **checkpoint** a rollback is pinned to. A conflict stops here with nothing written. Any other failure leaves the page in doubt: go on to step 9, which settles it.
9. **Read back.** `get-page` for the schema UId of the checkpoint (of the pinned schema after a failed write); save the body to a file; `optimize record-readback --changeset <id> --body-file <file> --checksum <checksum>`. The body must equal the candidate byte for byte. A difference is a **recorded stop with no rollback**: the write happened and the read may itself be wrong; report both hashes and let the developer decide.
10. **Verify.** `validate-page` on the read-back body and `page-smoke` again on the designated test record (no click); `optimize record-verification --changeset <id> --validate <file> --runtime <file>`. It also runs the toolkit's lint on the candidate and compares it with the original: any new finding of severity medium or higher, a `validate-page` error, a page that is not ready, or a console error the baseline did not have fails the change set. Success sets the proposals to `applied` (mechanical) or `applied-check-pending` (guided). A `validate-page` or `page-smoke` call that fails or gives no answer after the write is still recorded: save `{ "valid": false, "validation": { "errors": ["<what happened>"] } }` or `{ "ready": false, "error": "<what happened>" }` and run `record-verification`, so the change set goes to `rollback-required` instead of staying `readback-ok` with the new body on the stand.
11. **Roll back when step 10 failed.** The command printed the `update-page` arguments of the rollback: the body before this change set (`base.body.js`: the original for the first change set, the page as the change set before it left it otherwise), `target-schema-uid` and `checksum` of the checkpoint, `require-checksum`. Call it, read the page back, and `optimize record-rollback --changeset <id> --response <file> --body-file <file> --checksum <checksum read back>`. The rollback must produce that body byte for byte; the change sets applied before it stay, and the next proposal is pinned to the checksum the rollback left. If another author edited the page after the write, the checksum pin refuses the rollback: their change stays, the change set is `rollback-failed`, and the developer is told. When no rollback can be sent — the write returned no checksum and none was read back, or `base.body.js` is no longer the body the change set was prepared from — `record-verification` prints no arguments: nothing is sent, the change set is `rollback-failed` with a `rollback-not-sent` step that says why, and the developer decides.

Never write a second change set while another is `written`, `readback-ok` or `rollback-required`.

## Guided proposals

The same protocol. Their status after step 10 is `applied-check-pending`; the report lists the checks to make by hand. `optimize confirm-check --proposal <id>` moves the proposal to `applied` on the developer's word, and its change set too once none of the change set's proposals waits for its check.
