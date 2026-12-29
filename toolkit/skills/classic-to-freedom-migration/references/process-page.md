# Pre-configured process pages

A business process opens a pre-configured page as one of its steps and waits for the user; the page's buttons end the
step or leave it open. The engine recognises three kinds of such a page:

| Kind | How it is recognised | Object | What a button does is read from |
| --- | --- | --- | --- |
| `template` | the seed chain defines `BasePageProcessTemplate`, `BasePageSimpleProcessTemplate`, `BasePageLeftContainerProcessTemplate` or `BasePageRightContainerProcessTemplate` | none: the fields bind to page parameters the process element fills and reads back. The object of the record the page loads (`dataModels`), when it loads one | the template's handlers and the element's `Buttons` |
| `mixin` | the page, or a page it extends, mixes in `Terrasoft.CustomProcessPageV2Utilities` | kept when the page names one | the page's own code |
| `opened` | an ordinary record page listed in `manifest.processPage.steps` | kept; the whole record-page plan stays, and the process section is added to it | the page's own code |

An empty `entitySchemaName` alone is not a process page. Pass the custom parent pages in `seed`: a parent may hold the
mixin or the method that ends the step.

## What the profile changes

- **No section, list page or add mini page** (`template` and `mixin`). `planMeta.sectionSchema`, the section's on-stand
  `signals` and the section host in `placement` do not apply; `placement.targetPackageEditable` still does. The page
  is named after its schema (`<Schema> (process page)`).
- **`template` that loads a record.** `dataModels: { "Claim": { entitySchemaName, primaryColumnValue: { bindTo } } }`
  loads the record whose id the step passes in a page parameter, and the fields are bound as `Claim.<Column>`. The page
  keeps that object: `"record": "passed"` means the step fills that parameter. The step's connected record alone
  opens nothing on a `template` page. A page that loads several records needs a data source for each.
- **Any other `template`: no object, even when the Classic chain names one.** The Pages group's row is *Bound to the process
  parameters*, not *Bound to the EXISTING object*, and the build tasks are titled after the page, not the entity.
  `--verify` closes that row when the read page's `modelConfig` names no primary data source, fails it when it
  names one, and leaves it open while the page or its `modelConfig` was not read. The scaffolding steps are in
  `./build-scaffolding.md` → *A process page*.
- **`mixin` with an object: the object and its data source stay**, and the step passes the record into the data
  source's parameter. Record on each step whether it passes a record (`"record": "passed" | "none"`). When one passes
  none, ask the user whether the Freedom page opens on a record (`processPage.record: "record"`) or works on its
  parameters only (`"none"`, which plans the page with no object); until then the plan is incomplete.
- **Page parameters keep their Classic names.** The process maps its parameters by name; a renamed parameter breaks
  every mapping into it. The Layout's Source column reads `page parameter <Name>`. On a `template` page that loads a
  record, a field bound without the record's name is a parameter, even when the object has a column of that name. The
  type of a parameter on such a page goes into `entityColumns` too; without it the plan asks for the control.
- **Record every parameter of the page element in the step's `pageParameters`.** Classic sends back only those, so any
  other attribute a handler sets is a flag of the view and needs no request. Without the list the plan marks such a name
  with ⚠. The exception is a column of the page's object that a handler sets before it saves: the plan lists it under
  `the record's columns`, and the button's request sets it and then saves. Without `entityColumns` it carries ⚠ too.
