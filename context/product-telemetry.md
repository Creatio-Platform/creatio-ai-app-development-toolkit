# Product Telemetry Contract

This file owns ONE thing: **where each CAADT flow's telemetry stages land** — which decision point of which
workflow emits which stage.

Everything else about telemetry is owned by clio and MUST be read from there, not restated here:

- **`get-guidance name=product-telemetry`** — the stage vocabulary, the `workflow` and `variant`
  fields, the consent flow and withdrawal, the payload rules, and the non-blocking rule.
- **`get-tool-contract`** for `send-telemetry` — the authoritative executable schema.

Read the guidance article before your first emission of a run. Do not infer the vocabulary from this
file; a stage name spelled from memory is rejected by clio's allow-list.

The one field this repository supplies: use the static Analytics Context from the installed skill or
rule for `coding_agent` and `plugin_version`.

## When the connected clio does not accept the vocabulary

Nothing here probes clio's version before emitting; the pairing is made compatible by release order
(clio ships the vocabulary first, then the guidance, then this toolkit), and a mismatch is made
visible rather than guessed around.

- **Agent side.** A `send-telemetry` rejected with `unknown-event-name` means the installed clio
  predates the flow-agnostic vocabulary. Stop emitting for the rest of the run and carry on with the
  task; do not fall back to the deprecated app-creation names, and do not report it as a task failure.
  The guidance article owns this rule, this is only where it lands for CAADT flows.
- **Hook side.** The session-start floor is attempted at most `FLOOR_ATTEMPT_LIMIT` times per session.
  When every attempt is refused, the hook writes one stderr line per session carrying clio's own
  rejection code from the last answer, and `unknown-event-name` gets a second line naming the cause
  and the fix (upgrade clio). That line is the difference between a deploy that shipped ahead of the
  clio it needs and a transient refusal for a bad field, which need opposite responses. See
  `docs/telemetry-transport-decision.md`, "The floor's exactly-once contract".

## Which `workflow` value a CAADT flow reports

`workflow` identifies the flow; the stage names are shared. Pick the value for the flow you are
actually running.

| You are running | `workflow` | Business-plan decision points apply |
| --- | --- | --- |
| App creation or business-shaped feature work | `app-creation` | Yes |
| Classic→Freedom UI migration | `classic-to-freedom-migration` | No — that skill has its own plan and approval |
| Freedom UI web→mobile page conversion | `mobile-page-conversion` | No — `approve-conversion-plan` / `approve-section-registration` instead |
| Branding / theming | `branding` | No — `approve-branding-summary` / `confirm-environment-wide-change` instead |
| A targeted, implementation-ready edit to an existing app | `app-maintenance` | No |
| Freedom UI page optimization (`freedom-page-optimizer`) | `app-maintenance` | No — it approves each diff itself |

**Being exempt from the `confirm-understanding` / `approve-business-plan` decision points is not being exempt from telemetry.** Those
flows do not reach the app-creation decision points, so event names tied to them would leave those
flows with nothing to emit. Their emission points are their own approval points instead, listed below.

## Where each flow's stages land

The stages are generic; the *points* are each flow's own approval points.

**This table is the condensed, cross-flow summary — it is not the only place this mapping lives, and
that is deliberate rather than the drift risk it can look like.** Each flow's own `SKILL.md` (and,
for the app-creation/app-maintenance pair, `rules/creatio-app-orchestrator.mdc`) carries the SAME
mapping again, expanded to that flow's full stage list — this table only has room for four columns,
so a flow's own file is what actually tells an agent running that flow every stage it must emit, not
just the four picked out for side-by-side comparison here. What this delegation removed was the
STAGE VOCABULARY itself — the closed list of valid names and what each one generically means, owned
by `get-guidance name=product-telemetry` and restated nowhere in this repo — not each flow's own
emission-point guidance, which cannot be centralized without losing the per-flow granularity an agent
running that flow actually needs at the point of emission. `tests/test_product_telemetry_contract.py` is what keeps the two from silently drifting apart: one
test requires every stage to appear in at least one flow's own file, and another fails the build the
day any surface — this file, a `SKILL.md`, the Cursor rule, the installer — names something clio's
allow-list does not recognise.

| Flow | `plan_presented` | `plan_approved` | `work_item_completed` | Notes |
| --- | --- | --- | --- | --- |
| `app-creation` | the BA-style Business Plan is shown in full | approval at `approve-business-plan` | per created section/page | `build_started` after approval at `approve-business-plan`, once runtime context is available |
| `classic-to-freedom-migration` | the engine-written `plan.md`, presented verbatim | explicit approval, before the first Freedom artifact | per migrated page (`variant=page`) | `plan_blocked` with `variant=engine-gate` on each `⛔` run |
| `mobile-page-conversion` | the plain-language conversion plan | **`approve-conversion-plan`** | per built mobile page; also on registration at **`approve-section-registration`** (`variant=section`) | `plan_blocked` with `variant=converter-unavailable` when clio does not ship `get-mobile-page-conversion-guide` |
| `branding` | the single final summary | approval at `approve-branding-summary` | per applied asset (`variant=theme` / `logo` / `background`) | palette confirmation is a `user_input_received` |
| `app-maintenance` | — (skips planning) | — | per applied change | `plan_skipped` at the start makes the skip explicit |
| `app-maintenance` via `freedom-page-optimizer` | the findings and the proposals | the developer approves the first diff | per applied change set (`variant=page`) | `build_started` at the first `prepare`; an analysis-only run sends no `plan_approved` |

Two rules that decide *when*, and that this table depends on:

- **Emit at the point named, not batched at the end.** A stage recorded after the fact cannot show
  where a run stopped, which is the whole point of a funnel.
- **What counts as a `work_item_completed` unit in each flow.** That it is one event per unit and never
  zero is owned by the guidance article — read it there. What belongs here is the flow's own definition
  of a unit: an entity schema, a column, a lookup, a page, a section, a mobile page, a navigation
  registration, or an applied branding asset. One event each, at the moment that unit is verified, with
  its own `variant`. A run that touched three of these reports three.
- **`workflow_started` goes at the first user input of the flow**, and it is also the call that
  persists a first-run consent decision — see the guidance article for that interaction.

## Overlay skills have no workflow of their own

`creatio-schema-naming` and `creatio-ui-guidelines` supply rules to whichever flow is running. They
MUST NOT open a telemetry session of their own — the enclosing flow already reports its stages, and a
second session double-counts the same run.

The single exception is a standalone invocation: the developer called the overlay directly, no other
CAADT flow is active, and the run still changes the environment. That is a targeted edit — report it
as `app-maintenance` so the change is not invisible.
