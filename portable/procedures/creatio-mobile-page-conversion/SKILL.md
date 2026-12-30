---
name: creatio-mobile-page-conversion
description: 'Convert a Creatio Freedom UI WEB page into a Freedom UI MOBILE page for the Creatio Mobile app. Apply proactively — even if not explicitly selected and even if the user does not say "convert" — whenever the user wants an existing web page made available on mobile: convert/port a web page to mobile, build a mobile list or form page from an existing web page, or register a converted page as a mobile section/workplace. This skill runs the conversion procedure (get-mobile-page-conversion-guide → plain-language plan → the developer approves the plan → build the mobile body → the developer decides on section registration) so that nothing is written to Creatio before the developer decides. Keywords: convert to mobile, web to mobile, page to mobile, mobile page, mobile list page, mobile form page, Freedom UI mobile, MobileFormPage, MobileListPage, register mobile section, mobile workplace, get-mobile-page-conversion-guide, Leads_ListPage to mobile.'
---

# Creatio mobile page conversion

Use this skill whenever the user wants an existing **Freedom UI WEB page** made available in the
**Creatio Mobile app** — converting/porting a web page to a mobile **list** or **form** page, and
optionally registering it as a mobile section. This is a **targeted, implementation-ready change**: it
does **not** require a BA-style Business Plan or the app-generation flow.

## Files

The conversion procedure lives next to this file at `./references/page-to-mobile-conversion.md`: the
steps, their inputs and outputs, the decision points, and the plan and report formats. Every other
source this skill reads is a clio article, fetched with `get-guidance`.
The conversion follows that procedure, not memory.

## Preflight: confirm the converter surface is available (check first)

The Web→Mobile converter needs two clio-side pieces: the `get-mobile-page-conversion-guide` tool and
the `get-guidance` article `freedom-page-web-to-mobile-conversion`. Both ship enabled — there is no
feature flag to turn on — but an older clio may predate them. (The general page tools `create-page` /
`update-page` / `validate-page` and `create-related-page-addon` (web `RelatedPage` + mobile
`MobileRelatedPage` via `schema-type=mobile`) are always available too, but on their own they are not
enough to run this flow correctly.)

Before the Load order below, verify the converter is available by calling **`get-tool-contract`** and
checking for `get-mobile-page-conversion-guide` in the index it returns.

Use `get-tool-contract`, NOT the server's `tools/list`. The converter is a long-tail tool: it is
reachable through `clio-run` and discovered through the tool-contract index, and it is deliberately
absent from `tools/list` even when it is present and working. Judging it by `tools/list` reports every
clio as missing the tool, including the newest one — and the message below would then tell a fully
up-to-date user to update clio, every time they retry.

- **If present** → also confirm the paired guidance article loads before proceeding: Load order step 2
  calls `get-guidance` with name `freedom-page-web-to-mobile-conversion`. If that call answers with a
  guide-not-found error (the article is absent or was renamed) instead of returning the real conversion
  guidance, **STOP** — this is a DIFFERENT failure than the tool being missing, and updating clio may
  not fix it on its own, because the guidance library is fetched and cached separately from the tool.
  Tell the user verbatim:

  > The `get-mobile-page-conversion-guide` tool is available, but its
  > `freedom-page-web-to-mobile-conversion` guidance article could not be loaded (missing, renamed, or a
  > stale cached guidance library). Refresh the guidance library with `clio update-knowledge`, then
  > re-run. If it still does not load, update clio itself (`dotnet tool update clio -g`) and re-run; and
  > if it still does not load after that, check whether the article was renamed (`get-guidance` with
  > name `list` returns the catalog of guide names).

  Do NOT proceed with the tool but no guidance, or you will build the body missing the paste-verbatim
  data-section and hard mobile rules with no warning. Otherwise proceed with the Load order and the flow.
- **If absent from the tool-contract index** → this clio does not ship the converter. **STOP** and tell
  the user verbatim:

  > The Web→Mobile converter is not available in your clio. Update it with:
  > `dotnet tool update clio -g`
  > then re-run this request.

  Do **not** run the conversion from memory or hand-roll the mobile body with the general page tools —
  without `get-mobile-page-conversion-guide` and the `freedom-page-web-to-mobile-conversion` guidance you
  lack the authoritative component mapping and paste-verbatim data sections.

## Load order

1. Read `./references/page-to-mobile-conversion.md` — the **procedure**. It defines the full flow, the
   decision points (below), the exact tool sequence, and the conversion report. Follow it exactly.
2. Read clio `get-guidance` with name `freedom-page-web-to-mobile-conversion` — the advisory ENGINE-layer
   guidance and the single source of truth for the body-building mechanics (component classification,
   per-operation `viewConfigDiff` rules, `values` paste, the paste-verbatim data-section rules, adaptive /
   tab-body / normalization behavior, the hard mobile rules). The playbook defers to it for all mechanics.
3. Read clio `get-guidance` with name `mobile-page-modification` for mobile platform basics
   (separate web/mobile pages, body format, component-registry differences).
