# Buttons and actions

Use this reference for buttons, menus and actions: placement, how many in the header, styles, icons. Long-running and destructive actions: `ux-writing.md` §6 and §7. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (`SKILL.md`, *When rules collide*).

## Button placement

- **Page-level actions (pass/fail)** (save, refresh, run a process) go in the header's `ActionButtonsContainer`, top right; which ones become buttons and which go in the menu: *Where an action goes*.
- **Context-specific actions (default)** (fill a field, run a calculation) go next to the component that shows their result, so cause and effect connect.
- **An action on the record a profile island represents may sit in that island instead of the header (heuristic)**, below its fields in a `crt.FlexContainer`: *Escalate* in the island of the case it escalates. Either place, never both (*Where an action goes*). **The island holds one or two such buttons (default)**, the rest in its menu. When the island already has an action, communication actions (*Call*, *Send email*) are not more buttons: they come through the platform's communication options on the phone and email fields, or the island's menu.
- **Wrap buttons in a `crt.FlexContainer`, not directly on a grid (pass/fail).** Flex adapts to label length and translation and keeps heights aligned. A button beside an input ("Calculate" beside a value) shares one flex with it.
- **A button is visible and active only when it can be used (default)**, by record state and user rights; state-dependent actions that no longer apply are hidden ("Send for approval" once under approval).

## Where an action goes

**Every action has one place, chosen by what it belongs to (default).** Name the place and the reason for each action in the plan; an action never appears in two places, except on a list page, where *Actions on the list* in `page-list.md` gives the main row action and a daily action a second way to them.

**Trimming the header moves actions, it never removes them (pass/fail).** When the header is cut to 2–3 buttons, every other working action goes to the `⋯` menu (2), beside its block (3) or onto its list (4). Removing an action is a separate decision for the user to make, not a side effect of the layout; the plan and the report name where each moved action went.

1. **A header button** — a key action of the record that must stay reachable from any tab and scroll position. **The header's first row holds at most 2–3 of the record's own action buttons (default)**, besides Close (or Save · Cancel) and the lock, chosen by the record's state: *Submit for approval* on a draft, *Update template* on a rejected one, none once there is nothing to do. A decision with two outcomes (Approve / Reject) takes two of them. The platform's Print button is one of them when the object has reports, and stands after Close (*Button styles*). The others sit left of Save / Cancel or Close; on a read-only page the header is [actions] · Close. **How they look is a choice from these options (heuristic)**; pick one per app and keep it on every record page of the app:
   - **Icon-only, flat, with a tooltip**, one colour with Close — for frequent actions with a well-known icon. Reference: the Opportunity record page, whose first row holds *Run opportunity management process*, *Create new order* and *Attach quotation* this way, then Close and the lock.
   - **Short text, flat**, like Close — when no icon says the action unambiguously.
   - **One coloured, filled button for the decisive step** of the record's state: green for *Approve*, *Start* or *Activate*; the other outcome of a two-outcome decision beside it, as an outline or red button. The colour carries the meaning (*Button styles*).
   - **No header button**: a rare action goes to the `⋯` menu (2), and an action on one block goes beside that block (3), as on a page where *Open case* and *Request documents* sit in the island that shows the problem.
2. **The header's actions menu** — the other actions on the record as a whole, needed less often (*Put on hold*, *Copy*). One icon button `⋯` at the right end of the header, not a text button *Actions ▾*.
3. **Beside the block it acts on** — an action performed in the context of one card, field group or island (*Request inspection* beside the inspection data, *Open case* in the card about that case). An action on the record a profile island shows may sit in that island instead of the header: *Button placement*.
4. **On the related list** — an action on a detail: adding a record is the `+` of its list, and an action on the list's rows lives in the list panel's header toolbar or its row menu. It is not repeated in the header.

The header itself is Save · Cancel in edit mode, or Close, plus the lock. **Its second row holds the toggle buttons of the toggle panels** (Feed, Attachments, and panels such as Next steps or Playbook): they open a panel, are not action buttons, do not count toward the 2–3, and no ordinary action goes there. No split button in the header. The 2–3 limit is a layout rule: a stand whose pages carry more header buttons does not override it (*Match existing styles* in `layout-mechanics.md`). Examples: the record header component *Header | Case* in the Creatio Design System 1.0 Figma file and the record-page prototypes in its Sandbox file.

## Button styles

- **One Primary button per context (pass/fail)**, for the main action or the active dialog action. In a record page header, the record's own action buttons are flat unless the app chose the coloured decisive-step option (*Where an action goes*), and that button is then the header's one primary (in edit mode Save is the primary, so the decisive button waits until the record is saved). A primary may be green instead of the default blue for a step that starts, activates or approves; the other outcome of a two-outcome decision may be red or outline. The label still carries the meaning (`Start`, `Approve`, `Reject`), and no other ad hoc button colours appear. Save and Apply stay the default primary.
- At most one **Secondary** button for positive confirmation per context; **Plain** buttons freely for neutral actions.
- **A primary action with close variants is a split button (default)** (Save / Save and new / Save and close) in a dialog or a toolbar; it counts as the single primary. The record page header has none (*Where an action goes*).
- **Reports print through the platform's Print button (pass/fail)**, whose dropdown follows the reports registered for the object; a hand-built report button drifts out of date. Resolve it via `get-component-info`. On a record page it always stands in the header, after Close and before the lock, and counts toward the record's 2–3 action buttons; it is never hidden in the `⋯` menu.

## Icons

- An icon matches the action unambiguously; every icon button has a tooltip and accessible text.
- **A set of related actions or menu items gets distinct, fitting icons (default)** from the Freedom UI library, in one style, so items are told apart at a glance. Quick filters: *Filters and search* in `page-list.md`.

## Button vs menu action vs checkbox

- A visible button for actions used on most visits that change data or start a process; a menu action for rare ones; a checkbox for state data that runs no process.
