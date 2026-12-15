# Dialogs and mini pages

Use this reference for mini pages, modals and add or edit forms. The rules live in clio `get-guidance name=page-modification-dialogs`; this file keeps the section names other references point to.

## Adding and editing data

When a mini page, a modal or a full page fits, and the fields on it: `page-modification-dialogs`. Field order: `page-modification-fields-and-lists`.

### Mini pages

The caption the template sets, the fields that define the record, valid prefilled values, the columns: `page-modification-dialogs`, *Mini pages*.

### Label position

One label position across a dialog, set explicitly on every field and chosen by the page's size: `page-modification-dialogs`, *Label position*. The `labelPosition` values: `get-component-info crt.Input` and `crt.ComboBox`.

## Dialogs and modals

A snackbar or a modal, a modal for a focused set of action parameters, a business rule explained once, a side panel, dialog errors: `page-modification-dialogs`, *Dialogs and modals*. A dialog's buttons: clio `page-modification-actions`, *Primary and coloured buttons in any context*. The wording: *7. System status and progress* in `ux-writing.md`.

### Text-heavy modals

The visible structure of long text, the shell the template supplies, the typography and spacing of the content area, the tooltip for long explanations: `page-modification-dialogs`, *Text-heavy modals*; the label presets: `get-component-info crt.Label`. How a message dialog takes its texts: `page-schema-handlers-dispatch`, *Dialogs from a handler*.
