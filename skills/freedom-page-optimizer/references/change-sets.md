# Change sets

A change set is **one** approved proposal, written to the page as one replace of its editable body. The approved proposals of a run are applied one change set each, in the run's order: each is dry-run, written, read back, re-linted and checked at runtime before the next is prepared, so a failed check rolls back only its own proposal. Each change set is built on, and pinned to, the **current checkpoint**: the snapshot for the first one, then the page as the last applied change set left it (its candidate and the checksum its write returned), or the checksum a clean rollback returned. It lives in `<run>/changesets/cs-N/`:

| File | Content |
|---|---|
| `change.json` | The record: `status`, `schemaName`, `proposalIds` (one), `diffHash`, `after` (the change set it is built on, or null), the `pin` (checksum, schema UId and package UId of the current checkpoint), the `originalHash`, `baseHash` and `candidateHash`, the `checkpoint` (what the write returned), `restored` (the checksum a clean rollback returned), the `failures`, the `facts` the gate saw, and `steps`: each step, whether it held, when, and why not. |
| `base.body.js` | The page before this change set: `original/body.js` with the edits of the proposals applied before it. A rollback restores it. |
| `candidate.body.js` | The body the write sends: the base with this proposal's edits. Kept so the write and the read-back can be compared with it. |
| `readback.body.js` | The body read back after the write. |

`<run>/worklog.md` has one line per step of every change set, and per approval.

## Statuses

| Status | Meaning | Next |
|---|---|---|
| `prepared` | Every gate held; the candidate exists; nothing was sent. | Dry run. |
| `dry-run-ok` / `dry-run-failed` | The dry run answered, and the candidate file is still the body that was prepared. A failure leaves the page untouched. | Write / stop and report. |
| `candidate-invalid` | `validate-page` refused the candidate; nothing was sent. | Stop and report. |
| `candidate-changed` | `before-write` found the candidate file is no longer the body that was dry-run; the real write was not sent. | Stop and report; prepare again. |
| `written` | The write succeeded; the checkpoint holds the checksum it returned. | Read back. |
| `write-refused` | The stand refused the write (a conflict), or the page read back after a failed write is the body before the change set. The page is untouched, the proposal stays `approved`. | Report; analyse again. |
| `write-failed` | The write did not answer with a success (an error, a timeout, no answer). **The page is in doubt**: the stand may have saved before the answer was lost. | Read the page back with `record-readback`: the candidate carries on as a write, the body before the change set is `write-refused`, anything else is `readback-failed`. |
| `readback-ok` | The page read back equals the candidate byte for byte. | Verify. |
| `readback-failed` | It does not. **A stop: nothing is rolled back.** | The developer decides. |
| `applied` / `applied-check-pending` | The checks held; the page as this change set left it is the new checkpoint. A change set with a guided proposal waits for the developer's checks; `confirm-check` makes it `applied` and records the step. | The next approved proposal; `confirm-check`; report. |
| `rollback-required` | A check failed after the write. | Roll back. |
| `rolled-back` | The body before the change set is back, byte for byte; its proposal is `failed`, the change sets applied before it stay. The checkpoint keeps that body, pinned to the checksum the rollback returned. | The next approved proposal; report. |
| `rollback-failed` | The rollback was refused (another author changed the page), its read-back differs, or no rollback could be sent (its `rollback-not-sent` step says why). | The developer decides; their change stays. |

A change set in `dry-run-ok`, `write-failed`, `written`, `readback-ok`, `readback-failed`, `rollback-required` or `rollback-failed` leaves the page unsettled: `prepare` writes nothing else until it is settled.

## After a change set

The next approved proposal of the same run is prepared on the current checkpoint: read the page again, and `prepare` refuses facts that do not show the page as the last change set left it (`optimize checkpoint` prints the checksum and body hash it expects). Proposals approved from this run's snapshot are applied in this run only; to propose anything new after the run's change sets, analyse the page again into a **new** run folder.

## Resuming

`node engine/optimize.mjs status --run <run>` lists each proposal's status and each change set's status. The status of the change set says which step comes next; each `record-*` command refuses a step that is out of order and says which status it needs.
