# Buttons and actions

Use this reference for buttons, menus and actions: placement, how many in the header, styles, icons. Long-running and destructive actions: `ux-writing.md` §6 and §7. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (`SKILL.md`, *When rules collide*).

## Button placement

- **Page-level actions (pass/fail)** (save, refresh, run a process) go in the header's `ActionButtonsContainer`, top right; which ones become buttons and which go in the menu: *Where an action goes*.
- **Context-specific actions (default)** (fill a field, run a calculation) go next to the component that shows their result, so cause and effect connect.
- **An action on the record a profile island represents may sit in that island instead of the header (heuristic)**, in the island's header or under its fields in a `crt.FlexContainer`, as the context decides (a side-column panel header takes only icon buttons: *Actions in a panel header*): *Escalate* in the island of the case it escalates. Either place, never both (*Where an action goes*). **The island holds one or two such buttons (default)**, the rest in its menu. When the island already has an action, communication actions (*Call*, *Send email*) are not more buttons: they come through the platform's communication options on the phone and email fields, or the island's menu.
- **An action that changes one field is that field (default)**, editable in the record states where the change is allowed: the *Approver* field, not a *Change approver* button beside it.
- **Wrap buttons in a `crt.FlexContainer`, not directly on a grid (pass/fail).** Flex adapts to label length and translation and keeps heights aligned. A button beside an input ("Calculate" beside a value) shares one flex with it.
- **A button is visible and active only when it can be used (default)**, by record state and user rights; state-dependent actions that no longer apply are hidden ("Submit" once under approval).

## Where an action goes

**Every action has one place, chosen by what it belongs to (default).** Name the place and the reason for each action in the plan; an action never appears in two places, except on a list page, where *Actions on the list* in `page-list.md` gives the main row action and a daily action a second way to them.

**Trimming the header moves actions, it never removes them (pass/fail).** When the header holds more than its limits allow (*The record page header*), every other working action goes to the *Actions* menu (2), beside its block (3) or onto its list (4). Removing an action is a separate decision for the user to make, not a side effect of the layout; the plan and the report name where each moved action went.

1. **A header button** — a key action of the record that must stay reachable from any tab and scroll position, chosen by the record's state: *Submit* on a draft, *Update template* on a rejected one, none once there is nothing to do. A decision with two outcomes (Approve / Reject) takes both. Their group, number and look: *The record page header*.
2. **The header's *Actions* menu** — the record's other actions once there are more than three of them, and, as its items, actions on the record as a whole needed rarely (*Pause*, *Copy*). One text button *Actions* with a caret, last in the content group, right before Close; in that group it is preferred over an icon `⋯`.
3. **Next to the block it acts on** — an action performed in the context of one card, field group or island, in that block's header or under its fields, as the context decides (*Request inspection* by the inspection data, *Open case* in the card about that case); how a block's header takes it: *Actions in a panel header*. An action on the record a profile island shows may sit in that island instead of the header: *Button placement*.
4. **On the related list** — an action on a detail: adding a record is the `+` of its list, and an action on the list's rows lives in the list panel's header (*Actions in a panel header*) or its row menu. It is not repeated in the header.

### The record page header

**The header's first row holds two groups of buttons, left to right (default):** the actions on the record's content (business actions such as *Approve*, *Submit*, *Renew*), then the actions on the card itself (Close, Print, the lock, and when needed others such as full screen), rightmost. Buttons that look alike stand together, and within a group buttons go by priority, from bigger to smaller.

- **The content group: text buttons, exactly one of them primary when the state has an action (pass/fail)** — the page's main action in the record's current state, blue, first in the group; in edit mode Save is that primary (*Button styles*). A header never has two primaries.
- **At most one coloured second action, and only of the same decision (pass/fail)**, right after the primary: red (warning) for its negative outcome, green (secondary) for a positive alternative to it. Which colour value is which: *Button styles*.
- **The other content actions are white buttons with dark text, at most three (pass/fail).** When there are more than three, they go into the text button *Actions* with a caret (2), the last button of the group, so it stands right before Close.
- **The card group: Close (or Save · Cancel in edit mode), then its icon buttons (default)**, with the platform's Print button beside the lock (*Button styles*). When the card group has many icon buttons, they may fold into one icon button `⋯` right of Close, Print excepted **(heuristic)**. The lock may fold in with them or stay visible beside Print; either is right.
- **At most one `⋯` in the header, and only in the card group (pass/fail);** a header with none is better: the content group's extra actions go into *Actions*, not `⋯`.
- **A business action that cancels the record (*Cancel*) is its own white button in the content group (default)**, never an item of *Actions* or `⋯`, and it counts toward the three white buttons. It is not the card group's Cancel of edit mode: caption it by its object when both can show (*Cancel order*, `ux-writing.md` §2).
- **No Delete on a record page (default).** The record page templates' header has no Delete (Save, Cancel, Close and the lock; read from the five Freedom UI record templates on 10.3.1281); a record is deleted from its list, by the row menu or the bulk action. Do not add one to the header, the *Actions* menu or `⋯`.