- **Each process button is planned by what it does to the step** (the plan's `### Process page` table):

  | Classic | Classic behaviour | Freedom |
  | --- | --- | --- |
  | `onSaveButtonClick` | validates, saves, completes | completing button, `validate: true` (the template's `SaveButton` for the template's own save button) |
  | `onCancelProcessElementClick` | completes WITHOUT saving; the tag is the result | a button with no `clicked` request, completing, `validate: false` |
  | `onProcessActionButtonClick` | read from the process element's `Buttons` for the tag: `PerformClosePage` completes (saving first with `PerformSaveData`), otherwise the page only closes | as the row above it matches |
  | the above with no element entry: tag `SaveData` | ⚠ template default: validates, saves, completes | completing button, `validate: true` |
  | the above with no element entry: any other tag (`ClosePage` too) | ⚠ template default: closes the page; the step keeps waiting | `crt.ClosePageRequest`, NOT selected as completing |

  A button hidden by default is still a process button: a rule or binding may show it.

  Two processes may treat the same tag differently (their elements' `Buttons` differ). The plan then says the
  behaviour differs by step, and each re-pointed step is checked against its own element: the button closes the
  page with `crt.ClosePageRequest` and is selected as completing only where that step's entry completes it.

  A button the template does not route — a customer click handler among the process buttons, or one whose body
  calls the template's process API (`cancelProcessElement`, `completeExecution`, …) — is listed with ⚠: read its
  handler, decide with the user what it does to the step, and record it in `manifest.processPage.handlers`
  (`{ "<Classic button name>": "complete-save" | "complete-no-save" | "close-open" }`) before the plan is
  approved. Until then its body is ported like any handler, and a page whose only way to end the step is such a
  handler keeps the way-out row at ⚠. Once recorded, the button is built and checked like a routed one; the
  handler itself does not run on the Freedom click, so the plan names it and any other work it does moves into the
  process or a page handler.
- **`mixin` and `opened`: the button's code is followed** through the page's own methods and its overrides, to the
  call that ends the step:

  | Classic code on the way | Freedom |
  | --- | --- |
  | `completeProcessElementWithVerification`, or a save whose record save the page overrides to do nothing | completing button, `validate: true`, no `crt.SaveRecordRequest`. A Classic `SaveButton` becomes `CompleteStepButton`: the runtime shows a button named `SaveButton` on every page a step opens, and it writes the record |
  | a save that writes the record and completes in `onSaved` | the template's `SaveButton`, `validate: true` |
  | `acceptProcessElement`, or `completeExecution` after the page filled parameters | completing button that returns the parameters; `validate: true` only when the way to it runs `validate` / `asyncValidate` |
  | `cancelProcessElement`, or `completeExecution` with nothing filled | completing button, `validate: false` |
  | a page parameter (`Result`, `ResultCode`, …) set before completing | the same, with a page request of its own that sets the parameter. The process reads its next step from that value, so without the request the choice is lost |
  | a menu item that ends the step | a `crt.Button` of its own: the runtime never ends a step from a `crt.MenuItem`. Items that share a handler are told apart by their tag |
  | a click that only closes the page | `crt.ClosePageRequest`. A click that also saves, sets or calls something is ported like any other handler |

  The Classic handler does not run on the Freedom click. When it did other work too, the plan names the calls: move
  each into the button's page request, the process or a page handler, or say that it is not needed.

  Three findings make the plan incomplete (⛔ *what ends the process step is not settled*). Ask the user and record:
  - the button ends the step in more than one way (some paths save the record, some do not), or its code is too long to
    follow → `processPage.handlers` with one of `"complete-save"`, `"complete-no-save"`, `"complete-return"`,
    `"complete-return-unchecked"`, `"close-open"`, or `"none"` when it does nothing to the step;
  - a method ends the step and no button leads to it (a list row, a menu the page builds in code), or it subscribes to
    the message that ends the step, also when a button calls it →
    `processPage.completions: { "<method>": { "button": "<Freedom button>", "caption": "…", "behaviour": "…" } }`, or
    `"none"` when the method is not used;
  - nothing on the page ends the step → either of the two.
- **A list edited in place keeps its edits.** A Classic inline-editable grid saved each row on its own; a Freedom
  one keeps its edits until a row Save panel or the page's save stores them (`process-preconfigured-page`). When no
  process button saves the page (its
  buttons complete the step without saving or only close the page), the plan's *Inline-editable lists* table asks
  for each such list: a row Save panel (each row saved on its own, as in Classic) or a read-only list. Record the
  answer in `manifest.processPage.editableLists` (`{ "<Classic detail element>": "row-save" | "read-only" }`);
  until then the plan is incomplete (⛔ *list edits not saved*). A list on a page whose template `SaveButton`
  completes the step is saved with the page and needs no decision; a button that completes with save under its own
  name sends no `crt.SaveRecordRequest`, so it saves no list edits.
- **The page always keeps a way out:** at least one completing button and one exit that leaves the step open (the
  Freedom template's `BackButton` / `CloseButton`), even where the Classic page removed its Close. A hide rule never
  removes that exit.

Why the element decides: the Pre-configured page process element names the buttons that complete the step, and the
page code alone cannot end it (`process-preconfigured-page` → *How a stored button ends the step*, with the requests
a completing button may send).

## Discovery: the process steps

The plan is incomplete (⛔ *process steps not recorded*) until `manifest.processPage` records the steps that open
the page. clio cannot search processes by page, so:

1. **Ask the user** which business processes, and which steps in them, open this page. An answer of "none" is valid.
2. For each step, read the process with `describe-business-process` and take from the Pre-configured page element:
   its name, the `Buttons` entries (`Tag`, `PerformClosePage`, `PerformSaveData`), the names of its page parameters, and
   whether a conditional flow leaves the element on its result.
3. Record it:

```json
"processPage": {
  "stepsResolved": true,
  "evidence": "the user named the delivery process",
  "steps": [
    { "process": "UsrDeliveryProcess", "element": "CheckDelivery", "caption": "Check the delivery",
      "buttons": [{ "tag": "SaveData", "performClosePage": true, "performSaveData": true }],
      "resultBranches": false, "record": "passed", "consent": "pending", "activeVersion": "3",
      "parameters": [{ "page": "UsrOrder", "process": "Order" }],
      "pageParameters": ["UsrOrder", "Result"] }
  ],
  "handlers": { "UsrApproveButton": "complete-save" },
  "editableLists": { "UsrDeliveryProducts": "row-save" }
}
```

`consent` is `pending` until the user answers the plan (below).

## Consent and re-pointing

The plan lists every step under *Process steps to re-point*. The user approves them with ONE answer and may untick
single steps; record each as `"consent": "approved"` or `"declined"` and re-run `--plan`. The consent is
not part of the plan version, so the approval in `decisions.md` still matches the re-run plan.

Re-pointing changes the user's process, so it is the orchestrator's job, never a builder's, and runs after the page
is built and only for approved steps:

Read each tool's arguments from `get-tool-contract` before you call it.

1. `get-process-page-facts` on the Freedom page — the completing-button candidates and data sources.
2. `modify-business-process-as-new-version`, changing the element's page to the Freedom page, with the buttons the
   plan selects as completing (each with its `validate`) and the page's data sources passed through unchanged.
3. `set-active-business-process-version` on the new version. Rollback is activating the previous version; running
   instances stay on the version they started in.

Do NOT re-point a step whose process branches on the element's result (`resultBranches: true`): the result set
becomes the Freedom buttons, so the old conditions may stop matching. The migration result gives the user the
manual steps instead — which Freedom button stands for which Classic tag. A declined step, a clio refusal, or a step
nobody named gets the same manual steps, and its row stays open until a decision (`--decide D<N>`) records them.
The result's *Process steps to re-point by hand* section gives each such step a complete recipe: the process and its
active version, the step, the Freedom page, each `page parameter ← process parameter` mapping and the completing
buttons. Record the step's `activeVersion` and its `parameters` (read from the element with
`describe-business-process`) in `manifest.processPage.steps`; without them the recipe says what to read.

## Verify

The `Process page` rows of `--verify` read, besides the page itself, two fields the orchestrator writes into
`<migration-folder>/process.json` (beside `evidence.json`; `--from` merges them into the payload):

- `--built.processSteps` — `describe-business-process` of each re-pointed step:
  `[{ "process", "element", "page", "active", "buttons": [{ "name", "validate" }] }]`;
- `--built.processStandCheck` — the stand check: `{ "pressed": [{ "button": "<Freedom button>", "outcome": "completed" | "open", "process", "element" }], "listEdit": { "persisted": true | false } }`.
  `process` / `element` name the step the press ran in; they are required for a button whose behaviour differs by
  step, which is judged per press against that step's element.

| Row | ✅ when |
| --- | --- |
| `[process button] …` | the button is on the page as a `crt.Button` (a `crt.MenuItem` fails) with a request the plan allows — its own request when Classic filled parameters, no `crt.SaveRecordRequest` when Classic never saved — and every re-pointed step selects a completing button with the Classic `validate` and never selects an exit |
| way out | a completing button exists and a visible `crt.ClosePageRequest` button no step selects; on a `mixin` page the template's `SaveButton` is gone unless the plan uses it |
| `[process step] …` | the step is re-pointed to the Freedom page in the active version and selects at least one button, each a `crt.Button` on the built page |
| list edits | every list the built page edits in place has a row Save panel (`floatingEditPanel: true`) or a visible save (`SaveButton`, or a button with `crt.SaveRecordRequest`), and the user's decision on each list holds. Checked on every process page, so a list the build made editable is caught too |
| stand check | every button was pressed from the process step with its Classic outcome, and, when the page has a list edited in place, one edited row kept its value |

**The stand check is mandatory.** Open the page from a running instance of the process step and press each
button: a completing button must end the step, an exit must leave it waiting. On a page with a list edited in place,
also edit one row on a test record (ask the user first: the edit is stored), end the step the way the page ends it,
read the record again and record `listEdit` with whether the value was kept. Without the record the row reads
*built, not exercised* and the run is not COMPLETE.

## Processes a migrated page starts

A button or request that starts a business process (`ProcessModuleUtilities.executeProcess`, `runProcess`,
`crt.RunBusinessProcessRequest`, …) reaches the process's own user-task pages. They are not in the migrated page's
chain, and `ProcessInModules` does not list a process the page code starts, so without this step they stay Classic
while the plan says *Connected processes: none*. When the page or its section starts a process, the plan is
incomplete (⛔ *started processes not followed*) until `manifest.launchedProcesses` records each one:

1. For each process the banner names, read it with `describe-business-process` and take each Pre-configured page
   step: the element name, the page it opens, and whether that page is Classic or Freedom UI.
2. A process the code names at runtime (no literal name): ask the user which process it is and record it with
   `"startedFrom": "<start>"`, the start the banner names (`"page MbContractPage"`, `"section"`), or say why none can
   be named in `evidence` keyed by that start (`"evidence": { "section": "<why>" }`). Each runtime start is accounted
   for on its own: a process or a reason that names no start counts only when the run has a single runtime start.
3. Record it:

```json
"launchedProcesses": {
  "resolved": true,
  "processes": [
    { "name": "MbApproveContractProcess", "caption": "Approve contract",
      "userTasks": [{ "element": "ApproveContractPageUserTask", "page": "MbApproveContractProcessPage",
                      "ui": "classic", "decision": "pending" }] }
  ]
}
```

`userTasks: []` records a process with no user-task page. `boundary: "<why>"` in place of `userTasks` records why
its pages are out of this migration's scope; the plan states it.

The plan lists the processes under **Processes this page starts**, and the `Connected processes` line names them.
Every Classic user-task page is a decision the user takes with the plan: `"decision": "migrate"` (a separate run of
that page, planned with the process-page profile above) or `"keep-classic"`. Until it is recorded, its
`[process user task]` row reads ⚠ *decide with the user*. A page to migrate keeps the row open until its own run is
done and `<migration-folder>/process.json` records it as `"processPagesMigrated": [{ "page": "<Classic page>",
"freedomPage": "<Freedom page>" }]`.
