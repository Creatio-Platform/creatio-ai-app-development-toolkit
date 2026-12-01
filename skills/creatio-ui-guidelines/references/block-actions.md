# Buttons and actions

Use this reference for buttons, menus and actions: placement, how many in the header, styles, icons. Long-running and destructive actions: `ux-writing.md` §6 and §7. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (`SKILL.md`, *When rules collide*).

### Button placement

- **Page-level actions (pass/fail)** (save, refresh, run a process) go in the header's `ActionButtonsContainer`, top right; which ones become buttons and which go in the menu: *Where an action goes*.
- **Context-specific actions (default)** (fill a field, run a calculation) go next to the component that shows their result, so cause and effect connect.
- **Actions on the record a profile island represents (default)** (Escalate, Assign to me) go inside that island below its fields, in a `crt.FlexContainer`: one or two there, the rest in a menu.
- **Wrap buttons in a `crt.FlexContainer`, not directly on a grid (pass/fail).** Flex adapts to label length and translation and keeps heights aligned. A button beside an input ("Calculate" beside a value) shares one flex with it.
- **A button is visible and active only when it can be used (default)**, by record state and user rights; state-dependent actions that no longer apply are hidden ("Send for approval" once under approval).

### Where an action goes

**Every action has one place, chosen by what it belongs to (default).** Name the place and the reason for each action in the plan; an action never appears in two places.

1. **A header button** — the key action that must stay reachable from any tab and scroll position. A record page has at most one, and it depends on the record's state: *Submit for approval* on a draft, *Update template* on a rejected one, none once there is nothing to do. It sits left of Save / Cancel or Close, as the primary button when it is the main next step and as a secondary one otherwise. On a read-only page the header is [action] · Close.
2. **The header's actions menu** — the other actions on the record as a whole, needed less often (*Put on hold*, *Copy*). One icon button `⋯` at the right end of the header, not a text button *Actions ▾*.
3. **Beside the block it acts on** — an action performed in the context of one card, field group or island (*Request inspection* beside the inspection data, *Open case* in the card about that case). See *Button placement*.
4. **On the related list** — an action on a detail: adding a record is the `+` of its list, and an action on the list's rows lives in the list panel's header toolbar or its row menu. It is not repeated in the header.

Where the stand's record pages already arrange their header differently, follow them (the stand's own convention wins where its pages consistently differ; *Match existing styles* in `layout-mechanics.md`). Otherwise the header itself is Save · Cancel in edit mode, or Close, plus the lock; Feed, Attachments and the other panels sit in its second row. No split button in the header. Examples: the record header component *Header | Case* in the Creatio Design System 1.0 Figma file and the record-page prototypes in its Sandbox file.

### Button styles

- **One Primary button per context (pass/fail)**, for the main action or the active dialog action. It may be green instead of the default blue for a step that starts or activates a process; the label still carries the meaning (`Start`, `Activate`), and no other ad hoc button colors appear. Save and Apply stay the default primary.
- At most one **Secondary** button for positive confirmation per context; **Plain** buttons freely for neutral actions.
- **A primary action with close variants is a split button (default)** (Save / Save and new / Save and close) in a dialog or a toolbar; it counts as the single primary. The record page header has none (*Where an action goes*).
- **Reports print through the platform's Print button (pass/fail)**, whose dropdown follows the reports registered for the object; a hand-built report button drifts out of date. Resolve it via `get-component-info`.

### Icons

- An icon matches the action unambiguously; every icon button has a tooltip and accessible text.
- **A set of related actions or menu items gets distinct, fitting icons (default)** from the Freedom UI library, in one style, so items are told apart at a glance. Quick filters: *Filters and search* in `page-list.md`.

### Button vs menu action vs checkbox

- A visible button for actions used on most visits that change data or start a process; a menu action for rare ones; a checkbox for state data that runs no process.
