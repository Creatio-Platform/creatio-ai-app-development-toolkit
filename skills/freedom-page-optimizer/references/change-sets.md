# Change sets

A change set is the approved proposals of a run, written to the page as one replace of its editable body. It lives in `<run>/changesets/cs-N/`:

| File | Content |
|---|---|
| `change.json` | The record: `status`, `schemaName`, `proposalIds`, `diffHash`, the `pin` (checksum, schema UId and package UId of the snapshot), the `originalHash` and `candidateHash`, the `checkpoint` (what the write returned), the `failures`, the `facts` the gate saw, and `steps`: each step, whether it held, when, and why not. |
| `candidate.body.js` | The body the write sends. Built from `original/body.js` and the approved edits; kept so the write and the read-back can be compared with it. |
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
| `write-refused` | The stand refused the write (a conflict), or the page read back after a failed write is the original. The page is untouched, the proposals stay `approved`. | Report; analyse again. |
| `write-failed` | The write did not answer with a success (an error, a timeout, no answer). **The page is in doubt**: the stand may have saved before the answer was lost. | Read the page back with `record-readback`: the candidate carries on as a write, the original is `write-refused`, anything else is `readback-failed`. |
| `readback-ok` | The page read back equals the candidate byte for byte. | Verify. |
| `readback-failed` | It does not. **A stop: nothing is rolled back.** | The developer decides. |
| `applied` / `applied-check-pending` | The checks held. A change set with a guided proposal waits for the developer's checks. | `confirm-check`, then report. |
| `rollback-required` | A check failed after the write. | Roll back. |
| `rolled-back` | The original body is back, byte for byte; the proposals are `failed`. | Report. |
| `rollback-failed` | The rollback was refused (another author changed the page) or its read-back differs. | The developer decides; their change stays. |

A change set in `dry-run-ok`, `write-failed`, `written`, `readback-ok`, `readback-failed`, `rollback-required` or `rollback-failed` leaves the page unsettled: `prepare` writes nothing else until it is settled.

## After a change set

The run's snapshot is the page as it was before the write. Once a change set is applied, analyse the page again into a **new** run folder before proposing or writing anything else: a second write from the old snapshot is a stale write and is refused by its checksum.

## Resuming

`node engine/optimize.mjs status --run <run>` lists each proposal's status and each change set's status. The status of the change set says which step comes next; each `record-*` command refuses a step that is out of order and says which status it needs.
