# Section list page card

Read this card whole before the brief of a section list page (step 1 of *Build a page: the steps* in `SKILL.md`). It says what the brief answers, which clio guides to call before the first `update-page`, and what the check adds for this kind.

## The brief answers

1. **Which records need the user's attention** and how they act on them (*Section list page (list report)* in `page-patterns.md`).
2. **How the user narrows the list** at its volume: the folders a role returns to, the two or three quick-filter axes, search, the advanced filter (*Filter, search or both* in `design-judgement.md`).
3. **The columns the user decides by**, in reading order: the record's name and its status first, then the rest; each column with a width that fits its values. Six to eight columns; the columns that do not fit stay in the column settings.
4. **The default sort**: the column and direction, chosen by what the user handles first; a stage column of an object with a case shows its progress line by itself (clio `page-modification-fields-and-lists-details`, *Stage progress in a list*).
5. **Status-like lookups** among the columns and the colour of each value by its meaning.
6. **Bulk actions**, only when people routinely do the same thing to many records.

## Call before the first `update-page`

`get-guidance` with these names, right before the build even when read earlier:

- `page-modification-design`;
- `page-modification-fields-and-lists` — *List columns*;
- `page-modification-fields-and-lists-details` — the section list page;
- `page-modification-containers` — the list page slots;
- `page-modification-actions` — list and row actions;
- `lookup-colors` — when a column is a status-like lookup.

## The check adds

In the check window, the page judge answers these besides its own questions (`page-judge.md`):

- no value or header is cut; the columns fill the list's width (`__vcListFill()`);
- no horizontal scroll, or the report names the columns past the edge and why they stay;
- the name and the status are visible without scrolling;
- the list shows its sort arrow on the column the brief names;
- the quick filters and folders work on demo data.