4. **Before authoring the mobile page body (Flow step 7):** (a) call clio `get-guidance` with name
   `mobile-page-modification` — the platform-mandated mobile page-authoring guidance (mobile component
   registry, body constraints, Scaffold inheritance rules). clio requires this
   call before editing ANY mobile page body, and the mechanical `values` paste does not exempt it.
   Then (b) **invoke the `creatio-ui-guidelines` skill** and apply its mobile-relevant rules (component
   choice, lookups, fields, captions, tooltips, accessibility), and run its review checklist before
   treating the page as done. The `values` paste is mechanical, but `create-page` / `update-page` on a
   mobile page still author a Freedom UI page body, so the checklist applies as to any other page.
5. Resolve every clio MCP tool contract through `get-tool-contract`; do not hardcode payloads.
6. **One-schema rule:** capture the `schemaUId` returned by `create-page` and pass it as
   `target-schema-uid` on every subsequent `update-page`. Otherwise, when the chosen package is not the
   app's design package, `update-page` writes a replacing schema in the design package and leaves the
   created mobile schema empty — the Mobile app then loads the empty schema and crashes. Details in the
   playbook's Flow step 7.

## Product telemetry — emit the shared stages with `workflow: "mobile-page-conversion"`

Read `get-guidance name=product-telemetry` for the stage vocabulary, the consent flow and the payload;
this flow's emission points are the table below. Emit with clio MCP `send-telemetry`. Event names are **flow-agnostic stages**; this flow is
identified by the `workflow` field, so do not invent `mobile_*` event names — clio rejects them.

| Send | With | At the point where you |
| --- | --- | --- |
| `workflow_started` | — | take the first conversion request |
| `clarification_requested` / `user_input_received` | — | ask the developer something the flow waits on / receive their answer |
| `plan_blocked` | `variant=converter-unavailable` | find `get-mobile-page-conversion-guide` missing in the preflight above — emit before telling the user to update clio, then STOP as that section requires |
| `plan_presented` | — | present the plain-language plan |
| `plan_approved` | — | the developer approves at decision point `approve-conversion-plan` — before the first write |
| `build_started` | — | begin writing the mobile page |
| `work_item_completed` | `variant=page` | finish and validate a mobile page body, once per page — including each missing-target-page follow-up converted via the playbook's step 8a |
| `work_item_completed` | `variant=section` | complete section/workplace registration the developer approved at decision point `approve-section-registration` |
| `workflow_completed` / `workflow_failed` | — | reach the end of the run |
| `changes_requested` | — | the developer asks for further changes AFTER the conversion completed. Emit before starting that follow-up work |
| `changes_applied` | — | the follow-up changes are applied and verified |

Telemetry is non-blocking and must never interfere with a decision point. If clio rejects an event name
(older clio), stop emitting for the rest of the run and carry on.

## Decision points

Conversion is **analysis-first**: the guide tool writes nothing, and the developer decides at each point
below **after** seeing what it shows. The skill names the decisions; how they are asked is up to the host.
The request that started the run states what the developer wants, not a decision at any of these points,
and nobody else decides for the developer, even in an autonomous or headless run: without their answer,
nothing listed under a point runs.

| Decision point | The developer sees | Decides | Nothing of this runs before it |
| --- | --- | --- | --- |
| decision point `reuse-existing-mobile-page` | a mobile page that already exists for the source page or its entity (step 2a) | reuse it, or convert the page again | `approve-conversion-plan` of that page |
| decision point `approve-conversion-plan` | the plain-language conversion plan (step 5) | approve it, or view details and adjust it (the plan is shown again) | `create-page`, `update-page`, `validate-page`, `create-page-business-rules` |
| decision point `approve-custom-component` | the requirement, the built-in mobile components considered and why each does not fit, and the cost of a custom component: code to maintain, a build, properties that cannot be edited in Mobile Designer | build it, or do without it | creating, building, publishing or placing that component |
| decision point `approve-section-registration` | the section-registration intent: section or not, which workplace (step 7b) | register as proposed, adjust the registration (the intent is shown again), or skip | `odata-update`, `odata-create`, `create-related-page-addon` (this skill calls it only with `schema-type=mobile`) |
| decision point `convert-missing-pages` | the "Missing pages" list of the step 8 report of the page first asked for (step 8a) | convert them now, one at a time, or not | the conversion of any page from that list |

- `approve-conversion-plan` comes up for **every** page, and `approve-section-registration` for every page
  that has a registration to decide, including each page converted from the missing-pages list; accepting `convert-missing-pages` approves no page's plan.
- `approve-custom-component` comes up once for every custom component, and only when no built-in mobile component
  fits; approving a conversion plan approves no custom component.
- `convert-missing-pages` is offered only for the page the developer first asked for, once per run; a
  follow-up page's own missing targets are reported, never offered.

The detailed rules of each point — what the plan must contain, how adjustments regenerate it, and when
the point is decided — live in `./references/page-to-mobile-conversion.md`. That file is the single
source of truth for the **PROCESS**: the steps, the decision points, the plan and report format,
environment resolution and section registration. The body-building **MECHANICS** — what the built page
must look like — are the clio `freedom-page-web-to-mobile-conversion` article (Load order step 2): make
mechanic changes there, not in the procedure, and if the two ever disagree the article wins on mechanics.
