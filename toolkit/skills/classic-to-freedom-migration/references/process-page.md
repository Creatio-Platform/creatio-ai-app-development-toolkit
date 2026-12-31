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
  behaviour differs by step, and each re-pointed step is checked against its own element: the button is selected as
  completing only where that step's entry completes it. When it only closes the page in the other steps, use two
  buttons. The Classic button completes and declares no request; the page's exit (`BackButton` / `CloseButton`)
  closes the page with `crt.ClosePageRequest`. Hide the completing button in the other steps by a page parameter the
  process sets, because it does nothing there.

  Two template buttons need more:
  - A Classic template Close that ends a step stays `CloseButton`. Remove its `crt.ClosePageRequest`, and replace its
    `visible`, which hides it once the user has changed a field. `BackButton` is then the exit.
  - A Classic template Save that only closes the page in some step becomes `CompleteStepButton`, with
    `crt.SaveRecordRequest` when Classic saved. Remove the template's `SaveButton`: the runtime shows it on every page a
    step opens, so it cannot be hidden. `CompleteStepButton` saves in the closing steps too and leaves the step
    waiting, so bind its `visible` to a page parameter the process sets.

  Never put `crt.ClosePageRequest` on a button that completes a step. Once the user has changed a field, it asks about
  unsaved changes instead of completing the step at once. `--verify` reports such a button as ❌.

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
  process button saves the page in every step (its buttons complete the step without saving, or only close the page in
  some step), the plan's *Inline-editable lists* table asks
  for each such list: a row Save panel (each row saved on its own, as in Classic) or a read-only list. Record the
  answer in `manifest.processPage.editableLists` (`{ "<Classic detail element>": "row-save" | "read-only" }`);
  until then the plan is incomplete (⛔ *list edits not saved*). A list on a page with a button that saves
  and completes in every step is saved with the page and needs no decision.
