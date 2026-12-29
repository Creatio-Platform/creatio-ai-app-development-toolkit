# Layers and packages

A Freedom UI page is a chain of schemas: the page the platform ships, the pages that replace or extend it in other packages, and the **editable layer** in the developer's package. A page body is code of one layer. The optimizer writes only the editable layer of the package the developer names.

## What is analysed

- **The page's own layer** is always analysed: handlers, validators, converters and the modules it imports.
- **Parent layers** are analysed only when `--layers` is given (`get-page-hierarchy` saved as JSON). A finding in a parent layer is reported with that layer's package; it is never written, because the parent belongs to another package. Their open-time handlers also decide whether the runtime check may open the page without a test record (`./runtime-checks.md`): a run without `--layers` cannot tell, so its write needs the developer's authorization.
- **Modules** the page imports are read when `--modules` is given. A module owned by another package is read-only for this skill.

## What may be written

| The page… | Write |
|---|---|
| Has an editable layer in the target package, unlocked | Yes, once the preconditions hold (`./apply.md`). |
| Lives in a locked package, or in a package the developer does not own | No. The engine does not read package locks: check `packageLocked` (the hierarchy answer or the package list) and put it into `facts.current.packageLocked`; anything but `false` refuses the write. The page is analysis-only. |
| Has no editable layer in the target package (it would need a replacing schema) | No. Analysis-only: a new replacing layer starts empty, and its handlers can only wrap the parent's handlers, not change their code, so no recipe can be written there. |
| Is a list page | No. Analysis-only: it has no runtime check. |
| Is an offline input (a bare `body.js` or a saved bundle) | No. Nothing derived from it can be written back. |

## Packages

A run names the package the page lives in. For a package run (`--scope`), every page of the package is analysed in one pass, so a handler or a helper that two pages share is found. Each page still gets its own change set and its own write; the pages of a package are never written in one call.

Findings that are about the package rather than a page (a value declared in two modules, a function two modules copy) name each artifact. Moving such code into a shared module is a `structural` proposal: a brief for the developer, not an edit.