On a read-only page the header is [content actions] · Close · [icon buttons] · the lock. **Its second row holds the toggle buttons of the toggle panels** (Feed, Attachments, and panels such as Next steps or Playbook): they open a panel, are not action buttons, do not count toward any limit, and no ordinary action goes there. No split button in the header: *Actions* opens its menu from the whole button. These limits are layout rules: a stand whose pages carry more header buttons does not override them (*Match existing styles* in `layout-mechanics.md`). They are about the page header only: a stepper's footer, with its own primary (Next, Finish), is a separate context the header groups do not govern (`page-step-by-step.md`). Examples: the record header component *Header | Case* in the Creatio Design System 1.0 Figma file and the record-page prototypes in its Sandbox file.

### Actions in a panel header

**In the side column, a panel's header takes only icon buttons, and only when they fit (default).** An icon button there has a tooltip; a text button never goes there. The title and its icons stay on one line with nothing cut, so a long title leaves the header with no buttons. An action that does not fit as an icon goes next to the field it concerns, or the panel moves to a tab where there is room: a *Change approver* text button squeezed into the header of a side *Approval* island is the case this prevents. Which side islands collapse: *Balance the page* in `page-record.md`.

**In the wide part of the page, a list's own action (beyond the platform's `+`, refresh, search and `⋮`) may take one of these places (heuristic):**
- a button at the right end of the panel header, before the record count and Σ, apart from the standard icons: the System Settings *Values for users and roles* panel on 10.3.1281 does this with `fullWidthHeader: true`, `titleWidth: 18` and a two-column `crt.GridContainer` in `tools` (the standard icons in a left `crt.FlexContainer`, the action and `crt.Summaries` in a right one with `justifyContent: "end"` and `gap: "small"`); its button is `color: "outline"`;
- a transparent button among the standard icons, before search.

Icon, text, or text with an icon, as the context needs. An action the list needs rarely may go into the panel's `⋮` instead.

**A group's header in the wide part may hold its action, set apart from the title (default).** With `fullWidthHeader: false` the platform ignores `titleWidth`, and the tools start 5 px after the end of the title text (measured on the shipped `Tasks_FormPage`, 10.3.1281), so a text button there reads as part of the title. For a group action, set `fullWidthHeader: true` with a numeric `titleWidth`: the title takes that share of the header width and the tools start after it. A list panel with only the standard icons keeps its Designer settings (*Related lists* in `block-lists.md`).

## Button styles

- **A button's colour is one of the platform's `color` values (pass/fail)**, never a CSS colour or a `styles` map, which `crt.Button` does not apply:

  | Look | `color` | In the Designer |
  |---|---|---|
  | Blue, filled: the primary | `primary` | Primary |
  | Green, filled: a positive second action | `accent` | Focus |
  | Red, filled: a negative or destructive second action | `warn` | Warning |
  | White with dark text, like Close: every other button | `default` | Plain |

  The label still carries the meaning (`Approve`, `Reject`), and no other button colours appear, except `outline` for a list's own action in its panel header (*Actions in a panel header*). Resolve the values via `get-component-info` for `crt.Button`.
- **A button you add beside an existing one takes that button's size (default)**, in the record page header, a panel toolbar or a dialog alike, whether the neighbour is native, from the template or the stand's own. Before writing your button, read the neighbour's `size` in the page schema or the template bundle (`get-page` `bundle.json`); a neighbour without `size` renders the component default (`get-component-info crt.Button`), so give yours the same value or none. Do not set a size of your own choosing: one row of buttons shares one height, and a filled button a step lower shows at once. On a list panel's toolbar this means no `size` at all (*Related lists* in `block-lists.md`).
- **One Primary button per context (pass/fail)**, for the main action or the active dialog action. In a record page header it is the content group's primary (*The record page header*); in edit mode Save is the primary, so the content group's primary waits until the record is saved. Save and Apply stay the default primary.
- At most one green (`accent`) button per context, a positive action beside the primary: in the record page header only as the coloured second action (*The record page header*), in a dialog as its one extra positive action (*Dialogs and modals* in `page-dialogs-and-mini.md`). White (`default`) buttons for neutral actions, within the header's limit.
- **A primary action with close variants is a split button (default)** (Save / Save and new / Save and close) in a dialog or a toolbar; it counts as the single primary. The record page header has none (*The record page header*).
- **Reports print through the platform's Print button (pass/fail)**, whose dropdown follows the reports registered for the object; a hand-built report button drifts out of date. Resolve it via `get-component-info`. On a record page it stands in the header's card group, after Close and beside the lock; it does not count toward the content group's limits and is never hidden in a menu.

## Icons

- An icon matches the action unambiguously; every icon button has a tooltip and accessible text.
- **A set of related actions or menu items gets distinct, fitting icons (default)** from the Freedom UI library, in one style, so items are told apart at a glance. Quick filters: *Filters and search* in `page-list.md`.

## Button vs menu action vs checkbox

- A visible button for a key action of the record's current state that changes data or starts a process (*Where an action goes*); a menu item for rare ones; a checkbox for state data that runs no process; the field itself for an action that only changes that field (*Button placement*).
