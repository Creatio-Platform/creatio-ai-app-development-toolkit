<!-- Page design proposal template: fill it before building a page. Checks it must pass: *Quick audit checklist* in references/review-checklists.md. -->

## Page goal
[User role, task, completion signal: the page's one question]

## Recommended Freedom UI pattern
[Record page / mini page / wizard / dashboard / dialog, and the template. Home page: its kind, the second kind considered and why it lost (*Choose the kind* in references/page-home.md)]

## Stand conventions
| Style | Value | Source page |
|---|---|---|
| Panel chevron | ... | ... |
[Or "none: skill defaults". Styles only; sizes and layout limits follow the skill (*Match existing styles* in references/stand-and-components.md).]

## Options considered
[Complex page only: two structurally different options, the criteria, the one rejected and why. Omit otherwise.]

## Layout
- Header: ...
- Left/profile island: ...
- Main content: ...
- Tabs/groups: ...
- Widgets/metrics: ...
- Grid of each container that gets a block: columns, rows, gap, as read with `get-page` (*Size from the grid* in references/design-judgement.md)

## Fields
| Group | Field | Behavior |
|---|---|---|
| Basic information | Name | Required, primary display, auto-filled where possible |

## Related lists
| List | Inline add and edit | Mini page | Full page |
|---|---|---|---|

## Metrics

[Record page: where the metrics stand and why, a row above the tabs, an island in the side column, or none (*Where the metrics stand* in references/design-judgement.md).]

| Question | Value | Context line | Good direction | Meaning | Open | Build |
|---|---|---|---|---|---|---|
[One table per state of the record when its metrics differ by state (before and after a decision). Every cell filled; an empty *Context line* or *Open* cell says why (*Design the metrics first* in references/design-judgement.md).]

## Charts
| Question it answers | Component | Tab | Height |
|---|---|---|---|

## Actions
| Action | Placement | Why here | Style | State/confirmation |
|---|---|---|---|---|

## Copy rules
[Labels, placeholders, tooltip examples]

## Accessibility and validation
[Contrast, alt text, errors, statuses]

## Assumptions
[What you assumed where you could not ask, and what changes if it is wrong.]

## Not implemented
[What the page needs but the target version cannot show natively. Omit if none.]

## How it will be checked
[After the build the page judge answers its questions on every tab (references/page-judge.md); its table is the check, and no separate minimum-check block is filled. Name what the judge will look at on this page:
- cut values
- lists that scroll sideways
- list fill
- holes and rule-driven states
- panel chevrons
- the metrics, in the row or the side column, and island fill (`__vcFill`)
- chart heights
- spacing (`__vcSpacing`)]

## Acceptance checklist
- [ ] <checklist ID>: ...
