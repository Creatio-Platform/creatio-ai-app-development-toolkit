# UX writing for Freedom UI pages

Use this reference for the words that clio's `page-modification-labels-and-text` guide does not cover: validation and error messages, empty states, confirmation dialogs, status and progress messages, the wording around values an AI skill or a process filled in, copy that depends on what sits beside it, and the check of the words on the rendered page. Captions, labels, placeholders, tooltips, terminology, localisation and style are that guide's: read it first (§1–3, §10 and §11 below point to it). The through-line: **say what will happen, in the words the business already uses.**

## Contents

1. Buttons and actions
2. Terminology and consistency
3. Field labels and helper text
4. Errors: prevention, then recovery
5. Empty states
6. Confirmations and destructive actions
7. System status and progress
8. AI output, confidence and approval
9. Copy that depends on what sits beside it
10. Writing for localisation
11. Style basics
12. Check the words on the rendered page

## 1. Buttons and actions

What a button or menu caption says (the test with only the page title or the dialog's question in view, one or two words that do not repeat the title, the platform's own captions, two acts with two captions, an icon-only button's tooltip): clio `get-guidance name=page-modification-labels-and-text`, *Buttons and actions*. Where the button goes: `page-modification-actions`.

## 2. Terminology and consistency

The business's words, the word set on the object, labels that name, tabs named by what they hold, one word per concept, *Delete* / *Remove* / *Archive* / *Cancel*, no invented terms, no configuration words: clio `get-guidance name=page-modification-labels-and-text`, *Terminology*.

## 3. Field labels and helper text

How to word a label, a placeholder, a tooltip or a description line, a checkbox caption and the required mark, with examples: clio `get-guidance name=page-modification-labels-and-text`, *Field labels and helper text*. When a field needs guidance and which channel carries it: `page-modification-fields-and-lists`, *Field guidance*.

## 4. Errors: prevention, then recovery

Error rules already in place: ux-writing.md, *11. Style basics* (admin and regular-user messages differ) and *Dialogs and modals* in `page-dialogs-and-mini.md` (dialog errors say what to do next); accessibility-and-colors.md, *Inputs, forms & validation* (errors identified, required marked at entry). This section is the wording and where each kind of message comes from.

**The best error message is the one never shown.** Design the error out first with what Creatio already provides: a simple lookup with filtered values instead of free text, defaults and auto-substitution, a date-only column for a date, business rules that make a field required, read-only or hidden until it applies and that filter lookup values, and action buttons hidden or disabled while they cannot be used (block-actions.md, *Button placement*).

When an error does happen, its text has three jobs:

1. **Say what happened**, specifically.
2. **Say what to do about it.**
3. **Say it without blame or jargon.**

**An error message does not apologise (pass/fail).** No *Sorry*, *Unfortunately* or *We apologise*: the words go to what happened and what to do.

| Before | After |
|---|---|
| Invalid input | Enter a date in the future |
| Discount can't be blank | Add a discount code |
| An error occurred | Couldn't save — your session expired. Sign in to continue |
| Error 4012 | This account number doesn't match any supplier. Check the digits or search suppliers |
| Operation failed | 3 of 12 invoices couldn't be posted — the period is closed |
| Value must be greater than StartDate | End date must be after the start date |

**Where each message comes from, and how to write it:**
- **Required by a business rule.** The platform shows its own required message under the field; the field's label already says *what*, so make the label specific instead of adding a custom validator that restates "required".
- **A page validator on a field** (the page schema's `validators`, attached to the field's attribute). The message renders under its field, so it only needs to say *why* and *what to do* — the field already says what. Pass the message as a localizable string (`#ResourceString(<Key>)#`), never as an inline literal, and resolve the exact validator shape for the target version rather than writing it from memory.
- **A server-side check that rejects the save** (an event listener, a process, a web service). Its text reaches the user as written. Write it for the end user, localize it, and keep the technical detail — exception type, stack, query — in the log.
- **A problem with one field is shown at that field (pass/fail):** a page validator or a business rule, not a dialog that opens on save and names a field the user then has to find.
- **An error about the whole record or a bulk action**, not one field: show it where it stays until the user acts on it — a dialog with the next step, or a message area on the page. A snack-bar that disappears while the user is still reading is for status, not for errors.

**Partial failure gets real words.** *12 selected, 3 failed* is a different message from *Done*, and it needs a way to reach the three.

**Severity shows in tone as well as colour.** Red is for broken or blocked; a softer warning is for something that needs attention inside a normal flow. Use the semantic scale in accessibility-and-colors.md, *Freedom UI color guidance*; if everything is red, red means nothing.

## 5. Empty states

A placeholder is a format or a sample value, never a call to action (`page-modification-fields-and-lists`, *Field guidance*); a list's or detail's own *No data* text is rendered by the component. This section covers what to write where you control the words.

Four situations that are routinely given one generic text:

| Situation | What it should say |
|---|---|
| **Nothing yet** (first use, a new record's detail) | what the area is for and the one action to begin: *No delivery addresses yet. Add the first address to ship this order* + *Add address* |
| **Nothing matched** (filtered) | that the filters are the reason, and a way out: *No cases match these filters* + *Clear filters* |
| **Nothing to do** (a worked queue, a zero metric) | a short good-news line: *No approvals waiting*. Nothing more — this is a good state |
| **Could not load** (failure) | that it is a failure, not emptiness, and what to try: *Couldn't load cases. Retry* |

- **Check what the component lets you author.** Resolve the list, detail or widget with `get-component-info`; if it exposes an empty-state text input, write it per the table. If it does not, the component's own text stands — do not lay a hand-built message over it.
- **Bind the empty state to the list's own data (pass/fail).** Its visibility follows the platform's no-items converter on the grid's collection (`crt.DataGridHasNoItems` on a recent build; resolve it on the stand), never a flag a handler sets: a handler flag goes stale when a row is added, and the empty text then covers the new row. Check it on the rendered page by adding a row.
- **Keep the filtered case honest.** A filtered-to-nothing list that reads like an empty one sends people to support, believing their records vanished. When you add custom filters (page-list.md, *Filters and search*), make sure their active state stays visible on the rendered page, so an empty result reads as filtered.
- **Where only the surrounding copy is yours**, use the one-line helper under the heading (ux-writing.md, *11. Style basics*) to say what the area is for.
- Keep it to a line or two: say what is missing and offer the next step; do not teach the whole page.

## 6. Confirmations and destructive actions

Whether an action gets a confirmation, an undo or neither is decided in design-judgement.md, *Confirm, undo or neither*; the mechanics are in ux-writing.md, *7. System status and progress*, and accessibility-and-colors.md, *Inputs, forms & validation* (SC 3.3.4). This section is how the confirmation reads.

- **Do not double the platform's confirmation.** The standard delete already asks; do not add a second dialog in front of it.
- **The title asks the real question:** *Delete selected invoices?*
- **The body states the consequence**, including what cannot be undone: *The invoices are deleted permanently. This can't be undone.*
- **The buttons are the two outcomes:** *Delete* / *Cancel* — never *Yes* / *No*. The title already names what is deleted, so the caption does not repeat it.
- **The destructive button is not the default focus**, and it carries the destructive or danger style the platform dialog offers — resolve it, do not hand-style it.
- **Say the count.** *Delete selected items?* is how people delete 240 rows believing they had 4. Write the count in a form that survives translation (section 10): *Selected: 12*.
- **When the action cannot be undone and destroys a whole record set (a folder, an account with its history), ask the user to type the name** of what is being destroyed — only where the dialog or a modal page can carry an input; do not invent a component for it.

Worked example — a bulk action that sends email to every contact of the selected accounts:

| Part | Before | After |
|---|---|---|
| Title | Are you sure? | Send the price update to selected accounts? |
| Body | This action will be performed | Each contact of the selected accounts gets the email now. Sent email can't be recalled. Accounts selected: 18 |
| Buttons | Yes / No | Send / Cancel |

## 7. System status and progress

**The mechanism.** Warn before launching an action that can take long. Show execution status with a loading mask, a snack-bar, a countdown or a progress area. Over 30 seconds or of unknown duration, run asynchronously and notify the user on completion. When an operation can affect system performance, recommend scheduling it outside business hours. For long-running external updates, show when the data was last updated. The rest of this section is the wording.

| Moment | Before | After |
|---|---|---|
| While it runs | Processing… | Posting 240 invoices |
| When it finishes | Done | 240 invoices posted. 3 failed — open the 3 |
| Long work moved to the background | Please wait | The export runs in the background. You'll get a notification when the file is ready |
| External data | Data may be outdated | Balance updated from the bank at the time shown |

- **Say what is happening in the user's terms**, naming the object and, where known, the count.
- **Give progress where you can**, especially for anything that takes longer than a moment; a determinate progress changes how long the wait feels.
- **Name what finished and what it changed**, and keep the failures reachable.
- **Say where long work went**, so the user is free to leave the page.
- **Do not duplicate the platform's own status.** The standard save already reports itself; add a message only for actions you add.
- **Status is announced without taking focus.** Use the platform's notification and message mechanisms, which do this (accessibility-and-colors.md, *Localization, links & status*), rather than a hand-built overlay.
- **A snackbar or a modal** is chosen by how much the message must interrupt: *Dialogs and modals* in `page-dialogs-and-mini.md`.

## 8. AI output, confidence and approval

This is where careless wording does the most damage, because the user has to decide how much to trust a value. On a Freedom UI page it applies to anything a Creatio.ai skill, an AI action or an automated process wrote or proposed: a suggested priority, a drafted email, a summary, a matched record. This skill assumes no dedicated "AI suggestion" component; check the target catalog with `get-component-info`, and where there is none, carry the distinction in captions, tooltips and where the value is stored — do not hand-build one.

- **Separate the voices.** The agent proposes, the system reports, the record states facts, and the three must read differently. A suggestion written straight into a regular field reads as a stored fact and will be believed as one. Keep a proposal in its own clearly captioned place (*Suggested priority*) until a person applies it, or name its source in the tooltip.
- **Hedge honestly, not decoratively.** *Based on this account's orders over the last 24 months* is useful; *I think* is noise; *This is likely correct* with no basis is worse than nothing.
- **Show confidence only where it changes what the user does.** If two scores lead to the same action, show neither. If a threshold routes an item to review, show the threshold and what it did.
- **Name the basis** — which records, which period, which rule — so the user can inspect it and trust it as much as it deserves, sometimes less.
- **State what approving does before the click, including scale:** *Approving applies this to 12 cases.*
- **Never pre-select approve.** The default and the initial focus are always the safe outcome.
- **Say plainly what cannot be undone** — sending email, moving money, changing records in an external system are the cases where this matters most and is most often left out.

| Before | After |
|---|---|
| Confirm | Approve and post to the ledger |
| Accept suggestion | Apply to all 12 matching cases |
| Reject | Reject and add a reason |
| AI-generated | Drafted by Creatio.ai, not reviewed yet |

## 9. Copy that depends on what sits beside it

Business rules hide and show fields, panels and steps; templates move blocks; a later edit removes a panel. The text around them usually keeps pointing at what is gone. Three kinds of breakage, all of which read fine on their own:

1. **Pointing words.** *Fill in the fields below*, *on the left*, *this list*, *as shown above* — pointing at a block that, in this rule state or after this edit, is not drawn.
2. **Counts taken from something else.** *All three documents are required* on a step that now asks for two.
3. **An answer without its question.** A helper line or a summary that explains a value that is not on the page.

**Sweep for it rather than reading for it.** List the visible strings that contain *this record, the record, this list, the list, below, above, on the left, on the right, beside, here, shown, you opened*, then check each one on the rendered page in every state a business rule can produce — and again after any field, panel or step is removed. Most hits are fine; the few that are not would have shipped. Do not write counts that come from data into a string; bind them, or word the text so it holds for any count.

## 10. Writing for localisation

Every visible string localizable, resource keys named by role, no concatenation, room for longer translations, no idiom, short sentences, dates and numbers formatted by the platform: clio `get-guidance name=page-modification-labels-and-text`, *Writing for localisation*.

## 11. Style basics

Sentence case, no full stop, typical wording, a helper line under a non-obvious heading, active voice, second person, short words, contractions, no jargon, no emoji: clio `get-guidance name=page-modification-labels-and-text`, *Style basics*.

## 12. Check the words on the rendered page

What `get-page` shows is checked every time (clio `page-modification-labels-and-text`, *How the words are checked*). The rest needs the rendered page and follows the saved verification preference (`page-modification-design`, *How a check runs*): on automatic, do the checks below before calling the copy done; on manual, give the user this list and report each item as not checked.

- **Read every string on the rendered page**, in each state the page can be in: a new record, a filled one, read-only, each business-rule branch, each stepper step, each dialog the page opens.
- **Read every button and menu caption with only the page title or the dialog's question in view**: you can tell what a click does, and no word repeats the title (`page-modification-labels-and-text`, *Buttons and actions*).
- **Run the pointing-word sweep** (section 9).
- **Check that nothing shows a resource key, an untranslated string or a mixed language**, and, where the environment has a second culture enabled, look at the page in it for truncated captions.
- **Check that every message you wrote appears where the user is looking** — validator messages under their field, errors in a place that stays, status without stealing focus.
- **Report what you checked and what you did not** — for example, "copy read in all three rule states; second culture not enabled on this environment, translations not seen rendered".
