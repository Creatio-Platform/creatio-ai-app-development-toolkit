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
3. **Next to the block it acts on** — an action performed in the context of one island or field group, in that block's header or under its fields, as the context decides (*Request inspection* by the inspection data, *Open case* in the island about that case); how a block's header takes it: *Actions in a panel header*. An action on the record a profile island shows may sit in that island instead of the header: *Button placement*.
4. **On the related list** — an action on a detail: adding a record is the `+` of its list, and an action on the list's rows lives in the list panel's header (*Actions in a panel header*) or its row menu. It is not repeated in the header.

### The record page header

**The header's first row holds two groups of buttons, left to right (default):** the actions on the record's content (business actions such as *Approve*, *Submit*, *Renew*), then the actions on the record page itself (Close, Print, the lock, and when needed others such as full screen), rightmost. Buttons that look alike stand together, and within a group buttons go by priority, from bigger to smaller.

- **The content group: text buttons, exactly one of them primary when the state has an action (pass/fail)** — the page's main action in the record's current state, blue, first in the group; in edit mode Save is that primary (*Button styles*). A header never has two primaries.
- **At most one coloured second action, and only of the same decision (pass/fail)**, right after the primary: red (warning) for its negative outcome, green (secondary) for a positive alternative to it. Which colour value is which: *Button styles*.
- **The other content actions are white buttons with dark text, at most three (pass/fail).** When there are more than three, they go into the text button *Actions* with a caret (2), the last button of the group, so it stands right before Close.
- **The page group: Close (or Save · Cancel in edit mode), then its icon buttons (default)**, with the platform's Print button beside the lock (*Button styles*). When the page group has many icon buttons, they may fold into one icon button `⋯` right of Close, Print excepted **(heuristic)**. The lock may fold in with them or stay visible beside Print; either is right.
- **At most one `⋯` in the header, and only in the page group (pass/fail);** a header with none is better: the content group's extra actions go into *Actions*, not `⋯`.

**The rest of the header (default):**

- On a read-only page the header is [content actions] · Close · [icon buttons] · the lock.
- Its second row holds the buttons that open panels (Feed, Attachments, Next steps, Playbook). They are not actions: they count toward no limit, and no action goes into that row.
- *Actions* is a plain button that opens its menu, not a split button.
- The header limits are layout rules: a stand whose pages carry more header buttons does not override them (*Match existing styles* in `layout-mechanics.md`).
- They govern the page header only, not a stepper's footer with its own Next and Finish (`page-step-by-step.md`).

### Actions in a panel header

A panel header is the title row of an island, a field group or a related list: its title, the collapse chevron and, on the right, the tools area where buttons go. A button there acts on that panel's content, such as a list's own action or an action on the group's fields; actions on the whole record go to the page header (*The record page header*).

**In the side column: icon buttons only, and only when they fit (default).** Each icon button has a tooltip; a text button never goes there. The title and the icons stay on one line with nothing cut, so a long title leaves the header with no buttons. An action that does not fit as an icon goes next to the field it concerns, or the panel moves to a tab where there is room. Which side islands collapse: *Balance the page* in `page-record.md`.

**In the wide part of the page, a list's own action (one the platform does not supply: not `+`, refresh, search or `⋮`) takes one of two places (heuristic):**
- a button at the right end of the panel header, set apart from the standard icons. The config: `fullWidthHeader: true`, a numeric `titleWidth`, and a two-column `crt.GridContainer` in `tools`, with the standard icons in the left `crt.FlexContainer` and the action in the right one (`justifyContent: "end"`, `gap: "small"`); the button is `color: "outline"`. A summary is not part of this recipe: the panel shows one only where the page needs a count or a total (the summary rule in *Related lists*, `block-lists.md`), and then the button stands before it in the right column. This is the only way to put a button at the right end, and it has a cost: the numeric `titleWidth` fixes the title's share of the header, so a long or translated title, or a zoom, can cut it. Take it for a short title, and check the title at the check window;
- a transparent button among the standard icons, before search.

Icon, text, or text with an icon, as the context needs. An action the list needs rarely may go into the panel's `⋮` instead.

**A group's action in the wide part goes into its header tools, set apart from the title by a padding (default).** The header keeps `fullWidthHeader: false`: the title takes the width of its own text in any language and at any zoom, and the tools start right after it, so a button placed there bare reads as part of the title. Put the button in a `crt.FlexContainer` in `tools` with a left padding from the spacing grid (`padding: { left: "medium" }`). Do not switch the header to `fullWidthHeader: true` for this: a numeric `titleWidth` fixes the title's share of the header, and a longer translation or a zoom cuts the title.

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
- **Reports print through the platform's Print button (pass/fail)**, whose dropdown follows the reports registered for the object; a hand-built report button drifts out of date. Resolve it via `get-component-info`. On a record page it stands in the header's page group, after Close and beside the lock; it does not count toward the content group's limits and is never hidden in a menu.

## Icons

- An icon matches the action unambiguously; every icon button has a tooltip and accessible text.
- **A set of related actions or menu items gets distinct, fitting icons (default)** from the Freedom UI library, in one style, so items are told apart at a glance. Quick filters: *Filters and search* in `page-list.md`.

## Button vs menu action vs checkbox

- A visible button for a key action of the record's current state that changes data or starts a process (*Where an action goes*); a menu item for rare ones; a checkbox for state data that runs no process; the field itself for an action that only changes that field (*Button placement*).
