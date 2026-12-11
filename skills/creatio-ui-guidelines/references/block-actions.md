# Buttons and actions

Use this reference for buttons, menus and actions. Where each action goes, the record page header and its limits, panel-header actions, list actions, primary and coloured buttons, the split button, Print and icons are clio `get-guidance name=page-modification-actions`: read it before this file. What stays here are two rules that guide does not carry. Long-running and destructive actions: `ux-writing.md` §6 and §7. Caption wording: clio `get-guidance name=page-modification-labels-and-text`, *Buttons and actions*. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (clio `get-guidance name=page-modification-design`, *Rule strength*).

## Button placement

Page-level actions in `ActionButtonsContainer`, context actions next to their result, an action in a profile island, an action that changes one field, buttons in a `crt.FlexContainer`, visible only when usable: `page-modification-actions`, *Where an action goes*.

## Where an action goes

`page-modification-actions`, *Where an action goes*; trimming the header moves actions, it never removes them: *The record page header* there.

### The record page header

The two groups, one primary, one coloured second action, at most three Plain buttons and the *Actions* menu, the page group, one `⋯`, Print, the limits counted on the first row: `page-modification-actions`, *The record page header*.

- On a read-only page the header is [content actions] · Close · [icon buttons] · the lock.

### Actions in a panel header

Icon buttons only in the side column; a list's own action at the right end (`fullWidthHeader`, `titleWidth`, the `tools` grid) or among the standard icons; a group's action set apart by a padding: `page-modification-actions`, *Actions in a panel header*.

## Button styles

The colour of each look (Primary, Focus `accent`, Warning `warn`, Plain `default`, `outline`), one primary and one Focus per context, dialog buttons, the split button: `page-modification-actions`, *Primary and coloured buttons in any context*; the values: `get-component-info crt.Button`.

- **A button you add beside an existing one takes that button's size (default)**, in the record page header, a panel toolbar or a dialog alike, whether the neighbour is native, from the template or the stand's own. Before writing your button, read the neighbour's `size` in the page schema or the template bundle (`get-page` `bundle.json`); a neighbour without `size` renders the component default (`get-component-info crt.Button`), so give yours the same value or none. Do not set a size of your own choosing: one row of buttons shares one height, and a filled button a step lower shows at once. On a list panel's toolbar this means no `size` at all (*Related lists* in `block-lists.md`).

## Icons

An icon that matches its action, a tooltip and an accessible name on every icon button, distinct icons in a set: `page-modification-actions`, *Icons*. Quick filters: `page-modification-fields-and-lists-details`, *Section list page*.
