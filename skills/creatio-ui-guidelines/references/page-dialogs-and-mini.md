# Dialogs and mini pages

Use this reference for mini pages, modals and add or edit forms. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (`SKILL.md`, *When rules collide*).

## Adding and editing data

- Prefer a mini page for creating or editing when the task is focused, role-specific or step-limited.
- Order fields by how users fill them in (*Field layout and order* in `block-fields.md`). Use validation, input and lookup filtering, defaults and auto-substitution; configure the fields copied with a record.
- Do not overload create flows with information needed only later.

### Mini pages

- **A mini page names what it creates and carries the fields that define the record (pass/fail).** The caption comes from the page template, which shows *New <object>* for a new record: leave `PageTitle` as the template sets it and do not merge a `caption` into it, because a hand-set caption (*Service visit*) replaces the template's. Put on it the required fields and the few that make the record meaningful at creation.
- **Values filled in for the user are valid (pass/fail)**: a suggested number, code or date does not duplicate an existing record or contradict its state. Use the platform's sequence or leave the field to the user.
- **Columns follow the values (default).** One column by default; two when the fields are short and pair by meaning (a number beside its date); long text takes the full width. Labels: *Label position*.

### Label position

- **Inputs in one group share one label position, and no component is restyled to get it (default).** Prefer a concrete value (`"above"` or `"left"`). Never change a component's `appearance` (`crt.Input` `legacy` to `outline`) to make a position render: the base look wins. If an explicit position needs that, keep the default appearance; `"auto"` is acceptable on a record page when it renders consistently.
- **Every field on a mini page or a modal sets `labelPosition` explicitly (pass/fail).** The default `auto` switches between `left` and `above` by container width, so a field without the property can render its label beside the input. One position across the dialog. Shipped mini pages write `above` on each field with the default appearance; do not switch to `outline` to make it render.
- **On an S or M page the position is `above` (pass/fail).** The size is the page's modal size as clio reads it (`get-guidance name=page-modal-size`); a page with no size set opens as S. A `left` label column squeezes the input at that width; a stand whose M pages put labels on the left does not override this (*Match existing styles* in `layout-mechanics.md`).
- **On an L or XL page the position is your choice (heuristic):** `left`, `above` or another position that reads cleanly at that width, the stand's own included.

## Dialogs and modals

- Dialogs follow the styling of Creatio mini pages: predictable title, button placement and hierarchy.
- **Weigh the message before choosing its form: a snackbar or a modal (default).** A modal blocks the page and takes focus, so it is for what the user must read or decide before going on. Short information that need not block the screen is a snackbar, a background message: *Record saved*, *Process started*. A snackbar also carries an important message when the page's own content matters more than the message: when required fields are empty, the page highlights them, so the user needs to see the highlighted fields, not a modal listing their names over them. Use the platform's notifications, such as the save notification of `crt.SaveRecordRequest` and a process button's `showNotification` (`get-guidance name=run-process-button`); the wording: *7. System status and progress* in `ux-writing.md`.
- **A focused set of action parameters is collected in a modal, not a full page (default).** When an operation needs a few self-contained inputs (closing an opportunity with a loss reason), ask for exactly those: required ones marked, a one-line instruction above the inputs only when the fields alone do not say what to do, one primary confirm action.
- Labels: *Label position*. Explanatory text comes before the fields and buttons that depend on it.
- Use consistent action labels ("Save", "Cancel", domain result verbs) and Plain style for neutral close and cancel.
- **A dialog's buttons follow the header's colour logic (pass/fail):** its main action is the one blue primary (*Select*, *Save*); when it needs one more positive action, that one may be green (`accent`), and there is at most one. The colour values: *Button styles* in `block-actions.md`.
- Dialog errors say what the user can do next, without admin-only technical text.
- **A business rule is explained once, where it changes what the user does (default).** Not in the list's empty state, again on top of the add dialog and again in a tooltip. A dialog that adds a record does not open with a paragraph about the process behind it; the record's status after saving shows what happens next.
- **A side panel belongs to what it sits beside (heuristic)**, and nothing the user needs lives only in a panel. Which shape fits a need (side panel, mini page, modal, tooltip): *Panels, dialogs and mini pages* in `page-patterns.md`.

### Text-heavy modals

Lots of copy gets typography, spacing and hierarchy, not a wall of text.

- **Text longer than a line or two has a visible structure (pass/fail on the rendered page)**, in every dialog: a message dialog (`crt.ShowDialogRequest`) as much as a modal page. The user should see the point at once: the conclusion first, then labelled lines, bullets for a list of items, and the numbers that matter set apart. A run-on paragraph that buries the conclusion or strings figures into a sentence fails. Check the rendered dialog: when a message dialog shows the text as one paragraph whatever you pass it, show the result in a modal page with labelled fields instead.
  - **A message dialog can carry this structure (measured on 10.3.1338).** Its texts go under `data`: `params: { dialogConfig: { data: { title, message, actions } } }`; `title` and `message` set directly on `dialogConfig` are ignored and the dialog opens empty. The conclusion goes in `title`. In a string `message`, `\n` starts a new line and an empty line separates blocks; bullets are typed as `•` at the start of a line. `message` can also be an array of parts: `{ type: "plain-text", message }`, `{ type: "divider" }` (a line under the conclusion), and `{ type: "block", title, content: [ …parts ] }` (a block caption with its lines indented under it). HTML is not rendered: `<b>` or `<ul>` show as literal text, so there is no bold and no real list. Content these forms cannot hold goes into a modal page.

- **The shell comes from the template (pass/fail)**: title, close icon, actions row and outer padding are not restyled. Configure only the content area.
- **Typography through the `labelType` preset (pass/fail)**, never `labelFontSize` / `labelLineHeight` / `labelStyle`, which fight the preset and break theme switching. A subheading you add: `labelType: "headline-3"` (≈ 18/24). Explanatory copy: `labelType: "body"` (≈ 13/20), muted through the theme token: `labelColor: "var(--crt-color-text-muted)"`, never a hex value (`#757575` is the disabled text colour, not the muted one). Hints: `labelType: "caption"` (≈ 12/16), muted. Weight: `labelThickness`.
- **Spacing through `gap` and `padding` `SizeEnum` keywords (default)** (`none`, `small`, `medium`, `large`), on the scale of *Spacing grid* in `layout-mechanics.md`, which also gives the pixel exception for 12 and 32 px. A control and its description share a column flex with a `small` gap; blocks are separated by `medium` or `large`. No paragraph runs into the next block without a gap; everything aligns to one left edge.
- **Long or conditional explanations go into a tooltip beside the control (default)**, with a link to the instruction when there is one; visible copy stays one short line.
- If the content cannot be reduced, a full page may fit better than a modal.

## Traps

- A mini page grown into a full record form → *Mini pages*.
- A dialog whose title and primary button lack the verb ("Close opportunity" / "Close"); a destructive confirmation that does not restate the object and count → `ux-writing.md` §6.
- Something the user needs that lives only in a panel; a panel away from what it belongs to → *Dialogs and modals*.

- A mini page whose `PageTitle` caption is set by hand, so a new record opens without *New <object>* → *Mini pages*.

- A mini page or modal field left at `labelPosition: "auto"` renders its label beside the input → *Label position*.
