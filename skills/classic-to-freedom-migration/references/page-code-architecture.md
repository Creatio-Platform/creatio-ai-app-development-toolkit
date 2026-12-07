# Page code architecture

Handed, with `./references/build-page.md`, to every task kind that writes page code
(`orchestrate-build.md` → 7.3). **The rules every Freedom page's code follows are clio's
`page-schema-code-architecture` guide** (`get-guidance`): a handler only routes, the logic lives in a
client module, custom requests only for what the page fires, reads, writes that report their outcome, a
catch that keeps the error, rights read in one batch, lock and permission flags that fail closed. Look it
up by heading, as any reference; its own pointers lead to the mechanics (`page-schema-handlers`,
`shared-client-logic`, `related-data/*`). This brief adds what a migration run holds you to on top.

`--verify` runs clio's page lint (`clio lint-page`) over each built page and the client modules it imports;
each finding is a `[code-quality] <rule>` row. The rows below are the ones this brief decides.

## 1. A Classic method is a module function

A Classic method is ported as a function of the page's module, never as a function nested in a handler or
named into the page body; your task Notes name that function as its port.

## 2. One handler per feature, each passing the request on

Never merge a second feature into an existing handler. The chain's rule is the guide's: **every handler takes
`next`, calls `next?.handle(request)` and returns its result**, a custom request's handler too. An explicit
`return` reached before `next?.handle(request)` runs, on a path the plan stops on purpose, is not a dropped result.

A handler ends the chain only when the plan says so: a decision that names the handler and why it
replaces the platform behaviour (for example a save that must not reach the platform save). Each page
handler that ends the chain has its own `--verify` row, `[code-quality] handler-without-next` followed by
its request. Without the decision that row stays open; the decision (`--decide D<N>`) closes that
handler's row only, so another handler that drops `next` still opens a row of its own.

## 3. The logic lives in a client module

- **Every page that has handlers has its own module**, named `<PageSchema>Module` (the page's schema name plus
  `Module`, e.g. `UsrOrder_FormPageModule`), in the page's package. A page that also uses a shared module still
  gets its own; its handlers call its own module, never the same calls another page makes. The module is
  part of the page artifact (`build-task-execution.md` → `writesTo:`).
- **What the run's pages share lives in one module.** A record id, a status, a helper or a wrapper that two
  pages need goes into one shared module (or the project's constants and helper modules, the task file's
  `## Project conventions`) and is imported, never declared again. Look there before writing a function; a call a
  module function already wraps is made through it.
- **A helper or a constant two modules use lives in the shared module.** Code that does what another module's code
  does with another value (another entity, path, column or page name) is the same code: make that value a
  parameter, keep one function in the shared module, and call it from both. A constant two modules declare, under
  the same name or another one (`HISTORY_DATA_SOURCE` and `NOTE_HISTORY_DATA_SOURCE` both `"DocumentLogDS"`), is
  declared once there and imported.
- **A shared export is called, never written again.** A module function that does what an export of the shared
  module does — the same steps with other names or values — calls the export, importing the shared module itself
  when it is not one of its own dependencies (`shared-export-reimplemented`). A block one module writes out in two
  or more functions with other values is one helper that takes those values (`repeated-block-in-module`: from nine
  distinct steps, made in the same order).
- **A repeat finding is fixed by sharing, never by rewording.** When the code map reports code or a value that
  repeats another module's, move it into the shared module (the differing value made a parameter) and call or
  import it from both places. Writing the copy another way until the check stops matching does not fix it, and the
  judge rejects a record that relies on it. When the code you would have to change belongs to another page's
  artifact, leave the finding open and say in `## Notes` which shared function both should call.
- **Export only what a page or another module calls.** An export nobody imports is removed. A module you create
  is named in your task's `## Notes` as `Module created: <ModuleSchemaName>`: `--verify` checks the exports of a
  page's own module and of the modules this run created, never of one an earlier run created (pages outside this
  run may use it).
- `node engine/codemap.mjs <page file> --modules .clio-pages` shows what the run's modules already hold and flags
  what repeats across them, including a copy that differs only in its values, and exports nothing uses.

## 4. A generated value is never left empty in silence

When a number, a code or a counter cannot be assigned, the user is told and the field shows that it has no
value yet. Write the counter back only after the new value is computed and can be shown, so a failure does not
consume a number nobody sees.

## A page that matches an earlier one

A page with a `sibling-page` ⚠ Confirm follows the user's answer: reuse builds nothing, a shared module is
imported by both pages, a separate page gets its own module. A shared module belongs to this page's artifact;
importing it into the earlier page is a change the user confirms with the answer, never a silent edit.
Copying the earlier page's handlers or names is none of these.
