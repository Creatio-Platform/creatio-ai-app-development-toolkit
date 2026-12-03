# Step-by-step page (stepper)

Use this reference for a page that leads the user through ordered stages of one task. Where a rule's strength is not obvious, its lead sentence names it: **pass/fail**, **default** or **heuristic** (`SKILL.md`, *When rules collide*).

A record's stage bar is not a stepper: `page-patterns.md`, *Stage bar is not a stepper*.

- **Applies to** a page that leads the user through the ordered stages of one task (a configurator, an onboarding, a multi-stage request). A record's ordered process state is the DCM progress bar (*Choosing the page template (before you create the page)* in `page-record.md`); areas the user switches freely are tabs.
- **A stepper is several components, each placed once (pass/fail).** `crt.Stepper` holds the steps (`crt.StepperItem`) and shows one at a time; a separate `crt.StepperIndicator`, linked by `for`, shows and switches the steps; one set of Previous, Next and Finish buttons serves all steps. Take the property contract (`activeStep`, `linear`, the generated `<StepperName>_*` attributes, the navigation buttons) from `get-component-info`. Always place an indicator; never copy it or the buttons into each step.
- **By default the indicator is alone in a full-width standard island directly under the page header**, horizontal, above all step content; it adapts to its width by itself. `titlePosition: "below"` keeps the row light. On the user's request it can sit in any container outside the steps, such as a side column (`orientation: "vertical"`); when indicator and stepper should read as one component, both go in one container, indicator first.
- **By default the stepper is in a second full-width standard island below**, with the page's usual gap between islands; step content uses plain inner grids (*New island / card container — standard settings* in `layout-mechanics.md`). Step content, header and footer get no padding of their own.
- **The indicator island is only as tall as the indicator (pass/fail).** Put both islands in a flex column (`crt.FlexContainer`, `direction: "column"`). In a grid whose rows share the height equally, the indicator island grows to the stepper's height; there, read the row sizing in `get-page` and size the indicator row to its content.
- **The frame stays the same on every step (default).** Only the step content changes; a block several steps share keeps its position and width. The stepper island fills the page area's height, so a short step does not end halfway down an empty page.
- **The step header says what to do on this step (default).** The step's `tools` slot is its header ("Step N of M:" and a title from the Designer). Under the title, add one or two short sentences, each a `crt.Label` in `tools` with its own localizable string: what to do, as an action, and what happens next when not obvious. Write for the specific step, never "Fill in the fields".
- **Header typography stays standard (pass/fail).** Counter and title in one row (`crt.FlexContainer`, `direction: "row"`, `alignItems: "baseline"`), both `labelType: "headline-3"`, the counter in `var(--crt-color-text-muted)`, the title in `var(--crt-color-text-heading)`; a description line is `labelType: "caption"` in `var(--crt-color-text-muted)`. Size only through `labelType`, color only through these variables; never `labelFontSize` / `labelLineHeight` / `labelStyle` or a hex color. The page header and the indicator keep their own look.
- **Navigation buttons are placed once, by default in the stepper's `footer`**: Previous at the start, Next and Finish at the end, bound to the generated navigation attributes per the `get-component-info` recipe, with the recipe's colors. The footer is its own context with its own primary (Next, Finish): the record page header's groups and limits (*The record page header* in `block-actions.md`) do not apply to it. The footer also keeps keyboard focus on a step change. On the user's request they go in the page header zone or elsewhere, still one set.
- **Step captions are short Sentence case nouns (default)** ("Product selection"), as localizable strings; the indicator and screen readers use them.
- **Each step is page content inside the ordinary shell (default)**, not a modal. A consequential either/or choice inside a step is selectable cards (*Choice controls* in `block-fields.md`).
- **A wizard configures; pages maintain (default).** Every value the wizard sets stays changeable on the record or settings page without re-running it.
- **The final button names the result (default)** ("Create request", not "Next"), and finished steps show a done state.

## Traps

- Three steps that should be one form, or a step with one field: merge them.
- No way back without losing input; validation only at the end.
