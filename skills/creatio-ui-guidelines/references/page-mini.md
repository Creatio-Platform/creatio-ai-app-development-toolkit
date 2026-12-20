# Mini page card

Read this card whole before the brief of a mini page, a modal or an add or edit form (step 1 of *Build a page: the steps* in `SKILL.md`). It says what the brief answers, which clio guides to call before the first `update-page`, and what the check adds for this kind.

## The brief answers

1. **Mini page or full page**: a mini page when the task fills the fields of one step or is role-specific (a quick add from a list, one change with its reason); the full page when it needs the record's tabs or related lists (*Which container* in `design-judgement.md`; *Panels, dialogs and mini pages* in `page-patterns.md`).
2. **The title** stays as the template sets it; change it only when the page must show something the template's title cannot.
3. **Its fields**: the required ones, and each further field the user knows and needs when the record is created, with the reason for each. A field filled only after the record exists is not on it.
4. **Values filled in for the user**: the parent record and the defaults.
5. **Its size and label position**: labels above the fields on small and medium mini pages.

## Call before the first `update-page`

`get-guidance` with these names, right before the build even when read earlier:

- `page-modification-dialogs`;
- `page-modal-size`;
- `page-modification-labels-and-text`;
- `related-page-binding` — when it opens from a list or a button.

## The check adds

Open it from where the user opens it (the list's add button, the header button), the page judge answers these besides its own questions (`page-judge.md`):

- every required field is visible without scrolling and is either filled for the user or one the user can fill;
- the labels are above the fields, and no label or value is cut;
- the parent link and the defaults are filled.
