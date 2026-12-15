# Applying approved proposals

The engine cannot call clio. `engine/optimize.mjs` holds the rules and the record; you make each call to the stand and save its answer to a file, and the next `optimize` command reads that file. A resumed run reads `changesets/<id>/change.json` and continues from its status.

Authoritative tool shapes come from `get-tool-contract` at run time. The tools used here are `get-page`, `validate-page`, `update-page` and `page-smoke`; if the connected clio lacks one of them, stop: the run stays analysis-only.

## Before a write

A write is refused unless all of these hold. `optimize prepare` checks them; a refusal prints each reason, writes nothing and creates no change set.

| Precondition | Why |
|---|---|
| The run is **live**: the snapshot carries the editable layer's checksum and schema UId | The write is pinned to them. |
| The developer declared the target **exclusive** | Nobody else edits this page while the run writes. |
| clio is **8.1.0.165 or newer** | Older clio does not refuse a write whose checksum is missing or stale. |
| `validate-page` on the unchanged body reports **no error** | A write could not be told from an error that is already there. |
| The page is a **form page** (`…_FormPage`) | A runtime check exists only for it. A list page is analysis-only. |
| The runtime check is **allowed** and a **healthy baseline** was captured before the write | `./runtime-checks.md`. |
| The page holds **no `crt.ChartWidget`** in its view configuration | A replace write can damage a chart's configuration. |
| The editable layer was **found again** just now, with the snapshot's schema UId, checksum and body, in a package that is **not locked** | Another author's change is a conflict, not something to overwrite; a locked package cannot take the write. |
| For every approved proposal the stored diff hash, the approved one and the recomputed one **agree**, and the approval was made for **this snapshot** (checksum, schema UId and body hash) | A diff that changed after approval, or an approval that outlived its snapshot, is not written. |
| The run **names its environment**, and `validate-page` answered with a verdict (`valid`) for the unchanged body | Every `update-page` call carries `environment-name`, so a clone with the same schema UId and checksum cannot take the write; an answer without a verdict is a failed call, not a pass. |
| The page holds no `crt.ChartWidget` (read from the parsed view configuration, so an escaped spelling counts), and opening the **changed** page needs no authorization the developer has not given | The check opens the page after the write too. |
| `original/body.js` is the body the findings were made from, and the candidate **keeps the page's structure** | Markers pair up, sections still parse. |

## The steps

1. **Classify the open-time effects.** `optimize open-effects --run <run>`. When it says `needsAuthorization`, do not open the page until the developer authorizes it and names a designated test record (`./runtime-checks.md`).
2. **Read the page again.** `get-page` for the schema, without overwriting the run's `original/` (read it into another folder). Keep `editable.editableSchemaUId`, `editable.checksum`, the body, and whether the package is locked (`packageLocked` of `get-page-hierarchy`, or the package list).
3. **Validate the unchanged body.** `validate-page` on `original/body.js`; save the response.
4. **Capture the runtime baseline.** `page-smoke` on the page, no click, the designated record when one is named; save `{ready, consoleErrors}`.
5. **Write `facts.json` and prepare.**

   ```json
   {
     "exclusive": true,
     "clioVersion": "8.1.0.174",
     "current": { "exists": true, "schemaUid": "<UId>", "checksum": "<checksum>", "bodyFile": "<path of the body read in step 2>", "packageLocked": false },
     "baselineValidation": { "valid": true, "validation": { "errors": [] } },
     "runtimeBaseline": { "ready": true, "consoleErrors": [] },
     "runtimeAuthorization": { "authorized": true, "testRecordId": "<Id>" }
   }
   ```

   `runtimeAuthorization` only when step 1 asked for it. `node engine/optimize.mjs prepare --run <run> --facts <facts.json>` checks every precondition, builds `changesets/cs-N/candidate.body.js` and prints the `update-page` arguments of the dry run.
6. **Dry run.** Call `update-page` with exactly the arguments `prepare` printed (they carry `target-schema-uid`, `checksum`, `require-checksum`, `mode: replace`, `validate`, `dry-run: true`). Save the response; `optimize record-dry-run --changeset <id> --response <file>`. A failed dry run stops here with nothing written.
7. **Write.** The same call with `dry-run: false`, the arguments the previous command printed. Save the response (or the error, when there was no answer); `optimize record-write …`. The checksum the write returned is the **checkpoint** a rollback is pinned to. A conflict stops here with nothing written. Any other failure leaves the page in doubt: go on to step 8, which settles it.
8. **Read back.** `get-page` for the schema UId of the checkpoint (of the pinned schema after a failed write); save the body to a file; `optimize record-readback --changeset <id> --body-file <file> --checksum <checksum>`. The body must equal the candidate byte for byte. A difference is a **recorded stop with no rollback**: the write happened and the read may itself be wrong; report both hashes and let the developer decide.
9. **Verify.** `validate-page` on the read-back body and `page-smoke` again (no click); `optimize record-verification --changeset <id> --validate <file> --runtime <file>`. It also runs the toolkit's lint on the candidate and compares it with the original: any new finding of severity medium or higher, a `validate-page` error, a page that is not ready, or a console error the baseline did not have fails the change set. Success sets the proposals to `applied` (mechanical) or `applied-check-pending` (guided).
10. **Roll back when step 9 failed.** The command printed the `update-page` arguments of the rollback: the original body, `target-schema-uid` and `checksum` of the checkpoint, `require-checksum`. Call it, read the page back, and `optimize record-rollback --changeset <id> --response <file> --body-file <file>`. The rollback must produce the original body byte for byte. If another author edited the page after the write, the checksum pin refuses the rollback: their change stays, the change set is `rollback-failed`, and the developer is told.

Never write a second change set while another is `written`, `readback-ok` or `rollback-required`.

## Guided proposals

The same protocol. Their status after step 9 is `applied-check-pending`; the report lists the checks to make by hand. `optimize confirm-check --proposal <id>` moves the proposal to `applied` on the developer's word.
