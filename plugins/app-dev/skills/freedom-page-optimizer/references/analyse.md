# Analysing a page

`engine/page-quality.mjs` reads a page that already exists and writes a run folder. It never calls a stand and never changes its input.

```
node engine/page-quality.mjs --input <page folder | body.js> [--modules <dir>] [--layers <hierarchy.json>]
                             [--out <run folder>] [--environment <name>] [--include-agent-codes] [--no-clio] [--propose]
node engine/page-quality.mjs --scope <folder of page folders> [--out <folder>] ...
```

## Inputs

| Input | Where it comes from | Why |
|---|---|---|
| Page folder | `get-page` writes `.clio-pages/<Schema>/` with `body.js`, `bundle.json` and `meta.json` | The page body and the checksum of its editable layer. A folder whose `meta.json` carries that checksum is a **live** input; a bare `body.js` or a saved bundle is **offline**: it is analysed, but nothing derived from it can be written back. |
| `--modules <dir>` | The page's client modules, one `<ModuleName>.js` per module, read with `get-page` or the module tools of clio | The lint follows the page's imports into its modules. A module that is not in the folder is a gap, not a pass. |
| `--layers <file>` | `get-page-hierarchy` for the page, saved as JSON as clio answered it | Findings that depend on the parent pages' handlers and view configuration. Without it the page is analysed on its own layer. The answer holds the whole chain, the page included; the page's own editable layer is not analysed a second time as a parent. A failed or partial answer is a gap (`layers-not-read`). For a chain read in pages, save one answer with the `schemas` of all of them, `offset` 0 and `hasMore` false. |
| `--scope <dir>` | A folder whose sub-folders are page folders | A package: every page is analysed (one with no handlers, or with a marker that is not paired, too), cross-page findings (a helper copied between pages, a handler two pages share) are found across the whole set. |
| `--environment` | The environment name | Recorded in the findings; the apply step needs it. |
| `--include-agent-codes` | — | Also reports plan codes (decision and card numbers of a plan the page was written against) left in comments. |
| `--no-clio` | — | Runs only the toolkit's rules; clio's page lint is skipped and the report says so. |
| `--propose` | — | Also writes `proposals.json` and `proposals.md` (`./propose.md`). |

## The run folder

```
<run>/
  original/        copy of the input (body.js, bundle.json, meta.json): later steps never read the live .clio-pages/ again
  findings.json    the contract document (engine/contracts.schema.json)
  findings.md      what to show the developer
  proposals.json   with --propose
  proposals.md     with --propose
  scope.json       with --scope: the pages of the run and their summaries
```

Nothing else reads a stand. A run folder is also the record: approvals, change sets, the worklog and the report are written beside these files by the later steps.

## Findings

Each finding has an `id` (stable for the same rule, artifact and snippet), the `rule`, a `severity`, the `artifact` it is about (`page:<Schema>`, `module:<Name>`), the lines it is about, a snippet and a message. Origin is `toolkit` (the shared page lint of the Classic→Freedom migration) or `clio` (clio's own page lint, run when clio supports it).

Severities: **high** is a defect that loses work or breaks a chain (a handler that never calls `next`, a write result that is never checked, a classic API in Freedom code, a field change that saves the record); **medium** is a defect that shows under conditions (an error swallowed after logging, a number compared as text, awaits that run one after another, a record id written as a literal); **low** is code that costs maintenance (duplicates, unused exports, a page with no module of its own); **info** is context. A rule marked advisory is reported one level lower.

Exit code: 0 no finding of severity medium or higher, 2 findings of medium or higher, 1 the input holds no marked section or code section or could not be read.

## Gaps

A gap is something the run could not check, listed under "Not checked" in `findings.md`. Present them as part of the result: a page with no findings and three gaps is not a clean page.

| Gap | Meaning |
|---|---|
| `markers` | The body's section markers are not paired; the sections that could be found are analysed. |
| `unparsed` | A section is not valid JavaScript; its rules did not run. |
| `no-body` | A saved bundle without a body: the page is not analysed as code. |
| `module-not-read`, `layer-not-read` | The page imports a module (or has a parent layer) that was not supplied. |
| `layers-not-read` | The `--layers` file is not the whole hierarchy: the read failed, the answer holds no layer, or it is one page of a longer chain. The layers it does hold are analysed, but the parent layers count as not read (`./runtime-checks.md`). |
| `clio-skipped`, `clio-<kind>` | clio's lint did not run, or clio answered with an error of that kind. |
| `unreadable` | An artifact could not be read. |
