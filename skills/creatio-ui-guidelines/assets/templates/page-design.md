<!-- Page design proposal template: fill it before building a page. Checks it must pass: *Quick audit checklist* in ../../references/review-checklists.md. -->

## Page goal
[User role, task, completion signal: the page's one question]

## Recommended Freedom UI pattern
[Record page / mini page / wizard / dashboard / dialog, and the template]

## Stand conventions
| Style | Value | Source page |
|---|---|---|
| Panel chevron | ... | ... |
[Or "none: skill defaults". Styles only; sizes and layout limits follow the skill (*Match existing styles* in ../../references/stand-and-components.md).]

## Options considered
[Complex page only: two structurally different options, the criteria, the one rejected and why. Omit otherwise.]

## Layout
- Header: ...
- Left/profile island: ...
- Main content: ...
- Tabs/groups: ...
- Widgets/metrics: ...

## Fields
| Group | Field | Behavior |
|---|---|---|
| Basic information | Name | Required, primary display, auto-filled where possible |

## Related lists
| List | Inline add and edit | Mini page | Full page |
|---|---|---|---|

## Metrics and charts
| Question it answers | Component | Place | Height |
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
[After the build: the browser window resized to about 1470 px wide, confirmed by `window.innerWidth` (not page zoom); the minimum check on every tab, again with the right panel open, against the reference page (*The minimum check* in ../../references/visual-check.md); the filled report block opens the answer for the built page. Name what the check will look at on this page: cut values, lists that scroll sideways, list fill, holes and rule-driven states, panel chevrons, the metric row, chart heights, spacing (`__vcSpacing`).]

## Acceptance checklist
- [ ] <checklist ID>: ...
