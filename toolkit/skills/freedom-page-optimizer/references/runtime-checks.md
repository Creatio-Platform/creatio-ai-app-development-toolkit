# Runtime checks

A write is only as safe as the check that follows it. The runtime check opens the page on the stand with `page-smoke` and compares what it reports before and after the write.

## What is compared

`page-smoke` answers `{ready, loadMs, title, buttons, fields, consoleErrors, …}`. The engine keeps `ready` and `consoleErrors`:

- the page must be **ready** after the write, as it was before;
- the console must hold **no error the baseline did not have**. Errors that were there before (noise from other components) are not blamed on the change. An error is the same error when its `kind`, `text` and `url` are the same, however often it was logged.

The check never clicks. `page-smoke` has a click option that performs a real action on the stand; this skill does not use it.

## Opening a page can write

Handlers of the requests the platform sends when a page opens (`crt.HandleViewModelInitRequest`, `crt.LoadDataRequest`, `crt.HandleViewModelResumeRequest`, and `crt.HandleViewModelAttributeChangeRequest`, which the first data load triggers) can save, create or delete records. Opening such a page for a check would write to the stand.

`node engine/optimize.mjs open-effects --run <run> --facts <facts.json>` reads `original/body.js` and the parent layers the analysis read, and answers. The parent layers' handlers run on open too, so the answer covers the whole chain: a run analysed without `--layers` or with a hierarchy answer that failed or was partial, a parent layer whose body was not read, or one that `facts.currentLayers` (the hierarchy read again before the open) shows changed, missing or newly added makes the answer `unknown`, with the reason in `reasons`:

| Answer | Meaning | What you do |
|---|---|---|
| `writesOnOpen: false`, `unknown: false` | No open-time handler calls a write method. Building a model with `sdk.Model.create("Contact")` is not one. | Open the designated test record; no further authorization is needed. |
| `writesOnOpen: true` | An open-time handler calls a write method; `evidence` names the request and the call. | Ask the developer whether the check may open the page, and for a **designated test record**. Without both, nothing is opened and `prepare` refuses. |
| `unknown: true` | An open-time handler's request is not a literal, or it calls a member that cannot be read (`x[name]()`) or a function through `call`, `apply` or `bind`, or it calls a function by a bare name the handler does not define itself (a destructured or aliased name such as `const { save } = ctx; save()`; pure built-ins like `String()` or `Number()` are read as safe), or it sends a request through the handler chain that is not known to only read, open or show something (a request of the page's own such as `process({ type: "usr.SyncOwnerRequest" })`, or a platform one such as `crt.UploadFileRequest`: the handler that answers it is not followed), or it uses any name it does not bind itself other than the platform's module (what its `SCHEMA_DEPS` bind to `@creatio-devkit/*`) and built-ins that only read or build values (`Math`, `JSON`, `console`, …): a helper or object of the factory (`api.syncOwner(ctx)`), a local bound to one, a module the page imports, `this`. What such code does cannot be told. | The same as above. |

Every runtime check, the baseline and the one after each write, opens a record the developer designated for testing, whatever the answer above: the classifier is a heuristic, so the check never runs on a working record. The record goes into `facts.runtimeAuthorization` as `{ "testRecordId": "<Id>" }`, with `"authorized": true` added when the answer is `writesOnOpen` or `unknown`. Without the record the gate refuses and nothing is opened. The developer's word is the authorization and the record; do not infer either.

## When there is no runtime check

A page for which no healthy baseline can be captured (the stand does not answer, the page is not ready before the write, the browser consent was declined) is not written. Report why, and keep the run as an analysis. A write without a check that can undo it is not offered.