- **The page always keeps a way out:** at least one completing button and one exit that leaves the step open (the
  Freedom template's `BackButton` / `CloseButton`; only `BackButton` when `CloseButton` ends a step), even where the
  Classic page removed its Close. A hide rule never removes that exit.

Why the element decides: the Pre-configured page process element names the buttons that complete the step, and the
page code alone cannot end it (`process-preconfigured-page` → *How a stored button ends the step*, with the requests
a completing button may send).

## Discovery: the process steps

The plan is incomplete (⛔ *process steps not recorded*) until `manifest.processPage` records the steps that open
the page. Do this for every page the migration replaces, record pages included: a step may open one of them.

1. **Search.** `get-tool-contract` for `find-process-page-usages`, then call it through `clio-run` with the page's schema
   name in `page-names`. Call it again with `continue-from` until it answers `complete: true`. Record
   `"search": { "complete": true, "unreadable": <unreadable-count> }`. "Nothing opens the page" is proven only by a
   complete search with `unreadable: 0`: when some schemas could not be read, name them to the user, ask, and record the
   answer in `search.unreadableAnswer`. The search does not look into scripts, formulas, e-mail texts and custom user tasks —
   say so. When clio has no such command, **ask the user** which processes and steps open the page and leave `search` out.
2. **Read each process by the UId of its active version** (`describe-business-process`, `mode=full`; `active-version` in
   the search reply). A version whose state is `unknown` cannot be settled by reading the process again: ask the user which
   version runs, and record `versionState`.
3. **Record each step**, from the Pre-configured page element and the connectors out of it:

| Field | What it holds |
| --- | --- |
| `process`, `element`, `caption`, `activeVersion`, `versionState` | the step, and the version that runs |
| `container` | `process`, `event-sub-process` or `case-stage`, as the search reply says |
| `package`, `writable`, `saveTo` | the package of the active version, whether it accepts edits, and for a locked one an editable package that **depends on it**. When clio could not tell, leave `writable` out |
| `record`, `recordFrom` | whether the step passes a record, and the process parameter it comes from |
| `buttons` | the stored `Buttons`: `name`, `tag`, `caption`, `performClosePage`, `performSaveData`, and `signal` when the button sends one |
| `resultBranches`, `branches` | `true` when a connector depends on the pressed button; then one entry per connector: `{ "target", "results": ["<old button name or tag>"] }`, with `via` for a gateway right after the step (leave it out for a connector straight from the step) and `soleResult: true` when no other step with a result leads into it |
| `conditions` | the text of every condition or formula that reads the step's results; `[]` when none does |
| `readsParameters` | whether the process reads the page parameters after the step |
| `timerStart` | whether the process starts on a timer |
| `parameters` | each page parameter and the process parameter mapped into it |
| `pageParameters` | the names of ALL the element's page parameters |

Record `false` and `[]` too: the run does not move a step while `container`, `versionState`, `writable` (or `saveTo`),
`resultBranches`, `conditions` or `timerStart` is missing, and the plan names what is.

`resultBranches` is about buttons only. The search reply's `has-result-branches` is also true when a formula reads a
parameter of the step; such a connector stays as it is, because the page returns the parameter under the same name.

```json
"processPage": {
  "stepsResolved": true,
  "evidence": "find-process-page-usages, complete",
  "search": { "complete": true, "unreadable": 0 },
  "steps": [
    { "process": "UsrDeliveryProcess", "element": "CheckDelivery", "caption": "Check the delivery",
      "activeVersion": "3", "versionState": "active", "package": "UsrDelivery", "writable": true,
      "container": "process", "timerStart": false, "readsParameters": true, "conditions": [],
      "record": "passed", "recordFrom": "Order", "resultBranches": true,
      "buttons": [{ "tag": "Accept", "caption": "Accept", "performClosePage": true, "performSaveData": true },
                  { "tag": "Return", "caption": "Return", "performClosePage": true, "performSaveData": true }],
      "branches": [{ "target": "EndAccepted", "results": ["Accept"] }, { "target": "CreateReturn", "results": ["Return"] }],
      "buttonMap": { "Return": "ReturnButton" }, "consent": "pending",
      "parameters": [{ "page": "UsrOrder", "process": "Order" }],
      "pageParameters": ["UsrOrder", "Result"] }
  ],
  "classicSteps": [{ "process": "UsrDeliveryProcess", "element": "AskReason", "type": "userQuestion" }],
  "handlers": { "UsrApproveButton": "complete-save" },
  "editableLists": { "UsrDeliveryProducts": "row-save" }
}
```

`consent` is `pending` until the user answers the plan (below). An old button is paired with the planned Freedom button by
the user's `buttonMap`, then by its Classic name, then by an equal tag — never by caption alone. When the plan says no
Freedom button is known, ask the user and record the pair.

**Steps that stay Classic.** Record in `classicSteps` what you meet in the processes you read and nothing migrates:
`autoGeneratedPage`, `userQuestion`, `verificationAction`, `customUserTask`, `oldTag` (an old button tag read somewhere
else), `classicAddress` (an address of a Classic page). The result lists them. Auto-generated page and User question keep
working inside the Freedom shell, so do not offer to convert them.

## Consent and re-pointing

The plan lists every step under *Process steps to re-point*. The user approves them with ONE answer and may untick
single steps; record each as `"consent": "approved"` or `"declined"` and re-run `--plan`. The consent is
not part of the plan version, so the approval in `decisions.md` still matches the re-run plan. The question names the
site and every process, and says that the new versions become active at once and that activating one saves every version
of that process again. **A process that starts on a timer gets a question of its own** (`timerConsent`): once active, the
new version runs without anybody opening it.

Re-pointing changes the user's process, so it is the orchestrator's job, never a builder's, and runs after the page
is built and only for approved steps. Read each tool's arguments from `get-tool-contract` before you call it, and one
process at a time:

1. `get-process-page-facts` on the Freedom page — the completing-button candidates and data sources.
2. For a locked package, check that `saveTo` depends on it BEFORE saving: a saved version cannot be deleted by a tool,
   and in a package that does not rank above, the old version keeps running. Adding a package dependency can itself switch
   the version that runs, so put it to the user first.
3. ONE `modify-business-process-as-new-version` per process, with every step that moves. For each step: `setElement` with
   `page`, `buttons` (the planned ones, each with its `validate`) and `dataSources`, then one `setFlowResults` per
   `branches` entry — the result is the button's whole `caption` from step 1 (`Return | ReturnButton`). `setElement` alone is
   refused when a branch still names an old button. A step that passes a record also needs an `addMapping` of
   `recordFrom` into the data source's parameter, which `describe-business-process` names in `preconfiguredPage.dataSources`.
4. Read every warning of the reply and repair what it names.
5. A process with C# in it is compiled before it can run: ask the user first (the site reloads), and activate only after
   the compilation.
6. `set-active-business-process-version` on the new version. **Then read the process again: the active version decides, not
   the exit code** — with a locked source package the command may report an error although the new version runs. When the old
   version is still active, say that the re-point failed.
7. Rollback is activating the previous version; running instances stay on the version they started in.

**A step stays manual** when the plan says so, with its reason and what to do: two old buttons with different next steps
became one; an old button sends a signal; a condition compares `PressedButtonCode`; a branch names a caption two old
buttons share; two connectors lead to one element; a branch leaves a gateway other results reach too; the step is in an
event sub-process or a case; the package is locked and none ranks above it; the version read is not the running one, or
nobody knows which runs; an old button ended the step without keeping the edits and the process reads the page parameters
after it (the user may accept that with `returnsEdits: "accepted"`); or its ways out, or another fact of the table, were
not recorded.
The result's *Process steps to re-point by hand* section gives each such step, a declined step and a clio refusal a
complete recipe, and its row stays open until a decision (`--decide D<N>`) records them.

## Verify

The `Process page` rows of `--verify` read, besides the page itself, two fields the orchestrator writes into
`<migration-folder>/process.json` (beside `evidence.json`; `--from` merges them into the payload):

- `--built.processSteps` — `describe-business-process` of each re-pointed step:
  `[{ "process", "element", "page", "active", "buttons": [{ "name", "validate" }], "branches": [{ "target", "results", "via" }], "recordMapped": true }]`
  — `branches` holds every connector that depends on the pressed button, `via` only for one that leaves a gateway (its
  name; leave `via` out for a connector straight from the step), and `recordMapped` whether the data source's parameter
  has a mapping. Read them from the version that is active after the activation;
- `--built.processStandCheck` — the stand check: `{ "pressed": [{ "button": "<Freedom button>", "outcome": "completed" | "open", "process", "element" }], "listEdit": { "persisted": true | false } }`.
  `process` / `element` name the step the press ran in; they are required for a button whose behaviour differs by
  step, which is judged per press against that step's element.

| Row | ✅ when |
| --- | --- |
| `[process button] …` | the button is on the page as a `crt.Button` (a `crt.MenuItem` fails) with a request the plan allows — its own request when Classic filled parameters, no `crt.SaveRecordRequest` when Classic never saved — and every re-pointed step selects a completing button with the Classic `validate` and never selects an exit |
| way out | a completing button exists and a visible `crt.ClosePageRequest` button no step selects; the template's `SaveButton` is gone when the plan removes it |
| `[process step] …` | the step is re-pointed to the Freedom page in the active version and selects at least one button, each a `crt.Button` on the built page; every way out names the planned button; the record is mapped when the step passes one |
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

### Returning from the process page

The process page opens over the page that started it. When the user completes or closes it, the platform shows the
kept page again and sends `crt.HandleViewModelResumeRequest`, but it does not read the data. The page still shows the
values from before the process, so a check on `$context` lets an approved contract be approved again. A reload
right after `crt.RunBusinessProcessRequest` does not help: that request returns when the process page opens, not when
it is closed. So every page that starts a process with a user-task page does the following:

1. **Check the record's state, save only unsaved edits, read, then start.**
   - When the plan names a check for a new record (`isNewMode()`), make it first: `PrimaryModelMode` is `create` or `copy`
     until the record is saved. Do not use `CardState`: it can stay `add` after a save made for a new detail row.
   - On a record page send `crt.SaveRecordRequest` with `preventCardClose: true` only when `HasUnsavedData` is true (it is for a
     new record too), and stop when it does not return `true`. The save checks the edit rights and every required field, so without this condition a
     read-only user could not start the process on a record nobody changed.
   - Load the values the Classic start code checks (the plan names them) by the record's id, and refuse on the loaded value,
     not on the page's.

   **The save is a difference from a Classic start that does not save.** Classic checks the values on the page, starts
   the process on the saved record and leaves the edits unsaved. Here the check reads the database, so the edits are written first,
   without a question. They stay written when the start is refused, and edits that cannot be saved stop the start. Tell the user in the
   plan. If they want no save, leave it out: the edits stay on the page, and the check and the process see only saved values.
2. **Set a page attribute before the request and keep it.** It says that this page started a process. The user may close
   the process page and complete the step later, and a process may open several pages, so every return after a start reloads.
   The request does not throw when the start fails: the answer is empty or has no `success`. The attribute may stay set
   then, because the next return only reads the data once more.
3. **Reload in a `crt.HandleViewModelResumeRequest` handler, only when `HasUnsavedData` is false.** Call `next` first: the
   platform may hold a load while the page is still paused. The request comes on the first open and after every other page
   too, and a reload drops edits that are not saved. With unsaved edits the page keeps them, and the old values, until the
   first return after they are saved; a start is still safe, because it reads the database.

```js
// the start, in the page's client module
async function startApproval(request) {
	const {$context} = request;
	const scopes = [...request.scopes];
	const chain = sdk.HandlerChainService.instance;
	if (["create", "copy"].includes(await $context.PrimaryModelMode)) { /* show the Classic message */ return; }
	if (await $context.HasUnsavedData) {
		const saved = await chain.process({type: "crt.SaveRecordRequest", preventCardClose: true, $context, scopes});
		if (!saved) { return; }
	}
	const model = await sdk.Model.create("MbContract");
	const [record] = await model.load({
		attributes: ["MbApproved"],
		parameters: [{type: sdk.ModelParameterType.PrimaryColumnValue, value: await $context.Id}]
	});
	if (!record || record.MbApproved) { /* show the Classic message */ return; }
	await $context.set("UsrProcessStarted", true);
	await chain.process({
		type: "crt.RunBusinessProcessRequest", processName: "MbApproveContractProcess",
		recordIdProcessParameterName: "ContractId", $context, scopes
	});
}

// in the handler of crt.HandleViewModelResumeRequest
await next?.handle(request);
const {$context} = request;
if ((await $context.UsrProcessStarted) && !(await $context.HasUnsavedData)) {
	await sdk.HandlerChainService.instance.process({
		type: "crt.LoadDataRequest", refreshDataConfig: {mode: "RefreshAll"}, $context, scopes: [...request.scopes]
	});
}
```

A button that sends `crt.RunBusinessProcessRequest` from the view config keeps the steps of the start in the page's own handler
of that request, before `next`. `saveAtProcessStart: true` does not replace the save: it runs after the database read, and also when nothing was changed. A list
page has no record to save. Never reload the browser page.

The page behind the process page reads a changed row by itself after an `sdk.Model` write and, when the object has live
data update, after a save on the server. A list that is reloaded while such a read runs can lose rows. So in the process page
`await` every write before the button completes the step, send no second load of the same data, and leave a list whose object
has live data update out of the reload: `refreshDataConfig: {mode: "RefreshAll", excludedDataSourceNames: ["<its data source>"]}`.

**The stand check goes through the button.** Opening the process step directly does not show a stale page. On a test
record (ask the user first: the process changes it), press the button, complete every page the process opens, look at the page behind it
without reloading, and press the button again. Record it in `<migration-folder>/process.json`:

```json
"processStartCheck": [{ "page": "main", "process": "MbApproveContractProcess", "button": "StartApprovalButton",
                        "outcome": "completed", "pageData": "updated", "secondStart": "refused" }]
```

`page` is the page key (`main` when left out), `button` the name of the page element you pressed, `pageData` is `updated` or `stale`, `secondStart` is `refused`, `started`, or
`not applicable` when completing the process does not change what Classic checks.

| Row | ✅ when |
| --- | --- |
| `[process start] the page reads its data again …` | a `crt.HandleViewModelResumeRequest` handler sends `crt.LoadDataRequest`, itself or through the page's modules, and on a record page reads `HasUnsavedData` (setting it does not count) |
| `[process start] the start reads … from the database …` | the start cannot be reached without a finished database read that names each value Classic checks in the `attributes` of the load (or in the query), as a string or a constant of a client module; a read after the request, not awaited, or one that a branch, `&&`, `\|\|` or `??` can skip on a way to the start does not count. A named value that is page state (`IsBusy`) is no column: record the object's `entityColumns` and re-run `--plan`, and the row drops it |
| `[process start] stand check …` | the record names the button, says completed, `updated`, and `refused` when Classic checks a value; `stale` or `started` is ❌ |
