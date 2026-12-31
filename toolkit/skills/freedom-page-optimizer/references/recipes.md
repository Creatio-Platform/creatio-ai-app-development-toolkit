# Recipes

What the optimizer does about each rule of the shared page lint. The catalog is `engine/recipes.mjs`; a test keeps this page and the catalog naming the same rules.

## mechanical

The engine computes the edit; it changes no behaviour. Offered as a diff the developer approves, and applied as its own change set, after the page's other approved changes before it. A mechanical recipe whose preconditions are not met is offered as guided with the reason; it never guesses.

| Rule | Proposal | What it is about |
|---|---|---|
| `plan-code-in-comment` | Take plan codes out of comments | A comment names a decision or card of the plan the page was written against. Remove the code and keep what the comment says. |
| `guid-literal-data-reference` | Use the page's constant for a record id | Executable code holds a record id as a literal. Declare it once in a constants module the team shares and use it by name. |

## guided

The change is behaviour the developer decides. The proposal carries a brief and the checks to make by hand afterwards; where the engine can, it carries a suggested edit. The developer approves the diff itself (its hash), after which it is applied like a mechanical one and its status is `applied-check-pending` until the checks are done.

| Rule | Proposal | What it is about |
|---|---|---|
| `handler-without-next` | Call next in a handler that never does | A handler that does not call `next` stops the chain: handlers registered after it for the same request never run. Decide where the call belongs. |
| `catch-log-only` | Do not swallow an error after logging it | The catch block only logs, so the page carries on as if the operation worked. Show the user a message, stop the action or let the error reach the platform. |
| `catch-discards-error` | Handle the error a catch block discards | The catch block ignores the error. Decide whether to report it, retry or let it propagate. |
| `sequential-independent-awaits` | Run independent awaits together | Awaits that do not depend on one another run one after the other. Start them together and await the group. |
| `paged-read-loop` | Read a list in one request | A loop reads a list page by page. Use one request with the filter and page size the platform supports. |
| `unchecked-write-result` | Check the result of a write | A write's result is not checked, so a refused write looks like a success. Branch on the result. |
| `rights-read-not-batched` | Read rights in one request | Rights are read one record at a time. Read them for all records in one request. |
| `numeric-comparison-type` | Compare numbers as numbers | A number is compared with a value of another type. Convert one side explicitly. |
| `request-without-sender` | Send the request through a handler chain | A request is sent without naming the sender. Name it, so the request is traceable and the right handlers answer. |
| `fixed-wait-before-read` | Wait for the write, not for time | The code waits a fixed time before reading. Await the operation that has to finish instead. |
| `field-change-saves-record` | Do not save the record on a field change | A field change saves the whole record. Save where the user expects it, or when the form is saved. |
| `record-reload-loses-parameters` | Keep the record when the page reloads | A request reloads the page's record without its last load parameters, so the page reads the first record of the object and saves into it. Add `useLastLoadParameters: true` to the request's `config`, or send `refreshDataConfig`. |
| `list-reload-after-row-update` | Keep the rows when the list updates | The code updates rows of a list and then reloads the list, while the page already reads those rows again. The list can lose its rows. Remove the reload. |
| `classic-api-in-freedom-code` | Use the Freedom UI API | The code calls an API of the classic UI. Replace it with the Freedom UI equivalent. |
| `undocumented-platform-api` | Use a documented platform API | The code reaches a platform member that is not documented. Use a documented one. |
| `undocumented-sdk-member` | Use a documented SDK member | The code uses an SDK member outside the documented surface. Use a documented one. |
| `widget-filter-pinned-record` | Do not pin a widget to one record | A widget's filter names one record. Filter by a column or a parameter instead. |

## structural

The change moves code between artifacts (the page's module, a shared module, another layer). The page apply of this skill does not write it: the proposal is a brief for the developer or for a later change set that writes the module.

| Rule | Proposal | What it is about |
|---|---|---|
| `function-too-long` | Split a long function | A function is longer than the page-code contract allows. Move its steps into named functions of the page's module. |
| `handler-too-many-nested-functions` | Flatten a handler's nested functions | A handler holds many nested functions. Move them into the page's module and call them. |
| `page-without-module` | Give the page a module for its logic | The page has handlers and no module of its own. Create `<PageSchema>Module` for the logic and call it from the handlers. |
| `duplicate-function-in-page` | Merge functions that repeat in the page | A function repeats inside the page. Keep one in the page's module and call it. |
| `repeated-block-in-module` | Extract a block a module repeats | A block repeats in a module. Extract it into a function. |
| `duplicate-function-across-pages` | Share a helper two pages copy | A helper is copied from another page. Move it to a shared module both pages import. |
| `duplicate-handler-across-pages` | Share a handler two pages copy | A handler is copied from another page. Move its logic to a shared module; never merge the two handlers into one. |
| `duplicate-function-across-modules` | Share a function two modules copy | A function is declared in two modules. Keep one in the shared module. |
| `shared-value-in-two-modules` | Declare a shared value once | A value is declared in two modules. Declare it once in the shared module. |
| `wrapped-call-inlined` | Call the wrapper, not what it wraps | A handler writes out a call a module function wraps. Call the function. |
| `shared-export-reimplemented` | Use the shared export | A page reimplements what a shared module exports. Import it. |

## report-only

Read by the developer; nothing to apply.

| Rule | Proposal | What it is about |
|---|---|---|
| `designer-readonly-binding` | Check a read-only binding after a Designer edit | A binding is read-only. Check it after each edit in the Page Designer, which can reset it. |
| `generated-id-not-unique` | Element ids | Element ids are not unique or were typed in sequence. Rename them in the Page Designer. |
| `unused-resource-string` | Unused resource string | A resource string is not used by the page. Remove it in the package that holds it. |
| `unused-module-export` | Unused module export | A module exports a function nothing imports. Remove it if no other page needs it. |
| `clio-rule-not-in-policy` | A rule this toolkit does not know yet | clio reported a rule this toolkit has no policy for. Read the finding. |

## Preconditions of the edits the engine makes

- `plan-code-in-comment`: the span is the comment the finding was made from. The plan codes are taken out and the rest of the comment stays, with its line breaks and the leading `*` of each line; a line of a multi-line comment left with no letter or digit goes, and so does a whole comment left with none, with its line when it is alone on it. A comment that spans lines it shares with code is not rewritten. Offered only for a comment in the page's own editable body.
- `guid-literal-data-reference`: the finding's line holds exactly one GUID literal that is not an object key, and the page declares exactly one `const` with the same text, letter case included, where the literal can see it: directly in the page's factory or at the top level of the file, above the literal, with no parameter or declaration of the same name in between. A constant inside another function or a block, one that is commented out, and a `let` or `var` (its value can change) do not count. The literal is replaced by that name, kept apart from a word it touches (`return"…"`). Otherwise the proposal is guided.
- `handler-without-next` (suggested edit): exactly one handler function starts on the line of the finding; it has a block body, names both its request and next parameters, never mentions next, and does not end in a return or throw. `return next?.handle(request);` is added as the last statement, in an async handler too: without the `return` the chain's result is lost and clio still reports the handler.
- `catch-log-only` (suggested edit): the catch clause names the caught error and does not end in a return or throw. `throw <error>;` is added as the last statement.

Every edit, the engine's or the developer's, must leave every marker paired, every code section parseable, no toolkit finding of severity medium or higher that the page did not have, and no toolkit finding the proposal was made for. A change that does not is refused.
